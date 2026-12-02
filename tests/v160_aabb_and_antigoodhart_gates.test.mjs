import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSkuStorefrontAction } from '../src/scripts/quickProductsCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function walkHtmlFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkHtmlFiles(full, out);
    else if (ent.isFile() && ent.name.endsWith('.html')) out.push(full);
  }
  return out;
}

describe('V16 Anti-Goodhart, Debris Closure & Buy Box AABB Contract', () => {
  it('DEB-V16-01..06 cerrados: sin FastLaneBomBar, tarjetas clonadas ni props muertas INV-ERG-26', () => {
    assert.equal(
      fs.existsSync(path.join(SITE_ROOT, 'src/components/wizard/FastLaneBomBar.astro')),
      false,
      'FastLaneBomBar.astro debe estar eliminado (DEB-V16-01)'
    );

    const qw = fs.readFileSync(path.join(SITE_ROOT, 'src/components/QuoteWizard.astro'), 'utf8');
    assert.match(qw, /id="qw-private-parts-input"/);
    assert.ok(!qw.includes('wb-empty-starter-card'), 'wb-empty-starter-card duplicado debe estar eliminado');
    assert.ok(!qw.includes('wb-header-durango-thumb'), 'wb-header-durango-thumb duplicado debe estar eliminado');
    assert.ok(!qw.includes('workbench-header-photo'), 'DEB-V17-04: miniatura flotante desconectada retirada de cabecera desktop');

    const home = fs.readFileSync(path.join(SITE_ROOT, 'src/components/islands/HomeLandingIsland.astro'), 'utf8');
    assert.ok(!home.includes('home-project-equipment'), 'ERG-SMAT-003/004: #home-project-equipment duplicado debe estar eliminado');
    assert.ok(home.includes('almacen-bomba-zvz-patio.webp'), 'Hero principal debe usar fotografía limpia de patio Durango');

    const flot = fs.readFileSync(path.join(SITE_ROOT, 'src/components/islands/FlotationCalculatorIsland.astro'), 'utf8');
    assert.ok(!flot.includes('<article class="smat-sf-card"'), 'DEB-V16-02: sin tarjeta hardcodeada en FlotationCalculatorIsland');

    const catalogVm = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/catalogFacetedViewModel.js'), 'utf8');
    for (const deadProp of ['atomicPartsCount', 'bomAtomsCount', 'bomSeries', 'bomKits', 'wetEndMaterialsList']) {
      assert.ok(!catalogVm.includes(deadProp), `INV-ERG-26 prop muerta '${deadProp}' no debe reaparecer en catalogFacetedViewModel.js`);
    }
    const acuseCtrl = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/acuseSheetController.js'), 'utf8');
    for (const deadAcuse of ['emptyHeadline', 'emptyBody']) {
      assert.ok(!acuseCtrl.includes(deadAcuse), `INV-ERG-26 prop muerta '${deadAcuse}' no debe reaparecer en acuseSheetController.js`);
    }
  });

  it('D01/D02/D10: Buy Box no colapsado, galería visible y VerticalPageHeader adoptado en las 5 verticales', () => {
    const buybox = fs.readFileSync(path.join(SITE_ROOT, 'src/components/ProductBuyBox.astro'), 'utf8');
    const qcard = fs.readFileSync(path.join(SITE_ROOT, 'src/components/ProductQuickCard.astro'), 'utf8');
    const slugCss = fs.readFileSync(path.join(SITE_ROOT, 'src/styles/productSlugSolar.css'), 'utf8');

    assert.match(buybox, /smat-slug-buybox-top-row/);
    assert.match(buybox, /smat-slug-secondary-links/);
    assert.match(buybox, /smat-slug-link-wa/);
    assert.match(buybox, /data-pdp-print-trigger/);
    assert.ok(!buybox.includes('smat-slug-more-actions'), 'Acciones secundarias no deben ocultarse en <details>');

    assert.match(qcard, /smat-qcard-thumb-img/);
    assert.match(qcard, /smat-qcard-origin-tag/);
    assert.match(slugCss, /\.smat-slug-buybox-controls\s*\{[\s\S]*flex-direction:\s*column/);
    assert.match(slugCss, /@media\s*\(max-width:\s*767px\)[\s\S]*aspect-ratio:\s*4\s*\/\s*3/);

    for (const rel of [
      'src/components/islands/PumpingHubIsland.astro',
      'src/components/islands/CycloneScreenIsland.astro',
      'src/components/islands/FlotationCalculatorIsland.astro',
      'src/components/islands/FiltrationCalculatorIsland.astro',
      'src/components/islands/ProcessControlIsland.astro'
    ]) {
      const src = fs.readFileSync(path.join(SITE_ROOT, rel), 'utf8');
      assert.match(src, /<VerticalPageHeader/, `${rel} debe adoptar <VerticalPageHeader />`);
    }
  });

  it('D05: purchase_mode dirige SKUs configurables y engineering_rfq a la ficha PDP', () => {
    const configurableAction = getSkuStorefrontAction({ id: 'SMAT-PUMP-IMP-AH', purchase_mode: 'configurable' }, 'es');
    assert.equal(configurableAction.kind, 'link');
    assert.match(configurableAction.label, /Elegir medida/i);

    const rfqAction = getSkuStorefrontAction({ id: 'SMAT-THICK-DRIVE-CN', purchase_mode: 'engineering_rfq' }, 'en');
    assert.equal(rfqAction.kind, 'link');
    assert.match(rfqAction.label, /engineering quote/i);

    const fixedAction = getSkuStorefrontAction({ id: 'SMAT-LAB-TAMIZ-E11', purchase_mode: 'fixed_unit' }, 'es');
    assert.equal(fixedAction.kind, 'add');
    assert.match(fixedAction.label, /Agregar a cotización/i);
  });

  it('dist/ HTML cumple candados Anti-Goodhart (0 fugas inventario/BOM, 0 tarjetas clonadas y AABB Buy Box)', () => {
    const distDir = path.join(SITE_ROOT, 'dist');
    const distIndex = path.join(distDir, 'index.html');
    const buyBoxPath = path.join(SITE_ROOT, 'src/components/ProductBuyBox.astro');
    const htmlFiles = walkHtmlFiles(distDir);
    if (htmlFiles.length === 0 || (fs.existsSync(distIndex) && fs.statSync(distIndex).mtimeMs < fs.statSync(buyBoxPath).mtimeMs)) {
      return;
    }

    const catalog = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const catalogIds = new Set(catalog.map((s) => s.id));
    const leakRe = /\b(Inventario Real|In-Country Stock|Vendor Onboarding|en stock)\b|\bBOM:/i;

    for (const file of htmlFiles) {
      const html = fs.readFileSync(file, 'utf8');
      const seenSkus = new Set();
      for (const m of html.matchAll(/data-sf-sku="([^"]+)"/g)) {
        const id = m[1].trim();
        assert.ok(catalogIds.has(id), `SKU fuera de SSOT ${id} en ${file}`);
        assert.equal(seenSkus.has(id), false, `Tarjeta clonada data-sf-sku="${id}" en ${file}`);
        seenSkus.add(id);
      }

      const visible = html
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ');
      const leakMatch = visible.match(leakRe);
      assert.equal(leakMatch, null, `Fuga comercial/BOM '${leakMatch?.[0]}' detectada en ${file}`);
    }

    const wetkitPdp = path.join(distDir, 'productos/lote-humedo-554-bomba-ah/index.html');
    if (fs.existsSync(wetkitPdp)) {
      const pdpHtml = fs.readFileSync(wetkitPdp, 'utf8');
      assert.match(pdpHtml, /smat-slug-buybox-top-row/);
      assert.match(pdpHtml, /smat-slug-mat-select/);
      assert.match(pdpHtml, /data-pdp-add-cta/);
    }
  });
});
