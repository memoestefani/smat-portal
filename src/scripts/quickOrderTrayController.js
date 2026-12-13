// @ts-check
/**
 * quickOrderTrayController.js
 * ---------------------------------------------------------------------------
 * Controlador UI del Drawer Rápido de Bandeja (`SLICE-V18A-11`).
 * Maneja variantes por `lineKey`, pesos honestos ("Peso a confirmar" cuando null),
 * supresión de flete express si hay pesos desconocidos y 2 CTAs claras sin botón de copiar liga.
 */

import {
  getTrayState,
  saveTrayState,
  removeTrayItem,
  updateTrayItemQty,
  clearTray,
  encodeReorderUrlQuery,
  hydrateTrayFromReorderQuery,
  SMAT_TRAY_UPDATE_EVENT,
  buildShareableRfqUrl,
  hydrateRfqSessionFromUrl,
  loadRfqSession,
  saveRfqSession,
} from './requisitionCartCore.js';
import { evaluateBearingCartridgeCoreTradeIn as evaluateBearingCartridgeCoreTradeInPure } from './requisitionPriorityAndJrpEngine.js';
import { formatCheckoutLaneHuman, SMAT_CART_LABELS } from './i18nDomainLabels.js';
import { renderCartLineItems } from './cartLineItemsRenderer.js';
import { initRequisitionCartDispatcher } from './requisitionCartDispatcher.js';

const evaluateBearingCartridgeCoreTradeIn = (trayState = null, override = null) => evaluateBearingCartridgeCoreTradeInPure(trayState || getTrayState(), override);
import {
  CHECKOUT_LANES,
  formatMassFreightStatusText,
  isMadeToOrderRegime,
  normalizeCheckoutLane,
} from './cartLineResolver.js';

