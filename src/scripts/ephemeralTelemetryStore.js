// @ts-check
/**
 * ephemeralTelemetryStore.js
 * ---------------------------------------------------------------------------
 * Almacenamiento exclusivamente efímero en `sessionStorage` para simulaciones
 * y calibraciones exploratorias (`ephemeralTelemetry ⊥ committedRfq`).
 * Consolida el bus de simuladores (`workbenchBus.js`) sin tocar `localStorage`.
 */

import miningGroupsJson from '../../data/mining_groups.json' with { type: 'json' };

export const EPHEMERAL_TELEMETRY_KEY = 'smat_ephemeral_telemetry_v1';
export const SMAT_WORKBENCH_EVENT = 'smat:workbench_update';
const COMMITTED_RFQ_STORAGE_KEY = 'smat_rfq_session_v3';

const DISTRICT_CALIBRATION_PROFILES = Object.freeze({
  'fresnillo-plc': { altitudeM: 2250, solidsSg: 3.1, solidsCw: 52, d80Microns: 210, pulpPh: 7.8, flowM3h: 220, recommendedPipeSize: '6x4' },
  'penoles': { altitudeM: 2350, solidsSg: 3.2, solidsCw: 54, d80Microns: 240, pulpPh: 7.5, flowM3h: 240, recommendedPipeSize: '6x4' },
  'first-majestic': { altitudeM: 2100, solidsSg: 2.7, solidsCw: 44, d80Microns: 140, pulpPh: 10.5, flowM3h: 160, recommendedPipeSize: '4x3' },
  'pan-american-silver': { altitudeM: 2450, solidsSg: 3.0, solidsCw: 50, d80Microns: 195, pulpPh: 8.0, flowM3h: 190, recommendedPipeSize: '6x4' },
  'grupo-mexico': { altitudeM: 1650, solidsSg: 2.8, solidsCw: 55, d80Microns: 260, pulpPh: 8.2, flowM3h: 450, recommendedPipeSize: '8x6' },
  'endeavour-silver': { altitudeM: 2400, solidsSg: 2.8, solidsCw: 48, d80Microns: 165, pulpPh: 9.2, flowM3h: 150, recommendedPipeSize: '4x3' },
  'minera-frisco': { altitudeM: 2150, solidsSg: 3.0, solidsCw: 50, d80Microns: 220, pulpPh: 7.6, flowM3h: 210, recommendedPipeSize: '6x4' },
});

const CIRCUIT_TO_CANONICAL_STATION = Object.freeze({
  bombeo: 'pumping',
  pumping: 'pumping',
  flotacion: 'flotation',
  flotation: 'flotation',
  filtracion: 'filtration',
  filtration: 'filtration',
  clasificacion: 'classification',
  classification: 'classification',
  cycloneScreen: 'classification',
  control_procesos: 'metrology',
  process_control: 'metrology',
  processControl: 'metrology',
  metrology: 'metrology',
});

/**
 * @returns {Storage | null}
 */
function getSessionStorageSafe() {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage || null;
  } catch (_e) {
    return null;
  }
}

/**
 * @returns {{ version: number, userInteracted: boolean, activeCircuit: string, stationSnapshots: Record<string, any>, metrology: Record<string, any>, cyclone: Record<string, any>, flotation: Record<string, any> }}
 */
function createEmptyTelemetry() {
  return {
    version: 1,
    userInteracted: false,
    activeCircuit: '',
    stationSnapshots: {},
    metrology: {},
    cyclone: {},
    flotation: {},
  };
}

/**
 * Lee el estado efímero de simuladores desde `sessionStorage`.
 * @returns {{ version: number, userInteracted: boolean, activeCircuit: string, stationSnapshots: Record<string, any>, metrology: Record<string, any>, cyclone: Record<string, any>, flotation: Record<string, any> }}
 */
