// @ts-check
/**
 * catalogIndexSlim.js
 * ---------------------------------------------------------------------------
 * Índice ligero (< 25 KB) para búsquedas y escaparate Home/Catálogo
 * sin acoplar narrativa pesada de ficha PDP.
 */

import { getQuickProductsCatalog, mapSkuToAreaBucket } from './quickProductsCatalog.js';

/**
 * Construye índice plano de búsqueda e identidad mínima por SKU.
 * @returns {Array<{ id: string; slugEs: string; slugEn: string; titleEs: string; titleEn: string; bucket: string; vertical: string; massKg: number | null; photoWebp: string }>}
 */
export function buildCatalogSlimIndex() {
  return getQuickProductsCatalog().map((sku) => ({
    id: String(sku.id || '').trim().toUpperCase(),
    slugEs: String(sku.slug_es || ''),
    slugEn: String(sku.slug_en || sku.slug_es || ''),
    titleEs: String(sku.short_title_es || sku.title_es || sku.id || ''),
    titleEn: String(sku.short_title_en || sku.title_en || sku.id || ''),
    bucket: mapSkuToAreaBucket(sku),
    vertical: String(sku.vertical || 'bombeo'),
    massKg: typeof sku.mass_kg === 'number' ? sku.mass_kg : null,
    photoWebp: String(sku.photo_webp || `/images/productos/${sku.slug_es}.webp`),
  }));
}

/**
 * Resuelve un subconjunto de entradas ligeras para escaparates por lista de IDs.
 * @param {readonly string[]} skuIds
 */
export function resolveSlimCatalogSubset(skuIds = []) {
  const full = getQuickProductsCatalog();
  const byId = new Map(full.map((s) => [String(s.id || '').trim().toUpperCase(), s]));
  return (Array.isArray(skuIds) ? skuIds : [])
    .map((id) => byId.get(String(id || '').trim().toUpperCase()))
    .filter(Boolean);
}
