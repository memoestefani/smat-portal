// @ts-check
/**
 * requisitionFormatters.js
 * ---------------------------------------------------------------------------
 * Consolida los formateadores B2B de Acuse, SAP TSV, SAT TIGIE, Pasaporte
 * de Proveedor y Decodificador de Códigos SMAT (`D16-C+`, LCOM4 = 1).
 */

import { buildAcuseSapAndTsvLines } from './acuseProjectionHelpers.js';
import { normalizeCheckoutLane, summarizeCartMassAndFreight } from './cartLineResolver.js';
import {
  generateSmatPartCode,
  getAtomicPartSpecs,
  resolveAtomicPartCode,
} from './districtProfilesAndSkuCatalog.js';
import { formatCheckoutLaneHuman } from './i18nDomainLabels.js';
import { buildStructuredWhatsAppOrderUrl } from './leadPayloadSerializer.js';

const SAT_TIGIE_BY_VERTICAL = Object.freeze({
  bombeo: { claveProdServ: '40142000', claveUnidad: 'H87', fraccionArancelaria: '8413.91.99.00', unspsc: '40151500' },
  clasificacion: { claveProdServ: '40161500', claveUnidad: 'H87', fraccionArancelaria: '8474.90.99.00', unspsc: '20121500' },
  flotacion: { claveProdServ: '40142000', claveUnidad: 'KT', fraccionArancelaria: '8474.90.99.00', unspsc: '20121500' },
  valvulas: { claveProdServ: '40141600', claveUnidad: 'H87', fraccionArancelaria: '8481.80.99.00', unspsc: '40141600' },
  filtracion: { claveProdServ: '40161500', claveUnidad: 'H87', fraccionArancelaria: '8421.99.99.00', unspsc: '40161500' },
  control: { claveProdServ: '41111500', claveUnidad: 'H87', fraccionArancelaria: '9016.00.99.00', unspsc: '41111500' },
});

function formatSatTigieInvoiceLine(item = {}) {
  const vertical = String(item.vertical || item.circuit || 'bombeo').toLowerCase();
  const tuple = SAT_TIGIE_BY_VERTICAL[vertical] || SAT_TIGIE_BY_VERTICAL.bombeo;
  const skuId = String(item.skuId || item.id || 'SMAT-PUMP-IMP-AH').toUpperCase();
  return `${skuId} | SAT ProdServ: ${tuple.claveProdServ} | Unidad: ${tuple.claveUnidad} | TIGIE: ${tuple.fraccionArancelaria} | UNSPSC: ${tuple.unspsc}`;
}

export function formatDualCheckoutPayload(params = {}) {
  const estimatedMxn = Math.max(0, Number(params.estimatedMxn ?? 18500));
  const stockRegime = String(params.stockRegime || 'hay').toLowerCase();
  const isPettyCash = estimatedMxn <= 25000 && stockRegime === 'hay';
  const lane = isPettyCash ? 'CAJA_CHICA_CFDI40' : 'ORDEN_COMPRA_SAP';
  return {
    lane,
    laneLabelEs: formatCheckoutLaneHuman(lane, 'es'),
    laneLabelEn: formatCheckoutLaneHuman(lane, 'en'),
    estimatedMxn,
    stockRegime,
    requiresAdvancePct: stockRegime === 'se_fabrica' ? 50 : stockRegime === 'se_pide' ? 30 : 0,
    cfdiVersion: '4.0',
    hubLocation: 'Durango, DGO, MX (C.P. 34080)',
  };
}

