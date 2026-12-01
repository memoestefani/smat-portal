// tools/export_photo_review_sheet.mjs — Generador de Manifiesto Fisico y Hoja de Revision Fotografica (SLICE-BOM-A01 / D07 / D08)
// Escanea la fototeca fisica (01_APROBADAS_LIMPIAS + fotos_sitio), calcula SHA-256 sin tocar activos originales y emite data/physical_bom_curation.json.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');
const IDEAS_ROOT = path.resolve(SITE_ROOT, '..', '..', '2_smat', 'ideas');
const CURATED_DIR = path.join(IDEAS_ROOT, 'fototeca_curada_smat', '01_APROBADAS_LIMPIAS');
const FOTOS_SITIO_DIR = path.join(IDEAS_ROOT, 'fotos_sitio');
const OUT_JSON_PATH = path.join(SITE_ROOT, 'data', 'physical_bom_curation.json');

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp']);
const OEM_FLAG_RE = /(warman|weir|metso|tyler|ro[\s_-]?tap|estemon|copilot|shibo|xkj|allpumps|pinnxun|advantech|caterpillar|nash)/i;

function sanitizeDisplayLabel(relPath) {
  return String(relPath || '')
    .replace(OEM_FLAG_RE, '[OEM_REDACTED]')
    .replace(/\\/g, '/');
}

function inferMaterialAndZone(relPath) {
  const lower = String(relPath || '').toLowerCase();
  if (lower.includes('expeller')) {
    return { suggested_zone: 'Sello', suggested_material_class: 'EXPELLER_DRY_SEAL' };
  }
  if (lower.includes('shaft') || lower.includes('flecha') || lower.includes('d075c21')) {
    return { suggested_zone: 'Sello', suggested_material_class: 'CERAMIC_OR_STAINLESS_SLEEVE' };
  }
  if (lower.includes('bearing') || lower.includes('dam005') || lower.includes('rodamiento') || lower.includes('grease')) {
    return { suggested_zone: 'Frame', suggested_material_class: 'SAE4140_DUCTILE_IRON' };
  }
  if (lower.includes('r55') || lower.includes('hule') || lower.includes('rubber') || lower.includes('cover plate liner') || lower.includes('frame plate liner') || lower.includes('enlainado') || lower.includes('forro_plato_frontal')) {
    return { suggested_zone: 'Desgaste', suggested_material_class: 'R55_ELASTOMER' };
  }
  if (lower.includes('impulsor') || lower.includes('impeller') || lower.includes('voluta') || lower.includes('volute') || lower.includes('voluya') || lower.includes('throat') || lower.includes('troaht') || lower.includes('succion') || lower.includes('a05')) {
    return { suggested_zone: 'Desgaste', suggested_material_class: 'A05_METAL' };
  }
  if (lower.includes('marcy') || lower.includes('tamiz') || lower.includes('pulverizador') || lower.includes('tentadura')) {
    return { suggested_zone: 'Laboratorio', suggested_material_class: 'LAB_METROLOGY_STEEL' };
  }
  if (lower.includes('filtro') || lower.includes('shifter')) {
    return { suggested_zone: 'Filtracion', suggested_material_class: 'PP_AND_CLOTH' };
  }
  if (lower.includes('flotac') || lower.includes('celda') || lower.includes('tanque')) {
    return { suggested_zone: 'Flotacion', suggested_material_class: 'FLOTATION_MECHANISM' };
  }
  if (lower.includes('ciclon') || lower.includes('malla') || lower.includes('modulo')) {
    return { suggested_zone: 'Clasificacion', suggested_material_class: 'PU_OR_SIC_CYCLONE' };
  }
  return { suggested_zone: 'General', suggested_material_class: 'UNCLASSIFIED' };
}

function collectImagesRecursive(baseDir, bucketName) {
  if (!fs.existsSync(baseDir)) {
    return [];
  }
  const results = [];
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (!IMAGE_EXTS.has(ext)) {
        continue;
      }
      const relRaw = path.relative(baseDir, fullPath).replace(/\\/g, '/');
      const buf = fs.readFileSync(fullPath);
      const sourceSha256 = crypto.createHash('sha256').update(buf).digest('hex');
      const { suggested_zone, suggested_material_class } = inferMaterialAndZone(relRaw);
      const hasOemToken = OEM_FLAG_RE.test(relRaw);
      results.push({
        id: `${bucketName}:${sourceSha256.slice(0, 12)}`,
        bucket: bucketName,
        sanitized_rel_path: sanitizeDisplayLabel(relRaw),
        ext,
        bytes: buf.length,
        source_sha256: sourceSha256,
        suggested_zone,
        suggested_material_class,
        has_oem_filename_flag: hasOemToken,
        physical_status: hasOemToken ? 'NEEDS_VISUAL_INSPECTION' : (bucketName === 'curada' ? 'APPROVED_CANDIDATE' : 'WAREHOUSE_CANDIDATE'),
      });
    }
  };
  walk(baseDir);
  return results;
}

export function buildPhysicalBomCurationManifest() {
  const curatedEntries = collectImagesRecursive(CURATED_DIR, 'curada');
  const rawEntries = collectImagesRecursive(FOTOS_SITIO_DIR, 'fotos');
  const allEntries = [...curatedEntries, ...rawEntries];
  const bySha = new Map();
  let uniqueShaCount = 0;
  for (const item of allEntries) {
    if (!bySha.has(item.source_sha256)) {
      bySha.set(item.source_sha256, []);
      uniqueShaCount += 1;
    }
    bySha.get(item.source_sha256).push(item.id);
  }
  const duplicateClusters = [];
  for (const [sha, ids] of bySha.entries()) {
    if (ids.length > 1) {
      duplicateClusters.push({ source_sha256: sha, entries: ids });
    }
  }
  return {
    schema_version: 'bom-curation-v1',
    generated_at_iso: new Date().toISOString().slice(0, 10),
    summary: {
      curated_count: curatedEntries.length,
      warehouse_raw_count: rawEntries.length,
      total_scanned: allEntries.length,
      unique_sha256_count: uniqueShaCount,
      duplicate_cluster_count: duplicateClusters.length,
    },
    duplicate_clusters: duplicateClusters,
    entries: allEntries,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const manifest = buildPhysicalBomCurationManifest();
  fs.writeFileSync(OUT_JSON_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(
    `OK [SLICE-BOM-A01] Escaneadas ${manifest.summary.total_scanned} imagenes (${manifest.summary.unique_sha256_count} SHA-256 unicos) -> ${OUT_JSON_PATH}`
  );
}
