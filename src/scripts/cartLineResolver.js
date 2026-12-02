// @ts-check
/**
 * cartLineResolver.js
 * ---------------------------------------------------------------------------
 * Núcleo puro Zero-DOM (`SLICE-V18A-09`) para claves de línea por variante,
 * pesos unitarios nullable (sin inventar 12/15 kg), links con estado de variante
 * y resumen de masa/envío express para el carrito B2B de SMAT.
 */

const EXPRESS_FREIGHT_LIMIT_KG = 450;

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
  const unitWeightKg = normalizeUnitWeightKg(raw.unitWeightKg ?? raw.weight_kg ?? raw.mass_kg);
  const stockRegime = String(raw.stockRegime || raw.stock_regime || 'cotizacion_directa').trim();
  const criticalityMode = String(raw.criticalityMode || '').toUpperCase() === 'STOCK_SS'
    ? 'STOCK_SS'
    : 'PARO_DE_LINEA';

  return {
    id: skuId,
    skuId,
    lineKey,
    atomicCode: String(raw.atomicCode || skuId).trim().toUpperCase(),
    variantId,
    size,
    material,
    nameEs: String(raw.nameEs || raw.name_es || `Familia ${skuId}`).trim(),
    nameEn: String(raw.nameEn || raw.name_en || `Family ${skuId}`).trim(),
    circuit: String(raw.circuit || 'bombeo').trim().toLowerCase(),
    unitWeightKg,
    qty,
    stockRegime,
    criticalityMode,
  };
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
    const w = normalizeUnitWeightKg(item?.unitWeightKg ?? item?.weight_kg ?? item?.mass_kg);
    if (w === null) {
      unknownCount += 1;
    } else {
      knownCount += 1;
      totalKnownMassKg += w * qty;
    }
  }

  const roundedMassKg = Math.round(totalKnownMassKg * 100) / 100;
  const hasUnknownMass = unknownCount > 0;
  const showExpressFreightBadge =
    list.length > 0 &&
    !hasUnknownMass &&
    roundedMassKg > 0 &&
    roundedMassKg <= EXPRESS_FREIGHT_LIMIT_KG;

  return {
    totalKnownMassKg: roundedMassKg,
    knownCount,
    unknownCount,
    hasUnknownMass,
    showExpressFreightBadge,
  };
}
