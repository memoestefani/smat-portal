/**
 * acuseProjectionHelpers.js — Funciones puras de proyeccion para /acuse/ y /en/thank-you/.
 * SLICE-V23-A08: Elimina fallback sintetico de bombeo (masa inventada o par acoplado fijo) fuera de dominio,
 * indexa partidas por lineKey y resuelve upsell JRP dinamico y compatible con CAPEX/OPEX.
 */
import { getQuickProductsCatalog } from './quickProductsCatalog.js';
import {
  buildLineKey,
  isMadeToOrderRegime,
  normalizeUnitWeightKg,
  SUPPLY_REGIMES,
} from './cartLineResolver.js';
import { resolveDomainMaterialSpec } from './domainMaterialSpecResolver.js';
import { formatUrgencyBandHuman } from './i18nDomainLabels.js';
import { resolveEmptyRequisitionViewState, shouldSuppressEmptyFolio } from './rfqSessionStore.js';

const PUMP_TOKENS = ['PUMP', 'WETKIT', 'AH', 'IMP', 'THROAT', 'LINER', 'DAM005', 'SEAL', 'BOMBEO'];
const NON_PUMP_DOMAIN_TOKENS = ['FLOT', 'FILT', 'CYC', 'SCREEN', 'GY', 'MARCY', 'VALV', 'MALLA', 'HIDROCICLON', 'FLOTACION', 'FILTRACION', 'METROLOG'];

/**
 * Detecta de forma determinista si las partidas del folio pertenecen a un dominio distinto a bombeo.
 */
export function isNonPumpDomain(items = [], circuitHint = '', partCode = '') {
  const hint = `${String(circuitHint || '').toUpperCase()} ${String(partCode || '').toUpperCase()}`;
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) {
    return NON_PUMP_DOMAIN_TOKENS.some((tok) => hint.includes(tok));
  }
  const hasAnyPump = list.some((it) => {
    const key = `${String(it?.id || it?.skuId || '').toUpperCase()} ${String(it?.circuit || '').toUpperCase()}`;
    return PUMP_TOKENS.some((tok) => key.includes(tok));
  });
  return !hasAnyPump;
}

/**
 * Enriquece partidas del carrito preservando metadatos existentes indexados por lineKey canonica.
 * Cero valores inventados: si un SKU no declara peso unitario, unitWeightKg permanece null.
 */
export function enrichTrayItemsPreservingMetadata(rawItems = [], existingItems = [], catalog = null) {
  const safeRaw = Array.isArray(rawItems) ? rawItems : [];
  const safeExisting = Array.isArray(existingItems) ? existingItems : [];
  const safeCatalog = Array.isArray(catalog) ? catalog : getQuickProductsCatalog();

  const existingByLineKey = new Map();
  const catalogById = new Map();

  for (const cat of safeCatalog) {
    if (cat?.id) catalogById.set(String(cat.id).trim().toUpperCase(), cat);
  }
  for (const prev of safeExisting) {
    if (!prev) continue;
    const prevKey = buildLineKey(prev);
    if (prevKey && !existingByLineKey.has(prevKey)) {
      existingByLineKey.set(prevKey, prev);
    }
  }

  return safeRaw.map((raw) => {
    const skuUpper = String(raw?.skuId || raw?.id || '').trim().toUpperCase();
    const cat = catalogById.get(skuUpper) || null;
    const lineKey = String(raw?.lineKey || '').trim() || buildLineKey({
      skuId: skuUpper,
      variantId: raw?.variantId || raw?.serie || '',
      material: raw?.material || cat?.default_material || cat?.material || '',
      supplyRegime: raw?.supplyRegime || raw?.regime || cat?.stock_regime || cat?.supplyRegime || '',
    });
    const prev = existingByLineKey.get(lineKey) || null;
    const rawWeight =
      raw?.unitWeightKg ??
      prev?.unitWeightKg ??
      cat?.mass_kg ??
      cat?.weight_kg ??
      cat?.unitWeightKg ??
      cat?.massKg;
    const unitWeightKg = normalizeUnitWeightKg(rawWeight);

    return {
      ...prev,
      ...raw,
      id: skuUpper || String(prev?.id || ''),
      skuId: skuUpper || String(prev?.skuId || ''),
      lineKey,
      qty: Math.max(1, Number(raw?.qty || prev?.qty || 1) || 1),
      nameEs: raw?.nameEs || prev?.nameEs || cat?.title_es || skuUpper,
      nameEn: raw?.nameEn || prev?.nameEn || cat?.title_en || skuUpper,
      circuit: raw?.circuit || prev?.circuit || cat?.vertical || cat?.circuit || 'bombeo',
      material: raw?.material || prev?.material || cat?.default_material || cat?.material || '',
      variantId: raw?.variantId || raw?.serie || prev?.variantId || cat?.serie || '',
      supplyRegime: raw?.supplyRegime || raw?.regime || prev?.supplyRegime || cat?.stock_regime || cat?.supplyRegime || SUPPLY_REGIMES.DIRECT_QUOTE,
      unitWeightKg,
      satLine: String(
        raw?.satLine ||
        prev?.satLine ||
        cat?.sat_line ||
        cat?.unspsc ||
        (skuUpper ? `CFDI 4.0 · ${skuUpper}` : 'CFDI 4.0')
      ).trim(),
      coupledPairSku: String(
        raw?.coupledPairSku ||
        prev?.coupledPairSku ||
        cat?.coupled_pair_sku ||
        cat?.coupledSku ||
        ''
      ).trim(),
    };
  });
}

