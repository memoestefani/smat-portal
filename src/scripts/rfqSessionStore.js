// @ts-check
/**
 * rfqSessionStore.js
 * ---------------------------------------------------------------------------
 * Store SSOT Unico Tipado de Sesion B2B y Lista Privada de Partidas (`smat_rfq_session_v3`).
 * Sin dependencias ni estados heredados de BOM publico o inventario en almacen.
 */

import {
  EPHEMERAL_TELEMETRY_KEY,
  clearEphemeralStationTelemetry,
  loadEphemeralStationTelemetry,
  saveEphemeralStationTelemetry,
} from './ephemeralTelemetryStore.js';
import {
  RFQ_SHARE_QUERY_PARAM,
  decodeRfqSharePayload,
  encodeRfqSharePayload,
} from './rfqShareCodec.js';
import { buildLineKey, normalizeCartLineItem, normalizeUnitWeightKg } from './cartLineResolver.js';
export { EPHEMERAL_TELEMETRY_KEY };

export const RFQ_SESSION_STORAGE_KEY = 'smat_rfq_session_v3';
const RFQ_SESSION_MIGRATED_FLAG = 'smat_rfq_session_v3_migrated';
export const RFQ_SESSION_UPDATE_EVENT = 'smat:rfq-session-updated';
export const SMAT_ENGINEERING_CONTEXT_KEY = 'smat_engineering_context_v1';

const PURGEABLE_LEGACY_KEYS = Object.freeze([
  'smat_requisition_tray_v3',
  'smat_workbench_state_v2',
  'smat_engineering_context_v1',
  'smat_workbench_draft',
  'smat_workbench_v1',
  'smat_workbench_v2',
  'smat_workbench_session',
  'smat_catalog_selected',
  'smat_atomic_parts_v1',
  'smat_stock_units_v1',
  'smat_rfq_session_v3_migrated',
]);

const CIRCUIT_TO_STATION = Object.freeze({
  bombeo: 'pumping',
  flotacion: 'flotation',
  filtracion: 'filtration',
  clasificacion: 'classification',
  control_procesos: 'metrology',
});

/**
 * @param {Record<string, any>} [raw={}]
 */
function normalizeItem(raw = {}) {
  return normalizeCartLineItem(raw);
}

/**
 * Normaliza lista privada de codigos o partidas pegadas desde Excel/SAP del cliente.
 * @param {string | Array<any>} [raw=[]]
 * @returns {string[]}
 */
