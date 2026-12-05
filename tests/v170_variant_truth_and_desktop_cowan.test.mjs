import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LB_TO_KG, lbToKg, verifyGroundTruthCatalog } from '../tools/verify_ground_truth_2smat.mjs';
import { formatImageOriginLabel, resolveVariantProjection, validateCoupledSkuForVariant } from '../src/scripts/variantConstraintEngine.js';
import { getCatalogVisibilityCounts, getVerticalCatalogSubset } from '../src/scripts/quickProductsCatalog.js';
import { resolveDomainMaterialSpec } from '../src/scripts/domainMaterialSpecResolver.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function readSiteFile(rel) {
  return fs.readFileSync(path.join(SITE_ROOT, rel), 'utf8');
}

describe('V17 Verdad Física por Variante, Cowan Desktop 1440px y Curación 1:1', () => {
  it('D01/D02: lbToKg y verifyGroundTruthCatalog validan pesos reales SI, C21 Inox 420 y Discos UA null', () => {
    assert.ok(Math.abs(LB_TO_KG - 0.45359237) < 1e-8);
    assert.equal(lbToKg(27.0), 12.2);
    assert.equal(lbToKg(150.0), 68.0);
    assert.equal(lbToKg(258.0), 117.0);

    const truth = verifyGroundTruthCatalog({ siteRoot: SITE_ROOT });
    assert.equal(truth.checkedSkus, 23);

    const catalog = JSON.parse(readSiteFile('data/quick_checkout_Catalog.json'));
    const imp = catalog.find((s) => s.id === 'SMAT-PUMP-IMP-AH');
    assert.deepEqual(imp.variant_matrix.mass_by_size_kg, {
      '3x2': 12.2,
      '4x3': 23.6,
      '6x4': 68.0,
      '8x6': 186.0,
      '10x8': 353.8,
    });
    const disc = catalog.find((s) => s.id === 'SMAT-LAB-PULV-DISC');
    assert.equal(disc.mass_kg, null);
  });

  it('D03/D05: resolveVariantProjection actualiza medidas A·B·C, metalurgia, foto y NIOSH al cambiar Talla x Material', () => {
    const catalog = JSON.parse(readSiteFile('data/quick_checkout_Catalog.json'));
    const imp = catalog.find((s) => s.id === 'SMAT-PUMP-IMP-AH');
    const a05Small = resolveVariantProjection(imp, '3x2', 'A05', 'es');
    const r55Large = resolveVariantProjection(imp, '8x6', 'R55', 'es');

    assert.equal(a05Small.massKg, 12.2);
    assert.equal(r55Large.massKg, 186.0);
    assert.notEqual(a05Small.abcDims, r55Large.abcDims);
    assert.notEqual(a05Small.metallurgyText, r55Large.metallurgyText);
    assert.notEqual(a05Small.imageSrc, r55Large.imageSrc);
    assert.match(r55Large.imageSrc || '', /-r55\.webp$/);
    assert.equal(a05Small.imageOriginLabel, 'Vista verificada de refacción');
    assert.equal(formatImageOriginLabel('durango_real', 'es', 'approved_don_guillermo_20261202'), 'Fotografía · Almacén Durango');

    const puLarge = resolveVariantProjection(imp, '6x4', 'PU', 'es');
    assert.equal(puLarge.photoIsExactMaterial, false);
    assert.match(puLarge.photoOriginNotice, /Referencia geométrica/);
    assert.equal(r55Large.showNiosh, false, 'Equipos >150 kg suprimen LI_eje NIOSH');

    const disc = catalog.find((s) => s.id === 'SMAT-LAB-PULV-DISC');
    const discProj = resolveVariantProjection(disc, 'UA-6', 'A05', 'es');
    assert.equal(discProj.massKg, null);
    assert.equal(discProj.showNiosh, false);
    assert.match(discProj.massDisplay, /cotización/i);
    assert.equal(formatImageOriginLabel(disc.image_origin, 'es'), 'Referencia técnica');
  });

  it('D06/D07/D09/D12/D13: Cowan desktop sin chips botón/Ampliar HD, paridad SSOT y cierre INV-ERG-26', () => {
    const buybox = readSiteFile('src/components/ProductBuyBox.astro');
    const qcard = readSiteFile('src/components/ProductQuickCard.astro');
    assert.equal(buybox.includes('data-alloy-chip'), false, 'Buy Box no debe duplicar chips <button> que exceden Cowan desktop');
    assert.ok(buybox.includes('data-slug-mat-select') && buybox.includes('data-pdp-pdf-trigger'));
    assert.equal(qcard.includes('data-lightbox-open'), false, 'ProductQuickCard no debe duplicar botón flotante Ampliar HD');
    assert.ok(qcard.includes('data-lightbox-trigger'));

    const counts = getCatalogVisibilityCounts();
    const bucketSum = Object.values(counts.byBucket).reduce((a, b) => a + b, 0);
    assert.equal(counts.totalCount, 23);
    assert.equal(counts.publicCount, 23, '23/23 familias visibles en vitrina V18');
    assert.equal(counts.rfqOnlyCount, 0, 'Cero familias ocultas en rfq_list_only');
    assert.equal(bucketSum, counts.publicCount, 'La suma de pills de área debe ser exactamente publicCount');

    const pumpSubset = getVerticalCatalogSubset('bombeo');
    assert.equal(pumpSubset.some((s) => s.id === 'SMAT-COUPLED-PUMP-CYC'), true, '/bombeo/ expone también el paquete acoplado V18');
    const flotSubset = getVerticalCatalogSubset('flotacion');
    assert.equal(flotSubset.some((s) => s.id === 'SMAT-FLOT-MECH-18SP'), true, '/flotacion/ expone SMAT-FLOT-MECH-18SP');

    const garantia = readSiteFile('src/pages/garantia.astro');
    const warranty = readSiteFile('src/pages/en/warranty.astro');
    const diagnostics = readSiteFile('data/diagnostics.json');
    assert.equal(garantia.includes('almacen-impulsor-cr27.webp'), false);
    assert.equal(warranty.includes('almacen-impulsor-cr27.webp'), false);
    assert.ok(diagnostics.includes('almacen-impulsor-cr27.webp'));

    const specRes = resolveDomainMaterialSpec({ circuit: 'bombeo', materialCode: 'A05', locale: 'es' });
    assert.equal('domainCategory' in specRes, false, 'ERG-SMAT-002 podada');

    const qwCtrl = readSiteFile('src/scripts/quoteWizardController.js');
    for (const field of ['deriveCheckoutViewState', 'resolveEmptyRequisitionViewState']) {
      assert.ok(qwCtrl.includes(field), `quoteWizardController debe consumir ${field} (checkout V24 desbloqueado)`);
    }
    const bridgeSrc = readSiteFile('src/scripts/verticalStateAndCtaSyncBridge.js');
    assert.ok(bridgeSrc.includes('syncPdpVariantBridge'), 'Puente bidireccional PDP debe existir');
    assert.ok(bridgeSrc.split('\n').length < 400, `verticalStateAndCtaSyncBridge debe mantenerse compacto (<400 LOC), actual ${bridgeSrc.split('\n').length}`);

    const cCheck = validateCoupledSkuForVariant({ id: 'SMAT-PUMP-IMP-AH' }, 'SMAT-PUMP-TB-083', '8x6', 'A05', 'es');
    assert.equal(cCheck.valid, true);
    const cSiCBlock = validateCoupledSkuForVariant({ id: 'SMAT-PUMP-IMP-AH' }, { id: 'SMAT-PUMP-TB-083', variant_matrix: { sizes: ['3x2', '4x3', '6x4', '8x6'], materials: ['A05', 'R55'] }, default_material: 'A05' }, '6x4', 'SiC', 'es');
    assert.equal(cSiCBlock.valid, false);
    assert.equal(cSiCBlock.compatibleMaterial, 'A05');

    const tableSrc = readSiteFile('src/components/PumpingParametricTable.astro');
    const assemblySrc = readSiteFile('src/components/PumpAssemblyReport.astro');
    assert.ok(tableSrc.includes('data-pdp-bridge-cta') && assemblySrc.includes('data-pdp-bridge-cta'));

    const solarCss = readSiteFile('src/styles/productSlugSolar.css');
    assert.match(solarCss, /\.smat-slug-specs-compact\s*\{[\s\S]*order:\s*1/, 'V26: A·B·C y Metalurgia móvil deben ir antes del CTA (order: 1)');
    assert.equal(solarCss.includes('max-height: 40px'), false, 'V27-A13: .smat-slug-specs-compact no debe recortarse a max-height: 40px');
    assert.equal(/\.smat-slug-specs-compact\s*\{[\s\S]*order:\s*5/.test(solarCss), false, 'Prohibido order: 5 debajo del CTA en móvil');
    assert.ok(solarCss.includes('.smat-pdp-calc-dialog[open]'), 'Calculador PDP debe ser visible en modal responsive móvil');
    assert.ok(buybox.includes('data-pdp-vertical={skuVertical}'), 'V27-A13: ProductBuyBox debe exponer data-pdp-vertical');
    assert.equal((buybox.match(/avail\.leadTime/g) || []).length, 1, 'V29-A11: Tiempo de entrega único (sin duplicar 3x en BuyBox)');

    const buyCtrlSrc = readSiteFile('src/scripts/pdpBuyBoxController.js');
    assert.ok(buyCtrlSrc.includes('baseEconAnchorText'), 'Toggle Lote 5-5-4 -> Pieza suelta debe restaurar econAnchor');
  });

  it('V17-IMG-DISK: 100% de referencias /images/productos/*.webp en quick_checkout_Catalog.json existen en disco', () => {
    const catalog = JSON.parse(readSiteFile('data/quick_checkout_Catalog.json'));
    const prodDir = path.join(SITE_ROOT, 'public/images/productos');
    const urls = new Set();
    for (const sku of catalog) {
      if (typeof sku.photo_webp === 'string' && sku.photo_webp.startsWith('/images/productos/')) {
        urls.add(sku.photo_webp);
      }
      if (Array.isArray(sku.gallery_webp)) {
        for (const slide of sku.gallery_webp) {
          if (typeof slide?.src === 'string' && slide.src.startsWith('/images/productos/')) {
            urls.add(slide.src);
          }
        }
      }
      const pbm = sku?.variant_matrix?.photo_by_material;
      if (pbm && typeof pbm === 'object') {
        for (const url of Object.values(pbm)) {
          if (typeof url === 'string' && url.startsWith('/images/productos/')) {
            urls.add(url);
          }
        }
      }
    }
    assert.ok(urls.size >= 50, `Debe validar >= 50 rutas WebP únicas (hay ${urls.size})`);
    for (const url of urls) {
      const filePath = path.join(prodDir, path.basename(url));
      assert.equal(fs.existsSync(filePath) && fs.statSync(filePath).size > 0, true, `Falta activo WebP en disco: ${url}`);
    }
  });
});
