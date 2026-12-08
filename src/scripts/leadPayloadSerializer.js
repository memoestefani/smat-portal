/**
 * SMAT Minerals — Canonical Engineering Snapshot & Lead Payload Serializer (SLICE-BOM-A12 · LCOM4=1)
 * Extraído por costura limpia desde `sapAndLeadExportEngine.js` (Zero-Network).
 */
import { generateSmatPartCode } from './districtProfilesAndSkuCatalog.js';

function dataMetrologyFallback(d, met) {
  return d.metrology_summary || met.summary || met.raw || (
    (met.cw !== undefined || met.solidsPctCw !== undefined)
      ? `Cw=${met.cw ?? met.solidsPctCw}% | Sm=${met.sm ?? met.pulpDensityKgL ?? 1.40} kg/L | P80=${met.p80 ?? met.targetP80Microns ?? 150} µm | Gy=${met.dryMassKg ?? met.gySampleMassKg ?? 0.25} kg`
      : ''
  );
}

export function buildCanonicalEngineeringSnapshotImpl(d = {}) {
  const m = d.metrics || {};
  const tco = d.tco || {};
  const ps = d.part_specs || {};
  const ce = d.clearance_eval || {};
  const kin = d.kinematics || {};
  const met = d.metrology || {};
  const gate = d.gate_eval || {};
  const measures = (d.dim_outer_dia || d.dim_shaft_bore)
    ? `DE ~${d.dim_outer_dia || 'N/A'} mm | Barreno/Flecha ~${d.dim_shaft_bore || 'N/A'} mm`
    : (d.medidas || '');
  const flowM3h = m.flow_m3h ?? d.flow_m3h ?? 180;
  const solidsCw = m.solids_cw ?? d.solids_cw ?? 45;
  const d80Um = m.d80_um ?? d.d80_um ?? 180;
  const slurrySg = m.slurry_sg ?? d.slurry_sg ?? '1.40';
  const solidsCv = d.cv ?? d.solidsVolumetricPercent ?? m.solids_cv ?? '23.3';
  const critVel = m.critical_velocity_ms ?? d.critical_velocity_ms ?? '2.35';
  const safeVel = d.v_rec ?? d.recommendedPipeVelocityMs ?? m.safe_velocity_ms ?? '2.82';
  const durandFl = d.fl ?? d.durandFactorFL ?? m.durand_fl ?? '1.08';
  const headRatio = m.head_ratio ?? d.headDeratingFactorHr ?? '0.88';
  const effRatio = m.eff_ratio_er ?? m.eff_ratio_er ?? d.effDeratingFactorEr ?? '0.84';
  const impellerLifeH = d.impeller_life_h ?? m.impeller_life_h ?? d.estimatedImpellerLifeHours ?? 1850;
  const wearLifeRatio = d.wear_life_ratio ?? m.wear_life_ratio ?? d.wearLifeRatio ?? '3.8';
  const altitudeMsnm = m.altitude_msnm ?? d.altitude_msnm ?? d.altitudeM ?? 2200;
  const pAtmMca = d.p_atm_mca ?? m.p_atm_mca ?? d.pAtmHeadMca ?? Number(Math.max(5.0, 10.33 - (Number(altitudeMsnm) / 900)).toFixed(2));
  const deltaNpshM = d.delta_npsh_m ?? m.delta_npsh_m ?? d.deltaNpshLossM ?? Number((10.33 - Number(pAtmMca)).toFixed(2));
  const motorDeratingIec = d.motor_derating_iec ?? m.motor_derating_iec ?? d.motorDeratingFactor ?? (Number(altitudeMsnm) > 1000 ? Number(Math.max(0.70, 1.0 - ((Number(altitudeMsnm) - 1000) / 10000)).toFixed(3)) : 1.0);
  const kMotorAlt = d.k_motor_alt ?? m.k_motor_alt ?? d.combinedMotorAltitudeMultiplier ?? Number((1.0 / Math.max(0.25, Number(effRatio) * Number(motorDeratingIec))).toFixed(3));
  const recAlloy = m.recommended_alloy || d.recommended_alloy || 'High Chrome A05 (>650 HB)';
  const hydraulicsStr = (m.flow_m3h !== undefined || m.slurry_sg !== undefined || d.hidraulica)
    ? (d.hidraulica || `Q: ${flowM3h} m³/h | Cw: ${solidsCw}% (d80: ${d80Um} µm) | Sm: ${slurrySg} kg/L (${solidsCv}% Cv) | Vc: ${critVel} m/s | HR: ${headRatio} | ηr: ${effRatio} | Vida: ${impellerLifeH}h (${wearLifeRatio}x) | ${recAlloy}`)
    : '';
  const tcoTons = tco.tco_tons_at_risk !== undefined ? tco.tco_tons_at_risk : m.tco_tons_at_risk;
  const tcoHrs = tco.tco_downtime_hrs !== undefined ? tco.tco_downtime_hrs : m.tco_downtime_hrs;
  const tcoSummary = tco.tco_summary || m.tco_summary || '';
  const tcoStr = (tcoTons !== undefined || tcoSummary)
    ? `~${tcoTons || 0} ton en riesgo (${tcoHrs || 4}h) | ${tcoSummary}`
    : (d.tco_str || '');
  const resolvedMat = d.material || d.wet_material || d.pump_material || '';
  const resolvedDrive = d.transmision || d.drive_arrangement || kin.arrangement || kin.arrangementCode || '';
  const resolvedStation = d.estacion || d.station_number || d.assembly_station || ps.station_number || ps.station || '';
  const resolvedWeight = d.peso_kg || d.part_weight_kg || ps.weight_kg || '';
  const resolvedClaro = d.claro_mm !== undefined ? d.claro_mm : (d.front_clearance_mm ?? ce.frontClearanceMm ?? '');
  const resolvedDeltaEta = d.delta_eta_v !== undefined ? d.delta_eta_v : (ce.volumetricEfficiencyDropPct ?? ce.volumetricEfficiencyLossPct);
  const resolvedPipeVelLoss = d.pipe_vel_loss_pct !== undefined ? d.pipe_vel_loss_pct : (ce.pipeVelocityMarginLossPct ?? '');
  const resolvedU2 = d.u2_ms || d.tip_speed_ms || kin.tipSpeedMs || '';
  const resolvedPumpRpm = d.n2_rpm || d.pump_rpm || kin.pumpRpm || '';
  const resolvedFrKn = d.fr_kn !== undefined ? d.fr_kn : (d.belt_radial_load_kn ?? kin.beltRadialLoadKn);
  const resolvedFlood = d.inmunidad_sumidero || dataSumpCompat(d, kin);
  const resolvedStructural = d.razon_estructural || d.structural_reason || ce.structuralReasonEs || '';
  const resolvedL10h = d.l10h || d.bearing_l10h || kin.bearingL10Hours || kin.estimatedL10hHours || '';
  const resolvedMetrology = d.metrologia || dataMetrologyFallback(d, met);
  const phVal = (d.ph !== undefined && d.ph !== '') ? d.ph : ((d.pulpPh !== undefined && d.pulpPh !== '') ? d.pulpPh : m.pulp_ph);
  const sealBranch = d.seal_branch || d.sealBranch || ce.sealBranch || '';
  const b2Mm = d.b2_mm || d.impellerExitWidthMm || ce.impellerExitWidthMm || '';
  const capCKn = d.cap_c_kn || d.dynamicCapacityCkN || kin.dynamicCapacityCkN || '';
  const rhopVal = d.rhop ?? d.oreDensitySg ?? met.sm ?? met.pulpDensityKgL;
  const gateClass = d.gate_classification || gate.classification || 'PRIORITY_MINING_PLANT';
  const trustBoundaryId = d.trust_boundary_id || gate.activeTrustBoundaryId || '';
  const resolvedMision = String(d.mision || d.mission || d.mission_type || (d.isOpex === false ? 'equipos' : 'refacciones')).trim();
  const resolvedQty = Math.max(1, Math.round(Number(d.quantity ?? d.cantidad ?? 1)));
  const resolvedPlacaRef = String(d.client_reference || d.placa_ref || d.ref_cliente || '').trim();
  const resolvedLogistics = String(d.logistics_mode || d.logistics || 'retiro').trim();
  const resolvedCanalPref = String(d.canal_preferido || d.channel_preference || d.channel_pref || 'whatsapp').trim();
  const resolvedDest = String(d.delivery_destination || d.destination || d.destino || 'Retiro en Almacén Central Durango').trim();
  return {
    folio: d.folio || 'SMAT-2026-RFQ',
    urgencia: (resolvedMision === 'equipos' || d.isOpex === false) ? 'proyecto' : 'paro',
    nombre: d.name || d.contact_name || d.nombre || '',
    empresa: d.company || d.company_name || d.empresa || '',
    telefono: d.phone || d.phone_number || d.telefono || '',
    correo: d.email || d.email_address || d.correo || '',
    equipo: d.part_name || d.role || d.equipo || '',
    codigo: d.smat_code || d.codigo || generateSmatPartCode(d),
    pieza: d.atomic_code || d.pieza || d.part_slug || '',
    ref_cliente: resolvedPlacaRef,
    cantidad: resolvedQty,
    placa_ref: resolvedPlacaRef,
    logistics_mode: resolvedLogistics,
    canal_preferido: resolvedCanalPref,
    mision: resolvedMision,
    delivery_destination: resolvedDest,
    medidas: measures,
    perfil_pulpa: d.pulp_profile || d.perfil_pulpa || '',
    hidraulica: hydraulicsStr,
    tco: tcoStr,
    material: resolvedMat ? String(resolvedMat) : '',
    transmision: resolvedDrive ? String(resolvedDrive) : '',
    estacion: resolvedStation ? String(resolvedStation) : '',
    peso_kg: resolvedWeight !== '' && resolvedWeight !== undefined ? Number(resolvedWeight) : '',
    claro_mm: resolvedClaro !== '' && resolvedClaro !== undefined ? Number(resolvedClaro) : '',
    delta_eta_v: resolvedDeltaEta !== undefined && resolvedDeltaEta !== '' ? Number(resolvedDeltaEta) : '',
    pipe_vel_loss_pct: resolvedPipeVelLoss !== undefined && resolvedPipeVelLoss !== '' ? Number(resolvedPipeVelLoss) : '',
    u2_ms: resolvedU2 !== '' && resolvedU2 !== undefined ? Number(resolvedU2) : '',
    n2_rpm: resolvedPumpRpm !== '' && resolvedPumpRpm !== undefined ? Number(resolvedPumpRpm) : '',
    fr_kn: resolvedFrKn !== undefined && resolvedFrKn !== '' ? Number(resolvedFrKn) : '',
    inmunidad_sumidero: resolvedFlood ? String(resolvedFlood) : '',
    razon_estructural: resolvedStructural ? String(resolvedStructural) : '',
    l10h: resolvedL10h !== '' && resolvedL10h !== undefined ? Number(resolvedL10h) : '',
    metrologia: resolvedMetrology ? String(resolvedMetrology) : '',
    ph: phVal !== undefined && phVal !== '' ? Number(phVal) : '',
    seal_branch: sealBranch ? String(sealBranch) : '',
    b2_mm: b2Mm !== '' && b2Mm !== undefined ? Number(b2Mm) : '',
    cap_c_kn: capCKn !== '' && capCKn !== undefined ? Number(capCKn) : '',
    fl: (d.fl !== undefined || d.durandFactorFL !== undefined || m.durand_fl !== undefined) ? Number(durandFl) : '',
    cv: (d.cv !== undefined || d.solidsVolumetricPercent !== undefined || m.solids_cv !== undefined) ? Number(solidsCv) : '',
    v_rec: (d.v_rec !== undefined || d.recommendedPipeVelocityMs !== undefined || m.safe_velocity_ms !== undefined) ? Number(safeVel) : '',
    rhop: rhopVal !== undefined ? Number(rhopVal) : '',
    lib_um: met.liberationSizeMicrons !== undefined ? Number(met.liberationSizeMicrons) : (d.lib_um !== undefined ? Number(d.lib_um) : ''),
    grade: (met.headGradePercent !== undefined || met.oreGradeDecimal !== undefined) ? Number(met.headGradePercent ?? met.oreGradeDecimal) : (d.grade !== undefined ? Number(d.grade) : ''),
    air_psi: met.airPressurePsi !== undefined ? Number(met.airPressurePsi) : (d.air_psi !== undefined ? Number(d.air_psi) : ''),
    gy_c: met.samplingConstantC !== undefined ? Number(met.samplingConstantC) : (d.gy_c !== undefined ? Number(d.gy_c) : ''),
    gy_err: met.relativeErrorSigma !== undefined ? Number(met.relativeErrorSigma) : (d.gy_err !== undefined ? Number(d.gy_err) : ''),
    rr_n: met.rosinRammlerSlopeN !== undefined ? Number(met.rosinRammlerSlopeN) : (d.rr_n !== undefined ? Number(d.rr_n) : ''),
    ret_p80: met.retainedPercentAtP80 !== undefined ? Number(met.retainedPercentAtP80) : (d.ret_p80 !== undefined ? Number(d.ret_p80) : ''),
    eff_ratio_er: Number(effRatio),
    impeller_life_h: Number(impellerLifeH),
    wear_life_ratio: Number(wearLifeRatio),
    p_atm_mca: Number(pAtmMca),
    delta_npsh_m: Number(deltaNpshM),
    motor_derating_iec: Number(motorDeratingIec),
    k_motor_alt: Number(kMotorAlt),
    gate_classification: String(gateClass),
    trust_boundary_id: String(trustBoundaryId),
    rho_f: d.rho_f ?? d.cyclone_circuit?.feedSg ?? '',
    rho_u: d.rho_u ?? d.cyclone_circuit?.underflowSg ?? '',
    rho_o: d.rho_o ?? d.cyclone_circuit?.overflowSg ?? '',
    rs_pct: d.rs_pct ?? d.cyclone_circuit?.solidsRecoveryPct ?? '',
    cv_u: d.cv_u ?? d.cyclone_circuit?.underflowCvPct ?? '',
    d50c: d.d50c ?? d.cyclone_circuit?.d50cMicrons ?? '',
    roping_risk: d.roping_risk !== undefined ? String(d.roping_risk) : (d.cyclone_circuit?.ropingRisk !== undefined ? (d.cyclone_circuit.ropingRisk ? '1' : '0') : ''),
    g5_confirm: d.g5_confirm !== undefined ? String(d.g5_confirm) : (d.g5_advance_confirmed ? '1' : ''),
    circuito: d.circuit || d.circuito || '',
    notas_especiales: d.custom_notes || d.notas_especiales || '',
    detalles: d.details || d.detalles || '',
    destino: d.destination || d.destino || ''
  };
}

