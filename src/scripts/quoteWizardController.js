// @ts-check
/**
 * quoteWizardController.js
 * ---------------------------------------------------------------------------
 * Fachada Task-First de Checkout B2B para `/cotizar/` y `/en/quote/` (`D07-V25`).
 * Reemplaza LiveEngineeringDossier por el resumen ligero `CheckoutOrderSummary`
 * e hidrata `?distrito=` y convivencia aditiva Carrito + Lista Privada.
 */

import {
  addTrayItem,
  clearRfqSession,
  clearTray,
  getTrayState,
  removeTrayItem,
  updateTrayItemQty,
  RFQ_SESSION_STORAGE_KEY,
  RFQ_SESSION_UPDATE_EVENT,
  generateDeterministicFolio,
  hydrateRfqSessionFromUrl,
  loadRfqSession,
  resolveEmptyRequisitionViewState,
  saveRfqSession,
} from './requisitionCartCore.js';
import { renderCartLineItems } from './cartLineItemsRenderer.js';
import { initRequisitionCartDispatcher } from './requisitionCartDispatcher.js';
import {
  classifyFreightBand,
  formatMassFreightStatusText,
  isMadeToOrderRegime,
  normalizeCheckoutLane,
  resolveCatalogMassKg,
  summarizeCartMassAndFreight,
} from './cartLineResolver.js';
import { getQuickProductBySlugOrAlias } from './quickProductsCatalog.js';
import { formatCheckoutLaneHuman } from './i18nDomainLabels.js';
import { getDomainRouteMode } from './domainDomBinder.js';
import { bindVendorPassportDownloadButtons, initCoreTradeInWidgets } from './vendorPassportAndTradeInController.js';
import { bindAllWizardEventListeners, collectWizardDomRefs } from './wizardEventBindings.js';
import { bindCompanyDatalistAndLeadGate, initMiningPresetTelemetryBridge } from './wizardMiningAndCodeDecoder.js';
export { bindCompanyDatalistAndLeadGate, buildLeadGateFeedback, matchMiningUnitFromCatalog } from './wizardMiningAndCodeDecoder.js';
import { normalizeLegacyCheckoutQuery, parseUrlContextParams } from './urlContextAndPartCodeParser.js';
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
 * Proyecta únicamente el resumen ligero en `CheckoutOrderSummary.astro` (sin dossier pesado).
 * @param {{ doc: Document, isEs: boolean, lane: string }} opts
 */
