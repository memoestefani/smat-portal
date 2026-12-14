// @ts-check
/**
 * cartLineResolver.js
 * ---------------------------------------------------------------------------
 * Núcleo puro Zero-DOM (`SLICE-V18A-09`) para claves de línea por variante,
 * pesos unitarios nullable (sin inventar 12/15 kg), links con estado de variante
 * y resumen de masa/envío express para el carrito B2B de SMAT.
 */

import {
  COMMERCIAL_LINE_SCHEMA_VERSION,
  resolveSizeConfirmationRequired,
  validateEngineeringMemo,
} from './commercialLineContract.js';

/**
 * Umbrales logisticos calibrados (INV-SMAT-SCI-40, Kranenburg 2007 / NIOSH 1993):
 * <= 30 kg: Paqueteria Express; 30-150 kg: Tarima LTL; > 150 kg: Flete Dedicado con Grua.
 */
export const EXPRESS_FREIGHT_LIMIT_KG = 30;
export const LTL_FREIGHT_LIMIT_KG = 150;

/**
 * Clasifica deterministicamente la banda de flete segun masa total conocida.
 * @param {number} [totalKnownMassKg=0]
 * @param {boolean} [hasUnknownMass=false]
 * @returns {'EXPRESS-30KG' | 'LTL-TARIMA-POLIPASTO' | 'DEDICADO-GRUA' | 'POR_CONFIRMAR'}
 */
export function classifyFreightBand(totalKnownMassKg = 0, hasUnknownMass = false) {
  const m = Number(totalKnownMassKg);
  if (hasUnknownMass || !Number.isFinite(m) || m <= 0) {
    return 'POR_CONFIRMAR';
  }
  if (m <= EXPRESS_FREIGHT_LIMIT_KG) {
    return 'EXPRESS-30KG';
  }
  if (m <= LTL_FREIGHT_LIMIT_KG) {
    return 'LTL-TARIMA-POLIPASTO';
  }
  return 'DEDICADO-GRUA';
}

/**
 * Carriles comerciales canónicos de cotización / requisición B2B (SSOT V22).
 * Mantiene `CAJA_CHICA_CFDI40` y `OC_SAP` como llaves canónicas compatibles con `v140`
 * y normaliza aliases históricos (`ORDEN_COMPRA_SAP`, `DIRECT_CFDI`).
 */
export const CHECKOUT_LANES = Object.freeze({
  DIRECT_CFDI: 'CAJA_CHICA_CFDI40',
  OC_SAP: 'OC_SAP',
  EXPORT_USD: 'EXPORT_USD',
});

/**
 * Normaliza cualquier carril o alias histórico hacia su llave canónica de `CHECKOUT_LANES`.
 * @param {unknown} rawLane
 * @param {'es'|'en'} [lang='es']
 * @returns {'CAJA_CHICA_CFDI40' | 'OC_SAP' | 'EXPORT_USD'}
 */
export function normalizeCheckoutLane(rawLane = '', lang = 'es') {
  const key = String(rawLane || '').trim().toUpperCase();
  if (key === 'OC_SAP' || key === 'ORDEN_COMPRA_SAP' || key === 'SAP_PO') {
    return CHECKOUT_LANES.OC_SAP;
  }
  if (key === 'EXPORT_USD' || key === 'EXW_USD' || key === 'USD_WIRE') {
    return CHECKOUT_LANES.EXPORT_USD;
  }
  if (key === 'CAJA_CHICA_CFDI40' || key === 'DIRECT_CFDI' || key === 'CFDI_40') {
    return CHECKOUT_LANES.DIRECT_CFDI;
  }
  return String(lang || '').toLowerCase() === 'en'
    ? CHECKOUT_LANES.EXPORT_USD
    : CHECKOUT_LANES.DIRECT_CFDI;
}

/**
 * Regímenes honestos de suministro bajo ley IRI (`direct_quote` vs `made_to_order`).
 */
export const SUPPLY_REGIMES = Object.freeze({
  DIRECT_QUOTE: 'direct_quote',
  MADE_TO_ORDER: 'made_to_order',
});

/**
 * Normaliza aliases de inventario/fabricación a `'direct_quote'` o `'made_to_order'`.
 * @param {unknown} rawRegime
 * @returns {'direct_quote' | 'made_to_order'}
 */
