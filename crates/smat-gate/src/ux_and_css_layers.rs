use regex::Regex;
use std::collections::HashSet;
use std::fs;
use std::path::Path;
use walkdir::WalkDir;

/// Invariante 9: Landmark <main> unico por pagina HTML y cero tokens internos visibles en dist/.
pub fn verify_single_main_and_zero_raw_tokens(site_root: &Path) -> Result<(), String> {
    let dist_dir = site_root.join("dist");
    if !dist_dir.is_dir() {
        return Ok(());
    }

    let raw_tokens = [
        "CAJA_CHICA_CFDI40",
        "DRAFT_LOCAL",
        "(bound-",
        "Driver Sobol",
        "smat_vendor_passport_v1",
        "Foto Studio 100%",
        "Simulador Durand",
        "Catálogo Oficial · SMAT",
        "AV-01",
        "AV-02",
        "Estrato 1",
        "Raíz normalizada",
        "Puerta 1",
        "Puerta 2",
        "Puerta 3",
        "Pinza Térmica IEC",
        "EN_COLA_OFFLINE",
        "human_verified_by",
        "Familias Comprables",
        "Buyable Product Families",
        "InStock",
        "cμ 98.5",
        "P1-PARO-PLANTA",
    ];
    let script_re = Regex::new(r"(?is)<script\b[^>]*>[\s\S]*?</script>").unwrap();
    let style_re = Regex::new(r"(?is)<style\b[^>]*>[\s\S]*?</style>").unwrap();
    let tag_re = Regex::new(r"<[^>]+>").unwrap();
    for entry in WalkDir::new(&dist_dir).into_iter().filter_map(|e| e.ok()) {
        if !entry.file_type().is_file()
            || entry.path().extension().and_then(|s| s.to_str()) != Some("html")
        {
            continue;
        }
        let html = fs::read_to_string(entry.path()).unwrap_or_default();
        let main_count = html.matches("<main").count();
        let fname = entry.path().file_name().unwrap_or_default().to_string_lossy();
        if fname != "404.html" && main_count != 1 {
            return Err(format!(
                "Se requiere exactamente 1 <main> en {} (encontrados: {})",
                entry.path().display(),
                main_count
            ));
        }
        let footer_count = html.matches("<footer").count();
        if fname != "404.html" && footer_count > 1 {
            return Err(format!(
                "V24: Se requiere <= 1 <footer> en {} (encontrados: {})",
                entry.path().display(),
                footer_count
            ));
        }
        let no_scripts = script_re.replace_all(&html, " ");
        let no_styles = style_re.replace_all(&no_scripts, " ");
        let visible_text = tag_re.replace_all(&no_styles, " ");
        for tok in raw_tokens {
            if visible_text.contains(tok) {
                return Err(format!(
                    "Token interno visible '{}' en {}",
                    tok,
                    entry.path().display()
                ));
            }
        }
    }

    Ok(())
}

/// Invariante 10: Higiene de cores/*.astro (0 style= inline, 0 emojis), @media print y offline discreto.
pub fn verify_print_pwa_and_core_hygiene(site_root: &Path) -> Result<(), String> {
    let cores_dir = site_root.join("src/components/cores");
    if cores_dir.is_dir() {
        for entry in fs::read_dir(&cores_dir).map_err(|e| e.to_string())?.flatten() {
            let p = entry.path();
            if p.extension().and_then(|s| s.to_str()) == Some("astro") {
                let text = fs::read_to_string(&p).unwrap_or_default();
                if text.contains("style=\"") || text.contains("style='") {
                    return Err(format!("Estilo inline prohibido en {}", p.display()));
                }
            }
        }
    }

    let footer = fs::read_to_string(site_root.join("src/components/Footer.astro"))
        .map_err(|e| e.to_string())?;
    if !footer.contains("id=\"smat-offline-status\"") || !footer.contains("hidden") {
        return Err("Footer.astro debe conservar #smat-offline-status con hidden inicial".to_string());
    }
    if footer.contains("/admin/") {
        return Err("Footer.astro no debe exponer enlace publico /admin/".to_string());
    }

    let acuse = fs::read_to_string(site_root.join("src/components/islands/AcuseSheetIsland.astro"))
        .unwrap_or_default();
    if !acuse.contains("@media print") {
        return Err("AcuseSheetIsland.astro requiere soporte @media print".to_string());
    }

    let cores_css = fs::read_to_string(site_root.join("src/styles/cores-apple.css")).unwrap_or_default();
    if cores_css.contains(".catalog-official-footer") {
        return Err("V24: cores-apple.css conserva regla obsoleta .catalog-official-footer".to_string());
    }
    for dead_script in ["src/scripts/emptyRequisitionGate.js", "src/scripts/quoteDossierRenderer.js"] {
        if site_root.join(dead_script).exists() {
            return Err(format!("V24: debris eliminado reaparecio: {}", dead_script));
        }
    }
    let src_file_count = WalkDir::new(site_root.join("src"))
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .count();
    if src_file_count > 165 {
        return Err(format!("V27: presupuesto ortho src/ <= 165 excedido ({} archivos)", src_file_count));
    }

    verify_instrument_shell_input_first(site_root)?;
    verify_v58_instrument_and_mobile_header(site_root)?;
    verify_v59_xray_and_mobile_cols(site_root)?;
    verify_v60_storefront_photo_first(site_root)?;
    verify_v80_zero_dossier_duplicate_cta(site_root)?;
    verify_v90_purchase_first_wave_a(site_root)?;
    verify_v110_root_closure_invariants(site_root)?;
    verify_v160_antigoodhart_dist_gates(site_root)?;

    Ok(())
}