function projectCheckoutOrderSummary({ doc, isEs, lane }) {
  if (!doc) return null;
  const sess = loadRfqSession();
  const items = Array.isArray(sess?.items) ? sess.items : [];
  const priv = Array.isArray(sess?.privatePartList) ? sess.privatePartList : [];
  const hasOrderData = items.length > 0 || priv.length > 0;

  const folioEl = doc.getElementById('live-folio');
  if (folioEl) {
    folioEl.textContent = hasOrderData
      ? generateDeterministicFolio({ items, privatePartList: priv, contact: sess.contact })
      : (isEs ? 'Por asignar al agregar partida' : 'Assigned upon adding items');
  }

  const countEl = doc.getElementById('checkout-summary-count');
  if (countEl) {
    const total = items.length + priv.length;
    if (total === 0) {
      countEl.textContent = isEs ? 'Sin partidas agregadas' : 'No items added yet';
    } else {
      countEl.textContent = isEs
        ? `${total} partida(s) (${items.length} en catálogo, ${priv.length} en lista)`
        : `${total} item(s) (${items.length} catalog, ${priv.length} list)`;
    }
  }

  const laneEl = doc.getElementById('checkout-summary-lane');
  if (laneEl) {
    laneEl.textContent = formatCheckoutLaneHuman(lane, isEs ? 'es' : 'en');
  }

  const termsEl = doc.getElementById('checkout-summary-terms');
  if (termsEl) {
    const hasMto = items.some((it) => isMadeToOrderRegime(it));
    const hasTradeIn = items.some((it) => it?.tradeInMode === 'exchange');
    if (hasMto) {
      termsEl.textContent = isEs ? '50% anticipo fundición / 50% embarque' : '50% casting advance / 50% ship';
    } else if (hasTradeIn) {
      termsEl.textContent = isEs ? 'Intercambio casco GGG40 (-22%) aplicable' : 'GGG40 Core Exchange (-22%) eligible';
    } else {
      termsEl.textContent = isEs ? 'Especificación técnica verificada en Durango' : 'Durango technical specification verification';
    }
  }

  const massEl = doc.getElementById('qw-summary-mass-freight');
  if (massEl) {
    const massStats = summarizeCartMassAndFreight(items);
    const band = classifyFreightBand(massStats.totalKnownMassKg, massStats.hasUnknownMass);
    if (massEl.dataset) massEl.dataset.freightBand = band;
    massEl.textContent = formatMassFreightStatusText(items, { isEs, mode: 'checkout' });
  }

  const submitBtn = /** @type {HTMLButtonElement | null} */ (doc.getElementById('cos-primary-submit-btn'));
  const pendingSizeCount = items.filter((it) => Boolean(it?.sizeConfirmationRequired) && !String(it?.size || '').trim()).length;
  if (submitBtn) {
    const blocked = !hasOrderData || pendingSizeCount > 0;
    submitBtn.disabled = blocked;
    submitBtn.setAttribute('aria-disabled', blocked ? 'true' : 'false');
    const outboxMsg = doc.getElementById('wb-outbox-status-msg');
    if (outboxMsg) {
      if (pendingSizeCount > 0) {
        outboxMsg.textContent = isEs
          ? `Confirma medida en ${pendingSizeCount} partida(s) antes de enviar.`
          : `Confirm pending size on ${pendingSizeCount} line item(s) before submitting.`;
      } else if (!hasOrderData) {
        outboxMsg.textContent = isEs
          ? 'Agrega partidas arriba o pega tu lista para activar envío.'
          : 'Add spares or paste your list above to enable submission.';
      } else {
        outboxMsg.textContent = '';
      }
    }
  }

  return { itemsCount: items.length, privateCount: priv.length, folio: folioEl?.textContent || '', pendingSizeCount };
}

/**
 * Renderiza selectores inline de medida en líneas marcadas `sizeConfirmationRequired` antes de envío (`SLICE-MA99-A15`).
 * @param {HTMLElement | null} cartListEl
 * @param {Array<Record<string, any>>} items
 * @param {boolean} isEs
 */