function normalizeSupplyRegime(rawRegime = '') {
  const key = String(rawRegime || '').trim().toLowerCase();
  if (
    key === 'made_to_order' ||
    key === 'se_fabrica' ||
    key === 'se_pide' ||
    key === 'ingenieria_proyecto' ||
    key === 'bajo_proyecto' ||
    key === 'proyecto'
  ) {
    return SUPPLY_REGIMES.MADE_TO_ORDER;
  }
  return SUPPLY_REGIMES.DIRECT_QUOTE;
}

/**
 * Determina si una partida (o régimen crudo) requiere términos 50% anticipo / 50% embarque.
 * Cierra Bug #3 (`ingenieria_proyecto` y familias `FILT`/`FLOT` no activaban el régimen 50/50).
 * @param {Record<string, any> | string | null | undefined} itemOrRegime
 * @returns {boolean}
 */
export function isMadeToOrderRegime(itemOrRegime) {
  if (typeof itemOrRegime === 'string') {
    return normalizeSupplyRegime(itemOrRegime) === SUPPLY_REGIMES.MADE_TO_ORDER;
  }
  if (!itemOrRegime || typeof itemOrRegime !== 'object') {
    return false;
  }
  const rawRegime =
    itemOrRegime.supplyRegime ??
    itemOrRegime.stockRegime ??
    itemOrRegime.stock_regime ??
    '';
  if (normalizeSupplyRegime(rawRegime) === SUPPLY_REGIMES.MADE_TO_ORDER) {
    return true;
  }
  const skuUpper = String(itemOrRegime.skuId || itemOrRegime.id || itemOrRegime.code || '').toUpperCase();
  return skuUpper.includes('FILT') || skuUpper.includes('FLOT');
}

/**
 * Construye clave única determinista por SKU + Talla/Serie + Material.
 * Ejemplo: SMAT-PUMP-IMP-AH::3X2::A05 vs SMAT-PUMP-IMP-AH::4X3::R55.
 * @param {{ skuId?: string, id?: string, code?: string, variantId?: string, size?: string, material?: string }} [item={}]
 * @returns {string}
 */
export function buildLineKey(item = {}) {
  const sku = String(item.skuId || item.id || item.code || '').trim().toUpperCase();
  if (!sku) return '';
  const size = String(item.size || '').trim().toUpperCase();
  const material = String(item.material || '').trim().toUpperCase();
  const variantId = String(item.variantId || '').trim().toUpperCase();

  if (size || material) {
    return `${sku}::${size || 'STD'}::${material || 'STD'}`;
  }
  if (variantId && variantId !== sku) {
    return `${sku}::${variantId}`;
  }
  return `${sku}::STD::STD`;
}

/**
 * Normaliza un peso unitario en kg de forma estricta (nullable cuando no existe dato medido).
 * Prohibido inventar defaults sintéticos como 12 o 15 kg.
 * @param {unknown} rawWeight
 * @returns {number | null}
 */
export function normalizeUnitWeightKg(rawWeight) {
  if (rawWeight === null || rawWeight === undefined || rawWeight === '') {
    return null;
  }
  const num = Number(rawWeight);
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  return Math.round(num * 1000) / 1000;
}

/**
 * Adjunta `?serie=...&mat=...&qty=...` preservando rutas y `#hash`.
 * @param {string} [baseHref='/catalogo/']
 * @param {{ serie?: string, mat?: string, qty?: number }} [variant={}]
 * @returns {string}
 */
export function buildVariantUrl(baseHref = '/catalogo/', variant = {}) {
  const raw = String(baseHref || '/catalogo/').trim();
  const hashIdx = raw.indexOf('#');
  const hashPart = hashIdx >= 0 ? raw.slice(hashIdx) : '';
  const withoutHash = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
  const qIdx = withoutHash.indexOf('?');
  const pathPart = qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash;
  const params = new URLSearchParams(qIdx >= 0 ? withoutHash.slice(qIdx + 1) : '');

  const serie = String(variant.serie || '').trim();
  const mat = String(variant.mat || '').trim();
  const qty = Number(variant.qty);

  if (serie) params.set('serie', serie);
  if (mat) params.set('mat', mat);
  if (Number.isFinite(qty) && qty > 0) {
    params.set('qty', String(Math.min(999, Math.max(1, Math.round(qty)))));
  }

  const query = params.toString();
  return `${pathPart}${query ? `?${query}` : ''}${hashPart}`;
}