export function initQuickOrderTray() {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('smat-quick-order-tray');
  if (!root || root.getAttribute('data-qtray-bound') === '1') return;
  root.setAttribute('data-qtray-bound', '1');

  if (typeof window !== 'undefined' && window.location) {
    if (window.location.search.includes('rfq_v4=') || window.location.search.includes('rfq_v3=')) hydrateRfqSessionFromUrl(window.location.search);
    else if (window.location.search.includes('tray=')) hydrateTrayFromReorderQuery(window.location.search);
  }

  /** @type {'es' | 'en'} */
  const lang = root.getAttribute('data-lang') === 'en' ? 'en' : 'es';
  const isEs = lang === 'es';
  const closeBtn = document.getElementById('smat-qtray-close');
  const continueBtn = document.getElementById('smat-qtray-continue-btn');
  const shareBtn = document.getElementById('smat-qtray-share-btn');
  const drawer = /** @type {HTMLDialogElement | null} */ (document.getElementById('smat-qtray-drawer'));
  const countEl = document.getElementById('smat-qtray-count');
  const priorityBadgeEl = document.getElementById('smat-qtray-priority-badge');
  const itemsEl = document.getElementById('smat-qtray-items');
  const waLink = /** @type {HTMLAnchorElement | null} */ (document.getElementById('smat-qtray-wa-link'));
  const pdfLink = /** @type {HTMLAnchorElement | null} */ (document.getElementById('smat-qtray-pdf-link'));
  const clearBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('smat-qtray-clear-btn'));
  const coreWrap = document.getElementById('smat-qtray-tradein-wrap');
  const coreToggle = /** @type {HTMLInputElement | null} */ (document.getElementById('smat-qtray-core-tradein'));
  const g5Wrap = document.getElementById('smat-qtray-g5-wrap');
  const g5Toggle = /** @type {HTMLInputElement | null} */ (document.getElementById('smat-qtray-g5-advance'));
  const cartLabels = isEs ? SMAT_CART_LABELS.es : SMAT_CART_LABELS.en;
  let selectedLane = normalizeCheckoutLane(isEs ? CHECKOUT_LANES.DIRECT_CFDI : CHECKOUT_LANES.EXPORT_USD, lang);
  try {
    const savedLane = window.sessionStorage?.getItem('smat_checkout_lane_v1');
    if (savedLane) selectedLane = normalizeCheckoutLane(savedLane, lang);
  } catch (_e) { }
  root.querySelectorAll('[data-qtray-lane]').forEach((b) => {
    const laneAttr = normalizeCheckoutLane(b.getAttribute('data-qtray-lane') || '', lang);
    b.classList.toggle('is-active', laneAttr === selectedLane);
  });

  /** @param {boolean} isHidden */
  function setDrawerHidden(isHidden) {
    if (!drawer) return;
    drawer.classList.toggle('hidden', isHidden);
    if (isHidden) {
      drawer.setAttribute('hidden', '');
      if (typeof drawer.close === 'function' && drawer.open) drawer.close();
      const triggerEl = document.getElementById('header-qtray-trigger');
      if (triggerEl && typeof triggerEl.focus === 'function') {
        try { triggerEl.focus({ preventScroll: true }); } catch { triggerEl.focus(); }
      }
    } else {
      drawer.removeAttribute('hidden');
      if (typeof drawer.showModal === 'function' && !drawer.open) drawer.showModal();
      const closeTarget = document.getElementById('smat-qtray-close');
      if (closeTarget && typeof closeTarget.focus === 'function') {
        try { closeTarget.focus({ preventScroll: true }); } catch { closeTarget.focus(); }
      }
    }
    document.getElementById('header-qtray-trigger')?.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
  }

  drawer?.addEventListener('close', () => setDrawerHidden(true));
  drawer?.addEventListener('click', (ev) => {
    if (ev.target === drawer) setDrawerHidden(true);
  });
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && drawer && (drawer.open || !drawer.hasAttribute('hidden'))) setDrawerHidden(true);
  });

  const defaultShareLabel = isEs ? 'Compartir enlace a Compras' : 'Share link to Purchasing';
  /** @type {ReturnType<typeof setTimeout> | null} */
  let shareResetTimer = null;

  function resetShareButtonLabel() {
    if (shareResetTimer) {
      clearTimeout(shareResetTimer);
      shareResetTimer = null;
    }
    if (shareBtn) shareBtn.textContent = defaultShareLabel;
  }

  function renderTray() {
    const state = getTrayState();
    const sess = loadRfqSession();
    const totalQty = state.items.reduce((/** @type {number} */ acc, /** @type {any} */ it) => acc + (Number(it.qty) || 1), 0);
    if (countEl) countEl.textContent = String(totalQty);
    const headerCountEl = document.getElementById('header-qtray-count');
    if (headerCountEl) headerCountEl.textContent = String(totalQty);

    if (priorityBadgeEl) {
      priorityBadgeEl.textContent = formatMassFreightStatusText(state.items, { isEs, mode: 'drawer' });
    }

    const hasCoreSku = state.items.some(
      (/** @type {any} */ i) => String(i.id || '').includes('005M') || String(i.id || '').includes('RODAMIENTOS')
    );
    if (coreWrap) {
      coreWrap.classList.toggle('hidden', !hasCoreSku);
      coreWrap.hidden = !hasCoreSku;
    }
    const hasMtoSku = state.items.some((/** @type {any} */ i) => isMadeToOrderRegime(i));
    if (g5Wrap) {
      g5Wrap.classList.toggle('hidden', !hasMtoSku);
      g5Wrap.hidden = !hasMtoSku;
    }
    if (g5Toggle) g5Toggle.checked = Boolean(sess.g5AdvanceConfirmed);

    const tradeIn = evaluateBearingCartridgeCoreTradeIn(state, coreToggle ? coreToggle.checked : state.coreReturnEnabled);
    if (coreToggle) coreToggle.checked = Boolean(tradeIn.coreReturnEnabled);

    const shareBtnEl = /** @type {HTMLButtonElement | null} */ (shareBtn);
    const hasShareable = state.items.length > 0 || (Array.isArray(sess.privatePartList) && sess.privatePartList.length > 0);
    if (shareBtnEl) {
      shareBtnEl.disabled = !hasShareable;
      shareBtnEl.setAttribute('aria-disabled', hasShareable ? 'false' : 'true');
      shareBtnEl.classList.toggle('hidden', !hasShareable);
      shareBtnEl.hidden = !hasShareable;
      resetShareButtonLabel();
    }

    if (itemsEl) {
      renderCartLineItems(itemsEl, state.items, {
        lang,
        mode: 'drawer',
        onDelta: (targetKey, nextQty) => {
          updateTrayItemQty(targetKey, nextQty);
          renderTray();
        },
        onRemove: (targetKey) => {
          removeTrayItem(targetKey);
          renderTray();
        },
      });
    }

    if (waLink) {
      const hasItems = state.items.length > 0;
      const summary = state.items
        .map((/** @type {any} */ i) => {
          const sz = i.size ? ` ${i.size}` : '';
          return `${i.id}${sz} (x${i.qty} ${i.material})`;
        })
        .join(', ');
      const header = isEs ? '[SMAT-DGO] Requisición B2B' : '[SMAT-DGO] B2B Requisition';
      const msg = `${header} | ${formatCheckoutLaneHuman(selectedLane, lang)} | ${summary || (isEs ? 'Consulta directa' : 'Direct inquiry')}`;
      waLink.href = `https://wa.me/526183670664?text=${encodeURIComponent(msg)}`;
      waLink.classList.toggle('hidden', !hasItems);
      waLink.hidden = !hasItems;
    }

    if (pdfLink) {
      const basePath = isEs ? '/cotizar/' : '/en/quote/';
      pdfLink.href = state.items.length
        ? `${basePath}${encodeReorderUrlQuery(state)}&lane=${encodeURIComponent(selectedLane)}#rfq`
        : `${basePath}#rfq`;
    }
    if (clearBtn) {
      const empty = state.items.length === 0;
      clearBtn.classList.toggle('hidden', empty);
      clearBtn.hidden = empty;
    }
  }

  clearBtn?.addEventListener('click', () => {
    clearTray();
    renderTray();
  });

  coreToggle?.addEventListener('change', () => {
    saveTrayState({ ...getTrayState(), coreReturnEnabled: Boolean(coreToggle.checked) });
    renderTray();
  });
  g5Toggle?.addEventListener('change', () => {
    saveRfqSession({ g5AdvanceConfirmed: Boolean(g5Toggle.checked) });
    renderTray();
  });
  closeBtn?.addEventListener('click', () => setDrawerHidden(true));
  continueBtn?.addEventListener('click', () => setDrawerHidden(true));
  shareBtn?.addEventListener('click', async () => {
    if (/** @type {HTMLButtonElement} */ (shareBtn).disabled) return;
    const shareUrl = buildShareableRfqUrl({ lang });
    try {
      await navigator.clipboard?.writeText(shareUrl);
      shareBtn.textContent = isEs ? 'Enlace copiado para Compras' : 'Link copied for Purchasing';
      if (shareResetTimer) clearTimeout(shareResetTimer);
      shareResetTimer = setTimeout(() => {
        if (shareBtn) shareBtn.textContent = defaultShareLabel;
        shareResetTimer = null;
      }, 2500);
    } catch (_e) {
      window.location.assign(shareUrl);
    }
  });
  root.querySelectorAll('[data-qtray-lane]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedLane = normalizeCheckoutLane(btn.getAttribute('data-qtray-lane') || '', lang);
      try {
        window.sessionStorage?.setItem('smat_checkout_lane_v1', selectedLane);
      } catch (_e) { }
      root.querySelectorAll('[data-qtray-lane]').forEach((b) => b.classList.toggle('is-active', b === btn));
      window.dispatchEvent(new CustomEvent(SMAT_TRAY_UPDATE_EVENT));
      renderTray();
    });
  });

  initRequisitionCartDispatcher(document);

  window.addEventListener(SMAT_TRAY_UPDATE_EVENT, renderTray);
  renderTray();
}
