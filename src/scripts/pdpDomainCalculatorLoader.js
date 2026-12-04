// @ts-check
/**
 * pdpDomainCalculatorLoader.js
 * ---------------------------------------------------------------------------
 * Despacho contextual del calculador PDP por dominio físico real (SLICE-V25-B03).
 * - Para `bombeo`: carga diferida dynamic `import('./slurryEngine.js')`.
 * - Para verticales configurables (clasificación / flotación / filtración):
 *   calcula sugerencia rápida contextual sin arrastrar `slurryEngine.js`.
 * - Para los 5 SKUs de unidad fija (`fixed_unit`): omite el diálogo global.
 */

const FIXED_UNIT_SKU_IDS = Object.freeze([
  'SMAT-LAB-MARCY-1000',
  'SMAT-LAB-VASO-1000',
  'SMAT-LAB-TAMIZ-ASTM',
  'SMAT-LAB-TAMIZADOR',
  'SMAT-LAB-PLATO-TENT',
]);

/**
 * @param {string} skuId
 * @param {number} [sizeCount=1]
 */
export function isFixedUnitPdpSku(skuId, sizeCount = 1) {
  return sizeCount <= 1 && FIXED_UNIT_SKU_IDS.includes(String(skuId || ''));
}

const VERTICAL_HUB_LINKS = Object.freeze({
  clasificacion: { es: '/clasificacion/', en: '/en/classification/' },
  flotacion: { es: '/flotacion/', en: '/en/flotation/' },
  filtracion: { es: '/filtracion/', en: '/en/filtration/' },
  control: { es: '/control-de-procesos/', en: '/en/process-control/' },
});

/**
 * Vincula el calculador modal solo para SKUs configurables con enlace de dominio real.
 * @param {{
 *   root: HTMLElement,
 *   sizeSelect: HTMLSelectElement | null,
 *   matSelect: HTMLSelectElement | null,
 *   syncControls: () => void,
 *   lang: 'es' | 'en',
 *   vertical: string,
 *   skuId: string,
 * }} opts
 */
export function bindPdpDomainCalculator({ root, sizeSelect, matSelect, syncControls, lang, vertical, skuId }) {
  const sizeCount = sizeSelect?.options?.length || 1;
  if (isFixedUnitPdpSku(skuId, sizeCount)) return;

  const calcTrigger = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-calc-trigger]'));
  const calcDialog = /** @type {HTMLDialogElement | null} */ (root.querySelector('[data-pdp-calc-dialog]'));
  if (!calcTrigger || !calcDialog || calcTrigger.dataset.calcBound === '1') return;

  const calcClose = /** @type {HTMLElement | null} */ (calcDialog.querySelector('[data-pdp-calc-close]'));
  const calcApply = /** @type {HTMLElement | null} */ (calcDialog.querySelector('[data-pdp-calc-apply]'));
  const calcResult = /** @type {HTMLElement | null} */ (calcDialog.querySelector('[data-pdp-calc-result]'));
  let lastSuggestion = { series: sizeSelect?.value || '6x4', material: matSelect?.value || 'A05' };

  const evaluate = async () => {
    if (!calcResult) return;
    const flowM3H = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-flow'))?.value) || 180;
    const solidsWeightPercent = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-cw'))?.value) || 45;
    const particleSizeD80Microns = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-d80'))?.value) || 250;
    const pH = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-ph'))?.value) || 7.5;

    if (vertical === 'bombeo' || !VERTICAL_HUB_LINKS[/** @type {keyof typeof VERTICAL_HUB_LINKS} */ (vertical)]) {
      const { calculateSlurryMetrics } = await import('./slurryEngine.js');
      const series = flowM3H > 320 ? '8x6' : (flowM3H > 140 ? '6x4' : (flowM3H > 70 ? '4x3' : '3x2'));
      const m = calculateSlurryMetrics({ flowM3H, solidsWeightPercent, particleSizeD80Microns, pipeSeries: series, pH });
      const recMat = pH < 4.5 ? 'A49' : (particleSizeD80Microns < 150 ? 'R55' : 'A05');
      lastSuggestion = { series, material: recMat };
      calcResult.textContent = lang === 'en'
        ? `Recommended: Series ${series} · Alloy ${recMat} (SG ${m.slurrySpecificGravity.toFixed(2)}, velocity ${m.velocityMs.toFixed(2)} m/s)`
        : `Sugerencia: Serie ${series} · Aleación ${recMat} (SG ${m.slurrySpecificGravity.toFixed(2)}, velocidad ${m.velocityMs.toFixed(2)} m/s)`;
      return;
    }

    const firstOpt = sizeSelect?.options?.[0]?.value || '';
    const recMat = pH < 4.5 ? 'A49' : (matSelect?.value || 'PU');
    lastSuggestion = { series: firstOpt, material: recMat };
    const hub = VERTICAL_HUB_LINKS[/** @type {keyof typeof VERTICAL_HUB_LINKS} */ (vertical)];
    calcResult.textContent = lang === 'en'
      ? `Suggested profile for ${solidsWeightPercent}% Cw & pH ${pH}: ${recMat}. Full multiparameter sizing available at ${hub.en}`
      : `Perfil sugerido para ${solidsWeightPercent}% Cw y pH ${pH}: ${recMat}. Simulador completo del área en ${hub.es}`;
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
  calcApply?.addEventListener('click', () => {
    if (sizeSelect && Array.from(sizeSelect.options).some((o) => o.value === lastSuggestion.series)) {
      sizeSelect.value = lastSuggestion.series;
    }
    if (matSelect && Array.from(matSelect.options).some((o) => o.value === lastSuggestion.material)) {
      matSelect.value = lastSuggestion.material;
    }
    syncControls();
    closeCalc();
  });
}
