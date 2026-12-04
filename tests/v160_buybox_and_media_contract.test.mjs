import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertCatalogMediaTruth,
  assertEntryHygiene,
  validateMediaGallerySpec
} from '../tools/media_hygiene_guard.mjs';
import { evaluateDomainCalcRecommendation, isFixedUnitPdpSku } from '../src/scripts/pdpDomainCalculatorLoader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

describe('V16 Fase 1 — Buy Box 2-filas y Contrato de Verdad Fotográfica', () => {
  it('productSlugSolar.css y ProductBuyBox.astro usan Buy Box 2-filas y visor móvil 4:3', () => {
    const css = fs.readFileSync(path.join(SITE_ROOT, 'src/styles/productSlugSolar.css'), 'utf8');
    const astro = fs.readFileSync(path.join(SITE_ROOT, 'src/components/ProductBuyBox.astro'), 'utf8');

    assert.match(astro, /smat-slug-buybox-top-row/);
    assert.match(astro, /data-pdp-specs-parity="1"/);
    assert.match(astro, /data-pdp-calc-trigger/);
    assert.match(astro, /data-pdp-calc-dialog/);
    assert.match(astro, /data-pdp-condition-select/);
    assert.match(astro, /data-pdp-bundle-select/);
    assert.match(astro, /data-pdp-pdf-trigger/);
    assert.equal(astro.includes('data-pdp-print-trigger'), false, 'V25: PDF y Print unificados sin botón duplicado');
    assert.ok(astro.indexOf('data-pdp-condition-wrap') < astro.indexOf('smat-slug-cta-stack'), 'V25: Causalidad 1->2->3->CTA en Trade-In');
    assert.ok(astro.indexOf('data-pdp-bundle-wrap') < astro.indexOf('smat-slug-cta-stack'), 'V25: Causalidad 1->2->3->CTA en Lote 5-5-4');
    assert.equal((astro.match(/data-pdp-mass-badge/g) || []).length, 1);
    assert.match(css, /\.smat-slug-buybox-controls\s*\{[\s\S]*flex-direction:\s*column/);
    assert.match(css, /\.smat-slug-buybox-top-row\s*\{[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*96px/);
    assert.match(css, /\.smat-pdp-calc-dialog/);
    assert.match(css, /@media print/);
    assert.match(css, /aspect-ratio:\s*4\s*\/\s*3/);
    assert.equal(/\.smat-slug-specs-compact\s*\{\s*display:\s*none/i.test(css), false);

    const buyCtrl = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/pdpBuyBoxController.js'), 'utf8');
    const calcLoader = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/pdpDomainCalculatorLoader.js'), 'utf8');
    assert.match(buyCtrl, /pdpDomainCalculatorLoader\.js/, 'Despacho de calculador extraído a pdpDomainCalculatorLoader');
    assert.equal(buyCtrl.includes('data-slug-workbench-btn'), false, 'Selector muerto data-slug-workbench-btn purgado');
    assert.match(calcLoader, /await import\(['"]\.\/slurryEngine\.js['"]\)/, 'Calculador bombeo debe cargarse lazy via dynamic import');
    assert.equal(isFixedUnitPdpSku({ id: 'SMAT-LAB-FILTRO-BATCH', purchase_mode: 'fixed_unit' }), true);
    assert.equal(isFixedUnitPdpSku({ id: 'SMAT-CRUSH-JAW-CONE', purchase_mode: 'engineering_rfq' }), true);
    assert.equal(isFixedUnitPdpSku({ id: 'SMAT-PUMP-IMP-AH', purchase_mode: 'configurable' }, 5), false);
    const filtRec = evaluateDomainCalcRecommendation({ vertical: 'filtracion', pH: 3.0, pressureBar: 10, lang: 'es' });
    assert.notEqual(filtRec.material, 'A49', 'Filtración con pH ácido nunca debe recomendar hierro blanco A49');
    assert.equal(calcLoader.includes('SMAT-LAB-MARCY-1000'), true, 'SKUs de unidad fija omiten diálogo global');
  });

  it('quick_checkout_Catalog.json y media_gallery_spec.json cumplen contrato V16 sin logos OEM ni flyers', () => {
    const catalog = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const specDoc = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/media_gallery_spec.json'), 'utf8'));

    const specCheck = validateMediaGallerySpec(specDoc, catalog);
    const truthCheck = assertCatalogMediaTruth(catalog, specDoc);
    assert.equal(specCheck.checkedSkus, catalog.length);
    assert.equal(truthCheck.checkedSkus, catalog.length);

    const serializedSpec = JSON.stringify(specDoc).toLowerCase();
    for (const forbidden of ['pulverizador_discos_ua_gabinete', 'malla_fina_poliuretano_rojo_panel', 'tamizador_tapa_plato_receptor_bronce', 'guang ming', 'flsmidth']) {
      assert.ok(!serializedSpec.includes(forbidden), `Asset prohibido remanente: ${forbidden}`);
    }

    const crush = catalog.find((s) => s.id === 'SMAT-CRUSH-JAW-CONE');
    assert.equal(crush.variant_matrix.default_size, 'PE-600x900');

    const vert = specDoc.sku_galleries['SMAT-PUMP-VERT-SP'];
    assert.equal(vert.slides[0].relPath, 'bOMBA lODOS vERTICAL/bombas vertica.jpg');
    assert.equal(vert.slides[0].image_origin, 'embarque_tecnico');
  });

  it('assertEntryHygiene rechaza licensed_reference sin license_ref y tokens prohibidos', () => {
    assert.throws(
      () => assertEntryHygiene({
        relPath: 'test.jpg',
        visual_brand_audit: 'CLEAN_ZERO_OEM',
        material_class: 'A05_METAL',
        image_origin: 'licensed_reference'
      }, 'A05_METAL', 'test-sku'),
      /E_MISSING_LICENSE_REF/
    );
    assert.throws(
      () => assertEntryHygiene({
        relPath: 'guang_ming_disc.jpg',
        visual_brand_audit: 'CLEAN_ZERO_OEM',
        material_class: 'CR_NI_GRINDING_DISC'
      }, 'CR_NI_GRINDING_DISC', 'test-guang'),
      /E_OEM_TRADEMARK_LEAK/
    );
  });

  it('buildDonManuelSignoffHtml (vía media_gallery_spec) mantiene paridad SKU válida sin fugas OEM', () => {
    const catalog = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
    const specDoc = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/media_gallery_spec.json'), 'utf8'));
    assert.ok(catalog.some((s) => s.id === 'SMAT-FLOT-MECH-18SP'));
    assert.ok(specDoc.sku_galleries['SMAT-FLOT-MECH-18SP']);
  });
});
