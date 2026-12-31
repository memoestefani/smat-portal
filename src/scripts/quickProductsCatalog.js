/**
 * quickProductsCatalog.js
 * ---------------------------------------------------------------------------
 * Fuente Única de Verdad (SSOT) v15.0 para el catálogo comercial SMAT Minerals:
 * jerarquía de 2 niveles Familia -> Variante Comprable (Tamaño × Material),
 * cero códigos BOM públicos y cero exposición de inventarios.
 */

import quickCheckoutCatalog from '../../data/quick_checkout_Catalog.json' with { type: 'json' };
import { evaluateVariantConstraints, getMaterialDescriptor } from './variantConstraintEngine.js';
import { SMAT_CART_LABELS } from './i18nDomainLabels.js';
import { SUPPLY_CLASS_CANONICAL, getSupplyClassLabel } from './commercialSurfaceContract.js';

const VALID_SUPPLY_CLASSES = new Set(SUPPLY_CLASS_CANONICAL.map((c) => c.key));

export const CATALOG_PAGE_SIZE = 36;

export function getSupplyClassForSku(sku) {
  const explicit = String(sku?.supply_class || '').trim().toLowerCase();
  if (VALID_SUPPLY_CLASSES.has(explicit)) return explicit;
  if (String(sku?.vertical || '').toLowerCase() === 'control') return 'lab_instrument';
  if (String(sku?.purchase_mode || '') === 'engineering_rfq' || String(sku?.stock_regime || '') === 'ingenieria_proyecto') {
    return 'capital_equipment';
  }
  return 'wear_spare';
}

const CANONICAL_QUICK_SKUS = Array.isArray(quickCheckoutCatalog) ? quickCheckoutCatalog : [];

const CANONICAL_DIAGRAM_KINDS = Object.freeze([
  'pump',
  'impulsor',
  'revestimientos',
  'throatbush',
  'sello',
  'soporte',
  'bombeo',
  'clasificacion',
  'desaguado',
  'flotacion',
  'shaft-sleeve-d075c21',
  'expeller-ring-d4029a05',
  'back-liner-d4032r55',
  'cyclone-apex-vortex',
  'flotation-rotor-stator',
  'pinch-knife-valve',
  'filter-press-plate-cloth'
]);

const CANONICAL_V32_DIAGRAM_KINDS = Object.freeze([
  'marcy_scale',
  'astm_sieves',
  'lab_comminution_pan',
  'batch_filter',
  'impeller_5vane',
  'wet_kit_554',
  'expeller_seal',
  'bearing_cartridge',
  'volute_liner',
  'cyclone_d6_d20',
  'coupled_pump_cyclone',
  'urethane_screen_th48',
  'urethane_screen_panel_305',
  'filter_press',
  'filter_plate_shifter',
  'flotation_cell'
]);

const AVENUE_METADATA = Object.freeze({
  avenida_1_bombeo: {
    id: 'avenida_1_bombeo',
    code: 'AV-01',
    gateLock: 'G1-G2',
    labelEs: 'Bombas para Lodos y Repuestos de Desgaste',
    labelEn: 'Horizontal & Vertical Slurry Pumps and Wear Parts'
  },
  avenida_2_hidrociclones: {
    id: 'avenida_2_hidrociclones',
    code: 'AV-02',
    gateLock: 'G3',
    labelEs: 'Clasificación — Hidrociclones y Molienda',
    labelEn: 'Classification — Hydrocyclones & Grinding'
  },
  avenida_3_cribas_mallas: {
    id: 'avenida_3_cribas_mallas',
    code: 'AV-03',
    gateLock: 'G2-G3',
    labelEs: 'Cribado — Mallas de Uretano y Trituración',
    labelEn: 'Screening — Urethane Decks & Crushing'
  },
  avenida_4_flotacion_valvulas: {
    id: 'avenida_4_flotacion_valvulas',
    code: 'AV-04',
    gateLock: 'G4',
    labelEs: 'Flotación — Kits Rotor-Estator y Mecanismos',
    labelEn: 'Flotation — Rotor-Stator Kits & Mechanisms'
  },
  avenida_5_filtracion: {
    id: 'avenida_5_filtracion',
    code: 'AV-05',
    gateLock: 'G5',
    labelEs: 'Filtración — Placas, Lonas y Espesadores',
    labelEn: 'Filtration — Plates, Cloths & Thickeners'
  },
  avenida_5_laboratorio: {
    id: 'avenida_5_laboratorio',
    code: 'AV-05-LAB',
    gateLock: 'G3-G5',
    labelEs: 'Control de Procesos y Laboratorio Metalúrgico',
    labelEn: 'Process Control & Metallurgical Laboratory'
  },
  avenida_6a_paquete_casado: {
    id: 'avenida_6a_paquete_casado',
    code: 'AV-6A',
    gateLock: 'G2',
    labelEs: 'Conjuntos Acoplados Bomba + Hidrociclón',
    labelEn: 'Coupled Slurry Pump + Hydrocyclone Packages'
  }
});

