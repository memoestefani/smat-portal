// @ts-check
/**
 * pdpDomainCalculators.js
 * ---------------------------------------------------------------------------
 * Lazy domain-specific physics evaluators for PDP buy-box sizing modals (`SLICE-V27-A12`).
 * Uses dynamic `import()` on `slurryEngine.js`, `tribologyAndCompatibilityEngine.js`, and
 * `mechanicalAndSeparationEngine.js` constrained by `INV-SMAT-SCI-02..53`.
 */

const VALID_PIPE_SERIES = Object.freeze(['1.5x1', '2x1.5', '3x2', '4x3', '6x4', '8x6', '10x8', '12x10', '14x12']);

/**
 * Selects closest catalog series option available for the current SKU.
 * @param {string} preferred
 * @param {string[]} [availableSizes=[]]
 * @param {string} [fallback='']
 */
function pickCompatibleSeries(preferred, availableSizes = [], fallback = '') {
  if (!Array.isArray(availableSizes) || availableSizes.length === 0) return preferred || fallback;
  if (availableSizes.includes(preferred)) return preferred;
  return availableSizes.find((s) => s === fallback) || availableSizes[0];
}

/**
 * Evaluates domain calculation asynchronously via lazy engine imports.
 * @param {{
 *   vertical?: string,
 *   flowM3H?: number,
 *   cwPct?: number,
 *   d80Um?: number,
 *   pH?: number,
 *   pressureBar?: number,
 *   sg?: number,
 *   currentMat?: string,
 *   availableSizes?: string[],
 *   availableMaterials?: string[],
 *   firstSize?: string,
 *   lang?: 'es' | 'en',
 * }} [params]
 */
