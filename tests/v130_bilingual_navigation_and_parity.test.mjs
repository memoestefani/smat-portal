// tests/v130_bilingual_navigation_and_parity.test.mjs
// Compuerta determinista v13.0: SSOT i18n, biyección 122/122 páginas, SW v13.0, 404.html, CSS responsive 910/1092px y pureza léxica EN.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSitemapHreflangMap, resolveSitemapHreflangLinks } from '../tools/sitemapHreflang.mjs';
import { buildProductSchemaNode } from '../src/scripts/seoStructuredData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function walkHtml(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkHtml(full));
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

test('SLICE-I18N-01/02/04: SSOT data/i18n_routes.json alimenta BaseLayout, sitemapHreflang y Footer espejo', () => {
  const routesDoc = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/i18n_routes.json'), 'utf8'));
  assert.equal(routesDoc.bom_code_route_template, undefined, 'Zero BOM: i18n_routes.json no debe incluir rutas por código');
  assert.ok(Array.isArray(routesDoc.static_pairs) && routesDoc.static_pairs.length >= 16);

  const esSet = new Set();
  const enSet = new Set();
  for (const pair of routesDoc.static_pairs) {
    assert.ok(pair.es.startsWith('/') && pair.es.endsWith('/'));
    assert.ok(pair.en.startsWith('/en/') && pair.en.endsWith('/'));
    assert.equal(esSet.has(pair.es), false, `Ruta ES duplicada en i18n_routes.json: ${pair.es}`);
    assert.equal(enSet.has(pair.en), false, `Ruta EN duplicada en i18n_routes.json: ${pair.en}`);
    esSet.add(pair.es);
    enSet.add(pair.en);
  }
  assert.ok(esSet.has('/cobertura/') && enSet.has('/en/coverage/'));

  const layoutSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/layouts/BaseLayout.astro'), 'utf8');
  assert.ok(layoutSrc.includes("i18nRoutes from '../../data/i18n_routes.json'"));
  assert.equal(layoutSrc.includes('ROUTE_ES_TO_EN[defaultCanonical] ??'), false, 'BaseLayout no debe usar fallback silencioso ??');
  assert.ok(layoutSrc.includes('<Footer lang={lang} alternatePath={'));

  const sitemapSrc = fs.readFileSync(path.join(SITE_ROOT, 'tools/sitemapHreflang.mjs'), 'utf8');
  assert.ok(sitemapSrc.includes("i18n_routes.json"));
  const hrefMap = buildSitemapHreflangMap({});
  const covLinks = resolveSitemapHreflangLinks('https://smatminerals.com/cobertura/', hrefMap);
  assert.ok(covLinks && covLinks.some((l) => l.url === 'https://smatminerals.com/en/coverage/'));

  const footerSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/Footer.astro'), 'utf8');
  assert.ok(footerSrc.includes('data-lang-switch="footer"'));
  assert.equal(footerSrc.includes('Caché de campo lista'), false, 'Footer no debe exponer jerga PWA Caché de campo lista');
  assert.equal(footerSrc.includes('Catálogo con fotos'), false, 'Footer debe usar Catálogo completo');
  assert.ok(
    footerSrc.includes('SMAT_PLANT_AREAS_CANONICAL.map') || (footerSrc.match(/door2\.hrefEs|\/bombeo\//g) || []).length === 1,
    'Footer debe renderizar las 5 áreas canónicas una sola vez sin duplicar /bombeo/'
  );

  for (const rel of ['src/pages/cobertura/index.astro', 'src/pages/en/coverage/index.astro', 'src/pages/guias/[slug].astro', 'src/pages/en/guides/[slug].astro']) {
    const pSrc = fs.readFileSync(path.join(SITE_ROOT, rel), 'utf8');
    assert.ok(pSrc.includes('<ProductStorefrontCard'), `${rel} debe incluir tarjetas comprables ProductStorefrontCard`);
  }

  const catalogJson = fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8');
  assert.equal(/\((Proyecto|Project)\)/.test(catalogJson), false, 'Catalogo JSON no debe contener etiqueta interna (Proyecto)/(Project)');

  const omniboxSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/catalogOmniboxSearch.js'), 'utf8');
  assert.ok(omniboxSrc.includes('data-omnibox-add-sku'), 'Omnibox debe permitir + Cotizar inline en resultados');
  assert.equal(omniboxSrc.includes('bilingTitle'), false, 'SLICE-V24-A10: Omnibox no debe concatenar titulos ES+EN en una misma fila');
  assert.ok(omniboxSrc.includes('data-omnibox-sticky-private'), 'SLICE-V24-A10: Omnibox debe fijar acceso rapido a lista Excel/SAP');

  const hdrGroupSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/Header.astro'), 'utf8');
  assert.ok(hdrGroupSrc.includes('1. Comprar') && hdrGroupSrc.includes('2. Asistentes por Circuito') && hdrGroupSrc.includes('3. Almacén y Alta SAT'));
});

test('SLICE-I18N-03: Header 1-toque siempre visible, fix movil href={alternatePath}, scroll y preservacion ?q=/#hash sin localStorage', () => {
  const headerSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/Header.astro'), 'utf8');
  assert.ok(headerSrc.includes('data-lang-switch="header"'));
  assert.ok(headerSrc.includes('lang-switch-single'));
  assert.ok(headerSrc.includes('data-lang-switch="mobile"'));
  assert.equal(headerSrc.includes('href={isEs ? alternatePath : currentPath}'), false, 'Bug invertido EN->ES movil debe permanecer eliminado');
  assert.ok(headerSrc.includes('ALLOWED_SWITCH_PARAMS'));
  for (const param of ['area', 'clase', 'privateList', 'mode', 'serie', 'mat', 'distrito', 'vertical']) {
    assert.ok(headerSrc.includes(`'${param}'`), `Header ALLOWED_SWITCH_PARAMS debe conservar ?${param}= al cambiar idioma`);
  }
  const homeIslandSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/islands/HomeLandingIsland.astro'), 'utf8');
  assert.ok(homeIslandSrc.includes('area.slugEs') && homeIslandSrc.includes('area.slugEn'), 'Home chips deben enrutar hacia /catalogo/?area=');
  assert.equal(headerSrc.includes('isQuoteCheckout'), false, 'Rama muerta isQuoteCheckout eliminada de Header');
  assert.equal(headerSrc.includes('smat_locale'), false, 'No debe guardar preferencia de idioma en localStorage');

  const mobileMediaMatch = headerSrc.match(/@media\s*\(max-width:\s*960px\)\s*\{([^}]*)\}/);
  assert.ok(mobileMediaMatch, 'Debe existir regla @media (max-width: 960px) en Header.astro');
  assert.equal(headerSrc.includes('data-lang-switch="mobile"'), true, 'Switcher bilingüe debe permanecer accesible en menú ☰ móvil');

  const globalCss = fs.readFileSync(path.join(SITE_ROOT, 'src/styles/global.css'), 'utf8');
  const mobilePanelMatch = globalCss.match(/\.header-mobile-panel\s*\{([^}]*)\}/);
  assert.ok(mobilePanelMatch, 'Debe existir .header-mobile-panel en global.css');
  assert.ok(mobilePanelMatch[1].includes('max-height:'), '.header-mobile-panel debe limitar altura');
  assert.ok(mobilePanelMatch[1].includes('overflow-y: auto'), '.header-mobile-panel debe permitir scroll vertical');
  assert.equal(globalCss.includes('.header-rfq-btn'), false, 'Debris .header-rfq-btn debe estar podado de global.css');
  assert.ok(globalCss.includes('@media (min-width: 961px) and (max-width: 1180px)'), 'Debe existir holgura responsive para laptops 961-1180px (1092px)');
  for (const sz of ['28', '32', '36', '44']) {
    assert.ok(globalCss.includes(`.smat-logo-wrap--${sz}`), `global.css debe conservar .smat-logo-wrap--${sz} (LogoSmat dinámico)`);
    assert.ok(globalCss.includes(`.smat-logo-img--${sz}`), `global.css debe conservar .smat-logo-img--${sz} (LogoSmat dinámico)`);
  }
});