export const SUPPLY_REGIME_LABELS = Object.freeze({
  cotizacion_directa: {
    code: 'cotizacion_directa',
    badgeEs: 'Cotización directa · Durango',
    badgeEn: 'Direct quote · Durango',
    leadTimeDaysRange: [3, 14],
    advancePaymentRequiredPct: 0
  },
  ingenieria_proyecto: {
    code: 'ingenieria_proyecto',
    badgeEs: 'Ingeniería y cotización',
    badgeEn: 'Engineering quote',
    leadTimeDaysRange: [21, 60],
    advancePaymentRequiredPct: 50
  }
});

/**
 * Formatea masa real respetando `mass_is_estimate` (`INV-SMAT-SCI-40`).
 */
export function formatSkuMassLabel(sku, lang = 'es') {
  const mass = Number(sku?.mass_kg ?? sku?.weight_kg ?? 0);
  if (!Number.isFinite(mass) || mass <= 0) return lang === 'en' ? 'Per configuration' : 'Según configuración';
  const numStr = Number.isInteger(mass) ? String(mass) : mass.toFixed(1).replace(/\.0$/, '');
  if (sku?.mass_is_estimate) {
    return lang === 'en' ? `From ${numStr} kg (per configuration)` : `Desde ${numStr} kg (según configuración)`;
  }
  return `${numStr} kg`;
}

/**
 * Texto único y claro para el CTA primario de compra/cotización.
 */
export function getSkuPrimaryCtaLabel(sku, lang = 'es') {
  const regime = String(sku?.stock_regime || 'cotizacion_directa');
  const isEn = String(lang).toLowerCase() === 'en';
  if (regime === 'ingenieria_proyecto' || regime === 'bajo_proyecto') {
    return isEn ? '+ Add equipment' : '+ Agregar equipo';
  }
  return isEn ? SMAT_CART_LABELS.en.addCta : SMAT_CART_LABELS.es.addCta;
}

/**
 * Determina la acción de vitrina según purchase_mode (D08 / V22 Anti-Blind-Add):
 * exactamente 2 modos: compra directa para `fixed_unit`, o configurar variante/especificación en PDP.
 */
