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
import { bindPdpDomainCalculator } from './pdpDomainCalculatorLoader.js';
import {
  buildStructuredPdpWhatsAppUrl,
  emitPdpWhatsAppTelemetry,
  formatBuyBoxWeightValue,
} from './pdpBuyBoxProjection.js';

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

  const sizeSelect = /** @type {HTMLSelectElement | null} */ (root.querySelector('[data-slug-size-select]'));
  const matSelect = /** @type {HTMLSelectElement | null} */ (root.querySelector('[data-slug-mat-select]'));
  const qtyInput = /** @type {HTMLInputElement | null} */ (root.querySelector('#slug-qty-input'));
  const conditionSelect = /** @type {HTMLSelectElement | null} */ (root.querySelector('[data-pdp-condition-select]'));
  const trayBtn = /** @type {HTMLElement | null} */ (root.querySelector('[data-slug-add-to-tray]'));
  const originalSkuId = trayBtn?.getAttribute('data-quick-tray-add') || familyId;
  const originalSkuTitle = trayBtn?.getAttribute('data-sku-title') || '';
  const waBtn = /** @type {HTMLAnchorElement | null} */ (root.querySelector('[data-slug-wa-btn]'));
  const econAnchorEl = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-econ-anchor]'));
  const baseEconAnchorText = econAnchorEl?.textContent || '';
  const massBadge = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-mass-badge]'));
  const nioshBadge = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-niosh-badge]'));
  const originBadge = /** @type {HTMLElement | null} */ (root.querySelector('[data-image-origin]'));
  const fidelityNote = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-photo-fidelity]'));
  const standardProofEl = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-standard-proof]'));
  const sizeChips = Array.from(root.querySelectorAll('[data-pdp-size-chip]'));
  const matChips = Array.from(root.querySelectorAll('[data-pdp-mat-chip]'));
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

    if (matSelect instanceof HTMLSelectElement) {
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
      massBadge.textContent = formatBuyBoxWeightValue(proj.massDisplay);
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
    if (standardProofEl && proj.standardProof) {
      standardProofEl.textContent = proj.standardProof;
    }
    sizeChips.forEach((chip) => {
      const btn = /** @type {HTMLButtonElement} */ (chip);
      const active = btn.getAttribute('data-pdp-size-chip') === proj.size;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    matChips.forEach((chip) => {
      const btn = /** @type {HTMLButtonElement} */ (chip);
      const code = btn.getAttribute('data-pdp-mat-chip') || '';
      const isBlocked = proj.blockedMaterials.includes(code.toUpperCase());
      const active = code === mat;
      btn.disabled = isBlocked;
      btn.setAttribute('aria-disabled', isBlocked ? 'true' : 'false');
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if (originBadge) {
      originBadge.setAttribute('data-image-origin', proj.imageOrigin);
      originBadge.textContent = proj.imageOriginLabel;
    }
    if (fidelityNote) {
      fidelityNote.setAttribute('data-photo-exact', proj.photoIsExactMaterial ? '1' : '0');
      if (proj.photoOriginNotice) {
        fidelityNote.textContent = proj.photoOriginNotice;
        fidelityNote.classList.remove('hidden');
        fidelityNote.classList.add('is-reference');
        fidelityNote.hidden = false;
      } else {
        fidelityNote.textContent = '';
        fidelityNote.classList.add('hidden');
        fidelityNote.classList.remove('is-reference');
        fidelityNote.hidden = true;
      }
    }
    if (proj.imageSrc) {
      activateSlideForSrc(proj.imageSrc);
    }

    const numericMass = proj.massKg === null ? '' : String(proj.massKg);
    if (econAnchorEl && baseEconAnchorText) {
      econAnchorEl.textContent = baseEconAnchorText;
    }
    if (trayBtn) {
      trayBtn.setAttribute('data-quick-tray-add', originalSkuId);
      trayBtn.setAttribute('data-sku-code', originalSkuId);
      if (originalSkuTitle) trayBtn.setAttribute('data-sku-title', originalSkuTitle);
      trayBtn.setAttribute('data-sku-bundle', 'single');
      if (mat) trayBtn.setAttribute('data-sku-material', mat);
      trayBtn.setAttribute('data-sku-series', proj.size);
      trayBtn.setAttribute('data-sku-size', proj.size);
      trayBtn.setAttribute('data-variant-id', `${originalSkuId}::${proj.size}::${mat}`.toUpperCase());
      trayBtn.setAttribute('data-sku-mass', numericMass);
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
      const skuId = waBtn.getAttribute('data-sku-id') || originalSkuId;
      const skuTitle = waBtn.getAttribute('data-sku-title') || originalSkuTitle;
      const tradeInMode = conditionSelect?.value === 'exchange' ? 'exchange' : 'none';
      waBtn.href = buildStructuredPdpWhatsAppUrl({
        skuId,
        title: skuTitle,
        size: proj.size,
        material: mat,
        qty,
        massDisplay: proj.massDisplay,
        tradeInMode,
        lang,
      });
      waBtn.setAttribute('data-sku-mass', numericMass);
      waBtn.setAttribute('data-sku-variant', `${proj.size}::${mat}`);
    }
    syncPdpVariantBridge(root, skuPayload.vertical || 'bombeo', { size: proj.size, material: mat, qty, fromPdp: true });
  };

  if (waBtn && waBtn.dataset.waTelemetryBound !== '1') {
    waBtn.dataset.waTelemetryBound = '1';
    waBtn.addEventListener('click', () => {
      emitPdpWhatsAppTelemetry({
        routeOrigin: typeof window !== 'undefined' ? window.location?.pathname || '/productos/' : '/productos/',
        skuId: waBtn.getAttribute('data-sku-id') || originalSkuId,
        variant: waBtn.getAttribute('data-sku-variant') || '',
      });
    });
  }

  if (sizeSelect && sizeSelect.dataset.slugSizeBound !== '1') {
    sizeSelect.dataset.slugSizeBound = '1';
    sizeSelect.addEventListener('change', syncControls);
  }

  if (matSelect && matSelect.dataset.slugBound !== '1') {
    matSelect.dataset.slugBound = '1';
    matSelect.addEventListener('change', syncControls);
  }
  sizeChips.forEach((chip) => {
    const btn = /** @type {HTMLButtonElement} */ (chip);
    if (btn.dataset.chipBound === '1') return;
    btn.dataset.chipBound = '1';
    btn.addEventListener('click', () => {
      const nextSize = btn.getAttribute('data-pdp-size-chip') || '';
      if (sizeSelect && nextSize) sizeSelect.value = nextSize;
      syncControls();
    });
  });
  matChips.forEach((chip) => {
    const btn = /** @type {HTMLButtonElement} */ (chip);
    if (btn.dataset.chipBound === '1') return;
    btn.dataset.chipBound = '1';
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const nextMat = btn.getAttribute('data-pdp-mat-chip') || '';
      if (matSelect && nextMat) matSelect.value = nextMat;
      syncControls();
    });
  });
  syncControls();

  if (qtyInput && qtyInput.dataset.slugBound !== '1') {
    qtyInput.dataset.slugBound = '1';
    qtyInput.addEventListener('input', syncControls);
    qtyInput.addEventListener('change', syncControls);
  }
  if (conditionSelect && conditionSelect.dataset.condBound !== '1') {
    conditionSelect.dataset.condBound = '1';
    conditionSelect.addEventListener('change', () => {
      const isEx = conditionSelect.value === 'exchange';
      if (trayBtn) trayBtn.setAttribute('data-sku-tradein', isEx ? 'exchange' : 'none');
      syncControls();
    });
  }

  bindPdpDomainCalculator({
    root,
    sizeSelect,
    matSelect,
    syncControls,
    lang,
    vertical: skuPayload.vertical || root.dataset.pdpVertical || 'bombeo',
    skuId: originalSkuId,
    purchaseMode: String(skuPayload.purchase_mode || ''),
  });
}
