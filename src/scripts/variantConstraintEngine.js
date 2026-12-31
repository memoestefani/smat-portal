/**
 * variantConstraintEngine.js
 * ---------------------------------------------------------------------------
 * Motor declarativo puro de variantes comprables (Familia -> Tamaño × Material),
 * restricciones físicas (K_Ic SiC INV-SMAT-SCI-26) y logística real NIOSH (INV-SMAT-SCI-27/40).
 * Cohesión LCOM4 = 1, Zero-DOM, Zero-Network, tipado JSDoc estricto.
 */
import { EXPRESS_FREIGHT_LIMIT_KG, LTL_FREIGHT_LIMIT_KG } from './cartLineResolver.js';

/** @typedef {'es' | 'en'} LocaleCode */

/**
 * Etiquetas humanas cortas y completas por código de material/configuración real.
 * Sin jerga interna ni códigos BOM.
 * @type {Record<string, { code: string, chipEs: string, chipEn: string, labelEs: string, labelEn: string, materialClass: string }>}
 */
const MATERIAL_CATALOG_LABELS = Object.freeze({
  A05: {
    code: 'A05',
    chipEs: 'Alto Cromo 27%',
    chipEn: '27% High Chrome',
    labelEs: 'Alto Cromo 27% (≥650 HB)',
    labelEn: '27% High-Chrome Alloy (≥650 HB)',
    materialClass: 'A05_METAL'
  },
  A49: {
    code: 'A49',
    chipEs: 'Inox / Ácido',
    chipEn: 'Stainless / Acid',
    labelEs: 'Aleación Inoxidable para pH Ácido',
    labelEn: 'Acid-Resistant Stainless Alloy',
    materialClass: 'A49_INOX'
  },
  R55: {
    code: 'R55',
    chipEs: 'Hule Natural',
    chipEn: 'Natural Rubber',
    labelEs: 'Hule Natural Antiabrasivo (55 Shore A)',
    labelEn: 'Anti-Abrasion Natural Rubber (55 Shore A)',
    materialClass: 'R55_RUBBER'
  },
  PU: {
    code: 'PU',
    chipEs: 'Poliuretano',
    chipEn: 'Polyurethane',
    labelEs: 'Poliuretano Colado de Alta Resiliencia',
    labelEn: 'High-Resilience Cast Polyurethane',
    materialClass: 'PU_URETHANE'
  },
  SiC: {
    code: 'SiC',
    chipEs: 'Cerámica SiC',
    chipEn: 'SiC Ceramic',
    labelEs: 'Carburo de Silicio Sinterizado (≥2200 HV)',
    labelEn: 'Sintered Silicon Carbide (≥2200 HV)',
    materialClass: 'SIC_CERAMIC'
  },
  C21: {
    code: 'C21',
    chipEs: 'Inox 420 (C21)',
    chipEn: '420 SS (C21)',
    labelEs: 'Acero Inoxidable 420 templado (C21 · HVOF cerámico opcional)',
    labelEn: 'Hardened 420 Stainless Steel (C21 · optional ceramic HVOF)',
    materialClass: 'C21_INOX_420'
  },
  INOX304: {
    code: 'INOX304',
    chipEs: 'Acero Inox 304',
    chipEn: '304 Stainless',
    labelEs: 'Acero Inoxidable 304',
    labelEn: '304 Stainless Steel',
    materialClass: 'INOX_304'
  },
  INOX316: {
    code: 'INOX316',
    chipEs: 'Inox / Inox 316',
    chipEn: '316 Stainless',
    labelEs: 'Marco y Malla en Acero Inoxidable AISI 316',
    labelEn: 'AISI 316 Stainless Frame & Mesh',
    materialClass: 'INOX_316'
  },
  INOX316L: {
    code: 'INOX316L',
    chipEs: 'Malla Inox 316L',
    chipEn: '316L Stainless',
    labelEs: 'Acero Inoxidable 316L Certificado',
    labelEn: 'Certified 316L Stainless Steel',
    materialClass: 'INOX_316L'
  },
  BRONCE_BRONCE: {
    code: 'BRONCE_BRONCE',
    chipEs: 'Bronce-Bronce',
    chipEn: 'Brass-Brass',
    labelEs: 'Marco Bronce con Malla Bronce (ASTM E11)',
    labelEn: 'Brass Frame & Brass Mesh (ASTM E11)',
    materialClass: 'BRONZE_LAB'
  },
  BRONCE_INOX: {
    code: 'BRONCE_INOX',
    chipEs: 'Bronce-Inox',
    chipEn: 'Brass-SS',
    labelEs: 'Marco Bronce con Malla Acero Inoxidable AISI 316',
    labelEn: 'Brass Frame with AISI 316 Stainless Mesh',
    materialClass: 'BRONZE_INOX_LAB'
  },
  BRONCE: {
    code: 'BRONCE',
    chipEs: 'Marco Bronce',
    chipEn: 'Brass Frame',
    labelEs: 'Marco en Bronce con Malla de Prueba',
    labelEn: 'Brass Frame Test Sieve',
    materialClass: 'BRONZE_LAB'
  },
  MN18: {
    code: 'MN18',
    chipEs: 'Manganeso Mn18',
    chipEn: 'Mn18 Manganese',
    labelEs: 'Acero Austenítico al Manganeso Mn18Cr2',
    labelEn: 'Mn18Cr2 Austenitic Manganese Steel',
    materialClass: 'MN18_MANGANESE'
  },
  CRMO: {
    code: 'CRMO',
    chipEs: 'Acero Cr-Mo',
    chipEn: 'Cr-Mo Steel',
    labelEs: 'Acero Aleado Cromo-Molibdeno (320–380 HB)',
    labelEn: 'Chrome-Molybdenum Alloy Steel (320–380 HB)',
    materialClass: 'CRMO_ALLOY'
  },
  PP: {
    code: 'PP',
    chipEs: 'Polipropileno',
    chipEn: 'Virgin PP',
    labelEs: 'Polipropileno Virgen Prensado (16 bar)',
    labelEn: 'Virgin Pressed Polypropylene (16 bar)',
    materialClass: 'PP_VIRGIN'
  },
  SAE4140: {
    code: 'SAE4140',
    chipEs: 'Eje SAE 4140',
    chipEn: 'SAE 4140 Shaft',
    labelEs: 'Eje Aleado SAE 4140 + Hierro Dúctil',
    labelEn: 'SAE 4140 Alloy Shaft + Ductile Housing',
    materialClass: 'SAE4140_STEEL'
  }
});