export function buildSmatVendorPassportPayload(companyMeta = {}) {
  const isEn = String(companyMeta.lang || '').toLowerCase() === 'en';
  const companyName = String(companyMeta.legalName || 'SMAT Minerals S.A. de C.V.');
  const industrialHub = isEn
    ? 'Logistics Center & Application Engineering: Mariano Salas #114, Col. Primer Presidente, Durango, DGO, ZIP 34166, Mexico'
    : 'Centro Logístico e Ingeniería de Aplicación: Mariano Salas #114, Col. Primer Presidente, Durango, DGO, C.P. 34166, México';
  const rfcStatus = isEn
    ? 'Mexican Corporate Entity (General Regime 601) • Active Positive SAT 32-D Tax Opinion • REPSE & Mining Registry'
    : 'Persona Moral Régimen General de Ley • Opinión de Cumplimiento SAT 32-D Positiva Vigente • REPSE / Padrón Minero';
  const incoterms = isEn
    ? ['EXW Durango Central Warehouse (1:1 Master Gauge Match in Yard)', 'DAP Mining Unit (Direct Overland Freight Under Technical Folio)']
    : ['EXW Almacén Central Durango (Cotejo Dimensional 1:1 en Patio)', 'DAP Unidad Minera (Coordinación Directa con Folio Técnico)'];
  const unspscCodes = [
    { code: '40151500', descriptionEs: 'Bombas centrífugas para lodos abrasivos y repuestos de extremo húmedo', descriptionEn: 'Centrifugal slurry pumps and wet-end wear parts' },
    { code: '20121500', descriptionEs: 'Equipos de molienda, clasificación por hidrociclones y celdas de flotación', descriptionEn: 'Milling, hydrocyclone classification, and flotation cell equipment' },
    { code: '40161500', descriptionEs: 'Filtros prensa de placas empotradas, telas filtrantes y deshidratación de jales', descriptionEn: 'Recessed plate filter presses, filter cloths, and tailings dewatering' },
    { code: '41111500', descriptionEs: 'Instrumentación metalúrgica de planta: Balanzas Marcy, filtros LPLT y tamices ASTM E11', descriptionEn: 'Metallurgical plant instrumentation: Marcy scales, LPLT filters, and ASTM E11 sieves' },
  ];
  const metallurgyCert = isEn
    ? 'Certified Heat Traceability ASTM A532 Class III Type A (27% Cr, >= 650 HB / >= 58 HRC), Abrasion-Resistant Elastomer Shore A 40-70 & Sintered Silicon Carbide (SiC)'
    : 'Certificación de Colada ASTM A532 Clase III Tipo A (27% Cr, >= 650 HB / >= 58 HRC), Elastómero Natural Anti-Abrasivo Shore A 40-70 y Carburo de Silicio Sinterizado (SiC)';
  const vcardLines = [
    'BEGIN:VCARD', 'VERSION:3.0', `FN:${companyName}`,
    isEn ? `ORG:${companyName};Application Engineering & Mining Supply` : `ORG:${companyName};Ingeniería de Aplicación y Suministro Minero`,
    isEn ? 'TITLE:B2B Industrial Supplier • Slurry Pumps, Hydrocyclones, Flotation & Filtration' : 'TITLE:Proveedor Industrial B2B • Bombas de Lodos, Hidrociclones, Flotación y Filtración',
    'TEL;TYPE=WORK,VOICE:+52-618-810-4408', 'TEL;TYPE=CELL,VOICE:+52-618-367-0664',
    'EMAIL;TYPE=PREF,INTERNET:ventas@smatminerals.com', 'EMAIL;TYPE=INTERNET:contacto@smatminerals.com',
    isEn ? 'ADR;TYPE=WORK:;;Mariano Salas #114, Col. Primer Presidente;Durango;DGO;34166;Mexico' : 'ADR;TYPE=WORK:;;Mariano Salas #114, Col. Primer Presidente;Durango;DGO;34166;México',
    'URL:https://smatminerals.com',
    'NOTE:UNSPSC 40151500 / 20121500 / 40161500 / 41111500 | Incoterms EXW/DAP Durango | ASTM A532 Cr27 >= 650 HB',
    'END:VCARD',
  ];
  const jsonMetadata = {
    schema: 'smat.vendor.passport.v3', companyName, rfcStatus, cfdiVersion: '4.0',
    satRegimeCode: isEn ? '601 - Mexican General Corporate Regime' : '601 - General de Ley Personas Morales',
    defaultCfdiUse: isEn ? 'G01 / G03 / I08' : 'G01 (Mercancías) / G03 (Gastos en general) / I08 (Maquinaria industrial)',
    postalCode: '34166', currencySupport: ['MXN', 'USD'], industrialHub,
    contact: { salesEmail: 'ventas@smatminerals.com', engineeringEmail: 'contacto@smatminerals.com', phoneOffice: '+52 618 810 4408', phoneWhatsapp: '+52 618 367 0664' },
    incoterms, unspscCodes, metallurgyCert,
  };
  return { companyName, rfcStatus, industrialHub, incoterms, unspscCodes, metallurgyCert, vcardText: vcardLines.join('\r\n'), jsonMetadata };
}

