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

function countSpanishSyllables(word) {
  const clean = String(word || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-záéíóúüñ]/g, '');
  if (!clean) return 0;
  const groups = clean.match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
}

function computeFernandezHuerta(text) {
  const sentences = String(text || '').split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const words = String(text || '').trim().split(/\s+/).filter((w) => /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(w));
  if (!words.length || !sentences.length) return 0;
  const syllables = words.reduce((acc, w) => acc + countSpanishSyllables(w), 0);
  return 206.84 - 0.6 * ((syllables / words.length) * 100) - 1.02 * (words.length / sentences.length);
}

test('V15-B01..B04: Poda /bombeo/, 0 SIBLING_DUPLICATE_HANDLER en CircuitNavigator y calculadoras opt-in', () => {
  const pumpingHub = readSiteFile('src/components/islands/PumpingHubIsland.astro');
  assert.ok(pumpingHub.includes('ProductStorefrontCard') && pumpingHub.includes('PumpingAssistantStratum2'));

  const stratum2 = readSiteFile('src/components/islands/PumpingAssistantStratum2.astro');
  assert.match(stratum2, /<details[^>]*id="bombeo-calculator-accordion"/, 'Calculadora de bombeo debe ir en <details> opt-in');
  assert.equal(stratum2.includes('fichas-atomicas'), false);
  assert.equal(stratum2.includes('DAM005'), false);

  const circuitNav = readSiteFile('src/components/CircuitNavigator.astro');
  assert.ok(circuitNav.split(/\r?\n/).length < 320, 'CircuitNavigator.astro debe ser < 320 LOC');
  assert.ok(circuitNav.includes('data-rfq-role') && circuitNav.includes('root.addEventListener(\'click\''));
  assert.equal(circuitNav.includes('stock-badge'), false, 'CircuitNavigator no debe mostrar stock-badge');

  const home = readSiteFile('src/components/islands/HomeLandingIsland.astro');
  const heroMatch = home.match(/<div class="hero-actions">([\s\S]*?)<\/div>/);
  assert.ok(heroMatch, 'HomeLandingIsland debe declarar .hero-actions');
  assert.equal((heroMatch[1].match(/<a\b/g) || []).length, 1, 'HomeLandingIsland .hero-actions debe tener exactamente 1 CTA primario');
  assert.equal(home.includes('bom-explosion-explorer'), false);
  assert.equal(home.includes('SMAT-LAB-MARCY-1000'), false, 'Home no debe destacar familia pending_durango_shoot');
});

test('V15-B03..B08: Buy Box Tamaño x Material, ergonomia movil 393px, Fitts >= 48px y FH >= 55.0', () => {
  const detail = readSiteFile('src/components/islands/ProductDetailIsland.astro');
  assert.equal(detail.includes('deriveAtomicConfig'), false);
  assert.ok(
    readSiteFile('src/scripts/pdpBuyBoxController.js').includes('evaluateVariantConstraints') &&
      readSiteFile('src/scripts/quickProductsCatalog.js').includes('resolveBuyableVariant')
  );

  const buyBox = readSiteFile('src/components/ProductBuyBox.astro');
  assert.ok(buyBox.includes('data-product-buybox="v15"'));
  assert.ok(buyBox.includes('smat-slug-mat-pills'));

  const pumpCore = readSiteFile('src/components/cores/PumpingHydraulicsCore.astro');
  assert.match(pumpCore, /#wb-strict-blind-check\s*\{[\s\S]*?width:\s*48px/, '#wb-strict-blind-check debe tener hit target >= 48x48 px');
  assert.equal(pumpCore.includes('Stock Local'), false);

  const cycCore = readSiteFile('src/components/cores/CycloneScreenCore.astro');
  assert.ok(cycCore.includes('overflow-wrap: anywhere'), 'CycloneScreenCore debe evitar truncamiento en móvil');

  const slugCss = readSiteFile('src/styles/productSlugSolar.css');
  assert.ok(slugCss.includes('aspect-ratio: 4 / 3'), 'productSlugSolar.css V16 debe preservar proporción 4:3 sin recorte panorámico en móvil');
  assert.equal(slugCss.includes('grid-template-columns: minmax(0, 1fr) 74px'), false, 'No debe estrechar #slug-qty-input en track 74px');
  assert.ok(slugCss.includes('max-width: 96px'));

  const footer = readSiteFile('src/components/Footer.astro');
  assert.equal(footer.includes('/catalogo/d075c21/'), false, 'Footer no debe enlazar a ruta BOM retirada');
  const descMatch = footer.match(/años de apoyo técnico[\s\S]*?mina\./);
  assert.ok(descMatch, 'Footer.astro debe incluir descripción legible en español');
  const renderedDesc = descMatch[0].replace(/\$\{[^}]+\}/g, 'Durango');
  assert.ok(computeFernandezHuerta(renderedDesc) >= 55.0, `FH en Footer debe ser >= 55.0`);
});
