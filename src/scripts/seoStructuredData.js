// @ts-check
/**
 * seoStructuredData.js — Modulo puro LCOM4=1 para Schema.org ProductModel/TechArticle/WebSite/FAQPage
 * y titulos/descripciones/FAQs B2B con presupuesto SERP estricto (V20.0).
 * Sin I/O de disco, sin precios numericos ficticios y sin node Offer incompleto.
 */
import { buildSeoDescription, buildSeoTitle } from './seoSerpBudget.js';

const SITE_URL = 'https://smatminerals.com';

/**
 * Convierte cualquier ruta relativa de imagen en URL absoluta canonica.
 * @param {string} [imagePath]
 * @param {string} [fallbackPath]
 * @returns {string}
 */
function toAbsoluteAssetUrl(imagePath, fallbackPath = '/images/og-card.jpg') {
  const raw = String(imagePath || fallbackPath || '/images/og-card.jpg').trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  const cleanPath = raw.startsWith('/') ? raw : `/${raw}`;
  return `${SITE_URL}${cleanPath}`;
}

/**
 * Genera nodo JSON-LD Schema.org ProductModel B2B valido sin Offer sin precio (evita error critico GSC Product Snippets).
 * Expone especificaciones tecnicas reales (mpn/sku/material/weight/additionalProperty) y QuoteAction.
 * @param {{ sku?: any, lang?: string, canonicalPath?: string, imagePath?: string }} params
 * @returns {Record<string, any>}
 */
export function buildProductSchemaNode({ sku, lang = 'es', canonicalPath = '/', imagePath = '' }) {
  const isEs = lang === 'es';
  const code = String(sku?.atomic_codes?.[0] || sku?.id || 'SMAT').toUpperCase();
  const baseName = String(isEs ? sku?.title_es : (sku?.title_en || sku?.title_es) || 'SMAT Spares');
  const description = String((isEs ? sku?.summary_es : (sku?.summary_en || sku?.summary_es)) || '');
  const material = String((isEs ? sku?.hardness_spec : (sku?.hardness_spec_en || sku?.hardness_spec)) || sku?.default_material || '');
  const hardness = String((isEs ? sku?.hardness_spec : (sku?.hardness_spec_en || sku?.hardness_spec)) || '');
  const sizes = Array.isArray(sku?.variant_matrix?.sizes)
    ? sku.variant_matrix.sizes.filter(Boolean)
    : Array.isArray(sku?.available_series)
      ? sku.available_series.filter(Boolean)
      : [];
  const massKg = Number(sku?.mass_kg);
  const absImage = toAbsoluteAssetUrl(imagePath || sku?.photo_webp || '/images/og-card.jpg');
  const absUrl = `${SITE_URL}${canonicalPath}`;

  /** @type {Array<{ '@type': string, name: string, value: string }>} */
  const additionalProperty = [];
  if (hardness) {
    additionalProperty.push({
      '@type': 'PropertyValue',
      name: isEs ? 'Dureza / Norma' : 'Hardness / Standard',
      value: hardness,
    });
  }
  if (sizes.length > 0) {
    additionalProperty.push({
      '@type': 'PropertyValue',
      name: isEs ? 'Medidas / Series Compatibles' : 'Compatible Sizes / Frames',
      value: sizes.join(', '),
    });
  }

  /** @type {Record<string, any>} */
  const node = {
    '@type': 'ProductModel',
    '@id': `${absUrl}#product`,
    name: baseName,
    description,
    sku: String(sku?.id || code),
    mpn: code,
    image: absImage,
    url: absUrl,
    brand: {
      '@type': 'Brand',
      name: 'SMAT Minerals',
    },
    potentialAction: {
      '@type': 'QuoteAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${SITE_URL}${isEs ? '/cotizar/#rfq' : '/en/quote/#rfq'}`,
      },
    },
  };

  if (material) {
    node.material = material;
  }
  if (Number.isFinite(massKg) && massKg > 0) {
    node.weight = {
      '@type': 'QuantitativeValue',
      value: massKg,
      unitCode: 'KGM',
    };
  }
  if (additionalProperty.length > 0) {
    node.additionalProperty = additionalProperty;
  }
  return node;
}

