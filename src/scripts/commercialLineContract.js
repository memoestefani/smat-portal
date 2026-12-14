// @ts-check
/**
 * commercialLineContract.js
 * ---------------------------------------------------------------------------
 * Contrato Comercial Único de Línea de Requisición (`CommercialCartLine`, v2)
 * y Memoria Técnica Opcional (`EngineeringMemoSchema`, v1).
 * Cero acoplamiento DOM (`LCOM4 = 1`, `GOLD-191`, `D06/D07-MA99`).
 */

export const COMMERCIAL_LINE_SCHEMA_VERSION = 2;
const ENGINEERING_MEMO_SCHEMA_VERSION = 1;

export const LEGACY_WORKBENCH_STORAGE_KEYS = Object.freeze([
  'smat_workbench_state_v2',
  'smat_engineering_context_v1',
  'smat_workbench_draft',
  'smat_workbench_v1',
  'smat_workbench_v2',
  'smat_workbench_session',
  'smat_requisition_tray_v3',
  'smat_catalog_selected',
  'smat_atomic_parts_v1',
  'smat_stock_units_v1',
]);

/**
 * Valida y normaliza una memoria técnica adjunta por partida (`EngineeringMemoSchema v1`).
 * Devuelve `null` cuando no hay simulación verificada real adjunta (veto `DISCARD-013`).
 * @param {unknown} rawMemo
 * @returns {Record<string, any> | null}
 */
export function validateEngineeringMemo(rawMemo) {
  if (!rawMemo || typeof rawMemo !== 'object' || Array.isArray(rawMemo)) {
    return null;
  }
  const src = /** @type {Record<string, any>} */ (rawMemo);
  const engineId = String(src.engineId || src.domain || '').trim();
  if (!engineId) return null;

  const summary = src.summary && typeof src.summary === 'object' && !Array.isArray(src.summary)
    ? Object.fromEntries(
        Object.entries(src.summary)
          .slice(0, 12)
          .filter(([, v]) => (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' || typeof v === 'boolean'))
      )
    : {};

  if (Object.keys(summary).length === 0 && src.physicsSimulated !== true) {
    return null;
  }

  return {
    schemaVersion: ENGINEERING_MEMO_SCHEMA_VERSION,
    domain: String(src.domain || engineId).trim().toLowerCase(),
    engineId,
    sourceRoute: String(src.sourceRoute || '').trim().slice(0, 120),
    computedAtIso: String(src.computedAtIso || new Date().toISOString()),
    physicsSimulated: src.physicsSimulated !== false,
    summary,
  };
}

/**
 * Construye una bandera booleana estricta de confirmación de medida cuando falta talla explícita.
 * @param {Record<string, any>} raw
 * @param {string} resolvedSize
 * @returns {boolean}
 */
export function resolveSizeConfirmationRequired(raw = {}, resolvedSize = '') {
  if (String(resolvedSize || '').trim()) return false;
  return Boolean(raw.sizeConfirmationRequired);
}

/**
 * Proyecta versión migrada y normalizada de un arreglo heredado `v1 -> v2` (`GOLD-191`).
 * @param {Array<Record<string, any>>} [rawItems=[]]
 * @param {((raw: Record<string, any>) => Record<string, any> | null) | undefined} [normalizer]
 * @returns {{ migrated: boolean, items: Array<Record<string, any>> }}
 */
export function migrateLegacyCartArray(rawItems = [], normalizer = undefined) {
  const list = Array.isArray(rawItems) ? rawItems : [];
  let migrated = false;
  /** @type {Array<Record<string, any>>} */
  const items = [];

  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    if (Number(row.schemaVersion || 1) < COMMERCIAL_LINE_SCHEMA_VERSION) {
      migrated = true;
    }
    const candidate = typeof normalizer === 'function' ? normalizer(row) : row;
    if (candidate) items.push(candidate);
  }
  return { migrated, items };
}

/**
 * Resume un objeto compacto para transportar presencia de memoria técnica en enlaces `?rfq_v4=`.
 * @param {unknown} rawMemo
 * @returns {Record<string, any> | null}
 */
export function toCompactShareMemo(rawMemo) {
  const valid = validateEngineeringMemo(rawMemo);
  if (!valid) return null;
  const compactSummary = {};
  for (const [k, v] of Object.entries(valid.summary || {}).slice(0, 4)) {
    compactSummary[k.slice(0, 16)] = typeof v === 'string' ? v.slice(0, 24) : v;
  }
  return {
    e: valid.engineId.slice(0, 48),
    d: valid.domain.slice(0, 24),
    s: compactSummary,
  };
}
