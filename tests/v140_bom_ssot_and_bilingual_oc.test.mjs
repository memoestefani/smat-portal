// tests/v140_bom_ssot_and_bilingual_oc.test.mjs
// Verificación Ola A (D01-D09 / ARB-SMAT-79): SSOT BOM-First, 0 mezclas Material x Pieza, 0 clones SHA-256/dHash y búsqueda bilingüe ES/EN de OCs.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { searchBilingualCatalogMatches } from '../src/scripts/catalogOmniboxSearch.js';
import { parseBomPasteInput } from '../src/scripts/bomPasteParser.js';
import { isValidMaterialForPartRole } from '../src/scripts/slurryEngine.js';
import { assertUniqueAtomicMediaAndPhysicalCheck } from '../tools/media_hygiene_guard.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

test('SLICE-BOM-A05/A07: bom_catalog.json cubre 7 series AH, >= 80 atomos, kits 5:5:4 separados y 0 mezclas invalidas Material x Pieza', () => {
  const bom = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/bom_catalog.json'), 'utf8'));
  assert.equal(bom.series.length, 7);
  assert.ok(bom.atoms.length >= 80, `Se esperaban >= 80 atomos BOM (hay ${bom.atoms.length})`);
  assert.ok(bom.counts.fasteners_count >= 15, 'Debe catalogar tornilleria E62');

  const a05Kit = bom.composite_kits.find((k) => k.material_code === 'A05');
  const r55Kit = bom.composite_kits.find((k) => k.material_code === 'R55');
  assert.ok(a05Kit && r55Kit && a05Kit.kit_id !== r55Kit.kit_id, 'Kits 5:5:4 A05 y R55 deben vivir separados');

  // Matriz cerrada Material x Pieza (D03)
  assert.equal(isValidMaterialForPartRole('expeller', 'R55'), false);
  assert.equal(isValidMaterialForPartRole('expeller_ring', 'PU'), false);
  assert.equal(isValidMaterialForPartRole('expeller', 'A05'), true);
  assert.equal(isValidMaterialForPartRole('cover_plate_liner', 'A05'), false);
  assert.equal(isValidMaterialForPartRole('cover_plate_liner', 'R55'), true);
  assert.equal(isValidMaterialForPartRole('filtration_plate', 'R55'), false);
  assert.equal(isValidMaterialForPartRole('filtration_plate', 'PP'), true);

  for (const atom of bom.atoms) {
    if (String(atom.es_label).toLowerCase().includes('expulsor') || String(atom.es_label).toLowerCase().includes('expeller')) {
      assert.notEqual(atom.material_code, 'R55');
      assert.notEqual(atom.material_code, 'PU');
    }
  }
});

test('SLICE-BOM-A09/A10: manifest.json verifica 0 clones SHA-256 y dHash >= 8 entre todas las partes atomicas + checked physical', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'public/images/productos/manifest.json'), 'utf8'));
  const spec = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'data/media_gallery_spec.json'), 'utf8'));
  const atomicRes = assertUniqueAtomicMediaAndPhysicalCheck(manifest.atomic_parts, spec.atomic_parts, 8);
  assert.ok(atomicRes.checkedAtomic >= 18);
  assert.equal(spec.sku_galleries['SMAT-PUMP-VERT-SP'].slides.some((s) => s.relPath.includes('nash')), false);
  assert.equal(spec.sku_galleries['SMAT-FLOT-MECH-18SP'].slides[0].relPath.includes('celda tanque'), true);
});

test('SLICE-BOM-A12/A14: Split modular SAP + busqueda bilingue ES/EN de OCs (Throat Bush, Cover Plate Liner, Balero, C2017MR55)', async () => {
  const { formatSapTsv, buildLeadWebhookPayload } = await import('../src/scripts/sapAndLeadExportEngine.js');
  assert.equal(typeof formatSapTsv, 'function');
  assert.equal(typeof buildLeadWebhookPayload, 'function');

  for (const query of ['Throat Bush', 'throatbush', 'Cover Plate Liner', 'Expeller Ring', 'Balero C009M', 'C2017MR55', 'Slurry Pump']) {
    const res = searchBilingualCatalogMatches(query, 'es');
    assert.ok(res.items.length >= 1, `Busqueda OC '${query}' debe devolver >= 1 coincidencia`);
  }

  const parsed = parseBomPasteInput('Cover Plate Liner 2\nE4083 x 3\nB1041HS1A49 1');
  assert.ok(parsed.matched.length >= 2);
});
