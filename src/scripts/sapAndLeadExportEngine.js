/**
 * SMAT Minerals — SAP Formatter, Part Code Decoder & Lead Payload Facade (SLICE-BOM-A12 · Zero-Network)
 * Delega formateo SAP/WhatsApp a `sapExportFormatter.js` y serialización de snapshot a `leadPayloadSerializer.js`.
 */
import { resolveAtomicPartCode } from './districtProfilesAndSkuCatalog.js';
import { getAtomicPartSpecs } from './districtProfilesAndSkuCatalog.js';

export {
  formatMailtoUrlImpl,
  formatSapPlaintextImpl,
  formatSapTsv,
  formatWhatsappUrlImpl
} from './sapExportFormatter.js';

export {
  buildAcuseUrlParams,
  buildCanonicalEngineeringSnapshotImpl,
  buildLeadWebhookPayload,
  resolveInternalBudgetCategory
} from './leadPayloadSerializer.js';

export { dispatchLeadWebhookAsync } from './leadWebhookTransport.js';

/**
 * Decodifica un código de configuración SMAT o pieza atómica BOM a objeto estructurado.
 * @param {string} code
 * @param {'es'|'en'} [lang='es']
 * @returns {Object|null}
 */
export function parseSmatPartCode(code = '', lang = 'es') {
  if (!code || typeof code !== 'string') return null;
  const clean = code.trim().toUpperCase();

  const atomicMatch = resolveAtomicPartCode(clean);
  if (atomicMatch) {
    return {
      valid: true,
      raw: clean,
      code: atomicMatch.smat_code || clean,
      atomic_code: atomicMatch.part_number || clean,
      atomic_label: lang === 'en' ? (atomicMatch.name_en || atomicMatch.en_label) : (atomicMatch.name_es || atomicMatch.es_label),
      atomic_metallurgy: atomicMatch.metallurgy || atomicMatch.material_code || '',
      circuit: atomicMatch.circuit || 'bombeo',
      line: atomicMatch.role === 'kit_sellado' ? 'SEAL' : 'PUMP',
      series: String(atomicMatch.pipe_size || atomicMatch.frame || '6X4').toUpperCase(),
      pipe_size: atomicMatch.pipe_size || atomicMatch.frame || '6x4',
      size: atomicMatch.pipe_size || atomicMatch.frame || '6x4',
      frame: atomicMatch.frame || 'Serie AH',
      alloyOrType: atomicMatch.material_code || 'A05',
      role: atomicMatch.role || 'impulsor',
      role_id: atomicMatch.role || 'impulsor',
      isOpex: true,
      mission: 'refacciones',
      alloy: atomicMatch.metallurgy || atomicMatch.material_code || 'A05',
      name_es: atomicMatch.name_es || atomicMatch.es_label || clean,
      name_en: atomicMatch.name_en || atomicMatch.en_label || clean
    };
  }

  if (!clean.startsWith('SMAT-')) return null;
  const parts = clean.split('-');
  if (parts.length < 3) return null;

  const line = parts[1];
  const series = parts[2];
  const token3 = parts[3] || '';

  let circuit = 'bombeo';
  let role_id = 'impulsor';
  let ui_role = 'kit_wet_end';
  let size = '6x4';
  let isOpex = true;
  let mission = 'refacciones';
  let alloy = clean.includes('RUB') || clean.includes('R55')
    ? 'Caucho Natural Vulcanizado R55'
    : (token3 === 'U01' || clean.includes('-U01')
      ? 'U01'
      : (parts.includes('PU')
        ? 'Poliuretano Elastómero U01 (Shore A 85–95)'
        : (token3 === 'A05' || clean.includes('A05') ? 'A05' : 'Dureza Metalúrgica Certificada')));

  if (line === 'SKID') {
    role_id = 'skid_bomba';
    ui_role = 'skid_bomba';
    isOpex = false;
    mission = 'equipos';
  } else if (line === 'PUMP') {
    if (clean.includes('WETKIT') || clean.includes('FPL')) {
      role_id = clean.includes('FPL') ? 'revestimientos' : 'kit_wet_end';
      ui_role = 'kit_wet_end';
    } else if (clean.includes('VOL') || clean.includes('CPL')) {
      role_id = 'solo_voluta';
      ui_role = 'solo_voluta';
    } else if (clean.includes('LINER')) {
      role_id = 'revestimientos';
      ui_role = 'solo_voluta';
    } else if (clean.includes('BRG')) {
      role_id = 'soporte';
      ui_role = 'kit_rodamientos';
    } else {
      role_id = 'impulsor';
      ui_role = 'solo_impulsor';
    }
  } else if (line === 'CYC') {
    circuit = 'clasificacion';
    role_id = 'hidrociclon_apex_vortex';
    ui_role = 'hidrociclon_apex_vortex';
    size = series === 'D6' ? 'D6' : (series === 'D10' ? 'D10' : (series === 'D20' ? 'D20' : 'D15'));
    alloy = 'Carburo de Silicio Sinterizado SiC (≥ 2200 HV) / Alto Cromo A05';
  } else if (line === 'SCR') {
    circuit = 'clasificacion';
    role_id = 'malla_criba_poliuretano';
    ui_role = 'malla_criba_poliuretano';
    size = clean.includes('1X1') ? 'MOD-1X1' : 'TH48-30';
    alloy = 'Poliuretano Colado U01 (85 Shore A) con Cuerdas de Aramida';
  } else if (line === 'SEAL') {
    role_id = 'sello';
    ui_role = 'kit_sellado';
  } else if (line === 'BEAR') {
    role_id = 'soporte';
    ui_role = 'kit_rodamientos';
  } else if (line === 'FLOT') {
    circuit = 'flotacion';
    if (clean.includes('50FT')) size = '50ft';
    else if (clean.includes('200FT')) size = '200ft';
    else if (clean.includes('300FT')) size = '300ft';
    else size = '100ft';
    if (clean.includes('CELL')) {
      role_id = 'celda_flotacion';
      ui_role = 'celda_flotacion';
      isOpex = false;
      mission = 'equipos';
    } else if (clean.includes('BANK')) {
      role_id = 'bateria_celdas';
      ui_role = 'bateria_celdas';
      isOpex = false;
      mission = 'equipos';
    } else if (clean.includes('SHROUD')) {
      role_id = 'manto_difusor';
      ui_role = 'manto_difusor';
    } else {
      role_id = 'rotor_estator';
      ui_role = 'rotor_estator';
    }
  } else if (line === 'CTRL') {
    circuit = 'control_procesos';
    if (clean.includes('BATCH')) {
      role_id = 'filtro_batch_lab';
      ui_role = 'filtro_batch_lab';
      size = 'batch_100psi';
      isOpex = false;
      mission = 'equipos';
      alloy = 'Acero Estructural Bridado (60-100 psi)';
    } else if (clean.includes('SIEVE') || clean.includes('ASTM')) {
      role_id = 'tamices_laboratorio';
      ui_role = 'tamices_laboratorio';
      size = 'astm_8in_inox';
      isOpex = true;
      mission = 'refacciones';
      alloy = 'Acero Inoxidable / Bronce Certificado ASTM E11';
    } else {
      role_id = 'balanza_marcy';
      ui_role = 'balanza_marcy';
      size = 'marcy_12_rings';
      isOpex = false;
      mission = 'equipos';
      alloy = 'Vaso 1000 cm³ Acero Inox 304 + 12 Anillos (Ss 2.2-4.4)';
    }
  } else if (line === 'FILT') {
    circuit = 'filtracion';
    if (clean.includes('800')) size = '800';
    else if (clean.includes('1200')) size = '1200';
    else if (clean.includes('2000')) size = '2000';
    else size = '1500';
    if (clean.includes('PRESS') || clean.includes('16BAR')) {
      role_id = 'filtro_prensa';
      ui_role = 'filtro_prensa';
      isOpex = false;
      mission = 'equipos';
    } else if (clean.includes('MEMBR')) {
      role_id = 'placas_membrana';
      ui_role = 'placas_membrana';
    } else if (clean.includes('PUMP')) {
      role_id = 'bomba_prensa';
      ui_role = 'bomba_prensa';
    } else {
      role_id = 'placas_telas';
      ui_role = 'placas_telas';
    }
  }

  if (circuit === 'bombeo') {
    if (clean.includes('1.5X1')) size = '1.5x1';
    else if (clean.includes('2X1.5')) size = '2x1.5';
    else if (clean.includes('4X3')) size = '4x3';
    else if (clean.includes('3X2')) size = '3x2';
    else if (clean.includes('8X6')) size = '8x6';
    else if (clean.includes('10X8')) size = '10x8';
    else if (clean.includes('12X10')) size = '12x10';
    else if (clean.includes('14X12')) size = '14x12';
    else size = '6x4';
  }

  let frame = '';
  const frameMatch = series.match(/\d+X\d+([A-Z])/);
  if (frameMatch) frame = frameMatch[1];

  const resolvedSpecs = getAtomicPartSpecs(ui_role, size);

  return {
    valid: true,
    raw: clean,
    code: clean,
    atomic_code: resolvedSpecs ? (resolvedSpecs.part_number || '') : '',
    atomic_label: resolvedSpecs ? (lang === 'en' ? resolvedSpecs.name_en : resolvedSpecs.name_es) : '',
    atomic_metallurgy: resolvedSpecs ? (resolvedSpecs.metallurgy || '') : '',
    circuit,
    line,
    series,
    size,
    frame,
    alloyOrType: token3,
    cleaned: clean,
    role: role_id,
    role_id,
    ui_role,
    isOpex,
    mission,
    alloy
  };
}