export function getSkuStorefrontAction(sku, lang = 'es') {
  const isEn = String(lang).toLowerCase() === 'en';
  const mode = String(sku?.purchase_mode || (sku?.stock_regime === 'ingenieria_proyecto' ? 'engineering_rfq' : 'configurable'));
  if (mode === 'engineering_rfq') {
    return {
      kind: 'link',
      label: isEn ? 'Configure & Quote →' : 'Especificar y cotizar →',
    };
  }
  const sizesCount = Array.isArray(sku?.variant_matrix?.sizes) ? sku.variant_matrix.sizes.length : 0;
  const matsCount = Array.isArray(sku?.variant_matrix?.materials)
    ? sku.variant_matrix.materials.length
    : (Array.isArray(sku?.available_materials) ? sku.available_materials.length : 1);

  if (mode === 'fixed_unit' && sizesCount <= 1 && matsCount <= 1) {
    return {
      kind: 'add',
      label: isEn ? SMAT_CART_LABELS.en.addCta : SMAT_CART_LABELS.es.addCta,
    };
  }
  if (sizesCount > 1 && matsCount > 1) {
    return {
      kind: 'link',
      label: isEn ? 'Select size & alloy →' : 'Seleccionar medida y aleación →',
    };
  }
  if (sizesCount > 1 && matsCount <= 1) {
    return {
      kind: 'link',
      label: isEn ? 'Select size →' : 'Elegir medida →',
    };
  }
  if (sizesCount <= 1 && matsCount > 1) {
    return {
      kind: 'link',
      label: isEn ? 'Select material →' : 'Elegir material →',
    };
  }
  return {
    kind: 'link',
    label: isEn ? 'Select size & alloy →' : 'Seleccionar medida y aleación →',
  };
}

const LEGACY_QC_TO_CANONICAL_SKU = Object.freeze({
  'SKU-QC-01': 'SMAT-PUMP-IMP-AH',
  'SKU-QC-02': 'SMAT-LAB-VASO-1000',
  'SKU-QC-03': 'SMAT-LAB-TAMIZ-E11',
  'SKU-QC-04': 'SMAT-LAB-ROTAP-MECH',
  'SKU-QC-05': 'SMAT-PUMP-EXPELLER-KIT',
  'SKU-QC-06': 'SMAT-PUMP-BRG-005M',
  'SKU-QC-07': 'SMAT-LAB-PLATO-TENT',
  'SKU-QC-08': 'SMAT-PUMP-WETKIT-554',
  'SKU-QC-09': 'SMAT-SCR-MOD-1X1',
  'SKU-QC-10': 'SMAT-PUMP-LINERS-AH',
  'SKU-QC-11': 'SMAT-CYC-D6-D20',
  'SKU-QC-12': 'SMAT-COUPLED-PUMP-CYC',
  'SKU-QC-13': 'SMAT-SCR-TH48-30',
  'SKU-QC-14': 'SMAT-FLOT-MECH-18SP',
  'SKU-QC-15': 'SMAT-LAB-PULV-DISC',
  'SKU-QC-16': 'SMAT-LAB-FILTRO-BATCH',
  'SKU-QC-17': 'SMAT-FILT-CLOTH-PLATE',
  'SKU-QC-18': 'SMAT-FILT-SHIFTER-CHAIN',
  'SKU-QC-19': 'SMAT-LAB-MARCY-1000',
  'SMAT-PUMP-IMP-5V': 'SMAT-PUMP-IMP-AH',
  'SMAT-PUMP-TB-LIN': 'SMAT-PUMP-LINERS-AH',
  'SMAT-PUMP-EXP-RING': 'SMAT-PUMP-EXPELLER-KIT',
  'SMAT-PUMP-FPL-INSERT': 'SMAT-PUMP-LINERS-AH',
  'SMAT-CYC-VORTEX-SIC': 'SMAT-CYC-D6-D20',
  'SMAT-CYC-APEX-SIC': 'SMAT-CYC-D6-D20',
  'SMAT-CYC-CONE-PU': 'SMAT-CYC-D6-D20'
});