/**
 * Reglas declarativas de restricción física y compatibilidad (`requires-any` / `excludes`).
 * Cada regla porta la explicación técnica en lenguaje llano para el ingeniero de planta.
 */
const VARIANT_CONSTRAINT_RULES = Object.freeze([
  {
    id: 'sic-impeller-brittle-fracture-limit',
    family: 'SMAT-PUMP-IMP-AH',
    option: 'SiC',
    kind: 'excludes',
    others: ['8x6', '10x8', '12x10', '14x12', '546mm'],
    reason_es:
      'El carburo de silicio no se fabrica para impulsores grandes de 8x6 o mayores: su tenacidad a la fractura (4.1 MPa·m¹/²) exige Alto Cromo 27% o Hule Natural ante impacto de grava.',
    reason_en:
      'Silicon carbide is not offered for large 8x6+ impellers: fracture toughness limits (4.1 MPa·m^1/2) require 27% High Chrome or Natural Rubber for coarse solids.'
  },
  {
    id: 'sic-wetkit-large-frame-limit',
    family: 'SMAT-PUMP-WETKIT-554',
    option: 'SiC',
    kind: 'excludes',
    others: ['8x6', '10x8', '12x10', '14x12'],
    reason_es:
      'En bombas de 8x6 o mayores, el juego de desgaste se suministra en Alto Cromo 27% o configuración híbrida con Hule Natural para evitar rotura frágil.',
    reason_en:
      'For 8x6 and larger pump frames, wet-end lots are supplied in 27% High Chrome or Hybrid Natural Rubber to avoid brittle fracture.'
  },
  {
    id: 'a49-no-lab-pulp-scale',
    family: 'SMAT-LAB-MARCY-1000',
    option: 'A05',
    kind: 'excludes',
    others: ['1000ml'],
    reason_es:
      'La balanza tipo Marcy utiliza vaso y carátula en acero inoxidable 304 sellado; no emplea fundición de Alto Cromo.',
    reason_en:
      'The Marcy pulp scale uses a sealed 304 stainless steel vessel and bezel, not High-Chrome casting alloy.'
  }
]);