export function loadEphemeralStationTelemetry() {
  const ss = getSessionStorageSafe();
  if (!ss) return createEmptyTelemetry();
  try {
    const raw = ss.getItem(EPHEMERAL_TELEMETRY_KEY);
    if (!raw) return createEmptyTelemetry();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return createEmptyTelemetry();
    return {
      version: 1,
      userInteracted: Boolean(parsed.userInteracted),
      activeCircuit: String(parsed.activeCircuit || ''),
      stationSnapshots: parsed.stationSnapshots && typeof parsed.stationSnapshots === 'object' ? { ...parsed.stationSnapshots } : {},
      metrology: parsed.metrology && typeof parsed.metrology === 'object' ? { ...parsed.metrology } : {},
      cyclone: parsed.cyclone && typeof parsed.cyclone === 'object' ? { ...parsed.cyclone } : {},
      flotation: parsed.flotation && typeof parsed.flotation === 'object' ? { ...parsed.flotation } : {},
    };
  } catch (_e) {
    return createEmptyTelemetry();
  }
}

/**
 * Registra telemetría pasiva en `sessionStorage` sin promover la sesión `committedRfq`.
 *
 * @param {string} [stationKey='pumping']
 * @param {Record<string, any>} [snapshot={}]
 * @param {{ userInteracted?: boolean, circuit?: string }} [opts={}]
 */
export function saveEphemeralStationTelemetry(stationKey = 'pumping', snapshot = {}, opts = {}) {
  const rawKey = String(stationKey || 'pumping').trim();
  const key = CIRCUIT_TO_CANONICAL_STATION[rawKey] || rawKey;
  const current = loadEphemeralStationTelemetry();
  const snapData = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const next = {
    ...current,
    userInteracted: Boolean(opts.userInteracted ?? current.userInteracted),
    activeCircuit: String(opts.circuit || current.activeCircuit || ''),
    stationSnapshots: {
      ...current.stationSnapshots,
      [key]: {
        ...(current.stationSnapshots[key] || {}),
        ...snapData,
        passive: true,
        updatedAtIso: new Date().toISOString(),
      },
    },
    metrology: { ...current.metrology },
    cyclone: { ...current.cyclone },
    flotation: { ...current.flotation },
  };

  if (key === 'metrology') {
    const oreSg = Number(snapData.oreSolidsSg ?? snapData.specificGravity ?? next.metrology.oreSolidsSg);
    if (Number.isFinite(oreSg) && oreSg > 0) next.metrology.oreSolidsSg = oreSg;
    if (snapData.solidsPctCw !== undefined) next.metrology.solidsPctCw = Number(snapData.solidsPctCw);
    if (snapData.pulpDensityKgL !== undefined) next.metrology.pulpDensityKgL = Number(snapData.pulpDensityKgL);
  } else if (key === 'classification') {
    const feedSg = Number(snapData.feedPulpSgKgL ?? snapData.feedSg ?? next.cyclone.feedPulpSgKgL);
    if (Number.isFinite(feedSg) && feedSg > 0) next.cyclone.feedPulpSgKgL = feedSg;
    if (snapData.d50cMicrons !== undefined) next.cyclone.d50cMicrons = Number(snapData.d50cMicrons);
  } else if (key === 'flotation') {
    const kMin = Number(snapData.rateConstantPerMin ?? snapData.rateConstantMin);
    if (Number.isFinite(kMin)) {
      next.flotation.rateConstantPerMin = kMin;
      next.flotation.rateConstantPerSec = Number((kMin / 60).toFixed(4));
    }
    if (snapData.sbInverseSeconds !== undefined) next.flotation.sbInverseSeconds = Number(snapData.sbInverseSeconds);
  }

  const ss = getSessionStorageSafe();
  if (ss) {
    try {
      ss.setItem(EPHEMERAL_TELEMETRY_KEY, JSON.stringify(next));
    } catch (_e) { }
  }
  return next;
}

/**
 * Limpia la telemetría efímera en `sessionStorage`.
 */
export function clearEphemeralStationTelemetry() {
  const ss = getSessionStorageSafe();
  if (ss) {
    try {
      ss.removeItem(EPHEMERAL_TELEMETRY_KEY);
    } catch (_e) { }
  }
  return createEmptyTelemetry();
}