export function formatSapTsv(data = {}) {
  const cleanTab = (v, fb = '') => String(v || fb).replace(/[\t\n\r]/g, ' ');
  const headers = ['FOLIO_SMAT', 'FECHA', 'PARTIDA_DESCRIPCION', 'CODIGO_CONFIGURACION_SMAT', 'CANTIDAD', 'MATERIAL_ESPECIFICADO', 'REF_CLIENTE_CONFIDENCIAL', 'DESTINO_LOGISTICO', 'SOLICITANTE', 'EMPRESA', 'CONTACTO'];
  const row = [
    data.folio || 'SMAT-2026-8810', data.date || new Date().toISOString().split('T')[0],
    cleanTab(data.part_name || data.role, 'Impulsor de Proceso'),
    cleanTab(data.smat_code || generateSmatPartCode(data)),
    Math.max(1, Math.round(Number(data.quantity ?? data.cantidad ?? 1))),
    cleanTab(data.metrics?.recommended_alloy, 'Dureza Metalúrgica Certificada'),
    cleanTab(data.client_reference || data.placa_ref, 'CONFIDENCIAL-1:1'),
    cleanTab(data.destination, 'Retiro en Almacén Central Durango'),
    cleanTab(data.contact_name || data.name, 'Ingeniería'),
    cleanTab(data.company_name || data.company, 'Unidad Minera'),
    cleanTab(data.phone_number || data.phone, '(618) 810-4408'),
  ];
  return `${headers.join('\t')}\n${row.join('\t')}`;
}

export function buildAcuseSapPlaintextBlock(opts = {}) {
  const { isEmptyRequisition = false, isEn = false, uiLang = 'es', folio = 'SMAT-2026-8810', orderHashCode = '', gateClassVal = 'GENERAL_INQUIRY', trustBoundaryId = 'NONE', selectedLaneParam = 'DIRECT_CFDI', empresa = '', nombre = '', equipo = '', fullCode = '', trayItems = [], isNonPumpRequisition = false, matLabel = '', transmision = '', floodImm = '', estacion = '', sealLabel = '', nioshLabel = '', hidraulica = '', claroMm = '', b2Mm = '', deltaEtaV = '', pipeVelLossVal = '', n2Rpm = '', u2Ms = '', frKn = '', capCKn = '', l10h = '', structReason = '', metrologia = '' } = opts;
  if (isEmptyRequisition) {
    return isEn
      ? `FOLIO: ${folio} | STATUS: DRAFT (NO ACTIVE LINE ITEMS)\nACTION: Select spares or paste parts list in /en/quote/ before dispatching to Durango Warehouse.`
      : `FOLIO: ${folio} | ESTADO: BORRADOR SIN PARTIDAS ACTIVAS\nACCIÓN: Seleccione refacciones o pegue lista de partes en /cotizar/ antes de enviar al Almacén Durango.`;
  }
  const sapTrayLines = Array.isArray(trayItems) && trayItems.length > 0
    ? trayItems.map((it) => `LINE_ITEM: ${String(it.satLine || it.id || 'SMAT-SKU')} | QTY=${Number(it.qty) || 1}${it.coupledPairSku ? ` | COUPLED=${it.coupledPairSku}` : ''}`) : [];
  return [
    `FOLIO: ${folio} | ORDER_HASH: ${orderHashCode} | GATE: ${gateClassVal} | BOUNDARY: ${trustBoundaryId} | ${isEn ? 'LANE' : 'CARRIL'}: ${formatCheckoutLaneHuman(selectedLaneParam, uiLang)}`,
    `${isEn ? 'COMPANY' : 'EMPRESA'}: ${empresa} | ${isEn ? 'REQUESTER' : 'SOLICITANTE'}: ${nombre}`,
    `${isEn ? 'EQUIPMENT' : 'EQUIPO'}: ${equipo} (${fullCode})`,
    ...sapTrayLines,
    ...(isNonPumpRequisition ? [] : [
      `${isEn ? 'METALLURGY & DRIVE' : 'METALURGIA Y ARREGLO'}: ${matLabel} | ${transmision} (${floodImm}) | ${estacion} (${sealLabel})${nioshLabel}`,
      `${isEn ? 'HYDRAULICS & ALTITUDE' : 'HIDRAULICA Y ALTITUD'}: ${hidraulica}`,
      `KINEMATICS: delta=${claroMm}mm (b2=${b2Mm}mm, dEtaV=-${deltaEtaV}%, dvPipe=-${pipeVelLossVal}%), n2=${n2Rpm}RPM, u2=${u2Ms}m/s, Fr=${frKn}kN, C=${capCKn}kN, L10h=${l10h}h${structReason ? ' | ' + structReason : ''}`,
    ]),
    `${isEn ? 'METROLOGY' : 'METROLOGIA'}: ${metrologia}`,
  ].join('\n');
}