function attachInlineSizeSelectors(cartListEl, items, isEs) {
  if (!cartListEl || typeof document === 'undefined') return;
  for (const item of items) {
    if (!item?.sizeConfirmationRequired || String(item?.size || '').trim()) continue;
    const rowEl = cartListEl.querySelector(`[data-qtray-line-key="${item.lineKey}"]`);
    const infoEl = rowEl?.querySelector('.smat-cart-line-info');
    if (!infoEl) continue;
    const skuObj = /** @type {Record<string, any> | null} */ (getQuickProductBySlugOrAlias(item.skuId));
    const sizes = Array.isArray(skuObj?.variant_matrix?.sizes) ? skuObj.variant_matrix.sizes : [];
    if (!sizes.length) continue;

    const wrap = document.createElement('div');
    wrap.className = 'qw-inline-size-confirm';
    const sel = document.createElement('select');
    sel.className = 'wb-select font-mono-tech qw-inline-size-select';
    sel.setAttribute('data-qw-confirm-size', String(item.lineKey));
    sel.setAttribute('aria-label', isEs ? `Confirmar medida para ${item.skuId}` : `Confirm size for ${item.skuId}`);

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = isEs ? 'Elegir medida...' : 'Select size...';
    sel.appendChild(placeholder);
    for (const sz of sizes) {
      const opt = document.createElement('option');
      opt.value = String(sz);
      opt.textContent = String(sz);
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => {
      const chosen = String(sel.value || '').trim();
      if (!chosen) return;
      const massKg = resolveCatalogMassKg(null, skuObj, chosen);
      removeTrayItem(String(item.lineKey));
      addTrayItem({
        ...item,
        size: chosen,
        sizeConfirmationRequired: false,
        unitWeightKg: massKg,
      });
    });
    wrap.appendChild(sel);
    infoEl.appendChild(wrap);
  }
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

  const searchParams = win?.location?.search ? new URLSearchParams(win.location.search) : null;
  const districtParam = String(searchParams?.get('distrito') || '').trim();
  if (districtParam) {
    const erpDestEl = /** @type {HTMLInputElement | null} */ (document.getElementById('wb-erp-destination'));
    if (erpDestEl && (!erpDestEl.value || erpDestEl.value === 'Durango')) {
      erpDestEl.value = districtParam;
    }
    const currSess = loadRfqSession();
    saveRfqSession({
      ...currSess,
      contact: { ...(currSess.contact || {}), destination: districtParam },
      plantContext: { ...(currSess.plantContext || {}), destination: districtParam },
    });
  }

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

  const laneSelectEl = /** @type {HTMLSelectElement | null} */ (document.getElementById('qw-lane-select'));
  const syncSummary = () => {
    const currentLane = laneSelectEl?.value || normalizeCheckoutLane('', isEs ? 'es' : 'en');
    return projectCheckoutOrderSummary({ doc: document, isEs, lane: currentLane });
  };

  bindAllWizardEventListeners({ doc: document, win, dom, state, actions: { updateDossier: syncSummary } });
  bindVendorPassportDownloadButtons(document, isEs ? 'es' : 'en');
  initCoreTradeInWidgets(document, isEs ? 'es' : 'en');
  initMiningPresetTelemetryBridge(document);
  initRequisitionCartDispatcher(document);

  const toggleEl = (/** @type {Element|null} */ el, /** @type {boolean} */ visible) => {
    if (!el) return;
    el.classList.toggle('hidden', !visible);
    visible ? el.removeAttribute('hidden') : el.setAttribute('hidden', '');
  };
  const cartHostEl = document.getElementById('qw-cart-items-host');
  const cartListEl = document.getElementById('qw-cart-items-list');
  const trayClearBtn = document.getElementById('tray-clear-btn');
  if (trayClearBtn && trayClearBtn.dataset.bound !== '1') {
    trayClearBtn.dataset.bound = '1';
    trayClearBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      clearTray();
      clearRfqSession();
    });
  }

  const syncFabricacionTerms = () => {
    const { items = [] } = getTrayState();
    const sess = loadRfqSession();
    const params = win?.location?.search ? new URLSearchParams(win.location.search) : null;
    const isPrivateQuery = params?.get('privateList') === '1' || ['lista', 'list'].includes((params?.get('mode') || '').toLowerCase()) || Boolean(params?.get('private_code')) || document.getElementById('stage-diagnostic')?.getAttribute('data-private-mode') === '1';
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
      attachInlineSizeSelectors(cartListEl, items, isEs);
    }
    toggleEl(cartHostEl, Array.isArray(items) && items.length > 0);
    toggleEl(document.getElementById('qw-empty-state-card'), view.showEmptyRecovery && items.length === 0 && !isPrivateQuery);
    if (laneSelectEl) laneSelectEl.value = view.selectedLane;
    toggleEl(document.getElementById('stage-specs-contact'), true);
    toggleEl(document.getElementById('qw-dossier-disclosure'), true);
    toggleEl(document.getElementById('wb-fab-advance-wrap'), Array.isArray(items) && items.some((it) => isMadeToOrderRegime(it)));
    const massText = formatMassFreightStatusText(items, { isEs, mode: 'checkout' });
    const massBadgeEl = document.getElementById('qw-summary-mass-freight');
    if (massBadgeEl) massBadgeEl.textContent = massText;
    projectCheckoutOrderSummary({ doc: document, isEs, lane: view.selectedLane });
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
  bindCompanyDatalistAndLeadGate({ doc: document, lang: isEs ? 'es' : 'en' });
  return syncSummary();
}
