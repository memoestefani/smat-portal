// @ts-check
/**
 * acuseExportFormatters.js
 * ---------------------------------------------------------------------------
 * Serializadores puros para Acuse Formal B2B (`SLICE-V29-B01`):
 * bloque SAP texto plano, archivo Excel/SAP `.tsv` con BOM UTF-8 y
 * pasaporte JSON Anexo 22 sin dependencias del DOM.
 */

import { buildAcuseSapAndTsvLines } from './acuseProjectionHelpers.js';
import { normalizeCheckoutLane, summarizeCartMassAndFreight } from './cartLineResolver.js';
import { formatCheckoutLaneHuman } from './i18nDomainLabels.js';
import { buildStructuredWhatsAppOrderUrl } from './leadPayloadSerializer.js';
import { buildSapAnexo22ComplianceSummary } from './vendorPassportAndTradeInController.js';

/**
 * Construye el bloque de texto plano legible por SAP ERP / correo técnico.
 * @param {Record<string, any>} [opts]
 * @returns {string}
 */
export function buildAcuseSapPlaintextBlock(opts = {}) {
  const {
    isEmptyRequisition = false,
    isEn = false,
    uiLang = 'es',
    folio = 'SMAT-2026-8810',
    orderHashCode = '',
    gateClassVal = 'GENERAL_INQUIRY',
    trustBoundaryId = 'NONE',
    selectedLaneParam = 'DIRECT_CFDI',
    empresa = '',
    nombre = '',
    equipo = '',
    fullCode = '',
    trayItems = [],
    isNonPumpRequisition = false,
    matLabel = '',
    transmision = '',
    floodImm = '',
    estacion = '',
    sealLabel = '',
    nioshLabel = '',
    hidraulica = '',
    claroMm = '',
    b2Mm = '',
    deltaEtaV = '',
    pipeVelLossVal = '',
    n2Rpm = '',
    u2Ms = '',
    frKn = '',
    capCKn = '',
    l10h = '',
    structReason = '',
    metrologia = '',
  } = opts;

  if (isEmptyRequisition) {
    return isEn
      ? `FOLIO: ${folio} | STATUS: DRAFT (NO ACTIVE LINE ITEMS)\nACTION: Select spares or paste parts list in /en/quote/ before dispatching to Durango Warehouse.`
      : `FOLIO: ${folio} | ESTADO: BORRADOR SIN PARTIDAS ACTIVAS\nACCIÓN: Seleccione refacciones o pegue lista de partes en /cotizar/ antes de enviar al Almacén Durango.`;
  }

  const sapTrayLines = Array.isArray(trayItems) && trayItems.length > 0
    ? trayItems.map((it) => `LINE_ITEM: ${String(it.satLine || it.id || 'SMAT-SKU')} | QTY=${Number(it.qty) || 1}${it.coupledPairSku ? ` | COUPLED=${it.coupledPairSku}` : ''}`)
    : [];

  return [
    `FOLIO: ${folio} | ORDER_HASH: ${orderHashCode} | GATE: ${gateClassVal} | BOUNDARY: ${trustBoundaryId} | ${isEn ? 'LANE' : 'CARRIL'}: ${formatCheckoutLaneHuman(selectedLaneParam, uiLang)}`,
    `${isEn ? 'COMPANY' : 'EMPRESA'}: ${empresa} | ${isEn ? 'REQUESTER' : 'SOLICITANTE'}: ${nombre}`,
    `${isEn ? 'EQUIPMENT' : 'EQUIPO'}: ${equipo} (${fullCode})`,
    ...sapTrayLines,
    ...(isNonPumpRequisition
      ? []
      : [
        `${isEn ? 'METALLURGY & DRIVE' : 'METALURGIA Y ARREGLO'}: ${matLabel} | ${transmision} (${floodImm}) | ${estacion} (${sealLabel})${nioshLabel}`,
        `${isEn ? 'HYDRAULICS & ALTITUDE' : 'HIDRAULICA Y ALTITUD'}: ${hidraulica}`,
        `KINEMATICS: delta=${claroMm}mm (b2=${b2Mm}mm, dEtaV=-${deltaEtaV}%, dvPipe=-${pipeVelLossVal}%), n2=${n2Rpm}RPM, u2=${u2Ms}m/s, Fr=${frKn}kN, C=${capCKn}kN, L10h=${l10h}h${structReason ? ' | ' + structReason : ''}`,
      ]),
    `${isEn ? 'METROLOGY' : 'METROLOGIA'}: ${metrologia}`,
  ].join('\n');
}

