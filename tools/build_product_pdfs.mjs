/**
 * tools/build_product_pdfs.mjs — Compilador determinista V20.0 de 46 fichas tecnicas PDF (23 ES + 23 EN)
 * directamente desde SSOT (`quick_checkout_Catalog.json` + `company.json`), 0 dependencias externas,
 * esquema CAD vectorial, tabla tecnica, <= 16 KB por archivo y escritura idempotente byte-a-byte.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDeterministicPdf14 } from './lib/minimalPdf14Writer.mjs';

const SITE_ORIGIN = 'https://smatminerals.com';
const MAX_PDF_BYTES = 16384;

const SKU_DIAGRAM_MAP = new Map([
  ['SMAT-PUMP-BRG-005M', 'bearing'],
  ['SMAT-CYC-D6-D20', 'cyclone'],
  ['SMAT-COUPLED-PUMP-CYC', 'cyclone'],
  ['SMAT-SCR-TH48-30', 'screen'],
  ['SMAT-SCR-MOD-1X1', 'screen'],
  ['SMAT-LAB-TAMIZ-E11', 'screen'],
  ['SMAT-LAB-ROTAP-MECH', 'screen'],
  ['SMAT-FILT-CLOTH-PLATE', 'filter'],
  ['SMAT-FILT-SHIFTER-CHAIN', 'filter'],
  ['SMAT-LAB-FILTRO-BATCH', 'filter'],
  ['SMAT-FLOT-MECH-18SP', 'flotation'],
  ['SMAT-THICK-MECH', 'flotation'],
  ['SMAT-LAB-MARCY-1000', 'marcy'],
  ['SMAT-LAB-VASO-1000', 'marcy'],
  ['SMAT-LAB-PLATO-TENT', 'marcy'],
  ['SMAT-CRUSH-JAW-CONE', 'crusher'],
  ['SMAT-MILL-BALL-LINER', 'crusher'],
  ['SMAT-LAB-PULV-DISC', 'crusher'],
]);

function resolveDiagramKind(sku) {
  if (SKU_DIAGRAM_MAP.has(sku.id)) return SKU_DIAGRAM_MAP.get(sku.id);
  const vertical = String(sku.vertical || '').toLowerCase();
  if (vertical === 'filtracion') return 'filter';
  if (vertical === 'flotacion') return 'flotation';
  if (vertical === 'control') return 'marcy';
  return 'pump';
}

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
    : (Array.isArray(sku.available_series) && sku.available_series.length > 0 ? sku.available_series.join(', ') : (isEs ? 'Estandar de planta' : 'Standard plant configuration'));
  const mats = Array.isArray(sku.available_materials) && sku.available_materials.length > 0
    ? sku.available_materials.join(', ')
    : (sku.default_material || 'A05');
  const triplet = isEs
    ? (sku.geometric_triplet_mm?.label_es || 'Especificacion A-B-C confirmada en cotizacion')
    : (sku.geometric_triplet_mm?.label_en || 'A-B-C specification confirmed on quote');
  const sat = sku.sat_tuple || { clave_prod_serv: '40142000', clave_unidad: 'H87', fraccion_arancelaria: '8413.91.99.00' };
  const scaleText = isEs ? sku.everyday_scale_es : (sku.everyday_scale_en || sku.everyday_scale_es);
  const massText = Number.isFinite(Number(sku.mass_kg)) && Number(sku.mass_kg) > 0
    ? `${sku.mass_kg} kg (${isEs ? 'confirmado por medida en cotizacion formal' : 'confirmed per selected size on formal quote'})`
    : (isEs ? 'Confirmado en cotizacion formal segun medida y material' : 'Confirmed on formal quote by size and material');
  const pdpUrl = `${SITE_ORIGIN}${isEs ? `/productos/${sku.slug_es}/` : `/en/products/${sku.slug_en}/`}`;
  const quoteUrl = `${SITE_ORIGIN}${isEs ? '/cotizar/?privateList=1#rfq' : '/en/quote/?privateList=1#rfq'}`;
  const street = company?.address?.street || 'Mariano Salas #114';
  const cp = company?.address?.postal_code || '34166';
  const waDisplay = company?.contact?.whatsapp?.display || '+52 (618) 367-0664';
  const email = company?.contact?.emails?.[0]?.address || 'ventas@smatminerals.com';

  const specRows = [
    { label: isEs ? 'Aplicacion en circuito' : 'Mill circuit duty', value: compat || title },
    { label: isEs ? 'Medidas / Series' : 'Frames / Sizes', value: sizes },
    { label: isEs ? 'Materiales suministrados' : 'Supplied materials', value: mats },
    { label: isEs ? 'Norma y dureza' : 'Standard & hardness', value: hardness || mats },
    { label: isEs ? 'Envolvente A-B-C' : 'A-B-C Envelope', value: triplet },
    { label: isEs ? 'Masa de referencia' : 'Reference mass', value: scaleText ? `${massText} · ${scaleText}` : massText },
  ];

  return buildDeterministicPdf14({
    badge: isEs ? `FICHA TECNICA DE INGENIERIA · FAMILIA ${sku.id}` : `ENGINEERING SPECIFICATION SHEET · FAMILY ${sku.id}`,
    title: `${title}`,
    subtitle: `${summary}`,
    diagramKind: resolveDiagramKind(sku),
    diagramCaption: isEs ? `Referencia A-B-C · ${sku.id}` : `Reference A-B-C · ${sku.id}`,
    abcCallout: triplet,
    specHeading: isEs ? '1. ESPECIFICACION TECNICA Y DIMENSIONAL' : '1. TECHNICAL & DIMENSIONAL SPECIFICATION',
    specRows,
    sections: [
      {
        heading: isEs ? '2. TRAZABILIDAD, SUMINISTRO Y CUMPLIMIENTO SAT CFDI 4.0' : '2. TRACEABILITY, SUPPLY & MEXICAN CFDI 4.0 COMPLIANCE',
        lines: [
          `• SAT ProdServ: ${sat.clave_prod_serv} | ${isEs ? 'Unidad' : 'Unit'}: ${sat.clave_unidad} | TIGIE: ${sat.fraccion_arancelaria}`,
          `• ${isEs ? 'Facturacion' : 'Billing'}: ${isEs ? 'Compra directa CFDI 4.0 (MXN/USD) u Orden de Compra SAP/ERP.' : 'Direct CFDI 4.0 invoice (MXN/USD) or SAP/ERP Purchase Order.'}`,
          `• ${isEs ? 'Respaldo y entrega' : 'Traceability & delivery'}: ${isEs ? 'Certificado de colada o calidad de origen por lote cuando aplica (ASTM A532 / Shore A) y revision fisica contra orden de compra en Almacen Durango. Disponibilidad y plazo de entrega terrestre confirmados en cotizacion formal.' : 'Lot-level foundry heat or quality certificate where applicable (ASTM A532 / Shore A) plus physical order review at Durango Warehouse. Stock availability and overland lead time confirmed on formal quote.'}`,
        ],
      },
      {
        heading: isEs ? '3. CONFIGURADOR WEB Y COTIZACION DIRECTA' : '3. WEB CONFIGURATOR & DIRECT RFQ',
        lines: [
          `• ${isEs ? 'Ficha interactiva y configurador' : 'Interactive web configurator'}: ${pdpUrl}`,
          `• ${isEs ? 'Enviar lista privada OEM / Excel / SAP' : 'Submit private OEM / Excel / SAP list'}: ${quoteUrl}`,
          `• WhatsApp ${isEs ? 'Ingenieria' : 'Engineering'}: ${waDisplay} | ${email}`,
        ],
      },
    ],
    footerLine: `SMAT Minerals · ${street}, Durango, Dgo. C.P. ${cp} · ${pdpUrl.replace('https://', '')}`,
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

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const siteRoot = path.resolve(here, '..');
  const stats = buildAllProductPdfs(siteRoot);
  console.log(`[OK build_product_pdfs] ${stats.totalPdfs} PDFs generados/verificados (written=${stats.written}, maxBytes=${stats.maxBytes} B <= ${MAX_PDF_BYTES} B)`);
}