function normalizePrivatePartList(raw = []) {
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

function createDefaultSession() {
  return {
    version: 3,
    updatedAtIso: new Date().toISOString(),
    dirtyFields: /** @type {string[]} */ ([]),
    coreReturnEnabled: false,
    privatePartList: /** @type {string[]} */ ([]),
    plantContext: /** @type {Record<string, any>} */ ({
      miningGroupId: '', miningUnitName: '', company: '', name: '', email: '', phone: '',
      destination: 'warehouse_durango_pickup', clientRef: '', details: '',
      circuit: 'bombeo', activeCircuit: 'bombeo', urgency: 'UNSET',
    }),
    contact: {
      company: '', name: '', email: '', phone: '',
      destination: 'warehouse_durango_pickup', clientRef: '', details: '',
    },
    items: /** @type {any[]} */ ([]),
    stationSnapshots: /** @type {Record<string, any>} */ ({}),
    metrology: /** @type {Record<string, any>} */ ({}),
    cyclone: /** @type {Record<string, any>} */ ({}),
    flotation: /** @type {Record<string, any>} */ ({}),
    outbox: {
      dispatchStatus: /** @type {string | null} */ (null),
      lastPayload: /** @type {any} */ (null),
    },
  };
}

/**
 * @param {Record<string, any>} [raw={}]
 */
function normalizeSession(raw = {}) {
  const base = createDefaultSession();
  const src = /** @type {Record<string, any>} */ (raw && typeof raw === 'object' ? raw : {});
  const plant = /** @type {Record<string, any>} */ (src.plantContext && typeof src.plantContext === 'object' ? src.plantContext : {});
  const cSrc = /** @type {Record<string, any>} */ (src.contact && typeof src.contact === 'object' ? src.contact : {});
  const rawDest = String(cSrc.destination ?? plant.destination ?? base.contact.destination).trim();
  const normDest = !rawDest || rawDest.toLowerCase().includes('durango') ? 'warehouse_durango_pickup' : rawDest;
  const contact = {
    company: String(cSrc.company ?? plant.company ?? ''),
    name: String(cSrc.name ?? plant.name ?? ''),
    email: String(cSrc.email ?? plant.email ?? ''),
    phone: String(cSrc.phone ?? plant.phone ?? ''),
    destination: normDest,
    clientRef: String(cSrc.clientRef ?? plant.clientRef ?? ''),
    details: String(cSrc.details ?? plant.details ?? ''),
  };
  const items = (Array.isArray(src.items) ? src.items : []).map(normalizeItem).filter(Boolean);
  const privatePartList = normalizePrivatePartList(src.privatePartList ?? plant.privatePartList ?? []);
  const dirtyFields = Array.isArray(src.dirtyFields)
    ? Array.from(new Set(src.dirtyFields.map((f) => String(f).trim()).filter(Boolean)))
    : [];
  const stationSnapshots = /** @type {Record<string, any>} */ (
    src.stationSnapshots && typeof src.stationSnapshots === 'object' ? { ...src.stationSnapshots } : {}
  );
  const outboxSrc = /** @type {Record<string, any>} */ (src.outbox && typeof src.outbox === 'object' ? src.outbox : {});
  const stOutbox = /** @type {Record<string, any>} */ (
    stationSnapshots.outbox && typeof stationSnapshots.outbox === 'object' ? stationSnapshots.outbox : {}
  );
  const rawUrg = String(plant.urgency || '').toUpperCase();
  const urgency = rawUrg === 'STOCK_SS' || rawUrg === 'PARO_DE_LINEA' ? rawUrg : (items.length > 0 ? 'PARO_DE_LINEA' : 'UNSET');
  return {
    version: 3, updatedAtIso: String(src.updatedAtIso || base.updatedAtIso), dirtyFields,
    coreReturnEnabled: Boolean(src.coreReturnEnabled), privatePartList,
    plantContext: /** @type {Record<string, any>} */ ({ ...base.plantContext, ...plant, ...contact, urgency }), contact, items, stationSnapshots,
    metrology: /** @type {Record<string, any>} */ (src.metrology && typeof src.metrology === 'object' ? { ...src.metrology } : {}),
    cyclone: /** @type {Record<string, any>} */ (src.cyclone && typeof src.cyclone === 'object' ? { ...src.cyclone } : {}),
    flotation: /** @type {Record<string, any>} */ (src.flotation && typeof src.flotation === 'object' ? { ...src.flotation } : {}),
    outbox: { dispatchStatus: outboxSrc.dispatchStatus ?? stOutbox.dispatchStatus ?? null, lastPayload: outboxSrc.lastPayload ?? stOutbox.lastPayload ?? null },
  };
}

function getStores() {
  if (typeof window === 'undefined') return { ls: null, ss: null };
  try { return { ls: window.localStorage || null, ss: window.sessionStorage || null }; }
  catch (_e) { return { ls: null, ss: null }; }
}

function purgeLegacyKeys(ls, ss) {
  for (const key of PURGEABLE_LEGACY_KEYS) {
    try { ls?.removeItem(key); } catch (_e) { }
    if (key !== RFQ_SESSION_MIGRATED_FLAG) { try { ss?.removeItem(key); } catch (_e) { } }
  }
}

/**
 * @param {Partial<ReturnType<typeof createDefaultSession>> | null} [session=null]
 * @param {string} [urlSearch='']
 * @returns {boolean}
 */
export function isCommittedCartActive(session = null, urlSearch = '') {
  const s = /** @type {Record<string, any>} */ (session || loadRfqSession());
  if (Array.isArray(s?.items) && s.items.length > 0) return true;
  if (Array.isArray(s?.privatePartList) && s.privatePartList.length > 0) return true;

  const raw = String(urlSearch || '');
  if (raw) {
    const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
    if (['sku', 'tray', 'rfq_v3', 'private_code', 'privateList'].some((k) => Boolean(String(params.get(k) || '').trim()))) {
      return true;
    }
  }

  const snaps = s?.stationSnapshots && typeof s.stationSnapshots === 'object' ? s.stationSnapshots : {};
  return Object.entries(snaps).some(([k, snap]) => k !== 'outbox' && snap && typeof snap === 'object' && snap.committedToQuote === true);
}

/**
 * @param {Partial<ReturnType<typeof createDefaultSession>> | null} [session=null]
 * @returns {'EMPTY' | 'DRAFT' | 'VERIFIED'}
 */
export function deriveSessionLifecycleState(session = null) {
  const s = /** @type {Record<string, any>} */ (session || loadRfqSession());
  const hasItems = (Array.isArray(s?.items) && s.items.length > 0) || (Array.isArray(s?.privatePartList) && s.privatePartList.length > 0);
  const snaps = s?.stationSnapshots && typeof s.stationSnapshots === 'object' ? s.stationSnapshots : {};
  const hasSnaps = Object.entries(snaps).some(
    ([k, snap]) => k !== 'outbox' && snap && typeof snap === 'object' && snap.passive !== true && snap.ephemeral !== true && snap.committed !== false && Object.keys(snap).length > 0
  );
  const c = s?.contact || {};
  const p = s?.plantContext || {};
  const nameVal = String(c.name || p.name || '').trim();
  const companyVal = String(c.company || p.company || p.miningUnitName || '').trim();
  const channelVal = String(c.email || p.email || c.phone || p.phone || '').trim();
  const hasRequester = Boolean(nameVal && channelVal);
  if (!hasItems && !hasSnaps && !hasRequester && !companyVal) return 'EMPTY';
  if ((hasItems || hasSnaps) && hasRequester && Boolean(companyVal)) return 'VERIFIED';
  return 'DRAFT';
}

export function loadRfqSession() {
  const { ls, ss } = getStores();
  for (const store of [ls, ss]) {
    if (!store) continue;
    try {
      const raw = store.getItem(RFQ_SESSION_STORAGE_KEY);
      if (raw) {
        purgeLegacyKeys(ls, ss);
        return normalizeSession(JSON.parse(raw));
      }
    } catch (_e) { }
  }
  purgeLegacyKeys(ls, ss);
  try { ss?.setItem(RFQ_SESSION_MIGRATED_FLAG, '1'); } catch (_e) { }
  return createDefaultSession();
}

/**
 * @param {Record<string, any>} [nextSession={}]
 */
export function saveRfqSession(nextSession = {}) {
  const isReset = nextSession && nextSession.__replaceSession === true;
  const current = isReset ? createDefaultSession() : loadRfqSession();
  const patch = /** @type {Record<string, any>} */ (nextSession && typeof nextSession === 'object' ? nextSession : {});
  const normalized = normalizeSession({
    ...current,
    ...patch,
    plantContext: { ...current.plantContext, ...(patch.plantContext || {}), ...(patch.contact || {}) },
    contact: { ...current.contact, ...(patch.contact || {}) },
    items: Array.isArray(patch.items) ? patch.items : current.items,
    privatePartList: patch.privatePartList !== undefined ? patch.privatePartList : current.privatePartList,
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
  } catch (_e) { }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent(RFQ_SESSION_UPDATE_EVENT, { detail: normalized }));
  }
  return normalized;
}