/**
 * Indica si el usuario interactuó explícitamente con algún simulador en esta pestaña.
 * @returns {boolean}
 */
export function hasUserInteractedTelemetry() {
  return loadEphemeralStationTelemetry().userInteracted === true;
}

export function normalizeMaterialKey(raw = '') {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 'alto_cromo_cr27';
  if (s === 'hybrid_a05_r55' || s === 'hibrido_a05_r55' || s === 'a05+r55' || s === 'elastomer_a05_dual' || s.includes('hybrid') || s.includes('hibrid') || s.includes('dual')) return 'hybrid_a05_r55';
  if (s === 'ceramica_sic' || s === 'sic' || s === 'ceramic' || s.includes('ceramica') || s.includes('carburo')) return 'ceramica_sic';
  if (s === 'hule_natural' || s === 'hule' || s === 'rubber' || s === 'r55' || s.includes('caucho') || s.includes('hule')) return 'hule_natural';
  if (s === 'poliuretano' || s === 'polyurethane' || s === 'pu' || s === 'u01' || s.includes('poliuretano')) return 'poliuretano';
  return 'alto_cromo_cr27';
}

export function normalizeCircuitSerie(circuit = 'bombeo', rawSerie = '') {
  const c = String(circuit || 'bombeo').trim().toLowerCase();
  const v = String(rawSerie || '').trim().toLowerCase();
  if (c === 'flotacion') return { targetField: 'flot_capacity', value: v.includes('50') ? '50ft' : v.includes('200') ? '200ft' : v.includes('300') ? '300ft' : '100ft' };
  if (c === 'filtracion') return { targetField: 'filt_capacity', value: v.includes('800') ? '800' : v.includes('1200') ? '1200' : v.includes('2000') ? '2000' : '1500' };
  if (c === 'control_procesos' || c === 'control') return { targetField: 'ctrl_spec', value: (v.includes('batch') || v.includes('100psi')) ? 'batch_100psi' : (v.includes('astm') || v.includes('tamiz') || v.includes('sieve') || v.includes('8in')) ? 'astm_8in_inox' : 'marcy_12_rings' };
  const pipe = (v || '6x4').replace(/d$/i, '');
  const validPipes = ['1.5x1', '2x1.5', '3x2', '4x3', '6x4', '8x6', '10x8', '12x10', '14x12'];
  return { targetField: 'pipe_size', value: validPipes.find((p) => pipe === p || pipe.includes(p)) || '6x4' };
}

export function resolveMiningDistrictPreset(query = '') {
  if (!query || typeof query !== 'string') return null;
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const qTokens = q.replace(/[()/,-]/g, ' ').split(/\s+/).filter((tok) => tok.length >= 4 && !['unidad', 'mina', 'minera', 'planta', 'grupo'].includes(tok));
  const groups = Array.isArray(miningGroupsJson?.groups) ? miningGroupsJson.groups : [];
  for (const grp of groups) {
    const grpMatch = String(grp.id || '').toLowerCase() === q || String(grp.name || '').toLowerCase().includes(q);
    const units = Array.isArray(grp.units) ? grp.units : [];
    const matchedUnit = units.find((u) => { const ul = String(u.name || '').toLowerCase(); return ul.includes(q) || q.includes(ul) || qTokens.some((tok) => ul.includes(tok)); });
    if (grpMatch || matchedUnit) {
      const unitObj = matchedUnit || units[0] || { name: grp.name, pulp_profile: 'Bombeo de pulpa mineral en planta concentradora' };
      const baseCal = DISTRICT_CALIBRATION_PROFILES[grp.id] || { altitudeM: 2200, solidsSg: 2.8, solidsCw: 48, d80Microns: 180, pulpPh: 7.5, flowM3h: 180, recommendedPipeSize: '6x4' };
      const pl = String(unitObj.pulp_profile || '').toLowerCase();
      const defaultCircuit = (pl.includes('flotación') || pl.includes('flotacion')) ? 'flotacion' : (pl.includes('filtración') || pl.includes('filtracion') || pl.includes('jales')) ? 'filtracion' : 'bombeo';
      return { matched: true, groupId: grp.id, groupName: grp.name, unitName: unitObj.name, mineName: unitObj.name, pulpProfileEs: unitObj.pulp_profile, pulpProfile: unitObj.pulp_profile, defaultCircuit, altitudeMsnm: baseCal.altitudeM, solidsPct: baseCal.solidsCw, ...baseCal };
    }
  }
  return null;
}

