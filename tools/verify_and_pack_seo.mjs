/**
 * tools/verify_and_pack_seo.mjs — Verificador determinista 0-404 del sitemap y generador
 * de artefactos de gobernanza SEO (`data/seo/seo_submission_pack.json` + preservacion
 * idempotente anti-Goodhart de `data/seo/indexing_health_snapshot.json`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_ORIGIN = 'https://smatminerals.com';
const INDEXNOW_KEY = 'a7d9e4c2b8f1406395a2c6e1d4b8f037';

function parseSitemapUrlsAndLastmod(xmlText) {
  const urlBlocks = [...String(xmlText || '').matchAll(/<url>([\s\S]*?)<\/url>/gi)];
  return urlBlocks.map((m) => {
    const block = m[1];
    const loc = (block.match(/<loc>\s*([^<\s]+)\s*<\/loc>/i)?.[1] || '').trim();
    const lastmod = (block.match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i)?.[1] || '').trim();
    return { loc, lastmod };
  });
}

function resolveDistFileForUrl(distDir, pageUrl) {
  const pathname = new URL(pageUrl).pathname;
  const trimmed = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  return trimmed ? path.join(distDir, trimmed, 'index.html') : path.join(distDir, 'index.html');
}

export function verifyAndPackSeo(siteRoot) {
  const distDir = path.join(siteRoot, 'dist');
  const sitemapPath = path.join(distDir, 'sitemap-0.xml');
  const robotsPath = path.join(siteRoot, 'public/robots.txt');
  const ogCardPath = path.join(siteRoot, 'public/images/og-card.jpg');

  if (!fs.existsSync(sitemapPath)) {
    throw new Error(`[E_SEO_PACK_MISSING] No existe ${sitemapPath}; ejecute 'npm run build' primero.`);
  }
  const robotsTxt = fs.readFileSync(robotsPath, 'utf8');
  if (/Disallow:\s*\/_astro\//i.test(robotsTxt)) {
    throw new Error('[E_ROBOTS_ASTRO_BLOCK] public/robots.txt no debe bloquear /_astro/');
  }
  if (!fs.existsSync(ogCardPath) || fs.statSync(ogCardPath).size > 307200) {
    throw new Error('[E_OG_CARD_LIMIT] public/images/og-card.jpg ausente o supera 300 KB');
  }

  const sitemapXml = fs.readFileSync(sitemapPath, 'utf8');
  const entries = parseSitemapUrlsAndLastmod(sitemapXml);
  if (entries.length === 0) {
    throw new Error('[E_SITEMAP_EMPTY] dist/sitemap-0.xml no contiene entradas <url>');
  }

  const missingFiles = [];
  const missingLastmod = [];
  for (const entry of entries) {
    if (!entry.loc.startsWith(SITE_ORIGIN)) continue;
    const htmlPath = resolveDistFileForUrl(distDir, entry.loc);
    if (!fs.existsSync(htmlPath)) {
      missingFiles.push(entry.loc);
    }
    if (!entry.lastmod) {
      missingLastmod.push(entry.loc);
    }
  }

  if (missingFiles.length > 0) {
    throw new Error(`[E_SITEMAP_404] URLs en sitemap sin archivo en dist/: ${missingFiles.join(', ')}`);
  }
  if (missingLastmod.length > 0) {
    throw new Error(`[E_SITEMAP_LASTMOD] URLs sin <lastmod> en sitemap-0.xml: ${missingLastmod.length}`);
  }

  const seoDir = path.join(siteRoot, 'data/seo');
  fs.mkdirSync(seoDir, { recursive: true });

  const pdpUrlsCount = entries.filter((e) => /\/(productos|en\/products)\//.test(e.loc)).length;
  const guideUrlsCount = entries.filter((e) => /\/(guias|en\/guides)\//.test(e.loc)).length;
  const pdfDir = path.join(siteRoot, 'public/fichas');
  const pdfFiles = fs.existsSync(pdfDir) ? fs.readdirSync(pdfDir).filter((f) => f.endsWith('.pdf')) : [];
  const companyDoc = JSON.parse(fs.readFileSync(path.join(siteRoot, 'data/company.json'), 'utf8'));
  const sameAsUrls = Array.isArray(companyDoc?.same_as)
    ? companyDoc.same_as.filter((u) => typeof u === 'string' && /^https:\/\//i.test(u))
    : [];

  for (const pdfFile of pdfFiles) {
    const p = path.join(pdfDir, pdfFile);
    const buf = fs.readFileSync(p);
    if (buf.length > 16384 || !buf.subarray(0, 8).toString('ascii').startsWith('%PDF-1.4')) {
      throw new Error(`[E_PDF_INVALID] Ficha PDF invalida o > 16 KB: ${pdfFile} (${buf.length} B)`);
    }
  }

  const submissionPack = {
    schema: 'smat.seo_submission_pack.v2',
    canonical_origin: SITE_ORIGIN,
    sitemap_index_url: `${SITE_ORIGIN}/sitemap-index.xml`,
    sitemap_url: `${SITE_ORIGIN}/sitemap-0.xml`,
    robots_url: `${SITE_ORIGIN}/robots.txt`,
    llms_txt_url: `${SITE_ORIGIN}/llms.txt`,
    llms_full_url: `${SITE_ORIGIN}/llms-full.txt`,
    indexnow_key_url: `${SITE_ORIGIN}/${INDEXNOW_KEY}.txt`,
    og_card_bytes: fs.statSync(ogCardPath).size,
    zero_404_sitemap_urls: entries.length,
    verified_pdps_es_en: pdpUrlsCount,
    verified_guides_es_en: guideUrlsCount,
    verified_pdfs_es_en: pdfFiles.length,
    same_as_count: sameAsUrls.length,
    offsite_runbook_path: 'data/seo/offsite_authority_runbook.json',
    consoles: [
      {
        name: 'Google Search Console',
        verification: 'DNS TXT en Cloudflare (sc-domain:smatminerals.com) o PUBLIC_GSC_VERIFICATION',
        submit: `${SITE_ORIGIN}/sitemap-index.xml`,
        url: 'https://search.google.com/search-console',
      },
      {
        name: 'Bing Webmaster Tools',
        verification: 'Import desde GSC / DNS CNAME / PUBLIC_BING_VERIFICATION',
        submit: `${SITE_ORIGIN}/sitemap-index.xml`,
        url: 'https://www.bing.com/webmasters',
      },
      {
        name: 'IndexNow API (Bing / ChatGPT Search / Yandex)',
        command: 'npm run indexnow:push',
        endpoint: 'https://api.indexnow.org/indexnow',
      },
    ],
  };

  const packPath = path.join(seoDir, 'seo_submission_pack.json');
  const nextPackJson = JSON.stringify(submissionPack, null, 2) + '\n';
  const prevPackJson = fs.existsSync(packPath) ? fs.readFileSync(packPath, 'utf8') : '';
  if (prevPackJson !== nextPackJson) {
    fs.writeFileSync(packPath, nextPackJson, 'utf8');
  }

  // Preservar tablero de salud real sin sobrescribir conteos verificados manualmente (anti-Goodhart)
  const healthPath = path.join(seoDir, 'indexing_health_snapshot.json');
  if (!fs.existsSync(healthPath)) {
    const initialHealth = {
      schema_version: '1.0.0',
      policy: 'zero_cookie_search_console_real_telemetry',
      total_sitemap_urls: entries.length,
      gsc_indexed_of_total: null,
      bing_indexed_of_total: null,
      verified_consoles: {
        google_search_console_dns: false,
        bing_webmaster: false,
        google_business_profile: false,
      },
      top_queries_14d: [],
      last_operator_audit_at: null,
      note: 'Actualizar manualmente con cifras reales de GSC y Bing Webmaster tras 14 y 30 dias.',
    };
    fs.writeFileSync(healthPath, JSON.stringify(initialHealth, null, 2) + '\n', 'utf8');
  }

  return submissionPack;
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pack = verifyAndPackSeo(siteRoot);
  console.log(
    `[OK verify_and_pack_seo] 0-404 verificado (${pack.zero_404_sitemap_urls} URLs, ${pack.verified_pdps_es_en} PDPs, ${pack.verified_guides_es_en} guias, og-card=${pack.og_card_bytes} B)`
  );
}