export function buildAcuseSapTsvExport(opts = {}) {
  const { uiLang = 'es', selectedLaneParam = 'DIRECT_CFDI', trayItems = [], rowValues = [] } = opts;
  const headers = ['Folio', 'Gate', 'Boundary', 'Empresa', 'Solicitante', 'Equipo', 'Codigo', 'Material', 'Arreglo', 'Inmunidad_Sumidero', 'Estacion', 'Sello', 'Peso_kg', 'NIOSH_Waters_Tier', 'Claro_mm', 'b2_mm', 'n2_RPM', 'u2_ms', 'Fr_kN', 'Capacidad_C_kN', 'L10h_h', 'Er_Cave', 'Vida_Impulsor_h', 'Delta_NPSH_m', 'Derating_IEC', 'K_Motor_Alt', 'Perdida_v_pct', 'Razon_Estructural', 'Hidraulica', 'Metrologia'];
  const multiTsv = Array.isArray(trayItems) && trayItems.length > 1 ? `\n${buildAcuseSapAndTsvLines(trayItems, { lane: selectedLaneParam }, uiLang)}\n` : '';
  const sanitizedRow = rowValues.map((v) => String(v || '').replace(/[\t\r\n]+/g, ' '));
  return `${headers.join('\t')}\n${sanitizedRow.join('\t')}\n${multiTsv}`;
}

export function buildAcuseVendorPassportJson(opts = {}) {
  const { isEn = false, uiLang = 'es', selectedLaneParam = 'DIRECT_CFDI', activeCircuit = 'bombeo', codigo = '', leadItem = null } = opts;
  const vertical = activeCircuit === 'control_procesos' ? 'control' : (activeCircuit || leadItem?.circuit || 'bombeo');
  const skuId = String(codigo || leadItem?.id || 'SMAT-PUMP-6X4-WETKIT').toUpperCase();
  const satTigieLine = formatSatTigieInvoiceLine({ vertical, skuId });
  const dualCheckout = formatDualCheckoutPayload({
    estimatedMxn: normalizeCheckoutLane(selectedLaneParam, isEn ? 'en' : 'es') === 'OC_SAP' ? 65000 : 18500,
    stockRegime: leadItem?.stockRegime || 'hay',
  });
  const passport = buildSmatVendorPassportPayload({ lang: uiLang });
  return {
    schema: 'smat.vendor.passport.v3', companyName: 'SMAT Minerals S.A. de C.V.',
    industrialHub: 'Mariano Salas #114, Col. Primer Presidente, Durango, DGO, C.P. 34166, México',
    postalCode: '34166', incoterms: ['EXW Durango', isEn ? 'DAP Mine Site' : 'DAP Unidad Minera'],
    unspscCodes: ['40151500', '20121500', '40161500', '41111500'],
    metallurgyCert: 'ASTM A532 Clase III Tipo A Cr27 >= 650 HB / HRC >= 58',
    anexo22Compliance: { satTigieLine, dualCheckout, passport, laneLabel: isEn ? dualCheckout.laneLabelEn : dualCheckout.laneLabelEs },
  };
}