export function publishWorkbenchUpdate(detail) {
  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent(SMAT_WORKBENCH_EVENT, { detail, bubbles: true, cancelable: true }));
  }
}

export function subscribeWorkbenchUpdate(callback) {
  if (typeof window === 'undefined' || typeof callback !== 'function') return () => {};
  const handler = (event) => callback(event.detail);
  window.addEventListener(SMAT_WORKBENCH_EVENT, handler);
  return () => window.removeEventListener(SMAT_WORKBENCH_EVENT, handler);
}

export function saveWorkbenchState(state = {}) {
  const existing = loadWorkbenchState() || {};
  const canonical = { ...existing, ...state, version: 2, pump_material: normalizeMaterialKey(state.pump_material || state.material || existing.pump_material) };
  saveEphemeralStationTelemetry(canonical.circuit || 'pumping', canonical, { userInteracted: true, circuit: canonical.circuit || 'bombeo' });
  publishWorkbenchUpdate(canonical);
  return canonical;
}

export function loadWorkbenchState() {
  if (typeof window === 'undefined') return null;
  try {
    const eph = loadEphemeralStationTelemetry();
    const rawRfq = window.localStorage?.getItem(COMMITTED_RFQ_STORAGE_KEY);
    const sess = rawRfq ? JSON.parse(rawRfq) : {};
    const pEph = eph.stationSnapshots?.pumping || {};
    return {
      version: 2, circuit: eph.activeCircuit || sess?.plantContext?.circuit || 'bombeo',
      pipe_size: pEph.pipe_size || sess?.plantContext?.pipe_size || '6x4',
      pump_material: normalizeMaterialKey(pEph.pump_material || sess?.plantContext?.pump_material),
      ...pEph, ...(sess?.plantContext || {}),
      metrology: { ...(eph.metrology || {}), ...(sess?.metrology || {}) },
      cycloneCircuit: { ...(eph.cyclone || {}), ...(sess?.cyclone || {}) },
    };
  } catch (_e) { return null; }
}

/**
 * @param {string | Record<string, any>} [circuitOrPartial]
 * @param {Record<string, any> | null} [maybePayload]
 * @param {Record<string, any>} [opts]
 */
export function saveEngineeringContextSnapshot(circuitOrPartial = {}, maybePayload = null, opts = {}) {
  if (typeof circuitOrPartial === 'string' && maybePayload && typeof maybePayload === 'object') {
    const rawKey = String(circuitOrPartial || '').trim();
    saveEphemeralStationTelemetry(CIRCUIT_TO_CANONICAL_STATION[rawKey] || rawKey, maybePayload, { userInteracted: opts?.userInteracted ?? true, circuit: rawKey });
    return loadEngineeringContextSnapshot();
  }
  const partial = circuitOrPartial && typeof circuitOrPartial === 'object' ? circuitOrPartial : {};
  for (const [k, v] of Object.entries(partial)) {
    if (v && typeof v === 'object') saveEphemeralStationTelemetry(k, v, { userInteracted: opts?.userInteracted ?? true });
  }
  return loadEngineeringContextSnapshot();
}

export function loadEngineeringContextSnapshot() {
  const eph = loadEphemeralStationTelemetry();
  let committedSnaps = {};
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(COMMITTED_RFQ_STORAGE_KEY) : null;
    if (raw) committedSnaps = JSON.parse(raw)?.stationSnapshots || {};
  } catch (_e) {}
  return { ...(eph.stationSnapshots || {}), ...committedSnaps };
}
