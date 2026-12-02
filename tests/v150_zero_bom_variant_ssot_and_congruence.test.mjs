// tests/v150_zero_bom_variant_ssot_and_congruence.test.mjs
// Verificación Ola A V15.0: SSOT 2 niveles (Familia -> variant_matrix), veto físico SiC en 8x6+,
// opacidad total Zero-BOM / Zero-Inventory y congruencia fotográfica 1:1.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  computeVariantLogistics,
  evaluateVariantConstraints,
  resolveBuyableVariant,
} from '../src/scripts/variantConstraintEngine.js';
import {
  assertBimodalAndFramingContract,
  assertSiblingVerticalDhashSeparation,
  assertEntryHygiene,
} from '../tools/media_hygiene_guard.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

test('V15-A01..A04: Zero BOM y Zero Inventory en SSOT quick_checkout_Catalog.json + media_gallery_spec.json', () => {
  const catalogRaw = fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8');
  const skus = JSON.parse(catalogRaw);
  assert.ok(Array.isArray(skus) && skus.length >= 23, `Catalogo SSOT debe conservar >= 23 familias (hay ${skus.length})`);

  for (const forbidden of ['warehouse_audit', 'atomic_codes', 'oem_cross_ref', 'InStock', 'stock_units_durango', 'taredo']) {
    assert.equal(catalogRaw.includes(forbidden), false, `quick_checkout_Catalog.json no debe contener '${forbidden}'`);
  }

  for (const file of ['data/bom_catalog.json', 'data/atomic_parts.json', 'data/physical_bom_curation.json', 'tools/build_bom_catalog.mjs']) {
    assert.equal(fs.existsSync(path.join(SITE_ROOT, file)), false, `Debris retirado debe no existir: ${file}`);
  }

  const mediaSpec = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/media_gallery_spec.json'), 'utf8'));
  assert.equal(mediaSpec.atomic_parts, undefined, 'media_gallery_spec.json no debe exponer atomic_parts');
  const firstDiscSlide = mediaSpec.sku_galleries['SMAT-LAB-PULV-DISC']?.slides?.[0]?.relPath || '';
  const secondDiscSlide = mediaSpec.sku_galleries['SMAT-LAB-PULV-DISC']?.slides?.[1]?.relPath || '';
  assert.ok(firstDiscSlide.includes('gabinete') && secondDiscSlide.includes('cr_ni'), 'PULV-DISC debe tener vista exterior primero y platos de molienda segundo');
});

test('V15-A01: variantConstraintEngine veta SiC en impulsores 8x6+ (INV-SMAT-SCI-26) y calcula logística 2 niveles', () => {
  const veto8x6 = evaluateVariantConstraints('SMAT-PUMP-IMP-AH', '8x6', 'SiC', 'es');
  assert.equal(veto8x6.valid, false);
  assert.ok(veto8x6.blockedMaterials.includes('SIC'));
  const ok6x4 = evaluateVariantConstraints('SMAT-PUMP-IMP-AH', '6x4', 'A05', 'es');
  assert.equal(ok6x4.valid, true);

  const skus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
  const impSku = skus.find((s) => s.id === 'SMAT-PUMP-IMP-AH');
  assert.ok(impSku, 'Debe existir SMAT-PUMP-IMP-AH');
  const resolved = resolveBuyableVariant(impSku, '8x6', 'SiC', 'es');
  assert.notEqual(resolved.materialId, 'SiC');
  assert.ok(resolved.massKg > 0);

  const log = computeVariantLogistics(resolved.massKg, 'es');
  assert.ok(log && log.massKg > 0 && log.freightLabel.length > 5 && log.handlingLabel.length > 5);
});

test('V15-A05..A09: Congruencia fotográfica 1:1, cero sustitutos en 4 familias pending y zero rutas [code].astro', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'public/images/productos/manifest.json'), 'utf8'));
  const mediaSpec = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/media_gallery_spec.json'), 'utf8'));
  const skus = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json'), 'utf8'));
  const bimodal = assertBimodalAndFramingContract(manifest, mediaSpec);
  assert.ok(bimodal.checkedSlides >= 40);
  if (Array.isArray(manifest.skus)) {
    assertSiblingVerticalDhashSeparation(manifest.skus, skus, 8);
  }
  const flotSlide0 = mediaSpec.sku_galleries['SMAT-FLOT-MECH-18SP'].slides[0];
  assertEntryHygiene(flotSlide0, flotSlide0.material_class, 'SMAT-FLOT-MECH-18SP[0]');

  for (const pendingId of ['SMAT-COUPLED-PUMP-CYC', 'SMAT-FILT-SHIFTER-CHAIN', 'SMAT-LAB-MARCY-1000', 'SMAT-LAB-ROTAP-MECH']) {
    const entry = mediaSpec.sku_galleries[pendingId];
    assert.equal(entry.media_status, 'pending_durango_shoot', `${pendingId} debe estar etiquetado pending_durango_shoot`);
    assert.equal(entry.visual_congruence_verified, false, `${pendingId} debe bloquear visibilidad publica con visual_congruence_verified=false`);
  }

  assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/pages/catalogo/[code].astro')), false);
  assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/pages/en/catalog/[code].astro')), false);
  const redirectsCsv = fs.readFileSync(path.join(SITE_ROOT, 'data/redirects.csv'), 'utf8');
  assert.equal(/,\/catalogo\/[a-z0-9-]+,301/i.test(redirectsCsv), false, 'redirects.csv no debe apuntar hacia rutas /catalogo/[code]/ retiradas');
});
