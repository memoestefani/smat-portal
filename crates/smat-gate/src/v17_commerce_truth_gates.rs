use regex::Regex;
use serde::Deserialize;
use std::collections::HashMap;
use std::fs;
use std::path::Path;

#[derive(Deserialize)]
struct SkuTruthEntry {
    id: String,
    slug_es: String,
    #[serde(default)]
    title_es: String,
    #[serde(default)]
    catalog_visibility: Option<String>,
    #[serde(default)]
    image_origin: Option<String>,
    #[serde(default)]
    mass_kg: Option<f64>,
    #[serde(default)]
    variant_matrix: Option<VariantMatrixTruth>,
}

#[derive(Deserialize)]
struct VariantMatrixTruth {
    #[serde(default)]
    mass_by_size_kg: HashMap<String, Option<f64>>,
    #[serde(default)]
    metallurgy_by_material: HashMap<String, serde_json::Value>,
}

fn check_monotonic_sizes(id: &str, masses: &HashMap<String, Option<f64>>, sizes: &[&str]) -> Result<(), String> {
    let mut prev = 0.0_f64;
    for sz in sizes {
        let val = masses
            .get(*sz)
            .and_then(|v| *v)
            .ok_or_else(|| format!("V17: {} carece de masa numerica para talla '{}'", id, sz))?;
        if val <= prev {
            return Err(format!(
                "V17: masa no monotona en {}[{}]={:.1} kg (prev={:.1} kg)",
                id, sz, val, prev
            ));
        }
        prev = val;
    }
    Ok(())
}

