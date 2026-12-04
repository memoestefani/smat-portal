/**
 * SMAT MINERALS - Google Apps Script Lead Intake Webhook (`SLICE-V15A-14`)
 * Archivo: tools/google_apps_script/Code.gs
 * Versión: 4.0 (Rate Limit CacheService 4 cubetas + Deduplicación idempotency_key 600s + lista_partidas_privada + JSON code === 200)
 */

var RATE_LIMIT_BUCKETS = [
  { key: "rl_1m", ttlSec: 60, maxHits: 12 },
  { key: "rl_5m", ttlSec: 300, maxHits: 40 },
  { key: "rl_1h", ttlSec: 3600, maxHits: 180 },
  { key: "rl_24h", ttlSec: 86400, maxHits: 1200 }
];

function checkRateLimitBuckets(cache) {
  if (!cache) return { allowed: true };
  for (var i = 0; i < RATE_LIMIT_BUCKETS.length; i++) {
    var bucket = RATE_LIMIT_BUCKETS[i];
    var rawCount = cache.get(bucket.key);
    var count = rawCount ? parseInt(rawCount, 10) : 0;
    if (count >= bucket.maxHits) {
      return { allowed: false, bucket: bucket.key, retryAfterSec: bucket.ttlSec };
    }
    cache.put(bucket.key, String(count + 1), bucket.ttlSec);
  }
  return { allowed: true };
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return ContentService.createTextOutput(JSON.stringify({
      status: "busy",
      code: 503,
      message: "Lead intake busy, retry with jitter"
    })).setMimeType(ContentService.MimeType.JSON);
  }

  try {
    var params = {};
    if (e.postData && e.postData.contents) {
      try {
        params = JSON.parse(e.postData.contents);
      } catch (err) {
        params = e.parameter || {};
      }
    } else {
      params = e.parameter || {};
    }
    var data = params;

    // 1. Trampa honeypot anti-spam
    if (data.website && String(data.website).trim().length > 0) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "ok",
        code: 200,
        message: "Request accepted"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    var cache = CacheService.getScriptCache();

    // 2. Deduplicacion idempotente por huella SHA-256 (`TTL 600 s`)
    var idempotencyKey = String(data.idempotency_key || "").trim();
    if (cache && idempotencyKey) {
      var cachedFolio = cache.get("idem_" + idempotencyKey);
      if (cachedFolio) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "ok",
          code: 200,
          folio: cachedFolio,
          duplicate: true,
          message: "Duplicate submission deduplicated"
        })).setMimeType(ContentService.MimeType.JSON);
      }
    }

    // 3. Rate limiting por 4 cubetas temporales en CacheService
    var rateCheck = checkRateLimitBuckets(cache);
    if (!rateCheck.allowed) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "rate_limited",
        code: 429,
        bucket: rateCheck.bucket,
        retry_after_sec: rateCheck.retryAfterSec,
        message: "Rate limit exceeded"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName("LEADS");

    if (!sheet) {
      sheet = ss.insertSheet("LEADS");
      var headers = [
        'created_at', 'folio', 'idempotency_key', 'urgencia', 'puerta_interna',
        'nombre', 'empresa', 'telefono', 'correo', 'equipo_solicitado',
        'codigo_smat', 'lista_partidas_privada', 'referencia_cliente', 'medidas_flexometro',
        'perfil_pulpa_mina', 'memoria_hidraulica_durand', 'proyeccion_tco', 'material_bombeo',
        'arreglo_transmision', 'peso_pieza_kg', 'claro_axial_mm', 'perdida_eficiencia_vol_pct',
        'velocidad_periferica_u2_ms', 'rpm_bomba_n2', 'carga_radial_fr_kn', 'inmunidad_sumidero',
        'dictamen_estructural', 'vida_rodamiento_l10h', 'derating_eficiencia_er', 'vida_estimada_impulsor_h',
        'perdida_npsh_altitud_m', 'derating_motor_iec', 'multiplicador_motor_altitud', 'perdida_margen_vc_pct',
        'clasificacion_compuerta', 'memoria_metrologica', 'detalles_pulpa', 'destino_entrega',
        'modalidad_compra', 'grupo_minero', 'unidad_minera', 'intencion_solicitud', 'modalidad_entrega', 'confirmacion_anticipo_g5', 'intercambio_casco',
        'canal_origen', 'estatus'
      ];
      sheet.appendRow(headers);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#f1f5f9");
    }

    var now = new Date();
    var createdAt = Utilities.formatDate(now, "America/Monterrey", "yyyy-MM-dd HH:mm:ss");
    var folio = data.folio || ("SMAT-" + now.getFullYear() + "-" + Math.floor(1000 + Math.random() * 9000));
    var urgencia = data.urgencia || "general";
    var puertaInterna = data.puerta_interna || "OPERACION_SPARE_PARTS";
    var nombre = data.nombre || data.contact_name || "";
    var empresa = data.empresa || data.company_name || "";
    var telefono = data.telefono || data.phone_number || "";
    var correo = data.correo || data.email_address || "";
    var equipo = data.equipo || data.role_id || "";
    var codigoSmat = data.codigo_smat || data.codigo || data.smat_code || "";
    var listaPartidasPrivada = data.lista_partidas_privada || data.private_part_list || "";
    var refCliente = data.referencia_cliente || data.client_reference || "";
    var medidasFlex = data.medidas_flexometro || data.medidas || "";
    var perfilPulpa = data.perfil_pulpa_mina || data.perfil_pulpa || data.pulp_profile || "";
    var memoriaHidraulica = data.memoria_hidraulica_durand || data.memoria_hidraulica || data.hidraulica || "";
    var tcoResumen = data.proyeccion_tco || data.tco_resumen || data.tco || "";
    var materialWetEnd = data.material_bombeo || data.material_wet_end || data.material || "";
    var arregloTransmision = data.arreglo_transmision || data.transmision || "";
    var pesoPiezaKg = data.peso_pieza_kg || data.peso_kg || "";
    var claroAxialMm = data.claro_axial_mm || data.claro_mm || "";
    var perdidaEficienciaVolPct = data.perdida_eficiencia_vol_pct || data.delta_eta_v || "";
    var velocidadPuntaU2 = data.velocidad_periferica_u2_ms || data.velocidad_punta_u2_ms || data.u2_ms || "";
    var rpmBombaN2 = data.rpm_bomba_n2 || data.n2_rpm || "";
    var cargaRadialFrKn = data.carga_radial_fr_kn || data.fr_kn || "";
    var inmunidadSumidero = data.inmunidad_sumidero || "";
    var dictamenEstructural = data.dictamen_estructural || data.razon_estructural || "";
    var vidaRodamientoL10h = data.vida_rodamiento_l10h || data.l10h || "";
    var deratingEficienciaEr = data.derating_eficiencia_er || data.eff_ratio_er || "";
    var vidaEstimadaImpulsorH = data.vida_estimada_impulsor_h || data.impeller_life_h || "";
    var perdidaNpshAltitudM = data.perdida_npsh_altitud_m || data.delta_npsh_m || "";
    var deratingMotorIec = data.derating_motor_iec || data.motor_derating_iec || "";
    var multiplicadorMotorAlt = data.multiplicador_motor_altitud || data.k_motor_alt || "";
    var perdidaMargenVcPct = data.perdida_margen_vc_pct || data.pipe_vel_loss_pct || "";
    var clasificacionCompuerta = data.clasificacion_compuerta || data.gate_classification || "";
    var cedulaMetrologia = data.memoria_metrologica || data.cedula_metrologia || data.metrologia || "";
    var detalles = data.detalles || data.especificacion_tecnica || data.spec_details || "";
    var destino = data.destino || data.destination || "Durango";
    var modalidadCompra = data.lane || data.modalidad_compra || "";
    var grupoMinero = data.mining_group || data.grupo_minero || "";
    var unidadMinera = data.mining_unit || data.unidad_minera || "";
    var intencionSolicitud = data.intent || data.intencion_solicitud || "";
    var modalidadEntrega = data.destination || data.modalidad_entrega || destino;
    var confirmacionAnticipoG5 = (data.g5_advance_confirmed === true || String(data.g5_advance_confirmed || "").toLowerCase() === "true") ? "SI" : "NO";
    var intercambioCasco = (data.core_return_enabled === true || String(data.core_return_enabled || "").toLowerCase() === "true") ? "SI" : "NO";
    var canal = data.canal || "web_quote_wizard";
    var estatus = "NUEVO_SIN_CONTACTAR";

    sheet.appendRow([
      createdAt, folio, idempotencyKey, urgencia, puertaInterna,
      nombre, empresa, telefono, correo, equipo,
      codigoSmat, listaPartidasPrivada, refCliente, medidasFlex,
      perfilPulpa, memoriaHidraulica, tcoResumen, materialWetEnd,
      arregloTransmision, pesoPiezaKg, claroAxialMm, perdidaEficienciaVolPct,
      velocidadPuntaU2, rpmBombaN2, cargaRadialFrKn, inmunidadSumidero,
      dictamenEstructural, vidaRodamientoL10h, deratingEficienciaEr, vidaEstimadaImpulsorH,
      perdidaNpshAltitudM, deratingMotorIec, multiplicadorMotorAlt, perdidaMargenVcPct,
      clasificacionCompuerta, cedulaMetrologia, detalles, destino,
      modalidadCompra, grupoMinero, unidadMinera, intencionSolicitud, modalidadEntrega, confirmacionAnticipoG5, intercambioCasco,
      canal, estatus
    ]);

    if (cache && idempotencyKey) {
      cache.put("idem_" + idempotencyKey, folio, 600);
    }

    var lastRow = sheet.getLastRow();
    var sheetUrl = ss.getUrl() + "#gid=" + sheet.getSheetId() + "&range=A" + lastRow;

    var emailSubject = (urgencia === "paro" ? "[URGENTE - PARO] " : "[NUEVO LEAD] ") + "Folio: " + folio + " - " + empresa;
    var emailBody =
      "NUEVA SOLICITUD RECIBIDA EN SMATMINERALS.COM\n" +
      "--------------------------------------------------\n" +
      "Folio Formal: " + folio + "\n" +
      "Puerta Comercial: " + puertaInterna + "\n" +
      "Familia SMAT: " + codigoSmat + "\n" +
      (listaPartidasPrivada ? "Lista Privada de Partidas (Excel/Cliente): " + listaPartidasPrivada + "\n" : "") +
      "Nombre: " + nombre + "\n" +
      "Mina / Empresa: " + empresa + "\n" +
      "Teléfono / WhatsApp: " + telefono + "\n" +
      "Correo: " + correo + "\n" +
      "Destino: " + destino + "\n" +
      "Detalles: " + detalles + "\n" +
      "Ver Fila: " + sheetUrl + "\n";

    try {
      MailApp.sendEmail({
        to: "ventas@smatminerals.com",
        subject: emailSubject,
        body: emailBody
      });
    } catch (mailErr) {
      Logger.log("Error enviando alerta por correo: " + mailErr);
    }

    return ContentService.createTextOutput(JSON.stringify({
      status: "ok",
      code: 200,
      folio: folio,
      message: "Lead registrado exitosamente"
    })).setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({
      status: "error",
      code: 500,
      message: error.toString()
    })).setMimeType(ContentService.MimeType.JSON);

  } finally {
    lock.releaseLock();
  }
}