/**
 * @param {string | any[]} [rawInput=[]]
 */
export function savePrivatePartList(rawInput = []) {
  return saveRfqSession({ privatePartList: normalizePrivatePartList(rawInput) });
}

export function markFieldUserDirty(fieldName = '') {
  const field = String(fieldName || '').trim();
  if (!field) return loadRfqSession();
  const current = loadRfqSession();
  return current.dirtyFields.includes(field) ? current : saveRfqSession({ dirtyFields: [...current.dirtyFields, field] });
}

/**
 * @param {string} [fieldName='']
 * @param {Partial<ReturnType<typeof createDefaultSession>> | null} [session=null]
 * @returns {boolean}
 */
export function isFieldUserDirty(fieldName = '', session = null) {
  const active = session || loadRfqSession();
  return Array.isArray(active.dirtyFields) && active.dirtyFields.includes(String(fieldName || '').trim());
}

/**
 * @param {string} [stationKey='pumping']
 * @param {Record<string, any> | null} [snapshot={}]
 * @param {Record<string, any>} [opts={}]
 */
export function saveStationSnapshot(stationKey = 'pumping', snapshot = {}, opts = {}) {
  const key = String(stationKey || 'pumping').trim();
  if (opts && opts.passive === true && key !== 'outbox') {
    saveEphemeralStationTelemetry(key, snapshot || {}, opts);
    return loadRfqSession();
  }
  const current = loadRfqSession();
  const snapData = /** @type {Record<string, any>} */ (snapshot && typeof snapshot === 'object' ? snapshot : {});
  /** @type {Record<string, any>} */
  const patch = {
    stationSnapshots: {
      [key]: { ...(current.stationSnapshots[key] || {}), ...snapData, committed: opts.committed !== false, passive: false, updatedAtIso: new Date().toISOString() },
    },
  };
  if (key === 'metrology' || key === 'processControl') {
    const oreSg = Number(snapData.oreSolidsSg ?? snapData.specificGravity ?? current.metrology.oreSolidsSg);
    patch.metrology = {
      ...(Number.isFinite(oreSg) && oreSg > 0 ? { oreSolidsSg: oreSg } : {}),
      ...(snapData.solidsPctCw !== undefined ? { solidsPctCw: Number(snapData.solidsPctCw) } : {}),
      ...(snapData.pulpDensityKgL !== undefined ? { pulpDensityKgL: Number(snapData.pulpDensityKgL) } : {}),
    };
  } else if (key === 'cycloneScreen' || key === 'classification') {
    const feedSg = Number(snapData.feedPulpSgKgL ?? snapData.feedSg ?? current.cyclone.feedPulpSgKgL);
    patch.cyclone = {
      ...(Number.isFinite(feedSg) && feedSg > 0 ? { feedPulpSgKgL: feedSg } : {}),
      ...(snapData.d50cMicrons !== undefined ? { d50cMicrons: Number(snapData.d50cMicrons) } : {}),
    };
  } else if (key === 'flotation') {
    const kMin = Number(snapData.rateConstantPerMin ?? snapData.rateConstantMin);
    patch.flotation = {
      ...(Number.isFinite(kMin) ? { rateConstantPerMin: kMin, rateConstantPerSec: Number((kMin / 60).toFixed(4)) } : {}),
      ...(snapData.sbInverseSeconds !== undefined ? { sbInverseSeconds: Number(snapData.sbInverseSeconds) } : {}),
    };
  } else if (key === 'outbox') {
    patch.outbox = {
      dispatchStatus: snapData.dispatchStatus ?? current.outbox.dispatchStatus,
      lastPayload: snapData.lastPayload ?? current.outbox.lastPayload,
    };
  }
  return saveRfqSession(patch);
}

