// @ts-check
/**
 * pdpDomainCalculatorLoader.js
 * ---------------------------------------------------------------------------
 * Despacho contextual del calculador PDP por dominio físico real (SLICE-V26-A06).
 * - Para `fixed_unit` / `engineering_rfq`: omite el modal paramétrico.
 * - Para `bombeo`: carga diferida dynamic `import('./slurryEngine.js')`.
 * - Para `clasificacion`, `flotacion`, `filtracion`, `control`: reglas estrictas del dominio
 *   (cero fórmulas de bombeo ni hierro A49 fuera de bombas) y enlace HTML `<a>` al simulador.
 */

const LEGACY_FIXED_UNIT_SKU_IDS = Object.freeze([
  'SMAT-LAB-MARCY-1000',
  'SMAT-LAB-VASO-1000',
  'SMAT-LAB-ROTAP-MECH',
  'SMAT-LAB-PLATO-TENT',
  'SMAT-LAB-FILTRO-BATCH',
]);

/**
 * Determina si un SKU de PDP omite el modal calculador rápido.
 * Soporta contrato declarativo `sku.purchase_mode === 'fixed_unit'` (o `'engineering_rfq'`)
 * y mantiene compatibilidad con llamadas por `(skuId, sizeCount)`.
 * @param {string | Record<string, any>} skuOrId
 * @param {number} [sizeCount=1]
 */
export function isFixedUnitPdpSku(skuOrId, sizeCount = 1) {
  if (skuOrId && typeof skuOrId === 'object') {
    const mode = String(skuOrId.purchase_mode || '').trim();
    if (mode === 'fixed_unit' || mode === 'engineering_rfq') return true;
    const id = String(skuOrId.id || '');
    return sizeCount <= 1 && LEGACY_FIXED_UNIT_SKU_IDS.includes(id);
  }
  const idStr = String(skuOrId || '');
  return (sizeCount <= 1 && LEGACY_FIXED_UNIT_SKU_IDS.includes(idStr)) || LEGACY_FIXED_UNIT_SKU_IDS.includes(idStr);
}

const VERTICAL_HUB_LINKS = Object.freeze({
  bombeo: { es: '/bombeo/', en: '/en/pumping/', labelEs: 'Simulador completo de Bombas para Lodos →', labelEn: 'Full Slurry Pump Simulator →' },
  clasificacion: { es: '/clasificacion/', en: '/en/classification/', labelEs: 'Simulador completo de Clasificación y Cribas →', labelEn: 'Full Classification & Screens Simulator →' },
  flotacion: { es: '/flotacion/', en: '/en/flotation/', labelEs: 'Simulador completo de Flotación →', labelEn: 'Full Flotation Simulator →' },
  filtracion: { es: '/filtracion/', en: '/en/filtration/', labelEs: 'Simulador completo de Filtración →', labelEn: 'Full Filtration Simulator →' },
  control: { es: '/control-de-procesos/', en: '/en/process-control/', labelEs: 'Estación completa de Control de Procesos →', labelEn: 'Full Process Control Station →' },
});

/**
 * Evalúa recomendación estricta por vertical sin fugas de bombeo ni hierro A49 en dominios no hidráulicos.
 * @param {{ vertical?: string, flowM3H?: number, cwPct?: number, d80Um?: number, pH?: number, pressureBar?: number, sg?: number, currentMat?: string, firstSize?: string, lang?: 'es'|'en' }} [params]
 */
export function evaluateDomainCalcRecommendation({
  vertical = 'bombeo',
  flowM3H = 180,
  cwPct = 45,
  d80Um = 250,
  pH = 7.5,
  pressureBar = 8,
  sg = 2.7,
  currentMat = '',
  firstSize = '',
  lang = 'es',
} = {}) {
  const isEn = lang === 'en';
  if (vertical === 'filtracion') {
    const isAcid = pH < 4.5 || pH > 11;
    const recMat = isAcid ? 'PP' : (currentMat || 'PP');
    return {
      series: firstSize,
      material: recMat,
      text: isEn
        ? `Filter press profile (${pressureBar} bar, pH ${pH}): use ${recMat} high-chemical-resistance monofilament / PP plate.`
        : `Perfil filtración (${pressureBar} bar, pH ${pH}): se recomienda tela / placa ${recMat} resistente al pH.`,
      hubKey: 'filtracion',
    };
  }
  if (vertical === 'flotacion') {
    const recMat = d80Um > 200 ? 'U01' : (currentMat || 'R55');
    return {
      series: firstSize,
      material: recMat,
      text: isEn
        ? `Flotation circuit (${flowM3H} m³/h pulp, d80 ${d80Um} µm): recommended wear elastomer ${recMat}.`
        : `Circuito flotación (${flowM3H} m³/h pulpa, d80 ${d80Um} µm): elastómero recomendado ${recMat}.`,
      hubKey: 'flotacion',
    };
  }
  if (vertical === 'clasificacion') {
    const recMat = currentMat === 'SiC' || (cwPct >= 50 && d80Um <= 106) ? (currentMat || 'U01') : 'U01';
    return {
      series: firstSize,
      material: recMat,
      text: isEn
        ? `Classification / screen target (d50c/opening ${d80Um} µm, ${cwPct}% Cw, SG ${sg}): recommended lining/mesh ${recMat}.`
        : `Clasificación / criba (corte ${d80Um} µm, ${cwPct}% Cw, SG ${sg}): compuesto recomendado ${recMat}.`,
      hubKey: 'clasificacion',
    };
  }
  if (vertical === 'control') {
    const recMat = currentMat || 'SS304';
    return {
      series: firstSize,
      material: recMat,
      text: isEn
        ? `Process metrology setup (${d80Um} µm / ${cwPct}% solids): verified hardware specification ${recMat}.`
        : `Metrología de procesos (${d80Um} µm / ${cwPct}% sólidos): especificación verificada ${recMat}.`,
      hubKey: 'control',
    };
  }
  return {
    series: firstSize || '6x4',
    material: currentMat || 'A05',
    text: '',
    hubKey: 'bombeo',
  };
}

