// @ts-check
/**
 * quoteWizardController.js
 * ---------------------------------------------------------------------------
 * Fachada Task-First de Checkout B2B para `/cotizar/` y `/en/quote/` (`SLICE-V55-12`).
 * Desacoplada de calculadoras verticales e inline projectors obsoletos.
 */

import { getTrayState } from './requisitionTrayBus.js';
import { resolveEmptyRequisitionViewState } from './emptyRequisitionGate.js';
import {
  RFQ_SESSION_STORAGE_KEY,
  RFQ_SESSION_UPDATE_EVENT,
  hydrateRfqSessionFromUrl,
  loadRfqSession,
} from './rfqSessionStore.js';
import { getDomainRouteMode } from './schemaRuntimeBinder.js';
import { PIPE_SERIES_DIAMETER_MM } from './slurryEngine.js';
import {
  bindVendorPassportDownloadButtons,
  initCoreTradeInWidgets,
} from './vendorPassportAndTradeInController.js';
import { projectLiveDossierSummary, switchDossierTabView } from './wizardDossierProjector.js';
import { bindAllWizardEventListeners, collectWizardDomRefs } from './wizardEventBindings.js';
import { initMiningPresetTelemetryBridge } from './wizardMiningAndCodeDecoder.js';
import { resolveUrlContextDescriptor } from './wizardUrlAndPresetRouter.js';
import {
  generateSmatPartCode,
  getAtomicPartSpecs,
  parseUrlContextParams,
  resolveInternalBudgetCategory,
} from './workbenchBus.js';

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
    currentCircuit: sessionSnapshot.plantContext?.activeCircuit || 'bombeo',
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

  const syncFabricacionTerms = () => {
    const tray = getTrayState();
    const items = tray.items || [];
    const sess = loadRfqSession();
    const hasPrivateLines = Array.isArray(sess.privatePartList) && sess.privatePartList.length > 0;
    const effectiveTray = hasPrivateLines ? { items: [...items, { id: 'PRIVATE_LIST' }] } : { items };
    const emptyState = resolveEmptyRequisitionViewState(effectiveTray, isEs ? 'es' : 'en', false);
    const hasAny = emptyState.allowNextStep;
    document.querySelector('.workbench-split')?.setAttribute('data-wb-has-items', hasAny ? '1' : '0');
    document.querySelectorAll('[data-qw-step-tab="2"], [data-qw-step-tab="3"], [data-qw-next-step="2"]').forEach((el) => {
      const btn = /** @type {HTMLButtonElement} */ (el);
      btn.disabled = !hasAny;
      if (hasAny) btn.removeAttribute('aria-disabled');
      else btn.setAttribute('aria-disabled', 'true');
    });
    const dossierWrap = document.getElementById('qw-dossier-disclosure');
    if (dossierWrap) {
      dossierWrap.classList.toggle('hidden', !emptyState.showDossierBody);
      dossierWrap.hidden = !emptyState.showDossierBody;
    }
    const dossierTabs = document.querySelector('.dossier-tabs, [data-dossier-tabs]');
    if (dossierTabs instanceof HTMLElement) {
      dossierTabs.classList.toggle('hidden', !emptyState.showDossierTabs);
      dossierTabs.hidden = !emptyState.showDossierTabs;
    }
    const headerThumb = document.querySelector('.workbench-header-photo');
    if (headerThumb instanceof HTMLElement) {
      headerThumb.classList.toggle('hidden', !emptyState.showHeaderThumb);
      headerThumb.hidden = !emptyState.showHeaderThumb;
    }
    const cmuStrip = document.querySelector('#cmu-summary-strip, [data-cmu-strip]');
    if (cmuStrip instanceof HTMLElement) {
      cmuStrip.classList.toggle('hidden', !emptyState.showCmuStrip);
      cmuStrip.hidden = !emptyState.showCmuStrip;
    }
    const fabWrap = document.getElementById('wb-fab-advance-wrap');
    if (fabWrap) {
      const needsFab = hasFabricacionItem(items);
      fabWrap.classList.toggle('hidden', !needsFab);
      fabWrap.hidden = !needsFab;
    }
    const isDesktop = Boolean(win?.matchMedia?.('(min-width: 960px)')?.matches);
    if (isDesktop && hasAny) {
      ['stage-specs-contact', 'stage-3'].forEach((id) => {
        const panel = document.getElementById(id);
        if (!panel) return;
        panel.classList.remove('hidden');
        panel.removeAttribute('hidden');
      });
    }
    const step2TradeInWrap = document.getElementById('wb-step2-tradein-wrap');
    if (step2TradeInWrap) {
      const hasCoreSku = items.some((it) => String(it?.id || '').includes('005M') || String(it?.atomicCode || '').includes('DAM005'));
      step2TradeInWrap.classList.toggle('hidden', !hasCoreSku);
      step2TradeInWrap.hidden = !hasCoreSku;
    }
  };
  syncFabricacionTerms();
  win?.addEventListener('smat:tray-updated', syncFabricacionTerms);
  win?.addEventListener(RFQ_SESSION_UPDATE_EVENT, syncFabricacionTerms);

  return actions.updateDossier();
}

/**
 * Predicado puro: indica si alguna partida del carrito requiere fabricación bajo plano (`se_fabrica`).
 * @param {any[]} [items=[]]
 * @returns {boolean}
 */
function hasFabricacionItem(items = []) {
  return Array.isArray(items) && items.some((it) => it?.stockRegime === 'se_fabrica');
}
