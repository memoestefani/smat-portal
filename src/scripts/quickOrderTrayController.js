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
  addTrayItem,
  removeTrayItem,
  updateTrayItemQty,
  clearTray,
  encodeReorderUrlQuery,
  hydrateTrayFromReorderQuery,
  buildCmuPrioritySubjectLine,
  evaluateBearingCartridgeCoreTradeIn,
  syncTrayToWorkbenchStateLens,
  SMAT_TRAY_UPDATE_EVENT,
} from './requisitionTrayBus.js';
import { formatCheckoutLaneHuman } from './i18nDomainLabels.js';
import { hydrateRfqSessionFromUrl } from './rfqSessionStore.js';
import { normalizeUnitWeightKg, summarizeCartMassAndFreight } from './cartLineResolver.js';

export function initQuickOrderTray() {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('smat-quick-order-tray');
  if (!root || root.getAttribute('data-qtray-bound') === '1') return;
  root.setAttribute('data-qtray-bound', '1');

  if (typeof window !== 'undefined' && window.location) {
    if (window.location.search.includes('rfq_v3=')) hydrateRfqSessionFromUrl(window.location.search);
    else if (window.location.search.includes('tray=')) hydrateTrayFromReorderQuery(window.location.search);
  }

  /** @type {'es' | 'en'} */
  const lang = root.getAttribute('data-lang') === 'en' ? 'en' : 'es';
  const isEs = lang === 'es';
  const closeBtn = document.getElementById('smat-qtray-close');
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
  let selectedLane = 'CAJA_CHICA_CFDI40';
  try {
    const savedLane = window.sessionStorage?.getItem('smat_checkout_lane_v1');
    if (savedLane === 'OC_SAP' || savedLane === 'CAJA_CHICA_CFDI40') selectedLane = savedLane;
  } catch (_e) { }
  root.querySelectorAll('[data-qtray-lane]').forEach((b) => {
    b.classList.toggle('is-active', b.getAttribute('data-qtray-lane') === selectedLane);
  });

  /** @param {boolean} isHidden */
  function setDrawerHidden(isHidden) {
    if (!drawer) return;
    drawer.classList.toggle('hidden', isHidden);
    if (isHidden) {
      drawer.setAttribute('hidden', '');
      if (typeof drawer.close === 'function' && drawer.open) drawer.close();
    } else {
      drawer.removeAttribute('hidden');
      if (typeof drawer.showModal === 'function' && !drawer.open) drawer.showModal();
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

  function renderTray() {
    const state = getTrayState();
    const totalQty = state.items.reduce((/** @type {number} */ acc, /** @type {any} */ it) => acc + (Number(it.qty) || 1), 0);
    if (countEl) countEl.textContent = String(totalQty);
    const headerCountEl = document.getElementById('header-qtray-count');
    if (headerCountEl) headerCountEl.textContent = String(totalQty);

    const massSummary = summarizeCartMassAndFreight(state.items);
    if (priorityBadgeEl) {
      if (!state.items.length) {
        priorityBadgeEl.textContent = isEs ? 'Compra directa CFDI 4.0 o OC SAP' : 'CFDI 4.0 Direct or SAP PO';
      } else if (massSummary.showExpressFreightBadge) {
        priorityBadgeEl.textContent = isEs
          ? `Paquetería express elegible · ${massSummary.totalKnownMassKg} kg est.`
          : `Express parcel eligible · ${massSummary.totalKnownMassKg} kg est.`;
      } else if (massSummary.hasUnknownMass) {
        priorityBadgeEl.textContent = isEs
          ? 'Flete y peso total a confirmar en cotización'
          : 'Freight & total weight confirmed on quote';
      } else {
        priorityBadgeEl.textContent = isEs
          ? `Tarima / carga consolidada · ${massSummary.totalKnownMassKg} kg`
          : `Pallet / consolidated freight · ${massSummary.totalKnownMassKg} kg`;
      }
    }

    const hasCoreSku = state.items.some(
      (/** @type {any} */ i) => String(i.id || '').includes('005M') || String(i.id || '').includes('RODAMIENTOS')
    );
    if (coreWrap) {
      coreWrap.classList.toggle('hidden', !hasCoreSku);
      coreWrap.hidden = !hasCoreSku;
    }
    const hasMtoSku = state.items.some(
      (/** @type {any} */ i) =>
        i.stockRegime === 'se_fabrica' ||
        i.stockRegime === 'se_pide' ||
        String(i.id || '').includes('FILT') ||
        String(i.id || '').includes('FLOT')
    );
    if (g5Wrap) {
      g5Wrap.classList.toggle('hidden', !hasMtoSku);
      g5Wrap.hidden = !hasMtoSku;
    }

    const tradeIn = evaluateBearingCartridgeCoreTradeIn(state, coreToggle ? coreToggle.checked : state.coreReturnEnabled);
    if (coreToggle) coreToggle.checked = Boolean(tradeIn.coreReturnEnabled);

    if (itemsEl) {
      if (!state.items.length) {
        itemsEl.innerHTML = `<li class="smat-qtray-empty-item">${
          isEs ? 'Tu bandeja está vacía. Agrega refacciones desde el catálogo.' : 'Your quote tray is empty. Add spares from the catalog.'
        }</li>`;
      } else {
        itemsEl.innerHTML = state.items
          .map((/** @type {any} */ item) => {
            const lineKey = item.lineKey || item.id;
            const variantBits = [item.size, item.material && item.material !== 'STD' ? item.material : '']
              .filter(Boolean)
              .join(' · ');
            const weightLabel =
              item.unitWeightKg !== null && item.unitWeightKg !== undefined
                ? `${item.unitWeightKg} kg c/u`
                : isEs
                  ? 'Peso a confirmar'
                  : 'Weight TBD';
            const regimeTag =
              item.stockRegime === 'ingenieria_proyecto' || item.stockRegime === 'se_fabrica' || item.stockRegime === 'se_pide'
                ? isEs
                  ? 'Ingeniería y fabricación'
                  : 'Engineering & fabrication'
                : isEs
                  ? 'Cotización directa'
                  : 'Direct quote';
            return `
            <li class="smat-qtray-item-row" data-qtray-line-key="${lineKey}">
              <div>
                <div class="smat-qtray-item-code">${item.id} × ${item.qty}</div>
                <div class="smat-qtray-item-name">${isEs ? item.nameEs : item.nameEn}</div>
                ${variantBits ? `<div class="smat-qtray-item-variant">${variantBits} · ${weightLabel}</div>` : `<div class="smat-qtray-item-variant">${weightLabel}</div>`}
                <div class="smat-qtray-priority">${regimeTag}</div>
              </div>
              <div class="smat-qtray-item-controls">
                <button type="button" data-qtray-qty-delta="-1" data-qtray-item-id="${lineKey}" data-qtray-current-qty="${item.qty}" class="smat-qtray-qty-btn" aria-label="${isEs ? 'Disminuir' : 'Decrease'}">−</button>
                <button type="button" data-qtray-qty-delta="1" data-qtray-item-id="${lineKey}" data-qtray-current-qty="${item.qty}" class="smat-qtray-qty-btn" aria-label="${isEs ? 'Aumentar' : 'Increase'}">+</button>
                <button type="button" data-qtray-remove="${lineKey}" class="smat-qtray-remove-btn" aria-label="${isEs ? 'Eliminar' : 'Remove'}">×</button>
              </div>
            </li>`;
          })
          .join('');

        itemsEl.querySelectorAll('[data-qtray-qty-delta]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const targetKey = btn.getAttribute('data-qtray-item-id') || '';
            const delta = Number(btn.getAttribute('data-qtray-qty-delta') || 0);
            const curr = Number(btn.getAttribute('data-qtray-current-qty') || 1);
            updateTrayItemQty(targetKey, Math.max(0, curr + delta));
            renderTray();
          });
        });
        itemsEl.querySelectorAll('[data-qtray-remove]').forEach((btn) => {
          btn.addEventListener('click', () => {
            removeTrayItem(btn.getAttribute('data-qtray-remove') || '');
            renderTray();
          });
        });
      }
    }

    if (waLink) {
      const subject = buildCmuPrioritySubjectLine(state, { cvPct: 48 });
      const summary = state.items
        .map((/** @type {any} */ i) => {
          const sz = i.size ? ` ${i.size}` : '';
          return `${i.id}${sz} (x${i.qty} ${i.material})`;
        })
        .join(', ');
      const msg = `[SMAT-DGO] ${subject} | ${formatCheckoutLaneHuman(selectedLane, lang)} | ${summary || 'Consulta directa'}`;
      waLink.href = `https://wa.me/526183670664?text=${encodeURIComponent(msg)}`;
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
    const updated = saveTrayState({ ...getTrayState(), coreReturnEnabled: Boolean(coreToggle.checked) });
    syncTrayToWorkbenchStateLens(updated);
    renderTray();
  });
  g5Toggle?.addEventListener('change', renderTray);
  closeBtn?.addEventListener('click', () => setDrawerHidden(true));
  root.querySelectorAll('[data-qtray-lane]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedLane = btn.getAttribute('data-qtray-lane') === 'OC_SAP' ? 'OC_SAP' : 'CAJA_CHICA_CFDI40';
      try {
        window.sessionStorage?.setItem('smat_checkout_lane_v1', selectedLane);
      } catch (_e) { }
      root.querySelectorAll('[data-qtray-lane]').forEach((b) => b.classList.toggle('is-active', b === btn));
      window.dispatchEvent(new CustomEvent(SMAT_TRAY_UPDATE_EVENT));
      renderTray();
    });
  });

  document.querySelectorAll('[data-quick-tray-add]').forEach((btn) => {
    if (btn.getAttribute('data-qtray-btn-bound') === '1') return;
    btn.setAttribute('data-qtray-btn-bound', '1');
    btn.addEventListener('click', () => {
      const skuId = btn.getAttribute('data-quick-tray-add') || '';
      if (!skuId) return;
      const title = btn.getAttribute('data-sku-title') || skuId;
      const code = btn.getAttribute('data-sku-code') || skuId;
      const material = btn.getAttribute('data-sku-material') || 'A05';
      const size = btn.getAttribute('data-sku-size') || '';
      const variantId = btn.getAttribute('data-variant-id') || '';
      const stockRegime = btn.getAttribute('data-sku-regime') || 'cotizacion_directa';
      const unitWeightKg = normalizeUnitWeightKg(btn.getAttribute('data-sku-mass'));
      const qty = Math.max(1, Number(btn.getAttribute('data-sku-qty') || 1));
      addTrayItem({ id: skuId, skuId, variantId, size, atomicCode: code, nameEs: title, nameEn: title, material, unitWeightKg, qty, stockRegime });
      setDrawerHidden(false);
      renderTray();
    });
  });

  window.addEventListener(SMAT_TRAY_UPDATE_EVENT, renderTray);
  renderTray();
}