export function commitEphemeralTelemetryToRfq(stationKey = '') {
  const eph = loadEphemeralStationTelemetry();
  const entries = stationKey
    ? [[stationKey, eph.stationSnapshots?.[stationKey]]].filter(([, v]) => v && typeof v === 'object')
    : Object.entries(eph.stationSnapshots || {});
  let sess = loadRfqSession();
  for (const [k, snap] of entries) {
    if (snap && typeof snap === 'object' && Object.keys(snap).length > 0) {
      sess = saveStationSnapshot(String(k), snap, { committed: true });
    }
  }
  return sess;
}

/**
 * @param {string | Record<string, any>} [circuitOrPartial={}]
 * @param {Record<string, any> | null} [maybePayload=null]
 * @param {Record<string, any>} [opts={}]
 */
export function saveEngineeringContextSnapshot(circuitOrPartial = {}, maybePayload = null, opts = {}) {
  const explicit = Boolean(opts?.explicitCommit || opts?.commit);
  if (typeof circuitOrPartial === 'string' && maybePayload && typeof maybePayload === 'object') {
    const rawKey = String(circuitOrPartial || '').trim();
    const canonicalKey = CIRCUIT_TO_STATION[rawKey] || rawKey;
    if (explicit) return saveStationSnapshot(canonicalKey, maybePayload, { committed: true }).stationSnapshots;
    saveEphemeralStationTelemetry(canonicalKey, maybePayload, { userInteracted: opts?.userInteracted ?? true, circuit: rawKey });
    return loadEngineeringContextSnapshot();
  }
  const partial = /** @type {Record<string, any>} */ (
    circuitOrPartial && typeof circuitOrPartial === 'object' ? circuitOrPartial : {}
  );
  if (explicit) return saveRfqSession({ stationSnapshots: partial }).stationSnapshots;
  for (const [k, v] of Object.entries(partial)) {
    if (v && typeof v === 'object') saveEphemeralStationTelemetry(k, v, { userInteracted: opts?.userInteracted ?? true });
  }
  return loadEngineeringContextSnapshot();
}