/**
 * Construye 3 preguntas frecuentes tecnicas visibles y legibles por buscadores para cada PDP (0 marcas OEM externas).
 * @param {{ sku?: any, lang?: string }} params
 * @returns {Array<{ question: string, answer: string }>}
 */
export function buildProductFaqPairs({ sku, lang = 'es' }) {
  const isEs = lang === 'es';
  const title = String(isEs ? sku?.title_es : (sku?.title_en || sku?.title_es) || 'SMAT Component').trim();
  const sizes = Array.isArray(sku?.variant_matrix?.sizes) && sku.variant_matrix.sizes.length > 0
    ? sku.variant_matrix.sizes.join(', ')
    : (isEs ? 'Configuración estándar de planta' : 'Standard mill configuration');
  const mats = Array.isArray(sku?.available_materials) && sku.available_materials.length > 0
    ? sku.available_materials.join(', ')
    : String(sku?.default_material || 'A05');
  const hardness = String((isEs ? sku?.hardness_spec : (sku?.hardness_spec_en || sku?.hardness_spec)) || mats).trim();
  const compat = String((isEs ? sku?.compat_short_es : (sku?.compat_short_en || sku?.compat_short_es)) || '').trim();
  const mass = Number(sku?.mass_kg);
  const massTextEs = Number.isFinite(mass) && mass > 0
    ? `La masa de referencia estimada es de ${mass} kg (confirmada por medida en su cotización formal).`
    : 'El peso exacto depende de la medida y aleación seleccionadas y se confirma en su cotización formal.';
  const massTextEn = Number.isFinite(mass) && mass > 0
    ? `Estimated reference mass is ${mass} kg (confirmed per selected size on your formal quote).`
    : 'Exact unit mass depends on the selected frame and alloy and is confirmed on your formal quote.';

  if (!isEs) {
    return [
      {
        question: `What sizes and materials are supplied for ${title}?`,
        answer: `Available frames/sizes: ${sizes}. Supplied materials include ${mats} (${hardness}). ${compat ? `Application: ${compat}.` : ''}`.trim(),
      },
      {
        question: `How does SMAT verify fit and traceability before shipping ${title}?`,
        answer: `Every shipment is reviewed against order specifications in Durango, Mexico and backed by batch foundry heat certificates prior to dispatch. ${massTextEn}`,
      },
      {
        question: `How can mine procurement request pricing, lead time and CFDI 4.0 invoicing?`,
        answer: `Select your frame and material on this sheet and click Add to Quote, or paste your internal plant part list at /en/quote/?mode=list#rfq for coordinated dispatch across Mexico and North America.`,
      },
    ];
  }

  return [
    {
      question: `¿Qué medidas y materiales manejan para ${title}?`,
      answer: `Medidas: ${sizes}. Materiales: ${mats} (${hardness}). ${compat ? `Uso en planta: ${compat}.` : ''}`.trim(),
    },
    {
      question: `¿Cómo revisan la calidad antes de enviar desde Durango?`,
      answer: `Cada lote se revisa contra tu pedido en Durango y lleva certificado de colada o calidad. ${massTextEs}`,
    },
    {
      question: `¿Cómo pido cotización, tiempo de entrega y factura CFDI 4.0?`,
      answer: `Elige medida y material en esta ficha para sumarlo a tu lista, o pega tus códigos en /cotizar/ para atención directa por ingeniería o WhatsApp.`,
    },
  ];
}

/**
 * Construye nodo JSON-LD Schema.org WebSite con SearchAction conectado al catalogo B2B.
 * @param {{ lang?: string }} [params]
 * @returns {Record<string, any>}
 */