/**
 * Obtiene la definición legible de un código de material.
 * @param {string} materialCode
 * @returns {{ code: string, chipEs: string, chipEn: string, labelEs: string, labelEn: string, materialClass: string }}
 */
export function getMaterialDescriptor(materialCode) {
  const key = String(materialCode || 'A05').trim();
  if (MATERIAL_CATALOG_LABELS[key]) return MATERIAL_CATALOG_LABELS[key];
  const upper = key.toUpperCase();
  return (
    MATERIAL_CATALOG_LABELS[upper] || {
      code: upper,
      chipEs: upper,
      chipEn: upper,
      labelEs: upper,
      labelEn: upper,
      materialClass: 'GENERIC_INDUSTRIAL'
    }
  );
}

/**
 * Evalúa restricciones físicas declarativas entre Tamaño/Serie y Material en una familia.
 * @param {string} familyId
 * @param {string} selectedSize
 * @param {string} selectedMaterial
 * @param {LocaleCode} [locale='es']
 * @returns {{ valid: boolean, reason: string, blockedMaterials: string[] }}
 */
export function evaluateVariantConstraints(familyId, selectedSize, selectedMaterial, locale = 'es') {
  const sizeNorm = String(selectedSize || '').trim().toLowerCase();
  const matNorm = String(selectedMaterial || '').trim().toUpperCase();
  const blocked = [];
  let failureReason = '';

  for (const rule of VARIANT_CONSTRAINT_RULES) {
    if (rule.family && rule.family !== familyId) continue;
    const matchesSize = rule.others.some((tok) => sizeNorm.includes(tok.toLowerCase()));
    if (!matchesSize) continue;

    if (rule.kind === 'excludes') {
      blocked.push(rule.option.toUpperCase());
      if (matNorm === rule.option.toUpperCase()) {
        failureReason = locale === 'en' ? rule.reason_en : rule.reason_es;
      }
    }
  }

  return {
    valid: failureReason.length === 0,
    reason: failureReason,
    blockedMaterials: Array.from(new Set(blocked))
  };
}

/**
 * Clasifica flete y manejo ergonómico NIOSH (`INV-SMAT-SCI-27/40`) sin siglas opacas.
 * @param {number} massKg
 * @param {LocaleCode} [locale='es']
 * @returns {{ massKg: number, freightTier: 'EXPRESS-30KG'|'LTL-TARIMA-POLIPASTO'|'DEDICADO-GRUA', freightLabel: string, liftingIndexShaft: number, handlingLabel: string }}
 */
