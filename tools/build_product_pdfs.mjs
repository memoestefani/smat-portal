/**
 * tools/build_product_pdfs.mjs — Compilador determinista V20.0 de 46 fichas tecnicas PDF (23 ES + 23 EN)
 * directamente desde SSOT (`quick_checkout_Catalog.json` + `company.json`), 0 dependencias externas,
 * <= 16 KB por archivo y escritura idempotente byte-a-byte anti-STALE_BUILD_ARTIFACT.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDeterministicPdf14 } from './lib/minimalPdf14Writer.mjs';

const SITE_ORIGIN = 'https://smatminerals.com';
const MAX_PDF_BYTES = 16384;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function buildSkuPdfBuffer({ sku, company, lang }) {
  const isEs = lang === 'es';
  const title = isEs ? sku.title_es : (sku.title_en || sku.title_es);
  const summary = isEs ? sku.summary_es : (sku.summary_en || sku.summary_es);
  const compat = isEs ? sku.compat_short_es : (sku.compat_short_en || sku.compat_short_es);
  const hardness = isEs ? sku.hardness_spec : (sku.hardness_spec_en || sku.hardness_spec);
  const sizes = Array.isArray(sku?.variant_matrix?.sizes) && sku.variant_matrix.sizes.length > 0
    ? sku.variant_matrix.sizes.join(', ')
    : (Array.isArray(sku.available_series) && sku.available_series.length > 0 ? sku.available_series.join(', ') : 'Estandar 1:1');
  const mats = Array.isArray(sku.available_materials) && sku.available_materials.length > 0
    ? sku.available_materials.join(', ')
    : (sku.default_material || 'A05');
  const triplet = isEs
    ? (sku.geometric_triplet_mm?.label_es || 'Verificar plano A-B-C en ficha web')
    : (sku.geometric_triplet_mm?.label_en || 'Verify A-B-C geometry on web product sheet');
  const sat = sku.sat_tuple || { clave_prod_serv: '40142000', clave_unidad: 'H87', fraccion_arancelaria: '8413.91.99.00' };
  const scaleText = isEs ? sku.everyday_scale_es : (sku.everyday_scale_en || sku.everyday_scale_es);
  const massText = Number.isFinite(Number(sku.mass_kg)) && Number(sku.mass_kg) > 0
    ? `${sku.mass_kg} kg (${isEs ? 'confirmado por medida en cotización formal' : 'confirmed per selected size on formal quote'})`
    : (isEs ? 'Confirmado en cotización formal según diámetro y material' : 'Confirmed on formal quote by size and material');
  const pdpUrl = `${SITE_ORIGIN}${isEs ? `/productos/${sku.slug_es}/` : `/en/products/${sku.slug_en}/`}`;
  const quoteUrl = `${SITE_ORIGIN}${isEs ? '/cotizar/?privateList=1#rfq' : '/en/quote/?privateList=1#rfq'}`;
  const street = company?.address?.street || 'Mariano Salas #114';
  const cp = company?.address?.postal_code || '34166';
  const waDisplay = company?.contact?.whatsapp?.display || '+52 (618) 367-0664';
  const email = company?.contact?.emails?.[0]?.address || 'ventas@smatminerals.com';

  return buildDeterministicPdf14({
    badge: isEs ? `FICHA TECNICA DE INGENIERIA · FAMILIA ${sku.id}` : `ENGINEERING SPECIFICATION SHEET · FAMILY ${sku.id}`,
    title: `${title}`,
    subtitle: `${summary}`,
    sections: [
      {
        heading: isEs ? '1. ESPECIFICACION DIMENSIONAL Y METALURGICA (COTEJO 1:1)' : '1. DIMENSIONAL & METALLURGICAL SPECIFICATION (1:1 FIT)',
        lines: [
          `• ${isEs ? 'Aplicación en planta' : 'Mill application'}: ${compat || title}`,
          `• ${isEs ? 'Medidas / Series disponibles' : 'Available frames / sizes'}: ${sizes}`,
          `• ${isEs ? 'Materiales suministrados' : 'Supplied materials'}: ${mats}`,
          `• ${isEs ? 'Dureza y norma' : 'Hardness & standard'}: ${hardness || mats}`,
          `• ${isEs ? 'Medidas A-B-C de referencia' : 'Reference A-B-C envelope'}: ${triplet}`,
          `• ${isEs ? 'Masa unitaria de referencia' : 'Reference unit mass'}: ${massText}`,
          ...(scaleText ? [`• ${isEs ? 'Escala física' : 'Physical scale'}: ${scaleText}`] : []),
        ],
      },
      {
        heading: isEs ? '2. CUMPLIMIENTO FISCAL CFDI 4.0 Y ADQUISICIONES B2B' : '2. MEXICAN CFDI 4.0 COMPLIANCE & B2B PROCUREMENT',
        lines: [
          `• SAT ProdServ: ${sat.clave_prod_serv} | Unidad: ${sat.clave_unidad} | TIGIE: ${sat.fraccion_arancelaria}`,
          `• ${isEs ? 'Esquema' : 'Billing'}: ${isEs ? 'Compra directa CFDI 4.0 u Orden de Compra SAP/ERP' : 'Direct CFDI 4.0 invoice or SAP/ERP Purchase Order'}`,
          `• ${isEs ? 'Control de calidad en Durango' : 'Durango QA check'}: ${isEs ? 'Plantilla maestra de barrenos/caras + durómetro Brinell/Shore previo al embarque' : 'Master template dimensional check + Brinell/Shore hardness prior to dispatch'}`,
        ],
      },
      {
        heading: isEs ? '3. CONFIGURADOR WEB Y COTIZACION PRIVADA DE PARTES' : '3. LIVE CONFIGURATOR & PRIVATE PART-NUMBER RFQ',
        lines: [
          `• ${isEs ? 'Ficha interactiva y configurador' : 'Interactive web configurator'}: ${pdpUrl}`,
          `• ${isEs ? 'Enviar lista privada OEM / Excel / SAP' : 'Submit private OEM / Excel list'}: ${quoteUrl}`,
          `• WhatsApp ${isEs ? 'Ingeniería' : 'Engineering'}: ${waDisplay} | ${email}`,
        ],
      },
    ],
    footerLine: `SMAT Minerals · ${street}, Durango, Dgo., C.P. ${cp}, Mexico · ${pdpUrl}`,
  });
}

export function buildAllProductPdfs(siteRoot) {
  const catalog = readJson(path.join(siteRoot, 'data/quick_checkout_Catalog.json'));
  const company = readJson(path.join(siteRoot, 'data/company.json'));
  const outDir = path.join(siteRoot, 'public/fichas');
  fs.mkdirSync(outDir, { recursive: true });

  const expectedFiles = new Set();
  let written = 0;
  let maxBytes = 0;

  for (const sku of catalog) {
    for (const lang of ['es', 'en']) {
      const slug = lang === 'es' ? sku.slug_es : sku.slug_en;
      const filename = `${slug}.pdf`;
      expectedFiles.add(filename);
      const outPath = path.join(outDir, filename);
      const buf = buildSkuPdfBuffer({ sku, company, lang });
      if (buf.length > MAX_PDF_BYTES) {
        throw new Error(`[E_PDF_BUDGET] ${filename} supera ${MAX_PDF_BYTES} B (${buf.length} B)`);
      }
      if (buf.length > maxBytes) maxBytes = buf.length;
      const prev = fs.existsSync(outPath) ? fs.readFileSync(outPath) : null;
      if (!prev || Buffer.compare(prev, buf) !== 0) {
        fs.writeFileSync(outPath, buf);
        written += 1;
      }
    }
  }

  // Podar PDFs huerfanos que ya no correspondan al SSOT
  for (const existing of fs.readdirSync(outDir)) {
    if (existing.endsWith('.pdf') && !expectedFiles.has(existing)) {
      fs.unlinkSync(path.join(outDir, existing));
    }
  }

  return { totalPdfs: expectedFiles.size, written, maxBytes };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const stats = buildAllProductPdfs(siteRoot);
  console.log(
    `[OK build_product_pdfs] ${stats.totalPdfs} PDFs generados/verificados (written=${stats.written}, maxBytes=${stats.maxBytes} B <= ${MAX_PDF_BYTES} B)`
  );
}
