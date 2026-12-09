/**
 * SMAT Minerals — SAP Plaintext/TSV, Mailto & WhatsApp Formatters (SLICE-BOM-A12 · LCOM4=1)
 * Extraído por costura limpia desde `sapAndLeadExportEngine.js` (Zero-Network).
 */
import {
  formatNioshErgonomicStatus,
  generateSmatPartCode,
  getAtomicPartSpecs
} from './districtProfilesAndSkuCatalog.js';

/**
 * Genera salida en formato TSV (Tab-Separated Values) estructurada para pegar en SAP / Excel.
 * @param {Object} data
 * @returns {string}
 */
export function formatSapTsv(data = {}) {
  const folio = data.folio || 'SMAT-2026-8810';
  const date = data.date || new Date().toISOString().split('T')[0];
  const partName = (data.part_name || data.role || 'Impulsor de Proceso').replace(/[\t\n\r]/g, ' ');
  const smatCode = (data.smat_code || generateSmatPartCode(data)).replace(/[\t\n\r]/g, ' ');
  const qty = Math.max(1, Math.round(Number(data.quantity ?? data.cantidad ?? 1)));
  const alloy = (data.metrics?.recommended_alloy || 'Dureza Metalúrgica Certificada').replace(/[\t\n\r]/g, ' ');
  const dest = (data.destination || 'Retiro en Almacén Central Durango').replace(/[\t\n\r]/g, ' ');
  const requester = (data.contact_name || data.name || 'Ingeniería').replace(/[\t\n\r]/g, ' ');
  const company = (data.company_name || data.company || 'Unidad Minera').replace(/[\t\n\r]/g, ' ');
  const phone = (data.phone_number || data.phone || '(618) 810-4408').replace(/[\t\n\r]/g, ' ');
  const clientRef = (data.client_reference || data.placa_ref || 'CONFIDENCIAL-1:1').replace(/[\t\n\r]/g, ' ');

  const headers = [
    'FOLIO_SMAT',
    'FECHA',
    'PARTIDA_DESCRIPCION',
    'CODIGO_CONFIGURACION_SMAT',
    'CANTIDAD',
    'MATERIAL_ESPECIFICADO',
    'REF_CLIENTE_CONFIDENCIAL',
    'DESTINO_LOGISTICO',
    'SOLICITANTE',
    'EMPRESA',
    'CONTACTO'
  ];
  const row = [folio, date, partName, smatCode, qty, alloy, clientRef, dest, requester, company, phone];
  return `${headers.join('\t')}\n${row.join('\t')}`;
}