/**
 * Vincula el calculador modal solo para SKUs configurables con enlace de dominio real.
 * @param {{
 *   root: HTMLElement,
 *   sizeSelect: HTMLSelectElement | null,
 *   matSelect: HTMLSelectElement | HTMLInputElement | null,
 *   syncControls: () => void,
 *   lang: 'es' | 'en',
 *   vertical: string,
 *   skuId: string,
 *   purchaseMode?: string,
 * }} opts
 */
export function bindPdpDomainCalculator({ root, sizeSelect, matSelect, syncControls, lang, vertical, skuId, purchaseMode = '' }) {
  const sizeCount = sizeSelect instanceof HTMLSelectElement ? sizeSelect.options.length : 1;
  if (isFixedUnitPdpSku({ id: skuId, purchase_mode: purchaseMode }, sizeCount)) return;

  const calcTrigger = /** @type {HTMLElement | null} */ (root.querySelector('[data-pdp-calc-trigger]'));
  const calcDialog = /** @type {HTMLDialogElement | null} */ (root.querySelector('[data-pdp-calc-dialog]'));
  if (!calcTrigger || !calcDialog || calcTrigger.dataset.calcBound === '1') return;

  const calcClose = /** @type {HTMLElement | null} */ (calcDialog.querySelector('[data-pdp-calc-close]'));
  const calcApply = /** @type {HTMLElement | null} */ (calcDialog.querySelector('[data-pdp-calc-apply]'));
  const calcResult = /** @type {HTMLElement | null} */ (calcDialog.querySelector('[data-pdp-calc-result]'));
  const defaultFirstSize = sizeSelect instanceof HTMLSelectElement ? (sizeSelect.options?.[0]?.value || '') : '';
  let lastSuggestion = { series: sizeSelect?.value || defaultFirstSize || '6x4', material: matSelect?.value || 'A05' };

  const renderResultWithHubLink = (summaryText, hubKey) => {
    if (!calcResult) return;
    const hub = VERTICAL_HUB_LINKS[/** @type {keyof typeof VERTICAL_HUB_LINKS} */ (hubKey)] || VERTICAL_HUB_LINKS.bombeo;
    const span = calcDialog.ownerDocument.createElement('span');
    span.textContent = `${summaryText} `;
    const link = calcDialog.ownerDocument.createElement('a');
    link.href = lang === 'en' ? hub.en : hub.es;
    link.className = 'smat-pdp-calc-hub-link';
    link.textContent = lang === 'en' ? hub.labelEn : hub.labelEs;
    calcResult.replaceChildren(span, link);
  };

  const evaluate = async () => {
    if (!calcResult) return;
    const flowM3H = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-flow'))?.value) || 180;
    const solidsWeightPercent = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-cw'))?.value) || 45;
    const particleSizeD80Microns = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-d80'))?.value) || 250;
    const pH = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-ph'))?.value) || 7.5;
    const pressureBar = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-press'))?.value) || 8;
    const sg = Number(/** @type {HTMLInputElement|null} */ (calcDialog.querySelector('#pdp-calc-sg'))?.value) || 2.7;

    if (vertical === 'bombeo' || !VERTICAL_HUB_LINKS[/** @type {keyof typeof VERTICAL_HUB_LINKS} */ (vertical)]) {
      const { calculateSlurryMetrics } = await import('./slurryEngine.js');
      const series = flowM3H > 320 ? '8x6' : (flowM3H > 140 ? '6x4' : (flowM3H > 70 ? '4x3' : '3x2'));
      const m = calculateSlurryMetrics({ flowM3H, solidsWeightPercent, particleSizeD80Microns, pipeSeries: series, pH });
      const recMat = pH < 4.5 ? 'A49' : (particleSizeD80Microns < 150 ? 'R55' : 'A05');
      lastSuggestion = { series, material: recMat };
      const msg = lang === 'en'
        ? `Recommended: Series ${series} · Alloy ${recMat} (SG ${m.slurrySpecificGravity.toFixed(2)}, velocity ${m.velocityMs.toFixed(2)} m/s).`
        : `Sugerencia: Serie ${series} · Aleación ${recMat} (SG ${m.slurrySpecificGravity.toFixed(2)}, velocidad ${m.velocityMs.toFixed(2)} m/s).`;
      renderResultWithHubLink(msg, 'bombeo');
      return;
    }

    const domainRec = evaluateDomainCalcRecommendation({
      vertical,
      flowM3H,
      cwPct: solidsWeightPercent,
      d80Um: particleSizeD80Microns,
      pH,
      pressureBar,
      sg,
      currentMat: matSelect?.value || '',
      firstSize: defaultFirstSize,
      lang,
    });
    lastSuggestion = { series: domainRec.series, material: domainRec.material };
    renderResultWithHubLink(domainRec.text, domainRec.hubKey);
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
    if (sizeSelect instanceof HTMLSelectElement && Array.from(sizeSelect.options).some((o) => o.value === lastSuggestion.series)) {
      sizeSelect.value = lastSuggestion.series;
    }
    if (matSelect instanceof HTMLSelectElement && Array.from(matSelect.options).some((o) => o.value === lastSuggestion.material)) {
      matSelect.value = lastSuggestion.material;
    } else if (matSelect && 'value' in matSelect && lastSuggestion.material) {
      matSelect.value = lastSuggestion.material;
    }
    syncControls();
    closeCalc();
  });
}