const LEGACY_SLUG_TO_CANONICAL_SKU = Object.freeze({
  'hidrociclon-d20-vortex-apex-ceramico-sic': 'SMAT-CYC-D6-D20',
  'panel-criba-poliuretano-modular-305x305': 'SMAT-SCR-MOD-1X1',
  'balanza-densidad-pulpa-marcy-1000ml': 'SMAT-LAB-MARCY-1000',
  'placa-filtro-prensa-polipropileno-1200mm': 'SMAT-FILT-CLOTH-PLATE',
  'celda-flotacion-mecanica-kit-rotor-estator': 'SMAT-FLOT-MECH-18SP',
  'impulsor-5-alabes-alto-cromo-cr27': 'SMAT-PUMP-IMP-AH',
  'cartucho-rodamientos-heavy-duty-005m': 'SMAT-PUMP-BRG-005M',
  'sello-centrifugo-expulsor-seco-cr27': 'SMAT-PUMP-EXPELLER-KIT',
  'd20-hydrocyclone-sic-ceramic-vortex-apex': 'SMAT-CYC-D6-D20',
  'modular-polyurethane-screen-panel-305x305': 'SMAT-SCR-MOD-1X1',
  'marcy-pulp-density-scale-1000ml': 'SMAT-LAB-MARCY-1000',
  'polypropylene-filter-press-plate-1200mm': 'SMAT-FILT-CLOTH-PLATE',
  'mechanical-flotation-cell-rotor-stator-kit': 'SMAT-FLOT-MECH-18SP',
  '5-vane-high-chrome-cr27-impeller': 'SMAT-PUMP-IMP-AH',
  '005m-heavy-duty-bearing-cartridge': 'SMAT-PUMP-BRG-005M',
  'cr27-dry-centrifugal-expeller-seal': 'SMAT-PUMP-EXPELLER-KIT'
});

/**
 * Devuelve las familias comprables enriquecidas con variantes (Tamaño × Material)
 * y etiquetas limpias sin códigos BOM ni inventarios.
 */
export function getQuickProductsCatalog() {
  return CANONICAL_QUICK_SKUS.map((sku) => {
    const rawRegime = String(sku.stock_regime || 'cotizacion_directa');
    const regimeKey = rawRegime === 'ingenieria_proyecto' || rawRegime === 'bajo_proyecto'
      ? 'ingenieria_proyecto'
      : 'cotizacion_directa';
    const regimeMeta = SUPPLY_REGIME_LABELS[regimeKey];
    const materials = Array.isArray(sku.available_materials) && sku.available_materials.length > 0
      ? sku.available_materials
      : [sku.default_material || 'A05'];
    const configOptionsEs = Array.isArray(sku.config_options_es) && sku.config_options_es.length > 0
      ? sku.config_options_es
      : materials.map((mat) => {
        const desc = getMaterialDescriptor(mat);
        return { value: mat, label: desc.labelEs };
      });
    const configOptionsEn = Array.isArray(sku.config_options_en) && sku.config_options_en.length > 0
      ? sku.config_options_en
      : materials.map((mat) => {
        const desc = getMaterialDescriptor(mat);
        return { value: mat, label: desc.labelEn };
      });

    return {
      ...sku,
      id: sku.id || sku.sku_id,
      sku_id: sku.sku_id || sku.id,
      supply_class: getSupplyClassForSku(sku),
      supply_class_label_es: getSupplyClassLabel(getSupplyClassForSku(sku), 'es'),
      supply_class_label_en: getSupplyClassLabel(getSupplyClassForSku(sku), 'en'),
      stock_regime: regimeKey,
      availability_regime: regimeKey,
      short_title_es: sku.short_title_es || sku.title_es,
      short_title_en: sku.short_title_en || sku.title_en,
      compat_short_es: sku.compat_short_es || '',
      compat_short_en: sku.compat_short_en || '',
      atomic_codes: [],
      gallery_webp: Array.isArray(sku.gallery_webp) && sku.gallery_webp.length > 0
        ? sku.gallery_webp
        : [{ slot: 'primary', src: sku.photo_webp || `/images/productos/${sku.slug_es}.webp`, caption_es: sku.title_es, caption_en: sku.title_en }],
      config_options_es: configOptionsEs,
      config_options_en: configOptionsEn,
      regimeMeta
    };
  });
}