export function buildAcuseWhatsAppOrderUrl(opts = {}) {
  const items = Array.isArray(opts.items) ? opts.items : [];
  const massSummary = summarizeCartMassAndFreight(items);
  return buildStructuredWhatsAppOrderUrl({
    folio: opts.folio || 'SMAT-2026-RFQ', items, privatePartList: opts.privatePartList || [],
    company: opts.empresa || opts.company || '', name: opts.nombre || opts.name || '',
    lane: opts.lane || '', destination: opts.destino || opts.destination || '',
    totalMassKg: massSummary.totalKnownMassKg, freightBand: items.length ? massSummary.freightBand : '',
    lang: opts.lang === 'en' ? 'en' : 'es',
  });
}

export function parseSmatPartCode(code = '', lang = 'es') {
  if (!code || typeof code !== 'string') return null;
  const clean = code.trim().toUpperCase();
  const atomicMatch = resolveAtomicPartCode(clean);
  if (atomicMatch) {
    return {
      valid: true, raw: clean, code: atomicMatch.smat_code || clean, atomic_code: atomicMatch.part_number || clean,
      atomic_label: lang === 'en' ? (atomicMatch.name_en || atomicMatch.en_label) : (atomicMatch.name_es || atomicMatch.es_label),
      atomic_metallurgy: atomicMatch.metallurgy || atomicMatch.material_code || '', circuit: atomicMatch.circuit || 'bombeo',
      line: atomicMatch.role === 'kit_sellado' ? 'SEAL' : 'PUMP', series: String(atomicMatch.pipe_size || atomicMatch.frame || '6X4').toUpperCase(),
      pipe_size: atomicMatch.pipe_size || atomicMatch.frame || '6x4', size: atomicMatch.pipe_size || atomicMatch.frame || '6x4',
      frame: atomicMatch.frame || 'Serie AH', alloyOrType: atomicMatch.material_code || 'A05', role: atomicMatch.role || 'impulsor',
      role_id: atomicMatch.role || 'impulsor', isOpex: true, mission: 'refacciones',
      alloy: atomicMatch.metallurgy || atomicMatch.material_code || 'A05',
      name_es: atomicMatch.name_es || atomicMatch.es_label || clean, name_en: atomicMatch.name_en || atomicMatch.en_label || clean,
    };
  }
  if (!clean.startsWith('SMAT-')) return null;
  const parts = clean.split('-');
  if (parts.length < 3) return null;
  const line = parts[1];
  const series = parts[2];
  const token3 = parts[3] || '';
  let circuit = 'bombeo', role_id = 'impulsor', ui_role = 'kit_wet_end', size = '6x4', isOpex = true, mission = 'refacciones';
  let alloy = (clean.includes('RUB') || clean.includes('R55')) ? 'Caucho Natural Vulcanizado R55'
    : (token3 === 'U01' || clean.includes('-U01')) ? 'U01'
    : parts.includes('PU') ? 'Poliuretano Elastómero U01 (Shore A 85–95)'
    : (token3 === 'A05' || clean.includes('A05')) ? 'A05' : 'Dureza Metalúrgica Certificada';
  if (line === 'SKID') { role_id = 'skid_bomba'; ui_role = 'skid_bomba'; isOpex = false; mission = 'equipos'; }
  else if (line === 'PUMP') {
    if (clean.includes('WETKIT') || clean.includes('FPL')) { role_id = clean.includes('FPL') ? 'revestimientos' : 'kit_wet_end'; ui_role = 'kit_wet_end'; }
    else if (clean.includes('VOL') || clean.includes('CPL')) { role_id = 'solo_voluta'; ui_role = 'solo_voluta'; }
    else if (clean.includes('LINER')) { role_id = 'revestimientos'; ui_role = 'solo_voluta'; }
    else if (clean.includes('BRG')) { role_id = 'soporte'; ui_role = 'kit_rodamientos'; }
    else { role_id = 'impulsor'; ui_role = 'solo_impulsor'; }
  } else if (line === 'CYC') {
    circuit = 'clasificacion'; role_id = 'hidrociclon_apex_vortex'; ui_role = 'hidrociclon_apex_vortex';
    size = series === 'D6' ? 'D6' : series === 'D10' ? 'D10' : series === 'D20' ? 'D20' : 'D15';
    alloy = 'Carburo de Silicio Sinterizado SiC (≥ 2200 HV) / Alto Cromo A05';
  } else if (line === 'SCR') {
    circuit = 'clasificacion'; role_id = 'malla_criba_poliuretano'; ui_role = 'malla_criba_poliuretano';
    size = clean.includes('1X1') ? 'MOD-1X1' : 'TH48-30'; alloy = 'Poliuretano Colado U01 (85 Shore A) con Cuerdas de Aramida';
  } else if (line === 'SEAL') { role_id = 'sello'; ui_role = 'kit_sellado'; }
  else if (line === 'BEAR') { role_id = 'soporte'; ui_role = 'kit_rodamientos'; }
  else if (line === 'FLOT') {
    circuit = 'flotacion'; size = clean.includes('50FT') ? '50ft' : clean.includes('200FT') ? '200ft' : clean.includes('300FT') ? '300ft' : '100ft';
    if (clean.includes('CELL') || clean.includes('BANK')) { role_id = clean.includes('BANK') ? 'bateria_celdas' : 'celda_flotacion'; ui_role = role_id; isOpex = false; mission = 'equipos'; }
    else { role_id = clean.includes('SHROUD') ? 'manto_difusor' : 'rotor_estator'; ui_role = role_id; }
  } else if (line === 'CTRL') {
    circuit = 'control_procesos';
    if (clean.includes('BATCH')) { role_id = 'filtro_batch_lab'; ui_role = role_id; size = 'batch_100psi'; isOpex = false; mission = 'equipos'; alloy = 'Acero Estructural Bridado (60-100 psi)'; }
    else if (clean.includes('SIEVE') || clean.includes('ASTM')) { role_id = 'tamices_laboratorio'; ui_role = role_id; size = 'astm_8in_inox'; alloy = 'Acero Inoxidable / Bronce Certificado ASTM E11'; }
    else { role_id = 'balanza_marcy'; ui_role = role_id; size = 'marcy_12_rings'; isOpex = false; mission = 'equipos'; alloy = 'Vaso 1000 cm³ Acero Inox 304 + 12 Anillos (Ss 2.2-4.4)'; }
  } else if (line === 'FILT') {
    circuit = 'filtracion'; size = clean.includes('800') ? '800' : clean.includes('1200') ? '1200' : clean.includes('2000') ? '2000' : '1500';
    if (clean.includes('PRESS') || clean.includes('16BAR')) { role_id = 'filtro_prensa'; ui_role = role_id; isOpex = false; mission = 'equipos'; }
    else { role_id = clean.includes('MEMBR') ? 'placas_membrana' : clean.includes('PUMP') ? 'bomba_prensa' : 'placas_telas'; ui_role = role_id; }
  }
  if (circuit === 'bombeo') {
    const pipes = ['1.5X1', '2X1.5', '4X3', '3X2', '8X6', '10X8', '12X10', '14X12'];
    size = (pipes.find((p) => clean.includes(p)) || '6x4').toLowerCase();
  }
  const frameMatch = series.match(/\d+X\d+([A-Z])/);
  const frame = frameMatch ? frameMatch[1] : '';
  const resolvedSpecs = getAtomicPartSpecs(ui_role, size);
  return {
    valid: true, raw: clean, code: clean, atomic_code: resolvedSpecs?.part_number || '',
    atomic_label: resolvedSpecs ? (lang === 'en' ? resolvedSpecs.name_en : resolvedSpecs.name_es) : '',
    atomic_metallurgy: resolvedSpecs?.metallurgy || '', circuit, line, series, size, frame,
    alloyOrType: token3, cleaned: clean, role: role_id, role_id, ui_role, isOpex, mission, alloy,
  };
}
