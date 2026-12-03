// @ts-check
/**
 * pdpBuyBoxController.js
 * ---------------------------------------------------------------------------
 * Controlador reactivo del Buy Box (Medida × Material), restricciones K_Ic,
 * actualización de masa NIOSH, Lightbox HD y Trade-In/JRP en ProductDetailIsland.
 */
import { initCoreTradeInWidgets } from './vendorPassportAndTradeInController.js';
import { initHarmonicJrpWindowAndPairCard } from './catalogDropInAndJrpProjector.js';
import { formatNioshErgonomicStatus } from './districtProfilesAndSkuCatalog.js';
import { resolveVariantProjection } from './variantConstraintEngine.js';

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
  /** @type {any} */
  let skuPayload = {};
  try {
    skuPayload = JSON.parse(root.dataset.pdpSpecPayload || '{}');
  } catch {
    skuPayload = {};
  }
  if (!skuPayload.variant_matrix) {
    try {
      skuPayload = { id: familyId, variant_matrix: JSON.parse(root.dataset.variantMatrix || '{}') };
    } catch {
      skuPayload = { id: familyId, variant_matrix: {} };
    }
  }
  const variantMatrix = skuPayload.variant_matrix || {};

  initCoreTradeInWidgets(root, lang);
  initHarmonicJrpWindowAndPairCard(root, lang);

  const lightbox = /** @type {HTMLDialogElement | null} */ (doc.getElementById('smat-pdp-lightbox'));
  const lightboxImg = /** @type {HTMLImageElement | null} */ (doc.getElementById('smat-lightbox-img'));
  const lightboxCloseBtn = /** @type {HTMLButtonElement | null} */ (lightbox?.querySelector('[data-lightbox-close]') || null);

  const openCurrentLightbox = () => {
    if (!lightbox || !lightboxImg) return;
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
  };

  if (lightbox && lightboxImg) {
    root.querySelectorAll('[data-lightbox-trigger], [data-lightbox-open]').forEach((trigger) => {
      const el = /** @type {HTMLElement} */ (trigger);
      if (el.dataset.lightboxBound === '1') return;
      el.dataset.lightboxBound = '1';
      el.addEventListener('click', openCurrentLightbox);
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

  root.querySelectorAll('[data-pdp-print-trigger]').forEach((el) => {
    const link = /** @type {HTMLElement} */ (el);
    if (link.dataset.printBound === '1') return;
    link.dataset.printBound = '1';
    link.addEventListener('click', (ev) => {
      ev.preventDefault();
      if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
      }
    });
  });

  const winEl = doc.getElementById('wb-jrp-window-days');
  if (winEl && !winEl.dataset.sepAdded) {
    winEl.dataset.sepAdded = '1';
    winEl.insertAdjacentText('afterend', ' · ');
  }

  const sizeSelect = /** @type {HTMLSelectElement | null} */ (root.querySelector('[data-slug-size-select]'));
  const matSelect = /** @type {HTMLSelectElement | null} */ (root.querySelector('[data-slug-mat-select]'));
  const qtyInput = /** @type {HTMLInputElement | null} */ (root.querySelector('#slug-qty-input'));
  const trayBtn = /** @type {HTMLElement | null} */ (root.querySelector('[data-slug-add-to-tray]'));
  const waBtn = /** @type {HTMLAnchorElement | null} */ (root.querySelector('[data-slug-wa-btn]'));
  const wbBtn = /** @type {HTMLAnchorElement | null} */ (root.querySelector('[data-slug-workbench-btn]'));
  const massBadge = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-mass-badge]'));
  const nioshBadge = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-niosh-badge]'));
  const originBadge = /** @type {HTMLElement | null} */ (root.querySelector('[data-image-origin]'));
  const constraintNote = /** @type {HTMLElement | null} */ (root.querySelector('[data-variant-constraint-note]'));

  // Hidratar query params ?serie=&mat=&qty= al montar desde calculadoras/enlaces directos (D12-V17 / V18)
  if (typeof window !== 'undefined' && window.location?.search) {
    const qs = new URLSearchParams(window.location.search);
    const qsSerie = String(qs.get('serie') || '').trim();
    const qsMat = String(qs.get('mat') || '').trim();
    const qsQty = Number(qs.get('qty'));
    if (qsSerie && sizeSelect) {
      const matchSerie = Array.from(sizeSelect.options).find((o) => o.value.toLowerCase() === qsSerie.toLowerCase());
      if (matchSerie) sizeSelect.value = matchSerie.value;
    }
    if (qsMat && matSelect) {
      const matchMat = Array.from(matSelect.options).find((o) => o.value.toUpperCase() === qsMat.toUpperCase());
      if (matchMat) matSelect.value = matchMat.value;
    }
    if (qtyInput && Number.isFinite(qsQty) && qsQty >= 1 && qsQty <= 999) {
      qtyInput.value = String(Math.round(qsQty));
    }
  }

  const activateSlideForSrc = (targetSrc) => {
    if (!targetSrc) return;
    const cleanTarget = targetSrc.replace(/-hd\.webp$/, '.webp');
    const panels = Array.from(root.querySelectorAll('.smat-qcard-panel--photo'));
    const tabs = Array.from(root.querySelectorAll('[data-qcard-tab]'));
    for (const panel of panels) {
      const img = /** @type {HTMLImageElement | null} */ (panel.querySelector('img.smat-qcard-photo'));
      const imgSrc = (img?.getAttribute('src') || '').replace(/-hd\.webp$/, '.webp');
      if (imgSrc === cleanTarget) {
        const panelKey = panel.getAttribute('data-qcard-panel') || 'photo';
        root.querySelectorAll('[data-qcard-panel]').forEach((p) => {
          const isMatch = p.getAttribute('data-qcard-panel') === panelKey;
          p.classList.toggle('hidden', !isMatch);
          if (p instanceof HTMLElement) p.hidden = !isMatch;
        });
        tabs.forEach((t) => {
          const active = t.getAttribute('data-qcard-tab') === panelKey;
          t.setAttribute('aria-selected', active ? 'true' : 'false');
          t.classList.toggle('is-active', active);
        });
        return;
      }
    }
  };

  const syncControls = () => {
    const selectedSize = sizeSelect?.value || String(variantMatrix.default_size || 'estandar');
    const requestedMat = matSelect?.value || String(skuPayload.default_material || '');
    const proj = resolveVariantProjection(skuPayload, selectedSize, requestedMat, lang);
    const mat = proj.material;

    if (matSelect) {
      Array.from(matSelect.options).forEach((opt) => {
        const isBlocked = proj.blockedMaterials.includes(opt.value.toUpperCase());
        opt.disabled = isBlocked;
        const baseLabel = opt.dataset.baseLabel || opt.textContent || opt.value;
        if (!opt.dataset.baseLabel) opt.dataset.baseLabel = baseLabel;
        opt.textContent = isBlocked
          ? `${baseLabel} (${lang === 'en' ? 'not compatible with size' : 'no compatible con esta medida'})`
          : baseLabel;
      });
      if (matSelect.value !== mat && Array.from(matSelect.options).some((o) => o.value === mat)) {
        matSelect.value = mat;
      }
    }

    if (constraintNote) {
      if (proj.reason) {
        constraintNote.textContent = proj.reason;
        constraintNote.classList.remove('hidden');
        constraintNote.hidden = false;
      } else {
        constraintNote.textContent = '';
        constraintNote.classList.add('hidden');
        constraintNote.hidden = true;
      }
    }

    const qty = Math.max(1, Math.min(999, Number(qtyInput?.value) || 1));

    if (massBadge) {
      massBadge.textContent = `${lang === 'en' ? 'Weight' : 'Peso'}: ${proj.massDisplay}`;
    }
    if (nioshBadge) {
      if (!proj.showNiosh) {
        nioshBadge.classList.add('hidden');
        nioshBadge.hidden = true;
      } else {
        const niosh = formatNioshErgonomicStatus(proj.massKg || 0, lang);
        nioshBadge.classList.remove('hidden');
        nioshBadge.hidden = false;
        nioshBadge.textContent = niosh.badgeText;
        nioshBadge.setAttribute('data-niosh-tone', niosh.cssTone);
      }
    }

    if (proj.abcDims) {
      root.querySelectorAll('[data-pdp-abc]').forEach((el) => {
        el.textContent = proj.abcDims;
      });
    }
    if (proj.metallurgyText) {
      root.querySelectorAll('[data-pdp-metallurgy]').forEach((el) => {
        el.textContent = proj.metallurgyText;
      });
    }
    if (originBadge) {
      originBadge.setAttribute('data-image-origin', proj.imageOrigin);
      originBadge.textContent = proj.imageOriginLabel;
    }
    if (proj.imageSrc) {
      activateSlideForSrc(proj.imageSrc);
    }

    const numericMass = proj.massKg === null ? '' : String(proj.massKg);
    if (trayBtn) {
      if (mat) trayBtn.setAttribute('data-sku-material', mat);
      trayBtn.setAttribute('data-sku-series', proj.size);
      trayBtn.setAttribute('data-sku-size', proj.size);
      trayBtn.setAttribute('data-variant-id', `${familyId}::${proj.size}::${mat}`.toUpperCase());
      trayBtn.setAttribute('data-sku-mass', numericMass);
      trayBtn.setAttribute('data-sku-qty', String(qty));
    }
    const coupledBtn = /** @type {HTMLElement | null} */ (root.querySelector('[data-add-coupled-pair-btn]'));
    if (coupledBtn) {
      coupledBtn.setAttribute('data-sku-size', proj.size);
      coupledBtn.setAttribute('data-sku-series', proj.size);
      if (mat) coupledBtn.setAttribute('data-sku-material', mat);
      const variantLabel = root.querySelector('[data-coupled-inherited-variant]');
      if (variantLabel) {
        variantLabel.textContent = mat ? `${proj.size} · ${mat}` : proj.size;
      }
    }
    if (waBtn && mat) {
      const skuId = waBtn.getAttribute('data-sku-id') || '';
      const skuTitle = waBtn.getAttribute('data-sku-title') || '';
      const isEn = lang === 'en';
      const msg = isEn
        ? `[SMAT-DGO] Hello SMAT, please quote ${qty}x ${skuTitle} (${skuId} | Size: ${proj.size} | Material: ${mat} | Mass: ${proj.massDisplay}).`
        : `[SMAT-DGO] Hola SMAT, solicito cotizar ${qty}x ${skuTitle} (${skuId} | Medida: ${proj.size} | Material: ${mat} | Masa: ${proj.massDisplay}).`;
      waBtn.href = `https://wa.me/526183670664?text=${encodeURIComponent(msg)}`;
      waBtn.setAttribute('data-sku-mass', numericMass);
    }
    if (wbBtn && mat) {
      const skuId = wbBtn.getAttribute('data-sku-id') || '';
      const base = lang === 'en' ? '/en/quote/' : '/cotizar/';
      wbBtn.href = `${base}?sku=${encodeURIComponent(skuId)}&serie=${encodeURIComponent(proj.size)}&mat=${encodeURIComponent(mat)}&qty=${qty}#rfq`;
    }
  };

  if (sizeSelect && sizeSelect.dataset.slugSizeBound !== '1') {
    sizeSelect.dataset.slugSizeBound = '1';
    sizeSelect.addEventListener('change', syncControls);
  }

  if (matSelect && matSelect.dataset.slugBound !== '1') {
    matSelect.dataset.slugBound = '1';
    matSelect.addEventListener('change', syncControls);
  }
  syncControls();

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
