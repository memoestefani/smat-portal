/**
 * catalogFacetedViewModel.js
 * ---------------------------------------------------------------------------
 * ViewModel puro de preparación SSR para `CatalogFacetedIsland.astro`
 * y `PumpingParametricTable.astro` (`SLICE-V52-03`).
 * Proyecta únicamente las propiedades consumidas en UI (`INV-ERG-26` = 0).
 */

import {
  getQuickProductsByAvenue,
  verifyCatalogReferentialIntegrity,
  verifyDiagramSurjectivity,
} from './quickProductsCatalog.js';
import { PIPE_SERIES_DIAMETER_MM } from './slurryEngine.js';

/**
 * Construye el modelo de vista proyectado para el catálogo facetado bilingüe.
 * @param {{ rolesData?: any, locale?: 'es'|'en' }} [_options]
 */
export function buildCatalogFacetedViewModel(_options = {}) {
  const quickByAvenue = getQuickProductsByAvenue();
  const catalogIntegrity = verifyCatalogReferentialIntegrity();
  const diagramSurjectivity = verifyDiagramSurjectivity();
  const totalCatalogSkusCount = Object.values(quickByAvenue).reduce(
    (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
    0
  );

  const seriesRows = [
    {
      key: '1.5x1',
      label: '1.5x1"',
      dimsEs: `1.5" (${PIPE_SERIES_DIAMETER_MM['1.5x1']} mm) × 1" (25 mm)`,
      dimsEn: `1.5" (${PIPE_SERIES_DIAMETER_MM['1.5x1']} mm) × 1" (25 mm)`,
      flow: '7 – 28 m³/h',
      head: '8 – 35 m',
      topSize: '14 mm',
      power: '5 – 15 HP (3.7-11 kW)',
      materialsEs: 'Alto Cromo (>650 HB) / Hule / Poliuretano / SiC',
      materialsEn: 'High Chrome (>650 HB) / Rubber / Polyurethane / SiC',
      appEs: 'Muestreo metalúrgico, plantas piloto y rebose de espuma.',
      appEn: 'Metallurgical sampling, pilot plants, and froth overflow.',
    },
    {
      key: '2x1.5',
      label: '2x1.5"',
      dimsEs: `2" (${PIPE_SERIES_DIAMETER_MM['2x1.5']} mm) × 1.5" (40 mm)`,
      dimsEn: `2" (${PIPE_SERIES_DIAMETER_MM['2x1.5']} mm) × 1.5" (40 mm)`,
      flow: '15 – 55 m³/h',
      head: '10 – 40 m',
      topSize: '19 mm',
      power: '10 – 20 HP (7.5-15 kW)',
      materialsEs: 'Alto Cromo (>650 HB) / Hule / Poliuretano / SiC',
      materialsEn: 'High Chrome (>650 HB) / Rubber / Polyurethane / SiC',
      appEs: 'Dosificación de lechada de cal, reactivos y limpieza cleaner.',
      appEn: 'Milk-of-lime dosing, reagents, and cleaner circuit duty.',
    },
    {
      key: '3x2',
      label: '3x2"',
      dimsEs: `3" (${PIPE_SERIES_DIAMETER_MM['3x2']} mm) × 2" (50 mm)`,
      dimsEn: `3" (${PIPE_SERIES_DIAMETER_MM['3x2']} mm) × 2" (50 mm)`,
      flow: '25 – 105 m³/h',
      head: '12 – 45 m',
      topSize: '22 mm',
      power: '15 – 30 HP (11-22 kW)',
      materialsEs: 'Alto Cromo (>650 HB) / Hule / Poliuretano / SiC',
      materialsEn: 'High Chrome (>650 HB) / Rubber / Polyurethane / SiC',
      appEs: 'Transferencia de concentrados finales y sumideros de piso.',
      appEn: 'Final concentrate transfer and plant floor sump service.',
    },
    {
      key: '4x3',
      label: '4x3"',
      dimsEs: `4" (${PIPE_SERIES_DIAMETER_MM['4x3']} mm) × 3" (75 mm)`,
      dimsEn: `4" (${PIPE_SERIES_DIAMETER_MM['4x3']} mm) × 3" (75 mm)`,
      flow: '50 – 180 m³/h',
      head: '10 – 45 m',
      topSize: '28 mm',
      power: '30 – 50 HP (22-37 kW)',
      materialsEs: 'Alto Cromo (>650 HB) / Hule / Poliuretano / SiC',
      materialsEn: 'High Chrome (>650 HB) / Rubber / Polyurethane / SiC',
      appEs: 'Alimentación a celdas, sumideros y circuitos de finos.',
      appEn: 'Flotation cell feed, sumps, and fine slurry circuits.',
    },
    {
      key: '6x4',
      label: '6x4"',
      highlight: true,
      dimsEs: `6" (${PIPE_SERIES_DIAMETER_MM['6x4']} mm) × 4" (100 mm)`,
      dimsEn: `6" (${PIPE_SERIES_DIAMETER_MM['6x4']} mm) × 4" (100 mm)`,
      flow: '150 – 450 m³/h',
      head: '15 – 60 m',
      topSize: '45 mm',
      power: '50 – 100 HP (37-75 kW)',
      materialsEs: 'Alto Cromo (>650 HB) / Hule / Poliuretano / SiC',
      materialsEn: 'High Chrome (>650 HB) / Rubber / Polyurethane / SiC',
      appEs: 'Descarga de molinos SAG a batería de hidrociclones.',
      appEn: 'SAG and ball mill discharge to hydrocyclone cluster.',
    },
    {
      key: '8x6',
      label: '8x6"',
      dimsEs: `8" (${PIPE_SERIES_DIAMETER_MM['8x6']} mm) × 6" (150 mm)`,
      dimsEn: `8" (${PIPE_SERIES_DIAMETER_MM['8x6']} mm) × 6" (150 mm)`,
      flow: '350 – 900 m³/h',
      head: '20 – 70 m',
      topSize: '63 mm',
      power: '100 – 200 HP (75-150 kW)',
      materialsEs: 'Alto Cromo (>650 HB) / Hule / SiC',
      materialsEn: 'High Chrome (>650 HB) / Rubber / SiC',
      appEs: 'Molienda primaria y bombeo de jales espesados.',
      appEn: 'Primary grinding circuit and thickened tailings transfer.',
    },
    {
      key: '10x8',
      label: '10x8"',
      dimsEs: `10" (${PIPE_SERIES_DIAMETER_MM['10x8']} mm) × 8" (200 mm)`,
      dimsEn: `10" (${PIPE_SERIES_DIAMETER_MM['10x8']} mm) × 8" (200 mm)`,
      flow: '700 – 1,200 m³/h',
      head: '25 – 80 m',
      topSize: '86 mm',
      power: '150 – 250 HP (110-185 kW)',
      materialsEs: 'Alto Cromo (>650 HB) / Hule / SiC',
      materialsEn: 'High Chrome (>650 HB) / Rubber / SiC',
      appEs: 'Gran caudal de relaves y concentradoras >1,500 t/d.',
      appEn: 'High-volume tailings duty and concentrators >1,500 t/d.',
    },
    {
      key: '12x10',
      label: '12x10"',
      dimsEs: `12" (${PIPE_SERIES_DIAMETER_MM['12x10']} mm) × 10" (250 mm)`,
      dimsEn: `12" (${PIPE_SERIES_DIAMETER_MM['12x10']} mm) × 10" (250 mm)`,
      flow: '1,100 – 2,200 m³/h',
      head: '25 – 85 m',
      topSize: '95 mm',
      power: '250 – 450 HP (185-335 kW)',
      materialsEs: 'Alto Cromo (>650 HB) / Hule / SiC',
      materialsEn: 'High Chrome (>650 HB) / Rubber / SiC',
      appEs: 'Alimentación primaria a hidrociclones y descarga de molinos SAG.',
      appEn: 'Primary hydrocyclone cluster feed and SAG mill discharge.',
    },
    {
      key: '14x12',
      label: '14x12"',
      dimsEs: `14" (${PIPE_SERIES_DIAMETER_MM['14x12']} mm) × 12" (300 mm)`,
      dimsEn: `14" (${PIPE_SERIES_DIAMETER_MM['14x12']} mm) × 12" (300 mm)`,
      flow: '1,600 – 3,400 m³/h',
      head: '25 – 90 m',
      topSize: '110 mm',
      power: '400 – 650 HP (300-485 kW)',
      materialsEs: 'Alto Cromo (>650 HB) / Hule / SiC',
      materialsEn: 'High Chrome (>650 HB) / Rubber / SiC',
      appEs: 'Mega-concentradoras y conducción principal de relaves espesados.',
      appEn: 'Large-scale concentrators and main thickened tailings pipelines.',
    },
  ];

  return {
    quickByAvenue,
    catalogIntegrity,
    diagramSurjectivity,
    totalCatalogSkusCount,
    seriesRows,
  };
}

export const CATALOG_PAGE_SIZE = 36;

export const CATALOG_SUPPLY_CLASS_FILTERS = Object.freeze([
  { id: 'all', es: 'Clase: Todas', en: 'Class: All' },
  { id: 'wear_spare', es: 'Refacciones de Desgaste', en: 'Wear Spares' },
  { id: 'lab_instrument', es: 'Equipos de Laboratorio', en: 'Lab Instruments' },
  { id: 'capital_equipment', es: 'Equipos Bajo Plano', en: 'Made-to-Order Equipment' },
]);

/**
 * Empareja filtro rápido `?clase=` / `supply_class` contra la clasificación del SKU.
 * @param {string} [skuSupplyClass]
 * @param {string} [selectedSupplyClass]
 */
export function matchesCatalogSupplyClassFilter(skuSupplyClass = 'wear_spare', selectedSupplyClass = 'all') {
  const q = String(selectedSupplyClass || 'all').trim().toLowerCase();
  if (!q || q === 'all') return true;
  return String(skuSupplyClass || 'wear_spare').trim().toLowerCase() === q;
}

export const CATALOG_MATERIAL_FILTERS = Object.freeze([
  { id: 'all', es: 'Material: Todos', en: 'Material: All' },
  { id: 'A05', es: 'Alto Cromo Cr27% (A05)', en: 'High Chrome 27% Cr (A05)' },
  { id: 'R55', es: 'Hule Natural (R55)', en: 'Natural Rubber (R55)' },
  { id: 'U01', es: 'Poliuretano (U01/PU)', en: 'Polyurethane (U01/PU)' },
  { id: 'SiC', es: 'Carburo de Silicio (SiC)', en: 'Silicon Carbide (SiC)' },
  { id: 'PP', es: 'Polipropileno / Filtro (PP)', en: 'Polypropylene / Filter (PP)' },
]);

export const CATALOG_SERIES_FILTERS = Object.freeze([
  { id: 'all', es: 'Serie: Todas', en: 'Frame / Size: All' },
  { id: '3x2', es: 'Serie 3x2"', en: 'Frame 3x2"' },
  { id: '4x3', es: 'Serie 4x3"', en: 'Frame 4x3"' },
  { id: '6x4', es: 'Serie 6x4"', en: 'Frame 6x4"' },
  { id: '8x6', es: 'Serie 8x6"', en: 'Frame 8x6"' },
  { id: '10x8', es: 'Serie 10x8"', en: 'Frame 10x8"' },
  { id: 'D6-D20', es: 'Hidrociclones D6–D20', en: 'Hydrocyclones D6–D20' },
  { id: '50-300ft', es: 'Flotación 50–300 ft³', en: 'Flotation 50–300 ft³' },
  { id: '800-1500mm', es: 'Placas 800–1500 mm', en: 'Plates 800–1500 mm' },
]);

/**
 * Empareja filtro rápido `?serie=` contra las tallas/series declaradas por el SKU.
 * @param {string | string[]} [seriesRaw]
 * @param {string} [selectedSeries]
 * @param {string} [searchBlob]
 */
export function matchesCatalogSeriesFilter(seriesRaw = '', selectedSeries = 'all', searchBlob = '') {
  const q = String(selectedSeries || 'all').trim().toLowerCase();
  if (!q || q === 'all') return true;
  const hay = [
    Array.isArray(seriesRaw) ? seriesRaw.join(' ') : String(seriesRaw || ''),
    String(searchBlob || ''),
  ].join(' ').toLowerCase();
  if (q === 'd6-d20') return /\bd(6|10|15|20)\b|d6|d20|hidrociclon|hydrocyclone/.test(hay);
  if (q === '50-300ft') return /50ft|100ft|200ft|300ft|flot|flotation|#18/.test(hay);
  if (q === '800-1500mm') return /\b(800|1000|1200|1500)\b|16bar|prensa|filter/.test(hay);
  return hay.includes(q);
}

/**
 * Pure material facet matcher matching catalog SKU materials (normalizes PU/U01 aliases).
 * @param {string | string[]} [materialsRaw]
 * @param {string} [selectedMaterial]
 */
export function matchesCatalogMaterialFilter(materialsRaw = '', selectedMaterial = 'all') {
  const mat = String(selectedMaterial || 'all').trim().toUpperCase();
  if (!mat || mat === 'ALL') return true;
  const list = Array.isArray(materialsRaw)
    ? materialsRaw.map((m) => String(m || '').trim().toUpperCase())
    : String(materialsRaw || '').split(',').map((m) => m.trim().toUpperCase()).filter(Boolean);
  if (mat === 'U01') return list.some((m) => m === 'U01' || m === 'PU' || m.includes('URETANO'));
  if (mat === 'PP') return list.some((m) => m === 'PP' || m === 'PVDF' || m === 'PP_R');
  return list.some((m) => m === mat || m.includes(mat));
}

/**
 * Bimodal pagination: open Gestalt grid when `totalItems <= pageSize` (default 36),
 * deterministic slice window when `totalItems > pageSize`.
 * @param {{ totalItems?: number, page?: number, pageSize?: number }} [opts]
 */
export function computeCatalogBimodalPagination({ totalItems = 0, page = 1, pageSize = CATALOG_PAGE_SIZE } = {}) {
  const safeTotal = Math.max(0, Math.floor(Number(totalItems) || 0));
  const safeSize = Math.max(1, Math.floor(Number(pageSize) || CATALOG_PAGE_SIZE));
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeSize));
  const currentPage = Math.max(1, Math.min(totalPages, Math.floor(Number(page) || 1)));
  const isPaginated = safeTotal > safeSize;
  const startIndex = isPaginated ? (currentPage - 1) * safeSize : 0;
  const endIndex = isPaginated ? Math.min(safeTotal, currentPage * safeSize) : safeTotal;
  return {
    totalItems: safeTotal,
    pageSize: safeSize,
    totalPages,
    currentPage,
    isPaginated,
    startIndex,
    endIndex,
    hasNext: currentPage < totalPages,
    hasPrev: currentPage > 1,
  };
}

