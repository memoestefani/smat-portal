// @ts-check
/**
 * requisitionCartCore.js
 * ---------------------------------------------------------------------------
 * Núcleo Único Canónico de Carrito/Sesión B2B (`smat_rfq_session_v3`).
 * Consolida `rfqSessionStore.js` y `requisitionTrayBus.js`:
 * - Monotonicidad de masa (`incoming.unitWeightKg ?? prev.unitWeightKg`)
 * - Aplicación idempotente `SET_PASTE_BATCH`
 * - URL lossless `?rfq_v4=` / `?tray=`
 */

import {
  COMMERCIAL_LINE_SCHEMA_VERSION,
  LEGACY_WORKBENCH_STORAGE_KEYS,
  migrateLegacyCartArray,
  validateEngineeringMemo,
} from './commercialLineContract.js';
import {
  RFQ_SHARE_QUERY_PARAM,
  decodeRfqSharePayload,
  encodeRfqSharePayload,
} from './rfqShareCodec.js';
import { SUPPLY_REGIMES, normalizeCartLineItem } from './cartLineResolver.js';
import {
  canonicalBatchFingerprint,
  generateDeterministicFolio,
  mergeMassMonotonic,
  normalizePrivatePartList,
  reduceOrderState,
  validateOrderForCheckout,
} from './rfqOrderReducer.js';
import { clearEphemeralStationTelemetry } from './ephemeralTelemetryStore.js';

/** @type {Record<string, string>} */
const LEGACY_SKU_ALIAS_MAP = Object.freeze({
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
  'SMAT-CYC-CONE-PU': 'SMAT-CYC-D6-D20',
});

/** @param {string} idOrLegacy @returns {string} */
function resolveCanonicalSkuIdLocal(idOrLegacy = '') {
  if (!idOrLegacy || typeof idOrLegacy !== 'string') return '';
  const trimmed = idOrLegacy.trim();
  const upper = trimmed.toUpperCase();
  return LEGACY_SKU_ALIAS_MAP[upper] || upper;
}

export {
  COMMERCIAL_LINE_SCHEMA_VERSION,
  canonicalBatchFingerprint,
  generateDeterministicFolio,
  migrateLegacyCartArray,
  validateEngineeringMemo,
  validateOrderForCheckout,
};

export const RFQ_SESSION_STORAGE_KEY = 'smat_rfq_session_v3';
export const RFQ_SESSION_UPDATE_EVENT = 'smat:rfq-session-updated';
export const SMAT_TRAY_UPDATE_EVENT = 'smat:tray-updated';
const RFQ_SESSION_MIGRATED_FLAG = 'smat_rfq_session_v3_migrated';

const PURGEABLE_LEGACY_KEYS = Object.freeze([
  ...LEGACY_WORKBENCH_STORAGE_KEYS,
  'smat_rfq_session_v3_migrated',
]);

/** @param {Record<string, any>} [raw] @returns {any} */
function normalizeItem(raw = {}) {
  const norm = normalizeCartLineItem(raw, resolveCanonicalSkuIdLocal);
  if (!norm) return null;
  return raw?.source === 'private_list' ? { ...norm, source: 'private_list' } : norm;
}

/** @returns {Record<string, any>} */
function createDefaultSession() {
  return {
    version: 3, updatedAtIso: new Date().toISOString(), dirtyFields: [],
    coreReturnEnabled: false, g5AdvanceConfirmed: false, procurementLane: 'CAJA_CHICA_CFDI40',
    miningGroup: '', miningUnit: '', requestIntent: 'opex_paro', deliveryMode: 'warehouse_durango_pickup',
    privatePartList: [], lastPasteFingerprint: '',
    plantContext: {
      miningGroupId: '', miningUnitName: '', company: '', name: '', email: '', phone: '',
      destination: 'warehouse_durango_pickup', clientRef: '', details: '',
      circuit: 'bombeo', activeCircuit: 'bombeo', urgency: 'UNSET',
    },
    contact: { company: '', name: '', email: '', phone: '', destination: 'warehouse_durango_pickup', clientRef: '', details: '' },
    items: [], stationSnapshots: {}, metrology: {}, cyclone: {}, flotation: {},
    outbox: { dispatchStatus: null, lastPayload: null },
  };
}

