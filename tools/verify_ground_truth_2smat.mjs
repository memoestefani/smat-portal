// tools/verify_ground_truth_2smat.mjs — Validador Determinista de Verdad Física 2_smat (lb -> kg SI) & CFDI (D01-V17 / D02-V17)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SITE_ROOT = path.resolve(__dirname, '..');

export const LB_TO_KG = 0.45359237;

/**
 * Convierte masa nominal en libras (US lb del catálogo histórico 2_smat) a kilogramos SI (0.1 kg).
 * @param {number} lb
 * @returns {number}
 */
export function lbToKg(lb) {
  const n = Number(lb);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`[E_INVALID_LB] Valor de peso en lb inválido: ${lb}`);
  }
  return Math.round(n * LB_TO_KG * 10) / 10;
}

/**
 * Parsea un CSV simple línea a línea respetando comillas y BOM UTF-8.
 * @param {string} rawText
 * @returns {Array<Record<string, string>>}
 */
function parseCsvRows(rawText) {
  const clean = rawText.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const splitLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = splitLine(lines[0]);
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitLine(lines[i]);
    const row = {};
    for (let j = 0; j < headers.length; j += 1) {
      row[headers[j]] = cols[j] ?? '';
    }
    rows.push(row);
  }
  return rows;
}

/**
 * Referencias cruzadas confirmadas contra `2_smat/productos/catalogo/Warman_Parts_2000_completo.csv`
 * y embarques CFDI reales.
 */
const HISTORICAL_PART_REFERENCES = Object.freeze({
  impeller: { '3x2': ['C2147A05'], '4x3': ['D3147A05'], '6x4': ['E4147A05'], '8x6': ['F6147A05'], '10x8': ['G8147A05'] },
  bearing: { '3x2': ['C005M'], '4x3': ['D005M'], '6x4': ['E005M'], '8x6': ['F005M'], '10x8': ['G005M'] },
  expeller: {
    '3x2': ['C028A05', 'C029A05', 'C075C21'],
    '4x3': ['D028A05', 'D029A05', 'D075C21'],
    '6x4': ['E028A05', 'E029A05', 'E075C21'],
    '8x6': ['F028A05', 'F029A05', 'F075C21'],
  },
  volute: { '3x2': ['C2110A05'], '4x3': ['D3110A05'], '6x4': ['E4110A05'], '8x6': ['F6110A05'], '10x8': ['G8110A05'] },
});

/**
 * Audita invariantes de verdad física (lb->kg), atomicidad por variante y especificaciones CFDI.
 * @param {{ siteRoot?: string }} [opts]
 */
