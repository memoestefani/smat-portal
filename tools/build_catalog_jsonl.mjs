/**
 * tools/build_catalog_jsonl.mjs — Generador SSOT de public/feeds/catalog.jsonl
 * derivado exclusivamente de data/quick_checkout_Catalog.json (D-SEO-11, cero feeds B2C).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_ORIGIN = 'https://smatminerals.com';

export function buildCatalogJsonl(quickSkus) {
  const rows = (Array.isArray(quickSkus) ? quickSkus : []).map((s) => {
    const materials = Array.isArray(s.variant_matrix?.materials)
      ? s.variant_matrix.materials
      : Array.isArray(s.available_materials)
        ? s.available_materials
        : s.default_material
          ? [s.default_material]
          : [];
    const sizes = Array.isArray(s.variant_matrix?.sizes)
      ? s.variant_matrix.sizes
      : Array.isArray(s.available_series)
        ? s.available_series
        : [];
    return {
      id: s.id,
      title_es: s.title_es,
      title_en: s.title_en,
      url_es: `${SITE_ORIGIN}/productos/${s.slug_es}/`,
      url_en: `${SITE_ORIGIN}/en/products/${s.slug_en}/`,
      pdf_es: `${SITE_ORIGIN}/fichas/${s.slug_es}.pdf`,
      pdf_en: `${SITE_ORIGIN}/fichas/${s.slug_en}.pdf`,
      materials,
      sizes,
      mass_kg: typeof s.mass_kg === 'number' ? s.mass_kg : null,
      rfq_url: `${SITE_ORIGIN}/cotizar/?privateList=1#rfq`,
      human_verified_by: s.human_verified_by || null,
    };
  });
  return rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length > 0 ? '\n' : '');
}

export function writeCatalogJsonl(siteRoot) {
  const srcPath = path.join(siteRoot, 'data/quick_checkout_Catalog.json');
  const quickSkus = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
  const outDir = path.join(siteRoot, 'public/feeds');
  fs.mkdirSync(outDir, { recursive: true });
  const jsonl = buildCatalogJsonl(quickSkus);
  const outPath = path.join(outDir, 'catalog.jsonl');
  fs.writeFileSync(outPath, jsonl, 'utf8');
  return { count: quickSkus.length, bytes: Buffer.byteLength(jsonl, 'utf8'), outPath };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const stats = writeCatalogJsonl(siteRoot);
  console.log(`[OK build_catalog_jsonl] ${stats.count} familias (${stats.bytes} B) -> public/feeds/catalog.jsonl`);
}
