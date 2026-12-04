// @ts-check
/**
 * quoteWizardController.js
 * ---------------------------------------------------------------------------
 * Fachada Task-First de Checkout B2B para `/cotizar/` y `/en/quote/` (`SLICE-V55-12`).
 * Desacoplada de calculadoras verticales e inline projectors obsoletos.
 */

import { clearTray, getTrayState, removeTrayItem, updateTrayItemQty } from './requisitionTrayBus.js';
import { renderCartLineItems } from './cartLineItemsRenderer.js';
import { initRequisitionCartDispatcher } from './requisitionCartDispatcher.js';
import { formatMassFreightStatusText, isMadeToOrderRegime, normalizeCheckoutLane } from './cartLineResolver.js';
import {
  RFQ_SESSION_STORAGE_KEY,
  RFQ_SESSION_UPDATE_EVENT,
  hydrateRfqSessionFromUrl,
  loadRfqSession,
  resolveEmptyRequisitionViewState,
} from './rfqSessionStore.js';
import { getDomainRouteMode } from './schemaRuntimeBinder.js';
import { PIPE_SERIES_DIAMETER_MM } from './slurryEngine.js';
import { bindVendorPassportDownloadButtons, initCoreTradeInWidgets } from './vendorPassportAndTradeInController.js';
import { projectLiveDossierSummary, switchDossierTabView } from './wizardDossierProjector.js';
import { bindAllWizardEventListeners, collectWizardDomRefs } from './wizardEventBindings.js';
import { initMiningPresetTelemetryBridge } from './wizardMiningAndCodeDecoder.js';
import { normalizeLegacyCheckoutQuery } from './urlContextAndPartCodeParser.js';
import { resolveUrlContextDescriptor } from './wizardUrlAndPresetRouter.js';
import { generateSmatPartCode, getAtomicPartSpecs, parseUrlContextParams, resolveInternalBudgetCategory } from './workbenchBus.js';

const CHECKOUT_LANE_STORAGE_KEY = 'smat_checkout_lane_v1';

export function deriveCheckoutViewState(rfqState = {}) {
  const items = Array.isArray(rfqState?.items) ? rfqState.items : [];
  const privateList = Array.isArray(rfqState?.privatePartList) ? rfqState.privatePartList : [];
  const allowDirectPrivate = Boolean(rfqState?.allowDirectPrivate);
  const mode = items.length > 0 ? 'active_items' : (privateList.length > 0 ? 'private_list' : 'empty');
  const lane = normalizeCheckoutLane(rfqState?.lane || '', rfqState?.lang || 'es');
  const hasAny = mode !== 'empty' || allowDirectPrivate;
  return { mode, hasItems: items.length > 0, hasPrivateLines: privateList.length > 0, hasAny, selectedLane: lane, showEmptyRecovery: mode === 'empty' && !allowDirectPrivate, showCheckoutPanels: true };
}

/**
 * Resuelve vista canónica determinista de checkout sin efectos laterales DOM.
 * @param {Record<string, any>} [state={}]
 * @param {Record<string, any>|string} [urlParams={}]
 */