export function getQuickProductBySlugOrAlias(slugOrId) {
  if (!slugOrId || typeof slugOrId !== 'string') return null;
  const normalized = slugOrId.trim().toLowerCase();
  const mappedSkuId =
    LEGACY_SLUG_TO_CANONICAL_SKU[normalized] ||
    LEGACY_QC_TO_CANONICAL_SKU[slugOrId.trim().toUpperCase()] ||
    null;
  const catalog = getQuickProductsCatalog();
  for (const sku of catalog) {
    if (
      (mappedSkuId && (sku.id === mappedSkuId || sku.sku_id === mappedSkuId)) ||
      String(sku.id || '').toLowerCase() === normalized ||
      String(sku.sku_id || '').toLowerCase() === normalized ||
      String(sku.legacy_sku_id || '').toLowerCase() === normalized ||
      sku.slug_es.toLowerCase() === normalized ||
      sku.slug_en.toLowerCase() === normalized ||
      (Array.isArray(sku.aliases_es) && sku.aliases_es.some((a) => a.toLowerCase() === normalized)) ||
      (Array.isArray(sku.aliases_en) && sku.aliases_en.some((a) => a.toLowerCase() === normalized))
    ) {
      return sku;
    }
  }
  return null;
}

export function getAllStaticProductRouteEntries(locale = 'es', options = {}) {
  const { includeAliases = false } = options;
  const catalog = getQuickProductsCatalog();
  const seen = new Set();
  const entries = [];
  for (const sku of catalog) {
    const primarySlug = locale === 'en' ? sku.slug_en : sku.slug_es;
    const aliases = includeAliases ? (locale === 'en' ? (sku.aliases_en || []) : (sku.aliases_es || [])) : [];
    for (const routeSlug of [primarySlug, ...aliases]) {
      if (!seen.has(routeSlug)) {
        seen.add(routeSlug);
        entries.push({
          routeSlug,
          isCanonical: routeSlug === primarySlug,
          canonicalSlug: primarySlug,
          sku
        });
      }
    }
  }
  return entries;
}

export function getQuickProductsByAvenue() {
  const grouped = {};
  for (const key of Object.keys(AVENUE_METADATA)) {
    grouped[key] = [];
  }
  for (const sku of getQuickProductsCatalog()) {
    const rawPrimary = sku.primary_avenue || sku.avenue || 'avenida_1_bombeo';
    const primaryKey = grouped[rawPrimary] ? rawPrimary : 'avenida_1_bombeo';
    grouped[primaryKey].push({
      ...sku,
      primary_avenue: primaryKey,
      facet_avenues: [primaryKey, ...(Array.isArray(sku.secondary_avenues) ? sku.secondary_avenues : [])].filter(Boolean)
    });
  }
  return grouped;
}

/**
 * Verifica que todas las familias comprables declaren variantes válidas y diagrama activo.
 */
export function verifyCatalogReferentialIntegrity() {
  const invalidVariants = [];
  for (const sku of CANONICAL_QUICK_SKUS) {
    const hasMatrix = sku.variant_matrix && Array.isArray(sku.variant_matrix.sizes) && sku.variant_matrix.sizes.length > 0;
    const hasBomLeak = Array.isArray(sku.atomic_codes) && sku.atomic_codes.length > 0;
    const validClass = VALID_SUPPLY_CLASSES.has(getSupplyClassForSku(sku));
    const defaultCheck = evaluateVariantConstraints(
      sku.sku_id || sku.id,
      sku.variant_matrix?.default_size || sku.variant_matrix?.sizes?.[0] || '',
      sku.default_material || 'A05',
      'es'
    );
    if (!hasMatrix || hasBomLeak || !validClass || !defaultCheck.valid) {
      invalidVariants.push(sku.sku_id || sku.id);
    }
  }
  return {
    valid: invalidVariants.length === 0 && CANONICAL_QUICK_SKUS.length >= 19,
    skuCount: CANONICAL_QUICK_SKUS.length,
    coveredAtomicPartCount: 0,
    nonPumpContamination: [],
    orphanCodes: invalidVariants
  };
}

