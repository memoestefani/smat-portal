// @ts-check
/**
 * pdpDomainCalculatorLoader.js — Thin PDP modal coordinator (`SLICE-V27-A12`, <= 140 LOC).
 */
const LEGACY_FIXED_UNIT_SKU_IDS = Object.freeze([
  'SMAT-LAB-MARCY-1000',
  'SMAT-LAB-VASO-1000',
  'SMAT-LAB-ROTAP-MECH',
  'SMAT-LAB-PLATO-TENT',
  'SMAT-LAB-FILTRO-BATCH',
]);

/** @param {string | Record<string, any>} skuOrId @param {number} [sizeCount=1] */
export function isFixedUnitPdpSku(skuOrId, sizeCount = 1) {
  if (skuOrId && typeof skuOrId === 'object') {
    const mode = String(skuOrId.purchase_mode || '').trim();
    if (mode === 'fixed_unit' || mode === 'engineering_rfq') return true;
    return sizeCount <= 1 && LEGACY_FIXED_UNIT_SKU_IDS.includes(String(skuOrId.id || ''));
  }
  return LEGACY_FIXED_UNIT_SKU_IDS.includes(String(skuOrId || ''));
}

/**
 * Binds PDP modal sizing calculator for configurable SKUs without leaving the buy box.
 * @param {{ root: HTMLElement, sizeSelect: HTMLSelectElement | null, matSelect: HTMLSelectElement | HTMLInputElement | null, syncControls: () => void, lang: 'es' | 'en', vertical: string, skuId: string, purchaseMode?: string }} opts
 */
export function bindPdpDomainCalculator({ root, sizeSelect, matSelect, syncControls, lang, vertical, skuId, purchaseMode = '' }) {
  const sizeCount = sizeSelect instanceof HTMLSelectElement ? sizeSelect.options.length : 1;
  if (isFixedUnitPdpSku({ id: skuId, purchase_mode: purchaseMode }, sizeCount)) return;
  const calcTrigger = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-calc-trigger]'));
  const calcDialog = /** @type {HTMLDialogElement | null} */ (root.querySelector('[data-pdp-calc-dialog]'));
  if (!calcTrigger || !calcDialog || calcTrigger.dataset.calcBound === '1') return;

  const calcClose = /** @type {HTMLElement | null} */ (calcDialog.querySelector('[data-pdp-calc-close]'));
  const calcApply = /** @type {HTMLElement | null} */ (calcDialog.querySelector('[data-pdp-calc-apply]'));
  const calcAdd = /** @type {HTMLElement | null} */ (calcDialog.querySelector('[data-pdp-calc-add]'));
  const calcResult = /** @type {HTMLElement | null} */ (calcDialog.querySelector('[data-pdp-calc-result]'));
  const availableSizes = sizeSelect instanceof HTMLSelectElement ? Array.from(sizeSelect.options).map((o) => o.value) : [];
  const availableMaterials = matSelect instanceof HTMLSelectElement ? Array.from(matSelect.options).map((o) => o.value) : [];
  let lastSuggestion = {
    series: sizeSelect?.value || availableSizes[0] || '',
    material: matSelect?.value || availableMaterials[0] || 'A05',
    /** @type {Record<string, any> | null} */
    engineeringMemo: null,
  };

  const evaluate = async () => {
    if (!calcResult) return;
    const val = (id, fb) => Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector(id))?.value) || fb;
    const { evaluatePdpDomainCalculationAsync } = await import('./pdpDomainCalculators.js');
    const rec = await evaluatePdpDomainCalculationAsync({
      vertical,
      flowM3H: val('#pdp-calc-flow', 180),
      cwPct: val('#pdp-calc-cw', 45),
      d80Um: val('#pdp-calc-d80', 250),
      pH: val('#pdp-calc-ph', 7.5),
      pressureBar: val('#pdp-calc-press', 8),
      sg: val('#pdp-calc-sg', 2.7),
      currentMat: matSelect?.value || '',
      availableSizes,
      availableMaterials,
      firstSize: availableSizes[0] || '',
      lang,
    });
    lastSuggestion = { series: rec.series, material: rec.material, engineeringMemo: rec.engineeringMemo || null };
    calcResult.textContent = rec.summary;
  };

  calcTrigger.dataset.calcBound = '1';
  calcTrigger.addEventListener('click', () => {
    calcDialog.classList.remove('hidden');
    calcDialog.removeAttribute('hidden');
    if (typeof calcDialog.showModal === 'function' && !calcDialog.open) calcDialog.showModal();
    void evaluate();
  });
  calcDialog.querySelectorAll('input').forEach((inp) => inp.addEventListener('input', () => void evaluate()));

  const closeCalc = () => {
    if (typeof calcDialog.close === 'function' && calcDialog.open) calcDialog.close();
    calcDialog.classList.add('hidden');
    calcDialog.setAttribute('hidden', '');
  };
  calcClose?.addEventListener('click', closeCalc);
  calcDialog.addEventListener('click', (ev) => { if (ev.target === calcDialog) closeCalc(); });
  const applyRecommendation = () => {
    if (sizeSelect instanceof HTMLSelectElement && availableSizes.includes(lastSuggestion.series)) {
      sizeSelect.value = lastSuggestion.series;
    }
    if (matSelect instanceof HTMLSelectElement && availableMaterials.includes(lastSuggestion.material)) {
      matSelect.value = lastSuggestion.material;
    } else if (matSelect && 'value' in matSelect && lastSuggestion.material) {
      matSelect.value = lastSuggestion.material;
    }
    syncControls();
  };
  calcApply?.addEventListener('click', () => {
    applyRecommendation();
    closeCalc();
  });
  calcAdd?.addEventListener('click', () => {
    applyRecommendation();
    closeCalc();
    const addBtn = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-add-cta]'));
    if (addBtn && lastSuggestion.engineeringMemo) {
      addBtn.setAttribute('data-sku-engineering-memo', JSON.stringify(lastSuggestion.engineeringMemo));
    }
    addBtn?.click();
  });
}
