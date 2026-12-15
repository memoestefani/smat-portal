/**
 * emergencySpareHelper.js — Modulo puro LCOM4=1 para Manual de Paro de Emergencia (D-VIS-08).
 * Resuelve piezas companeras de cambio obligado y tiempos de despacho terrestre desde Durango.
 */

export const DURANGO_FREIGHT_CORRIDORS = Object.freeze([
  {
    id: 'durango-laguna',
    corridorEs: 'Durango, Laguna y Sierra (San Dimas, Guanaceví, Ciénega, Velardeña)',
    corridorEn: 'Durango, Laguna & Sierra (San Dimas, Guanaceví, Ciénega, Velardeña)',
    transitEs: 'Flete terrestre regional (plazo en cotización)',
    transitEn: 'Regional overland freight (lead time per quote)',
    carrierModeEs: 'Entrega directa / rabón / flete local',
    carrierModeEn: 'Direct yard pickup / local carrier',
  },
  {
    id: 'zacatecas',
    corridorEs: 'Zacatecas (Fresnillo, Sombrerete, Mazapil, Concepción del Oro)',
    corridorEn: 'Zacatecas (Fresnillo, Sombrerete, Mazapil, Concepción del Oro)',
    transitEs: 'Carretera 45 terrestre (plazo en cotización)',
    transitEn: 'Highway 45 overland (lead time per quote)',
    carrierModeEs: 'Consolidado diario / torton',
    carrierModeEn: 'Daily consolidated / flatbed',
  },
  {
    id: 'chihuahua',
    corridorEs: 'Chihuahua (Parral, Santa Bárbara, San Julián, Madera)',
    corridorEn: 'Chihuahua (Parral, Santa Bárbara, San Julián, Madera)',
    transitEs: '24–36 h',
    transitEn: '24–36 h',
    carrierModeEs: 'Consolidado terrestre / plataforma',
    carrierModeEn: 'Overland freight / flatbed',
  },
  {
    id: 'sonora-sinaloa',
    corridorEs: 'Sonora y Sinaloa (Cananea, Nacozari, Caborca, Cosalá, Rosario)',
    corridorEn: 'Sonora & Sinaloa (Cananea, Nacozari, Caborca, Cosalá, Rosario)',
    transitEs: '36–48 h',
    transitEn: '36–48 h',
    carrierModeEs: 'Paquetería pesada / carga consolidada',
    carrierModeEn: 'Heavy freight / LTL corridor',
  },
  {
    id: 'centro-sur',
    corridorEs: 'Coahuila, SLP, Guanajuato, Hidalgo, Guerrero y Baja California',
    corridorEn: 'Coahuila, SLP, Guanajuato, Hidalgo, Guerrero & Baja California',
    transitEs: '48–72 h',
    transitEn: '48–72 h',
    carrierModeEs: 'Carga consolidada nacional / CFDI 4.0',
    carrierModeEn: 'National LTL freight / CFDI 4.0',
  },
]);

const SKU_COMPANION_CODES = Object.freeze({
  'SMAT-PUMP-IMP-AH': ['E4083', 'D075C21', 'EAM028', 'E4132'],
  'SMAT-PUMP-WETKIT-554': ['D075C21', 'D4029', 'D4028', 'DAM005'],
  'SMAT-PUMP-LINERS-AH': ['E4147', 'E4083', 'D4018', 'E4018'],
  'SMAT-PUMP-EXPELLER-KIT': ['D075C21', 'E4075', 'D4028', 'D4029'],
  'SMAT-PUMP-BRG-005M': ['D075C21', 'E4075', 'DAM028', 'EAM028'],
  'SMAT-COUPLED-PUMP-CYC': ['E4147', 'E4083', 'D075C21', 'DAM005'],
});

/**
 * Devuelve hasta 4 refacciones companeras deduplicadas con enlace limpio al catalogo por codigo.
 * @param {{ sku?: any, atomicPart?: any, allAtomicParts?: any[], lang?: string }} params
 * @returns {Array<{ partNumber: string, name: string, frame: string, availabilityRegime: string, href: string }>}
 */
function getCompanionSparesForItem({ sku, atomicPart = null, allAtomicParts = [], lang = 'es' }) {
  const isEs = lang === 'es';
  const partMap = new Map(
    (Array.isArray(allAtomicParts) ? allAtomicParts : []).map((p) => [
      String(p.part_number || p.code || '').toUpperCase(),
      p,
    ])
  );
  const currentCode = atomicPart ? String(atomicPart.part_number || atomicPart.code || '').toUpperCase() : '';
  const candidateCodes = Array.isArray(atomicPart?.companion_codes) && atomicPart.companion_codes.length > 0
    ? atomicPart.companion_codes
    : SKU_COMPANION_CODES[String(sku?.id || '')] || [];

  const resolved = [];
  const seen = new Set([currentCode]);
  for (const rawCode of candidateCodes) {
    const upper = String(rawCode || '').toUpperCase();
    if (!upper || seen.has(upper)) continue;
    const target = partMap.get(upper);
    if (!target) continue;
    seen.add(upper);
    const slugCode = String(target.code || upper).toLowerCase();
    resolved.push({
      partNumber: String(target.part_number || upper),
      name: isEs ? target.name_es : (target.name_en || target.name_es),
      frame: target.frame || sku?.series || '6x4',
      availabilityRegime: target.availability_regime || 'stock_durango',
      href: isEs ? `/catalogo/${slugCode}/` : `/en/catalog/${slugCode}/`,
    });
    if (resolved.length >= 4) break;
  }
  return resolved;
}
