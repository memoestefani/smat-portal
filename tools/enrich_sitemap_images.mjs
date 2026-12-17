/**
 * tools/enrich_sitemap_images.mjs
 * Inyecta <image:image><image:loc>...</image:loc></image:image> en dist/sitemap-0.xml
 * usando los activos WebP reales de public/images/productos/ y quick_checkout_Catalog.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_ORIGIN = 'https://smatminerals.com';
const FALLBACK_IMAGE = `${SITE_ORIGIN}/images/og-card.jpg`;

function escapeXml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toAbsUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return FALLBACK_IMAGE;
  if (/^https?:\/\//i.test(s)) return s;
  return `${SITE_ORIGIN}${s.startsWith('/') ? s : `/${s}`}`;
}

export function buildProductImageMap(quickSkus = [], publicDir = '') {
  const map = new Map();
  for (const sku of Array.isArray(quickSkus) ? quickSkus : []) {
    if (!sku) continue;
    let imgUrl = FALLBACK_IMAGE;
    if (sku.slug_es && publicDir) {
      const webpDisk = path.join(publicDir, 'images', 'productos', `${sku.slug_es}.webp`);
      if (fs.existsSync(webpDisk)) {
        imgUrl = `${SITE_ORIGIN}/images/productos/${sku.slug_es}.webp`;
      } else if (sku.photo_webp) {
        const rel = String(sku.photo_webp).replace(/^\/+/, '');
        imgUrl = fs.existsSync(path.join(publicDir, rel)) ? toAbsUrl(sku.photo_webp) : FALLBACK_IMAGE;
      }
    } else if (sku.photo_webp) {
      imgUrl = toAbsUrl(sku.photo_webp);
    }

    if (sku.slug_es) map.set(`${SITE_ORIGIN}/productos/${sku.slug_es}/`, imgUrl);
    if (sku.slug_en) map.set(`${SITE_ORIGIN}/en/products/${sku.slug_en}/`, imgUrl);
  }
  return map;
}

export function enrichSitemapXml({ xmlText, quickSkus = [], publicDir = '' }) {
  const imageMap = buildProductImageMap(quickSkus, publicDir);
  if (imageMap.size === 0) return xmlText;

  let enriched = String(xmlText || '');
  if (!enriched.includes('xmlns:image=')) {
    enriched = enriched.replace(
      '<urlset ',
      '<urlset xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" '
    );
  }

  let injectedCount = 0;
  enriched = enriched.replace(/<url>([\s\S]*?)<\/url>/gi, (fullMatch, inner) => {
    if (/<image:image>/i.test(inner)) return fullMatch;
    const loc = (inner.match(/<loc>\s*([^<\s]+)\s*<\/loc>/i)?.[1] || '').trim();
    const imgUrl = imageMap.get(loc);
    if (!imgUrl) return fullMatch;
    injectedCount += 1;
    return `<url>${inner}<image:image><image:loc>${escapeXml(imgUrl)}</image:loc></image:image></url>`;
  });

  return { xml: enriched, injectedCount };
}

export function runEnrichSitemapImages(siteRoot) {
  const sitemapPath = path.join(siteRoot, 'dist/sitemap-0.xml');
  if (!fs.existsSync(sitemapPath)) {
    throw new Error(`No existe ${sitemapPath}; ejecuta astro build primero.`);
  }
  const quickSkus = JSON.parse(
    fs.readFileSync(path.join(siteRoot, 'data/quick_checkout_Catalog.json'), 'utf8')
  );
  const publicDir = path.join(siteRoot, 'public');
  const rawXml = fs.readFileSync(sitemapPath, 'utf8');
  const res = enrichSitemapXml({ xmlText: rawXml, quickSkus, publicDir });
  const nextXml = typeof res === 'string' ? res : res.xml;
  const count = typeof res === 'string' ? 0 : res.injectedCount;
  fs.writeFileSync(sitemapPath, nextXml, 'utf8');
  return count;
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const count = runEnrichSitemapImages(siteRoot);
  console.log(`[OK enrich_sitemap_images] ${count} etiquetas <image:image> emitidas en dist/sitemap-0.xml`);
}
