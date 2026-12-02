/**
 * seoStructuredData.js — Modulo puro LCOM4=1 para Schema.org Product/TechArticle
 * y titulos con intencion MX/Durango.
 * Sin I/O de disco ni precios numericos inventados (GOLD-141 / GOLD-127 / D-VIS-04+).
 */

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
 * Mapea stock_regime / availability_regime a vocabulario Schema.org sin inventar precios.
 * @param {any} sku
 * @param {any} [atomicPart]
 * @returns {string}
 */
function resolveSchemaAvailability(sku, atomicPart = null) {
  const regime = String(
    atomicPart?.availability_regime ||
    sku?.availability_regime ||
    sku?.stock_regime ||
    ''
  ).toLowerCase();
  if (regime === 'ingenieria_proyecto' || regime === 'bajo_proyecto' || regime === 'fabricacion_programada') {
    return 'https://schema.org/PreOrder';
  }
  return 'https://schema.org/OnlineOnly';
}

/**
 * Genera nodo JSON-LD @type: "Product" con mpn/sku/peso/aleacion y disponibilidad B2B honesta.
 * No expone Offer.price numerico para respetar la membrana RFQ B2B.
 * @param {{ sku?: any, atomicPart?: any, lang?: string, canonicalPath?: string, imagePath?: string }} params
 * @returns {Record<string, any>}
 */
export function buildProductSchemaNode({ sku, atomicPart = null, lang = 'es', canonicalPath = '/', imagePath = '' }) {
  const isEs = lang === 'es';
  const isAtomic = Boolean(atomicPart && (atomicPart.part_number || atomicPart.code));
  const code = isAtomic
    ? String(atomicPart.part_number || atomicPart.code).toUpperCase()
    : String(sku?.atomic_codes?.[0] || sku?.id || 'SMAT').toUpperCase();
  const baseName = isAtomic
    ? `${code} — ${isEs ? (atomicPart.name_es || atomicPart.es_label) : (atomicPart.name_en || atomicPart.en_label || atomicPart.name_es || atomicPart.es_label)}`
    : String(isEs ? sku?.title_es : (sku?.title_en || sku?.title_es));
  const description = isAtomic
    ? String((isEs ? (atomicPart.summary_es || atomicPart.notes_es) : (atomicPart.summary_en || atomicPart.notes_es)) || (isEs ? sku?.summary_es : sku?.summary_en) || '')
    : String((isEs ? sku?.summary_es : (sku?.summary_en || sku?.summary_es)) || '');
  const material = isAtomic
    ? String((isEs ? atomicPart.metallurgy_es : atomicPart.metallurgy_en) || atomicPart.metallurgy || atomicPart.material_code || '')
    : String((isEs ? sku?.hardness_spec : (sku?.hardness_spec_en || sku?.hardness_spec)) || sku?.default_material || '');
  const hardness = isAtomic
    ?String((isEs ? atomicPart.hardness : (atomicPart.hardness_en || atomicPart.hardness)) || (isEs ? sku?.hardness_spec : (sku?.hardness_spec_en || sku?.hardness_spec)) || '')
    : String((isEs ? sku?.hardness_spec : (sku?.hardness_spec_en || sku?.hardness_spec)) || '');
  const massKg = Number(isAtomic && atomicPart.weight_kg ? atomicPart.weight_kg : sku?.mass_kg);
  const absImage = toAbsoluteAssetUrl(
    imagePath || (isAtomic ? atomicPart.photo_webp : sku?.photo_webp) || '/images/og-card.jpg'
  );
  const absUrl = `${SITE_URL}${canonicalPath}`;

  /** @type {Record<string, any>} */
  const node = {
    '@type': 'Product',
    '@id': `${absUrl}#product`,
    name: baseName,
    description,
    sku: isAtomic ? code : String(sku?.id || code),
    mpn: code,
    image: absImage,
    url: absUrl,
    brand: {
      '@type': 'Brand',
      name: 'SMAT Minerals',
    },
    manufacturer: {
      '@id': `${SITE_URL}/#organization`,
    },
    offers: {
      '@type': 'Offer',
      url: absUrl,
      availability: resolveSchemaAvailability(sku, atomicPart),
      areaServed: {
        '@type': 'Country',
        name: 'Mexico',
      },
      seller: {
        '@id': `${SITE_URL}/#organization`,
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
  if (hardness) {
    node.additionalProperty = [
      {
        '@type': 'PropertyValue',
        name: isEs ? 'Dureza / Norma' : 'Hardness / Standard',
        value: hardness,
      },
    ];
  }
  return node;
}

/**
 * Construye <title> optimizado para busquedas mineras en Mexico/Durango (sin duplicar marca ni "Compra Rapida").
 * @param {{ title?: string, code?: string, lang?: string }} params
 * @returns {string}
 */
export function buildProductSeoTitle({ title, code = '', lang = 'es' }) {
  const cleanTitle = String(title || '').trim();
  const cleanCode = String(code || '').trim().toUpperCase();
  if (lang === 'en') {
    const prefix = cleanCode && !cleanTitle.toUpperCase().includes(cleanCode) ? `${cleanCode} — ${cleanTitle}` : cleanTitle;
    return `${prefix} | Durango Engineering & Mexico Supply — SMAT Minerals`;
  }
  const prefix = cleanCode && !cleanTitle.toUpperCase().includes(cleanCode) ? `${cleanCode} — ${cleanTitle}` : cleanTitle;
  return `${prefix} en México — Ingeniería SMAT Durango | SMAT Minerals`;
}

/**
 * Genera nodo JSON-LD @type: "TechArticle" para las 4 guias tecnicas por distrito minero.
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
