// tools/build_don_manuel_photo_signoff.mjs — Hoja de Revisión Binaria para Don Guillermo (D05-V16 / DIF-1 V17)
// Genera un reporte HTML autocontenido fuera de public/ listando únicamente las brechas remanentes DIF-1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');
const CATALOG_PATH = path.join(SITE_ROOT, 'data/quick_checkout_Catalog.json');
const GALLERY_SPEC_PATH = path.join(SITE_ROOT, 'data/media_gallery_spec.json');
const OUT_DIR = path.join(SITE_ROOT, '.cache');
const OUT_HTML = path.join(OUT_DIR, 'don_guillermo_photo_signoff_dif1.html');

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildDonManuelSignoffHtml(catalog, specDoc) {
  const galleries = specDoc?.sku_galleries || {};
  const pendingDif1 = (catalog || []).filter((sku) => {
    const id = String(sku.id || sku.sku_id);
    const slide0 = galleries[id]?.slides?.[0] || {};
    const verified = slide0.object_verified === true;
    const isDurangoReal = (slide0.image_origin || sku.image_origin) === 'durango_real';
    return !verified || !isDurangoReal;
  });
  const rows = pendingDif1
    .map((sku, idx) => {
      const id = String(sku.id || sku.sku_id);
      const slide0 = galleries[id]?.slides?.[0] || {};
      const imgPath = `../public${sku.photo_webp || `/images/productos/${sku.slug_es}.webp`}`;
      const badgeVis = sku.catalog_visibility === 'public' ? 'PÚBLICO EN VITRINA' : 'SOLO SOLICITUD (rfq_list_only)';
      const massDisplay = sku.mass_kg === null || sku.mass_kg === undefined ? 'Por confirmar' : `${sku.mass_kg} kg`;
      return `
      <tr>
        <td>${idx + 1}</td>
        <td><code>${escapeHtml(id)}</code><br><small>${escapeHtml(badgeVis)}</small></td>
        <td><img src="${escapeHtml(imgPath)}" alt="${escapeHtml(sku.title_es)}" width="160" height="120" style="object-fit:contain;background:#f8fafc;border:1px solid #cbd5e1;" /></td>
        <td><strong>${escapeHtml(sku.title_es)}</strong><br><small>${escapeHtml(sku.compat_short_es || '')}</small><br><em>${escapeHtml(slide0.captionEs || '')}</em></td>
        <td>${escapeHtml(sku.image_origin || 'pending')}<br><small>${escapeHtml(sku.license_ref || slide0.relPath || '')}</small></td>
        <td>${escapeHtml(sku.purchase_mode || '')}<br><strong>${escapeHtml(massDisplay)}</strong></td>
        <td><label><input type="checkbox" /> APROBADA</label><br><label><input type="checkbox" /> TOMAR FOTO DURANGO</label></td>
      </tr>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Revisión Fotográfica Don Guillermo (Brecha DIF-1) — SMAT Minerals V17</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 24px; color: #0f172a; }
    table { border-collapse: collapse; width: 100%; font-size: 14px; }
    th, td { border: 1px solid #cbd5e1; padding: 10px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; }
    code { font-size: 12px; color: #7c2d12; }
  </style>
</head>
<body>
  <h1>Hoja de Aprobación Binaria DIF-1: Foto ↔ Descripción — Don Guillermo (SMAT Minerals V17)</h1>
  <p>Brechas pendientes de fotografía física en almacén Durango (${pendingDif1.length} de ${Array.isArray(catalog) ? catalog.length : 0} familias). Marque APROBADA únicamente si la fotografía coincide 1:1 con el producto descrito.</p>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>SKU y Visibilidad</th>
        <th>Fotografía Publicada</th>
        <th>Título, Compatibilidad y Pie de Foto</th>
        <th>Origen y Archivo</th>
        <th>Compra / Peso</th>
        <th>Visto Bueno</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>
</body>
</html>\n`;
}

export function writeDonManuelSignoffReport() {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const specDoc = JSON.parse(fs.readFileSync(GALLERY_SPEC_PATH, 'utf8'));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const html = buildDonManuelSignoffHtml(catalog, specDoc);
  fs.writeFileSync(OUT_HTML, html, 'utf8');
  return { outPath: OUT_HTML, count: catalog.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const res = writeDonManuelSignoffReport();
  console.log(`[build_don_manuel_photo_signoff] ${res.count} SKUs -> ${res.outPath}`);
}