export function verifyDiagramSurjectivity() {
  const covered = new Set();
  for (const sku of CANONICAL_QUICK_SKUS) {
    if (sku.diagram_id) covered.add(sku.diagram_id);
    if (sku.secondary_diagram_id) covered.add(sku.secondary_diagram_id);
    if (Array.isArray(sku.diagram_aliases)) {
      for (const alias of sku.diagram_aliases) covered.add(alias);
    }
  }
  const missing = CANONICAL_DIAGRAM_KINDS.filter((kind) => !covered.has(kind));
  const missingV32 = CANONICAL_V32_DIAGRAM_KINDS.filter((kind) => !covered.has(kind));
  return {
    surjective: missing.length === 0 && missingV32.length === 0,
    totalKinds: CANONICAL_DIAGRAM_KINDS.length,
    v32TotalKinds: CANONICAL_V32_DIAGRAM_KINDS.length,
    coveredCount: covered.size,
    missingKinds: missing,
    missingV32Kinds: missingV32
  };
}

export function getVerticalCatalogSubset(vertical, options = {}) {
  const { includeRfqOnly = true } = options;
  const target = String(vertical || '').trim().toLowerCase();
  const baseCatalog = getQuickProductsCatalog();
  const filtered = includeRfqOnly
    ? baseCatalog
    : baseCatalog.filter((sku) => sku.catalog_visibility !== 'rfq_list_only' && sku.catalog_visibility !== 'quote_only');
  if (!target || target === 'all' || target === 'todos') return filtered;
  return filtered.filter((sku) => String(sku.vertical || '').toLowerCase() === target);
}

/**
 * Mapea cada SKU al área de planta mutuamente excluyente usada en Home y `/catalogo/`.
 * @param {any} sku
 * @returns {'bombeo'|'clasificacion'|'flotacion'|'filtracion'|'control'}
 */
export function mapSkuToAreaBucket(sku) {
  const v = String(sku?.vertical || 'bombeo').toLowerCase();
  if (v === 'clasificacion') return 'clasificacion';
  if (v === 'flotacion') return 'flotacion';
  if (v === 'filtracion') return 'filtracion';
  if (v === 'control') return 'control';
  return 'bombeo';
}

/**
 * Verdad fotográfica de vitrina: solo SKUs públicos con fotografía real verificada
 * entran al grid fotográfico principal (`#catalog-open-sku-grid`).
 * @param {any} sku
 * @returns {boolean}
 */
export function isCatalogPublicPhotoVerified(sku) {
  return sku?.catalog_visibility === 'public' && sku?.media_status === 'verified';
}

/**
 * Fuente única SSOT para contadores de vitrina (`17` con foto verificada + `6` bajo cotización textual = `23`).
 */
export function getCatalogVisibilityCounts() {
  const allSkus = getQuickProductsCatalog();
  const publicSkus = allSkus.filter(isCatalogPublicPhotoVerified);
  const rfqOnlySkus = allSkus.filter((s) => !isCatalogPublicPhotoVerified(s));
  const byBucket = {
    bombeo: 0,
    clasificacion: 0,
    flotacion: 0,
    filtracion: 0,
    control: 0,
  };
  const byPublicBucket = {
    bombeo: 0,
    clasificacion: 0,
    flotacion: 0,
    filtracion: 0,
    control: 0,
  };
  const bySupplyClass = {
    wear_spare: 0,
    lab_instrument: 0,
    capital_equipment: 0,
  };
  const byPublicSupplyClass = {
    wear_spare: 0,
    lab_instrument: 0,
    capital_equipment: 0,
  };
  for (const sku of allSkus) {
    const b = mapSkuToAreaBucket(sku);
    const sc = getSupplyClassForSku(sku);
    byBucket[b] += 1;
    bySupplyClass[sc] += 1;
    if (isCatalogPublicPhotoVerified(sku)) {
      byPublicBucket[b] += 1;
      byPublicSupplyClass[sc] += 1;
    }
  }
  const projectOrderCount = allSkus.filter((s) => s.stock_regime === 'ingenieria_proyecto').length;
  return {
    totalCount: allSkus.length,
    publicCount: publicSkus.length,
    rfqOnlyCount: rfqOnlySkus.length,
    byBucket,
    byPublicBucket,
    bySupplyClass,
    byPublicSupplyClass,
    projectOrderCount,
  };
}
