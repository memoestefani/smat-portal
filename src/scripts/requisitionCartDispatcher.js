// @ts-check
/**
 * requisitionCartDispatcher.js
 * ---------------------------------------------------------------------------
 * Despachador único y global de adición a requisición B2B (SLA / Purchase-First V23).
 * Montado en BaseLayout.astro para cubrir 100% de rutas incluyendo `/cotizar/` y `/en/quote/`.
 * Unifica `[data-quick-tray-add]` y `[data-add-calculated-kit]` sobre `CartLineItem` (`lineKey`),
 * erradicando botones muertos (`NO_STATE_DELTA`) y listeners duplicados (`[ARB-SMAT-88]`).
 */

import {
  addTrayItem,
  getTrayState,
  SMAT_TRAY_UPDATE_EVENT,
} from './requisitionCartCore.js';
import { getQuickProductsCatalog } from './quickProductsCatalog.js';
import { normalizeCartLineItem, normalizeUnitWeightKg, resolveCatalogMassKg } from './cartLineResolver.js';
import { emitFunnelTelemetryEvent } from './quoteOutboxDomBinder.js';

const CATALOG_INDEX = (() => {
  const map = new Map();
  try {
    const list = getQuickProductsCatalog();
    for (const entry of Array.isArray(list) ? list : []) {
      if (entry && entry.id) {
        map.set(String(entry.id).trim().toUpperCase(), entry);
      }
    }
  } catch (_e) { /* safe fallback */ }
  return map;
})();

/**
 * Normaliza un payload crudo (desde atributo HTML, PDP o calculadora física) contra el catálogo SSOT
 * preservando `size`, `material`, `unitWeightKg` nullable y `supplyRegime` honesto.
 * @param {Record<string, any>} rawItem
 * @returns {Record<string, any> | null}
 */
function buildNormalizedCartDispatchItem(rawItem = {}) {
  const rawSku = String(rawItem.skuId || rawItem.id || rawItem.code || '').trim().toUpperCase();
  if (!rawSku) return null;
  const catalogMatch = CATALOG_INDEX.get(rawSku) || null;
  const targetSize = String(rawItem.size || rawItem.serie || catalogMatch?.variant_matrix?.default_size || '').trim();
  const resolvedMass = resolveCatalogMassKg(
    rawItem.unitWeightKg ?? rawItem.mass_kg ?? rawItem.weight_kg,
    catalogMatch,
    targetSize
  );
  const merged = {
    ...(catalogMatch ? {
      nameEs: catalogMatch.title_es || catalogMatch.name_es,
      nameEn: catalogMatch.title_en || catalogMatch.name_en,
      circuit: catalogMatch.circuit,
      stockRegime: catalogMatch.stock_regime,
      supplyRegime: catalogMatch.supply_regime,
    } : {}),
    ...rawItem,
    id: rawSku,
    skuId: rawSku,
    unitWeightKg: resolvedMass,
  };
  return normalizeCartLineItem(merged, null);
}

/**
 * Abre el cajón lateral `#smat-qtray-drawer` cuando está montado en la ruta actual.
 * @param {Document} doc
 */
function openQuickOrderDrawer(doc = document) {
  if (!doc) return false;
  const drawer = doc.getElementById('smat-qtray-drawer');
  if (!drawer) return false;
  drawer.classList.remove('hidden');
  drawer.removeAttribute('hidden');
  if (typeof /** @type {any} */ (drawer).showModal === 'function' && !/** @type {any} */ (drawer).open) {
    try {
      /** @type {any} */ (drawer).showModal();
    } catch (_e) { /* dialog already open or detached */ }
  }
  doc.getElementById('header-qtray-trigger')?.setAttribute('aria-expanded', 'true');
  return true;
}

/**
 * Punto de entrada único para agregar cualquier refacción o kit calculado a la requisición.
 * @param {Record<string, any>} rawItem
 * @param {{ openDrawer?: boolean, doc?: Document }} [options={}]
 */
export function addToRequisition(rawItem = {}, options = {}) {
  const normalized = buildNormalizedCartDispatchItem(rawItem);
  if (!normalized) return getTrayState();

  const nextState = addTrayItem(normalized);
  const doc = options.doc || (typeof document !== 'undefined' ? document : null);
  const shouldOpen = options.openDrawer !== false;
  emitFunnelTelemetryEvent('pdp_add', { doc });

  if (doc) {
    if (shouldOpen) {
      const opened = openQuickOrderDrawer(doc);
      if (!opened) {
        const host = doc.getElementById('qw-cart-items-host') || doc.getElementById('rfq');
        host?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent(SMAT_TRAY_UPDATE_EVENT, { detail: nextState }));
    }
  }
  return nextState;
}