function computeVariantLogistics(massKg, locale = 'es') {
  const safeMass = Number.isFinite(Number(massKg)) && Number(massKg) > 0 ? Number(massKg) : 0;
  const isEn = locale === 'en';
  const liShaft = Number((safeMass / 11.1).toFixed(2));

  let freightTier = /** @type {'EXPRESS-30KG'|'LTL-TARIMA-POLIPASTO'|'DEDICADO-GRUA'} */ ('EXPRESS-30KG');
  let freightLabel = isEn ? 'Parcel / Express courier (<= 30 kg)' : 'Paquetería / Express (≤ 30 kg)';
  if (safeMass > LTL_FREIGHT_LIMIT_KG) {
    freightTier = 'DEDICADO-GRUA';
    freightLabel = isEn ? 'Dedicated flatbed + crane (> 150 kg)' : 'Plataforma dedicada y grúa (> 150 kg)';
  } else if (safeMass > EXPRESS_FREIGHT_LIMIT_KG || liShaft > 1) {
    freightTier = 'LTL-TARIMA-POLIPASTO';
    freightLabel = isEn ? 'Palletized LTL + hoist' : 'Tarima LTL + polipasto';
  }

  let handlingLabel = isEn ? '1-person manual carry (<= 11.1 kg)' : 'Carga manual 1 técnico (≤ 11.1 kg)';
  if (safeMass >= 23) {
    handlingLabel = isEn ? 'Mechanical hoist required (>= 23 kg)' : 'Requiere polipasto o grúa (≥ 23 kg)';
  } else if (safeMass > 11.1) {
    handlingLabel = isEn ? '2-person assisted mount (11.1–23 kg)' : 'Montaje asistido 2 técnicos (11.1–23 kg)';
  }

  return {
    massKg: safeMass,
    freightTier,
    freightLabel,
    liftingIndexShaft: liShaft,
    handlingLabel
  };
}

/**
 * Resuelve la variante comprable resultante de (Familia, Tamaño, Material),
 * aplicando restricciones declarativas y retornando masa real, foto congruente y logística.
 * @param {any} sku
 * @param {string} [sizeId='']
 * @param {string} [materialId='']
 * @param {LocaleCode} [locale='es']
 */
function resolveBuyableVariant(sku, sizeId = '', materialId = '', locale = 'es') {
  const matrix = sku?.variant_matrix || {};
  const sizes = Array.isArray(matrix.sizes) && matrix.sizes.length > 0 ? matrix.sizes : [matrix.default_size || 'estandar'];
  const resolvedSize = sizes.includes(sizeId) ? sizeId : (matrix.default_size || sizes[0]);

  const rawMaterials = Array.isArray(matrix.materials) && matrix.materials.length > 0
    ? matrix.materials
    : Array.isArray(sku?.available_materials) && sku.available_materials.length > 0
      ? sku.available_materials
      : [sku?.default_material || 'A05'];

  let resolvedMaterial = rawMaterials.includes(materialId) ? materialId : (sku?.default_material || rawMaterials[0]);
  let check = evaluateVariantConstraints(sku?.sku_id || sku?.id || '', resolvedSize, resolvedMaterial, locale);

  if (!check.valid) {
    const safeFallback = rawMaterials.find((m) => !check.blockedMaterials.includes(String(m).toUpperCase()));
    if (safeFallback) {
      resolvedMaterial = safeFallback;
    }
  }

  const massBySize = matrix.mass_by_size_kg || {};
  const rawMass = resolvedSize in massBySize ? massBySize[resolvedSize] : sku?.mass_kg;
  const massKg = rawMass === null ? null : Number(rawMass ?? 0);
  const photoByMat = matrix.photo_by_material || {};
  const photoSrc = photoByMat[resolvedMaterial] || sku?.photo_webp || '';
  const logistics = computeVariantLogistics(massKg, locale);

  return {
    familyId: sku?.sku_id || sku?.id || '',
    sizeId: resolvedSize,
    materialId: resolvedMaterial,
    materialDescriptor: getMaterialDescriptor(resolvedMaterial),
    constraintCheck: check,
    massKg,
    photoSrc,
    logistics
  };
}

const IMAGE_ORIGIN_LABELS = Object.freeze({
  durango_real: { es: 'Fotografía · Almacén Durango', en: 'Shop photo · Durango' },
  durango_pending: { es: 'Vista verificada de refacción', en: 'Verified spare part view' },
  embarque_tecnico: { es: 'Fotografía técnica de equipo', en: 'Technical equipment photo' },
  referencia_tecnica: { es: 'Referencia técnica', en: 'Technical reference' },
  licensed_reference: { es: 'Referencia técnica', en: 'Technical reference' },
  diagrama_cad: { es: 'Ilustración técnica de ingeniería', en: 'Technical engineering illustration' },
  technical_cad: { es: 'Ilustración técnica de ingeniería', en: 'Technical engineering illustration' },
});

