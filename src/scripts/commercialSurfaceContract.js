// @ts-check
/**
 * commercialSurfaceContract.js
 * ---------------------------------------------------------------------------
 * Taxonomía Comercial Canónica Única de 5 Áreas de Planta (`SLICE-V31-B01`, LCOM4 = 1),
 * etiquetas de requisición/carrito y contrato SSOT de superficie (`D12-V31`).
 * Extraído por costura limpia desde `i18nDomainLabels.js`.
 */

export const SMAT_PLANT_AREAS_CANONICAL = Object.freeze([
  Object.freeze({
    key: 'bombeo',
    slugEs: '/catalogo/?vertical=bombeo',
    slugEn: '/en/catalog/?vertical=bombeo',
    stationEs: '/bombeo/',
    stationEn: '/en/pumping/',
    labelEs: 'Bombas para Lodos',
    labelEn: 'Slurry Pumps',
    chipEs: 'Bombas para Lodos',
    chipEn: 'Slurry Pumps',
  }),
  Object.freeze({
    key: 'clasificacion',
    slugEs: '/catalogo/?vertical=clasificacion',
    slugEn: '/en/catalog/?vertical=clasificacion',
    stationEs: '/clasificacion/',
    stationEn: '/en/classification/',
    labelEs: 'Conminución y Clasificación',
    labelEn: 'Comminution & Classification',
    chipEs: 'Conminución y Ciclones',
    chipEn: 'Comminution & Cyclones',
  }),
  Object.freeze({
    key: 'flotacion',
    slugEs: '/catalogo/?vertical=flotacion',
    slugEn: '/en/catalog/?vertical=flotacion',
    stationEs: '/flotacion/',
    stationEn: '/en/flotation/',
    labelEs: 'Flotación',
    labelEn: 'Flotation',
    chipEs: 'Flotación',
    chipEn: 'Flotation',
  }),
  Object.freeze({
    key: 'filtracion',
    slugEs: '/catalogo/?vertical=filtracion',
    slugEn: '/en/catalog/?vertical=filtracion',
    stationEs: '/filtracion/',
    stationEn: '/en/filtration/',
    labelEs: 'Filtración',
    labelEn: 'Filtration',
    chipEs: 'Filtración',
    chipEn: 'Filtration',
  }),
  Object.freeze({
    key: 'control',
    slugEs: '/catalogo/?vertical=control',
    slugEn: '/en/catalog/?vertical=control',
    stationEs: '/control-de-procesos/',
    stationEn: '/en/process-control/',
    labelEs: 'Control y Laboratorio',
    labelEn: 'Process Control & Lab',
    chipEs: 'Control y Laboratorio',
    chipEn: 'Process Control & Lab',
  }),
]);

/**
 * @param {string} [areaKey='bombeo']
 * @param {'es'|'en'} [lang='es']
 * @param {boolean} [shortChip=false]
 * @returns {string}
 */
export function getCanonicalPlantAreaLabel(areaKey = 'bombeo', lang = 'es', shortChip = false) {
  const k = String(areaKey || 'bombeo').trim().toLowerCase();
  const isEn = String(lang).toLowerCase() === 'en';
  /** @type {any} */
  const hit = SMAT_PLANT_AREAS_CANONICAL.find((a) => a.key === k) || SMAT_PLANT_AREAS_CANONICAL[0];
  if (shortChip) return isEn ? (hit.chipEn || hit.labelEn) : (hit.chipEs || hit.labelEs);
  return isEn ? hit.labelEn : hit.labelEs;
}

export const SMAT_CART_LABELS = Object.freeze({
  es: Object.freeze({
    noun: 'Requisición',
    headerLabel: 'Tu Requisición',
    drawerTitle: 'Tu Requisición',
    addCta: '+ Agregar a Requisición',
    addShort: '+ Requisición',
    pasteExcelLabel: 'Pegar lista Excel / SAP',
    emptyTitle: 'Partidas en Tu Requisición',
    emptyPrompt: 'Tu Requisición está vacía. Agrega refacciones desde el catálogo.',
  }),
  en: Object.freeze({
    noun: 'Requisition',
    headerLabel: 'Your Requisition',
    drawerTitle: 'Your Requisition',
    addCta: '+ Add to Requisition',
    addShort: '+ Requisition',
    pasteExcelLabel: 'Paste Excel / SAP list',
    emptyTitle: 'Items in Your Requisition',
    emptyPrompt: 'Your Requisition is empty. Add spares from the catalog.',
  }),
});

export const SURFACE_CONTRACT = Object.freeze({
  lanes: Object.freeze({
    catalog: Object.freeze({
      es: 'Catálogo',
      en: 'Catalog',
      hrefEs: '/catalogo/',
      hrefEn: '/en/catalog/',
    }),
    areas: Object.freeze({
      es: 'Áreas de Planta',
      en: 'Plant Areas',
    }),
  }),
  pasteList: Object.freeze({
    es: 'Pegar lista Excel / SAP',
    en: 'Paste Excel / SAP list',
    hrefEs: '/cotizar/?mode=lista#rfq',
    hrefEn: '/en/quote/?mode=list#rfq',
  }),
  phones: Object.freeze({
    whatsapp: Object.freeze({
      number: '(618) 367-0664',
      href: 'https://wa.me/526183670664',
      roleEs: 'WhatsApp Ventas Técnicas',
      roleEn: 'Technical Sales WhatsApp',
    }),
    switchboard: Object.freeze({
      number: '(618) 810-4408',
      href: 'tel:+526188104408',
      roleEs: 'Conmutador Almacén Durango',
      roleEn: 'Durango Warehouse Switchboard',
    }),
  }),
});

export const SUPPLY_CLASS_CANONICAL = Object.freeze([
  Object.freeze({
    key: 'wear_spare',
    es: 'Refacciones de Desgaste',
    en: 'Wear Spares',
  }),
  Object.freeze({
    key: 'lab_instrument',
    es: 'Instrumentos de Laboratorio',
    en: 'Lab Instruments',
  }),
  Object.freeze({
    key: 'capital_equipment',
    es: 'Equipos Bajo Plano',
    en: 'Made-to-Order Equipment',
  }),
]);

export const CANONICAL_FOUR_SURFACES = Object.freeze([
  Object.freeze({ id: 'catalog', pathEs: '/catalogo/', pathEn: '/en/catalog/' }),
  Object.freeze({ id: 'buybox', pathEs: '/productos/[slug]/', pathEn: '/en/products/[slug]/' }),
  Object.freeze({ id: 'assistants', pathEs: '/bombeo/', pathEn: '/en/pumping/' }),
  Object.freeze({ id: 'checkout', pathEs: '/cotizar/', pathEn: '/en/quote/' }),
]);

/**
 * @param {string} [supplyKey='wear_spare']
 * @param {'es'|'en'} [lang='es']
 */
export function getSupplyClassLabel(supplyKey = 'wear_spare', lang = 'es') {
  const k = String(supplyKey || 'wear_spare').trim().toLowerCase();
  const hit = SUPPLY_CLASS_CANONICAL.find((c) => c.key === k) || SUPPLY_CLASS_CANONICAL[0];
  return String(lang).toLowerCase() === 'en' ? hit.en : hit.es;
}