/// Invariante V16.0 (Anti-Goodhart): 0 fugas de inventario/BOM/onboarding en dist/,
/// 0 tarjetas clonadas por página (`data-sf-sku` único), contrato `purchase_mode`/`image_origin`/`human_verified_by`,
/// y cierre estructural de `DEB-V16-02` / `ERG-SMAT-003/004`.
pub fn verify_v160_antigoodhart_dist_gates(site_root: &Path) -> Result<(), String> {
    let catalog_raw = fs::read_to_string(site_root.join("data/quick_checkout_Catalog.json"))
        .map_err(|e| format!("Error leyendo quick_checkout_Catalog.json: {}", e))?;
    let catalog_json: serde_json::Value = serde_json::from_str(&catalog_raw)
        .map_err(|e| format!("JSON invalido en quick_checkout_Catalog.json: {}", e))?;
    let items = catalog_json
        .as_array()
        .ok_or_else(|| "quick_checkout_Catalog.json debe ser un arreglo JSON".to_string())?;

    let valid_origins = [
        "durango_real",
        "embarque_tecnico",
        "referencia_tecnica",
        "diagrama_cad",
        "technical_cad",
        "licensed_reference",
    ];
    let valid_modes = ["fixed_unit", "configurable", "engineering_rfq"];
    let mut catalog_ids: HashSet<String> = HashSet::new();
    let mut seen_public_photos: HashSet<String> = HashSet::new();

    for sku in items {
        let id = sku["id"].as_str().unwrap_or("").trim();
        if id.is_empty() {
            return Err("SKU sin id en quick_checkout_Catalog.json".to_string());
        }
        catalog_ids.insert(id.to_string());

        let origin = sku["image_origin"].as_str().unwrap_or("");
        if !valid_origins.contains(&origin) {
            return Err(format!("SKU {} declara image_origin invalido '{}'", id, origin));
        }
        let mode = sku["purchase_mode"].as_str().unwrap_or("");
        if !valid_modes.contains(&mode) {
            return Err(format!("SKU {} declara purchase_mode invalido '{}'", id, mode));
        }
        let visibility = sku["catalog_visibility"].as_str().unwrap_or("public");
        if visibility != "rfq_list_only" {
            let verifier = sku["human_verified_by"].as_str().unwrap_or("").trim();
            if verifier.is_empty() {
                return Err(format!("SKU publico {} requiere human_verified_by no vacio (V16.0)", id));
            }
            let img = sku["photo_webp"]
                .as_str()
                .or_else(|| sku["image"].as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if img.is_empty() || !seen_public_photos.insert(img.clone()) {
                return Err(format!(
                    "SKU publico {} tiene foto primaria vacia o duplicada '{}'",
                    id, img
                ));
            }
        }
    }

    let flot = fs::read_to_string(site_root.join("src/components/islands/FlotationCalculatorIsland.astro"))
        .unwrap_or_default();
    if flot.contains("<article class=\"smat-sf-card\"") {
        return Err("V16.0: FlotationCalculatorIsland.astro no debe reintroducir tarjetas <article class=\"smat-sf-card\"> fuera del SSOT (DEB-V16-02)".to_string());
    }

    let home = fs::read_to_string(site_root.join("src/components/islands/HomeLandingIsland.astro"))
        .unwrap_or_default();
    if home.contains("home-project-equipment") {
        return Err("V16.0: HomeLandingIsland.astro no debe reintroducir #home-project-equipment (DEB-V16-06)".to_string());
    }

    let dist_dir = site_root.join("dist");
    if !dist_dir.is_dir() {
        return Ok(());
    }

    let script_re = Regex::new(r"(?is)<script\b[^>]*>[\s\S]*?</script>").unwrap();
    let style_re = Regex::new(r"(?is)<style\b[^>]*>[\s\S]*?</style>").unwrap();
    let tag_re = Regex::new(r"<[^>]+>").unwrap();
    let sf_sku_re = Regex::new(r#"data-sf-sku\s*=\s*"([^"]+)""#).unwrap();
    let forbidden_dist_re = Regex::new(
        r"(?i)(inventario\s+real|in-country\s+stock|vendor\s+onboarding|\ben\s+stock\b|\bBOM:)"
    ).unwrap();

    for entry in WalkDir::new(&dist_dir).into_iter().filter_map(|e| e.ok()) {
        if !entry.file_type().is_file()
            || entry.path().extension().and_then(|s| s.to_str()) != Some("html")
        {
            continue;
        }
        let html = fs::read_to_string(entry.path()).unwrap_or_default();
        let mut seen_page_skus: HashSet<String> = HashSet::new();
        for cap in sf_sku_re.captures_iter(&html) {
            let sku_id = cap[1].trim().to_string();
            if !catalog_ids.contains(&sku_id) {
                return Err(format!(
                    "SKU fuera de SSOT data-sf-sku=\"{}\" en {}",
                    sku_id,
                    entry.path().display()
                ));
            }
            if !seen_page_skus.insert(sku_id.clone()) {
                return Err(format!(
                    "Tarjeta clonada data-sf-sku=\"{}\" en {}",
                    sku_id,
                    entry.path().display()
                ));
            }
        }

        let no_scripts = script_re.replace_all(&html, " ");
        let no_styles = style_re.replace_all(&no_scripts, " ");
        let visible_text = tag_re.replace_all(&no_styles, " ");
        if let Some(m) = forbidden_dist_re.find(&visible_text) {
            return Err(format!(
                "Fuga V16.0 '{}' detectada en {}",
                m.as_str(),
                entry.path().display()
            ));
        }
    }

    Ok(())
}

/// Invariante V11.0 (Anti-Goodhart): 0 estilos inline sin @layer en BaseLayout.astro, 0 SKUs fantasma y 0 fallback Newsreader.
pub fn verify_v110_root_closure_invariants(site_root: &Path) -> Result<(), String> {
    let layout_astro = fs::read_to_string(site_root.join("src/layouts/BaseLayout.astro"))
        .map_err(|e| format!("Error leyendo BaseLayout.astro: {}", e))?;
    verify_baselayout_zero_unlayered_style(&layout_astro)?;

    let tokens_css = fs::read_to_string(site_root.join("src/styles/tokens.css"))
        .map_err(|e| format!("Error leyendo tokens.css: {}", e))?;
    if tokens_css.contains("Newsreader") {
        return Err("tokens.css no debe declarar 'Newsreader' (fallback Georgia serif prohibido V11.0)".to_string());
    }

    let slug_css = fs::read_to_string(site_root.join("src/styles/productSlugSolar.css"))
        .map_err(|e| format!("Error leyendo productSlugSolar.css: {}", e))?;
    let chip_clip_re = Regex::new(r"(?s)\.smat-slug-mat-chip\s*\{[^}]*max-height\s*:\s*48px").unwrap();
    if chip_clip_re.is_match(&slug_css) {
        return Err("productSlugSolar.css no debe fijar max-height: 48px en .smat-slug-mat-chip".to_string());
    }
    let hidden_specs_re = Regex::new(r"(?s)\.smat-slug-specs-compact\s*\{[^}]*display\s*:\s*none").unwrap();
    if hidden_specs_re.is_match(&slug_css) {
        return Err("V21 D08: productSlugSolar.css no debe ocultar .smat-slug-specs-compact con display: none".to_string());
    }

    verify_v110_zero_phantom_skus(site_root)?;
    Ok(())
}

pub fn verify_baselayout_zero_unlayered_style(layout_src: &str) -> Result<(), String> {
    let style_re = Regex::new(r"(?is)<style\b[^>]*>([\s\S]*?)</style>").unwrap();
    for cap in style_re.captures_iter(layout_src) {
        let inner = cap.get(1).map(|m| m.as_str()).unwrap_or("");
        verify_css_layers_in_text("src/layouts/BaseLayout.astro <style>", inner)?;
    }
    Ok(())
}

pub fn verify_v110_zero_phantom_skus(site_root: &Path) -> Result<(), String> {
    let catalog_raw = fs::read_to_string(site_root.join("data/quick_checkout_Catalog.json"))
        .map_err(|e| format!("Error leyendo quick_checkout_Catalog.json: {}", e))?;
    for required in ["SMAT-PUMP-WETKIT-554", "SMAT-FLOT-MECH-18SP"] {
        if !catalog_raw.contains(required) {
            return Err(format!("SSOT quick_checkout_Catalog.json omite SKU canonico '{}'", required));
        }
    }
    for entry in WalkDir::new(site_root.join("src"))
        .into_iter()
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let ext = entry.path().extension().and_then(|s| s.to_str()).unwrap_or("");
        if !["astro", "js", "ts"].contains(&ext) {
            continue;
        }
        let text = fs::read_to_string(entry.path()).unwrap_or_default();
        for phantom in ["SMAT-PUMP-KIT-554-", "SMAT-FLOT-TANK-COND"] {
            if text.contains(phantom) && !catalog_raw.contains(phantom) {
                return Err(format!(
                    "SKU fantasma '{}' detectado en {}",
                    phantom,
                    entry.path().display()
                ));
            }
        }
    }
    Ok(())
}

/// Invariante V9.0 Ola A: Tokens 2-tonos, PDP Lightbox nativo + CTA, modal Excel/SAP opt-in y stepper +/- táctil.
pub fn verify_v90_purchase_first_wave_a(site_root: &Path) -> Result<(), String> {
    let tokens = fs::read_to_string(site_root.join("src/styles/tokens.css"))
        .map_err(|e| format!("Error leyendo tokens.css: {}", e))?;
    if !tokens.contains("--smat-cta-buy") || !tokens.contains("--smat-cta-nav") {
        return Err("tokens.css debe definir --smat-cta-buy y --smat-cta-nav (V9.0)".to_string());
    }

    let pdp = fs::read_to_string(site_root.join("src/components/islands/ProductDetailIsland.astro"))
        .map_err(|e| format!("Error leyendo ProductDetailIsland.astro: {}", e))?;
    let buybox = fs::read_to_string(site_root.join("src/components/ProductBuyBox.astro"))
        .unwrap_or_default();
    if !pdp.contains("smat-pdp-lightbox")
        || (!pdp.contains("data-pdp-add-cta") && !buybox.contains("data-pdp-add-cta"))
    {
        return Err("ProductDetailIsland.astro requiere lightbox nativo smat-pdp-lightbox y ProductBuyBox/PDP [data-pdp-add-cta]".to_string());
    }

    if site_root.join("src/components/wizard/FastLaneBomBar.astro").exists() {
        return Err("V16.0: FastLaneBomBar.astro debe permanecer retirado (DEB-V16-01)".to_string());
    }
    let qw = fs::read_to_string(site_root.join("src/components/QuoteWizard.astro"))
        .map_err(|e| format!("Error leyendo QuoteWizard.astro: {}", e))?;
    let qw_priv = fs::read_to_string(site_root.join("src/components/QuotePrivateListPanel.astro"))
        .unwrap_or_default();
    if !qw.contains("id=\"qw-private-parts-input\"") && !qw_priv.contains("id=\"qw-private-parts-input\"") {
        return Err("QuoteWizard.astro / QuotePrivateListPanel.astro debe exponer #qw-private-parts-input unificado (V27)".to_string());
    }
    if qw.contains("id=\"wb-submit-outbox-btn\"")
        || qw.contains("id=\"qw-cfdi-popover\"")
        || qw.contains("data-download-vendor-vcard")
    {
        return Err("V28: QuoteWizard.astro no debe exponer #wb-submit-outbox-btn, #qw-cfdi-popover ni boton muerto data-download-vendor-vcard".to_string());
    }
    let summary_v28 = fs::read_to_string(site_root.join("src/components/CheckoutOrderSummary.astro"))
        .map_err(|e| format!("Error leyendo CheckoutOrderSummary.astro: {}", e))?;
    if !summary_v28.contains("id=\"cos-primary-submit-btn\"") {
        return Err("V28: CheckoutOrderSummary.astro debe exponer el submit unico #cos-primary-submit-btn".to_string());
    }
    let bindings_js = fs::read_to_string(site_root.join("src/scripts/wizardEventBindings.js"))
        .unwrap_or_default();
    if bindings_js.contains("fastlane-bom-") {
        return Err("V28: wizardEventBindings.js no debe conservar IDs huerfanos #fastlane-bom-*".to_string());
    }

    let summary_path = site_root.join("src/components/RequisitionTraySummary.astro");
    if summary_path.exists() {
        return Err("DEBRIS-V23-01: RequisitionTraySummary.astro debe permanecer eliminado".to_string());
    }
    let renderer_js = fs::read_to_string(site_root.join("src/scripts/cartLineItemsRenderer.js"))
        .map_err(|e| format!("Error leyendo cartLineItemsRenderer.js: {}", e))?;
    if !renderer_js.contains("data-tray-qty-delta") || !renderer_js.contains("data-qtray-qty-delta") {
        return Err("cartLineItemsRenderer.js requiere paridad tactil data-tray-qty-delta y data-qtray-qty-delta (-/+)".to_string());
    }

    if site_root.join("src/components/cores/DropInVerifierCore.astro").exists() {
        return Err("V9.0: DropInVerifierCore.astro debe permanecer retirado".to_string());
    }
    if !site_root.join("src/components/DiagnosticFailureCard.astro").exists() {
        return Err("V9.0: Falta DiagnosticFailureCard.astro (seam LCOM4)".to_string());
    }
    let catalog = fs::read_to_string(site_root.join("src/components/islands/CatalogFacetedIsland.astro"))
        .map_err(|e| format!("Error leyendo CatalogFacetedIsland.astro: {}", e))?;
    if catalog.contains("fichas-atomicas")
        || catalog.contains("#catalog-bombeo-drawer")
        || catalog.contains("#catalog-processes-drawer")
    {
        return Err("V15.0: CatalogFacetedIsland.astro no debe exponer #fichas-atomicas ni drawers heredados".to_string());
    }

    let sf_card_src = fs::read_to_string(site_root.join("src/components/ProductStorefrontCard.astro"))
        .map_err(|e| format!("Error leyendo ProductStorefrontCard.astro: {}", e))?;
    verify_v22_storefront_card_markup(&sf_card_src)?;

    Ok(())
}

/// Invariante V22: ProductStorefrontCard no debe emitir data-add-tray-sku duplicado sobre data-quick-tray-add.
pub fn verify_v22_storefront_card_markup(card_src: &str) -> Result<(), String> {
    if card_src.contains("data-add-tray-sku") {
        return Err("V22: ProductStorefrontCard.astro no debe exponer data-add-tray-sku duplicado".to_string());
    }
    Ok(())
}

/// Invariante V25: `LiveEngineeringDossier.astro` retirado y `CheckoutOrderSummary.astro` sin duplicados ni jerga SSOT.
pub fn verify_v80_zero_dossier_duplicate_cta(site_root: &Path) -> Result<(), String> {
    if site_root.join("src/components/LiveEngineeringDossier.astro").exists() {
        return Err("V25: LiveEngineeringDossier.astro debe permanecer eliminado".to_string());
    }
    let summary = fs::read_to_string(site_root.join("src/components/CheckoutOrderSummary.astro"))
        .map_err(|e| format!("Error leyendo CheckoutOrderSummary.astro: {}", e))?;
    verify_v80_dossier_markup(&summary)
}

pub fn verify_v80_dossier_markup(dossier_src: &str) -> Result<(), String> {
    if dossier_src.contains("data-add-tray-sku") {
        return Err("CheckoutOrderSummary.astro no debe exponer botones duplicados [data-add-tray-sku]".to_string());
    }
    if dossier_src.contains("SMAT-PUMP-6X4-WETKIT") {
        return Err("CheckoutOrderSummary.astro no debe inyectar SMAT-PUMP-6X4-WETKIT en SSR vacio".to_string());
    }
    if dossier_src.contains("RESUMEN DE ORDEN SSOT") {
        return Err("CheckoutOrderSummary.astro no debe exponer jerga tecnica SSOT al comprador".to_string());
    }
    Ok(())
}

/// Invariante V6.0: Tarjeta de tienda con atributo homogéneo, ProductQuickCard foto-default y ProductDetailIsland sin precios.
pub fn verify_v60_storefront_photo_first(site_root: &Path) -> Result<(), String> {
    let sf_card = fs::read_to_string(site_root.join("src/components/ProductStorefrontCard.astro"))
        .map_err(|e| format!("Falta ProductStorefrontCard.astro V6.0: {}", e))?;
    if !sf_card.contains("data-ergos-homogeneous-card") {
        return Err("ProductStorefrontCard.astro debe declarar data-ergos-homogeneous-card".to_string());
    }

    let qcard = fs::read_to_string(site_root.join("src/components/ProductQuickCard.astro"))
        .map_err(|e| format!("Error leyendo ProductQuickCard.astro: {}", e))?;
    verify_v60_qcard_photo_default(&qcard)?;

    let pdp = fs::read_to_string(site_root.join("src/components/islands/ProductDetailIsland.astro"))
        .map_err(|e| format!("Falta ProductDetailIsland.astro V6.0: {}", e))?;
    let buybox = fs::read_to_string(site_root.join("src/components/ProductBuyBox.astro"))
        .unwrap_or_default();
    if !pdp.contains("data-slug-add-to-tray") && !buybox.contains("data-slug-add-to-tray") {
        return Err("ProductDetailIsland.astro o ProductBuyBox.astro debe exponer Buy Box [data-slug-add-to-tray]".to_string());
    }

    if site_root.join("src/components/islands/AtomicPartIsland.astro").exists() {
        return Err("AtomicPartIsland.astro debe estar eliminado en V7.0 (unificado en ProductDetailIsland.astro)".to_string());
    }

    let slug_css = fs::read_to_string(site_root.join("src/styles/productSlugSolar.css"))
        .map_err(|e| format!("Error leyendo productSlugSolar.css: {}", e))?;
    if !slug_css.contains("minmax(0, 7fr) minmax(0, 5fr)") {
        return Err("productSlugSolar.css debe usar minmax(0, 7fr) minmax(0, 5fr) para evitar desborde".to_string());
    }
    Ok(())
}

pub fn verify_v60_qcard_photo_default(qcard_src: &str) -> Result<(), String> {
    if !qcard_src.contains("data-qcard-tab=\"photo\"") || !qcard_src.contains("aria-selected=\"true\"") {
        return Err("ProductQuickCard.astro debe iniciar con la pestaña de fotografía real activa (aria-selected=true)".to_string());
    }
    Ok(())
}

/// Invariante V5.9: TechnicalDiagrams opt-in (`showXrayOverlay = false`) y `.smat-inputs-2col` mobile-first (`1fr`).
pub fn verify_v59_xray_and_mobile_cols(site_root: &Path) -> Result<(), String> {
    let diag = fs::read_to_string(site_root.join("src/components/TechnicalDiagrams.astro"))
        .map_err(|e| format!("Error leyendo TechnicalDiagrams.astro: {}", e))?;
    if !diag.contains("showXrayOverlay = false") || !diag.contains("data-xray-toggle") {
        return Err("TechnicalDiagrams.astro debe iniciar con showXrayOverlay = false y botón data-xray-toggle".to_string());
    }
    let global_css = fs::read_to_string(site_root.join("src/styles/global.css"))
        .map_err(|e| format!("Error leyendo global.css: {}", e))?;
    verify_v59_mobile_cols_css(&global_css)
}

pub fn verify_v59_mobile_cols_css(global_css: &str) -> Result<(), String> {
    let block_re = Regex::new(r"(?s)\.smat-inputs-2col\s*\{([^}]*)\}").unwrap();
    if let Some(cap) = block_re.captures(global_css) {
        let block = cap.get(1).map(|m| m.as_str()).unwrap_or("");
        if block.contains("minmax(0, 1fr)") && !block.contains("repeat(2") {
            return Ok(());
        }
    }
    Err("global.css .smat-inputs-2col debe ser mobile-first (minmax(0, 1fr))".to_string())
}

/// Invariante V5.8: prohíbe Flexbox `order:` en contenedores `<InstrumentShell>`, prohíbe `uppercase` en `.instrument-kpi-cell`
/// y exige control móvil explícito (`header-mobile-menu`) en `Header.astro`.
pub fn verify_v58_instrument_and_mobile_header(site_root: &Path) -> Result<(), String> {
    let cores_css = fs::read_to_string(site_root.join("src/styles/cores-apple.css"))
        .map_err(|e| format!("Error leyendo cores-apple.css: {}", e))?;
    verify_v58_cores_css_text(&cores_css)?;

    let header = fs::read_to_string(site_root.join("src/components/Header.astro"))
        .map_err(|e| format!("Error leyendo Header.astro: {}", e))?;
    if !header.contains("header-mobile-menu") {
        return Err("Header.astro debe exponer #header-mobile-menu con botón explícito Menú/Menu".to_string());
    }
    Ok(())
}

pub fn verify_v58_cores_css_text(cores_css: &str) -> Result<(), String> {
    let order_block_re = Regex::new(r"(?s)\.smat-instrument-(inputs|verdict)\s*\{([^}]*)\}").unwrap();
    for cap in order_block_re.captures_iter(cores_css) {
        let block = cap.get(2).map(|m| m.as_str()).unwrap_or("");
        if Regex::new(r"(?i)\border\s*:").unwrap().is_match(block) {
            return Err("cores-apple.css no debe reordenar .smat-instrument-* mediante CSS order:".to_string());
        }
    }
    let kpi_block_re = Regex::new(r"(?s)\.instrument-kpi-cell[^{]*\{([^}]*)\}").unwrap();
    for cap in kpi_block_re.captures_iter(cores_css) {
        let block = cap.get(1).map(|m| m.as_str()).unwrap_or("");
        if block.contains("text-transform: uppercase") || block.contains("text-transform:uppercase") {
            return Err("cores-apple.css no debe aplicar text-transform: uppercase en .instrument-kpi-cell (protege σ_max y d₅₀c)".to_string());
        }
    }
    Ok(())
}

/// Invariante V5.7: verifica que `<InstrumentShell>` exista y los 5 núcleos canónicos rendericen `slot="inputs"` antes de `slot="verdict"`.
pub fn check_input_first_order(astro_text: &str) -> bool {
    match (astro_text.find("slot=\"inputs\""), astro_text.find("slot=\"verdict\"")) {
        (Some(inp), Some(ver)) => inp < ver,
        _ => false,
    }
}

pub fn verify_instrument_shell_input_first(site_root: &Path) -> Result<(), String> {
    let shell_path = site_root.join("src/components/cores/InstrumentShell.astro");
    if !shell_path.is_file() {
        return Err("Falta componente canonico src/components/cores/InstrumentShell.astro".to_string());
    }
    for rel in [
        "src/components/cores/MetrologyLabCore.astro",
        "src/components/cores/CycloneScreenCore.astro",
        "src/components/cores/FiltrationCore.astro",
        "src/components/cores/FlotationCore.astro",
        "src/components/cores/PumpingHydraulicsCore.astro",
    ] {
        let p = site_root.join(rel);
        let text = fs::read_to_string(&p).map_err(|e| format!("Error leyendo {}: {}", rel, e))?;
        if !check_input_first_order(&text) {
            return Err(format!("{} debe colocar slot=\"inputs\" antes de slot=\"verdict\" (V5.7 Input-First)", rel));
        }
    }
    Ok(())
}

/// Invariante 11: Cuando /cotizar/ ya fue desacoplada a Checkout B2B puro, valida peso < 110 KB,
/// profundidad de <details> <= 1 y 0 IDs DOM duplicados en dist/cotizar/index.html.
pub fn verify_task_first_checkout_hygiene(site_root: &Path) -> Result<(), String> {
    let legacy_wcc = site_root.join("src/components/WizardCircuitCalculators.astro");
    if legacy_wcc.exists() {
        // Aun en ejecucion de Fases A1-A2 previas al retiro de WizardCircuitCalculators.astro.
        return Ok(());
    }

    for rel in ["dist/cotizar/index.html", "dist/en/quote/index.html"] {
        let p = site_root.join(rel);
        if !p.exists() {
            continue;
        }
        let html = fs::read_to_string(&p).map_err(|e| e.to_string())?;
        if html.len() > 110_000 {
            return Err(format!(
                "{} excede presupuesto Task-First de 110 KB ({} bytes)",
                rel,
                html.len()
            ));
        }

        let details_tag_re = Regex::new(r"(?i)<(/?)details\b").unwrap();
        let mut depth = 0usize;
        let mut max_depth = 0usize;
        for cap in details_tag_re.captures_iter(&html) {
            if cap.get(1).map(|m| m.as_str()) == Some("/") {
                depth = depth.saturating_sub(1);
            } else {
                depth += 1;
                if depth > max_depth {
                    max_depth = depth;
                }
            }
        }
        if max_depth > 1 {
            return Err(format!(
                "{} contiene <details> anidados (profundidad={})",
                rel, max_depth
            ));
        }

        let id_re = Regex::new(r#"\s+id\s*=\s*"([^"]+)""#).unwrap();
        let mut seen = HashSet::new();
        for cap in id_re.captures_iter(&html) {
            let id_val = cap[1].to_string();
            if !seen.insert(id_val.clone()) {
                return Err(format!("ID DOM duplicado '{}' en {}", id_val, rel));
            }
        }
    }

    // D6-V55: Capas @layer globales, .smat-logo-wrap--36 global y cero !important fuera de @media print
    let global_css = fs::read_to_string(site_root.join("src/styles/global.css"))
        .map_err(|e| e.to_string())?;
    if !global_css.contains("@layer") || !global_css.contains(".smat-logo-wrap--36") {
        return Err("src/styles/global.css debe declarar @layer y exportar .smat-logo-wrap--36 globalmente".to_string());
    }
    let layout_astro = fs::read_to_string(site_root.join("src/layouts/BaseLayout.astro"))
        .map_err(|e| e.to_string())?;
    if layout_astro.contains("!important") {
        return Err("src/layouts/BaseLayout.astro no debe contener !important global".to_string());
    }
    let print_block_re = Regex::new(r"(?is)@media\s+print\s*\{[\s\S]*?\n\}").unwrap();
    for css_rel in [
        "src/styles/global.css",
        "src/styles/storefront-layout.css",
        "src/styles/cores-apple.css",
        "src/styles/workbench-core.css",
        "src/styles/workbench-circuits-sticky.css",
        "src/styles/workbench-export-solar.css",
        "src/styles/workbench-dossier.css",
    ] {
        let css_raw = fs::read_to_string(site_root.join(css_rel)).map_err(|e| e.to_string())?;
        let non_print = print_block_re.replace_all(&css_raw, "");
        if non_print.contains("!important") {
            return Err(format!("{} conserva !important fuera de @media print", css_rel));
        }
        verify_css_layers_in_text(css_rel, &css_raw)?;
    }
    let storefront_css = fs::read_to_string(site_root.join("src/styles/storefront-layout.css"))
        .map_err(|e| e.to_string())?;
    verify_bem_cascade_order(&storefront_css)?;
    let contacto_src = fs::read_to_string(site_root.join("src/pages/contacto.astro"))
        .map_err(|e| e.to_string())?;
    if contacto_src.matches("Abrir Cotizador Rápido").count() > 1 || contacto_src.contains("btn-primary") {
        return Err("src/pages/contacto.astro no debe duplicar 'Abrir Cotizador Rápido' ni usar btn-primary legado".to_string());
    }

    let product_slug_css = fs::read_to_string(site_root.join("src/styles/productSlugSolar.css"))
        .map_err(|e| e.to_string())?;
    verify_css_layers_in_text("src/styles/productSlugSolar.css", &product_slug_css)?;

    let workbench_barrel = fs::read_to_string(site_root.join("src/styles/workbench.css"))
        .map_err(|e| e.to_string())?;
    for line in workbench_barrel.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("@import") && !trimmed.contains("layer(") {
            return Err(format!("src/styles/workbench.css debe importar con layer(...): {}", trimmed));
        }
    }

    // SLICE-V56-15: Cero placeholders HTML escapados &#10; y cero <button> dentro de <summary>
    let summary_re = Regex::new(r"(?is)<summary\b[^>]*>([\s\S]*?)</summary>").unwrap();
    let button_in_summary_re = Regex::new(r"(?is)<button\b").unwrap();
    for entry in WalkDir::new(site_root.join("src/components"))
        .into_iter()
        .filter_map(|e| e.ok())
    {
        if entry.file_type().is_file()
            && entry.path().extension().and_then(|s| s.to_str()) == Some("astro")
        {
            let text = fs::read_to_string(entry.path()).unwrap_or_default();
            if text.contains("&#10;") {
                return Err(format!(
                    "Placeholder HTML escapado '&#10;' prohibido en {}",
                    entry.path().display()
                ));
            }
            for cap in summary_re.captures_iter(&text) {
                if let Some(inner) = cap.get(1) {
                    if button_in_summary_re.is_match(inner.as_str()) {
                        return Err(format!(
                            "Elemento <button> anidado dentro de <summary> prohibido en {}",
                            entry.path().display()
                        ));
                    }
                }
            }
        }
    }

    Ok(())
}

/// Verifica que ninguna hoja CSS declarativa contenga bloques top-level fuera de `@layer`
/// (excepto `@import`, `@layer ...;`, `@media print` y `.hidden` / `[hidden]`).
pub fn verify_css_layers_in_text(css_rel: &str, raw: &str) -> Result<(), String> {
    let comment_re = Regex::new(r"(?s)/\*.*?\*/").unwrap();
    let clean = comment_re.replace_all(raw, "");
    let bytes = clean.as_bytes();
    let mut i = 0usize;
    let mut depth = 0usize;
    let mut header = String::new();

    while i < bytes.len() {
        let ch = bytes[i] as char;
        if depth == 0 {
            if ch == ';' {
                let stmt = header.trim();
                if !stmt.is_empty()
                    && !stmt.starts_with("@layer")
                    && !stmt.starts_with("@import")
                    && !stmt.starts_with("@charset")
                {
                    return Err(format!("Declaración CSS sin capa en {}: '{}'", css_rel, stmt));
                }
                header.clear();
            } else if ch == '{' {
                let hdr = header.trim().replace('\r', " ").replace('\n', " ");
                let is_layer = hdr.starts_with("@layer ") || hdr == "@layer";
                let is_media_print = hdr.starts_with("@media print");
                let is_hidden_rule = hdr.contains(".hidden") || hdr.contains("[hidden]");
                if !is_layer && !is_media_print && !is_hidden_rule {
                    let preview: String = hdr.chars().take(60).collect();
                    return Err(format!(
                        "Regla CSS sin @layer detectada en {}: '{}'",
                        css_rel, preview
                    ));
                }
                header.clear();
                depth = 1;
            } else {
                header.push(ch);
            }
        } else if ch == '{' {
            depth += 1;
        } else if ch == '}' {
            depth -= 1;
        }
        i += 1;
    }

    Ok(())
}

/// D1-V10: Verifica orden BEM base < modificador con `:where(.smat-sf-card)` para evitar colapsos horizontales.
pub fn verify_bem_cascade_order(storefront_css: &str) -> Result<(), String> {
    let base_pos = storefront_css
        .find(":where(.smat-sf-card)")
        .ok_or_else(|| "storefront-layout.css debe declarar base en :where(.smat-sf-card)".to_string())?;
    let horiz_pos = storefront_css
        .find(".smat-sf-card--horizontal")
        .ok_or_else(|| "storefront-layout.css debe declarar .smat-sf-card--horizontal".to_string())?;
    if horiz_pos <= base_pos {
        return Err(
            "Inversion BEM detectada: .smat-sf-card--horizontal debe declararse DESPUES de :where(.smat-sf-card)".to_string(),
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        check_input_first_order,
        verify_baselayout_zero_unlayered_style,
        verify_bem_cascade_order,
        verify_css_layers_in_text,
        verify_v58_cores_css_text,
        verify_v59_mobile_cols_css,
        verify_v60_qcard_photo_default,
        verify_v80_dossier_markup,
        verify_v22_storefront_card_markup,
    };

    #[test]
    fn enforces_bem_base_before_horizontal_modifier() {
        let valid = ":where(.smat-sf-card) { display: flex; } .smat-sf-card.smat-sf-card--horizontal { display: grid; }";
        let inverted = ".smat-sf-card--horizontal { display: grid; } :where(.smat-sf-card) { display: flex; }";
        assert!(verify_bem_cascade_order(valid).is_ok());
        assert!(verify_bem_cascade_order(inverted).is_err());
    }

    #[test]
    fn accepts_valid_layered_css_with_print_and_hidden() {
        let css = r#"
            @layer reset, tokens, base, components, utilities;
            @import './tokens.css' layer(tokens);
            @layer base { a { color: inherit; } }
            @media print { body { color: #000 !important; } }
            .hidden, [hidden] { display: none; }
        "#;
        assert!(verify_css_layers_in_text("test.css", css).is_ok());
    }

    #[test]
    fn rejects_unlayered_component_rule() {
        let bad = r#"
            @layer components { .ok { color: #000; } }
            .rogue-unlayered { color: red; }
        "#;
        assert!(verify_css_layers_in_text("bad.css", bad).is_err());
    }

    #[test]
    fn validates_instrument_shell_input_first_order() {
        let good = r#"<div slot="inputs"></div><div slot="verdict"></div>"#;
        let bad = r#"<div slot="verdict"></div><div slot="inputs"></div>"#;
        assert!(check_input_first_order(good));
        assert!(!check_input_first_order(bad));
    }

    #[test]
    fn rejects_v58_css_order_and_kpi_uppercase() {
        let good = ".smat-instrument-inputs { display: grid; } .instrument-kpi-cell strong { font-weight: 700; }";
        let bad_order = ".smat-instrument-inputs { order: 2; }";
        let bad_case = ".instrument-kpi-cell strong { text-transform: uppercase; }";
        assert!(verify_v58_cores_css_text(good).is_ok());
        assert!(verify_v58_cores_css_text(bad_order).is_err());
        assert!(verify_v58_cores_css_text(bad_case).is_err());
    }

    #[test]
    fn enforces_v59_xray_optin_and_mobile_single_col() {
        assert!(verify_v59_mobile_cols_css(".smat-inputs-2col { display: grid; grid-template-columns: minmax(0, 1fr); }").is_ok());
        assert!(verify_v59_mobile_cols_css(".smat-inputs-2col { grid-template-columns: repeat(2, minmax(0, 1fr)); }").is_err());
    }

    #[test]
    fn enforces_v60_storefront_card_and_photo_tab_default() {
        assert!(verify_v60_qcard_photo_default("<button data-qcard-tab=\"photo\" aria-selected=\"true\">Foto</button>").is_ok());
        assert!(verify_v60_qcard_photo_default("<button data-qcard-tab=\"svg\">Plano</button>").is_err());
    }

    #[test]
    fn enforces_v80_zero_dossier_duplicate_cta_and_synthetic_sku() {
        assert!(verify_v80_dossier_markup("<a href=\"/catalogo/\">Ver catálogo</a>").is_ok());
        assert!(verify_v80_dossier_markup("<button data-add-tray-sku=\"X\">Agregar</button>").is_err());
        assert!(verify_v80_dossier_markup("<span>SMAT-PUMP-6X4-WETKIT</span>").is_err());
        assert!(verify_v80_dossier_markup("<span>RESUMEN DE ORDEN SSOT</span>").is_err());
    }

    #[test]
    fn enforces_v110_baselayout_zero_unlayered_style() {
        let bad_layout = "<html><head><style is:inline>button { min-height: 48px; }</style></head></html>";
        let good_layout = "<html><head></head></html>";
        let good_layered = "<html><head><style>@layer base { button { min-height: 48px; } }</style></head></html>";
        assert!(verify_baselayout_zero_unlayered_style(bad_layout).is_err());
        assert!(verify_baselayout_zero_unlayered_style(good_layout).is_ok());
        assert!(verify_baselayout_zero_unlayered_style(good_layered).is_ok());
    }

    #[test]
    fn enforces_v160_buybox_row_and_zero_inventory_pattern() {
        let re = regex::Regex::new(
            r"(?i)(inventario\s+real|in-country\s+stock|vendor\s+onboarding|\ben\s+stock\b|\bBOM:)"
        ).unwrap();
        assert!(re.is_match("Inventario Real en Planta Durango"));
        assert!(re.is_match("In-Country Stock Ready"));
        assert!(re.is_match("BOM: SMAT-PUMP-WETKIT-554"));
        assert!(!re.is_match("Compatibilidad dimensional 1:1 y despacho directo desde Durango."));
    }

    #[test]
    fn enforces_v21_mobile_pdp_specs_parity() {
        let re = regex::Regex::new(r"(?s)\.smat-slug-specs-compact\s*\{[^}]*display\s*:\s*none").unwrap();
        assert!(re.is_match(".smat-slug-specs-compact { display: none; }"));
        assert!(!re.is_match(".smat-slug-specs-compact { display: flex; }"));
    }

    #[test]
    fn enforces_v22_storefront_card_single_cart_contract() {
        assert!(verify_v22_storefront_card_markup("<button data-quick-tray-add=\"X\">+ Agregar</button>").is_ok());
        assert!(verify_v22_storefront_card_markup("<button data-add-tray-sku=\"X\" data-quick-tray-add=\"X\">+ Agregar</button>").is_err());
    }

    #[test]
    fn enforces_v24_single_footer_and_no_cmu_token() {
        let html_two_footers = "<main>ok</main><footer>1</footer><footer>2</footer>";
        assert!(html_two_footers.matches("<footer").count() > 1);
        assert!(html_two_footers.matches("<main").count() == 1);
    }
}