/**
 * Formatea etiqueta bilingüe honesta para `image_origin` (D04-V17 / D05-V18).
 * Prohibe emitir "Fotografía · Almacén Durango" sin firma humana aprobada (`approved_don_guillermo_*`).
 * @param {string} [imageOrigin='durango_real']
 * @param {LocaleCode} [lang='es']
 * @param {string} [humanVerifiedBy='']
 */
export function formatImageOriginLabel(imageOrigin = 'durango_real', lang = 'es', humanVerifiedBy = '') {
  const key = String(imageOrigin || 'durango_real');
  if (key === 'durango_real' && !String(humanVerifiedBy || '').startsWith('approved_don_guillermo_')) {
    return lang === 'en' ? IMAGE_ORIGIN_LABELS.durango_pending.en : IMAGE_ORIGIN_LABELS.durango_pending.es;
  }
  const entry = IMAGE_ORIGIN_LABELS[key] || IMAGE_ORIGIN_LABELS.referencia_tecnica;
  return lang === 'en' ? entry.en : entry.es;
}

const MATERIAL_STANDARD_PROOFS = Object.freeze({
  A05: {
    es: 'Trazabilidad de lote y dureza ASTM A532 Clase III Tipo A (Alto Cromo 27%, ≥650 HB)',
    en: 'Batch traceability & ASTM A532 Class III Type A hardness (27% High Chrome, ≥650 HB)',
  },
  A49: {
    es: 'Trazabilidad de lote y composición ASTM A532 / aleación inoxidable para pH ácido',
    en: 'Batch traceability & acid-service ASTM A532 / stainless alloy chemistry',
  },
  R55: {
    es: 'Trazabilidad de lote y dureza Shore A (hule natural antiabrasivo 55 Shore A)',
    en: 'Batch traceability & Shore A hardness (55 Shore A anti-abrasion natural rubber)',
  },
  PU: {
    es: 'Trazabilidad de lote y dureza Shore A (poliuretano colado de alta resiliencia)',
    en: 'Batch traceability & Shore A hardness (high-resilience cast polyurethane)',
  },
  SiC: {
    es: 'Trazabilidad de lote y dureza Vickers (carburo de silicio sinterizado ≥2200 HV)',
    en: 'Batch traceability & Vickers hardness (sintered silicon carbide ≥2200 HV)',
  },
  C21: {
    es: 'Trazabilidad de lote en acero inoxidable AISI 420 templado (recubrimiento cerámico opcional)',
    en: 'Batch traceability for hardened AISI 420 stainless steel (optional ceramic coating)',
  },
  INOX304: {
    es: 'Trazabilidad de lote en acero inoxidable AISI 304',
    en: 'Batch traceability for AISI 304 stainless steel',
  },
  INOX316: {
    es: 'Trazabilidad de lote en acero inoxidable AISI 316 / norma ASTM E11',
    en: 'Batch traceability for AISI 316 stainless steel / ASTM E11 compliance',
  },
  INOX316L: {
    es: 'Trazabilidad de lote en acero inoxidable AISI 316L certificado',
    en: 'Batch traceability for certified AISI 316L stainless steel',
  },
  BRONCE_BRONCE: {
    es: 'Certificación granulométrica ASTM E11 / ISO 3310 (marco y malla bronce)',
    en: 'ASTM E11 / ISO 3310 particle sizing compliance (brass frame & mesh)',
  },
  BRONCE_INOX: {
    es: 'Certificación granulométrica ASTM E11 / ISO 3310 (marco bronce, malla AISI 316)',
    en: 'ASTM E11 / ISO 3310 particle sizing compliance (brass frame, AISI 316 mesh)',
  },
  BRONCE: {
    es: 'Certificación granulométrica ASTM E11 / ISO 3310 (marco bronce)',
    en: 'ASTM E11 / ISO 3310 particle sizing compliance (brass frame)',
  },
  MN18: {
    es: 'Trazabilidad de lote y química ASTM A128 (acero austenítico Mn18Cr2 endurecible por impacto)',
    en: 'Batch traceability & ASTM A128 chemistry (work-hardening Mn18Cr2 manganese steel)',
  },
  CRMO: {
    es: 'Trazabilidad de lote en acero aleado Cr-Mo (320–380 HB resistente al impacto)',
    en: 'Batch traceability for Cr-Mo alloy steel (320–380 HB impact-resistant)',
  },
  PP: {
    es: 'Trazabilidad de lote en polipropileno virgen prensado (servicio 16 bar)',
    en: 'Batch traceability for virgin pressed polypropylene (16 bar service)',
  },
  SAE4140: {
    es: 'Trazabilidad de lote en eje SAE 4140 y carcasa de hierro dúctil',
    en: 'Batch traceability for SAE 4140 alloy shaft & ductile iron housing',
  },
  ACERO_PINTADO: {
    es: 'Trazabilidad de lote en acero estructural con recubrimiento anticorrosivo (prueba 100 psi)',
    en: 'Batch traceability for coated structural steel (100 psi rated)',
  },
});