/**
 * Normaliza una línea de pedido de carrito / requisición con variante exacta y masa nullable.
 * @param {Record<string, any>} [raw={}]
 * @param {((sku: string) => string) | null} [resolveCanonicalId=null]
 * @returns {Record<string, any> | null}
 */
export function normalizeCartLineItem(raw = {}, resolveCanonicalId = null) {
  const rawId = String(raw.skuId || raw.id || raw.code || '').trim().toUpperCase();
  if (!rawId) return null;
  const skuId = typeof resolveCanonicalId === 'function'
    ? String(resolveCanonicalId(rawId) || rawId).trim().toUpperCase()
    : rawId;

  const size = String(raw.size || raw.serie || '').trim();
  const material = String(raw.material || 'STD').trim() || 'STD';
  const variantId = String(raw.variantId || '').trim();
  const explicitKey = String(raw.lineKey || '').trim().toUpperCase();
  const lineKey = explicitKey.startsWith(`${skuId}::`)
    ? explicitKey
    : buildLineKey({ skuId, variantId, size, material });

  const qtyRaw = Number(raw.qty ?? raw.quantity ?? 1);
  const qty = Number.isFinite(qtyRaw) ? Math.max(1, Math.min(999, Math.round(qtyRaw))) : 1;
  const sizeConfirmationRequired = resolveSizeConfirmationRequired(raw, size);
  const oemMatchedBlind = Boolean(raw.oemMatchedBlind);
  const attachedEngineeringMemo = validateEngineeringMemo(raw.attachedEngineeringMemo ?? raw.engineeringMemo);
  const unitWeightKg = sizeConfirmationRequired
    ? null
    : normalizeUnitWeightKg(raw.unitWeightKg ?? raw.weight_kg ?? raw.mass_kg);
  const stockRegime = String(raw.stockRegime || raw.stock_regime || 'cotizacion_directa').trim();
  const supplyRegime = normalizeSupplyRegime(raw.supplyRegime || stockRegime);
  const criticalityMode = String(raw.criticalityMode || '').toUpperCase() === 'STOCK_SS'
    ? 'STOCK_SS'
    : 'PARO_DE_LINEA';
  const rawTradeIn = String(raw.tradeInMode ?? raw.tradeIn ?? raw.trade_in ?? 'none').trim().toLowerCase();
  const tradeInMode = rawTradeIn === 'exchange' || rawTradeIn === 'casco' || rawTradeIn === 'true'
    ? 'exchange'
    : (rawTradeIn === 'new' || rawTradeIn === 'nueva' ? 'new' : 'none');
  const rawBundle = String(raw.bundleMode ?? raw.bundle ?? 'single').trim().toLowerCase();
  const bundleMode = rawBundle === 'lot_554' || rawBundle === '554' || skuId.includes('WETKIT-554')
    ? 'lot_554'
    : 'single';

  return {
    schemaVersion: COMMERCIAL_LINE_SCHEMA_VERSION,
    id: skuId,
    skuId,
    lineKey,
    atomicCode: String(raw.atomicCode || skuId).trim().toUpperCase(),
    variantId,
    size,
    material,
    sizeConfirmationRequired,
    oemMatchedBlind,
    attachedEngineeringMemo,
    nameEs: String(raw.nameEs || raw.name_es || `Familia ${skuId}`).trim(),
    nameEn: String(raw.nameEn || raw.name_en || `Family ${skuId}`).trim(),
    circuit: String(raw.circuit || 'bombeo').trim().toLowerCase(),
    unitWeightKg,
    qty,
    stockRegime,
    supplyRegime,
    criticalityMode,
    tradeInMode,
    bundleMode,
  };
}

/**
 * Resuelve la masa fisica en kg desde atributo HTML o matriz de variantes/catalogo sin defaults sinteticos.
 * @param {unknown} rawAttrMass
 * @param {Record<string, any> | null} [catalogMatch=null]
 * @param {string} [size='']
 * @returns {number | null}
 */
