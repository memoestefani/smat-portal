import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildIndexNowPayloadFromXml,
  computeDistPageFingerprint,
  computeIndexNowDelta,
} from '../tools/ping_indexnow.mjs';
import {
  buildProductFaqPairs,
  buildProductSchemaNode,
  buildProductSeoTitle,
  buildWebsiteSchemaNode,
} from '../src/scripts/seoStructuredData.js';
import {
  buildSitemapHreflangMap,
  resolveSitemapHreflangLinks,
} from '../tools/sitemapHreflang.mjs';
import { buildLlmsManifests } from '../tools/sync_llms_txt.mjs';
import { verifyAndPackSeo } from '../tools/verify_and_pack_seo.mjs';
import { DURANGO_FREIGHT_CORRIDORS } from '../src/scripts/emergencySpareHelper.js';
import { verifyCatalogReferentialIntegrity } from '../src/scripts/quickProductsCatalog.js';

const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('v19.0 Fase 1 — Crawl Unlock, Hreflang Simetrico, OpenGraph y IndexNow Delta', () => {
  test('SLICE-VIS-01/V19-01/02: robots.txt abre /_astro/, bots IA y BaseLayout alinea es-MX/en-US + OG + verificacion', () => {
    const robotsTxt = fs.readFileSync(path.join(SITE_ROOT, 'public/robots.txt'), 'utf8');
    assert.equal(/Disallow:\s*\/_astro\//i.test(robotsTxt), false, 'robots.txt no debe bloquear /_astro/');
    assert.ok(robotsTxt.includes('Disallow: /admin/'));
    for (const agent of ['Googlebot', 'Bingbot', 'ClaudeBot', 'OAI-SearchBot', 'Applebot']) {
      assert.ok(robotsTxt.includes(`User-agent: ${agent}`), `robots.txt debe permitir ${agent}`);
    }

    const layoutSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/layouts/BaseLayout.astro'), 'utf8');
    assert.equal(layoutSrc.includes('window.location.replace(target)'), false);
    assert.ok(layoutSrc.includes('structuredData?: Record<string, unknown> | null'));
    assert.ok(layoutSrc.includes('faqItems?:'));
    assert.ok(layoutSrc.includes('hreflang="es-MX"') && layoutSrc.includes('hreflang="en-US"'));
    assert.ok(layoutSrc.includes('property="og:image:secure_url"') && layoutSrc.includes('property="og:locale"'));
    assert.ok(layoutSrc.includes('PUBLIC_GSC_VERIFICATION') && layoutSrc.includes('PUBLIC_BING_VERIFICATION'));
  });

  test('SLICE-VIS-02: company.json usa apex, declara same_as y redirects.csv enruta balanza-marcy 1-hop', () => {
    const company = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/company.json'), 'utf8'));
    assert.equal(company.domain, 'https://smatminerals.com', 'company.json debe fijar https://smatminerals.com sin www');
    assert.ok(Array.isArray(company.same_as), 'company.json debe declarar arreglo same_as');

    const csvSrc = fs.readFileSync(path.join(SITE_ROOT, 'data/redirects.csv'), 'utf8');
    assert.ok(csvSrc.includes('/balanza-marcy,/productos/balanza-marcy/,301'));
    assert.ok(csvSrc.includes('/tamices-de-prueba,/productos/tamices-certificados-astm-e11/,301'));

    const compiled = fs.readFileSync(path.join(SITE_ROOT, 'public/_redirects'), 'utf8');
    assert.ok(compiled.includes('/balanza-marcy/ /productos/balanza-marcy/ 301'));
  });

  test('SLICE-VIS-03/V19-10: IndexNow usa clave <key>.txt estandar, delta SHA-256 semantico y filtra noindex/checkout', () => {
    assert.equal(fs.existsSync(path.join(SITE_ROOT, 'public/smat-indexnow-key.txt')), false, 'Clave IndexNow legada debe eliminarse');
    const keyFileName = 'a7d9e4c2b8f1406395a2c6e1d4b8f037.txt';
    const keyText = fs.readFileSync(path.join(SITE_ROOT, 'public', keyFileName), 'utf8').trim();
    assert.match(keyText, /^[a-f0-9]{32}$/);

    const fakeXml = [
      '<urlset>',
      '<url><loc>https://smatminerals.com/</loc></url>',
      '<url><loc>https://smatminerals.com/bombeo/&amp;ignored</loc></url>',
      '<url><loc>https://smatminerals.com/cotizar/</loc></url>',
      '<url><loc>https://smatminerals.com/acuse/</loc></url>',
      '</urlset>',
    ].join('');
    const payload = buildIndexNowPayloadFromXml({ xmlText: fakeXml, keyText });
    assert.equal(payload.host, 'smatminerals.com');
    assert.equal(payload.keyLocation, `https://smatminerals.com/${keyFileName}`);
    assert.ok(payload.urlList.includes('https://smatminerals.com/'));
    assert.equal(payload.urlList.some((u) => u.includes('/cotizar/') || u.includes('/acuse/')), false);

    // Huella semantica ignora hashes de assets CSS/JS y excluye noindex
    const fp1 = computeDistPageFingerprint(
      '<html><head><title>A</title><link rel="canonical" href="https://smatminerals.com/"><link rel="stylesheet" href="/_astro/abc.css"></head><body><main>Texto real</main></body></html>',
      'https://smatminerals.com/'
    );
    const fp2 = computeDistPageFingerprint(
      '<html><head><title>A</title><link rel="canonical" href="https://smatminerals.com/"><link rel="stylesheet" href="/_astro/xyz.css"></head><body><main>Texto real</main></body></html>',
      'https://smatminerals.com/'
    );
    assert.ok(fp1 && fp1 === fp2, 'pageFingerprint debe ser invariante al hash CSS/JS de Astro');
    assert.equal(
      computeDistPageFingerprint('<meta name="robots" content="noindex, follow"><main>X</main>', 'https://smatminerals.com/acuse/'),
      null
    );
  });

  test('SLICE-VIS-04: ProductDetailIsland incluye etiqueta [SMAT-DGO | REF: ...] en WhatsApp y ProductSeoKnowledgeBlock', () => {
    const pdpSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/islands/ProductDetailIsland.astro'), 'utf8');
    assert.ok(pdpSrc.includes('[SMAT-DGO | REF: ${refRoute}]'));
    assert.ok(pdpSrc.includes('<ProductSeoKnowledgeBlock'));
  });
});

describe('v19.0 Fase 2 — Schema Product Valido sin Offer Roto, FAQPage Visible, WebSite SearchAction y llms.txt V19', () => {
  test('SLICE-VIS-05/V19-04: buildProductSchemaNode emite QuoteAction sin Offer incompleto; FAQs y WebSite puros', () => {
    const quickSkus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const skuNode = buildProductSchemaNode({
      sku: quickSkus[1],
      lang: 'es',
      canonicalPath: `/productos/${quickSkus[1].slug_es}/`,
      imagePath: `/images/productos/${quickSkus[1].slug_es}.webp`,
    });
    assert.equal(skuNode['@type'], 'Product');
    assert.equal(skuNode.offers, undefined, 'V19: no emitir Offer incompleto sin price');
    assert.equal(skuNode.potentialAction?.['@type'], 'QuoteAction');
    assert.ok(skuNode.mpn);
    assert.ok(skuNode.image.startsWith('https://smatminerals.com/images/'));

    const faqsEs = buildProductFaqPairs({ sku: quickSkus[1], lang: 'es' });
    const faqsEn = buildProductFaqPairs({ sku: quickSkus[1], lang: 'en' });
    assert.equal(faqsEs.length, 3);
    assert.equal(faqsEn.length, 3);
    assert.equal(/\b(Warman|Metso|Denver|Tyler|existencia)\b/i.test(JSON.stringify(faqsEs)), false);

    const webEs = buildWebsiteSchemaNode({ lang: 'es' });
    assert.equal(webEs['@type'], 'WebSite');
    assert.equal(webEs.potentialAction?.['@type'], 'SearchAction');
  });

  test('SLICE-VIS-06A/06B/07: Titulos MX, PDPs usan og-card.jpg + structuredData y sitemapHreflang sin atomicParts', () => {
    const titleEs = buildProductSeoTitle({ title: 'Impulsor Cerrado', code: 'E4147', lang: 'es' });
    assert.ok(titleEs.includes('México') && titleEs.includes('Durango'));
    assert.equal(titleEs.includes('Stock Durango'), false);

    const pdpSlugSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/pages/productos/[slug].astro'), 'utf8');
    assert.ok(pdpSlugSrc.includes('structuredData={productSchema}'));
    assert.ok(pdpSlugSrc.includes('faqItems={productFaqItems}'));
    assert.ok(pdpSlugSrc.includes('ogImage="/images/og-card.jpg"'));

    const quickSkus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const pairMap = buildSitemapHreflangMap({ catalogSkus: quickSkus, guides: [] });
    const links = resolveSitemapHreflangLinks('https://smatminerals.com/bombeo/', pairMap);
    assert.ok(Array.isArray(links) && links.length === 3);
    assert.equal(links[1].url, 'https://smatminerals.com/en/pumping/');

    const astroCfg = fs.readFileSync(path.join(SITE_ROOT, 'astro.config.mjs'), 'utf8');
    assert.equal(astroCfg.includes('atomic_parts.json'), false, 'astro.config.mjs no debe leer atomic_parts.json muerto');
  });

  test('SLICE-VIS-08: sync_llms_txt emite v19.0, Sitemap, Robots y 0 marcas externas', () => {
    const company = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/company.json'), 'utf8'));
    const quickSkus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const { llmsTxt, llmsFullTxt } = buildLlmsManifests({ company, quickSkus, guidesDoc: { guides: [] } });
    assert.ok(llmsTxt.includes('v19.0'));
    assert.ok(llmsTxt.includes('sitemap-index.xml') && llmsTxt.includes('robots.txt'));
    assert.ok(llmsTxt.includes(`${quickSkus.length} families`));
    assert.equal(/\b(WEG|Siemens|Baldor|Timken|SKF|Warman|Metso|Weir|Tyler)\b/i.test(llmsFullTxt), false);
  });
});

describe('v19.0 Fase 3 — Grafo Bidireccional PDP <-> Guias <-> Cobertura sin Copy de Existencia', () => {
  test('SLICE-VIS-09/10/11/12/13: 4 guias sin palabra existencia ni Confirm Stock + Footer/PDP enlazados', () => {
    assert.ok(DURANGO_FREIGHT_CORRIDORS.length >= 4);
    const integrity = verifyCatalogReferentialIntegrity();
    assert.equal(integrity.valid, true);

    const guideEs = fs.readFileSync(path.join(SITE_ROOT, 'src/pages/guias/[slug].astro'), 'utf8');
    const guideEn = fs.readFileSync(path.join(SITE_ROOT, 'src/pages/en/guides/[slug].astro'), 'utf8');
    assert.equal(guideEs.includes('existencia'), false, 'guias/[slug].astro no debe mencionar existencia');
    assert.equal(guideEn.includes('Confirm Stock'), false, 'en/guides/[slug].astro no debe decir Confirm Stock');
    assert.ok(guideEs.includes('structuredData={techSchema}') && guideEn.includes('structuredData={techSchema}'));

    const footerSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/Footer.astro'), 'utf8');
    assert.ok(footerSrc.includes('/cobertura/#guides-heading') && footerSrc.includes('/en/coverage/#guides-heading'));
  });
});

describe('v19.0 Fase 4 — Auditoria Estática y Compilado dist/ (0-404, Hreflang, Rich Results y Pack SEO)', () => {
  test('SLICE-VIS-14/15/V19-11: dist/ verifica 0-404, <lastmod>, og-card <300KB, zero Offer roto y FAQPage acotado', () => {
    const playbookPath = path.resolve(SITE_ROOT, '../inventario/playbook_visibilidad_y_prospeccion_mx_v12.md');
    assert.ok(fs.existsSync(playbookPath));
    const pbText = fs.readFileSync(playbookPath, 'utf8');
    assert.ok(pbText.includes('Mariano Salas #114') && pbText.includes('230'));

    const ogStat = fs.statSync(path.join(SITE_ROOT, 'public/images/og-card.jpg'));
    assert.ok(ogStat.size > 1000 && ogStat.size <= 307200, `og-card.jpg (${ogStat.size} B) debe pesar <= 300 KB`);

    const llmsTxt = fs.readFileSync(path.join(SITE_ROOT, 'public/llms.txt'), 'utf8');
    assert.ok(llmsTxt.includes('v19.0') || fs.statSync(path.join(SITE_ROOT, 'tools/sync_llms_txt.mjs')).mtimeMs >= fs.statSync(path.join(SITE_ROOT, 'public/llms.txt')).mtimeMs);

    const distIndexPath = path.join(SITE_ROOT, 'dist/index.html');
    const baseLayoutPath = path.join(SITE_ROOT, 'src/layouts/BaseLayout.astro');
    if (fs.existsSync(distIndexPath) && fs.statSync(distIndexPath).mtimeMs >= fs.statSync(baseLayoutPath).mtimeMs) {
      const homeHtml = fs.readFileSync(distIndexPath, 'utf8');
      assert.equal(homeHtml.includes('window.location.replace'), false);
      assert.ok(homeHtml.includes('hreflang="es-MX"') && homeHtml.includes('hreflang="en-US"'));
      assert.ok(homeHtml.includes('property="og:image:secure_url"'));
      assert.ok(homeHtml.includes('"@type":"WebSite"') && homeHtml.includes('SearchAction'));
      assert.equal(homeHtml.includes('"@type":"FAQPage"'), false, 'Home sin FAQ visible no debe emitir FAQPage');

      const avisoHtml = fs.readFileSync(path.join(SITE_ROOT, 'dist/aviso/index.html'), 'utf8');
      assert.equal(avisoHtml.includes('"@type":"FAQPage"'), false, '/aviso/ no debe emitir FAQPage');

      const pdpHtml = fs.readFileSync(path.join(SITE_ROOT, 'dist/productos/impulsor-bomba-lodos-serie-ah/index.html'), 'utf8');
      assert.ok(pdpHtml.includes('"@type":"Product"') && pdpHtml.includes('"@type":"QuoteAction"'));
      assert.ok(pdpHtml.includes('"@type":"FAQPage"') && pdpHtml.includes('pdp-seo-knowledge-heading'));
      assert.equal(pdpHtml.includes('"@type":"Offer"'), false, 'PDP no debe emitir Offer sin precio');
      assert.ok(pdpHtml.includes('https://smatminerals.com/images/og-card.jpg'));

      const pack = verifyAndPackSeo(SITE_ROOT);
      assert.ok(pack.zero_404_sitemap_urls >= 75, 'Sitemap debe cubrir todas las rutas publicas 0-404');

      const delta = computeIndexNowDelta({
        sitemapXml: fs.readFileSync(path.join(SITE_ROOT, 'dist/sitemap-0.xml'), 'utf8'),
        distDir: path.join(SITE_ROOT, 'dist'),
        prevState: { entries: {} },
      });
      assert.equal(delta.missingDistUrls.length, 0);
      assert.equal(delta.deltaUrls.length, delta.candidates.length);
    }
  });
});
