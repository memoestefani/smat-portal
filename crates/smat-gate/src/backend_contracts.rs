use std::fs;
use std::path::Path;

/// Invariante 15 ([ARB-SMAT-98]): Contratos end-to-end de ingesta (/api/rfq <-> Code.gs),
/// allowlist de telemetria, codec compartible lossless (?rfq_v4=) y cero selectores DOM fantasma.
pub fn verify_backend_and_dom_contracts(site_root: &Path) -> Result<(), String> {
    let relay_js = fs::read_to_string(site_root.join("src/scripts/rfqEdgeRelayCore.js"))
        .map_err(|e| format!("Error leyendo rfqEdgeRelayCore.js: {}", e))?;
    let attr_js = fs::read_to_string(site_root.join("src/scripts/zeroCookieAttribution.js"))
        .map_err(|e| format!("Error leyendo zeroCookieAttribution.js: {}", e))?;
    let code_gs = fs::read_to_string(site_root.join("tools/google_apps_script/Code.gs"))
        .map_err(|e| format!("Error leyendo tools/google_apps_script/Code.gs: {}", e))?;
    let codec_js = fs::read_to_string(site_root.join("src/scripts/rfqShareCodec.js"))
        .map_err(|e| format!("Error leyendo rfqShareCodec.js: {}", e))?;

    let telemetry_contract_js = fs::read_to_string(site_root.join("src/scripts/telemetryEventContract.js"))
        .unwrap_or_default();
    let serializer_js = fs::read_to_string(site_root.join("src/scripts/leadPayloadSerializer.js"))
        .unwrap_or_default();
    let acuse_js = fs::read_to_string(site_root.join("src/scripts/acuseSheetController.js"))
        .unwrap_or_default();

    validate_telemetry_allowlist_parity(&attr_js, &format!("{}\n{}", telemetry_contract_js, relay_js))?;
    validate_code_gs_webhook_contract(&code_gs)?;
    validate_lossless_share_codec(&codec_js)?;
    validate_no_synthetic_physics_defaults(&serializer_js, &acuse_js)?;
    validate_no_known_ghost_dom_selectors(site_root)?;

    Ok(())
}

pub fn validate_telemetry_allowlist_parity(attr_js: &str, relay_js: &str) -> Result<(), String> {
    if attr_js.contains("commerce_surface_view") && !relay_js.contains("'commerce_surface_view'") {
        return Err("rfqEdgeRelayCore.js ALLOWED_FUNNEL_EVENTS omite 'commerce_surface_view' emitido por zeroCookieAttribution.js".to_string());
    }
    if relay_js.contains("telemetryUrl") && relay_js.contains("env?.GSHEET_WEBHOOK_URL") {
        // Verifica que processFunnelTelemetryRelay no use GSHEET_WEBHOOK_URL como fallback de telemetria
        if let Some(idx) = relay_js.find("processFunnelTelemetryRelay") {
            let tail = &relay_js[idx..];
            let end = tail.find("export async function processRfqEdgeRelay").unwrap_or(tail.len());
            let fn_slice = &tail[..end];
            if fn_slice.contains("GSHEET_WEBHOOK_URL") || fn_slice.contains("SMAT_LEAD_UPSTREAM_URL") {
                return Err("processFunnelTelemetryRelay no debe caer a GSHEET_WEBHOOK_URL ni generar leads falsos".to_string());
            }
        }
    }
    Ok(())
}

pub fn validate_code_gs_webhook_contract(code_gs: &str) -> Result<(), String> {
    if !code_gs.contains("event_type") || !code_gs.contains("telemetry") {
        return Err("Code.gs debe filtrar event_type === 'telemetry' antes de insertar fila en LEADS".to_string());
    }
    if !code_gs.contains("_sig") || !code_gs.contains("computeHmacSha256Hex") && !code_gs.contains("verifyBodyHmac") {
        return Err("Code.gs debe validar firma HMAC en cuerpo JSON (_sig / _ts)".to_string());
    }
    for col in ["items_json", "items_summary_text", "total_mass_kg"] {
        if !code_gs.contains(col) {
            return Err(format!("Code.gs omite columna append-only '{}' para partidas estructuradas", col));
        }
    }
    Ok(())
}

