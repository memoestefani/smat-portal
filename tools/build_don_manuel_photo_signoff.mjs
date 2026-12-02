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

const CUBE_A_IDS = new Set([
  'SMAT-PUMP-BRG-005M',
  'SMAT-SCR-MOD-1X1',
  'SMAT-FILT-CLOTH-PLATE',
  'SMAT-LAB-FILTRO-BATCH',
  'SMAT-MILL-BALL-LINER',
  'SMAT-THICK-MECH',
  'SMAT-PUMP-VERT-SP',
  'SMAT-CRUSH-JAW-CONE',
  'SMAT-LAB-VASO-1000',
  'SMAT-LAB-PLATO-TENT',
]);

const CUBE_B_IDS = new Set([
  'SMAT-SCR-TH48-30',
  'SMAT-FLOT-MECH-18SP',
  'SMAT-PUMP-LINERS-AH',
  'SMAT-PUMP-IMP-AH',
  'SMAT-FILT-SHIFTER-CHAIN',
]);

function classifySkuCube(sku) {
  const id = String(sku.id || sku.sku_id);
  if (CUBE_A_IDS.has(id)) return 'CUBO_A';
  if (CUBE_B_IDS.has(id)) return 'CUBO_B';
  return 'CUBO_C';
}

export function buildDonManuelSignoffHtml(catalog, specDoc) {
  const galleries = specDoc?.sku_galleries || {};
  const list = Array.isArray(catalog) ? catalog : [];
  const cubeCounts = {
    CUBO_A: list.filter((s) => classifySkuCube(s) === 'CUBO_A').length,
    CUBO_B: list.filter((s) => classifySkuCube(s) === 'CUBO_B').length,
    CUBO_C: list.filter((s) => classifySkuCube(s) === 'CUBO_C').length,
  };
  const pendingCount = list.filter((s) => !String(s.human_verified_by || '').startsWith('approved_don_guillermo_')).length;

  const cubeMeta = {
    CUBO_A: { label: 'Cubo A — Aprobables (10)', note: 'Foto fiel existente; confirmar detalles menores y variaciones de medida.' },
    CUBO_B: { label: 'Cubo B — Rescatadas de acervo SMAT (5)', note: 'Malla roja TH48-30, Acondicionador/Flotación, Plato FPL, Impulsor y Shifter.' },
    CUBO_C: { label: 'Cubo C — Requieren fotografía completa sin logo ajeno en Durango (8)', note: 'No publicar como fotografía Durango hasta contar con toma física limpia aprobada.' },
  };

  const ordered = [
    ...list.filter((s) => classifySkuCube(s) === 'CUBO_A'),
    ...list.filter((s) => classifySkuCube(s) === 'CUBO_B'),
    ...list.filter((s) => classifySkuCube(s) === 'CUBO_C'),
  ];

  const rows = ordered
    .map((sku, idx) => {
      const id = String(sku.id || sku.sku_id);
      const cube = classifySkuCube(sku);
      const slide0 = galleries[id]?.slides?.[0] || {};
      const imgPath = `../public${sku.photo_webp || `/images/productos/${sku.slug_es}.webp`}`;
      const badgeVis = sku.catalog_visibility === 'public' ? 'PÚBLICO EN VITRINA' : 'SOLO SOLICITUD (rfq_list_only)';
      const massDisplay = sku.mass_kg === null || sku.mass_kg === undefined ? 'Por confirmar' : `${sku.mass_kg} kg`;
      const hvStatus = String(sku.human_verified_by || 'pendiente_don_guillermo');
      return `
      <tr data-cube="${cube}">
        <td>${idx + 1}<br><small><strong>${escapeHtml(cubeMeta[cube].label.split('—')[0].trim())}</strong></small></td>
        <td><code>${escapeHtml(id)}</code><br><small>${escapeHtml(badgeVis)}</small><br><small>Firma: ${escapeHtml(hvStatus)}</small></td>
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
  <title>Revisión Fotográfica Don Guillermo (23 SKUs · 3 Cubos) — SMAT Minerals V18</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 24px; color: #0f172a; }
    table { border-collapse: collapse; width: 100%; font-size: 14px; }
    th, td { border: 1px solid #cbd5e1; padding: 10px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; }
    code { font-size: 12px; color: #7c2d12; }
    .cube-summary { background: #f8fafc; border: 1px solid #cbd5e1; padding: 12px; margin-bottom: 16px; border-radius: 6px; }
  </style>
</head>
<body>
  <h1>Hoja de Aprobación Binaria V18: Foto ↔ Descripción (23 Familias · 3 Cubos) — Don Guillermo</h1>
  <p>Familias totales: <strong>${list.length}</strong> | Pendientes de firma física: <strong>${pendingCount}</strong> | Distribución: Cubo A (${cubeCounts.CUBO_A}), Cubo B (${cubeCounts.CUBO_B}), Cubo C (${cubeCounts.CUBO_C}). Marque APROBADA únicamente si la fotografía coincide 1:1 con el producto descrito.</p>
  <div class="cube-summary">
    <strong>Nota de clasificación DSLR (29 archivos <code>01_sesion_taller_alta_resolucion / DSCF7815–DSCF7843</code>):</strong>
    Identificados como <strong>bomba dosificadora LMI + sellos mecánicos John Crane</strong> (cuarentena: NO usar en familias de bombas para lodos AH).
  </div>
  <table>
    <thead>
      <tr>
        <th># / Cubo</th>
        <th>SKU, Visibilidad y Firma</th>
        <th>Fotografía Actual</th>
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
