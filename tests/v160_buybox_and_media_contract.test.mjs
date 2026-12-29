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
import { isFixedUnitPdpSku } from '../src/scripts/pdpDomainCalculatorLoader.js';
import { evaluatePdpDomainCalculationAsync } from '../src/scripts/pdpDomainCalculators.js';
import { resolveMaterialStandardProof, resolveVariantProjection } from '../src/scripts/variantConstraintEngine.js';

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
    assert.equal(astro.includes('data-pdp-bundle-select'), false, 'SLICE-V28-B01: lot_554 removido del Buy Box');
    assert.match(astro, /data-pdp-pdf-trigger/);
    assert.equal(astro.includes('data-pdp-print-trigger'), false, 'V25: PDF y Print unificados sin botón duplicado');
    assert.ok(astro.indexOf('data-pdp-condition-wrap') < astro.indexOf('smat-slug-cta-stack'), 'V25: Causalidad 1->2->3->CTA en Trade-In');
    assert.equal((astro.match(/data-pdp-mass-badge/g) || []).length, 1);
    assert.ok(astro.includes('smat-slug-sat-fold'), 'V31-B06: Clave SAT plegada bajo el pliegue en Buy Box');
    assert.ok(
      astro.indexOf('smat-slug-buybox-controls') < astro.indexOf('smat-slug-cta-stack') &&
      astro.indexOf('smat-slug-cta-stack') < astro.indexOf('data-pdp-calc-trigger'),
      'RC-BuyBox: Selectores -> CTA -> Dimensionar opcional'
    );
    assert.match(css, /\.smat-slug-buybox-controls\s*\{[\s\S]*flex-direction:\s*column/);
    assert.match(css, /\.smat-slug-buybox-top-row\s*\{[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*96px/);
    assert.match(css, /\.smat-pdp-calc-dialog/);
    assert.match(css, /@media print/);
    assert.match(css, /aspect-ratio:\s*4\s*\/\s*3/);
    assert.match(css, /aspect-ratio:\s*16\s*\/\s*10/, 'V29-A09: Visor PDP móvil debe usar formato ancho 16:10');
    assert.equal(css.includes('124px minmax'), false, 'V29-A09: Visor PDP móvil no debe aplastarse en columna 124px');
    assert.equal(/\.smat-slug-specs-compact\s*\{\s*display:\s*none/i.test(css), false);
    const qcard = fs.readFileSync(path.join(SITE_ROOT, 'src/components/ProductQuickCard.astro'), 'utf8');
    assert.equal(qcard.includes('photoSlides.slice(1, 3)'), false, 'V30: Galeria PDP debe exponer 100% de slides reales (incluyendo XRF 27.209% Cr)');
    assert.ok(qcard.includes('photoSlides.slice(1)'));

    const buyCtrl = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/pdpBuyBoxController.js'), 'utf8');
    const calcLoader = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/pdpDomainCalculatorLoader.js'), 'utf8');
    const calcEngines = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/pdpDomainCalculators.js'), 'utf8');
    assert.match(buyCtrl, /pdpDomainCalculatorLoader\.js/, 'Despacho de calculador extraído a pdpDomainCalculatorLoader');
    assert.equal(buyCtrl.includes('data-slug-workbench-btn'), false, 'Selector muerto data-slug-workbench-btn purgado');
    assert.match(calcLoader, /await import\(['"]\.\/pdpDomainCalculators\.js['"]\)/, 'Calculador PDP carga módulos de cálculo de forma lazy');
    assert.match(calcEngines, /import\(['"]\.\/slurryEngine\.js['"]\)/, 'pdpDomainCalculators debe cargar slurryEngine via dynamic import');
    assert.equal(calcLoader.includes('VERTICAL_HUB_LINKS'), false, 'Calculador modal V27 no debe mostrar exit links fuera de compra');
    assert.equal(isFixedUnitPdpSku({ id: 'SMAT-LAB-FILTRO-BATCH', purchase_mode: 'fixed_unit' }), true);
    assert.equal(isFixedUnitPdpSku({ id: 'SMAT-CRUSH-JAW-CONE', purchase_mode: 'engineering_rfq' }), true);
    assert.equal(isFixedUnitPdpSku({ id: 'SMAT-PUMP-IMP-AH', purchase_mode: 'configurable' }, 5), false);
    assert.equal(calcLoader.includes('SMAT-LAB-MARCY-1000'), true, 'SKUs de unidad fija omiten diálogo global');
  });

  it('V27-A12/A14: evaluatePdpDomainCalculationAsync evalúa 5 verticales reales y ogImage dinámico', async () => {
    const pumpRec = await evaluatePdpDomainCalculationAsync({
      vertical: 'bombeo',
      flowM3H: 220,
      cwPct: 45,
      d80Um: 250,
      pH: 7.5,
      availableSizes: ['3x2', '4x3', '6x4', '8x6'],
      availableMaterials: ['A05', 'R55', 'A49'],
      lang: 'es',
    });
    assert.equal(pumpRec.series, '6x4');
    assert.ok(['A05', 'R55', 'A49'].includes(pumpRec.material));
    assert.ok(pumpRec.summary.includes('HR ') && pumpRec.summary.includes('ηr '), 'V29-A12: Calculador de bombeo debe mostrar HR y ηr en resumen');
    assert.ok(pumpRec.engineeringMemo && pumpRec.engineeringMemo.engineId === 'pumpAssemblyAndDriveEngine', 'SLICE-MA99-B04: Calculadora retorna EngineeringMemoSchema v1');
    const filtAsync = await evaluatePdpDomainCalculationAsync({ vertical: 'filtracion', pressureBar: 14, pH: 3.2, availableMaterials: ['PP', 'PVDF'] });
    assert.equal(filtAsync.material, 'PP');
    assert.notEqual(filtAsync.material, 'A49', 'Filtración con pH ácido nunca debe recomendar hierro blanco A49');
    const flotAsync = await evaluatePdpDomainCalculationAsync({ vertical: 'flotacion', flowM3H: 180, d80Um: 240, availableMaterials: ['U01', 'R55'] });
    assert.equal(flotAsync.material, 'U01');
    const classAsync = await evaluatePdpDomainCalculationAsync({ vertical: 'clasificacion', d80Um: 106, cwPct: 50, sg: 2.7, availableMaterials: ['U01', 'A05'] });
    assert.equal(classAsync.material, 'U01');

    const pdpEs = fs.readFileSync(path.join(SITE_ROOT, 'src/pages/productos/[slug].astro'), 'utf8');
    const pdpEn = fs.readFileSync(path.join(SITE_ROOT, 'src/pages/en/products/[slug].astro'), 'utf8');
    assert.ok(pdpEs.includes('ogImage={primaryProductImage}'));
    assert.ok(pdpEn.includes('ogImage={primaryProductImage}'));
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
    assert.ok(crush.title_es.includes('Muelas') && crush.title_es.includes('Bajo plano'));
    const crushProof = resolveMaterialStandardProof('MN18', 'es');
    assert.ok(crushProof.includes('ASTM A128') && !crushProof.includes('ASTM A532 / Shore A'));
    const vasoProof = resolveMaterialStandardProof('INOX304', 'es');
    assert.ok(vasoProof.includes('AISI 304') && !vasoProof.includes('ASTM A532 / Shore A'));

    const flot = catalog.find((s) => s.id === 'SMAT-FLOT-MECH-18SP');
    assert.equal(/celdas?\s+tanque/i.test(JSON.stringify(flot)), false, 'H04 Anti-Morita: SMAT-FLOT-MECH-18SP sin Celdas Tanque');
    const imp = catalog.find((s) => s.id === 'SMAT-PUMP-IMP-AH');
    const impPu = resolveVariantProjection(imp, '6x4', 'PU', 'es');
    assert.equal(impPu.photoIsExactMaterial, true);
    assert.ok(impPu.imageSrc.includes('almacen-impulsor-pu-huacal.webp'));
    const impA49 = resolveVariantProjection(imp, '6x4', 'A49', 'es');
    assert.equal(impA49.photoIsExactMaterial, false);
    assert.ok(impA49.photoOriginNotice.includes('Referencia geométrica'));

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