function dataSumpCompat(d, kin) {
  return d.sump_flood_immunity || kin.sumpFloodImmunity || '';
}

export function buildAcuseUrlParams(d = {}) {
  const snap = buildCanonicalEngineeringSnapshotImpl(d);
  const paramsObj = {
    folio: snap.folio,
    nombre: snap.nombre,
    empresa: snap.empresa,
    telefono: snap.telefono,
    correo: snap.correo,
    equipo: snap.equipo,
    codigo: snap.codigo,
    detalles: snap.detalles,
    destino: snap.destino,
    urgencia: snap.urgencia
  };
  const optionalKeys = [
    'circuito', 'notas_especiales',
    'pieza', 'material', 'transmision', 'estacion', 'peso_kg', 'cantidad', 'placa_ref', 'logistics_mode', 'canal_preferido', 'mision', 'delivery_destination',
    'claro_mm', 'delta_eta_v', 'pipe_vel_loss_pct', 'u2_ms', 'n2_rpm',
    'fr_kn', 'inmunidad_sumidero', 'razon_estructural', 'l10h', 'metrologia',
    'ref_cliente', 'medidas', 'perfil_pulpa', 'hidraulica', 'tco',
    'ph', 'seal_branch', 'b2_mm', 'cap_c_kn', 'fl', 'cv', 'v_rec',
    'rhop', 'lib_um', 'grade', 'air_psi', 'gy_c', 'gy_err', 'rr_n', 'ret_p80',
    'eff_ratio_er', 'impeller_life_h', 'wear_life_ratio',
    'p_atm_mca', 'delta_npsh_m', 'motor_derating_iec', 'k_motor_alt',
    'gate_classification', 'trust_boundary_id',
    'rho_f', 'rho_u', 'rho_o', 'rs_pct', 'cv_u', 'd50c', 'roping_risk', 'g5_confirm'
  ];
  for (const key of optionalKeys) {
    if (snap[key] !== undefined && snap[key] !== '') {
      paramsObj[key] = String(snap[key]);
    }
  }
  return new URLSearchParams(paramsObj);
}

