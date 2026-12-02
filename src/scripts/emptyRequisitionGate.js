// @ts-check
/**
 * emptyRequisitionGate.js
 * ---------------------------------------------------------------------------
 * Máquina de estado pura `EMPTY_CART_GATE` (Decisión D10 / SLICE-V10-C23)
 * compartida por `/cotizar/`, `/acuse/` y sus espejos EN (`/en/quote/`, `/en/thank-you/`).
 * Impide mostrar folios sintéticos, badges `DESPACHO PRIORITARIO` o cabeceras
 * `[SMAT-DGO] [BORRADOR...]` cuando `items.length === 0`.
 */

/**
 * Determina si se deben suprimir folio, códigos hash y badges de despacho prioritario.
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
    showCmuStrip: !isEmpty,
    allowNextStep: !isEmpty,
    emptyFolioLabel: '',
    emptyStatusLabel: isEmpty
      ? (isEn ? "You haven't generated a requisition yet" : 'Aún no has generado una requisición')
      : '',
  };
}