export function loadEngineeringContextSnapshot() {
  const eph = loadEphemeralStationTelemetry();
  const sess = loadRfqSession();
  return { ...(eph.stationSnapshots || {}), ...(sess.stationSnapshots || {}) };
}

/**
 * Determina si se deben suprimir folio y badges de despacho cuando no hay partidas ni URL.
 * Consolidado desde emptyRequisitionGate.js en SLICE-V24-A02 (cero archivo redundante).
 * @param {{ items?: any[] } | null | undefined} [trayState={}]
 * @param {boolean} [hasUrlRequisition=false]
 * @returns {boolean}
 */
export function shouldSuppressEmptyFolio(trayState = {}, hasUrlRequisition = false) {
  if (hasUrlRequisition) return false;
  const items = Array.isArray(trayState?.items) ? trayState.items : [];
  return items.length === 0;
}

/**
 * Resuelve de forma determinista el estado visual de arranque sin partidas.
 * En V24 el Paso 01 del checkout permanece operable desde vacio (`D-05`).
 * @param {{ items?: any[] } | null | undefined} [trayState={}]
 * @param {'es'|'en'|string} [lang='es']
 * @param {boolean} [hasUrlRequisition=false]
 */
export function resolveEmptyRequisitionViewState(trayState = {}, lang = 'es', hasUrlRequisition = false) {
  const isEn = String(lang || 'es').toLowerCase() === 'en';
  const isEmpty = shouldSuppressEmptyFolio(trayState, hasUrlRequisition);

  return {
    isEmpty,
    showDossierTabs: !isEmpty,
    showDossierBody: !isEmpty,
    showHeaderThumb: !isEmpty,
    showCmuStrip: false,
    allowNextStep: !isEmpty,
    emptyFolioLabel: '',
    emptyStatusLabel: isEmpty
      ? (isEn ? "You haven't generated a requisition yet" : 'Aún no has generado una requisición')
      : '',
  };
}

/**
 * Fusiona dos partidas homologas de forma monotonica (join-semilattice null <= m):
 * una masa null entrante jamas sobrescribe una masa conocida previa.
 * @param {Record<string, any>} prev
 * @param {Record<string, any>} incoming
 * @returns {Record<string, any>}
 */
export function mergeCartLineItemsMonotonic(prev = {}, incoming = {}) {
  const mergedWeight =
    normalizeUnitWeightKg(incoming?.unitWeightKg ?? incoming?.weight_kg ?? incoming?.mass_kg) ??
    normalizeUnitWeightKg(prev?.unitWeightKg ?? prev?.weight_kg ?? prev?.mass_kg);
  const prevQty = Math.max(1, Math.min(999, Math.round(Number(prev?.qty) || 1)));
  const incQty = Math.max(1, Math.min(999, Math.round(Number(incoming?.qty) || 1)));
  return normalizeCartLineItem({
    ...prev,
    ...incoming,
    size: String(incoming?.size || prev?.size || '').trim(),
    material: String(incoming?.material || prev?.material || 'STD').trim() || 'STD',
    variantId: String(incoming?.variantId || prev?.variantId || '').trim(),
    unitWeightKg: mergedWeight,
    qty: Math.min(999, prevQty + incQty),
  }) || incoming;
}

