import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndexNowPayloadFromXml } from '../tools/ping_indexnow.mjs';
import {
  buildProductSchemaNode,
  buildProductSeoTitle,
} from '../src/scripts/seoStructuredData.js';
import {
  buildSitemapHreflangMap,
  resolveSitemapHreflangLinks,
} from '../tools/sitemapHreflang.mjs';
import { buildLlmsManifests } from '../tools/sync_llms_txt.mjs';
import { DURANGO_FREIGHT_CORRIDORS } from '../src/scripts/emergencySpareHelper.js';
import { verifyCatalogReferentialIntegrity } from '../src/scripts/quickProductsCatalog.js';

const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('v12.0 Fase 1 — Fugas P0, Redirecciones SSOT y Termometro', () => {
  test('SLICE-VIS-01: BaseLayout elimina auto-redirect JS a /en/404 y soporta ogImage/productSchema/noindex', () => {
    const layoutSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/layouts/BaseLayout.astro'), 'utf8');
    assert.equal(
      layoutSrc.includes('window.location.replace(target)'),
      false,
      'BaseLayout no debe redirigir automaticamente por navigator.language hacia /en/+path'
    );
    assert.ok(layoutSrc.includes('ogImage?: string'), 'BaseLayout debe aceptar prop ogImage');
    assert.ok(layoutSrc.includes('productSchema?: Record<string, unknown> | null'), 'BaseLayout debe aceptar productSchema');
    assert.ok(layoutSrc.includes('<meta name="robots" content={resolvedRobots} />'), 'BaseLayout debe emitir meta robots');
    assert.ok(layoutSrc.includes("'noindex, follow'"), 'Rutas /acuse/ y /en/thank-you/ deben emitir noindex, follow');
  });

  test('SLICE-VIS-02: company.json usa dominio apex sin www y redirects.csv/public/_redirects enrutan balanza-marcy 1-hop', () => {
    const company = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/company.json'), 'utf8'));
    assert.equal(company.domain, 'https://smatminerals.com', 'company.json debe fijar https://smatminerals.com sin www');

    const csvSrc = fs.readFileSync(path.join(SITE_ROOT, 'data/redirects.csv'), 'utf8');
    assert.ok(csvSrc.includes('/balanza-marcy,/productos/balanza-marcy/,301'));
    assert.ok(csvSrc.includes('/balanza-marcy/,/productos/balanza-marcy/,301'));
    assert.ok(csvSrc.includes('/tamices-de-prueba,/productos/tamices-certificados-astm-e11/,301'));

    const compiled = fs.readFileSync(path.join(SITE_ROOT, 'public/_redirects'), 'utf8');
    assert.ok(compiled.includes('/balanza-marcy/ /productos/balanza-marcy/ 301'));
  });

  test('SLICE-VIS-03: IndexNow key estatica valida y constructor de payload filtra checkout/acuse', () => {
    const keyText = fs.readFileSync(path.join(SITE_ROOT, 'public/smat-indexnow-key.txt'), 'utf8').trim();
    assert.match(keyText, /^[a-zA-Z0-9-]{8,128}$/);
    const fakeXml = [
      '<urlset>',
      '<url><loc>https://smatminerals.com/</loc></url>',
      '<url><loc>https://smatminerals.com/catalogo/e4147/</loc></url>',
      '<url><loc>https://smatminerals.com/cotizar/</loc></url>',
      '<url><loc>https://smatminerals.com/acuse/</loc></url>',
      '</urlset>',
    ].join('');
    const payload = buildIndexNowPayloadFromXml({ xmlText: fakeXml, keyText });
    assert.equal(payload.host, 'smatminerals.com');
    assert.deepEqual(payload.urlList, [
      'https://smatminerals.com/',
      'https://smatminerals.com/catalogo/e4147/',
    ]);
  });

  test('SLICE-VIS-04: ProductDetailIsland incluye etiqueta [SMAT-DGO | REF: ...] en WhatsApp', () => {
    const pdpSrc = fs.readFileSync(
      path.join(SITE_ROOT, 'src/components/islands/ProductDetailIsland.astro'),
      'utf8'
    );
    assert.ok(pdpSrc.includes('[SMAT-DGO | REF: ${refRoute}]'), 'waInitialMsg debe llevar trazabilidad REF de ruta');
  });
});

