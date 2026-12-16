// @ts-check
/**
 * seoSerpBudget.js — Presupuesto determinista de longitud en caracteres y ancho en pixeles SERP
 * (`<= 60` chars / `<= 580 px` en `<title>` y `<= 155` chars en `<meta description>`),
 * mas sanitizacion Zero-BOM / Zero-Inventory y mapa SSOT de rutas estaticas (`V20.0`).
 */

/** @type {Array<[RegExp, string]>} */
const FORBIDDEN_HEAD_REPLACEMENTS = [
  [/\bPlanta\s+(?:SMAT\s+)?Durango\b/gi, 'Almacén Durango'],
  [/\bSMAT\s+Durango\s+(?:Plant|Facility)\b/gi, 'SMAT Durango Warehouse'],
  [/\bDurango\s+(?:Plant|Facility)\b/gi, 'Durango Warehouse'],
  [/\b24\s*a\s*72\s*horas\b/gi, 'envío coordinado nacional'],
  [/\b(?:E4147|D3147|D075C21|F6147|G8147|DAM005)\b/gi, ''],
];

/**
 * Estima el ancho tipografico proporcional en pixeles para Google SERP Desktop (`Arial` 20px / 14px).
 * Basado en pesos por glifo sin dependencias externas (`AnthonySigogne/seo-pixel-width`, `ARB-SMAT-85`).
 * @param {string} text
 * @param {number} [fontSizePx]
 * @returns {number}
 */
function estimateSerpPixelWidth(text, fontSizePx = 20) {
  const s = String(text || '');
  const scale = fontSizePx / 20;
  let px = 0;
  for (const ch of s) {
    if ('ilI1|.,:;\'!¡ '.includes(ch)) px += 5.4;
    else if ('ftjr-·/\\()[]'.includes(ch)) px += 7.2;
    else if ('WM@%&—mw'.includes(ch)) px += 15.8;
    else if (ch >= 'A' && ch <= 'Z') px += 12.6;
    else if (ch >= '0' && ch <= '9') px += 10.6;
    else px += 10.0;
  }
  return Math.round(px * scale);
}

/**
 * Purga codigos internos BOM y frases de almacen central en metadatos `<head>` conservando texto limpio.
 * @param {string} text
 * @returns {string}
 */
function sanitizeHeadCopy(text) {
  let out = String(text || '').replace(/\s+/g, ' ').trim();
  for (const [pattern, replacement] of FORBIDDEN_HEAD_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out
    .replace(/\s*,\s*,+/g, ',')
    .replace(/\(\s*,/g, '(')
    .replace(/,\s*\)/g, ')')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+([,.)])/g, (_match, ch) => ch)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Recorta texto limpiamente en limite de palabra o separador sin dejar preposiciones huerfanas.
 * @param {string} text
 * @param {number} maxChars
 * @param {number} [maxPx]
 * @param {number} [fontSizePx]
 * @returns {string}
 */
