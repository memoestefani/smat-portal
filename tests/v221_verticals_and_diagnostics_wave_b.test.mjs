import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveCalculatedKitFromState } from '../src/scripts/verticalCalculatedKitResolver.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function readSiteFile(relPath) {
  return fs.readFileSync(path.join(SITE_ROOT, relPath), 'utf8');
}

describe('V22 Wave B — Vertical Purchase-First, Dynamic Kits, P&ID Relocation & One-Tap Diagnostics', () => {
  it('B01: verticalCalculatedKitResolver computes dynamic kits without SMAT-FILT-* leaks in CTAs', () => {
    const pSmall = resolveCalculatedKitFromState('bombeo', { pipeSeries: '4x3', d80Microns: 90, solidsWeightPercent: 35 }, 'es');
    const pLarge = resolveCalculatedKitFromState('bombeo', { pipeSeries: '10x8', flowM3H: 1200, d80Microns: 450, materialKey: 'A05' }, 'es');
    assert.notDeepEqual(pSmall, pLarge);
    assert.equal(pSmall.materialCode, 'R55');
    assert.equal(pLarge.materialCode, 'A05');
    assert.equal(pLarge.items[0].qty, 2);

    const fSmall = resolveCalculatedKitFromState('filtracion', { plateWidthMm: 800, feedPressureBar: 10 }, 'es');
    const fLarge = resolveCalculatedKitFromState('filtracion', { plateWidthMm: 1500, feedPressureBar: 16 }, 'en');
    assert.equal(fSmall.items.length, 1);
    assert.equal(fLarge.items.length, 2);
    assert.equal(fLarge.ctaLabel.includes('SMAT-FILT-'), false);
    assert.equal(fSmall.ctaLabel.includes('SMAT-FILT-'), false);

    const bridgeSrc = readSiteFile('src/scripts/verticalStateAndCtaSyncBridge.js');
    assert.equal(bridgeSrc.includes('DEFAULT_CALCULATED_KIT_BY_VERTICAL'), false);
    assert.ok(bridgeSrc.includes('verticalCalculatedKitResolver.js'));
  });

  it('B02/B03: All 5 vertical islands place compact catalog anchor + storefront strip BEFORE engineering calculator', () => {
    const verticalChecks = [
      ['src/components/islands/PumpingHubIsland.astro', 'data-vertical-catalog-anchor="bombeo"', 'data-vertical-storefront-strip="bombeo"', '<PumpingAssistantStratum2'],
      ['src/components/islands/CycloneScreenIsland.astro', 'data-vertical-catalog-anchor="clasificacion"', 'data-vertical-storefront-strip="clasificacion"', 'marcy-3cup-cyclone-calculator'],
      ['src/components/islands/FlotationCalculatorIsland.astro', 'data-vertical-catalog-anchor="flotacion"', 'data-vertical-storefront-strip="flotacion"', 'flot-sim-accordion'],
      ['src/components/islands/FiltrationCalculatorIsland.astro', 'data-vertical-catalog-anchor="filtracion"', 'data-vertical-storefront-strip="filtracion"', 'filt-sim-accordion'],
      ['src/components/islands/ProcessControlIsland.astro', 'data-vertical-catalog-anchor="control"', 'data-vertical-storefront-strip="control"', 'met-sim-accordion'],
    ];
    for (const [rel, anchorToken, stripToken, calcToken] of verticalChecks) {
      const src = readSiteFile(rel);
      const anchorIdx = src.indexOf(anchorToken);
      const stripIdx = src.indexOf(stripToken);
      const calcIdx = src.indexOf(calcToken);
      assert.ok(anchorIdx > 0 && stripIdx > 0 && calcIdx > 0, `${rel} must contain anchor, storefront strip and calculator`);
      assert.ok(anchorIdx < stripIdx && stripIdx < calcIdx, `${rel} must render anchor + storefront strip BEFORE calculator`);
      assert.ok(src.includes('<ProductStorefrontCard'), `${rel} must render ProductStorefrontCard strip`);
    }

    const filtCore = readSiteFile('src/components/cores/FiltrationCore.astro');
    assert.equal(filtCore.includes('>SMAT-FILT-SHIFTER-CHAIN<'), false, 'FiltrationCore SSR must not expose raw SMAT-FILT-* code');
  });

  it('B04: P&ID CircuitNavigator moved into collapsible Catalog slot and removed from nosotros/about', () => {
    const catSrc = readSiteFile('src/components/islands/CatalogFacetedIsland.astro');
    const esAbout = readSiteFile('src/pages/nosotros.astro');
    const enAbout = readSiteFile('src/pages/en/about.astro');
    assert.ok(catSrc.includes('<CircuitNavigator lang={lang} />'));
    assert.ok(catSrc.includes('id="catalog-circuit-navigator-drawer"'));
    assert.equal(esAbout.includes('CircuitNavigator'), false);
    assert.equal(enAbout.includes('CircuitNavigator'), false);

    const circNav = readSiteFile('src/components/CircuitNavigator.astro');
    assert.equal(circNav.includes('equipo='), false, 'CircuitNavigator debe usar SKUs SSOT, no query equipo= huerfano');
  });

  it('B05: DiagnosticsHub uses 5 one-tap pills, routes Unlisted to ?mode=lista, drops duplicate bindAtomicPartTrayButtons & < 400 LOC', () => {
    const diagSrc = readSiteFile('src/components/DiagnosticsHub.astro');
    const lineCount = diagSrc.split(/\r?\n/).length;
    assert.ok(lineCount < 400, `DiagnosticsHub.astro CSS extracted must keep file < 400 LOC (actual: ${lineCount})`);
    assert.equal(diagSrc.includes('<select'), false, 'DiagnosticsHub must replace <select> with one-tap pills');
    const pillMatches = diagSrc.match(/class="diag-pill/g) || [];
    assert.equal(pillMatches.length, 5, 'DiagnosticsHub must render exactly 5 one-tap filter pills');
    assert.equal(diagSrc.includes('bindAtomicPartTrayButtons'), false, 'Bug #1 fix on DiagnosticsHub');
    assert.ok(diagSrc.includes('?mode=lista&origen=diagnostico#rfq'));
    assert.ok(diagSrc.includes('data-diag-private-fallback'));
    assert.ok(readSiteFile('src/styles/storefront-layout.css').includes('.diag-pill'));

    const diagJson = JSON.parse(readSiteFile('data/diagnostics.json'));
    const flotDiag = diagJson.diagnostics.find((d) => d.id === 'rotor_flotacion');
    assert.equal(flotDiag.photo_webp, '/images/productos/mecanismo-suspendido-flotacion-18sp-v2.webp');
    const diagCardSrc = readSiteFile('src/components/DiagnosticFailureCard.astro');
    assert.ok(diagCardSrc.includes('data-diag-size-select'), 'V25 B11: DiagnosticFailureCard habilita <select> inline de medida en tarjetas multi-talla');
    assert.ok(diagCardSrc.includes('data-quick-tray-add'), 'V25 B11: Diagnóstico permite + Agregar directo tras elegir medida');
    assert.equal(diagCardSrc.includes('diag-quick-add-drawer'), false, 'V26: Diagnóstico elimina wrapper <details> para selección y agregado en 1 clic');
    const pumpIsland = readSiteFile('src/components/islands/PumpingHubIsland.astro');
    assert.equal(pumpIsland.includes('.slice(0, 4)'), false, 'V25 B09: /bombeo/ exhibe el 100% de sus SKUs sin recorte slice(0,4)');
    const cycIsland = readSiteFile('src/components/islands/CycloneScreenIsland.astro');
    const flotIsland = readSiteFile('src/components/islands/FlotationCalculatorIsland.astro');
    const filtIsland = readSiteFile('src/components/islands/FiltrationCalculatorIsland.astro');
    const procIsland = readSiteFile('src/components/islands/ProcessControlIsland.astro');
    for (const [name, src] of [['Cyclone', cycIsland], ['Flotation', flotIsland], ['Filtration', filtIsland], ['Process', procIsland], ['Pumping', pumpIsland]]) {
      assert.ok(src.includes('compact={true}'), `${name} debe pasar compact={true} a VerticalPageHeader`);
      assert.equal(src.includes('RfqSkus'), false, `${name} no debe conservar arrays muertos *RfqSkus`);
      assert.equal(src.includes('?avenida='), false, `${name} no debe exponer enlaces circulares hacia Catálogo`);
    }
    assert.ok(filtIsland.includes('data-vertical-catalog-anchor="filtracion"'), 'Filtración usa enlace compacto a /catalogo/?area=filtracion');
    const homeSrcV26 = readSiteFile('src/components/islands/HomeLandingIsland.astro');
    assert.equal(homeSrcV26.includes('smat-home-hero-thumbs'), false, 'Portada V26 elimina miniaturas aplastadas de 64px');
    const storefrontCss = readSiteFile('src/styles/storefront-layout.css');
    assert.ok(storefrontCss.includes('max-width: 780px'), '.smat-featured-row-list evita tarjeta estirada en /flotacion/');
  });
});