export function resolveInternalBudgetCategory(d = {}) {
  const circuit = String(d.circuit || d.process_circuit || '').toLowerCase();
  const role = String(d.role_id || d.role || '').toLowerCase();
  const code = String(d.smat_code || '').toUpperCase();
  if (
    circuit === 'control_procesos' ||
    code.startsWith('SMAT-CTRL-') ||
    role.includes('marcy') ||
    role.includes('balanza') ||
    role.includes('batch') ||
    role.includes('tamiz') ||
    role.includes('tamices')
  ) {
    return 'CONTROL_PROCESOS';
  }
  if (
    d.isOpex === false ||
    d.mission === 'equipos' ||
    code.startsWith('SMAT-SKID-') ||
    code.endsWith('-CELL') ||
    code.endsWith('-BANK') ||
    code.endsWith('-PRESS') ||
    role.includes('skid') ||
    role.includes('celda') ||
    role.includes('bateria') ||
    role.includes('filtro_prensa') ||
    role.includes('prensa_completa')
  ) {
    return 'PROYECTO_EQUIPOS';
  }
  return 'OPERACION_SPARE_PARTS';
}

export function buildLeadWebhookPayload(d = {}, channelOrigin = 'web_quote_wizard') {
  const honeypotVal = d.website || d.website_honeypot || '';
  const snap = buildCanonicalEngineeringSnapshotImpl(d);
  return {
    ...snap,
    codigo_smat: snap.codigo,
    atomic_code: snap.pieza,
    codigo_pieza_atomica: snap.pieza,
    referencia_cliente: snap.ref_cliente,
    medidas_flexometro: snap.medidas,
    perfil_pulpa_mina: snap.perfil_pulpa,
    memoria_hidraulica: snap.hidraulica,
    memoria_hidraulica_durand: snap.hidraulica,
    tco_resumen: snap.tco,
    proyeccion_tco: snap.tco,
    material_bombeo: snap.material,
    material_wet_end: snap.material,
    arreglo_transmision: snap.transmision,
    estacion_armado: snap.estacion,
    estacion_despiece: snap.estacion,
    peso_pieza_kg: snap.peso_kg,
    claro_axial_mm: snap.claro_mm,
    perdida_eficiencia_vol_pct: snap.delta_eta_v,
    velocidad_periferica_u2_ms: snap.u2_ms,
    velocidad_punta_u2_ms: snap.u2_ms,
    rpm_bomba_n2: snap.n2_rpm,
    carga_radial_fr_kn: snap.fr_kn,
    dictamen_estructural: snap.razon_estructural,
    vida_rodamiento_l10h: snap.l10h,
    memoria_metrologica: snap.metrologia,
    cedula_metrologia: snap.metrologia,
    derating_eficiencia_er: snap.eff_ratio_er,
    vida_estimada_impulsor_h: snap.impeller_life_h,
    perdida_npsh_altitud_m: snap.delta_npsh_m,
    derating_motor_iec: snap.motor_derating_iec,
    multiplicador_motor_altitud: snap.k_motor_alt,
    perdida_margen_vc_pct: snap.pipe_vel_loss_pct,
    clasificacion_compuerta: snap.gate_classification,
    especificacion_tecnica: snap.detalles,
    destino: snap.destino || 'Durango',
    modalidad_logistica: snap.destino || 'Durango',
    cantidad: snap.cantidad,
    placa_ref: snap.placa_ref,
    logistics_mode: snap.logistics_mode,
    canal_preferido: snap.canal_preferido,
    mision: snap.mision,
    delivery_destination: snap.delivery_destination,
    canal: channelOrigin,
    website: honeypotVal
  };
}