export async function evaluatePdpDomainCalculationAsync({
  vertical = 'bombeo',
  flowM3H = 180,
  cwPct = 45,
  d80Um = 250,
  pH = 7.5,
  pressureBar = 8,
  sg = 2.7,
  currentMat = '',
  availableSizes = [],
  availableMaterials = [],
  firstSize = '',
  lang = 'es',
} = {}) {
  const isEn = lang === 'en';
  const safeFlow = Math.max(10, Math.min(5000, Number(flowM3H) || 180));
  const safeCw = Math.max(5, Math.min(75, Number(cwPct) || 45));
  const safeD80 = Math.max(20, Math.min(10000, Number(d80Um) || 250));
  const safePh = Math.max(1, Math.min(14, Number(pH) || 7.5));
  const safePress = Math.max(1, Math.min(25, Number(pressureBar) || 8));
  const safeSg = Math.max(1.2, Math.min(5.5, Number(sg) || 2.7));

  const chooseMaterial = (preferred) => {
    if (!Array.isArray(availableMaterials) || availableMaterials.length === 0) return preferred;
    return availableMaterials.includes(preferred) ? preferred : (availableMaterials[0] || preferred);
  };

  if (vertical === 'filtracion') {
    const { calculateFilterPressCycleCapacity } = await import('./mechanicalAndSeparationEngine.js');
    const pressRes = calculateFilterPressCycleCapacity({
      feedPressureBar: safePress,
      plateWidthMm: 1200,
      plateThicknessMm: 65,
    });
    const isAcid = safePh < 4.5 || safePh > 11;
    const rawMat = isAcid ? 'PP' : (currentMat && currentMat !== 'A49' ? currentMat : 'PP');
    const recMat = chooseMaterial(rawMat);
    const recSize = pickCompatibleSeries(firstSize || '1200x1200', availableSizes, firstSize);
    return {
      series: recSize,
      material: recMat,
      summary: isEn
        ? `Filter press (${safePress} bar, pH ${safePh}): ${recMat} plate/cloth · ~${pressRes.cyclesPerDay} cycles/day, ${pressRes.cakeMoistureTargetPct}% moisture.`
        : `Prensa (${safePress} bar, pH ${safePh}): ${recMat} · ~${pressRes.cyclesPerDay} ciclos/día, humedad ${pressRes.cakeMoistureTargetPct}%.`,
    };
  }

  if (vertical === 'flotacion') {
    const { evaluateFlotationCellHydrodynamics } = await import('./mechanicalAndSeparationEngine.js');
    const flotRes = evaluateFlotationCellHydrodynamics({
      d80Microns: Math.min(600, safeD80),
      solidsCwPct: safeCw,
    });
    const rawMat = safeD80 > 200 ? 'U01' : (currentMat || 'R55');
    const recMat = chooseMaterial(rawMat);
    const recSize = pickCompatibleSeries(firstSize, availableSizes, firstSize);
    return {
      series: recSize,
      material: recMat,
      summary: isEn
        ? `Flotation (${safeFlow} m³/h, d80 ${safeD80} µm): ${recMat} wear elastomer · N_js ${flotRes.zwieteringNjsRpm} RPM, Sb ${flotRes.sbInverseSeconds} s⁻¹.`
        : `Flotación (${safeFlow} m³/h, d80 ${safeD80} µm): elastómero ${recMat} · N_js ${flotRes.zwieteringNjsRpm} RPM, Sb ${flotRes.sbInverseSeconds} s⁻¹.`,
    };
  }

  if (vertical === 'clasificacion') {
    const { evaluateHydrocycloneCutPoint } = await import('./mechanicalAndSeparationEngine.js');
    const cycRes = evaluateHydrocycloneCutPoint({
      solidsSg: safeSg,
      apertureMm: Math.max(0.15, Math.min(25, safeD80 / 1000)),
    });
    const rawMat = currentMat === 'SiC' || (safeCw >= 50 && safeD80 <= 106) ? (currentMat || 'U01') : 'U01';
    const recMat = chooseMaterial(rawMat);
    const recSize = pickCompatibleSeries(firstSize, availableSizes, firstSize);
    return {
      series: recSize,
      material: recMat,
      summary: isEn
        ? `Classification (d80 ${safeD80} µm, ${safeCw}% Cw, SG ${safeSg}): ${recMat} compound · d50c ~${cycRes.cutPointD50cUm} µm, α=${cycRes.sharpnessAlpha}.`
        : `Clasificación (${safeD80} µm, ${safeCw}% Cw, SG ${safeSg}): compuesto ${recMat} · corte d50c ~${cycRes.cutPointD50cUm} µm, α=${cycRes.sharpnessAlpha}.`,
    };
  }

  if (vertical === 'control') {
    const { recommendAstmSieveSeries } = await import('./tribologyAndCompatibilityEngine.js');
    const sieveRec = recommendAstmSieveSeries({ d80Microns: safeD80 });
    const recMat = chooseMaterial(currentMat || 'SS304');
    const recSize = pickCompatibleSeries(firstSize, availableSizes, firstSize);
    const meshNote = sieveRec?.recommendedMesh ? ` (${sieveRec.recommendedMesh})` : '';
    return {
      series: recSize,
      material: recMat,
      summary: isEn
        ? `Process metrology (${safeD80} µm, ${safeCw}% Cw): ${recMat}${meshNote}.`
        : `Metrología (${safeD80} µm, ${safeCw}% Cw): especificación ${recMat}${meshNote}.`,
    };
  }

  const [{ calculateSlurryMetrics }, { selectOptimalMaterial }] = await Promise.all([
    import('./slurryEngine.js'),
    import('./tribologyAndCompatibilityEngine.js'),
  ]);
  const preferredSeries = safeFlow > 320 ? '8x6' : (safeFlow > 140 ? '6x4' : (safeFlow > 70 ? '4x3' : '3x2'));
  const targetSeries = pickCompatibleSeries(
    preferredSeries,
    availableSizes.length ? availableSizes : [...VALID_PIPE_SERIES],
    firstSize || '6x4'
  );
  const metrics = calculateSlurryMetrics({
    flowM3H: safeFlow,
    solidsWeightPercent: safeCw,
    particleSizeD80Microns: safeD80,
    pipeSeries: VALID_PIPE_SERIES.includes(targetSeries) ? targetSeries : '6x4',
    pH: safePh,
  });
  const tribMat = selectOptimalMaterial(safeD80, safeCw, safePh);
  const rawMat = safePh < 4.5 ? 'A49' : (tribMat.code === 'U01' && safeD80 >= 150 ? 'A05' : tribMat.code);
  const recMat = chooseMaterial(rawMat);

  return {
    series: targetSeries,
    material: recMat,
    headRatio: metrics.headDeratingFactorHr,
    efficiencyRatio: metrics.effDeratingFactorEr,
    summary: isEn
      ? `Recommended: Series ${targetSeries} · ${recMat} (SG ${metrics.slurrySpecificGravity.toFixed(2)}, v ${metrics.actualPipeVelocityMs.toFixed(2)} m/s · HR ${metrics.headDeratingFactorHr.toFixed(3)} / ηr ${metrics.effDeratingFactorEr.toFixed(3)}).`
      : `Recomendado: Serie ${targetSeries} · ${recMat} (SG ${metrics.slurrySpecificGravity.toFixed(2)}, v ${metrics.actualPipeVelocityMs.toFixed(2)} m/s · HR ${metrics.headDeratingFactorHr.toFixed(3)} / ηr ${metrics.effDeratingFactorEr.toFixed(3)}).`,
  };
}
