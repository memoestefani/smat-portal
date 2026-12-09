use regex::Regex;
use serde::Deserialize;
use std::collections::HashSet;
use std::fs;
use std::path::Path;
use walkdir::WalkDir;

#[derive(Deserialize)]
struct PdfCatalogEntry {
    id: String,
    slug_es: String,
    slug_en: String,
}

fn decode_basic_html_entities(input: &str) -> String {
    input
        .replace("&amp;", "&")
        .replace("&#38;", "&")
        .replace("&quot;", "\"")
        .replace("&#34;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
        .trim()
        .to_string()
}

fn validate_pdf_buffer(bytes: &[u8], label: &str) -> Result<(), String> {
    if bytes.is_empty() || bytes.len() > 16384 {
        return Err(format!(
            "V20 Gate: ficha PDF '{}' fuera de presupuesto ({} B, maximo 16384 B)",
            label,
            bytes.len()
        ));
    }
    let text = String::from_utf8_lossy(bytes);
    if !text.starts_with("%PDF-1.4") || !text.contains("xref") || !text.contains("%%EOF") {
        return Err(format!(
            "V20 Gate: ficha PDF '{}' carece de cabecera %PDF-1.4, xref o %%EOF",
            label
        ));
    }
    let lower = text.to_lowercase();
    for bad in ["warman", "metso", "weir", "flsmidth", "e4147", "d3147", "d075c21"] {
        if lower.contains(bad) {
            return Err(format!(
                "V20 Gate: fuga OEM/BOM '{}' detectada en PDF '{}'",
                bad, label
            ));
        }
    }
    Ok(())
}

fn validate_serp_head_html(html: &str, label: &str, seen_titles: &mut HashSet<String>) -> Result<(), String> {
    if html.contains("noindex") || html.contains("Ruta no encontrada (404)") || html.contains("Page Not Found (404)") {
        return Ok(());
    }
    let head_re = Regex::new(r"(?is)<head\b[^>]*>([\s\S]*?)</head>").map_err(|e| e.to_string())?;
    let title_re = Regex::new(r"(?is)<title>(.*?)</title>").map_err(|e| e.to_string())?;
    let desc_re = Regex::new(
        r#"(?is)<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']"#,
    )
    .map_err(|e| e.to_string())?;

    let head = head_re
        .captures(html)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str())
        .unwrap_or(html);

    let title_raw = title_re
        .captures(head)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str())
        .unwrap_or("");
    let title = decode_basic_html_entities(title_raw);
    if title.is_empty() || title.chars().count() > 65 {
        return Err(format!(
            "V20 SERP Gate: <title> fuera de rango ({} chars > 65) en '{}': '{}'",
            title.chars().count(),
            label,
            title
        ));
    }
    if !seen_titles.insert(title.clone()) {
        return Err(format!(
            "V20 SERP Gate: <title> duplicado '{}' en '{}'",
            title, label
        ));
    }

    let desc_caps = desc_re.captures(head);
    let desc_raw = desc_caps
        .as_ref()
        .and_then(|c| c.get(1).or_else(|| c.get(2)))
        .map(|m| m.as_str())
        .unwrap_or("");
    let desc = decode_basic_html_entities(desc_raw);
    if desc.is_empty() || desc.chars().count() > 160 {
        return Err(format!(
            "V20 SERP Gate: <meta description> fuera de rango ({} chars > 160) en '{}'",
            desc.chars().count(),
            label
        ));
    }

    let head_lower = head.to_lowercase();
    for forbidden in [
        "e4147",
        "d3147",
        "d075c21",
        "f6147",
        "g8147",
        "dam005",
        "planta smat",
        "planta durango",
        "durango plant",
        "durango facility",
    ] {
        if head_lower.contains(forbidden) {
            return Err(format!(
                "V20 Head Leak Gate: token prohibido '{}' encontrado en <head> de '{}'",
                forbidden, label
            ));
        }
    }

    if html.contains("window.smatTrack") || html.contains("googletagmanager.com/gtag") {
        return Err(format!(
            "V20 Telemetry Gate: stub zombi smatTrack/gtag detectado en '{}'",
            label
        ));
    }

    Ok(())
}