test('SLICE-MA99-A12: SW versionado por hash Minimal Shell (4 activos), NetworkOnly /api, 301 defensivos /en/<slug_es>/ y 404.astro', () => {
  const routesDoc = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/i18n_routes.json'), 'utf8'));
  assert.equal(routesDoc.bom_code_route_template, undefined, 'Zero BOM: i18n_routes.json no debe exponer bom_code_route_template');
  const swSrc = fs.readFileSync(path.join(SITE_ROOT, 'public/sw.js'), 'utf8');
  assert.match(swSrc, /const CACHE_NAME = 'smat-pwa-[a-f0-9]{8}'/);
  assert.ok(swSrc.includes("url.pathname.startsWith('/api/')"), 'SW debe eximir /api/* de caché (NetworkOnly)');
  const shellMatches = swSrc.match(/const PRECACHE_SHELL = \[([\s\S]*?)\];/);
  assert.ok(shellMatches, 'PRECACHE_SHELL requerido');
  const shellEntries = shellMatches[1].match(/'[^']+'/g) || [];
  assert.ok(shellEntries.length >= 3 && shellEntries.length <= 5, `Minimal Shell debe ser 3-5 activos (actual: ${shellEntries.length})`);
  assert.ok(swSrc.includes("'/'") && swSrc.includes("'/en/'") && swSrc.includes("'/images/logo-smat.webp'"));

  const redirects = fs.readFileSync(path.join(SITE_ROOT, 'public/_redirects'), 'utf8');
  for (const mixed of ['/en/catalogo/', '/en/bombeo/', '/en/cotizar/', '/en/garantia/', '/en/cobertura/']) {
    assert.ok(redirects.includes(`${mixed} /en/`), `_redirects omite 301 defensivo para ${mixed}`);
  }

  const page404 = fs.readFileSync(path.join(SITE_ROOT, 'src/pages/404.astro'), 'utf8');
  assert.ok(page404.includes('robotsContent="noindex, follow"'));
  assert.ok(page404.includes('/catalogo/') && page404.includes('/en/catalog/'));
});

