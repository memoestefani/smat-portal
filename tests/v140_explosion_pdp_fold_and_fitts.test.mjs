import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function readSiteFile(relPath) {
  return fs.readFileSync(path.join(SITE_ROOT, relPath), 'utf8');
}

test('V140-B1..B4: Explosión BOM en /bombeo/, 5 zonas, calculadoras visibles y Home 1 CTA', () => {
  const pumpingHub = readSiteFile('src/components/islands/PumpingHubIsland.astro');
  assert.ok(pumpingHub.includes('PumpAssemblyReport'), 'PumpingHubIsland debe montar PumpAssemblyReport');

  const report = readSiteFile('src/components/PumpAssemblyReport.astro');
  assert.ok(report.includes('id="bom-explosion-explorer"'), 'PumpAssemblyReport debe exponer #bom-explosion-explorer');
  assert.ok(report.includes('data-bom-series-btn'), 'PumpAssemblyReport debe filtrar por serie AH');
  assert.ok(report.includes('data-bom-zone-btn'), 'PumpAssemblyReport debe filtrar por zona BOM');
  assert.ok(report.includes('data-add-fastener-kit'), 'PumpAssemblyReport debe incluir botón de kit completo de tornillería');
  assert.ok(report.includes('getBomCompositeKits'), 'PumpAssemblyReport debe mostrar kits 5:5:4 separados A05 vs R55');
  for (const zone of ['Frame / Baleros', 'Sello', 'Desgaste', 'Carcasa', 'Tornillería']) {
    assert.ok(report.includes(zone), `PumpAssemblyReport debe incluir la zona BOM "${zone}"`);
  }

  for (const [rel, accId] of [
    ['src/components/islands/PumpingAssistantStratum2.astro', 'bombeo-calculator-accordion'],
    ['src/components/islands/CycloneScreenIsland.astro', 'cyc-sim-accordion'],
    ['src/components/islands/ProcessControlIsland.astro', 'met-sim-accordion'],
  ]) {
    const src = readSiteFile(rel);
    assert.match(src, new RegExp(`<(?:section|div)[^>]*id="${accId}"`), `${rel} #${accId} debe ser visible sin <details> cerrado`);
  }

  const home = readSiteFile('src/components/islands/HomeLandingIsland.astro');
  const heroMatch = home.match(/<div class="hero-actions">([\s\S]*?)<\/div>/);
  assert.ok(heroMatch, 'HomeLandingIsland debe declarar .hero-actions');
  const heroCtas = heroMatch[1].match(/<a\b/g) || [];
  assert.equal(heroCtas.length, 1, 'HomeLandingIsland .hero-actions debe tener exactamente 1 CTA primario');
  assert.ok(home.includes('/bombeo/#bom-explosion-explorer'), 'HomeLandingIsland debe enlazar a /bombeo/#bom-explosion-explorer');
});

test('V140-B5..B8: Desacople PDP atómica, subtítulo OC bilingüe, compresión 393x852 y Fitts 48px', () => {
  const detail = readSiteFile('src/components/islands/ProductDetailIsland.astro');
  assert.ok(detail.includes('deriveAtomicConfig'), 'ProductDetailIsland debe derivar configuración atómica sin heredar mezclas del padre');
  assert.ok(detail.includes('buyBoxSku'), 'ProductDetailIsland debe construir buyBoxSku desacoplado para partes atómicas');
  assert.ok(detail.includes('clipChipLabel'), 'ProductDetailIsland debe recortar etiquetas de selector <= 24 chars');
  assert.ok(detail.includes('altLangSubtitle'), 'ProductDetailIsland debe pasar subtítulo OC bilingüe a ProductBuyBox');

  const buyBox = readSiteFile('src/components/ProductBuyBox.astro');
  assert.ok(buyBox.includes('smat-slug-oc-subtitle'), 'ProductBuyBox debe renderizar .smat-slug-oc-subtitle');

  const slugCss = readSiteFile('src/styles/productSlugSolar.css');
  assert.ok(slugCss.includes('max-height: 144px'), 'productSlugSolar.css debe comprimir visor móvil a max-height: 144px para fold <= 740px/820px');
  assert.match(slugCss, /\.smat-slug-link-wa\s*\{[\s\S]*?min-height:\s*48px/, '.smat-slug-link-wa debe mantener min-height: 48px');
  assert.match(slugCss, /\.smat-slug-link-workbench\s*\{[\s\S]*?min-height:\s*48px/, '.smat-slug-link-workbench debe mantener min-height: 48px');

  const qcard = readSiteFile('src/components/ProductQuickCard.astro');
  assert.ok(qcard.includes('max-height: 144px'), 'ProductQuickCard scoped CSS debe alinear max-height: 144px móvil');
  assert.match(qcard, /\.smat-qcard-config-select\s*\{[^}]*min-height:\s*48px/, '.smat-qcard-config-select debe medir >= 48px');

  for (const rel of [
    'src/components/Footer.astro',
    'src/components/CaseCards.astro',
    'src/components/Header.astro',
    'src/styles/storefront-layout.css',
    'src/styles/base-reset.css',
  ]) {
    const cssOwner = readSiteFile(rel);
    assert.ok(cssOwner.includes('48px'), `${rel} debe aplicar piso táctil Fitts >= 48px`);
  }
});
