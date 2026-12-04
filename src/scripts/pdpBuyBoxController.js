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
import { resolveVariantProjection, validateCoupledSkuForVariant } from './variantConstraintEngine.js';
import { syncPdpVariantBridge } from './verticalStateAndCtaSyncBridge.js';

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
  const bundleSelect = /** @type {HTMLSelectElement | null} */ (root.querySelector('[data-pdp-bundle-select]'));
  const conditionSelect = /** @type {HTMLSelectElement | null} */ (root.querySelector('[data-pdp-condition-select]'));
  const trayBtn = /** @type {HTMLElement | null} */ (root.querySelector('[data-slug-add-to-tray]'));
  const originalSkuId = trayBtn?.getAttribute('data-quick-tray-add') || familyId;
  const originalSkuTitle = trayBtn?.getAttribute('data-sku-title') || '';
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
    const isLot554 = bundleSelect?.value === 'lot_554';
    if (trayBtn) {
      const targetId = isLot554 ? 'SMAT-PUMP-WETKIT-554' : originalSkuId;
      const targetTitle = isLot554
        ? (lang === 'en' ? `5-5-4 Wet-End Wear Lot (${proj.size} · ${mat})` : `Lote Húmedo 5-5-4 Completo (${proj.size} · ${mat})`)
        : originalSkuTitle;
      trayBtn.setAttribute('data-quick-tray-add', targetId);
      trayBtn.setAttribute('data-sku-code', targetId);
      if (targetTitle) trayBtn.setAttribute('data-sku-title', targetTitle);
      trayBtn.setAttribute('data-sku-bundle', isLot554 ? 'lot_554' : 'single');
      if (mat) trayBtn.setAttribute('data-sku-material', mat);
      trayBtn.setAttribute('data-sku-series', proj.size);
      trayBtn.setAttribute('data-sku-size', proj.size);
      trayBtn.setAttribute('data-variant-id', `${targetId}::${proj.size}::${mat}`.toUpperCase());
      trayBtn.setAttribute('data-sku-mass', isLot554 ? '' : numericMass);
      trayBtn.setAttribute('data-sku-qty', String(qty));
    }
    const coupledCard = /** @type {HTMLElement | null} */ (root.querySelector('.smat-slug-coupled-card[data-coupled-sku]'));
    const coupledId = coupledCard?.getAttribute('data-coupled-sku') || '';
    const coupledBtn = /** @type {HTMLElement | null} */ (root.querySelector('[data-quick-tray-add].smat-sf-btn-add, [data-add-coupled-pair-btn]'));
    if (coupledBtn) {
      const cVal = validateCoupledSkuForVariant(skuPayload, coupledId, proj.size, mat, lang);
      coupledBtn.setAttribute('data-sku-size', cVal.compatibleSize || proj.size);
      coupledBtn.setAttribute('data-sku-series', cVal.compatibleSize || proj.size);
      if (cVal.compatibleMaterial || mat) coupledBtn.setAttribute('data-sku-material', cVal.compatibleMaterial || mat);
      const variantLabel = root.querySelector('[data-coupled-inherited-variant]');
      if (variantLabel) {
        const displayMat = cVal.compatibleMaterial || mat;
        variantLabel.textContent = displayMat ? `${cVal.compatibleSize || proj.size} · ${displayMat}` : (cVal.compatibleSize || proj.size);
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
    syncPdpVariantBridge(root, skuPayload.vertical || 'bombeo', { size: proj.size, material: mat, qty, fromPdp: true });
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

  if (bundleSelect && bundleSelect.dataset.bundleBound !== '1') {
    bundleSelect.dataset.bundleBound = '1';
    bundleSelect.addEventListener('change', syncControls);
  }
  const coreToggle = /** @type {HTMLInputElement | null} */ (root.querySelector('#wb-core-tradein-toggle'));
  if (conditionSelect && conditionSelect.dataset.condBound !== '1') {
    conditionSelect.dataset.condBound = '1';
    conditionSelect.addEventListener('change', () => {
      const isEx = conditionSelect.value === 'exchange';
      if (trayBtn) trayBtn.setAttribute('data-sku-tradein', isEx ? 'exchange' : 'none');
      if (coreToggle && coreToggle.checked !== isEx) {
        coreToggle.checked = isEx;
        coreToggle.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  }
  if (coreToggle && coreToggle.dataset.tradeinToggleBound !== '1') {
    coreToggle.dataset.tradeinToggleBound = '1';
    coreToggle.addEventListener('change', () => {
      if (trayBtn) trayBtn.setAttribute('data-sku-tradein', coreToggle.checked ? 'exchange' : 'none');
      if (conditionSelect) conditionSelect.value = coreToggle.checked ? 'exchange' : 'new';
    });
  }

  // Calculador contextual cargado por demanda (dynamic import() <= 75 KB Gzip bundle inicial)
  const calcTrigger = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-calc-trigger]'));
  const calcDialog = /** @type {HTMLDialogElement | null} */ (root.querySelector('[data-pdp-calc-dialog]'));
  const calcClose = /** @type {HTMLElement | null} */ (calcDialog?.querySelector('[data-pdp-calc-close]') || null);
  const calcApply = /** @type {HTMLElement | null} */ (calcDialog?.querySelector('[data-pdp-calc-apply]') || null);
  const calcResult = /** @type {HTMLElement | null} */ (calcDialog?.querySelector('[data-pdp-calc-result]') || null);
  let lastCalcSuggestion = { series: sizeSelect?.value || '6x4', material: matSelect?.value || 'A05' };
  const evaluateLazyPlantCalc = async () => {
    if (!calcDialog || !calcResult) return;
    const { calculateSlurryMetrics } = await import('./slurryEngine.js');
    const flowM3H = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-flow'))?.value) || 180;
    const solidsWeightPercent = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-cw'))?.value) || 45;
    const particleSizeD80Microns = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-d80'))?.value) || 250;
    const pH = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-ph'))?.value) || 7.5;
    const series = flowM3H > 320 ? '8x6' : (flowM3H > 140 ? '6x4' : (flowM3H > 70 ? '4x3' : '3x2'));
    const m = calculateSlurryMetrics({ flowM3H, solidsWeightPercent, particleSizeD80Microns, pipeSeries: series, pH });
    const recMat = pH < 4.5 ? 'A49' : (particleSizeD80Microns < 150 ? 'R55' : 'A05');
    lastCalcSuggestion = { series, material: recMat };
    calcResult.textContent = lang === 'en'
      ? `Recommended: Series ${series} · Alloy ${recMat} (SG ${m.slurrySpecificGravity.toFixed(2)}, velocity ${m.velocityMs.toFixed(2)} m/s)`
      : `Sugerencia: Serie ${series} · Aleación ${recMat} (SG ${m.slurrySpecificGravity.toFixed(2)}, velocidad ${m.velocityMs.toFixed(2)} m/s)`;
  };
  if (calcTrigger && calcDialog && calcTrigger.dataset.calcBound !== '1') {
    calcTrigger.dataset.calcBound = '1';
    calcTrigger.addEventListener('click', () => {
      calcDialog.classList.remove('hidden');
      calcDialog.removeAttribute('hidden');
      if (typeof calcDialog.showModal === 'function' && !calcDialog.open) calcDialog.showModal();
      void evaluateLazyPlantCalc();
    });
    calcDialog.querySelectorAll('input').forEach((inp) => inp.addEventListener('input', () => void evaluateLazyPlantCalc()));
    const closeCalc = () => {
      if (typeof calcDialog.close === 'function' && calcDialog.open) calcDialog.close();
      calcDialog.classList.add('hidden');
      calcDialog.setAttribute('hidden', '');
    };
    calcClose?.addEventListener('click', closeCalc);
    calcDialog.addEventListener('click', (ev) => { if (ev.target === calcDialog) closeCalc(); });
    calcApply?.addEventListener('click', () => {
      if (sizeSelect && Array.from(sizeSelect.options).some((o) => o.value === lastCalcSuggestion.series)) {
        sizeSelect.value = lastCalcSuggestion.series;
      }
      if (matSelect && Array.from(matSelect.options).some((o) => o.value === lastCalcSuggestion.material)) {
        matSelect.value = lastCalcSuggestion.material;
      }
      syncControls();
      closeCalc();
    });
  }
}
