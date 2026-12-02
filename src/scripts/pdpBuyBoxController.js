// @ts-check
/**
 * pdpBuyBoxController.js
 * ---------------------------------------------------------------------------
 * Controlador reactivo del Buy Box (Medida × Material), restricciones K_Ic,
 * actualización de masa NIOSH, Lightbox HD y Trade-In/JRP en ProductDetailIsland.
 */
import { initCoreTradeInWidgets } from './vendorPassportAndTradeInController.js';
import { initHarmonicJrpWindowAndPairCard } from './catalogDropInAndJrpProjector.js';
import {
  computeVariantLogistics,
  evaluateVariantConstraints
} from './variantConstraintEngine.js';

/**
 * Inicializa todos los controles interactivos del Buy Box PDP.
 * @param {Document | null} [doc]
 */
export function initProductDetailIsland(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || typeof doc.querySelector !== 'function') return;
  const root = /** @type {HTMLElement | null} */ (doc.querySelector('[data-pdp-root]'));
  if (!root) return;

  const lang = root.dataset.lang === 'en' ? 'en' : 'es';
  const familyId = root.dataset.pdpRoot || '';
  /** @type {{ sizes?: string[], mass_by_size_kg?: Record<string, number>, default_size?: string }} */
  let variantMatrix = {};
  try {
    variantMatrix = JSON.parse(root.dataset.variantMatrix || '{}');
  } catch {
    variantMatrix = {};
  }

  initCoreTradeInWidgets(root, lang);
  initHarmonicJrpWindowAndPairCard(root, lang);

  const lightbox = /** @type {HTMLDialogElement | null} */ (doc.getElementById('smat-pdp-lightbox'));
  const lightboxImg = /** @type {HTMLImageElement | null} */ (doc.getElementById('smat-lightbox-img'));
  const lightboxCloseBtn = /** @type {HTMLButtonElement | null} */ (lightbox?.querySelector('[data-lightbox-close]') || null);

  if (lightbox && lightboxImg) {
    root.querySelectorAll('[data-lightbox-open]').forEach((btn) => {
      const openBtn = /** @type {HTMLElement} */ (btn);
      if (openBtn.dataset.lightboxBound === '1') return;
      openBtn.dataset.lightboxBound = '1';
      openBtn.addEventListener('click', () => {
        const activePhotoPanel = /** @type {HTMLImageElement | null} */ (
          root.querySelector('.smat-qcard-panel--photo:not(.hidden) img.smat-qcard-photo')
        );
        const firstPhoto = /** @type {HTMLImageElement | null} */ (root.querySelector('img.smat-qcard-photo'));
        const baseSrc = activePhotoPanel?.getAttribute('src') || firstPhoto?.getAttribute('src') || '';
        if (baseSrc) {
          const hdSrc = baseSrc.includes('-hd.webp') ? baseSrc : baseSrc.replace(/\.webp(\?.*)?$/, '-hd.webp');
          lightboxImg.onerror = () => {
            lightboxImg.onerror = null;
            lightboxImg.src = baseSrc;
          };
          lightboxImg.src = hdSrc;
        }
        if (typeof lightbox.showModal === 'function' && !lightbox.open) {
          lightbox.showModal();
        }
      });
    });

    if (lightboxCloseBtn && lightboxCloseBtn.dataset.closeBound !== '1') {
      lightboxCloseBtn.dataset.closeBound = '1';
      lightboxCloseBtn.addEventListener('click', () => lightbox.close());
    }
    if (lightbox.dataset.backdropBound !== '1') {
      lightbox.dataset.backdropBound = '1';
      lightbox.addEventListener('click', (ev) => {
        if (ev.target === lightbox) lightbox.close();
      });
    }
  }

  const winEl = doc.getElementById('wb-jrp-window-days');
  if (winEl && !winEl.dataset.sepAdded) {
    winEl.dataset.sepAdded = '1';
    winEl.insertAdjacentText('afterend', ' · ');
  }

  const sizeSelect = /** @type {HTMLSelectElement | null} */ (root.querySelector('[data-slug-size-select]'));
  const matSelect = /** @type {HTMLSelectElement | null} */ (root.querySelector('[data-slug-mat-select]'));
  const alloyChips = Array.from(root.querySelectorAll('[data-alloy-chip]'));
  const qtyInput = /** @type {HTMLInputElement | null} */ (root.querySelector('#slug-qty-input'));
  const trayBtn = /** @type {HTMLElement | null} */ (root.querySelector('[data-slug-add-to-tray]'));
  const waBtn = /** @type {HTMLAnchorElement | null} */ (root.querySelector('[data-slug-wa-btn]'));
  const wbBtn = /** @type {HTMLAnchorElement | null} */ (root.querySelector('[data-slug-workbench-btn]'));
  const massBadge = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-mass-badge]'));
  const nioshBadge = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-niosh-badge]'));
  const constraintNote = /** @type {HTMLElement | null} */ (root.querySelector('[data-variant-constraint-note]'));

  const syncAlloyChipState = (activeVal, blockedList = []) => {
    alloyChips.forEach((chipEl) => {
      const val = chipEl.getAttribute('data-alloy-chip') || '';
      const active = val === activeVal;
      const isBlocked = blockedList.includes(val.toUpperCase());
      chipEl.classList.toggle('is-active', active);
      chipEl.classList.toggle('is-default', active);
      chipEl.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (chipEl instanceof HTMLButtonElement) {
        chipEl.disabled = isBlocked;
      }
    });
  };

  const syncControls = () => {
    const selectedSize = sizeSelect?.value || String(variantMatrix.default_size || 'estandar');
    let mat = matSelect?.value || '';
    const check = evaluateVariantConstraints(familyId, selectedSize, mat, lang);

    if (!check.valid && matSelect) {
      const fallbackChip = alloyChips.find(
        (c) => !check.blockedMaterials.includes((c.getAttribute('data-alloy-chip') || '').toUpperCase())
      );
      if (fallbackChip) {
        mat = fallbackChip.getAttribute('data-alloy-chip') || mat;
        matSelect.value = mat;
      }
    }

    if (constraintNote) {
      if (check.reason) {
        constraintNote.textContent = check.reason;
        constraintNote.classList.remove('hidden');
        constraintNote.hidden = false;
      } else {
        constraintNote.textContent = '';
        constraintNote.classList.add('hidden');
        constraintNote.hidden = true;
      }
    }

    const qty = Math.max(1, Math.min(999, Number(qtyInput?.value) || 1));
    if (mat) syncAlloyChipState(mat, check.blockedMaterials);

    const massBySize = variantMatrix.mass_by_size_kg || {};
    const resolvedMass = Number(massBySize[selectedSize] ?? trayBtn?.getAttribute('data-sku-mass') ?? 15);
    const logistics = computeVariantLogistics(resolvedMass, lang);

    if (massBadge && resolvedMass > 0) {
      massBadge.textContent = `${lang === 'en' ? 'Weight' : 'Peso'}: ${resolvedMass} kg`;
    }
    if (nioshBadge && resolvedMass > 0) {
      nioshBadge.textContent = logistics.handlingLabel;
    }

    if (trayBtn) {
      if (mat) trayBtn.setAttribute('data-sku-material', mat);
      trayBtn.setAttribute('data-sku-series', selectedSize);
      trayBtn.setAttribute('data-sku-mass', String(resolvedMass));
      trayBtn.setAttribute('data-sku-qty', String(qty));
    }
    if (waBtn && mat) {
      const skuId = waBtn.getAttribute('data-sku-id') || '';
      const skuTitle = waBtn.getAttribute('data-sku-title') || '';
      const isEn = lang === 'en';
      const msg = isEn
        ? `[SMAT-DGO] Hello SMAT, please quote ${qty}x ${skuTitle} (${skuId} | Size: ${selectedSize} | Material: ${mat} | Mass: ${resolvedMass} kg).`
        : `[SMAT-DGO] Hola SMAT, solicito cotizar ${qty}x ${skuTitle} (${skuId} | Medida: ${selectedSize} | Material: ${mat} | Masa: ${resolvedMass} kg).`;
      waBtn.href = `https://wa.me/526183670664?text=${encodeURIComponent(msg)}`;
      waBtn.setAttribute('data-sku-mass', String(resolvedMass));
    }
    if (wbBtn && mat) {
      const skuId = wbBtn.getAttribute('data-sku-id') || '';
      const base = lang === 'en' ? '/en/quote/' : '/cotizar/';
      wbBtn.href = `${base}?sku=${encodeURIComponent(skuId)}&serie=${encodeURIComponent(selectedSize)}&mat=${encodeURIComponent(mat)}&qty=${qty}#rfq`;
    }
  };

  alloyChips.forEach((chipEl) => {
    const btn = /** @type {HTMLElement} */ (chipEl);
    if (btn.dataset.alloyBound === '1') return;
    btn.dataset.alloyBound = '1';
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-alloy-chip') || '';
      if (matSelect && val) {
        matSelect.value = val;
        matSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  });

  if (sizeSelect && sizeSelect.dataset.slugSizeBound !== '1') {
    sizeSelect.dataset.slugSizeBound = '1';
    sizeSelect.addEventListener('change', syncControls);
  }

  if (matSelect && matSelect.dataset.slugBound !== '1') {
    matSelect.dataset.slugBound = '1';
    matSelect.addEventListener('change', syncControls);
    syncControls();
  }

  if (qtyInput && qtyInput.dataset.slugBound !== '1') {
    qtyInput.dataset.slugBound = '1';
    qtyInput.addEventListener('input', syncControls);
    qtyInput.addEventListener('change', syncControls);
  }

  root.querySelectorAll('input[data-tradein-mode]').forEach((radio) => {
    const inputEl = /** @type {HTMLInputElement} */ (radio);
    if (inputEl.dataset.tradeinRadioBound === '1') return;
    inputEl.dataset.tradeinRadioBound = '1';
    inputEl.addEventListener('change', () => {
      if (!inputEl.checked) return;
      const modeVal = inputEl.getAttribute('data-tradein-mode') || 'new';
      if (trayBtn) trayBtn.setAttribute('data-sku-tradein', modeVal);
      const coreToggle = /** @type {HTMLInputElement | null} */ (root.querySelector('#wb-core-tradein-toggle'));
      if (coreToggle) {
        coreToggle.checked = modeVal === 'exchange';
        coreToggle.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  });
}