export function verifyGroundTruthCatalog(opts = {}) {
  const siteRoot = opts.siteRoot || DEFAULT_SITE_ROOT;
  const catalogPath = path.join(siteRoot, 'data/quick_checkout_Catalog.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const byId = new Map(catalog.map((s) => [s.sku_id || s.id, s]));

  // 1. Validar existencia de matrices completas (dimensions_by_size, metallurgy_by_material, photo_by_material)
  for (const sku of catalog) {
    const id = sku.sku_id || sku.id;
    const vm = sku.variant_matrix || {};
    const sizes = Array.isArray(vm.sizes) ? vm.sizes : [];
    const mats = Array.isArray(vm.materials) ? vm.materials : [];
    if (!vm.dimensions_by_size || typeof vm.dimensions_by_size !== 'object') {
      throw new Error(`[E_V17_MISSING_DIM_MATRIX] ${id} carece de variant_matrix.dimensions_by_size`);
    }
    for (const sz of sizes) {
      if (!vm.dimensions_by_size[sz]?.label_es || !vm.dimensions_by_size[sz]?.label_en) {
        throw new Error(`[E_V17_MISSING_SIZE_DIM] ${id}[${sz}] carece de etiqueta dimensional ES/EN`);
      }
    }
    if (!vm.metallurgy_by_material || typeof vm.metallurgy_by_material !== 'object') {
      throw new Error(`[E_V17_MISSING_MAT_MATRIX] ${id} carece de variant_matrix.metallurgy_by_material`);
    }
    for (const mat of mats) {
      if (!vm.metallurgy_by_material[mat]?.es || !vm.metallurgy_by_material[mat]?.en) {
        throw new Error(`[E_V17_MISSING_MAT_SPEC] ${id}[${mat}] carece de especificación metalúrgica ES/EN`);
      }
    }
    if (!vm.photo_by_material || typeof vm.photo_by_material !== 'object') {
      throw new Error(`[E_V17_MISSING_PHOTO_MATRIX] ${id} carece de variant_matrix.photo_by_material`);
    }
  }

  // 2. Reglas duras CFDI y física SI (lb -> kg)
  const imp = byId.get('SMAT-PUMP-IMP-AH');
  const brg = byId.get('SMAT-PUMP-BRG-005M');
  const exp = byId.get('SMAT-PUMP-EXPELLER-KIT');
  const lin = byId.get('SMAT-PUMP-LINERS-AH');
  const wet = byId.get('SMAT-PUMP-WETKIT-554');
  const disc = byId.get('SMAT-LAB-PULV-DISC');
  const vaso = byId.get('SMAT-LAB-VASO-1000');
  const batch = byId.get('SMAT-LAB-FILTRO-BATCH');
  const plato = byId.get('SMAT-LAB-PLATO-TENT');
  const flot = byId.get('SMAT-FLOT-MECH-18SP');

  for (const [label, sku, orderedSizes] of [
    ['imp', imp, ['3x2', '4x3', '6x4', '8x6', '10x8']],
    ['brg', brg, ['3x2', '4x3', '6x4', '8x6', '10x8']],
    ['exp', exp, ['3x2', '4x3', '6x4', '8x6']],
    ['lin', lin, ['3x2', '4x3', '6x4', '8x6', '10x8']],
    ['wet', wet, ['3x2', '4x3', '6x4', '8x6', '10x8']],
  ]) {
    if (!sku) throw new Error(`[E_V17_MISSING_SKU] Falta SKU bomba ${label}`);
    const masses = sku.variant_matrix.mass_by_size_kg || {};
    let prev = 0;
    for (const sz of orderedSizes) {
      const val = Number(masses[sz]);
      if (!Number.isFinite(val) || val <= prev) {
        throw new Error(`[E_V17_NON_MONOTONIC_MASS] ${sku.id}[${sz}]=${val} debe superar ${prev}`);
      }
      prev = val;
    }
  }

  if (disc?.mass_kg !== null) {
    throw new Error(`[E_V17_UNVERIFIED_DISC_MASS] SMAT-LAB-PULV-DISC debe tener mass_kg: null (recibido: ${disc?.mass_kg})`);
  }
  const c21Es = exp?.variant_matrix?.metallurgy_by_material?.C21?.es || '';
  if (!/inox|420/i.test(c21Es) || /^camisa recubierta cerámica/i.test(c21Es)) {
    throw new Error(`[E_V17_C21_LABEL] C21 debe identificarse como Acero Inox 420 templado (recibido: ${c21Es})`);
  }
  if (JSON.stringify(vaso?.available_materials) !== JSON.stringify(['INOX304'])) {
    throw new Error(`[E_V17_VASO_MATERIAL] SMAT-LAB-VASO-1000 debe ser exclusivamente ['INOX304']`);
  }
  if (/acero inox/i.test(batch?.title_es || '')) {
    throw new Error(`[E_V17_BATCH_MATERIAL] SMAT-LAB-FILTRO-BATCH no debe afirmar cuerpo en Acero Inox 304`);
  }
  if (!plato?.variant_matrix?.sizes?.includes('12in') || Number(plato?.mass_kg) > 0.6) {
    throw new Error(`[E_V17_PLATO_TENT] SMAT-LAB-PLATO-TENT debe corresponder a 12" ligero (<= 0.6 kg)`);
  }
  if (!flot?.variant_matrix?.sizes?.some((s) => s.includes('18 SP'))) {
    throw new Error(`[E_V17_FLOT_SIZES] SMAT-FLOT-MECH-18SP debe declarar modelos reales (#18 SP, #24, #30, etc.)`);
  }

  // 3. Contraste directo opcional contra 2_smat CSV cuando está presente en entorno local
  const csvPath = path.resolve(siteRoot, '../../2_smat/productos/catalogo/Warman_Parts_2000_completo.csv');
  let verifiedAgainstCsv = false;
  let checkedCodes = 0;
  if (fs.existsSync(csvPath)) {
    const rows = parseCsvRows(fs.readFileSync(csvPath, 'utf8'));
    const partLbMap = new Map();
    for (const row of rows) {
      const partNo = String(row.part_no || '').trim().toUpperCase();
      const rawW = Number(row.unit_weight || '');
      if (partNo && Number.isFinite(rawW) && rawW > 0 && !partLbMap.has(partNo)) {
        partLbMap.set(partNo, rawW);
      }
    }
    const assertFamilyClose = (skuObj, refMap, toleranceKg = 1.5) => {
      for (const [sizeKey, codes] of Object.entries(refMap)) {
        let sumKg = 0;
        for (const c of codes) {
          const lb = partLbMap.get(c);
          if (!lb) throw new Error(`[E_2SMAT_MISSING_CODE] Falta código histórico ${c} en CSV`);
          sumKg += lbToKg(lb);
          checkedCodes += 1;
        }
        const catalogKg = Number(skuObj.variant_matrix.mass_by_size_kg[sizeKey]);
        if (Math.abs(catalogKg - sumKg) > toleranceKg) {
          throw new Error(
            `[E_2SMAT_MASS_DRIFT] ${skuObj.id}[${sizeKey}]: catálogo=${catalogKg} kg vs 2_smat=${sumKg.toFixed(1)} kg (tol ±${toleranceKg} kg)`
          );
        }
      }
    };
    assertFamilyClose(imp, HISTORICAL_PART_REFERENCES.impeller, 0.5);
    assertFamilyClose(brg, HISTORICAL_PART_REFERENCES.bearing, 0.5);
    assertFamilyClose(exp, HISTORICAL_PART_REFERENCES.expeller, 0.6);
    assertFamilyClose(lin, HISTORICAL_PART_REFERENCES.volute, 0.5);
    verifiedAgainstCsv = true;
  }

  return {
    verifiedAgainstCsv,
    checkedSkus: catalog.length,
    checkedCodes,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const res = verifyGroundTruthCatalog({ siteRoot: DEFAULT_SITE_ROOT });
  console.log(
    `[verify_ground_truth_2smat] OK (${res.checkedSkus} SKUs, csv_verified=${res.verifiedAgainstCsv}, codes=${res.checkedCodes})`
  );
}
