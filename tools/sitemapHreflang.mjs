// @ts-check
/**
 * sitemapHreflang.mjs
 * ---------------------------------------------------------------------------
 * Diccionario determinista de pares simetricos ES-MX <-> EN-US + x-default
 * para el hook `serialize()` de @astrojs/sitemap en `astro.config.mjs`.
 * Reside en `tools/` para mantener `src/scripts/` exclusivo de runtime UI/SEO
 * consumido dentro de `src/` (Gate 8).
 */

const SITE_URL = 'https://smatminerals.com';

export const STATIC_ES_EN_ROUTE_PAIRS = Object.freeze([
  ['/', '/en/'],
  ['/catalogo/', '/en/catalog/'],
  ['/bombeo/', '/en/pumping/'],
  ['/flotacion/', '/en/flotation/'],
  ['/filtracion/', '/en/filtration/'],
  ['/clasificacion/', '/en/classification/'],
  ['/cumplimiento/', '/en/compliance/'],
  ['/control-de-procesos/', '/en/process-control/'],
  ['/diagnostico/', '/en/diagnostics/'],
  ['/garantia/', '/en/warranty/'],
  ['/nosotros/', '/en/about/'],
  ['/contacto/', '/en/contact/'],
  ['/aviso/', '/en/privacy/'],
  ['/cobertura/', '/en/coverage/'],
]);

/**
 * Normaliza cualquier URL o ruta al formato canonico con diagonal final.
 * @param {string} rawUrl
 * @returns {string}
 */
function normalizeUrlPath(rawUrl) {
  let pathname = String(rawUrl || '/').trim();
  if (/^https?:\/\//i.test(pathname)) {
    pathname = new URL(pathname).pathname;
  }
  if (!pathname.startsWith('/')) pathname = `/${pathname}`;
  if (!pathname.endsWith('/')) pathname = `${pathname}/`;
  return pathname;
}

/**
 * Construye diccionario completo urlPath -> links[{lang, url}] para astro.config.mjs serialize().
 * @param {{ catalogSkus?: any[], atomicParts?: any[], guides?: any[] }} [params]
 * @returns {Map<string, Array<{ lang: string, url: string }>>}
 */
export function buildSitemapHreflangMap({ catalogSkus = [], atomicParts = [], guides = [] } = {}) {
  const pairLookup = new Map();

  /**
   * @param {string} esPath
   * @param {string} enPath
   */
  const registerPair = (esPath, enPath) => {
    const cleanEs = normalizeUrlPath(esPath);
    const cleanEn = normalizeUrlPath(enPath);
    const links = [
      { lang: 'es-MX', url: `${SITE_URL}${cleanEs}` },
      { lang: 'en-US', url: `${SITE_URL}${cleanEn}` },
      { lang: 'x-default', url: `${SITE_URL}${cleanEs}` },
    ];
    pairLookup.set(cleanEs, links);
    pairLookup.set(cleanEn, links);
  };

  for (const [esPath, enPath] of STATIC_ES_EN_ROUTE_PAIRS) {
    registerPair(esPath, enPath);
  }
  for (const sku of catalogSkus) {
    if (sku?.slug_es && sku?.slug_en) {
      registerPair(`/productos/${sku.slug_es}/`, `/en/products/${sku.slug_en}/`);
    }
  }
  for (const part of atomicParts) {
    const code = String(part?.code || part?.part_number || '').trim().toLowerCase();
    if (code) {
      registerPair(`/catalogo/${code}/`, `/en/catalog/${code}/`);
    }
  }
  for (const g of guides) {
    if (g?.slug_es && g?.slug_en) {
      registerPair(`/guias/${g.slug_es}/`, `/en/guides/${g.slug_en}/`);
    }
  }
  return pairLookup;
}

/**
 * Resuelve arreglo hreflang para una URL del sitemap.
 * @param {string} rawUrl
 * @param {Map<string, Array<{ lang: string, url: string }>>} pairLookup
 * @returns {Array<{ lang: string, url: string }> | undefined}
 */
export function resolveSitemapHreflangLinks(rawUrl, pairLookup) {
  if (!pairLookup) return undefined;
  const pathname = normalizeUrlPath(rawUrl);
  return pairLookup.get(pathname);
}