export function formatSapPlaintextImpl(data = {}) {
  const folio = data.folio || 'SMAT-2026-8810';
  const date = data.date || new Date().toISOString().split('T')[0];
  const requester = data.contact_name || data.name || 'Ingeniería / Residente';
  const company = data.company_name || data.company || 'Unidad Minera / Empresa';
  const phoneVal = data.phone_number || data.phone || '';
  const emailVal = data.email_address || data.email || '';
  const contact = phoneVal ? `${phoneVal} • ${emailVal}` : (emailVal || 'N/A');
  const logisticsLabels = {
    retiro: 'Retiro en Almacén Central Durango (Coordinación con Folio)',
    fletera: 'Fletera Consolidada Nacional (Ocurre en Destino)',
    dedicado: 'Flete Dedicado Directo / Enlace Multimodal a Mina'
  };
  const logisticsMode = data.logistics_mode || data.logistics || 'retiro';
  const logisticsText = logisticsLabels[logisticsMode] || logisticsMode;
  const channelLabels = {
    llamada: 'Llamada telefónica directa',
    whatsapp: 'WhatsApp de Almacén (L-V 08:00-18:00)',
    correo: 'Correo formal con cotización PDF'
  };
  const channelMode = data.channel_preference || data.canal_preferido || data.channel_pref || 'whatsapp';
  const channelText = channelLabels[channelMode] || channelMode;
  const missionLabels = {
    equipos: 'Equipos Completos / Circuito de Planta',
    refacciones: 'Refaccionamiento Crítico de Desgaste'
  };
  const missionMode = data.mission || data.mision || data.mission_type || (data.package_items && data.package_items.length > 0 ? 'equipos' : 'refacciones');
  const missionText = missionLabels[missionMode] || missionMode;
  const destination = data.destination || data.delivery_destination || data.destino || 'Retiro en Almacén Central Durango';
  const partName = data.part_name || data.role || 'Impulsor de 5 álabes High Chrome 27% (A05) >650 HB';
  const smatCode = data.smat_code || generateSmatPartCode(data);
  const atomicCode = data.atomic_code || '';
  const clientRef = data.client_reference || data.placa_ref || data.ref_cliente || '';
  const pulpProfile = data.pulp_profile || '';
  const dimDia = data.dim_outer_dia || '';
  const dimBore = data.dim_shaft_bore || '';
  const partQty = Math.max(1, Math.round(Number(data.quantity ?? data.cantidad ?? 1)));
  const metrics = data.metrics || {};
  const tco = data.tco || {};
  const isCustom = data.is_custom || false;
  const customNotes = data.custom_notes || '';
  const packageItems = data.package_items || [];
  const lines = [
    `=================================================================`,
    `REQUISICIÓN TÉCNICA FORMAL - SMAT MINERALS (DURANGO, MÉXICO)`,
    `FOLIO INSTITUCIONAL: ${folio}  |  FECHA: ${date}`,
    `=================================================================`,
    ``,
    `1. DATOS DE CONTROL Y DESTINO FOB:`,
    `   - Solicitante:   ${requester}`,
    `   - Mina/Empresa:  ${company}`,
    `   - Contacto:      ${contact}`,
    `   - Canal Preferido: ${channelText}`,
    `   - Modalidad Logística: ${logisticsText}`,
    `   - Punto Entrega: ${destination}`,
  ];
  if (pulpProfile) lines.push(`   - Perfil Mineral Unidad: ${pulpProfile}`);
  lines.push(
    ``,
    `2. ESPECIFICACIÓN TÉCNICA DE PARTIDA (SAP / ERP):`,
    `   - Tipo de Solicitud: ${missionText}`,
    `   - Partida / Equipo:  ${partName}`,
    `   - Código SMAT:       ${smatCode}${atomicCode ? ` (Refacción Específica: ${atomicCode})` : ''}`,
    `   - Cantidad:          ${partQty} pza(s)`,
    `   - Domicilio Fiscal:  Mariano Salas #114, Col. Primer Presidente, Durango, Dgo. CP 34166`,
    `   - Almacén/Despacho:  Durango, Dgo. (Retiro en patio coordinado con folio)`
  );
  const rawLookupCode = data.atomic_code || data.code || data.codigo || '';
  const ps = data.part_specs || (rawLookupCode ? getAtomicPartSpecs(rawLookupCode, data.series || data.pipe_size || '6x4') : {});
  const ce = data.clearance_eval || {};
  const kin = data.kinematics || {};
  const met = data.metrology || {};
  const resolvedDrive = data.transmision || data.drive_arrangement || kin.arrangement || kin.arrangementCode || '';
  const resolvedMat = data.material || data.wet_material || data.pump_material || '';
  const resolvedStation = data.estacion || data.station_number || data.assembly_station || ps.station_number || ps.station || '';
  const resolvedWeight = data.peso_kg || data.part_weight_kg || ps.weight_kg || '';
  const resolvedClaro = data.claro_mm || data.front_clearance_mm || ce.frontClearanceMm || '';
  const resolvedDeltaEta = data.delta_eta_v !== undefined ? data.delta_eta_v : (ce.volumetricEfficiencyDropPct ?? ce.volumetricEfficiencyLossPct);
  const resolvedU2 = data.u2_ms || data.tip_speed_ms || kin.tipSpeedMs || '';
  const resolvedPumpRpm = data.n2_rpm || data.pump_rpm || kin.pumpRpm || '';
  const resolvedFrKn = data.fr_kn !== undefined ? data.fr_kn : (data.belt_radial_load_kn ?? kin.beltRadialLoadKn ?? '');
  const resolvedFlood = data.inmunidad_sumidero || data.sump_flood_immunity || kin.sumpFloodImmunity || '';
  const resolvedStructural = data.razon_estructural || data.structural_reason || ce.structuralReasonEs || '';
  const resolvedL10h = data.l10h || data.bearing_l10h || kin.bearingL10Hours || kin.estimatedL10hHours || '';
  const resolvedMetrology = data.metrologia || data.metrology_summary || met.summary || met.raw || (
    (met.cw !== undefined || met.solidsPctCw !== undefined)
      ? `Cw=${met.cw ?? met.solidsPctCw}% | Sm=${met.sm ?? met.pulpDensityKgL ?? 1.40} kg/L | P80=${met.p80 ?? met.targetP80Microns ?? 150} µm | Gy=${met.dryMassKg ?? met.gySampleMassKg ?? 0.25} kg`
      : ''
  );
  if (clientRef) lines.push(`   - Referencia Interna Cliente: ${clientRef}`);
  if (dimDia || dimBore) lines.push(`   - Medidas Campo (Flexómetro): DE ~${dimDia || 'N/A'} mm | Barreno/Flecha ~${dimBore || 'N/A'} mm`);
  if (resolvedDrive) lines.push(`   - Arreglo Transmisión:        ${String(resolvedDrive).toUpperCase()} (Cinemática de Poleas / Acoplamiento)`);
  if (resolvedMat) lines.push(`   - Material Contacto Húmedo:   ${resolvedMat}`);
  if (resolvedStation) {
    const stStr = String(resolvedStation).replace(/^S/i, '');
    lines.push(`   - Estación de Armado BOM:     Estación 0${stStr}`);
  }
  if (resolvedWeight) {
    const wKg = Number(resolvedWeight);
    const nioshEval = formatNioshErgonomicStatus(wKg, 'es');
    lines.push(`   - Masa Unitaria / Izaje:      ${wKg.toFixed(1)} kg (${nioshEval.detailText} • [${nioshEval.tier}])`);
  }
  if (resolvedClaro) {
    const lossStr = resolvedDeltaEta !== undefined ? ` | Pérdida Recirculación Δη_v: ${resolvedDeltaEta}%` : '';
    const pipeLossVal = data.pipe_vel_loss_pct !== undefined ? data.pipe_vel_loss_pct : ce.pipeVelocityMarginLossPct;
    const pipeLossStr = pipeLossVal !== undefined && pipeLossVal !== '' ? ` | Δv_tubería = -${pipeLossVal}%` : '';
    lines.push(`   - Calibración Claro Axial δ:  ${resolvedClaro} mm${lossStr}${pipeLossStr}`);
  }
  if (resolvedStructural) lines.push(`   - Dictamen Estructural:       ${resolvedStructural}`);
  if (resolvedU2 || resolvedL10h || resolvedPumpRpm || resolvedFrKn !== '') {
    const u2Val = resolvedU2 || '19.9';
    const l10Val = resolvedL10h || '28500';
    const rpmSuffix = resolvedPumpRpm ? ` | n2 = ${resolvedPumpRpm} RPM` : '';
    const frSuffix = resolvedFrKn !== '' ? ` | Fr = ${Number(resolvedFrKn).toFixed(2)} kN` : '';
    const floodSuffix = resolvedFlood ? ` | Sumidero = ${resolvedFlood}` : '';
    lines.push(`   - Cinemática V-Belt & ISO281: u2 = ${u2Val} m/s${rpmSuffix}${frSuffix} | Vida Rodamientos L10h = ${l10Val} h${floodSuffix}`);
  }
  if (resolvedMetrology) lines.push(`   - Cédula Metrológica Lab:     ${resolvedMetrology}`);
  if (data.details) lines.push(`   - Notas de Operación:         ${data.details}`);
  if (packageItems.length > 0) {
    lines.push(`   - Partidas Requeridas en Circuito:`);
    const itemNames = {
      bomba_skid: 'Bomba centrífuga para lodos sobre base estructural con motor acoplado',
      celdas_flotacion: 'Batería de mecanismos de flotación',
      filtro_prensa: 'Filtro prensa para deshidratación y jales secos',
      refacciones_inicio: 'Paquete de refacciones de desgaste (impulsores, telas, sellos)'
    };
    for (const it of packageItems) lines.push(`     • ${itemNames[it] || it}`);
  }
  if (isCustom) {
    lines.push(`   - Estatus:       [EQUIPO ESPECIAL FUERA DE CATÁLOGO]`);
    if (customNotes) lines.push(`   - Requerimiento: ${customNotes}`);
  }
  if (metrics.solids_cw !== undefined || metrics.critical_velocity_ms !== undefined || metrics.flow_m3h !== undefined) {
    lines.push(``);
    lines.push(`3. MEMORIA DE CÁLCULO HIDRÁULICO (FÓRMULA DURAND-CONDOLIOS):`);
    if (metrics.flow_m3h !== undefined) lines.push(`   - Flujo de Operación:        ${metrics.flow_m3h} m³/h`);
    if (metrics.solids_cw !== undefined) lines.push(`   - Concentración de Sólidos:  ${metrics.solids_cw}% Cw (S_s: ${metrics.solid_sg || 2.7}${metrics.d80_um ? `, d80: ${metrics.d80_um} µm` : ''})`);
    if (metrics.slurry_sg !== undefined) lines.push(`   - Densidad de Pulpa (S_m):   ${metrics.slurry_sg} kg/L${metrics.solids_cv !== undefined ? ` (${metrics.solids_cv}% Cv)` : ''}`);
    if (metrics.head_ratio !== undefined) lines.push(`   - Factor Derating (HR / ηr): ${metrics.head_ratio} / Er (Cave): ${metrics.eff_ratio_er || data.eff_ratio_er || '0.84'}`);
    if (metrics.impeller_life_h !== undefined || data.impeller_life_h !== undefined) {
      lines.push(`   - Vida Estimada Impulsor:    ${metrics.impeller_life_h || data.impeller_life_h} h (${metrics.wear_life_ratio || data.wear_life_ratio || '3.8'}x vs Fierro Gris)`);
    }
    if (metrics.critical_velocity_ms !== undefined) lines.push(`   - Velocidad Límite Durand:   ${metrics.critical_velocity_ms} m/s (Evita arenamiento)`);
    if (metrics.altitude_msnm !== undefined) {
      const patm = metrics.p_atm_mca || data.p_atm_mca || '7.66';
      const dnpsh = metrics.delta_npsh_m || data.delta_npsh_m || '2.67';
      const fIec = metrics.motor_derating_iec || data.motor_derating_iec || '0.860';
      const kAlt = metrics.k_motor_alt || data.k_motor_alt || '1.38';
      lines.push(`   - Altitud y Pinza Térmica:   ${metrics.altitude_msnm} msnm (Patm=${patm} mca, -ΔNPSHa=${dnpsh} m, IEC=${fIec}, K_motor,alt = ${kAlt}x)`);
    }
    if (metrics.recommended_alloy) lines.push(`   - Metalurgia Sugerida:       ${metrics.recommended_alloy}`);
    const tcoTons = tco.tco_tons_at_risk !== undefined ? tco.tco_tons_at_risk : metrics.tco_tons_at_risk;
    const tcoHrs = tco.tco_downtime_hrs !== undefined ? tco.tco_downtime_hrs : metrics.tco_downtime_hrs;
    const tcoSummary = tco.tco_summary || metrics.tco_summary || '';
    if (tcoTons !== undefined || tcoSummary) {
      lines.push(`   - Continuidad / TCO:         ~${tcoTons || 0} ton en riesgo (${tcoHrs || 4}h paro) | ${tcoSummary}`);
    }
  }
  lines.push(``);
  lines.push(`4. PROTOCOLO DE INSPECCIÓN Y CONDICIONES DE SUMINISTRO:`);
  lines.push(`   - Verificación de concentricidad y plantilla maestra 1:1 en Almacén Central Durango.`);
  lines.push(`   - Verificación metrológica de acople dimensional 1:1 y Dureza Metalúrgica Certificada.`);
  lines.push(`   - Validación preliminar de compatibilidad según datos de laboratorio vinculada a la cotización formal.`);
  lines.push(`   - Ensambles completos configurados sobre pedido; refacciones con rotación continua.`);
  lines.push(`   - Despacho nacional desde Almacén Central Durango: (618) 810-4408 | ventas@smatminerals.com`);
  lines.push(`=================================================================`);
  return lines.join('\n');
}