/** @param {Record<string, any>} [raw] @returns {Record<string, any>} */
function normalizeSession(raw = {}) {
  const base = createDefaultSession();
  const src = /** @type {Record<string, any>} */ (raw && typeof raw === 'object' ? raw : {});
  const plant = /** @type {Record<string, any>} */ (src.plantContext && typeof src.plantContext === 'object' ? src.plantContext : {});
  const cSrc = /** @type {Record<string, any>} */ (src.contact && typeof src.contact === 'object' ? src.contact : {});
  const rawDest = String(cSrc.destination ?? plant.destination ?? base.contact.destination).trim();
  const normDest = !rawDest || rawDest.toLowerCase().includes('durango') ? 'warehouse_durango_pickup' : rawDest;
  const contact = {
    company: String(cSrc.company ?? plant.company ?? ''), name: String(cSrc.name ?? plant.name ?? ''),
    email: String(cSrc.email ?? plant.email ?? ''), phone: String(cSrc.phone ?? plant.phone ?? ''),
    destination: normDest, clientRef: String(cSrc.clientRef ?? plant.clientRef ?? ''), details: String(cSrc.details ?? plant.details ?? ''),
  };
  const { items } = migrateLegacyCartArray(src.items, normalizeItem);
  const privatePartList = normalizePrivatePartList(src.privatePartList ?? plant.privatePartList ?? []);
  const dirtyFields = Array.isArray(src.dirtyFields) ? Array.from(new Set(src.dirtyFields.map((f) => String(f).trim()).filter(Boolean))) : [];
  const stationSnapshots = src.stationSnapshots && typeof src.stationSnapshots === 'object' ? { ...src.stationSnapshots } : {};
  const outboxSrc = src.outbox && typeof src.outbox === 'object' ? src.outbox : {};
  const stOutbox = stationSnapshots.outbox && typeof stationSnapshots.outbox === 'object' ? stationSnapshots.outbox : {};
  const rawUrg = String(plant.urgency || '').toUpperCase();
  const urgency = rawUrg === 'STOCK_SS' || rawUrg === 'PARO_DE_LINEA' ? rawUrg : (items.length > 0 ? 'PARO_DE_LINEA' : 'UNSET');
  const miningGroup = String(src.miningGroup ?? plant.miningGroupId ?? '').trim();
  const miningUnit = String(src.miningUnit ?? plant.miningUnitName ?? '').trim();
  return {
    version: 3, updatedAtIso: String(src.updatedAtIso || base.updatedAtIso), dirtyFields,
    coreReturnEnabled: Boolean(src.coreReturnEnabled), g5AdvanceConfirmed: Boolean(src.g5AdvanceConfirmed ?? plant.g5AdvanceConfirmed ?? false),
    procurementLane: String(src.procurementLane || plant.procurementLane || base.procurementLane).trim(),
    miningGroup, miningUnit,
    requestIntent: String(src.requestIntent || plant.requestIntent || base.requestIntent).trim(),
    deliveryMode: String(src.deliveryMode || plant.deliveryMode || contact.destination || base.deliveryMode).trim(),
    privatePartList, lastPasteFingerprint: String(src.lastPasteFingerprint || '').trim(),
    plantContext: { ...base.plantContext, ...plant, ...contact, miningGroupId: miningGroup || String(plant.miningGroupId || ''), miningUnitName: miningUnit || String(plant.miningUnitName || ''), urgency },
    contact, items, stationSnapshots,
    metrology: src.metrology && typeof src.metrology === 'object' ? { ...src.metrology } : {},
    cyclone: src.cyclone && typeof src.cyclone === 'object' ? { ...src.cyclone } : {},
    flotation: src.flotation && typeof src.flotation === 'object' ? { ...src.flotation } : {},
    outbox: { dispatchStatus: outboxSrc.dispatchStatus ?? stOutbox.dispatchStatus ?? null, lastPayload: outboxSrc.lastPayload ?? stOutbox.lastPayload ?? null },
  };
}

function getStores() {
  if (typeof window === 'undefined') return { ls: null, ss: null };
  try { return { ls: window.localStorage || null, ss: window.sessionStorage || null }; } catch (_e) { return { ls: null, ss: null }; }
}

/** @param {Storage | null} ls @param {Storage | null} ss */
function purgeLegacyKeys(ls, ss) {
  for (const key of PURGEABLE_LEGACY_KEYS) {
    try { ls?.removeItem(key); } catch (_e) {}
    if (key !== RFQ_SESSION_MIGRATED_FLAG) { try { ss?.removeItem(key); } catch (_e) {} }
  }
}