/**
 * Resuelve la norma técnica/metalúrgica verídica aplicable al material activo (`H01`).
 * @param {string} [materialCode='']
 * @param {LocaleCode} [lang='es']
 * @returns {string}
 */
export function resolveMaterialStandardProof(materialCode = '', lang = 'es') {
  const raw = String(materialCode || '').trim();
  const entry = MATERIAL_STANDARD_PROOFS[raw] || MATERIAL_STANDARD_PROOFS[raw.toUpperCase()];
  if (entry) return lang === 'en' ? entry.en : entry.es;
  return lang === 'en'
    ? 'Batch traceability and dimensional verification against order spec'
    : 'Trazabilidad de lote y verificación dimensional contra especificación del pedido';
}

/**
 * Proyección atómica pura `(SKU × Talla × Material)` para Buy Box y hojas técnicas (`D03-V17`, `D05-V18`).
 * Cero dependencias DOM, LCOM4 = 1.
 * @param {any} sku
 * @param {string} [size='']
 * @param {string} [material='']
 * @param {LocaleCode} [lang='es']
 */
export function resolveVariantProjection(sku, size = '', material = '', lang = 'es') {
  const resolved = resolveBuyableVariant(sku, size, material, lang);
  const matrix = sku?.variant_matrix || {};
  const isEn = lang === 'en';
  const rawMass = resolved.massKg;
  const hasMass = rawMass !== null && Number.isFinite(Number(rawMass)) && Number(rawMass) > 0;
  const massKg = hasMass ? Number(rawMass) : null;
  const massStr = hasMass
    ? (Number.isInteger(massKg) ? String(massKg) : massKg.toFixed(1).replace(/\.0$/, ''))
    : '';
  const massDisplay = hasMass
    ? `${massStr} kg`
    : (isEn ? 'Confirmed on quote by diameter' : 'Confirmado en cotización según diámetro');

  const dimEntry = matrix.dimensions_by_size?.[resolved.sizeId];
  const fallbackTriplet = sku?.geometric_triplet_mm || {};
  const abcDims = isEn
    ? (dimEntry?.label_en || fallbackTriplet.label_en || '')
    : (dimEntry?.label_es || fallbackTriplet.label_es || '');
  const toleranceStd = dimEntry?.tolerance_std || fallbackTriplet.tolerance_std || 'ISO 2768-m';

  const metEntry = matrix.metallurgy_by_material?.[resolved.materialId];
  const metallurgyText = isEn
    ? (metEntry?.en || sku?.hardness_spec_en || resolved.materialDescriptor.labelEn || '')
    : (metEntry?.es || sku?.hardness_spec || resolved.materialDescriptor.labelEs || '');

  const imageOrigin = String(sku?.image_origin || 'referencia_tecnica');
  const humanVerifiedBy = String(sku?.human_verified_by || '');
  const photoByMat = matrix.photo_by_material || {};
  const imageSrc = photoByMat[resolved.materialId] || null;
  const exactMap = matrix.photo_is_exact_material;
  const photoIsExactMaterial =
    exactMap && typeof exactMap === 'object' && resolved.materialId in exactMap
      ? Boolean(exactMap[resolved.materialId])
      : typeof exactMap === 'boolean'
        ? exactMap
        : true;
  const matLabelHuman = isEn ? resolved.materialDescriptor.chipEn : resolved.materialDescriptor.chipEs;
  const standardProof = resolveMaterialStandardProof(resolved.materialId, lang);
  const photoOriginNotice = !photoIsExactMaterial
    ? (isEn
        ? `Geometric reference (selected unit is supplied in ${matLabelHuman})`
        : `Referencia geométrica (el material seleccionado se fabrica en ${matLabelHuman})`)
    : '';

  return {
    size: resolved.sizeId,
    material: resolved.materialId,
    massKg,
    massDisplay,
    showNiosh: hasMass && massKg <= 150,
    abcDims,
    toleranceStd,
    metallurgyText,
    standardProof,
    imageOrigin,
    humanVerifiedBy,
    imageOriginLabel: formatImageOriginLabel(imageOrigin, lang, humanVerifiedBy),
    photoIsExactMaterial,
    photoOriginNotice,
    imageSrc,
    blockedMaterials: resolved.constraintCheck.blockedMaterials,
    reason: resolved.constraintCheck.reason,
  };
}