export function formatMailtoUrlImpl(data = {}) {
  const folio = data.folio || 'SMAT-2026-8810';
  const company = data.company_name || data.company || 'Unidad Minera';
  const partName = data.part_name || data.role || 'Refaccionamiento Minero';
  const smatCode = data.smat_code || generateSmatPartCode(data);
  const targetEmail = data.target_email || data.email_address || 'ventas@smatminerals.com';
  const safeEmail = String(targetEmail).trim().replace(/[\r\n\s?&#]/g, '');
  const subject = `[Requisición ${folio}] [${smatCode}] ${company} - ${partName}`;
  const body = formatSapPlaintextImpl(data);
  return `mailto:${safeEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function formatWhatsappUrlImpl(data = {}) {
  const folio = data.folio || 'SMAT-2026-8810';
  const requester = data.contact_name || data.name || 'Ingeniero Solicitante';
  const company = data.company_name || data.company || 'Empresa';
  const phoneContact = data.phone_number || data.phone || '';
  const partName = data.part_name || data.role || 'Refacción de Bomba';
  const smatCode = data.smat_code || generateSmatPartCode(data);
  const atomicCode = data.atomic_code || '';
  const circuit = (data.circuit || 'BOMBEO').toUpperCase();
  const priorityTag = data.isOpex === false ? '[PROYECTO DE PLANTA]' : '[PARO DE PLANTA]';
  const rawLookupCode = data.atomic_code || data.code || data.codigo || '';
  const ps = data.part_specs || (rawLookupCode ? getAtomicPartSpecs(rawLookupCode, data.series || data.pipe_size || '6x4') : {});
  const ce = data.clearance_eval || {};
  const kin = data.kinematics || {};
  const met = data.metrology || {};
  const m = data.metrics || {};
  const resolvedMat = data.material || data.wet_material || data.pump_material || '';
  const resolvedDrive = data.transmision || data.drive_arrangement || kin.arrangement || kin.arrangementCode || '';
  const resolvedStation = data.estacion || data.station_number || data.assembly_station || ps.station_number || ps.station || '';
  const resolvedWeight = data.peso_kg || data.part_weight_kg || ps.weight_kg || '';
  const resolvedClaro = data.claro_mm !== undefined ? data.claro_mm : (data.front_clearance_mm ?? ce.frontClearanceMm ?? '');
  const resolvedDeltaEta = data.delta_eta_v !== undefined ? data.delta_eta_v : (ce.volumetricEfficiencyDropPct ?? ce.volumetricEfficiencyLossPct ?? '');
  const resolvedU2 = data.u2_ms || data.tip_speed_ms || kin.tipSpeedMs || '';
  const resolvedPumpRpm = data.n2_rpm || data.pump_rpm || kin.pumpRpm || '';
  const resolvedFrKn = data.fr_kn !== undefined ? data.fr_kn : (data.belt_radial_load_kn ?? kin.beltRadialLoadKn ?? '');
  const resolvedFlood = data.inmunidad_sumidero || data.sump_flood_immunity || kin.sumpFloodImmunity || '';
  const resolvedL10h = data.l10h || data.bearing_l10h || kin.bearingL10Hours || kin.estimatedL10hHours || '';
  const resolvedMetrology = data.metrologia || data.metrology_summary || met.summary || met.raw || (
    (met.cw !== undefined || met.solidsPctCw !== undefined)
      ? `Cw=${met.cw ?? met.solidsPctCw}% | Sm=${met.sm ?? met.pulpDensityKgL ?? 1.40} kg/L | P80=${met.p80 ?? met.targetP80Microns ?? 150} µm | Gy=${met.dryMassKg ?? met.gySampleMassKg ?? 0.25} kg`
      : ''
  );
  const lines = [
    `Hola SMAT Durango, requiero cotización y confirmación de stock para:`,
    `*Prioridad:* ${priorityTag}`,
    `*Folio:* ${folio}`,
    `*Circuito:* ${circuit}`,
    `*Mina:* ${company} (${requester}${phoneContact ? ` • ${phoneContact}` : ''})`,
    `*Equipo/Partida:* ${partName}`,
    `*Código SMAT:* ${smatCode}${atomicCode ? ` (Refacción: ${atomicCode})` : ''}`
  ];
  if (data.pulp_profile) lines.push(`*Perfil Mineral:* ${data.pulp_profile}`);
  if (resolvedMat || resolvedDrive || resolvedStation || resolvedWeight) {
    const mechParts = [];
    if (resolvedMat) mechParts.push(`Mat: ${resolvedMat}`);
    if (resolvedDrive) mechParts.push(`Transmisión: ${resolvedDrive}`);
    if (resolvedStation) mechParts.push(`Estación: ${resolvedStation}`);
    if (resolvedWeight) mechParts.push(`Masa NIOSH: ${resolvedWeight} kg`);
    lines.push(`*Ingeniería / BOM:* ${mechParts.join(' | ')}`);
  }
  if (resolvedClaro !== '' || resolvedU2 || resolvedL10h || resolvedPumpRpm || resolvedFrKn !== '') {
    const kinParts = [];
    if (resolvedClaro !== '') kinParts.push(`Claro axial δ=${resolvedClaro} mm${resolvedDeltaEta !== '' ? ` (Δηv=-${resolvedDeltaEta}%)` : ''}`);
    if (resolvedU2) kinParts.push(`u2=${resolvedU2} m/s`);
    if (resolvedPumpRpm) kinParts.push(`n2=${resolvedPumpRpm} RPM`);
    if (resolvedFrKn !== '') kinParts.push(`Fr=${Number(resolvedFrKn).toFixed(2)} kN`);
    if (resolvedL10h) kinParts.push(`L10h=${resolvedL10h} h`);
    if (resolvedFlood) kinParts.push(`Sumidero=${resolvedFlood}`);
    lines.push(`*Claro Axial y Cinemática V-Belt:* ${kinParts.join(' | ')}`);
  }
  if (m.flow_m3h !== undefined || m.slurry_sg !== undefined) {
    lines.push(`*Hidráulica Durand:* ${m.flow_m3h || 180} m³/h @ ${m.solids_cw || 45}% Cw, Sm=${m.slurry_sg || '1.40'} kg/L, Vc=${m.critical_velocity_ms || '2.35'} m/s, HR=${m.head_ratio || '0.88'}`);
  }
  if (resolvedMetrology) lines.push(`*Cédula Metrológica Lab:* ${resolvedMetrology}`);
  if (data.dim_outer_dia || data.dim_shaft_bore) lines.push(`*Medidas flexómetro:* DE ${data.dim_outer_dia || 'N/A'}, Barreno ${data.dim_shaft_bore || 'N/A'}`);
  if (data.details) lines.push(`*Detalles:* ${data.details}`);
  const qtyWa = Math.max(1, Math.round(Number(data.quantity ?? data.cantidad ?? 1)));
  lines.push(`*Cantidad:* ${qtyWa} pza(s)`);
  const refCliWa = data.client_reference || data.placa_ref || data.ref_cliente || '';
  if (refCliWa) lines.push(`*Ref. Cliente:* ${refCliWa}`);
  const destWa = data.delivery_destination || data.destination || data.destino || '';
  if (destWa) lines.push(`*Destino:* ${destWa}`);
  const logisticsWa = data.logistics_mode || data.logistics || '';
  if (logisticsWa) lines.push(`*Logística:* ${logisticsWa}`);
  const canalWa = data.canal_preferido || data.channel_preference || data.channel_pref || '';
  if (canalWa) lines.push(`*Canal Preferido:* ${canalWa}`);
  const misionWa = data.mision || data.mission || data.mission_type || '';
  if (misionWa) lines.push(`*Misión:* ${misionWa}`);
  lines.push(``);
  lines.push(`*Instrucción de Almacén Durango:* Favor de adjuntar fotografía de la pieza con un flexómetro de referencia para cotejo 1:1.`);
  if (data.has_photo) lines.push(`[Adjunto foto de placa/equipo para cotejo 1:1]`);
  lines.push(`Favor de confirmar tiempo de despacho en Almacén Central Durango.`);
  return `https://wa.me/526183670664?text=${encodeURIComponent(lines.join('\n'))}`;
}