describe('v15.0 Fase 2 — Schema Product sin InStock, Titulos MX, Sitemap Hreflang y llms.txt Zero-BOM', () => {
  test('SLICE-VIS-05: buildProductSchemaNode emite Product con MPN/Weight sin precio ficticio ni InStock', () => {
    const quickSkus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const skuNode = buildProductSchemaNode({
      sku: quickSkus[1],
      lang: 'es',
      canonicalPath: `/productos/${quickSkus[1].slug_es}/`,
      imagePath: `/images/productos/${quickSkus[1].slug_es}.webp`,
    });
    assert.equal(skuNode['@type'], 'Product');
    assert.equal(skuNode.offers.price, undefined, 'No se debe inventar precio numerico en Product.offers');
    assert.notEqual(skuNode.offers.availability, 'https://schema.org/InStock', 'Zero Inventory: sin InStock');
    assert.ok(skuNode.mpn);
    assert.ok(skuNode.image.startsWith('https://smatminerals.com/images/'));
  });

  test('SLICE-VIS-06A/06B/07: Titulos MX sin Stock Durango y hreflang en rutas localizadas', () => {
    const titleEs = buildProductSeoTitle({ title: 'Impulsor Cerrado', code: 'E4147', lang: 'es' });
    assert.ok(titleEs.includes('México') && titleEs.includes('Durango'));
    assert.equal(titleEs.includes('Stock Durango'), false);
    assert.equal(titleEs.includes('Compra Rápida'), false);

    const homeEs = fs.readFileSync(path.join(SITE_ROOT, 'src/pages/index.astro'), 'utf8');
    assert.ok(homeEs.includes('México') && homeEs.includes('Durango'));

    const pdpSlugSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/pages/productos/[slug].astro'), 'utf8');
    assert.equal(pdpSlugSrc.includes('Compra Rápida'), false);
    assert.ok(pdpSlugSrc.includes('productSchema={productSchema}'));
    assert.ok(pdpSlugSrc.includes('ogImage={primaryOgImage}'));

    const quickSkus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const pairMap = buildSitemapHreflangMap({ catalogSkus: quickSkus, atomicParts: [], guides: [] });
    const links = resolveSitemapHreflangLinks('https://smatminerals.com/bombeo/', pairMap);
    assert.ok(Array.isArray(links) && links.length === 3);
    assert.equal(links[1].url, 'https://smatminerals.com/en/pumping/');
  });

  test('SLICE-VIS-08: sync_llms_txt emite v15.0, familias comprables, privateList y 0 marcas externas ni BOM', () => {
    const company = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/company.json'), 'utf8'));
    const quickSkus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const { llmsTxt, llmsFullTxt } = buildLlmsManifests({ company, quickSkus, guidesDoc: { guides: [] } });
    assert.ok(llmsTxt.includes('v15.0'));
    assert.ok(llmsTxt.includes(`${quickSkus.length} families`));
    assert.ok(llmsTxt.includes('privateList=1'));
    assert.equal(llmsTxt.includes('Durango Stock'), false);
    assert.equal(/\b(WEG|Siemens|Baldor|Timken|SKF|Warman|Metso|Weir|Tyler)\b/i.test(llmsFullTxt), false);
  });
});

describe('v15.0 Fase 3 — Zero BOM, Manual A4 y 4 Guias por Mineralogia', () => {
  test('SLICE-VIS-09: Catálogo referencial válido sin atomic_parts.json', () => {
    assert.equal(fs.existsSync(path.join(SITE_ROOT, 'data/atomic_parts.json')), false);
    const integrity = verifyCatalogReferentialIntegrity();
    assert.equal(integrity.valid, true, 'verifyCatalogReferentialIntegrity debe mantenerse valido');
  });

  test('SLICE-VIS-10/11: corredores de flete Durango y specSheetPrint.css integrados en ProductDetailIsland', () => {
    assert.ok(DURANGO_FREIGHT_CORRIDORS.length >= 4);

    const printCss = fs.readFileSync(path.join(SITE_ROOT, 'src/styles/specSheetPrint.css'), 'utf8');
    assert.ok(printCss.includes('@media print') && printCss.includes('.smat-print-approval-box'));
    const pdpSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/islands/ProductDetailIsland.astro'), 'utf8');
    assert.ok(pdpSrc.includes('specSheetPrint.css') && pdpSrc.includes('smat-print-approval-box'));
  });

  test('SLICE-VIS-12/13: 4 guias mineralogicas con contenido tecnico distinto (anti-doorway) y enlaces validos', () => {
    const guidesDoc = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/mining_districts_guides.json'), 'utf8'));
    assert.equal(guidesDoc.guides.length, 4);
    const mechanisms = new Set(guidesDoc.guides.map((g) => g.failure_mechanism_es));
    const mineralogies = new Set(guidesDoc.guides.map((g) => g.mineralogy_es));
    assert.equal(mechanisms.size, 4, 'Cada guia debe analizar un mecanismo de falla distinto');
    assert.equal(mineralogies.size, 4, 'Cada guia debe describir una mineralogia distinta');
    for (const g of guidesDoc.guides) {
      assert.ok(Array.isArray(g.linked_products) && g.linked_products.length === 4);
    }
    const footerSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/Footer.astro'), 'utf8');
    assert.ok(footerSrc.includes('/cobertura/') && footerSrc.includes('/en/coverage/'));
  });
});

