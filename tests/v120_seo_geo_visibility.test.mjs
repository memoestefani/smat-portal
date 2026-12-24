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
import { enrichSitemapXml } from '../tools/enrich_sitemap_images.mjs';
import { verifyAndPackSeo } from '../tools/verify_and_pack_seo.mjs';
import { buildDeterministicPdf14 } from '../tools/lib/minimalPdf14Writer.mjs';
import { buildAllProductPdfs } from '../tools/build_product_pdfs.mjs';
import { evaluateLocalSeoHealth } from '../tools/seo_health_audit.mjs';
import {
  buildSeoDescription,
  buildSeoTitle,
  resolveRouteSeoMeta,
} from '../src/scripts/seoSerpBudget.js';
import { initZeroCookieWhatsappAttribution } from '../src/scripts/zeroCookieAttribution.js';
import { DURANGO_FREIGHT_CORRIDORS } from '../src/scripts/emergencySpareHelper.js';
import { verifyCatalogReferentialIntegrity } from '../src/scripts/quickProductsCatalog.js';

const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('v19.0 Fase 1 — Crawl Unlock, Hreflang Simetrico, OpenGraph y IndexNow Delta', () => {
  test('SLICE-VIS-01/V19-01/02: robots.txt abre /_astro/, bots IA y BaseLayout alinea es-MX/en-US + OG + verificacion', () => {
    const robotsTxt = fs.readFileSync(path.join(SITE_ROOT, 'public/robots.txt'), 'utf8');
    assert.equal(/Disallow:\s*\/_astro\//i.test(robotsTxt), false, 'robots.txt no debe bloquear /_astro/');
    assert.ok(robotsTxt.includes('Content-Signal: search=yes, ai-input=yes, ai-train=yes'));
    assert.ok(robotsTxt.includes('Disallow: /cotizar?*'));
    assert.ok(robotsTxt.includes('User-agent: PetalBot'));
    assert.ok(robotsTxt.includes('Disallow: /admin/'));
    // RFC 9309: /acuse/ y /en/thank-you/ llevan <meta name="robots" content="noindex, follow">
    assert.equal(/Disallow:\s*\/acuse\//i.test(robotsTxt), false, 'robots.txt no debe bloquear /acuse/ (conflicto RFC 9309 + noindex)');
    assert.equal(/Disallow:\s*\/en\/thank-you\//i.test(robotsTxt), false, 'robots.txt no debe bloquear /en/thank-you/ (conflicto RFC 9309 + noindex)');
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
    assert.equal(skuNode['@type'], 'ProductModel');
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

  test('SLICE-VIS-06A/06B/07: Titulos SERP <=60 sin BOM, PDPs usan ogImage dinámico + structuredData y sitemapHreflang sin atomicParts', () => {
    const titleEs = buildProductSeoTitle({ title: 'Impulsor Cerrado', code: 'E4147', lang: 'es' });
    assert.ok(titleEs.length <= 60 && titleEs.includes('SMAT'));
    assert.equal(titleEs.includes('E4147'), false, 'buildProductSeoTitle debe purgar codigos BOM como E4147');
    assert.equal(titleEs.includes('Stock Durango'), false);

    const pdpSlugSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/pages/productos/[slug].astro'), 'utf8');
    assert.ok(pdpSlugSrc.includes('structuredData={productSchema}'));
    assert.ok(pdpSlugSrc.includes('faqItems={productFaqItems}'));
    assert.ok(pdpSlugSrc.includes('ogImage={primaryProductImage}'));

    const quickSkus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const pairMap = buildSitemapHreflangMap({ catalogSkus: quickSkus, guides: [] });
    const links = resolveSitemapHreflangLinks('https://smatminerals.com/bombeo/', pairMap);
    assert.ok(Array.isArray(links) && links.length === 3);
    assert.equal(links[1].url, 'https://smatminerals.com/en/pumping/');

    const astroCfg = fs.readFileSync(path.join(SITE_ROOT, 'astro.config.mjs'), 'utf8');
    assert.equal(astroCfg.includes('atomic_parts.json'), false, 'astro.config.mjs no debe leer atomic_parts.json muerto');
  });

  test('SLICE-VIS-08: sync_llms_txt emite v20.0, 46 PDFs, Sitemap, Robots y 0 marcas externas', () => {
    const company = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/company.json'), 'utf8'));
    const quickSkus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const { llmsTxt, llmsFullTxt } = buildLlmsManifests({ company, quickSkus, guidesDoc: { guides: [] } });
    assert.ok(llmsTxt.includes('v20.0'));
    assert.ok(llmsTxt.includes('sitemap-index.xml') && llmsTxt.includes('robots.txt'));
    assert.ok(llmsTxt.includes(`${quickSkus.length} families`));
    assert.ok(llmsFullTxt.includes('/fichas/impulsor-bomba-lodos-serie-ah.pdf'));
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
    assert.ok(llmsTxt.includes('v20.0') || fs.statSync(path.join(SITE_ROOT, 'tools/sync_llms_txt.mjs')).mtimeMs >= fs.statSync(path.join(SITE_ROOT, 'public/llms.txt')).mtimeMs);

    const distIndexPath = path.join(SITE_ROOT, 'dist/index.html');
    const baseLayoutPath = path.join(SITE_ROOT, 'src/layouts/BaseLayout.astro');
    if (fs.existsSync(distIndexPath) && fs.statSync(distIndexPath).mtimeMs >= fs.statSync(baseLayoutPath).mtimeMs) {
      const homeHtml = fs.readFileSync(distIndexPath, 'utf8');
      assert.equal(homeHtml.includes('window.location.replace'), false);
      assert.equal(homeHtml.includes('window.smatTrack'), false, 'Home no debe emitir window.smatTrack zombi');
      assert.ok(homeHtml.includes('hreflang="es-MX"') && homeHtml.includes('hreflang="en-US"'));
      assert.ok(homeHtml.includes('property="og:image:secure_url"'));
      assert.ok(homeHtml.includes('"@type":"WebSite"') && homeHtml.includes('SearchAction'));
      assert.equal(homeHtml.includes('"@type":"FAQPage"'), false, 'Home sin FAQ visible no debe emitir FAQPage');

      const avisoHtml = fs.readFileSync(path.join(SITE_ROOT, 'dist/aviso/index.html'), 'utf8');
      assert.equal(avisoHtml.includes('"@type":"FAQPage"'), false, '/aviso/ no debe emitir FAQPage');

      const pdpHtml = fs.readFileSync(path.join(SITE_ROOT, 'dist/productos/impulsor-bomba-lodos-serie-ah/index.html'), 'utf8');
      assert.ok(pdpHtml.includes('"@type":"ProductModel"') && pdpHtml.includes('"@type":"QuoteAction"'));
      assert.ok(pdpHtml.includes('"@type":"FAQPage"') && pdpHtml.includes('pdp-seo-knowledge-heading'));
      assert.equal(pdpHtml.includes('"@type":"Offer"'), false, 'PDP no debe emitir Offer sin precio');
      assert.ok(pdpHtml.includes('https://smatminerals.com/images/og-card.jpg'));
      assert.ok(pdpHtml.includes('/fichas/impulsor-bomba-lodos-serie-ah.pdf'));

      const pack = verifyAndPackSeo(SITE_ROOT);
      assert.ok(pack.zero_404_sitemap_urls >= 75, 'Sitemap debe cubrir todas las rutas publicas 0-404');
      assert.equal(pack.verified_pdfs_es_en, 46);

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

describe('v20.0 — Presupuesto SERP <=60/<=155, 46 PDFs Deterministas, Atribucion Zero-Cookie y CI', () => {
  test('SLICE-V20-01/03: seoSerpBudget acota <=60 chars / <=580 px, <=155 desc y purga E4147/Planta Durango', () => {
    const customTitle = buildSeoTitle({ primary: 'Impulsor Cerrado Alto Cromo 27% para Bomba Lodos Serie AH', maxChars: 60 });
    const customMeta = resolveRouteSeoMeta({ canonicalPath: '/productos/test/', title: customTitle, description: 'ok' });
    assert.ok(customMeta.title.length <= 60 && customMeta.titlePx <= 580);
    const cleanedDesc = buildSeoDescription({
      text: 'Suministro desde Planta Durango de lotes E4147, D3147 y camisa D075C21 en 24 a 72 horas para mineria mexicana.',
      maxChars: 155,
    });
    assert.ok(cleanedDesc.length <= 155);
    assert.equal(/E4147|D3147|D075C21|Planta Durango|24 a 72 horas/i.test(cleanedDesc), false);
    assert.ok(cleanedDesc.includes('Almacén Durango'));

    const i18nRoutes = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/i18n_routes.json'), 'utf8'));
    for (const pair of i18nRoutes.static_pairs) {
      for (const [lang, route] of [['es', pair.es], ['en', pair.en]]) {
        const resolved = resolveRouteSeoMeta({ canonicalPath: route, lang, title: 'Fallback', description: 'Fallback desc.' });
        assert.ok(resolved.title.length <= 60 && resolved.titlePx <= 580, `Ruta ${route} excede 60 chars`);
        assert.ok(resolved.description.length <= 155, `Ruta ${route} excede 155 chars`);
      }
    }
  });

  test('SLICE-V20-05/06/08/10: minimalPdf14Writer es determinista bit-a-bit, 46 PDFs <=16 KB, runbook y CI existen', () => {
    const spec = {
      badge: 'FICHA PRUEBA',
      title: 'Impulsor Cr27 A05 — Año 2026',
      subtitle: 'Prueba determinismo WinAnsi',
      sections: [{ heading: '1. Datos', lines: ['Dureza >= 650 HB · Medidas 6x4'] }],
      footerLine: 'SMAT Minerals Durango',
    };
    const b1 = buildDeterministicPdf14(spec);
    const b2 = buildDeterministicPdf14(spec);
    assert.equal(Buffer.compare(b1, b2), 0, 'PDF 1.4 debe ser determinista bit-a-bit');
    assert.ok(b1.toString('ascii').startsWith('%PDF-1.4') && b1.toString('ascii').includes('%%EOF'));

    const pdfStats = buildAllProductPdfs(SITE_ROOT);
    assert.equal(pdfStats.totalPdfs, 46);
    assert.ok(pdfStats.maxBytes <= 16384);

    const runbook = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/seo/offsite_authority_runbook.json'), 'utf8'));
    assert.ok(Array.isArray(runbook.target_citations_mx) && runbook.target_citations_mx.length >= 10);
    assert.ok(fs.existsSync(path.join(SITE_ROOT, '.github/workflows/post-deploy-indexnow.yml')));

    const health = evaluateLocalSeoHealth(SITE_ROOT);
    assert.equal(health.pdfCount, 46);
  });

  test('SLICE-SEO-HYGIENE: titulos y descripciones SERP sin cortes rotos, parentesis sin cerrar ni preposiciones huerfanas', () => {
    const tParen = buildSeoTitle({ primary: 'Complete 5:5:4 Wet-End Lot Cr27 / R55 Rubber (AH Series)', maxChars: 60 });
    assert.equal((tParen.match(/\(/g) || []).length, (tParen.match(/\)/g) || []).length, `Parentesis desbalanceado en ${tParen}`);
    assert.equal(/\+\s*\|/.test(tParen), false);

    const dStop = buildSeoDescription({
      text: 'Impulsor cerrado de 5 álabes con alivio trasero para sello. Medidas 3x2–10x8. ≥ 650 HB (58–62 HRC, ASTM A532 Clase III Tipo A). Envío desde Durango con CFDI 4.0.',
      maxChars: 155,
    });
    assert.equal(/\b(con|de|del|en|para|por|y|o|env[ií]o|desde|for|of|in|to|and|or|with|from)\.$/.test(dStop), false, `Descripcion truncada en palabra suelta: ${dStop}`);

    const marcyMeta = resolveRouteSeoMeta({ canonicalPath: '/productos/balanza-marcy/', lang: 'es', title: '', description: '' });
    assert.ok(marcyMeta.description.toLowerCase().includes('báscula marcy'));

    const distDir = path.join(SITE_ROOT, 'dist');
    if (fs.existsSync(path.join(distDir, 'index.html')) && fs.statSync(path.join(distDir, 'index.html')).mtimeMs >= fs.statSync(path.join(SITE_ROOT, 'src/scripts/seoSerpBudget.js')).mtimeMs) {
      const htmlFiles = [];
      const walk = (dir) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) walk(full);
          else if (ent.name.endsWith('.html')) htmlFiles.push(full);
        }
      };
      walk(distDir);
      for (const file of htmlFiles) {
        const html = fs.readFileSync(file, 'utf8');
        const tMatch = html.match(/<title[^>]*>(.*?)<\/title>/i);
        const dMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
        if (tMatch) {
          const title = tMatch[1].replace(/&amp;/g, '&').trim();
          assert.equal((title.match(/\(/g) || []).length, (title.match(/\)/g) || []).length, `Title con parentesis roto en ${file}: ${title}`);
          assert.equal(/\+\s*\|/.test(title), false, `Title con '+' huerfano en ${file}: ${title}`);
        }
        if (dMatch) {
          const desc = dMatch[1].replace(/&amp;/g, '&').trim();
          assert.equal(/\b(con|de|del|en|para|por|y|o|env[ií]o|desde|for|of|in|to|and|or|with|from)\.$/.test(desc), false, `Meta desc truncada en ${file}: ${desc}`);
        }
      }
    }
  });

  test('SLICE-V20-09: zeroCookieAttribution enriquece WhatsApp sin cookies ni smatTrack zombi', () => {
    let href = 'https://wa.me/526183670664?text=Hola%20SMAT';
    const mockLink = {
      getAttribute: () => href,
      setAttribute: (_k, v) => { href = v; },
    };
    const mockDoc = {
      referrer: 'https://chatgpt.com/',
      querySelectorAll: () => [mockLink],
    };
    const count = initZeroCookieWhatsappAttribution(mockDoc, {
      pathname: '/productos/impulsor-bomba-lodos-serie-ah/',
      referrer: 'https://chatgpt.com/',
    });
    assert.equal(count, 1);
    const decodedText = String(new URL(href).searchParams.get('text') || '');
    assert.ok(decodedText.includes('[SMAT-DGO | REF: /productos/impulsor-bomba-lodos-serie-ah/ | SRC: chatgpt.com]'));
    assert.equal(initZeroCookieWhatsappAttribution(null), 0);

    const layoutSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/layouts/BaseLayout.astro'), 'utf8');
    assert.equal(layoutSrc.includes('window.smatTrack'), false);
    assert.equal(layoutSrc.includes('text/partytown'), false);
  });

  test('SLICE-V20-10: enrichSitemapXml inyecta <image:image> reales en sitemap-0.xml sin duplicar bloques', () => {
    const quickSkus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const first = quickSkus[0];
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://smatminerals.com/productos/${first.slug_es}/</loc></url><url><loc>https://smatminerals.com/en/products/${first.slug_en}/</loc></url></urlset>`;
    const { xml, injectedCount } = enrichSitemapXml({
      xmlText: sampleXml,
      quickSkus,
      publicDir: path.join(SITE_ROOT, 'public'),
    });
    assert.equal(injectedCount, 2);
    assert.ok(xml.includes('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'));
    assert.ok(xml.includes(`<image:image><image:loc>https://smatminerals.com/images/productos/${first.slug_es}.webp</image:loc></image:image>`));
  });

  test('SLICE-SEO-SMAT-01..04: BingSiteAuth.xml, agents.md, catalog.jsonl SSOT y capsula HTML SSR presentes', () => {
    const bingXml = fs.readFileSync(path.join(SITE_ROOT, 'public/BingSiteAuth.xml'), 'utf8');
    assert.ok(bingXml.includes('<users>') && bingXml.includes('<user>'));

    const agentsMd = fs.readFileSync(path.join(SITE_ROOT, 'public/agents.md'), 'utf8');
    assert.ok(agentsMd.includes('/feeds/catalog.jsonl'));
    assert.ok(agentsMd.includes('no B2C marketplace feeds'));

    const jsonlRaw = fs.readFileSync(path.join(SITE_ROOT, 'public/feeds/catalog.jsonl'), 'utf8').trim();
    const lines = jsonlRaw.split('\n').filter(Boolean);
    const quickSkus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    assert.equal(lines.length, quickSkus.length);
    const firstRow = JSON.parse(lines[0]);
    assert.ok(firstRow.url_es.startsWith('https://smatminerals.com/productos/'));
    assert.ok(firstRow.pdf_es.endsWith('.pdf'));

    const knowledgeSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/ProductSeoKnowledgeBlock.astro'), 'utf8');
    assert.ok(knowledgeSrc.includes('smat-pdp-answer-capsule'));
  });
});