/** @param {any} [session] @returns {'EMPTY' | 'DRAFT' | 'VERIFIED'} */
export function deriveSessionLifecycleState(session = null) {
  const s = /** @type {Record<string, any>} */ (session || loadRfqSession());
  const hasItems = (Array.isArray(s?.items) && s.items.length > 0) || (Array.isArray(s?.privatePartList) && s.privatePartList.length > 0);
  const snaps = s?.stationSnapshots && typeof s.stationSnapshots === 'object' ? s.stationSnapshots : {};
  const hasSnaps = Object.entries(snaps).some(([k, snap]) => k !== 'outbox' && snap && typeof snap === 'object' && snap.passive !== true && snap.ephemeral !== true && snap.committed !== false && Object.keys(snap).length > 0);
  const c = s?.contact || {};
  const p = s?.plantContext || {};
  const hasRequester = Boolean(String(c.name || p.name || '').trim() && String(c.email || p.email || c.phone || p.phone || '').trim());
  const companyVal = String(c.company || p.company || p.miningUnitName || '').trim();
  if (!hasItems && !hasSnaps && !hasRequester && !companyVal) return 'EMPTY';
  if ((hasItems || hasSnaps) && hasRequester && Boolean(companyVal)) return 'VERIFIED';
  return 'DRAFT';
}

/** @returns {Record<string, any>} */
export function loadRfqSession() {
  const { ls, ss } = getStores();
  for (const store of [ls, ss]) {
    if (!store) continue;
    try {
      const raw = store.getItem(RFQ_SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const migratedCart = migrateLegacyCartArray(parsed?.items, normalizeItem);
        const normalized = normalizeSession(parsed);
        if (migratedCart.migrated || Number(parsed?.version || 0) < 3) {
          const serialized = JSON.stringify(normalized);
          try {
            ls?.setItem(RFQ_SESSION_STORAGE_KEY, serialized);
            ss?.setItem(RFQ_SESSION_STORAGE_KEY, serialized);
          } catch (_err) {}
        }
        purgeLegacyKeys(ls, ss);
        return normalized;
      }
    } catch (_e) {}
  }
  purgeLegacyKeys(ls, ss);
  try { ss?.setItem(RFQ_SESSION_MIGRATED_FLAG, '1'); } catch (_e) {}
  return createDefaultSession();
}

/** @param {Record<string, any>} [nextSession] @returns {Record<string, any>} */
export function saveRfqSession(nextSession = {}) {
  const isReset = nextSession && nextSession.__replaceSession === true;
  const current = isReset ? createDefaultSession() : loadRfqSession();
  const patch = /** @type {Record<string, any>} */ (nextSession && typeof nextSession === 'object' ? nextSession : {});
  const normalized = normalizeSession({
    ...current, ...patch,
    plantContext: { ...current.plantContext, ...(patch.plantContext || {}), ...(patch.contact || {}) },
    contact: { ...current.contact, ...(patch.contact || {}) },
    items: Array.isArray(patch.items) ? patch.items : current.items,
    privatePartList: patch.privatePartList !== undefined ? patch.privatePartList : current.privatePartList,
    lastPasteFingerprint: patch.lastPasteFingerprint !== undefined ? String(patch.lastPasteFingerprint) : current.lastPasteFingerprint,
    dirtyFields: Array.isArray(patch.dirtyFields) ? patch.dirtyFields : current.dirtyFields,
    stationSnapshots: { ...current.stationSnapshots, ...(patch.stationSnapshots || {}) },
    metrology: { ...current.metrology, ...(patch.metrology || {}) },
    cyclone: { ...current.cyclone, ...(patch.cyclone || {}) },
    flotation: { ...current.flotation, ...(patch.flotation || {}) },
    outbox: { ...current.outbox, ...(patch.outbox || {}) },
    updatedAtIso: new Date().toISOString(),
  });
  const { ls, ss } = getStores();
  const serialized = JSON.stringify(normalized);
  try {
    purgeLegacyKeys(ls, ss);
    ls?.setItem(RFQ_SESSION_STORAGE_KEY, serialized);
    ss?.setItem(RFQ_SESSION_STORAGE_KEY, serialized);
    ss?.setItem(RFQ_SESSION_MIGRATED_FLAG, '1');
  } catch (_e) {}
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent(RFQ_SESSION_UPDATE_EVENT, { detail: normalized }));
  }
  return normalized;
}

