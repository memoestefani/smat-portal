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

  it('B02/B03: All 5 vertical islands place ProductStorefrontCard shelf BEFORE engineering calculator', () => {
    const verticalChecks = [
      ['src/components/islands/PumpingHubIsland.astro', '<ProductStorefrontCard', '<PumpingAssistantStratum2'],
      ['src/components/islands/CycloneScreenIsland.astro', '<ProductStorefrontCard', 'marcy-3cup-cyclone-calculator'],
      ['src/components/islands/FlotationCalculatorIsland.astro', '<ProductStorefrontCard', 'flot-sim-accordion'],
      ['src/components/islands/FiltrationCalculatorIsland.astro', '<ProductStorefrontCard', 'filt-sim-accordion'],
      ['src/components/islands/ProcessControlIsland.astro', '<ProductStorefrontCard', 'met-sim-accordion'],
    ];
    for (const [rel, cardToken, calcToken] of verticalChecks) {
      const src = readSiteFile(rel);
      const cardIdx = src.indexOf(cardToken);
      const calcIdx = src.indexOf(calcToken);
      assert.ok(cardIdx > 0 && calcIdx > 0, `${rel} must contain both ${cardToken} and ${calcToken}`);
      assert.ok(cardIdx < calcIdx, `${rel} must render ProductStorefrontCard BEFORE calculator (${cardIdx} < ${calcIdx})`);
    }

    const filtCore = readSiteFile('src/components/cores/FiltrationCore.astro');
    assert.equal(filtCore.includes('>SMAT-FILT-SHIFTER-CHAIN<'), false, 'FiltrationCore SSR must not expose raw SMAT-FILT-* code');
  });

  it('B04: P&ID CircuitNavigator moved out of /catalogo/ into nosotros.astro and en/about.astro', () => {
    const catSrc = readSiteFile('src/components/islands/CatalogFacetedIsland.astro');
    const esAbout = readSiteFile('src/pages/nosotros.astro');
    const enAbout = readSiteFile('src/pages/en/about.astro');
    assert.equal(catSrc.includes('CircuitNavigator'), false);
    assert.ok(esAbout.includes('<CircuitNavigator lang="es" />'));
    assert.ok(enAbout.includes('<CircuitNavigator lang="en" />'));
  });

  it('B05: DiagnosticsHub uses 5 one-tap pills, routes Unlisted to ?privateList=1, drops duplicate bindAtomicPartTrayButtons & < 400 LOC', () => {
    const diagSrc = readSiteFile('src/components/DiagnosticsHub.astro');
    const lineCount = diagSrc.split(/\r?\n/).length;
    assert.ok(lineCount < 400, `DiagnosticsHub.astro CSS extracted must keep file < 400 LOC (actual: ${lineCount})`);
    assert.equal(diagSrc.includes('<select'), false, 'DiagnosticsHub must replace <select> with one-tap pills');
    const pillMatches = diagSrc.match(/class="diag-pill/g) || [];
    assert.equal(pillMatches.length, 5, 'DiagnosticsHub must render exactly 5 one-tap filter pills');
    assert.equal(diagSrc.includes('bindAtomicPartTrayButtons'), false, 'Bug #1 fix on DiagnosticsHub');
    assert.ok(diagSrc.includes('?privateList=1&origen=diagnostico#rfq'));
    assert.ok(readSiteFile('src/styles/storefront-layout.css').includes('.diag-pill'));
  });
});
