/**
 * quickProductsCatalog.js
 * ---------------------------------------------------------------------------
 * Fuente Única de Verdad (SSOT) para el Plano 1 de Compra Rápida (PRD v3.0/v3.2 §6.1).
 * 19 SKUs canónicos distribuidos en las 6 Avenidas Operativas (AV-01..AV-6A),
 * con Unión Discriminada Honesta (ARB-SMAT-37): los 6 SKUs de bombeo cubren
 * las 13 piezas atómicas de atomic_parts.json y los 13 SKUs de laboratorio,
 * ciclones, mallas, filtración y flotación tienen linked_atomic_codes = [].
 */

import atomicPartsCatalog from '../../data/atomic_parts.json' with { type: 'json' };
import bomCatalogJson from '../../data/bom_catalog.json' with { type: 'json' };
import quickCheckoutCatalog from '../../data/quick_checkout_Catalog.json' with { type: 'json' };

const CANONICAL_QUICK_SKUS = Array.isArray(bomCatalogJson?.process_equipment) && bomCatalogJson.process_equipment.length > 0
  ? bomCatalogJson.process_equipment
  : quickCheckoutCatalog;

export function getBomCatalog() {
  return bomCatalogJson;
}

export function getBomPumpSeries() {
  return Array.isArray(bomCatalogJson?.series) ? bomCatalogJson.series : [];
}

export function getBomCompositeKits() {
  return Array.isArray(bomCatalogJson?.composite_kits) ? bomCatalogJson.composite_kits : [];
}

export function getBomAtomsBySeriesAndZone(seriesId = '', zone = 'all', material = 'all') {
  const atoms = Array.isArray(bomCatalogJson?.atoms) ? bomCatalogJson.atoms : [];
  const normSeries = String(seriesId || '').trim().toLowerCase();
  const normZone = String(zone || 'all').trim().toLowerCase();
  const normMat = String(material || 'all').trim().toUpperCase();
  return atoms.filter((atom) => {
    const matchSeries = !normSeries || normSeries === 'all' || (atom.series_list || []).some((s) => s.toLowerCase() === normSeries);
    const matchZone = !normZone || normZone === 'all' || String(atom.zone || '').toLowerCase().includes(normZone);
    const matchMat = !normMat || normMat === 'ALL' || String(atom.material_code || '').toUpperCase() === normMat;
    return matchSeries && matchZone && matchMat;
  });
}