export function computeWizardViewState(state = {}, urlParams = {}) {
  const ctx = typeof urlParams === 'string' ? parseUrlContextParams(urlParams) : (urlParams || {});
  const desc = resolveUrlContextDescriptor(ctx);
  const rawCircuitInput = ctx.circuito || state.circuit || 'bombeo';
  const circuit = rawCircuitInput === 'control' || rawCircuitInput === 'lab'
    ? 'control_procesos'
    : (rawCircuitInput === 'clasificacion' ? 'bombeo' : rawCircuitInput);

  let pipeSize = state.pipeSize || '6x4';
  if (ctx.serie) {
    const sNorm = String(ctx.serie).toLowerCase().trim();
    if (PIPE_SERIES_DIAMETER_MM[sNorm]) pipeSize = sNorm;
    else {
      const hit = ['14x12', '12x10', '10x8', '8x6', '6x4', '4x3', '3x2', '2x1.5', '1.5x1'].find((k) => sNorm.includes(k));
      if (hit) pipeSize = hit;
    }
  }

  const smatCode = generateSmatPartCode({
    circuit,
    role_id: desc.canonicalRole,
    pipe_size: circuit === 'bombeo' ? pipeSize : '',
    size_val: pipeSize,
  });

  return {
    circuit,
    roleId: desc.canonicalRole,
    sku: ctx.sku || state.sku || null,
    selectedMaterial: ctx.material || state.material || 'A05',
    coupledClassificationActive: rawCircuitInput === 'clasificacion' || desc.canonicalRole === 'hidrociclon_apex_vortex',
    flotCondition: desc.normalizedFlotCondition,
    filtCondition: desc.normalizedFiltCondition,
    cycloneCircuit: desc.marcyThreeCup,
    pipeSize,
    smatCode,
    partSpecs: getAtomicPartSpecs(ctx.codigo || ctx.pieza || state.atomicCode || desc.canonicalRole, pipeSize),
    budgetCategory: resolveInternalBudgetCategory({ circuit, role_id: desc.canonicalRole, smat_code: smatCode }),
    drawers: {
      dispatchOpen: Boolean(ctx.mina || state.step3Open),
    },
  };
}

/**
 * Inicializa la consola Task-First de Checkout B2B en `/cotizar/` y `/en/quote/`.
 */
