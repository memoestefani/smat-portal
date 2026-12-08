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

/// Invariante 10: Higiene de cores/*.astro, presupuesto Ortho src/, y contratos estructurales V30.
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

    for dead_path in [
        "src/scripts/emptyRequisitionGate.js",
        "src/scripts/quoteDossierRenderer.js",
        "src/components/LiveEngineeringDossier.astro",
        "src/components/RequisitionTraySummary.astro",
        "src/components/cores/DropInVerifierCore.astro",
        "src/components/islands/AtomicPartIsland.astro",
        "src/components/wizard/FastLaneBomBar.astro",
    ] {
        if site_root.join(dead_path).exists() {
            return Err(format!("Debris eliminado reaparecio: {}", dead_path));
        }
    }

    let src_file_count = WalkDir::new(site_root.join("src"))
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .count();
    if src_file_count > 170 {
        return Err(format!("Presupuesto ortho src/ <= 170 excedido ({} archivos)", src_file_count));
    }

    verify_v30_purchase_surface_contracts(site_root)?;
    verify_v160_antigoodhart_dist_gates(site_root)?;

    Ok(())
}

/// Contratos estructurales consolidados V30 (Checkout sticky, Cero-Disponibilidad, XRF completo e Input-First).
pub fn verify_v30_purchase_surface_contracts(site_root: &Path) -> Result<(), String> {
    for rel in [
        "src/components/cores/MetrologyLabCore.astro",
        "src/components/cores/CycloneScreenCore.astro",
        "src/components/cores/FiltrationCore.astro",
        "src/components/cores/FlotationCore.astro",
        "src/components/cores/PumpingHydraulicsCore.astro",
    ] {
        let text = fs::read_to_string(site_root.join(rel)).map_err(|e| format!("Error leyendo {}: {}", rel, e))?;
        if !check_input_first_order(&text) {
            return Err(format!("{} debe colocar slot=\"inputs\" antes de slot=\"verdict\"", rel));
        }
    }

    let summary = fs::read_to_string(site_root.join("src/components/CheckoutOrderSummary.astro"))
        .map_err(|e| format!("Error leyendo CheckoutOrderSummary.astro: {}", e))?;
    if summary.contains("data-add-tray-sku") || summary.contains("RESUMEN DE ORDEN SSOT") {
        return Err("CheckoutOrderSummary.astro no debe exponer [data-add-tray-sku] ni jerga SSOT".to_string());
    }
    if !summary.contains("id=\"cos-primary-submit-btn\"") || !summary.contains("form=\"qw-checkout-form\"") {
        return Err("V30: CheckoutOrderSummary.astro debe alojar el submit primario #cos-primary-submit-btn".to_string());
    }

    let qw = fs::read_to_string(site_root.join("src/components/QuoteWizard.astro"))
        .map_err(|e| format!("Error leyendo QuoteWizard.astro: {}", e))?;
    if qw.contains("id=\"cos-primary-submit-btn\"") || qw.contains("id=\"wb-submit-outbox-btn\"") {
        return Err("V30: QuoteWizard.astro no debe duplicar #cos-primary-submit-btn ni usar #wb-submit-outbox-btn".to_string());
    }

    let matrix = fs::read_to_string(site_root.join("src/components/CatalogAvenuesMatrix.astro"))
        .map_err(|e| format!("Error leyendo CatalogAvenuesMatrix.astro: {}", e))?;
    if matrix.contains("id=\"catalog-availability-select\"") {
        return Err("V30: CatalogAvenuesMatrix.astro debe omitir #catalog-availability-select (Contact-First)".to_string());
    }

    let sf_card = fs::read_to_string(site_root.join("src/components/ProductStorefrontCard.astro"))
        .map_err(|e| format!("Error leyendo ProductStorefrontCard.astro: {}", e))?;
    if !sf_card.contains("data-ergos-homogeneous-card") || sf_card.contains("data-add-tray-sku") {
        return Err("ProductStorefrontCard.astro requiere tarjeta homogénea sin data-add-tray-sku duplicado".to_string());
    }

    let qcard = fs::read_to_string(site_root.join("src/components/ProductQuickCard.astro"))
        .map_err(|e| format!("Error leyendo ProductQuickCard.astro: {}", e))?;
    if qcard.contains("photoSlides.slice(1, 3)") || !qcard.contains("data-qcard-tab=\"photo\"") {
        return Err("V30: ProductQuickCard.astro debe renderizar 100% de slides sin recorte slice(1, 3)".to_string());
    }

    let slug_css = fs::read_to_string(site_root.join("src/styles/productSlugSolar.css"))
        .map_err(|e| format!("Error leyendo productSlugSolar.css: {}", e))?;
    if slug_css.contains("max-height: 46px") {
        return Err("RC-2.2: productSlugSolar.css no debe recortar Medidas A-B-C en movil con max-height: 46px".to_string());
    }
    if !slug_css.contains("minmax(0, 7fr) minmax(0, 5fr)") {
        return Err("productSlugSolar.css debe usar minmax(0, 7fr) minmax(0, 5fr)".to_string());
    }

    verify_baselayout_zero_unlayered_style(
        &fs::read_to_string(site_root.join("src/layouts/BaseLayout.astro")).unwrap_or_default(),
    )?;

    Ok(())
}

