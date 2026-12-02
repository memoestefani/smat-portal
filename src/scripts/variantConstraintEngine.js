/**
 * variantConstraintEngine.js
 * ---------------------------------------------------------------------------
 * Motor declarativo puro de variantes comprables (Familia -> Tamaño × Material),
 * restricciones físicas (K_Ic SiC INV-SMAT-SCI-26) y logística real NIOSH (INV-SMAT-SCI-27/40).
 * Cohesión LCOM4 = 1, Zero-DOM, Zero-Network, tipado JSDoc estricto.
 */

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
    chipEs: 'Cerámica HVOF',
    chipEn: 'HVOF Ceramic',
    labelEs: 'Camisa Recubierta Cerámica HVOF (≥68 HRC)',
    labelEn: 'HVOF Ceramic-Coated Sleeve (≥68 HRC)',
    materialClass: 'C21_CERAMIC'
  },
  INOX304: {
    code: 'INOX304',
    chipEs: 'Acero Inox 304',
    chipEn: '304 Stainless',
    labelEs: 'Acero Inoxidable 304',
    labelEn: '304 Stainless Steel',
    materialClass: 'INOX_304'
  },
  INOX316L: {
    code: 'INOX316L',
    chipEs: 'Malla Inox 316L',
    chipEn: '316L Stainless',
    labelEs: 'Acero Inoxidable 316L Certificado',
    labelEn: 'Certified 316L Stainless Steel',
    materialClass: 'INOX_316L'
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
      'En bombas de 8x6 o mayores, el kit de extremo húmedo se suministra en Alto Cromo 27% o configuración híbrida con Hule Natural para evitar rotura frágil.',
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
      'La báscula tipo Marcy utiliza vaso y carátula en acero inoxidable 304 sellado; no emplea fundición de Alto Cromo.',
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
export function computeVariantLogistics(massKg, locale = 'es') {
  const safeMass = Number.isFinite(Number(massKg)) && Number(massKg) > 0 ? Number(massKg) : 0;
  const isEn = locale === 'en';
  const liShaft = Number((safeMass / 11.1).toFixed(2));

  let freightTier = /** @type {'EXPRESS-30KG'|'LTL-TARIMA-POLIPASTO'|'DEDICADO-GRUA'} */ ('EXPRESS-30KG');
  let freightLabel = isEn ? 'Parcel / Express courier (<= 30 kg)' : 'Paquetería / Express (≤ 30 kg)';
  if (safeMass > 150) {
    freightTier = 'DEDICADO-GRUA';
    freightLabel = isEn ? 'Dedicated flatbed + crane (> 150 kg)' : 'Plataforma dedicada y grúa (> 150 kg)';
  } else if (safeMass > 30 || liShaft > 1) {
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
export function resolveBuyableVariant(sku, sizeId = '', materialId = '', locale = 'es') {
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
  const massKg = Number(massBySize[resolvedSize] ?? sku?.mass_kg ?? 0);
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