/**
 * @param {Record<string, any>} [rawItem={}]
 */
export function upsertSessionItem(rawItem = {}) {
  const item = normalizeItem(rawItem);
  if (!item) return loadRfqSession();
  const items = [...loadRfqSession().items];
  const idx = items.findIndex((i) => (i.lineKey || buildLineKey(i) || i.id) === item.lineKey);
  if (idx >= 0) items[idx] = mergeCartLineItemsMonotonic(items[idx], item);
  else items.push(item);
  return saveRfqSession({ items });
}

export function removeSessionItem(skuOrLineKey = '') {
  const target = String(skuOrLineKey || '').trim().toUpperCase();
  if (!target) return loadRfqSession();
  const current = loadRfqSession();
  const matchesLineKey = current.items.some((i) => (i.lineKey || buildLineKey(i)) === target);
  const nextItems = matchesLineKey
    ? current.items.filter((i) => (i.lineKey || buildLineKey(i)) !== target)
    : current.items.filter((i) => i.id !== target && i.skuId !== target);
  return saveRfqSession({ items: nextItems });
}

export function clearRfqSession() {
  clearEphemeralStationTelemetry();
  return saveRfqSession({ ...createDefaultSession(), __replaceSession: true });
}

/**
 * @param {(session: ReturnType<typeof createDefaultSession>) => void} listener
 */
export function subscribeRfqSession(listener) {
  if (typeof window === 'undefined' || typeof listener !== 'function') return () => { };
  /** @param {any} ev */
  const handler = (ev) => listener(ev?.detail || loadRfqSession());
  window.addEventListener(RFQ_SESSION_UPDATE_EVENT, handler);
  return () => window.removeEventListener(RFQ_SESSION_UPDATE_EVENT, handler);
}

/**
 * @param {Record<string, any>} [opts={}]
 */
export function buildShareableRfqUrl(opts = {}) {
  const lang = String(opts.lang || 'es').toLowerCase() === 'en' ? 'en' : 'es';
  const session = opts.session || loadRfqSession();
  const token = encodeRfqSharePayload(session);
  const path = opts.pathname || (lang === 'en' ? '/en/quote/' : '/cotizar/');
  const origin = String(opts.origin || (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '')).replace(/\/$/, '');
  return `${origin}${path}?${RFQ_SHARE_QUERY_PARAM}=${encodeURIComponent(token)}#rfq`;
}

export function hydrateRfqSessionFromUrl(searchString = '') {
  const raw = searchString || (typeof window !== 'undefined' ? window.location?.search || '' : '');
  const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
  const privateCode = String(params.get('private_code') || '').trim();
  const token = params.get(RFQ_SHARE_QUERY_PARAM);
  if (!token && !privateCode) return { hydrated: false, session: loadRfqSession() };

  const current = loadRfqSession();
  const decoded = /** @type {Record<string, any> | null} */ (token ? decodeRfqSharePayload(token) : null);
  const nextPlant = /** @type {Record<string, any>} */ ({ ...current.plantContext });
  for (const [k, v] of Object.entries(decoded?.plantContext || {})) {
    if (!v || isFieldUserDirty(k, current)) continue;
    nextPlant[k] = v;
  }
  const nextItems = Array.isArray(decoded?.items) && decoded.items.length > 0 && current.items.length === 0
    ? decoded.items.map(normalizeItem).filter(Boolean)
    : current.items;
  const nextPrivate = privateCode
    ? normalizePrivatePartList([...(current.privatePartList || []), privateCode])
    : current.privatePartList;
  if (!decoded && !privateCode) return { hydrated: false, session: current };
  return {
    hydrated: true,
    session: saveRfqSession({
      plantContext: nextPlant,
      items: nextItems,
      privatePartList: nextPrivate,
      stationSnapshots: { ...(decoded?.stationSnapshots || {}), ...(current.stationSnapshots || {}) },
    }),
  };
}