export function resolveCatalogMassKg(rawAttrMass, catalogMatch = null, size = '') {
  const fromAttr = normalizeUnitWeightKg(rawAttrMass);
  if (fromAttr !== null) return fromAttr;
  if (!catalogMatch || typeof catalogMatch !== 'object') return null;
  const cleanSize = String(size || '').trim();
  const matrixMap = catalogMatch.variant_matrix?.mass_by_size_kg;
  if (matrixMap && typeof matrixMap === 'object') {
    const exact = matrixMap[cleanSize] ?? matrixMap[cleanSize.toLowerCase()] ?? matrixMap[cleanSize.toUpperCase()];
    const fromMatrix = normalizeUnitWeightKg(exact);
    if (fromMatrix !== null) return fromMatrix;
  }
  return normalizeUnitWeightKg(catalogMatch.mass_kg ?? catalogMatch.unit_weight_kg ?? catalogMatch.weight_kg);
}

/**
 * Resume masa total conocida y decide honestamente si aplica badge de flete express.
 * Si cualquier partida tiene masa null (`hasUnknownMass === true`), suprime el badge.
 * @param {Array<Record<string, any>>} [items=[]]
 */
export function summarizeCartMassAndFreight(items = []) {
  const list = Array.isArray(items) ? items : [];
  let totalKnownMassKg = 0;
  let knownCount = 0;
  let unknownCount = 0;

  for (const item of list) {
    const qty = Math.max(1, Math.min(999, Math.round(Number(item?.qty) || 1)));
    const needsConfirm = Boolean(item?.sizeConfirmationRequired) && !String(item?.size || '').trim();
    const w = needsConfirm ? null : normalizeUnitWeightKg(item?.unitWeightKg ?? item?.weight_kg ?? item?.mass_kg);
    if (w === null) {
      unknownCount += 1;
    } else {
      knownCount += 1;
      totalKnownMassKg += w * qty;
    }
  }

  const roundedMassKg = Math.round(totalKnownMassKg * 100) / 100;
  const hasUnknownMass = unknownCount > 0;
  const freightBand = classifyFreightBand(roundedMassKg, hasUnknownMass);
  const showExpressFreightBadge =
    list.length > 0 &&
    freightBand === 'EXPRESS-30KG';

  return {
    totalKnownMassKg: roundedMassKg,
    knownCount,
    unknownCount,
    hasUnknownMass,
    freightBand,
    showExpressFreightBadge,
  };
}

/**
 * Formatea estado honesto de masa y flete para bandeja drawer o checkout sin duplicar lógica.
 * @param {Array<Record<string, any>>} [items=[]]
 * @param {{ isEs?: boolean, mode?: 'drawer' | 'checkout' }} [opts={}]
 * @returns {string}
 */
export function formatMassFreightStatusText(items = [], opts = {}) {
  const isEs = opts?.isEs !== false;
  const mode = opts?.mode === 'drawer' ? 'drawer' : 'checkout';
  if (!Array.isArray(items) || !items.length) {
    if (mode === 'drawer') return isEs ? 'Compra directa CFDI 4.0 o OC SAP' : 'CFDI 4.0 Direct or SAP PO';
    return isEs ? 'Sin partidas agregadas aún' : 'No line items added yet';
  }
  const m = summarizeCartMassAndFreight(items);
  if (m.hasUnknownMass || m.freightBand === 'POR_CONFIRMAR') {
    if (mode === 'drawer') return isEs ? 'Flete y peso total a confirmar en cotización' : 'Freight & total weight confirmed on quote';
    return isEs ? 'Masa / flete por confirmar' : 'Mass / freight TBD';
  }
  if (m.freightBand === 'EXPRESS-30KG') {
    return isEs
      ? `Paquetería express (≤ 30 kg) · ${m.totalKnownMassKg} kg est.`
      : `Express parcel (≤ 30 kg) · ${m.totalKnownMassKg} kg est.`;
  }
  if (m.freightBand === 'DEDICADO-GRUA') {
    return isEs
      ? `Flete dedicado con grúa (> 150 kg) · ${m.totalKnownMassKg} kg`
      : `Dedicated crane freight (> 150 kg) · ${m.totalKnownMassKg} kg`;
  }
  return isEs
    ? `Tarima LTL / polipasto (30–150 kg) · ${m.totalKnownMassKg} kg`
    : `LTL pallet / hoist (30–150 kg) · ${m.totalKnownMassKg} kg`;
}