/** @param {Record<string, any>} [batch] @returns {Record<string, any>} */
export function applyPrivatePasteBatch(batch = {}) {
  const current = loadRfqSession();
  const next = /** @type {any} */ (reduceOrderState(current, { type: 'SET_PASTE_BATCH', payload: batch }));
  if (next.lastPasteFingerprint && next.lastPasteFingerprint === current.lastPasteFingerprint && next.items.length === current.items.length && next.privatePartList.length === current.privatePartList.length) {
    return current;
  }
  return saveRfqSession({ items: next.items, privatePartList: next.privatePartList, lastPasteFingerprint: next.lastPasteFingerprint || '' });
}

/** @param {string} [fieldName] @returns {Record<string, any>} */
export function markFieldUserDirty(fieldName = '') {
  const field = String(fieldName || '').trim();
  if (!field) return loadRfqSession();
  const current = loadRfqSession();
  return current.dirtyFields.includes(field) ? current : saveRfqSession({ dirtyFields: [...current.dirtyFields, field] });
}

/** @param {string} [fieldName] @param {any} [session] @returns {boolean} */
export function isFieldUserDirty(fieldName = '', session = null) {
  const active = session || loadRfqSession();
  return Array.isArray(active.dirtyFields) && active.dirtyFields.includes(String(fieldName || '').trim());
}

/** @param {any} [trayState] @param {boolean} [hasUrlRequisition] @returns {boolean} */
export function shouldSuppressEmptyFolio(trayState = {}, hasUrlRequisition = false) {
  if (hasUrlRequisition) return false;
  return (Array.isArray(trayState?.items) ? trayState.items : []).length === 0;
}

/** @param {any} [trayState] @param {string} [lang] @param {boolean} [hasUrlRequisition] */
export function resolveEmptyRequisitionViewState(trayState = {}, lang = 'es', hasUrlRequisition = false) {
  const isEn = String(lang || 'es').toLowerCase() === 'en';
  const isEmpty = shouldSuppressEmptyFolio(trayState, hasUrlRequisition);
  return {
    isEmpty, showDossierTabs: !isEmpty, showDossierBody: !isEmpty, showHeaderThumb: !isEmpty,
    showCmuStrip: false, allowNextStep: !isEmpty, emptyFolioLabel: '',
    emptyStatusLabel: isEmpty ? (isEn ? "You haven't generated a requisition yet" : 'Aún no has generado una requisición') : '',
  };
}

/** @param {any} [prev] @param {any} [incoming] @returns {any} */
export function mergeCartLineItemsMonotonic(prev = {}, incoming = {}) {
  return mergeMassMonotonic(prev, incoming);
}

/** @returns {Record<string, any>} */
export function clearRfqSession() {
  clearEphemeralStationTelemetry();
  return saveRfqSession({ ...createDefaultSession(), __replaceSession: true });
}

/** @param {(session: Record<string, any>) => void} listener */
export function subscribeRfqSession(listener) {
  if (typeof window === 'undefined' || typeof listener !== 'function') return () => {};
  /** @param {any} ev */
  const handler = (ev) => listener(ev?.detail || loadRfqSession());
  window.addEventListener(RFQ_SESSION_UPDATE_EVENT, handler);
  return () => window.removeEventListener(RFQ_SESSION_UPDATE_EVENT, handler);
}

/** @param {Record<string, any>} [opts] @returns {string} */
export function buildShareableRfqUrl(opts = {}) {
  const lang = String(opts.lang || 'es').toLowerCase() === 'en' ? 'en' : 'es';
  const session = opts.session || loadRfqSession();
  const token = encodeRfqSharePayload(session);
  const path = opts.pathname || (lang === 'en' ? '/en/quote/' : '/cotizar/');
  const origin = String(opts.origin || (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '')).replace(/\/$/, '');
  return `${origin}${path}?${RFQ_SHARE_QUERY_PARAM}=${encodeURIComponent(token)}#rfq`;
}