/**
 * Builds canonical catalog URL search string omitting default values (`all`, `''`, `relevance`, `page <= 1`).
 * @param {{ area?: string, q?: string, avail?: string, material?: string, serie?: string, supplyClass?: string, sort?: string, page?: number }} [params]
 * @returns {string}
 */
export function buildCanonicalCatalogQuery({ vertical = '', area = 'all', q = '', avail = 'all', material = 'all', serie = 'all', supplyClass = 'all', sort = 'relevance', page = 1 } = {}) {
  const sp = new URLSearchParams();
  const cleanArea = String(vertical || area || 'all').trim().toLowerCase();
  const cleanQ = String(q || '').trim();
  const cleanAvail = String(avail || 'all').trim().toLowerCase();
  const cleanMaterial = String(material || 'all').trim();
  const cleanSerie = String(serie || 'all').trim();
  const cleanSupply = String(supplyClass || 'all').trim().toLowerCase();
  const cleanSort = String(sort || 'relevance').trim().toLowerCase();
  const cleanPage = Math.max(1, Math.floor(Number(page) || 1));

  if (cleanArea && cleanArea !== 'all') sp.set('vertical', cleanArea);
  if (cleanQ) sp.set('q', cleanQ);
  if (cleanAvail && cleanAvail !== 'all') sp.set('disponibilidad', cleanAvail);
  if (cleanMaterial && cleanMaterial.toLowerCase() !== 'all') sp.set('material', cleanMaterial);
  if (cleanSerie && cleanSerie.toLowerCase() !== 'all') sp.set('serie', cleanSerie);
  if (cleanSupply && cleanSupply !== 'all') sp.set('clase', cleanSupply);
  if (cleanSort && cleanSort !== 'relevance') sp.set('orden', cleanSort);
  if (cleanPage > 1) sp.set('pagina', String(cleanPage));
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}
