// @ts-check
/**
 * rfqOrderReducer.js
 * ---------------------------------------------------------------------------
 * Reductor puro Zero-DOM ($\text{LCOM}_4 = 1$, SLICE-V25-A03) para el ciclo
 * de vida único de órdenes B2B:
 *   ConfiguredVariant -> CartLine -> ValidatedOrder -> Receipt
 *
 * Incluye semirretículo monotónico de masa (ARB-SMAT-89), generación
 * determinista de folios FNV-1a (`SMAT-YYYYMMDD-XXXX`) y validación fail-closed
 * inspirada en `configra/src/reference/bom.ts`.
 */

import {
  buildLineKey,
  normalizeCartLineItem,
  normalizeCheckoutLane,
  normalizeUnitWeightKg,
  summarizeCartMassAndFreight,
} from './cartLineResolver.js';
import { validateEngineeringMemo } from './commercialLineContract.js';

/**
 * Normaliza un arreglo o bloque multilínea de códigos/partidas privadas Excel/SAP.
 * @param {string | Array<any>} [raw=[]]
 * @returns {string[]}
 */
export function normalizePrivatePartList(raw = []) {
  const lines = Array.isArray(raw)
    ? raw.map((item) => (typeof item === 'string' ? item : JSON.stringify(item)))
    : String(raw || '').split(/[\r\n,;]+/);
  const cleaned = [];
  for (const line of lines) {
    const val = String(line || '').trim();
    if (val && !cleaned.includes(val)) cleaned.push(val);
    if (cleaned.length >= 100) break;
  }
  return cleaned;
}

/**
 * Serializa cualquier valor JSON con claves de objeto ordenadas recursivamente
 * (patrón VirkUsman/checkout-guard para huella determinista de lotes).
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const obj = /** @type {Record<string, unknown>} */ (value);
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

/**
 * Calcula huella determinista FNV-1a (32-bit hex) sobre un lote pegado Excel/SAP.
 * Garantiza idempotencia formal en eventos repetidos `blur -> click`.
 * @param {Array<Record<string, any>>} [matchedRows=[]]
 * @param {Array<any>} [unmatchedLines=[]]
 * @param {string} [rawText='']
 * @returns {string}
 */