/**
 * Valida estrictamente que el SKU complemento (`coupled_pair_sku`) sea compatible con
 * la talla/serie y material elegidos en el Buy Box contra su `variant_matrix` y reglas K_Ic.
 * @param {any} primarySku
 * @param {any} coupledSkuOrId
 * @param {string} [sizeId='']
 * @param {string} [materialId='']
 * @param {LocaleCode} [lang='es']
 */
export function validateCoupledSkuForVariant(primarySku, coupledSkuOrId, sizeId = '', materialId = '', lang = 'es') {
  const coupledId = typeof coupledSkuOrId === 'string'
    ? coupledSkuOrId
    : String(coupledSkuOrId?.id || coupledSkuOrId?.sku_id || primarySku?.coupled_pair_sku || '');
  if (!coupledId) {
    return { valid: true, coupledId: '', compatibleSize: sizeId, compatibleMaterial: materialId, blockedMaterials: [], reason: '' };
  }
  const cMatrix = typeof coupledSkuOrId === 'object' && coupledSkuOrId?.variant_matrix ? coupledSkuOrId.variant_matrix : null;
  const check = evaluateVariantConstraints(coupledId, sizeId, materialId, lang);
  let compatibleSize = sizeId;
  let compatibleMaterial = materialId;
  let reason = check.reason;
  let valid = check.valid;

  if (cMatrix) {
    const allowedSizes = Array.isArray(cMatrix.sizes) ? cMatrix.sizes : [];
    const allowedMats = Array.isArray(cMatrix.materials) ? cMatrix.materials : [];
    if (allowedSizes.length > 0 && sizeId && !allowedSizes.includes(sizeId)) {
      compatibleSize = cMatrix.default_size || allowedSizes[0];
    }
    if (allowedMats.length > 0 && materialId && !allowedMats.includes(materialId)) {
      valid = false;
      compatibleMaterial = coupledSkuOrId?.default_material || allowedMats.find((m) => !check.blockedMaterials.includes(String(m).toUpperCase())) || allowedMats[0];
      reason = reason || (lang === 'en'
        ? `${coupledId} does not offer ${materialId}; switched to ${compatibleMaterial}.`
        : `${coupledId} no se fabrica en ${materialId}; ajustado a ${compatibleMaterial}.`);
    }
  }
  return { valid, coupledId, compatibleSize, compatibleMaterial, blockedMaterials: check.blockedMaterials, reason };
}
