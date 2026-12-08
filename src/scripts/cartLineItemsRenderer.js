// @ts-check
/**
 * cartLineItemsRenderer.js
 * ---------------------------------------------------------------------------
 * Renderizador único compartido de partidas (`QuickOrderTray` + `QuoteWizard` `#qw-cart-items-host`).
 * Indexado por `lineKey = SKU::size::material`, con masa nullable ("Peso a confirmar"),
 * stepper >= 48x48 px (`data-tray-qty-delta`) y cero metadatos sintéticos (`Cr27`, `cvPct: 52`, `SLA <= X min`).
 */

import { formatAvailabilityBadgeHuman, SMAT_CART_LABELS } from './i18nDomainLabels.js';
import { getQuickProductsCatalog } from './quickProductsCatalog.js';

const CATALOG_THUMB_MAP = new Map(
  getQuickProductsCatalog().map((sku) => [
    String(sku.id || '').trim().toUpperCase(),
    String(sku.photo_webp || `/images/productos/${sku.slug_es}.webp`),
  ])
);

/**
 * Escapa texto para inserción segura en HTML.
 * @param {unknown} raw
 * @returns {string}
 */
function esc(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildLineThumbHtml(sku, title) {
  const thumbSrc = CATALOG_THUMB_MAP.get(String(sku || '').trim().toUpperCase()) || '';
  if (thumbSrc) {
    return `<img src="${esc(thumbSrc)}" alt="${esc(title)}" width="48" height="48" loading="lazy" decoding="async" class="smat-cart-line-thumb" />`;
  }
  return `<svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5" class="smat-cart-line-thumb smat-cart-line-thumb--svg" aria-hidden="true"><rect x="6" y="6" width="36" height="36" rx="6" fill="#f8fafc" stroke="#cbd5e1"/><path d="M15 20h18M15 28h12" stroke="#0c4a6e"/></svg>`;
}

/**
 * Renderiza partidas de carrito/requisición dentro de un contenedor (`<ul>` o `<div>`) y conecta controles por `lineKey`.
 * @param {HTMLElement | null} container
 * @param {Array<Record<string, any>>} items
 * @param {{
 *   lang?: 'es' | 'en',
 *   mode?: 'drawer' | 'checkout',
 *   onDelta?: (lineKey: string, nextQty: number) => void,
 *   onRemove?: (lineKey: string) => void
 * }} [options={}]
 */
export function renderCartLineItems(container, items = [], options = {}) {
  if (!container) return;
  const lang = options.lang === 'en' ? 'en' : 'es';
  const isEs = lang === 'es';
  const mode = options.mode === 'checkout' ? 'checkout' : 'drawer';
  const list = Array.isArray(items) ? items : [];
  const cartLabels = isEs ? SMAT_CART_LABELS.es : SMAT_CART_LABELS.en;

  if (!list.length) {
    const emptyMsg = mode === 'checkout'
      ? (isEs ? 'Sin refacciones agregadas todavía.' : 'No parts added yet.')
      : cartLabels.emptyPrompt;
    container.innerHTML = `<li class="smat-qtray-empty-item">${esc(emptyMsg)}</li>`;
    return;
  }

  container.innerHTML = list
    .map((item) => {
      const lineKey = String(item.lineKey || item.id || item.skuId || '').trim();
      const sku = String(item.skuId || item.id || '').trim();
      const title = isEs ? (item.nameEs || sku) : (item.nameEn || item.nameEs || sku);
      const sizeStr = item.size && String(item.size).trim() ? String(item.size).trim() : '';
      const matStr = item.material && String(item.material).trim() && item.material !== 'STD'
        ? String(item.material).trim()
        : '';
      const hasMass = item.unitWeightKg !== null && item.unitWeightKg !== undefined && Number(item.unitWeightKg) > 0;
      const weightLabel = hasMass
        ? `${item.unitWeightKg} kg c/u`
        : (isEs ? 'Peso a confirmar' : 'Weight TBD');
      const specMeta = [sku, sizeStr, matStr, weightLabel].filter(Boolean).join(' · ');
      const regimeTag = formatAvailabilityBadgeHuman(item.supplyRegime || item.stockRegime, lang).label;
      const qty = Math.max(1, Number(item.qty || 1));

      return `
        <li class="smat-qtray-item-row" data-checkout-item-row="1" data-qtray-line-key="${esc(lineKey)}">
          <div class="smat-qtray-item-top">
            ${buildLineThumbHtml(sku, title)}
            <div class="smat-cart-line-info">
              <div class="smat-qtray-item-name">${esc(title)}</div>
              <div class="smat-qtray-item-variant">${esc(specMeta)}</div>
            </div>
            <button
              type="button"
              data-qtray-remove="${esc(lineKey)}"
              class="smat-qtray-remove-btn smat-qtray-qty-btn"
              aria-label="${isEs ? 'Eliminar partida' : 'Remove item'}"
            >×</button>
          </div>
          <div class="smat-qtray-item-bottom">
            <div class="smat-qtray-item-controls">
              <button
                type="button"
                data-tray-qty-delta="-1"
                data-qtray-qty-delta="-1"
                data-tray-item-id="${esc(lineKey)}"
                data-qtray-current-qty="${qty}"
                class="smat-qtray-qty-btn"
                aria-label="${isEs ? 'Disminuir cantidad' : 'Decrease quantity'}"
              >−</button>
              <span class="smat-cart-qty-readout" aria-live="polite">${qty}</span>
              <button
                type="button"
                data-tray-qty-delta="1"
                data-qtray-qty-delta="1"
                data-tray-item-id="${esc(lineKey)}"
                data-qtray-current-qty="${qty}"
                class="smat-qtray-qty-btn"
                aria-label="${isEs ? 'Aumentar cantidad' : 'Increase quantity'}"
              >+</button>
            </div>
            <div class="smat-qtray-priority">${esc(regimeTag)}</div>
          </div>
        </li>`;
    })
    .join('');

  container.querySelectorAll('[data-tray-qty-delta]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetKey = btn.getAttribute('data-tray-item-id') || '';
      const delta = Number(btn.getAttribute('data-tray-qty-delta') || 0);
      const curr = Number(btn.getAttribute('data-qtray-current-qty') || 1);
      if (typeof options.onDelta === 'function') {
        options.onDelta(targetKey, Math.max(0, curr + delta));
      }
    });
  });

  container.querySelectorAll('[data-qtray-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetKey = btn.getAttribute('data-qtray-remove') || '';
      if (typeof options.onRemove === 'function') {
        options.onRemove(targetKey);
      }
    });
  });
}
