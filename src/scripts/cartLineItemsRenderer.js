// @ts-check
/**
 * cartLineItemsRenderer.js
 * ---------------------------------------------------------------------------
 * Renderizador único compartido de partidas (`QuickOrderTray` + `QuoteWizard` `#qw-cart-items-host`).
 * Indexado por `lineKey = SKU::size::material`, con masa nullable ("Peso a confirmar"),
 * stepper >= 48x48 px (`data-tray-qty-delta`) y cero metadatos sintéticos (`Cr27`, `cvPct: 52`, `SLA <= X min`).
 */

import {
  formatAvailabilityBadgeHuman,
  formatPendingSizeLabel,
  formatVerifiedEquivalentBadge,
  SMAT_CART_LABELS,
} from './i18nDomainLabels.js';

/** @type {Record<string, string>} */
const SKU_PHOTO_WEBP_MAP = Object.freeze({
  'SMAT-PUMP-WETKIT-554': '/images/productos/lote-humedo-554-bomba-ah.webp',
  'SMAT-PUMP-IMP-AH': '/images/productos/impulsor-bomba-lodos-serie-ah.webp',
  'SMAT-PUMP-LINERS-AH': '/images/productos/lainas-succion-y-platos-ah.webp',
  'SMAT-PUMP-EXPELLER-KIT': '/images/productos/kit-sellado-seco-expeller-ah.webp',
  'SMAT-PUMP-BRG-005M': '/images/productos/cartucho-rodamientos-005m.webp',
  'SMAT-COUPLED-PUMP-CYC': '/images/productos/paquete-casado-bomba-hidrociclon.webp',
  'SMAT-CYC-D6-D20': '/images/productos/hidrociclon-completo-y-boquillas-d6-d20.webp',
  'SMAT-SCR-TH48-30': '/images/productos/mallas-finas-uretano-th48-30.webp',
  'SMAT-SCR-MOD-1X1': '/images/productos/modulos-poliuretano-1x1-pin-camisa.webp',
  'SMAT-FILT-CLOTH-PLATE': '/images/productos/lonas-y-placas-filtro-prensa-16bar.webp',
  'SMAT-FILT-SHIFTER-CHAIN': '/images/productos/mecanismo-plate-shifter-y-cadenas.webp',
  'SMAT-FLOT-MECH-18SP': '/images/productos/mecanismo-suspendido-flotacion-18sp.webp',
  'SMAT-LAB-MARCY-1000': '/images/productos/balanza-marcy.webp',
  'SMAT-LAB-VASO-1000': '/images/productos/vaso-balanza-marcy-1000ml.webp',
  'SMAT-LAB-TAMIZ-E11': '/images/productos/tamices-certificados-astm-e11.webp',
  'SMAT-LAB-ROTAP-MECH': '/images/productos/tamizador-mecanico-laboratorio.webp',
  'SMAT-LAB-PLATO-TENT': '/images/productos/plato-tentadura-metalurgico.webp',
  'SMAT-LAB-PULV-DISC': '/images/productos/pulverizador-discos-laboratorio.webp',
  'SMAT-LAB-FILTRO-BATCH': '/images/productos/filtro-prensa-batch-laboratorio.webp',
  'SMAT-CRUSH-JAW-CONE': '/images/productos/trituradora-quijada-cono-mn18.webp',
  'SMAT-MILL-BALL-LINER': '/images/productos/molino-bolas-forros-crmo.webp',
  'SMAT-THICK-MECH': '/images/productos/mecanismo-espesador-puente-rastras.webp',
  'SMAT-PUMP-VERT-SP': '/images/productos/bomba-vertical-lodos-sumidero-sp.webp',
});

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

function buildLineThumbHtml(sku, title, fallbackPhoto = '') {
  const thumbSrc = fallbackPhoto || SKU_PHOTO_WEBP_MAP[String(sku || '').trim().toUpperCase()] || '';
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
      const rawSize = item.size && String(item.size).trim() ? String(item.size).trim() : '';
      const needsSizeConfirm = Boolean(item.sizeConfirmationRequired) && !rawSize;
      const sizeStr = rawSize || (needsSizeConfirm ? formatPendingSizeLabel(lang) : '');
      const matStr = item.material && String(item.material).trim() && item.material !== 'STD'
        ? String(item.material).trim()
        : '';
      const hasMass = !needsSizeConfirm && item.unitWeightKg !== null && item.unitWeightKg !== undefined && Number(item.unitWeightKg) > 0;
      const weightLabel = hasMass
        ? `${item.unitWeightKg} kg c/u`
        : (isEs ? 'Peso a confirmar' : 'Weight TBD');
      const specMeta = [sku, sizeStr, matStr, weightLabel].filter(Boolean).join(' · ');
      const extraBadges = [
        item.oemMatchedBlind
          ? `<span class="smat-cart-blind-badge">${esc(formatVerifiedEquivalentBadge(lang))}</span>`
          : '',
        item.attachedEngineeringMemo
          ? `<span class="smat-cart-memo-badge">${esc(isEs ? 'Memoria técnica adjunta' : 'Engineering memo attached')}</span>`
          : '',
      ].filter(Boolean).join(' ');
      const regimeTag = formatAvailabilityBadgeHuman(item.supplyRegime || item.stockRegime, lang).label;
      const qty = Math.max(1, Number(item.qty || 1));

      return `
        <li class="smat-qtray-item-row" data-checkout-item-row="1" data-ergos-homogeneous-card="1" data-qtray-line-key="${esc(lineKey)}"${needsSizeConfirm ? ' data-size-confirm-required="1"' : ''}>
          <div class="smat-qtray-item-top">
            ${buildLineThumbHtml(sku, title, String(item.photoWebp || item.photo_webp || ''))}
            <div class="smat-cart-line-info">
              <div class="smat-qtray-item-name">${esc(title)}${extraBadges ? ` ${extraBadges}` : ''}</div>
              <div class="smat-qtray-item-variant">${esc(specMeta)}</div>
            </div>
          </div>
          <div class="smat-qtray-item-bottom">
            <div class="smat-qtray-item-controls">
              <button
                type="button"
                data-tray-qty-delta="-1"
                data-qtray-qty-delta="-1"
                data-tray-item-id="${esc(lineKey)}"
                data-qtray-current-qty="${qty}"
                class="smat-qtray-qty-btn${qty <= 1 ? ' smat-qtray-remove-btn' : ''}"
                aria-label="${qty <= 1 ? (isEs ? 'Eliminar partida' : 'Remove item') : (isEs ? 'Disminuir cantidad' : 'Decrease quantity')}"
              >${qty <= 1 ? '×' : '−'}</button>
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
      const nextQty = Math.max(0, curr + delta);
      if (nextQty === 0 && typeof options.onRemove === 'function') {
        options.onRemove(targetKey);
      } else if (typeof options.onDelta === 'function') {
        options.onDelta(targetKey, nextQty);
      }
    });
  });
}