export function canonicalBatchFingerprint(matchedRows = [], unmatchedLines = [], rawText = '') {
  const payload = canonicalJson({
    raw: String(rawText || '').trim(),
    matched: (Array.isArray(matchedRows) ? matchedRows : []).map((row) => ({
      skuId: String(row?.skuId || row?.id || '').trim().toUpperCase(),
      size: String(row?.size || '').trim(),
      material: String(row?.material || 'STD').trim() || 'STD',
      qty: Math.max(1, Math.min(999, Math.round(Number(row?.qty) || 1))),
    })),
    unmatched: normalizePrivatePartList(unmatchedLines),
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Fusiona dos partidas homólogas preservando la masa conocida (semirretículo null <= m)
 * y conservando las elecciones de intercambio de casco o lote 5-5-4.
 * @param {Record<string, any>} [prev={}]
 * @param {Record<string, any>} [incoming={}]
 * @returns {Record<string, any>}
 */
export function mergeMassMonotonic(prev = {}, incoming = {}) {
  const mergedWeight =
    normalizeUnitWeightKg(incoming?.unitWeightKg ?? incoming?.weight_kg ?? incoming?.mass_kg) ??
    normalizeUnitWeightKg(prev?.unitWeightKg ?? prev?.weight_kg ?? prev?.mass_kg);
  const prevQty = Math.max(1, Math.min(999, Math.round(Number(prev?.qty) || 1)));
  const incQty = Math.max(1, Math.min(999, Math.round(Number(incoming?.qty) || 1)));
  const tradeInMode =
    incoming?.tradeInMode && incoming.tradeInMode !== 'none'
      ? incoming.tradeInMode
      : (prev?.tradeInMode || 'none');
  const bundleMode =
    incoming?.bundleMode === 'lot_554' || prev?.bundleMode === 'lot_554'
      ? 'lot_554'
      : 'single';
  const resolvedSize = String(incoming?.size || prev?.size || '').trim();
  const sizeConfirmationRequired = resolvedSize
    ? false
    : Boolean(incoming?.sizeConfirmationRequired || prev?.sizeConfirmationRequired);
  const oemMatchedBlind = Boolean(incoming?.oemMatchedBlind || prev?.oemMatchedBlind);
  const attachedEngineeringMemo =
    validateEngineeringMemo(incoming?.attachedEngineeringMemo ?? incoming?.engineeringMemo) ||
    validateEngineeringMemo(prev?.attachedEngineeringMemo ?? prev?.engineeringMemo) ||
    null;
  const normalized = normalizeCartLineItem({
    ...prev,
    ...incoming,
    size: resolvedSize,
    material: String(incoming?.material || prev?.material || 'STD').trim() || 'STD',
    variantId: String(incoming?.variantId || prev?.variantId || '').trim(),
    sizeConfirmationRequired,
    oemMatchedBlind,
    attachedEngineeringMemo,
    tradeInMode,
    bundleMode,
    unitWeightKg: sizeConfirmationRequired ? null : mergedWeight,
    qty: Math.min(999, prevQty + incQty),
  }) || incoming;
  const source = incoming?.source === 'private_list' || prev?.source === 'private_list'
    ? (incoming?.source || prev?.source)
    : 'manual';
  return source === 'private_list' ? { ...normalized, source } : normalized;
}

/**
 * Genera folio determinista FNV-1a (`SMAT-YYYYMMDD-XXXX`) a partir de partidas y contacto,
 * permitiendo trazabilidad offline sin usar `"Pendiente de envío"`.
 * @param {Record<string, any>} [order={}]
 * @param {Date | string | number} [nowInput]
 * @returns {string}
 */
export function generateDeterministicFolio(order = {}, nowInput = new Date()) {
  const d = nowInput instanceof Date ? nowInput : new Date(nowInput);
  const safeDate = Number.isNaN(d.getTime()) ? new Date('2026-12-03T00:00:00Z') : d;
  const y = safeDate.getUTCFullYear();
  const m = String(safeDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(safeDate.getUTCDate()).padStart(2, '0');
  const seed = JSON.stringify({
    date: `${y}${m}${day}`,
    items: (Array.isArray(order.items) ? order.items : []).map((it) => ({
      lineKey: it?.lineKey || buildLineKey(it),
      qty: Number(it?.qty || 1),
      tradeInMode: it?.tradeInMode || 'none',
    })),
    privatePartList: Array.isArray(order.privatePartList) ? order.privatePartList : [],
    email: String(order.email || order.contact?.email || '').trim().toLowerCase(),
    company: String(order.company || order.contact?.company || '').trim().toLowerCase(),
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const suffix = hash.toString(36).toUpperCase().padStart(4, '0').slice(-4);
  return `SMAT-${y}${m}${day}-${suffix}`;
}

/**
 * Valida una orden de forma fail-closed antes de emitir el acuse o despachar el outbox.
 * @param {Record<string, any>} [order={}]
 * @returns {{ valid: boolean, errors: Array<{ code: string, field: string, messageEs: string, messageEn: string }>, freightSummary: ReturnType<typeof summarizeCartMassAndFreight> }}
 */
export function validateOrderForCheckout(order = {}) {
  const items = Array.isArray(order.items) ? order.items : [];
  const privateList = normalizePrivatePartList(order.privatePartList || []);
  const contact = order.contact && typeof order.contact === 'object' ? order.contact : order;
  const errors = [];

  if (items.length === 0 && privateList.length === 0) {
    errors.push({
      code: 'E_EMPTY_ORDER',
      field: 'items',
      messageEs: 'Agrega al menos 1 refacción del catálogo o pega tu lista Excel/SAP en el Paso 01.',
      messageEn: 'Add at least 1 catalog spare or paste your private Excel/SAP list in Step 01.',
    });
  }

  const name = String(contact.name || '').trim();
  const email = String(contact.email || '').trim();
  const company = String(contact.company || '').trim();
  const phone = String(contact.phone || '').trim();

  if (name.length < 2) {
    errors.push({
      code: 'E_INVALID_CONTACT',
      field: 'wb-name',
      messageEs: 'Ingresa el nombre del solicitante.',
      messageEn: 'Enter the requester name.',
    });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push({
      code: 'E_INVALID_CONTACT',
      field: 'wb-email',
      messageEs: 'Ingresa un correo corporativo válido.',
      messageEn: 'Enter a valid corporate email.',
    });
  }
  if (company.length < 2) {
    errors.push({
      code: 'E_INVALID_CONTACT',
      field: 'wb-company',
      messageEs: 'Ingresa el nombre de la unidad minera o empresa.',
      messageEn: 'Enter your mine site or company name.',
    });
  }
  if (phone.replace(/\D/g, '').length < 7) {
    errors.push({
      code: 'E_INVALID_CONTACT',
      field: 'wb-phone',
      messageEs: 'Ingresa un teléfono o WhatsApp válido (mín. 7 dígitos).',
      messageEn: 'Enter a valid phone or WhatsApp number (min. 7 digits).',
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    freightSummary: summarizeCartMassAndFreight(items),
  };
}

/**
 * Reductor puro de acciones de orden manteniendo siempre convivencia aditiva `items[]` + `privatePartList[]`.
 * @param {Record<string, any>} state
 * @param {{ type: string, payload?: any }} action
 */
export function reduceOrderState(state = {}, action = { type: 'NOOP' }) {
  const items = Array.isArray(state.items) ? [...state.items] : [];
  const privatePartList = normalizePrivatePartList(state.privatePartList || []);
  const type = String(action?.type || '');

  if (type === 'UPSERT_ITEM') {
    const rawPayload = action.payload || {};
    const item = normalizeCartLineItem(rawPayload);
    if (!item) return { ...state, items, privatePartList };
    const taggedItem = rawPayload?.source === 'private_list' ? { ...item, source: 'private_list' } : item;
    const idx = items.findIndex((i) => (i.lineKey || buildLineKey(i) || i.id) === taggedItem.lineKey);
    if (idx >= 0) items[idx] = mergeMassMonotonic(items[idx], taggedItem);
    else items.push(taggedItem);
    return { ...state, items, privatePartList };
  }

  if (type === 'SET_PASTE_BATCH') {
    const payload = action.payload && typeof action.payload === 'object' ? action.payload : {};
    const matchedRaw = Array.isArray(payload.matched) ? payload.matched : [];
    const nextPrivateList = normalizePrivatePartList(payload.unmatched || []);
    const fingerprint = String(
      payload.fingerprint || canonicalBatchFingerprint(matchedRaw, nextPrivateList, payload.rawText || '')
    ).trim();
    if (fingerprint && state.lastPasteFingerprint === fingerprint) {
      return {
        ...state,
        items,
        privatePartList,
        lastPasteFingerprint: state.lastPasteFingerprint,
      };
    }

    const manualItems = items.filter((it) => it?.source !== 'private_list');
    /** @type {Array<Record<string, any>>} */
    const batchItems = [];
    for (const row of matchedRaw) {
      const normalized = normalizeCartLineItem(row || {});
      if (!normalized) continue;
      /** @type {Record<string, any>} */
      const tagged = { ...normalized, source: 'private_list' };
      const existingIdx = batchItems.findIndex(
        (b) => (b.lineKey || buildLineKey(b) || b.id) === tagged.lineKey
      );
      if (existingIdx >= 0) {
        batchItems[existingIdx] = mergeMassMonotonic(batchItems[existingIdx], tagged);
      } else {
        batchItems.push(tagged);
      }
    }

    const combinedItems = [...manualItems];
    for (const batchItem of batchItems) {
      const idx = combinedItems.findIndex(
        (m) => (m.lineKey || buildLineKey(m) || m.id) === batchItem.lineKey
      );
      if (idx >= 0) {
        combinedItems[idx] = mergeMassMonotonic(combinedItems[idx], batchItem);
      } else {
        combinedItems.push(batchItem);
      }
    }

    return {
      ...state,
      items: combinedItems,
      privatePartList: nextPrivateList,
      lastPasteFingerprint: fingerprint,
    };
  }

  if (type === 'REMOVE_ITEM') {
    const target = String(action.payload || '').trim().toUpperCase();
    if (!target) return { ...state, items, privatePartList };
    const byLineKey = items.some((i) => (i.lineKey || buildLineKey(i)) === target);
    const nextItems = byLineKey
      ? items.filter((i) => (i.lineKey || buildLineKey(i)) !== target)
      : items.filter((i) => i.id !== target && i.skuId !== target);
    return { ...state, items: nextItems, privatePartList };
  }

  if (type === 'SET_PRIVATE_LIST') {
    return { ...state, items, privatePartList: normalizePrivatePartList(action.payload || []) };
  }

  if (type === 'SET_LANE') {
    return {
      ...state,
      items,
      privatePartList,
      lane: normalizeCheckoutLane(action.payload, state.lang || 'es'),
    };
  }

  return { ...state, items, privatePartList };
}