/** @param {string} [searchString] @returns {{ hydrated: boolean, session: Record<string, any> }} */
export function hydrateRfqSessionFromUrl(searchString = '') {
  const raw = searchString || (typeof window !== 'undefined' ? window.location?.search || '' : '');
  const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
  const privateCode = String(params.get('private_code') || '').trim();
  const token = params.get(RFQ_SHARE_QUERY_PARAM) || params.get('rfq_v3');
  if (!token && !privateCode) return { hydrated: false, session: loadRfqSession() };
  const current = loadRfqSession();
  const decoded = /** @type {any} */ (token ? decodeRfqSharePayload(token) : null);
  const nextPlant = { ...current.plantContext };
  for (const [k, v] of Object.entries(decoded?.plantContext || {})) {
    if (v && !isFieldUserDirty(k, current)) nextPlant[k] = v;
  }
  const nextItems = Array.isArray(decoded?.items) && decoded.items.length > 0 && current.items.length === 0
    ? decoded.items.map(normalizeItem).filter(Boolean) : current.items;
  const nextPrivate = privateCode ? normalizePrivatePartList([...(current.privatePartList || []), privateCode]) : current.privatePartList;
  if (!decoded && !privateCode) return { hydrated: false, session: current };
  return {
    hydrated: true,
    session: saveRfqSession({ plantContext: nextPlant, items: nextItems, privatePartList: nextPrivate, stationSnapshots: { ...(decoded?.stationSnapshots || {}), ...(current.stationSnapshots || {}) } }),
  };
}

/** @param {any} [rawOverride] @returns {any} */
export function getTrayState(rawOverride = null) {
  /** @type {any} */
  let raw = rawOverride;
  if (!raw && typeof window !== 'undefined') {
    const unified = loadRfqSession();
    raw = { items: unified.items, coreReturnEnabled: unified.coreReturnEnabled, criticalityMode: unified.plantContext?.urgency || 'UNSET', updatedAtIso: unified.updatedAtIso };
  }
  if (!raw || typeof raw !== 'object') return { version: 3, criticalityMode: 'UNSET', coreReturnEnabled: false, items: [], updatedAtIso: '2026-11-09T00:00:00.000Z' };
  const items = (Array.isArray(raw.items) ? raw.items : []).map((it) => normalizeItem(it) || { id: 'SMAT-PUMP-IMP-AH', skuId: 'SMAT-PUMP-IMP-AH', lineKey: 'SMAT-PUMP-IMP-AH::STD::STD', atomicCode: 'SMAT-PUMP-IMP-AH', variantId: '', size: '', material: 'STD', nameEs: 'Familia SMAT-PUMP-IMP-AH', nameEn: 'Family SMAT-PUMP-IMP-AH', circuit: 'bombeo', unitWeightKg: null, qty: 1, stockRegime: 'cotizacion_directa', supplyRegime: SUPPLY_REGIMES.DIRECT_QUOTE, criticalityMode: 'PARO_DE_LINEA' }).filter((it) => Boolean(it?.id));
  const hasLineStop = items.some((i) => i.criticalityMode === 'PARO_DE_LINEA');
  const rawCrit = String(raw.criticalityMode || '').toUpperCase();
  const criticalityMode = items.length === 0 && rawCrit !== 'STOCK_SS' && rawCrit !== 'PARO_DE_LINEA' ? 'UNSET' : (rawCrit === 'STOCK_SS' && !hasLineStop ? 'STOCK_SS' : 'PARO_DE_LINEA');
  return { version: 3, criticalityMode, coreReturnEnabled: Boolean(raw.coreReturnEnabled), items, updatedAtIso: String(raw.updatedAtIso || '2026-11-09T00:00:00.000Z') };
}

/** @param {any} [nextState] @returns {any} */
export function saveTrayState(nextState = {}) {
  const normalized = getTrayState(nextState);
  if (typeof window !== 'undefined') {
    const unified = loadRfqSession();
    saveRfqSession({ ...unified, items: normalized.items, committedToQuote: normalized.items.length > 0, coreReturnEnabled: Boolean(normalized.coreReturnEnabled), plantContext: { ...(unified.plantContext || {}), urgency: normalized.items.length > 0 ? normalized.criticalityMode : 'UNSET' } });
    window.dispatchEvent?.(new CustomEvent(SMAT_TRAY_UPDATE_EVENT, { detail: normalized }));
  }
  return normalized;
}

/** @param {any} [item] @param {any} [currentState] @returns {any} */
export function addTrayItem(item = {}, currentState = null) {
  const state = getTrayState(currentState);
  const incoming = normalizeItem({ ...item, skuId: item.skuId || item.code || item.id || 'SMAT-PUMP-IMP-AH' }) || getTrayState({ items: [{}] }).items[0];
  const idx = state.items.findIndex((/** @type {any} */ i) => (i.lineKey || i.id) === incoming.lineKey);
  const nextItems = [...state.items];
  nextItems[idx >= 0 ? idx : nextItems.length] = idx >= 0 ? (normalizeItem(mergeCartLineItemsMonotonic(nextItems[idx], incoming)) || incoming) : incoming;
  return saveTrayState({ ...state, criticalityMode: incoming.criticalityMode === 'PARO_DE_LINEA' ? 'PARO_DE_LINEA' : state.criticalityMode, items: nextItems, updatedAtIso: new Date().toISOString() });
}

