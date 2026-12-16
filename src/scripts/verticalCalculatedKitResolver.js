// @ts-check
/**
 * verticalCalculatedKitResolver.js
 * ---------------------------------------------------------------------------
 * Resolutor puro Zero-DOM (`SLICE-V22-B01`) para transformar la configuración
 * calculada en cada vertical (`bombeo`, `clasificacion`, `flotacion`, `filtracion`,
 * `control`) en partidas comprables reales con talla/serie, aleación, cantidad y
 * etiqueta legible para humanos (sin exponer códigos internos SMAT-FILT-*).
 */

import { getQuickProductsCatalog } from './quickProductsCatalog.js';
import { SMAT_CART_LABELS } from './i18nDomainLabels.js';
import { validateEngineeringMemo } from './commercialLineContract.js';

/**
 * Resuelve la masa unitaria real (kg) de un SKU desde el catalogo SSOT segun talla/serie.
 * Devuelve null si el SKU no declara masa medica (p. ej. equipo especial sin peso publicado).
 * @param {string} skuId
 * @param {string} [size='']
 * @returns {number | null}
 */
function resolveCatalogUnitWeightKg(skuId, size = '') {
  const idUpper = String(skuId || '').trim().toUpperCase();
  if (!idUpper) return null;
  const catalog = getQuickProductsCatalog();
  const sku = catalog.find((entry) => String(entry?.id || '').trim().toUpperCase() === idUpper);
  if (!sku) return null;

  const map = sku.variant_matrix?.mass_by_size_kg;
  const rawSize = String(size || '').trim();
  if (map && typeof map === 'object') {
    if (rawSize && Object.prototype.hasOwnProperty.call(map, rawSize)) {
      const val = Number(map[rawSize]);
      return Number.isFinite(val) && val > 0 ? val : null;
    }
    const norm = rawSize.toLowerCase().replace(/\s+/g, '');
    const inchMapped = norm.replace(/"/g, 'in').replace(/cm³/g, 'ml');
    for (const [k, rawV] of Object.entries(map)) {
      const kNorm = String(k).toLowerCase().replace(/\s+/g, '');
      if (
        norm &&
        (kNorm === norm ||
          kNorm === inchMapped ||
          norm.startsWith(kNorm) ||
          (kNorm.endsWith('mm') && norm.includes(kNorm.slice(0, -2))))
      ) {
        const val = Number(rawV);
        return Number.isFinite(val) && val > 0 ? val : null;
      }
    }
  }
  const baseMass = Number(sku.mass_kg);
  return Number.isFinite(baseMass) && baseMass > 0 ? baseMass : null;
}

/**
 * Resuelve el régimen de suministro canónico del SKU desde `quick_checkout_Catalog.json` (cero hardcodeos).
 * @param {string} skuId
 * @returns {'cotizacion_directa' | 'ingenieria_proyecto'}
 */
function resolveCatalogStockRegime(skuId) {
  const idUpper = String(skuId || '').trim().toUpperCase();
  if (!idUpper) return 'cotizacion_directa';
  const sku = getQuickProductsCatalog().find((entry) => String(entry?.id || '').trim().toUpperCase() === idUpper);
  const raw = String(sku?.stock_regime || sku?.availability_regime || 'cotizacion_directa').toLowerCase();
  return raw === 'ingenieria_proyecto' || raw === 'bajo_proyecto' ? 'ingenieria_proyecto' : 'cotizacion_directa';
}

/**
 * Hidrata pesos reales y régimen SSOT desde el catálogo sobre todas las partidas generadas por una vertical.
 * Aplica retículo monótono `incoming.unitWeightKg ?? catalogMass` (cero imputaciones artificiales).
 * @template {{ id: string, size?: string, unitWeightKg?: number | null, stockRegime?: string }} T
 * @param {T[]} items
 * @returns {Array<T & { unitWeightKg: number | null, stockRegime: 'cotizacion_directa' | 'ingenieria_proyecto' }>}
 */
function attachCatalogWeights(items = []) {
  return items.map((item) => ({
    ...item,
    unitWeightKg: item.unitWeightKg ?? resolveCatalogUnitWeightKg(item.id, item.size),
    stockRegime: resolveCatalogStockRegime(item.id),
  }));
}

/**
 * Normaliza la clave de vertical.
 * @param {string} [rawVertical='bombeo']
 * @returns {'bombeo' | 'clasificacion' | 'flotacion' | 'filtracion' | 'control'}
 */
function normalizeVerticalKey(rawVertical = 'bombeo') {
  const k = String(rawVertical || 'bombeo').trim().toLowerCase();
  if (k === 'clasificacion' || k === 'classification') return 'clasificacion';
  if (k === 'flotacion' || k === 'flotation') return 'flotacion';
  if (k === 'filtracion' || k === 'filtration') return 'filtracion';
  if (k === 'control' || k === 'control_procesos' || k === 'process_control' || k === 'metrology') return 'control';
  return 'bombeo';
}

/**
 * Mapea diámetro de hidrociclón Dc (mm) o clave serie a etiqueta comercial `D6`..`D20`.
 * @param {unknown} rawSeriesOrDc
 * @returns {string}
 */
function resolveCycloneSeriesLabel(rawSeriesOrDc) {
  const s = String(rawSeriesOrDc || '').trim().toUpperCase();
  if (/^D(6|10|15|20)$/.test(s)) return s;
  const n = Number(s);
  if (n >= 450) return 'D20';
  if (n >= 320) return 'D15';
  if (n >= 220) return 'D10';
  if (n > 0) return 'D6';
  return 'D15';
}

/**
 * Mapea clave de material técnica o de formulario a código de aleación/elastómero SMAT.
 * @param {unknown} rawMat
 * @param {string} [fallback='A05']
 * @returns {string}
 */
function normalizeKitMaterialCode(rawMat, fallback = 'A05') {
  const raw = String(rawMat || '').trim().toUpperCase();
  if (!raw) return fallback;
  if (raw.includes('R55') || raw.includes('HULE') || raw.includes('RUBBER')) return 'R55';
  if (raw.includes('U01') || raw.includes('POLI') || raw.includes('PU') || raw.includes('URET')) return 'U01';
  if (raw.includes('SIC') || raw.includes('CERAM')) return 'SiC';
  if (raw.includes('SS304') || raw.includes('INOX')) return 'SS304';
  if (raw.includes('PP') || raw.includes('POLIPROP')) return 'PP';
  if (raw.includes('A05') || raw.includes('CR27') || raw.includes('ALTO_CROMO')) return 'A05';
  return raw;
}

/**
 * Resuelve dinámicamente el kit sugerido a partir de las variables calculadas en cada vertical.
 * Dos combinaciones de inputs producen SKUs, tallas, materiales o cantidades distintas.
 *
 * @param {string} vertical
 * @param {Record<string, any>} [state={}]
 * @param {'es' | 'en'} [lang='es']
 * @returns {{
 *   vertical: string,
 *   seriesLabel: string,
 *   materialCode: string,
 *   ctaLabel: string,
 *   items: Array<{
 *     id: string,
 *     code: string,
 *     titleEs: string,
 *     titleEn: string,
 *     defaultMaterial: string,
 *     size: string,
 *     qty: number,
 *     unitWeightKg: number | null,
 *     stockRegime: string
 *   }>,
 *   engineeringMemo?: Record<string, any> | null
 * }}
 */
export function resolveCalculatedKitFromState(vertical = 'bombeo', state = {}, lang = 'es') {
  const vKey = normalizeVerticalKey(vertical);
  const isEn = String(lang).toLowerCase() === 'en';
  const s = state && typeof state === 'object' ? state : {};

  if (vKey === 'bombeo') {
    const series = String(s.pipeSeries || s.serie || s.pipeSize || '6x4').trim() || '6x4';
    const d80 = Number(s.d80Microns ?? s.particleSizeD80Microns ?? 180);
    const flow = Number(s.flowM3H ?? 180);
    const solids = Number(s.solidsWeightPercent ?? 45);
    const ph = Number(s.slurryPh ?? 7);
    let defaultMat = 'A05';
    if (Number.isFinite(ph) && (ph < 4.5 || ph > 10.5)) defaultMat = 'U01';
    else if (Number.isFinite(d80) && d80 <= 120 && solids <= 42) defaultMat = 'R55';
    const mat = normalizeKitMaterialCode(s.materialKey || s.material, defaultMat);
    const sealBranch = String(s.sealBranch || '').toLowerCase();
    const qty = Number.isFinite(flow) && flow >= 850 ? 2 : 1;

    const items = attachCatalogWeights([
      {
        id: 'SMAT-PUMP-WETKIT-554',
        code: 'LOTE-554',
        titleEs: `Juego de Desgaste 5-5-4 Bomba Lodos ${series} (${mat})`,
        titleEn: `5-5-4 Slurry Pump Wet-End Lot ${series} (${mat})`,
        defaultMaterial: mat,
        size: series,
        qty,
        unitWeightKg: null,
        stockRegime: 'cotizacion_directa',
      },
      sealBranch.includes('expeller') || Number(s.dischargeHeadM ?? 0) <= 35
        ? {
            id: 'SMAT-PUMP-EXPELLER-KIT',
            code: 'EXP-SECO',
            titleEs: `Kit Sellado Seco Expeller ${series}`,
            titleEn: `Dry Expeller Seal Kit ${series}`,
            defaultMaterial: mat,
            size: series,
            qty: 1,
            unitWeightKg: null,
            stockRegime: 'cotizacion_directa',
          }
        : {
            id: 'SMAT-PUMP-BRG-005M',
            code: 'DAM005',
            titleEs: `Cartucho de Rodamientos Uso Rudo ${series}`,
            titleEn: `Heavy-Duty Bearing Assembly ${series}`,
            defaultMaterial: 'SAE4140',
            size: series,
            qty: 1,
            unitWeightKg: null,
            stockRegime: 'cotizacion_directa',
          },
    ]);

    const ctaLabel = isEn
      ? `+ Add ${series} ${mat} Kit & Attach Engineering Memo`
      : `+ Adjuntar memoria técnica al ítem (${series} ${mat})`;
    const engineeringMemo = validateEngineeringMemo({
      domain: 'bombeo',
      engineId: 'pumpAssemblyAndDriveEngine',
      physicsSimulated: true,
      summary: { series, material: mat, flowM3H: flow, d80Microns: d80 },
    });
    return { vertical: vKey, seriesLabel: series, materialCode: mat, ctaLabel, engineeringMemo, items };
  }

  if (vKey === 'clasificacion') {
    const dcLabel = resolveCycloneSeriesLabel(s.cycloneSeries || s.cycloneDiameterMm || s.serie);
    const mat = normalizeKitMaterialCode(s.materialKey || s.liner || s.material, 'SiC');
    const aperture = Number(s.apertureMm ?? 0.5);
    const roleCyc = String(s.roleId || '').toLowerCase();
    const preferScreenFirst = roleCyc.includes('malla') || aperture >= 0.8;
    const screenSku = aperture >= 1.5
      ? {
          id: 'SMAT-SCR-MOD-1X1',
          code: 'MOD-1X1',
          titleEs: `Paneles Modulares Poliuretano 1'x1' (${aperture.toFixed(2)} mm)`,
          titleEn: `Modular Polyurethane Screen Panels 1'x1' (${aperture.toFixed(2)} mm)`,
          defaultMaterial: 'U01',
          size: `${aperture.toFixed(2)} mm`,
          qty: 1,
          unitWeightKg: null,
          stockRegime: 'cotizacion_directa',
        }
      : {
          id: 'SMAT-SCR-TH48-30',
          code: 'TH48-30',
          titleEs: `Mallas Finas Uretano TH48-30 (${aperture.toFixed(2)} mm)`,
          titleEn: `TH48-30 Fine Urethane Screens (${aperture.toFixed(2)} mm)`,
          defaultMaterial: 'U01',
          size: `${aperture.toFixed(2)} mm`,
          qty: 1,
          unitWeightKg: null,
          stockRegime: 'cotizacion_directa',
        };
    const cycSku = {
      id: 'SMAT-CYC-D6-D20',
      code: `CYC-${dcLabel}`,
      titleEs: `Hidrociclón ${dcLabel} y Boquillas Ápex (${mat})`,
      titleEn: `Hydrocyclone ${dcLabel} & Apex Spigots (${mat})`,
      defaultMaterial: mat,
      size: dcLabel,
      qty: 1,
      unitWeightKg: null,
      stockRegime: 'cotizacion_directa',
    };
    const items = attachCatalogWeights(preferScreenFirst ? [screenSku, cycSku] : [cycSku, screenSku]);
    const ctaLabel = isEn
      ? `+ Add ${dcLabel} ${mat} Classification Kit to Requisition`
      : `+ Agregar kit Clasificación ${dcLabel} (${mat}) a Tu Requisición`;
    const engineeringMemo = validateEngineeringMemo({
      domain: 'clasificacion',
      engineId: 'hydrocyclonePlittCutPoint',
      physicsSimulated: true,
      summary: { cycloneSeries: dcLabel, apertureMm: aperture, material: mat },
    });
    return { vertical: vKey, seriesLabel: dcLabel, materialCode: mat, ctaLabel, engineeringMemo, items };
  }

  if (vKey === 'flotacion') {
    const rawDia = Number(s.rotorDiaM ?? 0.61);
    const rawSerie = String(s.cellVolumeKey || s.serie || '').trim();
    let cellSize = '#24 (100 ft³)';
    if (rawSerie.includes('50') || rawSerie.includes('18') || rawDia <= 0.5) cellSize = '#18 SP (50 ft³)';
    else if (rawSerie.includes('300') || rawSerie.includes('30') || rawDia >= 0.7) cellSize = '#30 (300 ft³)';
    const solidsCw = Number(s.solidsWeightPercent ?? 35);
    const mat = normalizeKitMaterialCode(s.materialKey || s.material, solidsCw >= 42 ? 'R55' : 'U01');

    const items = attachCatalogWeights([
      {
        id: 'SMAT-FLOT-MECH-18SP',
        code: 'FLOT-MECH',
        titleEs: `Mecanismo Suspendido Flotación ${cellSize} (${mat})`,
        titleEn: `Suspended Flotation Mechanism ${cellSize} (${mat})`,
        defaultMaterial: mat,
        size: cellSize,
        qty: 1,
        unitWeightKg: null,
        stockRegime: resolveCatalogStockRegime('SMAT-FLOT-MECH-18SP'),
      },
    ]);
    const ctaLabel = isEn
      ? `+ Add ${cellSize} ${mat} Flotation Mechanism to Requisition`
      : `+ Agregar Mecanismo ${cellSize} (${mat}) a Tu Requisición`;
    const engineeringMemo = validateEngineeringMemo({
      domain: 'flotacion',
      engineId: 'flotationHydrodynamics',
      physicsSimulated: true,
      summary: { cellSize, solidsCw, material: mat },
    });
    return { vertical: vKey, seriesLabel: cellSize, materialCode: mat, ctaLabel, engineeringMemo, items };
  }

  if (vKey === 'filtracion') {
    const plateWidth = Number(s.plateWidthMm ?? s.plate_mm ?? 1200) || 1200;
    const pressureBar = Number(s.feedPressureBar ?? 12) || 12;
    const clogged = Number(s.cloggedPortsCount ?? 0) || 0;
    const sizeLabel = `${plateWidth}x${plateWidth} mm`;
    const needsShifter = plateWidth >= 1200 || pressureBar >= 15 || clogged > 0;
    const items = [
      {
        id: 'SMAT-FILT-CLOTH-PLATE',
        code: `PP-${plateWidth}`,
        titleEs: `Placas Polipropileno y Telas ${sizeLabel} (16 bar)`,
        titleEn: `16-bar Polypropylene Plates & Filter Cloths ${sizeLabel}`,
        defaultMaterial: 'PP',
        size: sizeLabel,
        qty: plateWidth >= 1500 ? 2 : 1,
        unitWeightKg: null,
        stockRegime: resolveCatalogStockRegime('SMAT-FILT-CLOTH-PLATE'),
      },
    ];
    if (needsShifter) {
      items.push({
        id: 'SMAT-FILT-SHIFTER-CHAIN',
        code: 'SHIFTER',
        titleEs: `Mecanismo Corre-Placas y Cadenas (${sizeLabel})`,
        titleEn: `Plate Shifter Mechanism & Chains (${sizeLabel})`,
        defaultMaterial: 'Cr27',
        size: sizeLabel,
        qty: 1,
        unitWeightKg: null,
        stockRegime: resolveCatalogStockRegime('SMAT-FILT-SHIFTER-CHAIN'),
      });
    }
    const ctaLabel = isEn
      ? `+ Add ${sizeLabel} Filter Pack & Attach Engineering Memo`
      : `+ Adjuntar memoria técnica al ítem (${sizeLabel})`;
    const engineeringMemo = validateEngineeringMemo({
      domain: 'filtracion',
      engineId: 'filterPressDeWatering',
      physicsSimulated: true,
      summary: { plateWidthMm: plateWidth, pressureBar, cloggedPorts: clogged },
    });
    return { vertical: vKey, seriesLabel: sizeLabel, materialCode: 'PP', ctaLabel, engineeringMemo, items: attachCatalogWeights(items) };
  }

  // Control de procesos / laboratorio metalúrgico
  const targetP80 = Number(s.targetP80Microns ?? 150);
  const frameIn = Number(s.frameDiameterInches ?? 8) >= 12 ? '12"' : '8"';
  const roleCtrl = String(s.roleId || '').toLowerCase();
  const items = [];
  if (roleCtrl.includes('filtro_batch')) {
    items.push({
      id: 'SMAT-LAB-FILTRO-BATCH',
      code: 'BATCH-LAB',
      titleEs: 'Filtro Batch de Presión de Laboratorio (60–100 psi)',
      titleEn: 'Laboratory Batch Pressure Filter (60–100 psi)',
      defaultMaterial: 'SS304',
      size: '100 psi',
      qty: 1,
      unitWeightKg: null,
      stockRegime: 'cotizacion_directa',
    });
  } else {
    items.push(
      {
        id: 'SMAT-LAB-MARCY-1000',
        code: 'MARCY-1000',
        titleEs: 'Balanza Marcy de Densidad de Pulpa (12 Carátulas)',
        titleEn: 'Marcy Pulp Density Scale (12 Dials)',
        defaultMaterial: 'SS304',
        size: '1000 cm³',
        qty: 1,
        unitWeightKg: null,
        stockRegime: 'cotizacion_directa',
      },
      {
        id: 'SMAT-LAB-TAMIZ-E11',
        code: `ASTM-${frameIn}`,
        titleEs: `Juego Tamices Certificados ASTM E11 ${frameIn} (P80 ${targetP80} µm)`,
        titleEn: `Certified ASTM E11 Sieve Stack ${frameIn} (P80 ${targetP80} µm)`,
        defaultMaterial: 'SS304',
        size: `${frameIn} · ${targetP80} µm`,
        qty: 1,
        unitWeightKg: null,
        stockRegime: 'cotizacion_directa',
      }
    );
  }
  const ctaLabel = isEn
    ? `+ Add Lab & Sieve Kit (${frameIn}, P80 ${targetP80} µm) & Attach Engineering Memo`
    : `+ Adjuntar memoria técnica al ítem (${frameIn}, P80 ${targetP80} µm)`;
  const engineeringMemo = validateEngineeringMemo({
    domain: 'control',
    engineId: 'astmSieveMetrology',
    physicsSimulated: true,
    summary: { frameIn, targetP80Microns: targetP80 },
  });
  return { vertical: vKey, seriesLabel: frameIn, materialCode: 'SS304', ctaLabel, engineeringMemo, items: attachCatalogWeights(items) };
}

/**
 * Lee los parámetros visibles actuales en una raíz DOM de vertical para alimentar `resolveCalculatedKitFromState`.
 * @param {any} root
 * @param {string} vertical
 * @returns {Record<string, any>}
 */
export function readVerticalTelemetryFromDom(root, vertical = 'bombeo') {
  if (!root || typeof root.querySelector !== 'function') return {};
  const valOf = (/** @type {string} */ sel) => {
    const el = root.querySelector(sel);
    return el && 'value' in el ? el.value : '';
  };
  const vKey = normalizeVerticalKey(vertical);
  if (vKey === 'bombeo') {
    return {
      pipeSeries: valOf('#wb-pipe-size, #pump-series-select, [data-kit-series-select]'),
      materialKey: valOf('#trib-mat-select, #wb-material, [data-kit-material-select]'),
      flowM3H: Number(valOf('#slider-flow')) || undefined,
      solidsWeightPercent: Number(valOf('#slider-solids')) || undefined,
    };
  }
  if (vKey === 'clasificacion') {
    return {
      cycloneDiameterMm: Number(valOf('#wb-cyc-series')) || undefined,
      liner: valOf('#wb-cyc-liner'),
      apertureMm: Number(valOf('#csr-aperture-mm')) || undefined,
      roleId: valOf('#wb-role-cyc'),
    };
  }
  if (vKey === 'flotacion') {
    return {
      rotorDiaM: Number(valOf('#wb-flot-dia')) || undefined,
      solidsWeightPercent: Number(valOf('#wb-flot-cw')) || undefined,
      materialKey: valOf('[data-kit-material-select]'),
    };
  }
  if (vKey === 'filtracion') {
    return {
      plateWidthMm: Number(valOf('#filt-plate-width')) || undefined,
      feedPressureBar: Number(valOf('#wb-filt-pressure')) || undefined,
      cloggedPortsCount: Number(valOf('#wb-filt-clogged')) || 0,
    };
  }
  return {
    roleId: valOf('#wb-role-ctrl'),
    targetP80Microns: Number(valOf('#wb-ctrl-p80')) || undefined,
    frameDiameterInches: Number(valOf('#wb-ctrl-sieve-frame')) || undefined,
  };
}

/**
 * Sincroniza la etiqueta legible del CTA `[data-add-calculated-kit]` y el checklist monótono de partidas.
 * @param {any} root
 * @param {string} vertical
 * @param {Record<string, any>} [telemetry]
 * @param {'es' | 'en'} [lang='es']
 */
export function syncVerticalKitButtonLabels(root, vertical, telemetry = undefined, lang = 'es') {
  if (!root || typeof root.querySelectorAll !== 'function') return null;
  const isEn = String(lang).toLowerCase() === 'en';
  const effectiveTelemetry = telemetry || readVerticalTelemetryFromDom(root, vertical);
  const kit = resolveCalculatedKitFromState(vertical, effectiveTelemetry, lang);
  const vKey = kit.vertical;
  const docRef = root.ownerDocument || (typeof document !== 'undefined' ? document : null);

  root.querySelectorAll('[data-add-calculated-kit]').forEach((/** @type {any} */ btn) => {
    if (!btn) return;
    const btnVert = normalizeVerticalKey(btn.getAttribute?.('data-add-calculated-kit') || vKey);
    const activeKit = btnVert === vKey ? kit : resolveCalculatedKitFromState(btnVert, effectiveTelemetry, lang);

    if (docRef && typeof docRef.createElement === 'function' && btn.parentElement) {
      let drawer = btn.parentElement.previousElementSibling;
      let host = drawer?.querySelector?.('[data-kit-checklist]') || null;
      if (!drawer || !drawer.classList?.contains?.('smat-kit-check-drawer')) {
        drawer = docRef.createElement('details');
        drawer.className = 'wb-progressive-drawer smat-kit-check-drawer';
        const summary = docRef.createElement('summary');
        summary.className = 'wb-progressive-summary';
        summary.textContent = isEn
          ? `Customize kit parts (${activeKit.items.length}) ▾`
          : `Personalizar partidas del kit (${activeKit.items.length}) ▾`;
        host = docRef.createElement('ul');
        host.className = 'smat-kit-checklist';
        host.setAttribute('data-kit-checklist', activeKit.vertical);
        drawer.appendChild(summary);
        drawer.appendChild(host);
        btn.parentElement.parentElement?.insertBefore(drawer, btn.parentElement);
      } else {
        const sumEl = drawer.querySelector('summary');
        if (sumEl) {
          sumEl.textContent = isEn
            ? `Customize kit parts (${activeKit.items.length}) ▾`
            : `Personalizar partidas del kit (${activeKit.items.length}) ▾`;
        }
      }
      if (!host) return;
      const checkedMap = activeKit.items.map(() => true);
      const syncSelectedAttr = () => {
        const selected = activeKit.items.filter((_, idx) => checkedMap[idx]);
        if (selected.length > 0) {
          btn.setAttribute('data-kit-skus', JSON.stringify(selected));
          btn.disabled = false;
        } else {
          btn.removeAttribute('data-kit-skus');
          btn.disabled = true;
        }
      };
      const renderChecklistButtons = () => {
        if (!drawer.open) {
          host.replaceChildren();
          return;
        }
        const listNodes = activeKit.items.map((item, idx) => {
          const li = docRef.createElement('li');
          li.className = 'smat-kit-check-item';
          const checkBtn = docRef.createElement('button');
          checkBtn.type = 'button';
          checkBtn.className = 'smat-kit-check-btn';
          checkBtn.setAttribute('role', 'checkbox');
          checkBtn.setAttribute('aria-checked', checkedMap[idx] ? 'true' : 'false');
          checkBtn.setAttribute('data-kit-item-check', item.id);
          checkBtn.setAttribute('data-kit-idx', String(idx));
          const massTxt = item.unitWeightKg ? `${item.unitWeightKg} kg` : (isEn ? 'mass TBD' : 'peso por confirmar');
          const title = isEn ? item.titleEn : item.titleEs;
          const boxMark = docRef.createElement('span');
          boxMark.className = 'smat-kit-check-box';
          boxMark.setAttribute('aria-hidden', 'true');
          boxMark.textContent = checkedMap[idx] ? 'X' : '';
          const txtSpan = docRef.createElement('span');
          txtSpan.textContent = `${item.qty}× ${title} (${item.size} · ${item.defaultMaterial} · ${massTxt})`;
          checkBtn.appendChild(boxMark);
          checkBtn.appendChild(txtSpan);
          checkBtn.addEventListener('click', () => {
            checkedMap[idx] = !checkedMap[idx];
            checkBtn.setAttribute('aria-checked', checkedMap[idx] ? 'true' : 'false');
            boxMark.textContent = checkedMap[idx] ? 'X' : '';
            syncSelectedAttr();
          });
          li.appendChild(checkBtn);
          return li;
        });
        host.replaceChildren(...listNodes);
      };
      syncSelectedAttr();
      if (drawer.dataset && drawer.dataset.kitToggleBound !== '1') {
        drawer.dataset.kitToggleBound = '1';
        drawer.addEventListener('toggle', renderChecklistButtons);
      }
      if (drawer.open) renderChecklistButtons();
    }

    if (btn.dataset?.kitAdding !== '1') {
      btn.textContent = activeKit.ctaLabel;
    }
  });
  return kit;
}

export function getAddedKitConfirmationLabel(lang = 'es') {
  const isEn = String(lang).toLowerCase() === 'en';
  return isEn ? `Added to ${SMAT_CART_LABELS.en.headerLabel}` : `Agregado a ${SMAT_CART_LABELS.es.headerLabel}`;
}