/// Invariante V16.0 (Anti-Goodhart): 0 fugas de inventario/BOM/onboarding en dist/,
/// 0 tarjetas clonadas por página (`data-sf-sku` único) y contrato `purchase_mode`/`image_origin`/`human_verified_by`.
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

    let dist_dir = site_root.join("dist");
    if !dist_dir.is_dir() {
        return Ok(());
    }

    let script_re = Regex::new(r"(?is)<script\b[^>]*>[\s\S]*?</script>").unwrap();
    let style_re = Regex::new(r"(?is)<style\b[^>]*>[\s\S]*?</style>").unwrap();
    let tag_re = Regex::new(r"<[^>]+>").unwrap();
    let sf_sku_re = Regex::new(r#"data-sf-sku\s*=\s*"([^"]+)""#).unwrap();
    let forbidden_dist_re = Regex::new(
        r"(?i)(inventario\s+real|in-country\s+stock|vendor\s+onboarding|\ben\s+stock\b|\btallas\b|\bBOM:)"
    ).unwrap();

    let double_label_re = Regex::new(r"(?i)(?:\bPeso:\s*Peso:|\bWeight:\s*Weight:)").unwrap();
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
        if let Some(m) = double_label_re.find(&visible_text) {
            return Err(format!(
                "RC-2.2: etiqueta prefijada duplicada '{}' en {}",
                m.as_str(),
                entry.path().display()
            ));
        }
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

pub fn verify_baselayout_zero_unlayered_style(layout_src: &str) -> Result<(), String> {
    let style_re = Regex::new(r"(?is)<style\b[^>]*>([\s\S]*?)</style>").unwrap();
    for cap in style_re.captures_iter(layout_src) {
        let inner = cap.get(1).map(|m| m.as_str()).unwrap_or("");
        verify_css_layers_in_text("src/layouts/BaseLayout.astro <style>", inner)?;
    }
    Ok(())
}

pub fn check_input_first_order(astro_text: &str) -> bool {
    match (astro_text.find("slot=\"inputs\""), astro_text.find("slot=\"verdict\"")) {
        (Some(inp), Some(ver)) => inp < ver,
        _ => false,
    }
}

/// Invariante 11: peso < 110 KB, profundidad <details> <= 1, 0 IDs DOM duplicados y @layer CSS estricto.
pub fn verify_task_first_checkout_hygiene(site_root: &Path) -> Result<(), String> {
    if site_root.join("src/components/WizardCircuitCalculators.astro").exists() {
        return Ok(());
    }

    for rel in ["dist/cotizar/index.html", "dist/en/quote/index.html"] {
        let p = site_root.join(rel);
        if !p.exists() {
            continue;
        }
        let html = fs::read_to_string(&p).map_err(|e| e.to_string())?;
        if html.len() > 110_000 {
            return Err(format!("{} excede 110 KB ({} bytes)", rel, html.len()));
        }

        let details_tag_re = Regex::new(r"(?i)<(/?)details\b").unwrap();
        let mut depth = 0usize;
        let mut max_depth = 0usize;
        for cap in details_tag_re.captures_iter(&html) {
            if cap.get(1).map(|m| m.as_str()) == Some("/") {
                depth = depth.saturating_sub(1);
            } else {
                depth += 1;
                max_depth = max_depth.max(depth);
            }
        }
        if max_depth > 1 {
            return Err(format!("{} contiene <details> anidados (profundidad={})", rel, max_depth));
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

    let print_block_re = Regex::new(r"(?is)@media\s+print\s*\{[\s\S]*?\n\}").unwrap();
    for css_rel in [
        "src/styles/global.css",
        "src/styles/storefront-layout.css",
        "src/styles/cores-apple.css",
        "src/styles/workbench-core.css",
        "src/styles/workbench-circuits-sticky.css",
        "src/styles/workbench-export-solar.css",
        "src/styles/workbench-dossier.css",
        "src/styles/productSlugSolar.css",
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

    let summary_re = Regex::new(r"(?is)<summary\b[^>]*>([\s\S]*?)</summary>").unwrap();
    let button_in_summary_re = Regex::new(r"(?is)<button\b").unwrap();
    for entry in WalkDir::new(site_root.join("src/components")).into_iter().filter_map(|e| e.ok()) {
        if entry.file_type().is_file() && entry.path().extension().and_then(|s| s.to_str()) == Some("astro") {
            let text = fs::read_to_string(entry.path()).unwrap_or_default();
            if text.contains("&#10;") {
                return Err(format!("Placeholder '&#10;' prohibido en {}", entry.path().display()));
            }
            for cap in summary_re.captures_iter(&text) {
                if cap.get(1).is_some_and(|inner| button_in_summary_re.is_match(inner.as_str())) {
                    return Err(format!("<button> dentro de <summary> prohibido en {}", entry.path().display()));
                }
            }
        }
    }

    Ok(())
}

/// Verifica que ninguna hoja CSS contenga reglas top-level fuera de `@layer`.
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
                    return Err(format!("Regla CSS sin @layer detectada en {}: '{}'", css_rel, preview));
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

/// D1-V10: Orden BEM base < modificador con `:where(.smat-sf-card)`.
pub fn verify_bem_cascade_order(storefront_css: &str) -> Result<(), String> {
    let base_pos = storefront_css
        .find(":where(.smat-sf-card)")
        .ok_or_else(|| "storefront-layout.css debe declarar base en :where(.smat-sf-card)".to_string())?;
    let horiz_pos = storefront_css
        .find(".smat-sf-card--horizontal")
        .ok_or_else(|| "storefront-layout.css debe declarar .smat-sf-card--horizontal".to_string())?;
    if horiz_pos <= base_pos {
        return Err(
            "Inversion BEM: .smat-sf-card--horizontal debe declararse DESPUES de :where(.smat-sf-card)".to_string(),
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
    };

    #[test]
    fn enforces_bem_cascade_and_css_layers() {
        let valid = ":where(.smat-sf-card) { display: flex; } .smat-sf-card.smat-sf-card--horizontal { display: grid; }";
        let inverted = ".smat-sf-card--horizontal { display: grid; } :where(.smat-sf-card) { display: flex; }";
        assert!(verify_bem_cascade_order(valid).is_ok());
        assert!(verify_bem_cascade_order(inverted).is_err());

        let good_css = "@layer base { a { color: inherit; } }\n@media print { body { color: #000 !important; } }\n.hidden, [hidden] { display: none; }";
        let bad_css = "@layer components { .ok { color: #000; } }\n.rogue { color: red; }";
        assert!(verify_css_layers_in_text("good.css", good_css).is_ok());
        assert!(verify_css_layers_in_text("bad.css", bad_css).is_err());
    }

    #[test]
    fn enforces_input_first_and_baselayout_layering() {
        assert!(check_input_first_order(r#"<div slot="inputs"></div><div slot="verdict"></div>"#));
        assert!(!check_input_first_order(r#"<div slot="verdict"></div><div slot="inputs"></div>"#));
        assert!(verify_baselayout_zero_unlayered_style("<html><head></head></html>").is_ok());
        assert!(verify_baselayout_zero_unlayered_style("<html><head><style>@layer base { a { color: #000; } }</style></head></html>").is_ok());
        assert!(verify_baselayout_zero_unlayered_style("<html><head><style is:inline>button { min-height: 48px; }</style></head></html>").is_err());
    }
}