/**
 * Serializador puro único para enlace WhatsApp con Folio, partidas/masa y banda logística (`SLICE-V31-A08`).
 * @param {Record<string, any>} [opts={}]
 * @returns {string}
 */
export function buildStructuredWhatsAppOrderUrl(opts = {}) {
  const isEn = String(opts.lang || 'es').toLowerCase() === 'en';
  const folio = String(opts.folio || '').trim() || 'SMAT-2026-RFQ';
  const items = Array.isArray(opts.items) ? opts.items : [];
  const priv = Array.isArray(opts.privatePartList) ? opts.privatePartList.map((x) => String(x || '').trim()).filter(Boolean) : [];
  const contact = opts.contact || {};
  const company = String(opts.company || contact.company || '').trim();
  const requester = String(opts.name || contact.name || '').trim();
  const miningGroup = String(opts.miningGroup ?? opts.mining_group ?? '').trim();
  const miningUnit = String(opts.miningUnit ?? opts.mining_unit ?? '').trim();
  const lane = String(opts.lane || '').trim();
  const intent = String(opts.intent || '').trim();
  const destination = String(opts.destination || contact.destination || '').trim();
  const details = String(opts.details || contact.details || '').trim();
  const freightBand = String(opts.freightBand || '').trim();
  const totalMassKg = opts.totalMassKg !== null && opts.totalMassKg !== undefined && Number(opts.totalMassKg) > 0
    ? Number(opts.totalMassKg)
    : null;

  const itemLines = items.map((it) => {
    const sku = String(it?.skuId || it?.id || 'SMAT-SKU').trim().toUpperCase();
    const dims = [String(it?.size || '').trim(), String(it?.material || '').trim()].filter(Boolean).join(' ');
    const qty = Math.max(1, Math.round(Number(it?.qty) || 1));
    const hasMass = it?.unitWeightKg !== null && it?.unitWeightKg !== undefined && Number(it?.unitWeightKg) > 0;
    const wt = hasMass ? `${it.unitWeightKg} kg` : (isEn ? 'wt TBD' : 'peso x conf.');
    return `${sku}${dims ? ` (${dims})` : ''} x${qty} [${wt}]`;
  });

  const header = isEn ? '[SMAT-DGO B2B RFQ]' : '[SMAT-DGO COTIZACION B2B]';
  const siteInfo = [miningGroup, miningUnit].filter(Boolean).join(' / ');
  const massBandLabel = freightBand
    ? (totalMassKg ? `${totalMassKg} kg · ${freightBand}` : freightBand)
    : (totalMassKg ? `${totalMassKg} kg` : '');

  const parts = [
    header,
    `Folio: ${folio}`,
    lane ? `${isEn ? 'Lane' : 'Modalidad'}: ${lane}` : '',
    intent ? `${isEn ? 'Type' : 'Tipo'}: ${intent}` : '',
    company ? `${isEn ? 'Company/Mine' : 'Empresa/Mina'}: ${company}` : '',
    siteInfo ? `${isEn ? 'Site' : 'Unidad'}: ${siteInfo}` : '',
    requester ? `${isEn ? 'Requester' : 'Solicitante'}: ${requester}` : '',
    destination ? `${isEn ? 'Delivery' : 'Entrega'}: ${destination}` : '',
    itemLines.length ? `${isEn ? 'Items' : 'Partidas'}: ${itemLines.join('; ')}` : '',
    massBandLabel ? `${isEn ? 'Mass/Freight' : 'Masa/Flete'}: ${massBandLabel}` : '',
    priv.length ? `${isEn ? 'Private list' : 'Lista privada'}: ${priv.join(' | ')}` : '',
    opts.g5AdvanceConfirmed ? (isEn ? '50%/50% confirmed' : '50%/50% confirmado') : '',
    opts.coreReturnEnabled ? (isEn ? 'GGG40 Core exchange included' : 'Casco GGG40 incluido') : '',
    details ? `${isEn ? 'Notes/Tag' : 'Notas/Tag'}: ${details}` : '',
  ].filter(Boolean);

  return `https://wa.me/526183670664?text=${encodeURIComponent(parts.join(' | '))}`;
}