describe('v12.0 Fase 4 — Auditoria Estática y Compilado dist/ + Playbook Externo', () => {
  test('SLICE-VIS-14/15: Playbook v12 existe y dist/ verifica zero-redirect 404, Product Schema, noindex y sitemap hreflang', () => {
    const playbookPath = path.resolve(SITE_ROOT, '../inventario/playbook_visibilidad_y_prospeccion_mx_v12.md');
    assert.ok(fs.existsSync(playbookPath), 'Debe existir inventario/playbook_visibilidad_y_prospeccion_mx_v12.md');
    const pbText = fs.readFileSync(playbookPath, 'utf8');
    assert.ok(pbText.includes('Mariano Salas #114') && pbText.includes('230') && pbText.includes('smat-indexnow-key.txt'));

    const llmsTxt = fs.readFileSync(path.join(SITE_ROOT, 'public/llms.txt'), 'utf8');
    const llmsFull = fs.readFileSync(path.join(SITE_ROOT, 'public/llms-full.txt'), 'utf8');
    assert.ok(llmsTxt.includes('v15.0') && llmsTxt.includes('/cobertura/'));
    assert.equal(/\b(WEG|Siemens|Baldor|Timken|SKF|Warman|Metso|Weir|Tyler)\b/i.test(llmsFull), false);

    const distIndexPath = path.join(SITE_ROOT, 'dist/index.html');
    const syncLlmsPath = path.join(SITE_ROOT, 'tools/sync_llms_txt.mjs');
    if (fs.existsSync(distIndexPath) && fs.statSync(distIndexPath).mtimeMs >= fs.statSync(syncLlmsPath).mtimeMs) {
      const homeHtml = fs.readFileSync(distIndexPath, 'utf8');
      assert.equal(homeHtml.includes('window.location.replace'), false, 'dist/index.html no debe contener auto-redirect JS');
      assert.ok(homeHtml.includes('México'), 'dist/index.html debe incluir enfoque México');

      const pdpHtml = fs.readFileSync(path.join(SITE_ROOT, 'dist/productos/impulsor-bomba-lodos-serie-ah/index.html'), 'utf8');
      assert.ok(pdpHtml.includes('"@type":"Product"'), 'PDP debe emitir JSON-LD Product');
      assert.equal(pdpHtml.includes('https://schema.org/InStock'), false, 'Zero Inventory: PDP no debe emitir schema.org/InStock');
      assert.ok(
        pdpHtml.includes('<meta property="og:image" content="https://smatminerals.com/images/productos/impulsor-bomba-lodos-serie-ah.webp">'),
        'PDP debe emitir meta og:image propio y no og-card.jpg'
      );

      assert.equal(fs.existsSync(path.join(SITE_ROOT, 'dist/catalogo/e4075/index.html')), false, 'Ruta BOM retirada no debe generarse en dist/');

      const acuseHtml = fs.readFileSync(path.join(SITE_ROOT, 'dist/acuse/index.html'), 'utf8');
      assert.ok(acuseHtml.includes('noindex, follow'), 'dist/acuse/index.html debe declarar noindex, follow');

      const sitemapXml = fs.readFileSync(path.join(SITE_ROOT, 'dist/sitemap-0.xml'), 'utf8');
      assert.ok(sitemapXml.includes('https://smatminerals.com/cobertura/'));
      assert.ok(sitemapXml.includes('https://smatminerals.com/guias/desgaste-pirita-silice-durango-zacatecas/'));
      assert.equal(sitemapXml.includes('https://smatminerals.com/cotizar/'), false, 'sitemap no debe incluir /cotizar/');
      assert.ok(
        sitemapXml.includes('hreflang="en-US" href="https://smatminerals.com/en/pumping/"'),
        'sitemap debe emitir pares xhtml:link hreflang en rutas localizadas'
      );
    }
  });
});