/**
 * ViewModel puro para /acuse/ y /en/thank-you/: cero undefined y titulo ejecutivo limpio.
 * Consolidado desde acuseSheetController.js en SLICE-V24-A08.
 * @param {Record<string, any>} [input={}]
 */
export function buildAcuseViewModel(input = {}) {
  const isEn = String(input.locale || 'es').toLowerCase() === 'en';
  const items = Array.isArray(input.items) ? input.items : [];
  const hasUrlRequisition = Boolean(input.hasUrlRequisition);
  const isEmptyRequisition = shouldSuppressEmptyFolio({ items }, hasUrlRequisition);
  const emptyView = resolveEmptyRequisitionViewState({ items }, isEn ? 'en' : 'es', hasUrlRequisition);
  const leadItem = items[0] || null;

  const folio = isEmptyRequisition
    ? emptyView.emptyFolioLabel
    : String(input.folioParam || (`SMAT-${new Date().getFullYear()}-REQ`));

  const urgencia = isEmptyRequisition
    ? 'borrador'
    : String(input.urgencyParam || 'proyecto');

  const matSpec = resolveDomainMaterialSpec({
    circuit: input.circuit || leadItem?.circuit || 'bombeo',
    skuId: input.skuId || leadItem?.id || '',
    materialCode: input.material || leadItem?.material || '',
    isEmpty: isEmptyRequisition,
    locale: isEn ? 'en' : 'es',
  });

  const urgencyHeading = isEmptyRequisition
    ? ''
    : formatUrgencyBandHuman(urgencia === 'paro' ? 'PARO_DE_LINEA' : 'STOCK_SS', isEn ? 'en' : 'es');

  const itemCount = items.length;
  const dossierTitle = isEmptyRequisition || itemCount === 0
    ? (isEn ? 'FORMAL ENGINEERING REQUISITION & QUOTATION RECEIPT' : 'ACUSE FORMAL DE SOLICITUD DE COTIZACIÓN TÉCNICA')
    : (isEn
        ? `FORMAL QUOTATION RECEIPT — ${itemCount} ${itemCount === 1 ? 'ITEM' : 'ITEMS'}`
        : `ACUSE FORMAL DE SOLICITUD — ${itemCount} ${itemCount === 1 ? 'PARTIDA' : 'PARTIDAS'}`);

  return {
    isEmptyRequisition,
    hideEmptyGuide: !isEmptyRequisition,
    folio,
    urgencia,
    urgencyHeading,
    matSpec,
    dossierTitle,
    orderCodeLabel: '',
    sapPreviewText: '',
  };
}

/**
 * Formatea una fila de partida para #acuse-multi-item-tray-tbody garantizando cero 'undefined'.
 * @param {Record<string, any>} it
 * @param {Record<string, any>} itemJrp
 * @param {string} laneLabel
 * @param {boolean} isEn
 */