/// Gate #14 (V20): Verifica 46 fichas PDF deterministas `<= 16 KB` + presupuesto SERP `<title>/<meta>` y cero fugas en `<head>` de `dist/`.
pub fn verify_v20_seo_serp_and_pdf_gates(site_root: &Path) -> Result<(), String> {
    let catalog_path = site_root.join("data/quick_checkout_Catalog.json");
    let raw_cat = fs::read_to_string(&catalog_path).map_err(|e| e.to_string())?;
    let catalog: Vec<PdfCatalogEntry> = serde_json::from_str(&raw_cat).map_err(|e| e.to_string())?;

    let pdf_dir = site_root.join("public/fichas");
    if !pdf_dir.is_dir() {
        return Err("V20 Gate: falta directorio public/fichas con las 46 fichas PDF".to_string());
    }
    for sku in &catalog {
        for slug in [&sku.slug_es, &sku.slug_en] {
            let file_name = format!("{}.pdf", slug);
            let pdf_path = pdf_dir.join(&file_name);
            if !pdf_path.is_file() {
                return Err(format!(
                    "V20 Gate: falta ficha PDF '{}' para familia {}",
                    file_name, sku.id
                ));
            }
            let bytes = fs::read(&pdf_path).map_err(|e| e.to_string())?;
            validate_pdf_buffer(&bytes, &file_name)?;
        }
    }

    let layout_src = fs::read_to_string(site_root.join("src/layouts/BaseLayout.astro")).unwrap_or_default();
    if layout_src.contains("window.smatTrack") || layout_src.contains("type=\"text/partytown\"") {
        return Err("V20 Gate: BaseLayout.astro aun contiene window.smatTrack o partytown zombi".to_string());
    }

    let dist_dir = site_root.join("dist");
    if !dist_dir.is_dir() {
        return Ok(());
    }

    let mut seen_titles = HashSet::new();
    for entry in WalkDir::new(&dist_dir).into_iter().filter_map(|e| e.ok()) {
        if !entry.file_type().is_file() || entry.path().extension().and_then(|s| s.to_str()) != Some("html") {
            continue;
        }
        let html = fs::read_to_string(entry.path()).map_err(|e| e.to_string())?;
        let rel = entry
            .path()
            .strip_prefix(&dist_dir)
            .map(|p| p.display().to_string())
            .unwrap_or_else(|_| entry.path().display().to_string());
        validate_serp_head_html(&html, &rel, &mut seen_titles)?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_v20_serp_head_and_pdf_gates_reject_truncation_bom_and_bad_pdf() {
        let mut seen = HashSet::new();
        let clean_html = "<html><head><title>Impulsor Serie AH Cr27 | SMAT</title><meta name=\"description\" content=\"Impulsor cerrado 5 alabes Cr27 A05 para bombas de lodos. Despacho desde Durango con CFDI 4.0.\"></head><body></body></html>";
        assert!(validate_serp_head_html(clean_html, "ok.html", &mut seen).is_ok());

        let long_title_html = format!(
            "<html><head><title>{}</title><meta name=\"description\" content=\"Descripcion limpia B2B desde Durango.\"></head></html>",
            "Impulsor ".repeat(12)
        );
        assert!(validate_serp_head_html(&long_title_html, "long.html", &mut seen).is_err());

        let bom_head_html = "<html><head><title>Bombas | SMAT</title><meta name=\"description\" content=\"Lotes E4147 desde Planta Durango.\"></head></html>";
        assert!(validate_serp_head_html(bom_head_html, "bom.html", &mut seen).is_err());

        let valid_pdf = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\nxref\n0 2\n%%EOF\n";
        assert!(validate_pdf_buffer(valid_pdf, "ok.pdf").is_ok());
        assert!(validate_pdf_buffer(b"NOT_A_PDF", "bad.pdf").is_err());
    }
}