/**
 * Serializa fila tabular SAP/Excel UTF-8 + partidas múltiples acopladas.
 * @param {Record<string, any>} [opts]
 * @returns {string}
 */
export function buildAcuseSapTsvExport(opts = {}) {
  const {
    uiLang = 'es',
    selectedLaneParam = 'DIRECT_CFDI',
    trayItems = [],
    rowValues = [],
  } = opts;

  const headers = [
    'Folio', 'Gate', 'Boundary', 'Empresa', 'Solicitante', 'Equipo', 'Codigo',
    'Material', 'Arreglo', 'Inmunidad_Sumidero', 'Estacion', 'Sello', 'Peso_kg',
    'NIOSH_Waters_Tier', 'Claro_mm', 'b2_mm', 'n2_RPM', 'u2_ms', 'Fr_kN',
    'Capacidad_C_kN', 'L10h_h', 'Er_Cave', 'Vida_Impulsor_h', 'Delta_NPSH_m',
    'Derating_IEC', 'K_Motor_Alt', 'Perdida_v_pct', 'Razon_Estructural',
    'Hidraulica', 'Metrologia',
  ];

  const multiTsv = Array.isArray(trayItems) && trayItems.length > 1
    ? '\n' + buildAcuseSapAndTsvLines(trayItems, { lane: selectedLaneParam }, uiLang) + '\n'
    : '';

  const sanitizedRow = rowValues.map((/** @type {any} */ v) => String(v || '').replace(/[\t\r\n]+/g, ' '));
  return `${headers.join('\t')}\n${sanitizedRow.join('\t')}\n${multiTsv}`;
}

/**
 * Construye JSON de alta de proveedor B2B y cumplimiento Anexo 22.
 * @param {Record<string, any>} [opts]
 */
export function buildAcuseVendorPassportJson(opts = {}) {
  const {
    isEn = false,
    uiLang = 'es',
    selectedLaneParam = 'DIRECT_CFDI',
    activeCircuit = 'bombeo',
    codigo = '',
    leadItem = null,
  } = opts;

  const anexo22 = buildSapAnexo22ComplianceSummary({
    circuit: activeCircuit || leadItem?.circuit || 'bombeo',
    smatCode: codigo || leadItem?.id || '',
    stockRegime: leadItem?.stockRegime || 'hay',
    estimatedMxn: normalizeCheckoutLane(selectedLaneParam, isEn ? 'en' : 'es') === 'OC_SAP' ? 65000 : 18500,
    lang: uiLang,
  });

  return {
    schema: 'smat.vendor.passport.v3',
    companyName: 'SMAT Minerals S.A. de C.V.',
    industrialHub: 'Mariano Salas #114, Col. Primer Presidente, Durango, DGO, C.P. 34166, México',
    postalCode: '34166',
    incoterms: ['EXW Durango', isEn ? 'DAP Mine Site' : 'DAP Unidad Minera'],
    unspscCodes: ['40151500', '20121500', '40161500', '41111500'],
    metallurgyCert: 'ASTM A532 Clase III Tipo A Cr27 >= 650 HB / HRC >= 58',
    anexo22Compliance: anexo22,
  };
}

/**
 * Construye URL WhatsApp estructurada para el Acuse Formal (`/acuse/` y `/en/thank-you/`).
 * @param {Record<string, any>} [opts={}]
 * @returns {string}
 */
export function buildAcuseWhatsAppOrderUrl(opts = {}) {
  const items = Array.isArray(opts.items) ? opts.items : [];
  const massSummary = summarizeCartMassAndFreight(items);
  return buildStructuredWhatsAppOrderUrl({
    folio: opts.folio || 'SMAT-2026-RFQ',
    items,
    privatePartList: opts.privatePartList || [],
    company: opts.empresa || opts.company || '',
    name: opts.nombre || opts.name || '',
    lane: opts.lane || '',
    destination: opts.destino || opts.destination || '',
    totalMassKg: massSummary.totalKnownMassKg,
    freightBand: items.length ? massSummary.freightBand : '',
    lang: opts.lang === 'en' ? 'en' : 'es',
  });
}