export function formatAcuseTrayRowHtml(it = {}, itemJrp = {}, laneLabel = '', isEn = false) {
  const safeId = String(it?.id || it?.skuId || 'SMAT-SKU').trim();
  const safeMat = String(it?.material || 'STD').trim() || 'STD';
  const safeName = String((isEn ? (it?.nameEn || it?.nameEs) : (it?.nameEs || it?.nameEn)) || safeId).trim();
  const safeSat = String(it?.satLine || `CFDI 4.0 · ${safeId}`).trim();
  const safeQty = Math.max(1, Number(it?.qty || 1) || 1);
  const coupled = String(it?.coupledPairSku || '').trim();
  const coupledPrefix = coupled ? `${coupled} · ` : '';
  const cycleText = `${coupledPrefix}${isEn ? 'Cycle' : 'Ciclo'}: T10=${itemJrp.t10InspectionDays ?? 30}d / T50=${itemJrp.t50ReorderTriggerDays ?? 90}d / T80=${itemJrp.t80CriticalChangeoutDays ?? 120}d · ${isEn ? (itemJrp.dispatchModeLabelEn || 'Direct') : (itemJrp.dispatchModeLabelEs || 'Directo')} · ${laneLabel || 'Direct'}`;
  return `
    <tr>
      <td class="acuse-cell-sku" data-label="SKU">${safeId}<br/><small>${safeMat}</small></td>
      <td data-label="${isEn ? 'Description' : 'Descripción'}"><strong>${safeName}</strong><br/><small class="acuse-cell-sat">${safeSat}</small></td>
      <td class="acuse-cell-qty" data-label="${isEn ? 'Qty' : 'Cantidad'}">${safeQty}</td>
      <td class="acuse-cell-jrp" data-label="${isEn ? 'Availability' : 'Disponibilidad'}">${cycleText}</td>
    </tr>`;
}

/**
 * Resuelve si corresponde mostrar el modulo JRP de reorden post-folio y con que SKU real del catalogo.
 * Oculto para flujos exclusivamente CAPEX / fabricacion bajo plano o dominios sin par casado catalogado.
 */
export function resolvePrimaryJrpSkuForFolio(items = [], { lane = '', lang = 'es', catalog = null } = {}) {
  const safeItems = Array.isArray(items) ? items : [];
  if (safeItems.length === 0) {
    return { visible: false, reason: 'empty_folio', skuId: '', coupledSkuId: '' };
  }
  const activeCatalog = Array.isArray(catalog) ? catalog : getQuickProductsCatalog();
  const enriched = enrichTrayItemsPreservingMetadata(safeItems, [], activeCatalog);
  const allCustomCapex = enriched.every((it) => isMadeToOrderRegime(it.supplyRegime));
  if (allCustomCapex && String(lane || '').toUpperCase() === 'OC_SAP') {
    return { visible: false, reason: 'capex_custom_engineering', skuId: '', coupledSkuId: '' };
  }
  if (isNonPumpDomain(enriched)) {
    return { visible: false, reason: 'non_pump_domain', skuId: '', coupledSkuId: '' };
  }
  const catMap = new Map(activeCatalog.map((s) => [String(s.id || '').toUpperCase(), s]));
  for (const it of enriched) {
    const skuKey = String(it.skuId || it.id || '').toUpperCase();
    const cat = catMap.get(skuKey);
    const coupled = String(it.coupledPairSku || cat?.coupled_pair_sku || '').trim();
    if (cat && coupled) {
      const coupledCat = catMap.get(coupled.toUpperCase());
      return {
        visible: true,
        reason: 'catalog_coupled_pair',
        skuId: cat.id,
        partCode: cat.part_code || cat.id,
        title: lang === 'en' ? (cat.title_en || cat.id) : (cat.title_es || cat.id),
        series: cat.serie || it.variantId || 'AH 6x4',
        material: cat.default_material || cat.material || it.material || 'A05 27% Cr',
        circuit: cat.vertical || it.circuit || 'bombeo',
        coupledSkuId: coupledCat?.id || coupled,
        coupledTitle: lang === 'en' ? (coupledCat?.title_en || coupled) : (coupledCat?.title_es || coupled),
      };
    }
  }
  return { visible: false, reason: 'no_coupled_spare', skuId: '', coupledSkuId: '' };
}

/**
 * Construye filas tabulares TSV/ERP honestas con peso nullable (S/D cuando no aplica).
 */
export function buildAcuseSapAndTsvLines(items = [], meta = {}, lang = 'es') {
  const isEs = lang !== 'en';
  const enriched = enrichTrayItemsPreservingMetadata(items);
  const sd = isEs ? 'S/D' : 'N/A';
  const header = isEs
    ? 'SKU\tLineKey\tDescripcion\tCantidad\tMaterial\tPeso_kg\tCarril'
    : 'SKU\tLineKey\tDescription\tQty\tMaterial\tWeight_kg\tLane';
  const rows = enriched.map((it) => {
    const desc = (isEs ? it.nameEs : it.nameEn) || it.id;
    const weight = it.unitWeightKg == null ? sd : String(Number(it.unitWeightKg).toFixed(1));
    return [it.id, it.lineKey, desc, String(it.qty), it.material || sd, weight, meta.lane || 'DIRECT_CFDI'].join('\t');
  });
  return [header, ...rows].join('\n');
}