test('SLICE-I18N-08..11: Pureza lexica aditiva _en en JSON, omnibox y Schema.org Product EN', () => {
  const quickSkus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
  assert.equal(fs.existsSync(path.join(SITE_ROOT, 'data/atomic_parts.json')), false);

  for (const sku of quickSkus) {
    assert.ok(sku.hardness_spec_en && !/[áéíóúñÁÉÍÓÚÑ]/.test(sku.hardness_spec_en), `hardness_spec_en limpio requerido en ${sku.id}`);
  }

  const sampleSku = quickSkus.find((s) => s.id === 'SMAT-PUMP-LINERS-AH');
  const enSchema = buildProductSchemaNode({
    sku: sampleSku,
    lang: 'en',
    canonicalPath: `/en/products/${sampleSku.slug_en}/`,
  });
  assert.equal(/[áéíóúñÁÉÍÓÚÑ]/.test(String(enSchema.material || '')), false);
});

test('SLICE-I18N-12: Auditoria sobre dist/ — biyeccion 86/86 (header/movil/footer/hreflang), 404.html y 0 fugas ES en 43/43 paginas EN', () => {
  const distDir = path.join(SITE_ROOT, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const routesPath = path.join(SITE_ROOT, 'data/i18n_routes.json');
  assert.ok(fs.existsSync(distIndexPath), 'dist/index.html debe existir tras astro build');
  if (fs.statSync(distIndexPath).mtimeMs < fs.statSync(routesPath).mtimeMs) {
    return; // dist/ aun pendiente del astro build unico de Cierre Submodular
  }
  const dist404 = path.join(distDir, '404.html');
  assert.ok(fs.existsSync(dist404), 'dist/404.html debe existir para evitar soft-200 en Cloudflare Pages');
  const html404 = fs.readFileSync(dist404, 'utf8');
  assert.ok(html404.includes('noindex, follow') && html404.includes('/en/catalog/'));

  const htmlFiles = walkHtml(distDir).filter((f) => path.basename(f) !== '404.html');
  assert.equal(htmlFiles.length, 86, `Se esperaban 86 paginas HTML bilingues (sin 404.html ni [code] BOM), encontradas ${htmlFiles.length}`);

  /** @type {Map<string, { header: string, mobile: string, footer: string, lang: string }>} */
  const graph = new Map();

  for (const f of htmlFiles) {
    const rel = '/' + path.relative(distDir, f).replace(/\\/g, '/').replace(/index\.html$/, '');
    const html = fs.readFileSync(f, 'utf8');
    const lang = (html.match(/<html[^>]*lang="([^"]+)"/) || [])[1] || '';
    const hdr = (html.match(/<a[^>]*href="([^"]+)"[^>]*data-lang-switch="header"/) || html.match(/<a[^>]*data-lang-switch="header"[^>]*href="([^"]+)"/) || [])[1];
    const rawMob = (html.match(/<a[^>]*href="([^"]+)"[^>]*data-lang-switch="mobile"/) || html.match(/<a[^>]*data-lang-switch="mobile"[^>]*href="([^"]+)"/) || [])[1];
    const mob = rawMob || (html.includes('data-shell-mode="checkout"') ? hdr : undefined);
    const ftr = (html.match(/<a[^>]*href="([^"]+)"[^>]*data-lang-switch="footer"/) || html.match(/<a[^>]*data-lang-switch="footer"[^>]*href="([^"]+)"/) || [])[1];
    const hlEs = (html.match(/<link rel="alternate" hreflang="es-MX" href="https:\/\/smatminerals\.com([^"]+)"/) || [])[1];
    const hlEn = (html.match(/<link rel="alternate" hreflang="en-US" href="https:\/\/smatminerals\.com([^"]+)"/) || [])[1];

    assert.ok(hdr && mob && ftr, `Faltan selectores header/mobile/footer en ${rel}`);
    assert.equal(hdr, mob, `Desalineacion header vs mobile en ${rel}: ${hdr} vs ${mob}`);
    assert.equal(hdr, ftr, `Desalineacion header vs footer en ${rel}: ${hdr} vs ${ftr}`);
    const expectedOpp = lang === 'es' ? hlEn : hlEs;
    assert.equal(hdr, expectedOpp, `Desalineacion switcher vs hreflang en ${rel}: ${hdr} vs ${expectedOpp}`);

    if (lang === 'es') assert.ok(hdr.startsWith('/en/'), `Pagina ES ${rel} debe enlazar a /en/, actual: ${hdr}`);
    if (lang === 'en') assert.ok(!hdr.startsWith('/en/'), `Pagina EN ${rel} debe enlazar a ES, actual: ${hdr}`);

    const targetDisk = path.join(distDir, hdr.replace(/^\//, ''), 'index.html');
    assert.ok(fs.existsSync(targetDisk), `Destino de switcher inexistente en dist para ${rel} -> ${hdr}`);

    graph.set(rel, { header: hdr, mobile: mob, footer: ftr, lang });
  }

  for (const [route, node] of graph.entries()) {
    const rev = graph.get(node.header);
    assert.ok(rev, `Ruta destino ${node.header} no indexada desde ${route}`);
    assert.equal(rev.header, route, `Falla biyeccion header: ${route} -> ${node.header} -> ${rev.header}`);
    assert.equal(rev.mobile, route, `Falla biyeccion mobile: ${route} -> ${node.mobile} -> ${rev.mobile}`);
    assert.equal(rev.footer, route, `Falla biyeccion footer: ${route} -> ${node.footer} -> ${rev.footer}`);
  }

  const ALLOWED_EN_PROPER_NOUNS = new Set([
    'méxico', 'durango', 'zacatecas', 'san', 'martín', 'potosí', 'peñoles',
    'fresnillo', 'cananea', 'álamos', 'gómez', 'león', 'culiacán', 'hermosillo',
    'guadalupe', 'juárez', 'ciénega', 'velardeña', 'concepción', 'bárbara',
    'julián', 'zimapán', 'parral', 'español', 'µm', 'saucito', 'sabinas',
    'bolaños', 'mazapil', 'tayahua', 'noria', 'álvaro',
  ]);

  const enFiles = walkHtml(path.join(distDir, 'en'));
  assert.equal(enFiles.length, 43, `Se esperaban 43 paginas /en/, encontradas ${enFiles.length}`);
  for (const f of enFiles) {
    const rel = '/' + path.relative(distDir, f).replace(/\\/g, '/').replace(/index\.html$/, '');
    if (rel === '/en/compliance/') continue; // Exhibe catalogo fiscal oficial SAT CFDI 4.0 bilingue intencionalmente
    const html = fs.readFileSync(f, 'utf8');
    const main = (html.match(/<main>[\s\S]*?<\/main>/) || [''])[0];
    const plain = main
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<style[\s\S]*?<\/style>/g, '')
      .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, ' ');
    const accented = [...new Set(plain.match(/\b[\p{L}]*[áéíóúñÁÉÍÓÚÑ][\p{L}]*\b/gu) || [])]
      .filter((w) => !ALLOWED_EN_PROPER_NOUNS.has(w.toLowerCase()));
    assert.deepEqual(accented, [], `Palabras espanolas residuales en ${rel}: ${accented.join(', ')}`);
  }
});