pub fn validate_lossless_share_codec(codec_js: &str) -> Result<(), String> {
    for field in ["size", "material", "tradeInMode", "privatePartList"] {
        if !codec_js.contains(field) {
            return Err(format!("rfqShareCodec.js pierde campo obligatorio '{}' en enlace compartible", field));
        }
    }
    Ok(())
}

pub fn validate_no_synthetic_physics_defaults(serializer_js: &str, acuse_js: &str) -> Result<(), String> {
    if serializer_js.contains("?? 180") || serializer_js.contains("?? 2200") {
        return Err("leadPayloadSerializer.js no debe inyectar defaults fisicos sinteticos (?? 180 / ?? 2200)".to_string());
    }
    if acuse_js.contains("|| 'ZVZ'") || acuse_js.contains("|| '38500'") {
        return Err("acuseSheetController.js no debe imprimir fallbacks fisicos sinteticos ('ZVZ' / '38500') sin memoria verificada".to_string());
    }
    Ok(())
}

pub fn validate_no_known_ghost_dom_selectors(site_root: &Path) -> Result<(), String> {
    let scripts_dir = site_root.join("src/scripts");
    if !scripts_dir.is_dir() {
        return Ok(());
    }
    let banned_ghosts = [
        "#download-vendor-json-btn",
        "#download-vendor-vcard-btn",
        "#wb-submit-outbox-btn",
    ];
    for entry in fs::read_dir(&scripts_dir).map_err(|e| e.to_string())?.flatten() {
        let p = entry.path();
        if p.extension().and_then(|s| s.to_str()) == Some("js") {
            let text = fs::read_to_string(&p).unwrap_or_default();
            let fname = p.file_name().unwrap_or_default().to_string_lossy();
            for ghost in banned_ghosts {
                if text.contains(ghost) {
                    return Err(format!("Selector DOM fantasma prohibido '{}' en src/scripts/{}", ghost, fname));
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        validate_code_gs_webhook_contract, validate_lossless_share_codec,
        validate_no_synthetic_physics_defaults, validate_telemetry_allowlist_parity,
    };

    #[test]
    fn enforces_telemetry_isolation_and_allowlist() {
        let attr = "sendZeroCookieTelemetryBeacon('commerce_surface_view')";
        let bad_relay = "const ALLOWED = ['pdp_add']; async function processFunnelTelemetryRelay() { const x = env?.GSHEET_WEBHOOK_URL; } export async function processRfqEdgeRelay() {}";
        assert!(validate_telemetry_allowlist_parity(attr, bad_relay).is_err());

        let good_relay = "const ALLOWED = ['commerce_surface_view','pdp_add']; async function processFunnelTelemetryRelay() { const x = env?.SMAT_TELEMETRY_WEBHOOK_URL; } export async function processRfqEdgeRelay() {}";
        assert!(validate_telemetry_allowlist_parity(attr, good_relay).is_ok());
    }

    #[test]
    fn enforces_code_gs_telemetry_guard_hmac_and_items() {
        let bad_gs = "function doPost(e) { sheet.appendRow([]); }";
        assert!(validate_code_gs_webhook_contract(bad_gs).is_err());

        let good_gs = "function verifyBodyHmac() {} function doPost(e) { if (data.event_type === 'telemetry') return; var s = data._sig; var cols = ['items_json','items_summary_text','total_mass_kg']; }";
        assert!(validate_code_gs_webhook_contract(good_gs).is_ok());
    }

    #[test]
    fn enforces_lossless_rfq_share_codec_fields() {
        assert!(validate_lossless_share_codec("size material").is_err());
        assert!(validate_lossless_share_codec("size material tradeInMode privatePartList").is_ok());
    }

    #[test]
    fn enforces_no_synthetic_physics_defaults() {
        assert!(validate_no_synthetic_physics_defaults("const alt = x ?? 2200;", "").is_err());
        assert!(validate_no_synthetic_physics_defaults("const alt = null;", "const drive = x || 'ZVZ';").is_err());
        assert!(validate_no_synthetic_physics_defaults("const alt = null;", "const drive = verified ? x : '';").is_ok());
    }
}