/// Gate 13 (V17): Verdad comercial y fisica (lb->kg monotono, mass_kg null en Discos UA,
/// leyenda image_origin honesta, paridad de filtros en /catalogo/ y 0 fugas rfq_list_only en /bombeo/).
pub fn verify_v17_commerce_truth_gates(site_root: &Path) -> Result<(), String> {
    let catalog_path = site_root.join("data/quick_checkout_Catalog.json");
    let raw = fs::read_to_string(&catalog_path)
        .map_err(|e| format!("Error leyendo quick_checkout_Catalog.json: {}", e))?;
    let skus: Vec<SkuTruthEntry> =
        serde_json::from_str(&raw).map_err(|e| format!("JSON invalido en quick_checkout_Catalog.json: {}", e))?;

    let mut public_count = 0_usize;
    let mut rfq_only_ids: Vec<String> = Vec::new();

    for sku in &skus {
        let is_rfq = matches!(
            sku.catalog_visibility.as_deref(),
            Some("rfq_list_only") | Some("quote_only")
        );
        if is_rfq {
            rfq_only_ids.push(sku.id.clone());
        } else {
            public_count += 1;
        }

        if sku.id == "SMAT-LAB-PULV-DISC" && sku.mass_kg.is_some() {
            return Err("V17: SMAT-LAB-PULV-DISC debe conservar mass_kg: null (sin estimacion 115/168 kg)".to_string());
        }
        if sku.id == "SMAT-LAB-FILTRO-BATCH" && sku.title_es.to_lowercase().contains("acero inox") {
            return Err("V17: SMAT-LAB-FILTRO-BATCH no debe declarar cuerpo en Acero Inox 304".to_string());
        }

        if let Some(vm) = &sku.variant_matrix {
            if sku.id == "SMAT-PUMP-IMP-AH" {
                check_monotonic_sizes(&sku.id, &vm.mass_by_size_kg, &["3x2", "4x3", "6x4", "8x6", "10x8"])?;
                if let Some(Some(m64)) = vm.mass_by_size_kg.get("6x4") {
                    if *m64 > 80.0 {
                        return Err(format!(
                            "V17: SMAT-PUMP-IMP-AH[6x4]={:.1} kg excede cota SI (posible regresion lb->kg)",
                            m64
                        ));
                    }
                }
            } else if sku.id == "SMAT-PUMP-BRG-005M"
                || sku.id == "SMAT-PUMP-LINERS-AH"
                || sku.id == "SMAT-PUMP-WETKIT-554"
            {
                check_monotonic_sizes(&sku.id, &vm.mass_by_size_kg, &["3x2", "4x3", "6x4", "8x6", "10x8"])?;
            } else if sku.id == "SMAT-PUMP-EXPELLER-KIT" {
                check_monotonic_sizes(&sku.id, &vm.mass_by_size_kg, &["3x2", "4x3", "6x4", "8x6"])?;
                if let Some(c21) = vm.metallurgy_by_material.get("C21") {
                    let c21_es = c21["es"].as_str().unwrap_or("").to_lowercase();
                    if !c21_es.contains("420") {
                        return Err("V17: C21 debe identificar Acero Inox 420 templado".to_string());
                    }
                }
            }
        }
    }

    let dist_dir = site_root.join("dist");
    if !dist_dir.is_dir() {
        return Ok(());
    }

    // 1. Verificar leyenda image_origin honesta en PDPs compiladas
    for sku in &skus {
        let origin = sku.image_origin.as_deref().unwrap_or("");
        if origin != "durango_real" {
            let pdp_path = dist_dir.join(format!("productos/{}/index.html", sku.slug_es));
            if pdp_path.exists() {
                let html = fs::read_to_string(&pdp_path).unwrap_or_default();
                if html.contains("Fotografía real · Durango") || html.contains("Fotografía · Almacén Durango") {
                    return Err(format!(
                        "V17: SKU {} con image_origin='{}' muestra falsa etiqueta de foto real Durango en {}",
                        sku.id,
                        origin,
                        pdp_path.display()
                    ));
                }
            }
        }
    }

    // 2. Verificar paridad exacta de filtros por area en dist/catalogo/index.html
    let cat_html_path = dist_dir.join("catalogo/index.html");
    if cat_html_path.exists() {
        let cat_html = fs::read_to_string(&cat_html_path).unwrap_or_default();
        let pill_re = Regex::new(r#"data-cat-filter="([^"]+)"[^>]*>[^<]*\((\d+)\)"#).unwrap();
        let mut area_sum = 0_usize;
        let mut found_all = 0_usize;
        for cap in pill_re.captures_iter(&cat_html) {
            let key = &cap[1];
            let count: usize = cap[2].parse().unwrap_or(0);
            if key == "all" {
                found_all = count;
            } else {
                area_sum += count;
            }
        }
        if found_all != public_count || area_sum != public_count {
            return Err(format!(
                "V17: Paridad de filtros rota en dist/catalogo/index.html (all={}, sum_areas={}, public_ssot={})",
                found_all, area_sum, public_count
            ));
        }
    }

    // 3. Verificar cero fuga rfq_list_only en dist/bombeo/index.html
    let pump_html_path = dist_dir.join("bombeo/index.html");
    if pump_html_path.exists() {
        let pump_html = fs::read_to_string(&pump_html_path).unwrap_or_default();
        for rfq_id in &rfq_only_ids {
            let needle = format!("data-sf-sku=\"{}\"", rfq_id);
            if pump_html.contains(&needle) {
                return Err(format!(
                    "V17: Fuga de SKU rfq_list_only '{}' como tarjeta publica en dist/bombeo/index.html",
                    rfq_id
                ));
            }
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn monotonic_checker_rejects_inverted_weights() {
        let mut m = HashMap::new();
        m.insert("3x2".to_string(), Some(20.0));
        m.insert("4x3".to_string(), Some(15.0));
        assert!(check_monotonic_sizes("TEST-SKU", &m, &["3x2", "4x3"]).is_err());

        m.insert("4x3".to_string(), Some(30.0));
        assert!(check_monotonic_sizes("TEST-SKU", &m, &["3x2", "4x3"]).is_ok());
    }
}