/**
 * Extrae metadatos del botón `[data-quick-tray-add]` sin inventar pesos ni descartar tallas.
 * @param {Element} btn
 */
function readButtonCartPayload(btn) {
  const skuId = btn.getAttribute('data-quick-tray-add') || '';
  if (!skuId) return null;
  const titleAttr = btn.getAttribute('data-sku-title') || btn.getAttribute('data-tray-title') || '';
  const catalogMatch = CATALOG_INDEX.get(String(skuId).trim().toUpperCase()) || null;
  const size = btn.getAttribute('data-sku-size') || btn.getAttribute('data-sku-series') || btn.getAttribute('data-tray-series') || '';
  const unitWeightKg = resolveCatalogMassKg(btn.getAttribute('data-sku-mass'), catalogMatch, size);
  const tradeInMode = btn.getAttribute('data-sku-tradein') || 'none';
  const bundleMode = btn.getAttribute('data-sku-bundle') || 'single';
  const memoRaw = btn.getAttribute('data-sku-engineering-memo');
  let attachedEngineeringMemo = null;
  if (memoRaw) {
    try {
      attachedEngineeringMemo = JSON.parse(memoRaw);
    } catch { /* invalid memo json ignored */ }
    btn.removeAttribute('data-sku-engineering-memo');
  }
  return {
    id: skuId,
    skuId,
    atomicCode: btn.getAttribute('data-sku-code') || btn.getAttribute('data-tray-part-code') || skuId,
    variantId: btn.getAttribute('data-variant-id') || '',
    size,
    material: btn.getAttribute('data-sku-material') || btn.getAttribute('data-tray-material') || (catalogMatch?.default_material || 'STD'),
    nameEs: btn.getAttribute('data-sku-title-es') || titleAttr || catalogMatch?.title_es || skuId,
    nameEn: btn.getAttribute('data-sku-title-en') || titleAttr || catalogMatch?.title_en || skuId,
    stockRegime: btn.getAttribute('data-sku-regime') || catalogMatch?.stock_regime || 'cotizacion_directa',
    unitWeightKg,
    qty: Math.max(1, Number(btn.getAttribute('data-sku-qty') || 1)),
    circuit: btn.getAttribute('data-sku-circuit') || btn.getAttribute('data-tray-circuit') || catalogMatch?.circuit || 'bombeo',
    tradeInMode,
    bundleMode,
    ...(attachedEngineeringMemo ? { attachedEngineeringMemo } : {}),
  };
}

/**
 * Instala delegación global única (O(1)) en `document` para `[data-quick-tray-add]`.
 * @param {Document} [doc]
 */
export function initRequisitionCartDispatcher(doc = typeof document !== 'undefined' ? document : undefined) {
  if (!doc || !doc.documentElement) return;
  if (doc.documentElement.getAttribute('data-smat-dispatcher-bound') === '1') return;
  doc.documentElement.setAttribute('data-smat-dispatcher-bound', '1');

  doc.addEventListener('click', (ev) => {
    const target = /** @type {Element | null} */ (ev.target);
    if (!target || typeof target.closest !== 'function') return;
    const waAnchor = target.closest('a[href*="wa.me/526183670664"]');
    if (
      waAnchor &&
      waAnchor.getAttribute('data-wa-telemetry-bound') !== '1' &&
      waAnchor.getAttribute('data-wa-acuse-bound') !== '1'
    ) {
      emitFunnelTelemetryEvent('whatsapp_click', {
        doc,
        skuId: waAnchor.getAttribute('data-sku-id') || '',
        variant: waAnchor.getAttribute('data-variant') || '',
      });
    }
    const addBtn = target.closest('[data-quick-tray-add]');
    if (!addBtn || addBtn.hasAttribute('disabled')) return;
    if (addBtn.getAttribute('data-pdp-managed-add') === '1') return;

    const payload = readButtonCartPayload(addBtn);
    if (!payload) return;
    addToRequisition(payload, { openDrawer: true, doc });
  });
}