const CANONICAL_DIAGRAM_KINDS = Object.freeze([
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

export const AVENUE_METADATA = Object.freeze({
  avenida_1_bombeo: {
    id: 'avenida_1_bombeo',
    code: 'AV-01',
    gateLock: 'G1-G2',
    labelEs: 'Avenida 1 — Bombeo de Lodos Horizontal (Extremo Húmedo + Potencia)',
    labelEn: 'Avenue 1 — Horizontal Slurry Pumping (Wet-End + Power End)'
  },
  avenida_2_hidrociclones: {
    id: 'avenida_2_hidrociclones',
    code: 'AV-02',
    gateLock: 'G3',
    labelEs: 'Avenida 2 — Hidrociclones e Inserciones SiC (D6 a D20)',
    labelEn: 'Avenue 2 — Hydrocyclones & SiC Inserts (D6 to D20)'
  },
  avenida_3_cribas_mallas: {
    id: 'avenida_3_cribas_mallas',
    code: 'AV-03',
    gateLock: 'G2-G3',
    labelEs: 'Avenida 3 — Cribas Vibratorias, Mallas Finas TH48-30 y Módulos 1\'x1\'',
    labelEn: 'Avenue 3 — Vibrating Screens, TH48-30 Fine Screens & 1\'x1\' Modules'
  },
  avenida_4_flotacion_valvulas: {
    id: 'avenida_4_flotacion_valvulas',
    code: 'AV-04',
    gateLock: 'G4',
    labelEs: 'Avenida 4 — Flotación (#18 SP, #24, #30) y Válvulas de Lodos (Pinch/Guillotina)',
    labelEn: 'Avenue 4 — Flotation (#18 SP, #24, #30) & Slurry Valves (Pinch/Knife Gate)'
  },
  avenida_5_filtracion: {
    id: 'avenida_5_filtracion',
    code: 'AV-05',
    gateLock: 'G5',
    labelEs: 'Avenida 5 — Filtros Prensa (Placas PP, Lonas Calandradas y Corre-Placas)',
    labelEn: 'Avenue 5 — Filter Presses (PP Plates, Calendered Cloths & Plate Shifter)'
  },
  avenida_5_laboratorio: {
    id: 'avenida_5_laboratorio',
    code: 'AV-05-LAB',
    gateLock: 'G3-G5',
    labelEs: 'Avenida 5 · Lab — Control Metalúrgico (Balanza Marcy, Tamices ASTM E11, Ro-Tap y Filtro Batch)',
    labelEn: 'Avenue 5 · Lab — Metallurgical Control (Marcy Scale, ASTM E11 Sieves, Ro-Tap & Batch Filter)'
  },
  avenida_6a_paquete_casado: {
    id: 'avenida_6a_paquete_casado',
    code: 'AV-6A',
    gateLock: 'G2',
    labelEs: 'Avenida 6A — Paquete Casado Bomba de Lodos + Hidrociclón (5:5:4)',
    labelEn: 'Avenue 6A — Married Slurry Pump + Hydrocyclone Package (5:5:4)'
  }
});

const STOCK_REGIME_LABELS = Object.freeze({
  hay: {
    code: 'hay',
    badgeEs: 'Disponible · Durango',
    badgeEn: 'Available · Durango',
    leadTimeDaysRange: [1, 3],
    advancePaymentRequiredPct: 0
  },
  se_pide: {
    code: 'se_pide',
    badgeEs: 'Programado · 2–4 sem',
    badgeEn: 'Scheduled · 2–4 wks',
    leadTimeDaysRange: [14, 28],
    advancePaymentRequiredPct: 30
  },
  se_fabrica: {
    code: 'se_fabrica',
    badgeEs: 'Sobre fabricación · Durango',
    badgeEn: 'Made to Order · Durango',
    leadTimeDaysRange: [28, 45],
    advancePaymentRequiredPct: 50
  },
  bajo_proyecto: {
    code: 'bajo_proyecto',
    badgeEs: 'Bajo proyecto · Durango',
    badgeEn: 'Project Order · Durango',
    leadTimeDaysRange: [30, 60],
    advancePaymentRequiredPct: 50
  }
});

const MATERIAL_DISPLAY_LABELS = Object.freeze({
  A05: {
    es: 'Alto Cromo 27% Cr (≥650 HB)',
    en: '27% High-Chrome A05 (≥650 HB)'
  },
  A49: {
    es: 'Aleación Inox / A49 (pH Ácido)',
    en: 'Stainless / A49 Alloy (Acidic pH)'
  },
  R55: {
    es: 'Hule Natural R55 (55 Shore A)',
    en: 'Natural Rubber R55 (55 Shore A)'
  },
  PU: {
    es: 'Poliuretano U01 (85 Shore A)',
    en: 'Cast Polyurethane U01 (85 Shore A)'
  },
  U01: {
    es: 'Poliuretano U01 (85 Shore A)',
    en: 'Cast Polyurethane U01 (85 Shore A)'
  },
  SiC: {
    es: 'Carburo de Silicio SiC (≥2200 HV)',
    en: 'Silicon Carbide SiC (≥2200 HV)'
  },
  C21: {
    es: 'Camisa Cerámica HVOF C21 (≥68 HRC)',
    en: 'HVOF Ceramic Sleeve C21 (≥68 HRC)'
  }
});

/**
 * Formatea masa honesta respetando `mass_is_estimate` para equipos ensamblados (`INV-SMAT-SCI-40`).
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
 * Vincula el copy del CTA primario al `stock_regime` real del SKU.
 */
export function getSkuPrimaryCtaLabel(sku, lang = 'es') {
  const regime = String(sku?.stock_regime || 'hay');
  if (regime === 'bajo_proyecto') {
    return lang === 'en' ? 'Request manufacturing quote' : 'Solicitar cotización de fabricación';
  }
  return lang === 'en' ? '+ Add to quote' : '+ Agregar a cotización';
}

/**
 * Mapa biyectivo de compatibilidad entre IDs legados (SKU-QC-01..19 e intermedios)
 * y los 19 IDs canónicos SMAT-* de prd_smatminerals_web_v3.md §6.1 (ARB-SMAT-41).
 */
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

/**
 * Resuelve cualquier identificador (SMAT-*, SKU-QC-01..19, slug o alias)
 * al ID canónico SMAT-* de los 19 SKUs del catálogo v3.3.
 */
export function resolveCanonicalSkuId(idOrLegacy) {
  if (!idOrLegacy || typeof idOrLegacy !== 'string') return '';
  const trimmed = idOrLegacy.trim();
  const upper = trimmed.toUpperCase();
  if (LEGACY_QC_TO_CANONICAL_SKU[upper]) {
    return LEGACY_QC_TO_CANONICAL_SKU[upper];
  }
  const direct = CANONICAL_QUICK_SKUS.find(
    (s) =>
      String(s.id || s.sku_id || '').toUpperCase() === upper ||
      String(s.legacy_sku_id || '').toUpperCase() === upper
  );
  if (direct) return direct.id || direct.sku_id;
  const bySlug = getQuickProductBySlugOrAlias(trimmed);
  return bySlug ? (bySlug.id || bySlug.sku_id) : trimmed;
}

/**
 * Devuelve los 19 SKUs canónicos enriquecidos con metadatos de régimen, imagen y opciones de configuración.
 */
export function getQuickProductsCatalog() {
  return CANONICAL_QUICK_SKUS.map((sku) => {
    const regimeMeta = STOCK_REGIME_LABELS[sku.stock_regime] || STOCK_REGIME_LABELS.hay;
    const avenueMeta = AVENUE_METADATA[sku.avenue] || AVENUE_METADATA.avenida_1_bombeo;
    const resolvedCodes = Array.isArray(sku.linked_atomic_codes)
      ? sku.linked_atomic_codes
      : (sku.atomic_codes || []);
    const materials = Array.isArray(sku.available_materials) && sku.available_materials.length > 0
      ? sku.available_materials
      : [sku.default_material || 'A05'];
    const configOptionsEs = Array.isArray(sku.config_options_es) && sku.config_options_es.length > 0
      ? sku.config_options_es
      : materials.map((mat) => ({
        value: mat,
        label: `${mat} — ${(MATERIAL_DISPLAY_LABELS[mat]?.es) || mat}`
      }));
    const configOptionsEn = Array.isArray(sku.config_options_en) && sku.config_options_en.length > 0
      ? sku.config_options_en
      : materials.map((mat) => ({
        value: mat,
        label: `${mat} — ${(MATERIAL_DISPLAY_LABELS[mat]?.en) || mat}`
      }));
    return {
      ...sku,
      id: sku.id || sku.sku_id,
      sku_id: sku.sku_id || sku.id,
      short_title_es: sku.short_title_es || sku.title_es,
      short_title_en: sku.short_title_en || sku.title_en,
      compat_short_es: sku.compat_short_es || sku.oem_cross_ref,
      compat_short_en: sku.compat_short_en || sku.oem_cross_ref,
      atomic_codes: resolvedCodes,
      linked_atomic_codes: resolvedCodes,
      gallery_webp: Array.isArray(sku.gallery_webp) && sku.gallery_webp.length > 0
        ? sku.gallery_webp
        : [{ slot: 'primary', src: sku.photo_webp || `/images/productos/${sku.slug_es}.webp`, caption_es: sku.title_es, caption_en: sku.title_en }],
      config_options_es: configOptionsEs,
      config_options_en: configOptionsEn,
      regimeMeta,
      avenueMeta
    };
  });
}

const ATOMIC_PARENT_FALLBACK_MAP = Object.freeze({
  E4018: 'SMAT-PUMP-LINERS-AH',
  E4036: 'SMAT-PUMP-LINERS-AH',
  E4075: 'SMAT-PUMP-EXPELLER-KIT',
  B150: 'SMAT-PUMP-LINERS-AH',
  EAM005: 'SMAT-PUMP-BRG-005M'
});

/**
 * Dado un código atómico (`d4018` o `D4018`), devuelve el SKU padre canónico de bombeo que lo cubre.
 */
export function resolveParentSkuForAtomicCode(codeOrPartNumber) {
  const upper = String(codeOrPartNumber || '').trim().toUpperCase();
  if (!upper) return null;
  const catalog = getQuickProductsCatalog();
  const explicitTarget = ATOMIC_PARENT_FALLBACK_MAP[upper];
  return (
    catalog.find((sku) =>
      (sku.linked_atomic_codes || []).some((code) => String(code).toUpperCase() === upper)
    ) ||
    (explicitTarget ? catalog.find((sku) => sku.id === explicitTarget) : null) ||
    catalog[0]
  );
}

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
 * Busca un SKU por su ID canónico (SMAT-*), ID legado (SKU-QC-01..19),
 * slug_es, slug_en o cualquiera de sus aliases_es/aliases_en.
 */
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

/**
 * Devuelve los parámetros de rutas estáticas (ES o EN). Por defecto (V6.0 / ARB-SMAT-69)
 * emite únicamente los 19 slugs canónicos para evitar duplicación SEO y tiempos de build excesivos;
 * los alias históricos se resuelven vía 301 en 1 salto en public/_redirects.
 */
export function getAllStaticProductRouteEntries(locale = 'es', options = {}) {
  const { includeAliases = false } = options;
  const catalog = getQuickProductsCatalog();
  const seen = new Set();
  const entries = [];
  for (const sku of catalog) {
    const primarySlug = locale === 'en' ? sku.slug_en : sku.slug_es;
    const aliases = includeAliases ? (locale === 'en' ? (sku.aliases_en || []) : (sku.aliases_es || [])) : [];
    const allSlugs = [primarySlug, ...aliases];
    for (const routeSlug of allSlugs) {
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

/**
 * Agrupa los 19 SKUs por avenida operativa (AV-01..AV-6A), incluyendo avenidas secundarias acopladas.
 */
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
 * Verifica que todos los atomic_codes referenciados en los SKUs de bombeo existan en atomic_parts.json,
 * que la unión de los 6 SKUs de bombeo cubra las 13 piezas atómicas, y que los 13 SKUs no-bomba
 * tengan linked_atomic_codes = [] (Unión Discriminada Honesta ARB-SMAT-37).
 */
export function verifyCatalogReferentialIntegrity() {
  const validPartNumbers = new Set(
    atomicPartsCatalog.flatMap((part) => [
      String(part.part_number || '').toUpperCase(),
      String(part.code || '').toUpperCase()
    ])
  );
  const orphanCodes = [];
  const coveredPartNumbers = new Set();
  const nonPumpContamination = [];

  for (const sku of CANONICAL_QUICK_SKUS) {
    const codes = sku.linked_atomic_codes || sku.atomic_codes || [];
    const isPumpSku = sku.vertical === 'bombeo';
    if (!isPumpSku && codes.length > 0) {
      nonPumpContamination.push({ skuId: sku.sku_id || sku.id, codes });
    }
    for (const code of codes) {
      const upper = String(code).toUpperCase();
      if (!validPartNumbers.has(upper)) {
        orphanCodes.push({ skuId: sku.sku_id || sku.id, code: upper });
      } else {
        coveredPartNumbers.add(upper);
      }
    }
  }
  return {
    valid:
      orphanCodes.length === 0 &&
      nonPumpContamination.length === 0 &&
      CANONICAL_QUICK_SKUS.length >= 19 &&
      atomicPartsCatalog.length >= 13 &&
      coveredPartNumbers.size >= 13,
    skuCount: CANONICAL_QUICK_SKUS.length,
    atomicPartCount: atomicPartsCatalog.length,
    coveredAtomicPartCount: coveredPartNumbers.size,
    nonPumpContamination,
    orphanCodes
  };
}

/**
 * Verifica la suryectividad de DiagramKind sobre los SKUs del catálogo SSOT.
 */
export function verifyDiagramSurjectivity() {
  const covered = new Set();
  for (const sku of CANONICAL_QUICK_SKUS) {
    if (sku.diagram_id) covered.add(sku.diagram_id);
    if (sku.secondary_diagram_id) covered.add(sku.secondary_diagram_id);
    if (Array.isArray(sku.diagram_aliases)) {
      for (const alias of sku.diagram_aliases) {
        covered.add(alias);
      }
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

/**
 * Proyector SSOT por área vertical (garantiza inclusión de los 23 SKUs incluidos Bajo Proyecto).
 */
export function getVerticalCatalogSubset(vertical) {
  const target = String(vertical || '').trim().toLowerCase();
  const catalog = getQuickProductsCatalog();
  if (!target || target === 'all' || target === 'todos') return catalog;
  return catalog.filter((sku) => String(sku.vertical || '').toLowerCase() === target);
}

/**
 * Devuelve exclusivamente los 4 equipos pesados de fabricación/suministro bajo proyecto.
 */
export function getProjectCatalogSkus() {
  return getQuickProductsCatalog().filter((sku) => sku.stock_regime === 'bajo_proyecto');
}