export function buildWebsiteSchemaNode({ lang = 'es' } = {}) {
  const isEs = lang === 'es';
  const catalogTarget = `${SITE_URL}${isEs ? '/catalogo/?q={search_term_string}' : '/en/catalog/?q={search_term_string}'}`;
  return {
    '@type': 'WebSite',
    '@id': `${SITE_URL}/#website`,
    url: isEs ? `${SITE_URL}/` : `${SITE_URL}/en/`,
    name: 'SMAT Minerals',
    inLanguage: isEs ? 'es-MX' : 'en-US',
    publisher: {
      '@id': `${SITE_URL}/#organization`,
    },
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: catalogTarget,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

/**
 * Construye `<title>` SERP conciso (`<= 60` chars / `<= 580 px`) priorizando `short_title` con marca `| SMAT`.
 * @param {{ title?: string, shortTitle?: string, code?: string, lang?: string }} params
 * @returns {string}
 */
export function buildProductSeoTitle({ title, shortTitle = '', code = '', lang = 'es' }) {
  const cleanTitle = String(shortTitle || title || '').trim();
  const cleanCode = String(code || '').trim().toUpperCase();
  const primary = cleanCode && !cleanTitle.toUpperCase().includes(cleanCode) ? `${cleanCode} ${cleanTitle}` : cleanTitle;
  return buildSeoTitle({ primary, brand: 'SMAT', maxChars: 60, maxPx: 580 });
}

/**
 * Construye `<meta name="description">` SERP (`<= 155` chars, sin BOM/Almacen) para cada ficha PDP ES/EN.
 * @param {{ sku?: any, lang?: string }} params
 * @returns {string}
 */
export function buildProductSeoDescription({ sku, lang = 'es' }) {
  const isEs = lang === 'es';
  const summary = String((isEs ? sku?.summary_es : (sku?.summary_en || sku?.summary_es)) || '').trim();
  const hardness = String((isEs ? sku?.hardness_spec : (sku?.hardness_spec_en || sku?.hardness_spec)) || '').trim();
  const sizes = Array.isArray(sku?.variant_matrix?.sizes) ? sku.variant_matrix.sizes.filter(Boolean) : [];
  const sizeHint = sizes.length > 1 ? `${sizes[0]}–${sizes[sizes.length - 1]}` : sizes[0] || '';
  const firstSentence = (summary.split(/\.(\s|$)/)[0]?.trim() || summary).replace(/\.+$/, '');
  const tailCta = isEs ? 'Envío desde Durango con CFDI 4.0.' : 'Dispatched from Durango, Mexico.';
  const parts = [
    firstSentence ? `${firstSentence}.` : '',
    sizeHint ? (isEs ? `Medidas ${sizeHint}.` : `Sizes ${sizeHint}.`) : '',
    hardness ? `${hardness.replace(/\.+$/, '')}.` : '',
  ].filter(Boolean);
  let combined = parts.join(' ');
  if (combined.length + 1 + tailCta.length <= 155) {
    combined = `${combined} ${tailCta}`.trim();
  } else if (!combined || combined.length > 155) {
    const compactParts = [
      firstSentence ? `${firstSentence}.` : '',
      sizeHint ? (isEs ? `Medidas ${sizeHint}.` : `Sizes ${sizeHint}.`) : '',
    ].filter(Boolean);
    const compact = compactParts.join(' ');
    if (compact.length >= 65 && compact.length <= 155) {
      combined = compact.length + 1 + tailCta.length <= 155 ? `${compact} ${tailCta}` : compact;
    }
  }
  return buildSeoDescription({ text: combined || summary, fallback: summary, maxChars: 155 });
}

/**
 * Genera nodo JSON-LD Schema.org TechArticle para las 4 guias tecnicas por distrito minero.
 * @param {{ guide: any, lang?: string, canonicalPath?: string }} params
 * @returns {Record<string, any>}
 */
export function buildTechArticleSchemaNode({ guide, lang = 'es', canonicalPath = '/cobertura/' }) {
  const isEs = lang === 'es';
  const absUrl = `${SITE_URL}${canonicalPath}`;
  return {
    '@type': 'TechArticle',
    '@id': `${absUrl}#article`,
    headline: isEs ? guide.title_es : guide.title_en,
    description: isEs ? guide.summary_es : guide.summary_en,
    inLanguage: isEs ? 'es-MX' : 'en-US',
    url: absUrl,
    author: {
      '@id': `${SITE_URL}/#organization`,
    },
    publisher: {
      '@id': `${SITE_URL}/#organization`,
    },
    about: isEs ? guide.mineralogy_es : guide.mineralogy_en,
  };
}