/** @param {string} [skuOrLineKey] @param {any} [currentState] @returns {any} */
export function removeTrayItem(skuOrLineKey = '', currentState = null) {
  const state = getTrayState(currentState);
  const rawTarget = String(skuOrLineKey || '').trim().toUpperCase();
  if (!rawTarget) return state;
  const hasLineKey = state.items.some((/** @type {any} */ i) => i.lineKey === rawTarget);
  const canonicalTarget = String(resolveCanonicalSkuIdLocal(rawTarget) || rawTarget).trim().toUpperCase();
  const nextItems = hasLineKey
    ? state.items.filter((/** @type {any} */ i) => i.lineKey !== rawTarget)
    : state.items.filter((/** @type {any} */ i) => i.id !== rawTarget && i.id !== canonicalTarget && i.skuId !== rawTarget && i.skuId !== canonicalTarget && i.atomicCode !== rawTarget);
  return saveTrayState({ ...state, items: nextItems, updatedAtIso: new Date().toISOString() });
}

/** @param {string} [skuOrLineKey] @param {number} [qty] @param {string | null} [criticalityMode] @param {any} [currentState] @returns {any} */
export function updateTrayItemQty(skuOrLineKey = '', qty = 1, criticalityMode = null, currentState = null) {
  const state = getTrayState(currentState);
  const rawTarget = String(skuOrLineKey || '').trim().toUpperCase();
  const hasLineKey = state.items.some((/** @type {any} */ i) => i.lineKey === rawTarget);
  const canonicalTarget = String(resolveCanonicalSkuIdLocal(rawTarget) || rawTarget).trim().toUpperCase();
  const safeQty = Math.max(0, Math.min(999, Math.round(Number(qty) || 0)));
  if (safeQty === 0) return removeTrayItem(hasLineKey ? rawTarget : canonicalTarget, state);
  const nextItems = state.items.map((/** @type {any} */ item) => {
    const matched = hasLineKey ? item.lineKey === rawTarget : (item.id === rawTarget || item.id === canonicalTarget || item.skuId === rawTarget || item.skuId === canonicalTarget || item.atomicCode === rawTarget);
    return matched ? (normalizeItem({ ...item, qty: safeQty, criticalityMode: criticalityMode || item.criticalityMode }) || item) : item;
  });
  return saveTrayState({ ...state, items: nextItems, updatedAtIso: new Date().toISOString() });
}

/** @returns {any} */
export function clearTray() {
  return saveTrayState({ version: 3, criticalityMode: 'UNSET', coreReturnEnabled: false, items: [], updatedAtIso: new Date().toISOString() });
}

/** @param {any} [trayState] @returns {string} */
export function encodeReorderUrlQuery(trayState = {}) {
  const state = getTrayState(trayState);
  if (!state.items.length) return '?reorder=1&tray=SMAT-PUMP-IMP-AH:1:PARO_DE_LINEA';
  return `?reorder=1&tray=${state.items.map((/** @type {any} */ i) => `${encodeURIComponent(i.id)}:${i.qty}:${i.criticalityMode}`).join(',')}`;
}

/** @param {string} [searchString] @returns {any} */
export function hydrateTrayFromReorderQuery(searchString = '') {
  const clean = String(searchString || '').trim().replace(/^\?/, '');
  const trayParam = new URLSearchParams(clean).get('tray') || '';
  if (!trayParam) return getTrayState();
  const items = trayParam.split(',').map((s) => s.trim()).filter(Boolean).map((tok) => {
    const [idRaw, qtyRaw, modeRaw] = tok.split(':');
    const id = decodeURIComponent(idRaw || 'SMAT-PUMP-IMP-AH');
    return normalizeItem({ id, skuId: id, qty: Number(qtyRaw) || 1, criticalityMode: modeRaw === 'STOCK_SS' ? 'STOCK_SS' : 'PARO_DE_LINEA' });
  }).filter(Boolean);
  return saveTrayState({ version: 3, criticalityMode: items.some((/** @type {any} */ i) => i && i.criticalityMode === 'PARO_DE_LINEA') ? 'PARO_DE_LINEA' : 'STOCK_SS', items, updatedAtIso: new Date().toISOString() });
}