export function initQuoteWizardController() {
  if (typeof document === 'undefined') return null;
  const container = document.getElementById('rfq');
  if (!container) return null;

  const win = typeof window !== 'undefined' ? window : null;
  const pathname = win?.location?.pathname || '/cotizar/';
  const jrpMode = getDomainRouteMode('jrp', pathname);
  const erpMode = getDomainRouteMode('erpExport', pathname);
  if (jrpMode !== 'interactive' && erpMode !== 'interactive') return null;

  const legacyQuery = win?.location?.search ? normalizeLegacyCheckoutQuery(win.location.search) : null;
  if (win?.location?.search) hydrateRfqSessionFromUrl(win.location.search);
  const nowDateIso = new Date().toISOString().slice(0, 10);
  const liveDateEl = document.getElementById('live-date');
  if (liveDateEl) liveDateEl.textContent = nowDateIso;
  const sessionSnapshot = loadRfqSession();
  const isEs = (document.documentElement?.lang || container.getAttribute('data-lang') || 'es').toLowerCase() !== 'en';
  const dom = collectWizardDomRefs(document);
  const state = {
    isEs,
    isOpex: true,
    currentCircuit: sessionSnapshot.plantContext?.activeCircuit || legacyQuery?.circuit || 'bombeo',
    urlCtx: win?.location?.search ? parseUrlContextParams(win.location.search) : {},
    hasTrayItems: Array.isArray(sessionSnapshot.items) && sessionSnapshot.items.length > 0,
    sessionKey: RFQ_SESSION_STORAGE_KEY,
    sessionEvent: RFQ_SESSION_UPDATE_EVENT,
  };

  const actions = {
    updateDossier: () => projectLiveDossierSummary({ doc: document, dom, state }),
    switchTab: (tab) => switchDossierTabView(tab, dom),
  };

  bindAllWizardEventListeners({ doc: document, win, dom, state, actions });
  bindVendorPassportDownloadButtons(document, isEs ? 'es' : 'en');
  initCoreTradeInWidgets(document, isEs ? 'es' : 'en');
  initMiningPresetTelemetryBridge(document);
  initRequisitionCartDispatcher(document);

  const toggleEl = (/** @type {Element|null} */ el, /** @type {boolean} */ visible) => {
    if (!el) return;
    el.classList.toggle('hidden', !visible);
    visible ? el.removeAttribute('hidden') : el.setAttribute('hidden', '');
  };
  const laneSelectEl = /** @type {HTMLSelectElement | null} */ (document.getElementById('qw-lane-select'));
  const cartHostEl = document.getElementById('qw-cart-items-host');
  const cartListEl = document.getElementById('qw-cart-items-list');
  const trayClearBtn = document.getElementById('tray-clear-btn');
  if (trayClearBtn && trayClearBtn.dataset.bound !== '1') {
    trayClearBtn.dataset.bound = '1';
    trayClearBtn.addEventListener('click', () => clearTray());
  }
  const syncFabricacionTerms = () => {
    const { items = [] } = getTrayState();
    const sess = loadRfqSession();
    const params = win?.location?.search ? new URLSearchParams(win.location.search) : null;
    const isPrivateQuery = params?.get('privateList') === '1' || Boolean(params?.get('private_code')) || document.getElementById('stage-diagnostic')?.getAttribute('data-private-mode') === '1';
    let rawLane = params?.get('lane') || '';
    if (rawLane) { try { win?.sessionStorage?.setItem(CHECKOUT_LANE_STORAGE_KEY, normalizeCheckoutLane(rawLane, isEs ? 'es' : 'en')); } catch (_e) { } }
    else { try { rawLane = win?.sessionStorage?.getItem(CHECKOUT_LANE_STORAGE_KEY) || ''; } catch (_e) { rawLane = ''; } }
    const view = deriveCheckoutViewState({ items, privatePartList: sess.privatePartList || [], lane: rawLane, lang: isEs ? 'es' : 'en', allowDirectPrivate: isPrivateQuery });
    const emptyState = resolveEmptyRequisitionViewState((view.hasPrivateLines || isPrivateQuery) ? { items: [...items, { id: 'PRIVATE_LIST' }] } : { items }, isEs ? 'es' : 'en', false);
    const hasAny = view.hasAny && emptyState.allowNextStep;
    const splitEl = document.querySelector('.workbench-split');
    splitEl?.setAttribute('data-wb-has-items', hasAny ? '1' : '0');
    splitEl?.setAttribute('data-checkout-mode', view.mode);
    splitEl?.setAttribute('data-checkout-lane', view.selectedLane);
    if (cartListEl) {
      renderCartLineItems(cartListEl, items, {
        lang: isEs ? 'es' : 'en',
        mode: 'checkout',
        onDelta: (lineKey, nextQty) => updateTrayItemQty(lineKey, nextQty),
        onRemove: (lineKey) => removeTrayItem(lineKey),
      });
    }
    toggleEl(cartHostEl, Array.isArray(items) && items.length > 0 && !isPrivateQuery);
    toggleEl(document.getElementById('qw-empty-state-card'), view.showEmptyRecovery && !isPrivateQuery);
    if (laneSelectEl) laneSelectEl.value = view.selectedLane;
    toggleEl(document.getElementById('stage-specs-contact'), true);
    toggleEl(document.getElementById('stage-3'), true);
    toggleEl(document.getElementById('qw-dossier-disclosure'), true);
    toggleEl(document.querySelector('.workbench-header-photo'), emptyState.showHeaderThumb);
    toggleEl(document.querySelector('#cmu-summary-strip, [data-cmu-strip]'), false);
    toggleEl(document.getElementById('wb-fab-advance-wrap'), Array.isArray(items) && items.some((it) => isMadeToOrderRegime(it)));
    const massBadgeEl = document.getElementById('qw-summary-mass-freight');
    if (massBadgeEl) massBadgeEl.textContent = formatMassFreightStatusText(items, { isEs, mode: 'checkout' });
  };
  if (laneSelectEl && laneSelectEl.dataset.laneBound !== '1') {
    laneSelectEl.dataset.laneBound = '1';
    laneSelectEl.addEventListener('change', () => {
      try { win?.sessionStorage?.setItem(CHECKOUT_LANE_STORAGE_KEY, normalizeCheckoutLane(laneSelectEl.value, isEs ? 'es' : 'en')); } catch (_e) { }
      syncFabricacionTerms();
    });
  }
  syncFabricacionTerms();
  win?.addEventListener('smat:tray-updated', syncFabricacionTerms);
  win?.addEventListener(RFQ_SESSION_UPDATE_EVENT, syncFabricacionTerms);
  return actions.updateDossier();
}