function trimAtWordBoundary(text, maxChars, maxPx = 9999, fontSizePx = 20) {
  const clean = sanitizeHeadCopy(text).replace(/"/g, '');
  if (clean.length <= maxChars && estimateSerpPixelWidth(clean, fontSizePx) <= maxPx) {
    return clean;
  }
  const words = clean.split(' ');
  let acc = '';
  for (const w of words) {
    const candidate = acc ? `${acc} ${w}` : w;
    if (candidate.length > maxChars || estimateSerpPixelWidth(candidate, fontSizePx) > maxPx) break;
    acc = candidate;
  }
  let result = acc || clean.slice(0, maxChars);
  const openParens = (result.match(/\(/g) || []).length;
  const closeParens = (result.match(/\)/g) || []).length;
  if (openParens > closeParens) {
    const lastOpen = result.lastIndexOf('(');
    if (lastOpen > 8) result = result.slice(0, lastOpen);
  }
  const DANGLING_TAIL_RE =
    /(?:\s+(?:con|de|del|en|para|por|y|o|u|al|el|la|los|las|un|una|su|sus|env[ií]o|desde|sin|sobre|for|of|in|to|and|or|with|from|the|an|by|on|at|featuring|paired)|\s+a)$/i;
  let prev;
  do {
    prev = result;
    result = result.replace(/[\s\-·|,:(+/&—]+$/g, '').trim();
    if (DANGLING_TAIL_RE.test(result) && !/\b(?:Tipo|Clase|Serie|Grade|Class|Shore)\s+A$/i.test(result)) {
      result = result.replace(DANGLING_TAIL_RE, '').trim();
    }
  } while (result !== prev && result.length > 0);
  return result || clean.slice(0, maxChars).trim();
}

/**
 * Construye `<title>` SERP conciso (`<= maxChars` caracteres y `<= maxPx` pixeles) con marca `| SMAT`.
 * Nunca duplica marca si el texto ya incluye `SMAT`.
 * @param {{ primary?: string, brand?: string, maxChars?: number, maxPx?: number }} params
 * @returns {string}
 */
export function buildSeoTitle({ primary = '', brand = 'SMAT', maxChars = 60, maxPx = 580 }) {
  const cleanPrimary = sanitizeHeadCopy(primary)
    .replace(/\s*[|—-]\s*SMAT Minerals.*$/i, '')
    .replace(/\s*[|—-]\s*SMAT\s*$/i, '')
    .replace(/["']/g, '')
    .trim();
  const hasBrand = /\bSMAT\b/i.test(cleanPrimary);
  const suffix = hasBrand ? '' : ` | ${brand}`;
  const budgetChars = Math.max(20, maxChars - suffix.length);
  const budgetPx = Math.max(200, maxPx - estimateSerpPixelWidth(suffix, 20));
  const head = trimAtWordBoundary(cleanPrimary, budgetChars, budgetPx, 20);
  return `${head}${suffix}`.trim();
}

/**
 * Normaliza `<meta name="description">` en ventana optima `<= 155` caracteres y `0` fugas BOM/Almacen.
 * @param {{ text?: string, fallback?: string, maxChars?: number, maxPx?: number }} params
 * @returns {string}
 */
export function buildSeoDescription({ text = '', fallback = '', maxChars = 155, maxPx = 1040 }) {
  const normalized = sanitizeHeadCopy(text || fallback);
  if (normalized.length <= maxChars && estimateSerpPixelWidth(normalized, 14) <= maxPx) {
    return normalized;
  }
  const sentences = normalized.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length > 1) {
    let sentenceAcc = '';
    for (const s of sentences) {
      const candidate = sentenceAcc ? `${sentenceAcc} ${s}` : s;
      if (candidate.length > maxChars || estimateSerpPixelWidth(candidate, 14) > maxPx) break;
      sentenceAcc = candidate;
    }
    if (sentenceAcc.length >= 65) {
      return sentenceAcc;
    }
  }
  const trimmed = trimAtWordBoundary(normalized, maxChars - 1, maxPx - 8, 14).replace(/[.]+$/, '');
  return `${trimmed}.`;
}

/** @type {Record<string, { title: string, description: string }>} */
const STATIC_ROUTE_SERP_OVERRIDES = {
  '/': {
    title: 'SMAT Minerals | Bombas de Lodos y Equipos Mineros México',
    description:
      'Bombas de lodos, juegos de desgaste Cr27 y R55, hidrociclones SiC, flotación, filtros prensa 16 bar y balanza Marcy en Durango con CFDI 4.0.',
  },
  '/en/': {
    title: 'SMAT Minerals Mexico | Slurry Pumps & Mill Spares',
    description:
      'Direct supply from Durango with CFDI 4.0: Cr27/R55 slurry pump wet ends, SiC hydrocyclones, flotation cells, filter presses & Marcy scales.',
  },
  '/catalogo/': {
    title: 'Catálogo de Equipos Mineros y Refacciones (23) | SMAT',
    description:
      'Explora 23 familias para bombeo Cr27/R55, hidrociclones SiC, flotación, filtración 16 bar y laboratorio ASTM E11. Cotiza por serie y material.',
  },
  '/en/catalog/': {
    title: 'Mining Spares & Process Equipment Catalog (23) | SMAT',
    description:
      'Browse 23 product families across slurry pumping, SiC cyclones, flotation mechanisms, 16-bar filter presses, and ASTM E11 lab equipment from Durango.',
  },
  '/bombeo/': {
    title: 'Bombas para Lodos y Juegos de Desgaste 5:5:4 | SMAT',
    description:
      'Impulsores, volutas, cuellos de succión, expulsores en seco y cartuchos SAE 4140 para bombeo de pulpa abrasiva en minería mexicana.',
  },
  '/en/pumping/': {
    title: 'Abrasive Slurry Pumps & Wet-End Spares Cr27 | SMAT',
    description:
      'Drop-in Cr27/R55 impellers, volute liners, stuffing box & expeller ring dry seals, and SAE 4140 bearing cartridges from Durango.',
  },
  '/clasificacion/': {
    title: 'Trituración, Molienda, Hidrociclones SiC y Cribas | SMAT',
    description:
      'Hidrociclones D6-D20 con ápex SiC, paquete casado con bomba, mallas poliuretano TH48-30 y blindajes Mn18Cr2/Cr-Mo para molienda y cribado.',
  },
  '/en/classification/': {
    title: 'Comminution, Milling, SiC Cyclones & Screens | SMAT',
    description:
      'Hydrocyclones D6-D20 with sintered SiC spigots, coupled pump-cyclone packages, TH48-30 urethane screens, and Mn18Cr2/Cr-Mo mill liners.',
  },
  '/flotacion/': {
    title: 'Mecanismos para Celdas de Flotación #18 SP–#30 | SMAT',
    description:
      'Mecanismos suspendidos completos, rotores estrella y estatores de poliuretano colado en caliente para celdas de flotación y acondicionadores.',
  },
  '/en/flotation/': {
    title: 'Flotation Cell Rotor-Stator & Mechanisms | SMAT',
    description:
      'Industrial supplier of flotation tank stator and rotor PU kits plus suspended drive mechanisms for #18 SP, #24, and #30 cells from Durango.',
  },
  '/filtracion/': {
    title: 'Filtros Prensa 16 bar, Placas PP y Lonas | SMAT',
    description:
      'Placas de polipropileno virgen 800-1500 mm, lonas calandradas por P80, corre-placas automáticos y espesadores para jales secos.',
  },
  '/en/filtration/': {
    title: '16-Bar Filter Presses, PP Plates & Cloths | SMAT',
    description:
      'Virgin polypropylene plates (800-1500 mm), calibrated filter cloths, automatic plate shifters and thickener mechanisms for dry tailings.',
  },
  '/control-de-procesos/': {
    title: 'Control Metalúrgico: Balanza Marcy y Tamices | SMAT',
    description:
      'Balanzas Marcy con vaso 1000 mL, tamices certificados ASTM E11, tamizador orbital con martillo, filtro batch 100 psi y discos pulverizador UA.',
  },
  '/en/process-control/': {
    title: 'Process Control: Marcy Scales & ASTM E11 Sieves | SMAT',
    description:
      'Calibrated Marcy pulp density scales, 1000 mL SS cups, ASTM E11 test sieves, orbital sieve shakers, batch pressure filters and UA discs.',
  },
  '/cobertura/': {
    title: 'Cobertura Minera México y Guías de Ingeniería | SMAT',
    description:
      'Despacho terrestre coordinado desde Durango hacia 22 estados mineros: Sonora, Zacatecas, Chihuahua, Sinaloa, SLP y más con factura CFDI 4.0.',
  },
  '/en/coverage/': {
    title: 'Mexico Mining Coverage & Engineering Guides | SMAT',
    description:
      'Overland spares dispatch coordinated from Durango to 22 mining states across Mexico including Sonora, Zacatecas, Chihuahua, Sinaloa and SLP.',
  },
  '/garantia/': {
    title: 'Garantía Dimensional, Cr27 >=650 HB y Trazabilidad | SMAT',
    description:
      'Garantía contra especificación, reporte metalúrgico de colada Cr27 por lote y soporte desde Almacén Durango.',
  },
  '/en/warranty/': {
    title: 'Dimensional Fit Warranty, Cr27 & Traceability | SMAT',
    description:
      'Dimensional fit warranty per specification, batch Cr27 heat chemistry reports and Durango warehouse support.',
  },
  '/contacto/': {
    title: 'Contacto Directo y Logística Durango | SMAT Minerals',
    description:
      'Atención técnica y ventas en Durango, México (Mariano Salas #114). Cotizaciones CFDI 4.0, WhatsApp ingeniería (618) 367-0664 y recolección local.',
  },
  '/en/contact/': {
    title: 'Direct Engineering Contact & Durango Logistics | SMAT',
    description:
      'Contact SMAT Minerals in Durango, Mexico (Mariano Salas #114). Direct engineering support, CFDI 4.0 quotes and WhatsApp +52 (618) 367-0664.',
  },
  '/cumplimiento/': {
    title: 'Pasaporte de Cumplimiento SAT CFDI 4.0 B2B | SMAT',
    description:
      'Documentación fiscal y alta de proveedor para minería en México: constancia SAT CFDI 4.0, opinión 32-D, claves TIGIE y recepción de OC SAP/ERP.',
  },
  '/en/compliance/': {
    title: 'B2B Supplier Passport & SAT CFDI 4.0 Compliance | SMAT',
    description:
      'Supplier onboarding dossier for mining procurement: SAT CFDI 4.0 billing, 32-D compliance, TIGIE tariff tuples and SAP/ERP purchase orders.',
  },
  '/cotizar/': {
    title: 'Cotizador B2B y Lista Privada de Códigos | SMAT',
    description:
      'Solicita cotización formal CFDI 4.0 o OC SAP/ERP. Pega tu lista privada de códigos OEM o Excel para validación dimensional desde Durango.',
  },
  '/en/quote/': {
    title: 'B2B Quote Console & Private Part List | SMAT',
    description:
      'Submit your mining spares RFQ with CFDI 4.0 or SAP PO support. Paste private OEM codes or Excel lists for dimensional verification.',
  },
  '/diagnostico/': {
    title: 'Diagnóstico Visual de Desgaste en Planta | SMAT',
    description:
      'Identifica fallas reales de cavitación, erosión Cr27, rotura de lonas o acordonamiento en campo y selecciona la refacción técnica adecuada.',
  },
  '/en/diagnostics/': {
    title: 'Visual Plant Wear & Failure Diagnostics | SMAT',
    description:
      'Inspect real slurry cavitation, Cr27 abrasion, filter cloth blinding and cyclone roping failures to specify the exact replacement part.',
  },
  '/nosotros/': {
    title: 'Ingeniería, Suministro y Almacén Durango | SMAT',
    description:
      'Almacén SMAT Minerals en Durango, México: suministro especializado en Cr27 A05, elastómeros R55/PU, trazabilidad y embarques.',
  },
  '/en/about/': {
    title: 'Durango Mining Supply & Warehouse | SMAT',
    description:
      'SMAT Minerals Warehouse in Durango, Mexico: 27% High Chrome A05, R55/PU elastomers, batch traceability and dispatch.',
  },
  '/aviso/': {
    title: 'Aviso Legal y Política de Privacidad Zero-Cookie | SMAT',
    description:
      'Política de privacidad y gobernanza de datos industriales de SMAT Minerals Durango: operación sin cookies de rastreo ni cesión de códigos OEM.',
  },
  '/en/privacy/': {
    title: 'Legal Notice & Zero-Cookie Privacy Policy | SMAT',
    description:
      'Industrial data governance and zero-cookie privacy policy of SMAT Minerals Durango: strict confidentiality for private plant part lists.',
  },
  '/acuse/': {
    title: 'Acuse Formal de Requisición Imprimible A4 | SMAT',
    description:
      'Acuse técnico imprimible en formato A4 para validación de mantenimiento, superintendencia de planta y gestión de compras ERP.',
  },
  '/en/thank-you/': {
    title: 'Printable A4 Engineering Requisition Receipt | SMAT',
    description:
      'Printable A4 engineering requisition sheet for plant maintenance approval, warehouse verification and SAP/ERP procurement.',
  },
  '/productos/balanza-marcy/': {
    title: 'Balanza Marcy de Pulpa con Vaso 1000 mL | SMAT',
    description:
      'Balanza o báscula Marcy metalúrgica con vaso inox 1000 mL para lectura directa de gravedad específica y % sólidos. Cotización CFDI 4.0.',
  },
  '/en/products/expeller-centrifugal-dry-seal-kit/': {
    title: 'Slurry Pump Stuffing Box & Expeller Ring Kit | SMAT',
    description:
      'Dry centrifugal expeller, expeller ring seal chamber & hardened shaft sleeve kit to eliminate slurry stuffing box leakage. Quote from Durango.',
  },
  '/en/products/ah-series-slurry-pump-impeller/': {
    title: 'Slurry Pump Impeller 27% High Chrome A05/R55 | SMAT',
    description:
      'Drop-in 5-vane closed abrasive slurry pump impellers in Cr27 (A05) and R55 rubber with rear pump-out vanes for stuffing box relief.',
  },
  '/en/products/suspended-flotation-mechanism-18sp/': {
    title: 'Flotation Tank Rotor-Stator & Mechanism | SMAT',
    description:
      'Flotation cell rotor and stator supplier: cast PU star rotors, stator hoods and suspended drive mechanisms for #18 SP, #24, and #30 tanks.',
  },
};

/**
 * Resuelve titulo (`<= 60` chars) y descripcion (`<= 155` chars, sin BOM/Almacen) para cualquier ruta.
 * @param {{ canonicalPath?: string, lang?: string, title?: string, description?: string }} params
 * @returns {{ title: string, description: string, titlePx: number }}
 */
export function resolveRouteSeoMeta({ canonicalPath = '/', lang = 'es', title = '', description = '' }) {
  const normalizedPath = canonicalPath.endsWith('/') ? canonicalPath : `${canonicalPath}/`;
  const staticEntry = STATIC_ROUTE_SERP_OVERRIDES[normalizedPath];
  if (staticEntry) {
    return {
      title: staticEntry.title,
      description: staticEntry.description,
      titlePx: estimateSerpPixelWidth(staticEntry.title, 20),
    };
  }
  const hasBrand = /SMAT Minerals/i.test(title) || /\bSMAT\b/i.test(title);
  const resolvedTitle = buildSeoTitle({
    primary: hasBrand ? String(title || '').trim() : String(title || '').trim(),
    brand: 'SMAT',
    maxChars: 60,
    maxPx: 580,
  });
  const resolvedDesc = buildSeoDescription({
    text: description,
    fallback:
      lang === 'en'
        ? 'Standard-fit mining spares & process equipment supplied from Durango, Mexico.'
        : 'Refacciones mineras y equipos de proceso desde Durango, México.',
    maxChars: 155,
  });
  return {
    title: resolvedTitle,
    description: resolvedDesc,
    titlePx: estimateSerpPixelWidth(resolvedTitle, 20),
  };
}
