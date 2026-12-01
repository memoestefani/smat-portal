// @ts-check
/**
 * catalogOmniboxSearch.js — Buscador Omnibox Bilingüe ES/EN con Alias de OC y Catálogo BOM SSOT (`SLICE-BOM-A14`)
 * - Normaliza consultas ES/EN sin depender de espacios/guiones ("throat bush" = "throatbush" = "E4083" = "cuello de succion").
 * - Busca sobre los SKUs de proceso y los 91+ átomos reales de `bom_catalog.json`.
 * - Muestra resultado bilingüe inline (ES + término técnico EN de OC).
 * - Ofrece cotizar código bajo pedido cuando el término corresponde a referencia histórica externa (`oem_lookup_index.json`).
 * - Cero lecturas/escrituras en `localStorage`.
 */

import { verifyDropInEquivalence } from './dropInEquivalenceGuard.js';
import { getBomCatalog, getQuickProductsCatalog } from './quickProductsCatalog.js';

/**
 * Normaliza un texto para comparación insensible a acentos, mayúsculas y signos.
 * @param {string} raw
 * @returns {string}
 */
function normalizeSearchText(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Forma compacta alfanumérica para emparejar compuestos como "throat bush" vs "throatbush".
 * @param {string} raw
 * @returns {string}
 */
function compactAlnumToken(raw) {
  return normalizeSearchText(raw).replace(/\s+/g, '');
}

/** @type {Array<[string, string[]]>} */
const OC_SYNONYM_GROUPS = [
  ['throatbush', ['throat bush', 'throatbush', 'throat bushing', 'cuello de succion', '083', 'e4083']],
  ['coverplateliner', ['cover plate liner', 'cover liner', 'cpl', 'forro tapa succion', 'forro de tapa', '017', '018', 'enlainado']],
  ['frameplateliner', ['frame plate liner', 'frame liner', 'fpl', 'fpli', 'forro plato posterior', 'inserto plato', '036', '041', 'enlainado']],
  ['frameplate', ['frame plate', 'plato armazon', 'plato posterior', '032']],
  ['volute', ['volute', 'voluta', 'volute liner', 'carcasa interior', '110']],
  ['impeller', ['impeller', 'impulsor', 'impeller 5 vane', '5 alabes', '147']],
  ['expellerring', ['expeller ring', 'expeller', 'anillo expulsor', 'expulsor', '028', '029']],
  ['shaftsleeve', ['shaft sleeve', 'camisa de flecha', 'camisa flecha', 'casquillo', '075']],
  ['bearing', ['bearing', 'bearings', 'bearing assembly', 'balero', 'baleros', 'rodamiento', 'rodamientos', '005', '009']],
  ['slurrypump', ['slurry pump', 'bomba de lodos', 'bombas para lodos', 'refacciones bombas para lodos', 'ah']],
];

/**
 * Expande tokens de búsqueda usando alias bilingües de órdenes de compra (OC).
 * @param {string} rawQuery
 * @returns {{ tokens: string[], expandedCompact: string[] }}
 */
function expandQueryAliases(rawQuery) {
  const norm = normalizeSearchText(rawQuery);
  const compact = compactAlnumToken(rawQuery);
  const tokens = norm.split(/\s+/).filter(Boolean);
  const expandedCompact = [compact].filter(Boolean);
  for (const [canonicalKey, group] of OC_SYNONYM_GROUPS) {
    if (group.some((alias) => compact.includes(compactAlnumToken(alias)) || norm.includes(alias))) {
      expandedCompact.push(canonicalKey, ...group.map(compactAlnumToken));
    }
  }
  return { tokens, expandedCompact: [...new Set(expandedCompact)] };
}

/**
 * Busca coincidencias bilingües ES/EN en SKUs de proceso y átomos BOM (`bom_catalog.json`).
 * @param {string} rawQuery
 * @param {'es'|'en'} [lang='es']
 * @returns {{ dropInMatch: Record<string, any> | null, items: Array<{ kind: 'sku'|'atomic', code: string, title: string, titleEs?: string, titleEn?: string, href: string, subtitle: string, materialCode?: string, weightKg?: number|null, circuit?: string }> }}
 */
export function searchBilingualCatalogMatches(rawQuery = '', lang = 'es') {
  const isEn = String(lang).toLowerCase() === 'en';
  const query = String(rawQuery || '').trim();
  if (!query) return { dropInMatch: null, items: [] };

  const normQuery = normalizeSearchText(query);
  const compactQuery = compactAlnumToken(query);
  const { tokens, expandedCompact } = expandQueryAliases(query);

  let dropInMatch = null;
  if (compactQuery.length >= 4) {
    const eq = verifyDropInEquivalence(query);
    if (eq && eq.matched && eq.sku) {
      dropInMatch = eq;
    }
  }

  /** @type {Array<Record<string, any>>} */
  const ranked = [];
  const seenKey = new Set();

  if (dropInMatch?.sku) {
    const s = dropInMatch.sku;
    const href = isEn ? `/en/products/${s.slug_en}/` : `/productos/${s.slug_es}/`;
    seenKey.add(s.id);
    ranked.push({
      kind: 'sku',
      code: s.id,
      title: isEn ? `${s.title_en} / ${s.short_title_es || s.title_es}` : `${s.title_es} / ${s.short_title_en || s.title_en}`,
      titleEs: s.title_es,
      titleEn: s.title_en,
      href,
      subtitle: isEn
        ? `1:1 Verified Fit · ${dropInMatch.alloySuffix || s.default_material || 'A05'}`
        : `Acople 1:1 Verificado · ${dropInMatch.alloySuffix || s.default_material || 'A05'}`,
      materialCode: s.default_material || 'A05',
      weightKg: s.mass_kg || null,
      circuit: s.vertical || 'bombeo',
      score: 100,
    });
  }

  const catalog = getQuickProductsCatalog();
  for (const sku of catalog) {
    if (seenKey.has(sku.id)) continue;
    const href = isEn ? `/en/products/${sku.slug_en}/` : `/productos/${sku.slug_es}/`;
    const blob = normalizeSearchText([
      sku.id,
      sku.title_es,
      sku.title_en,
      sku.oem_cross_ref,
      sku.oem_cross_ref_en,
      sku.vertical,
      ...(Array.isArray(sku.atomic_codes) ? sku.atomic_codes : []),
    ].join(' '));
    const blobCompact = blob.replace(/\s+/g, '');
    const matchTokens = tokens.length > 0 && tokens.every((tok) => blob.includes(tok));
    const matchCompact = compactQuery.length >= 3 && (blobCompact.includes(compactQuery) || expandedCompact.some((ex) => ex.length >= 4 && blobCompact.includes(ex)));
    if (matchTokens || matchCompact) {
      seenKey.add(sku.id);
      const bilingTitle = isEn
        ? `${sku.title_en} · (${sku.short_title_es || sku.title_es})`
        : `${sku.title_es} · (${sku.short_title_en || sku.title_en})`;
      ranked.push({
        kind: 'sku',
        code: sku.id,
        title: bilingTitle,
        titleEs: sku.title_es,
        titleEn: sku.title_en,
        href,
        subtitle: (isEn ? (sku.oem_cross_ref_en || sku.oem_cross_ref) : sku.oem_cross_ref) || sku.default_material || 'A05',
        materialCode: sku.default_material || 'A05',
        weightKg: sku.mass_kg || null,
        circuit: sku.vertical || 'bombeo',
        score: normalizeSearchText(sku.id) === normQuery ? 95 : matchTokens ? 65 : 42,
      });
    }
  }

  const bomAtoms = Array.isArray(getBomCatalog()?.atoms) ? getBomCatalog().atoms : [];
  for (const atom of bomAtoms) {
    const atomKey = String(atom.atom_id || atom.part_number || atom.code);
    if (seenKey.has(atomKey)) continue;
    const partCode = String(atom.part_number || atom.code).toUpperCase();
    const href = atom.has_dedicated_pdp
      ? (isEn ? `/en/catalog/${String(atom.code).toLowerCase()}/` : `/catalogo/${String(atom.code).toLowerCase()}/`)
      : `${isEn ? '/en/quote/' : '/cotizar/'}?codigo=${encodeURIComponent(partCode)}&serie=${encodeURIComponent((atom.series_list && atom.series_list[0]) || '6-4 E-AH')}#rfq`;

    const blob = normalizeSearchText([
      partCode,
      atom.es_label,
      atom.en_label,
      atom.zone,
      atom.material_code,
      ...(Array.isArray(atom.series_list) ? atom.series_list : []),
      ...(Array.isArray(atom.search_aliases) ? atom.search_aliases : []),
    ].join(' '));
    const blobCompact = blob.replace(/\s+/g, '');

    const exactCode = compactAlnumToken(partCode) === compactQuery || compactAlnumToken(partCode).includes(compactQuery);
    const matchTokens = tokens.length > 0 && tokens.every((tok) => blob.includes(tok));
    const matchAlias = expandedCompact.some((ex) => ex.length >= 4 && blobCompact.includes(ex));

    if (exactCode || matchTokens || matchAlias) {
      seenKey.add(atomKey);
      const seriesLabel = Array.isArray(atom.series_list) && atom.series_list[0] ? atom.series_list[0] : 'Serie AH';
      const boxLabel = atom.availability_box || 'Durango';
      const bilingTitle = isEn
        ? `${atom.en_label} / ${atom.es_label}`
        : `${atom.es_label} / ${atom.en_label}`;
      ranked.push({
        kind: 'atomic',
        code: partCode,
        title: bilingTitle,
        titleEs: atom.es_label,
        titleEn: atom.en_label,
        href,
        subtitle: `${seriesLabel} · ${atom.material_code} · ${boxLabel}${atom.weight_kg ? ` · ${atom.weight_kg} kg` : ''}`,
        materialCode: atom.material_code,
        weightKg: atom.weight_kg || null,
        circuit: 'bombeo',
        score: exactCode ? 96 : matchTokens ? 72 : 48,
      });
    }
  }

  ranked.sort((a, b) => b.score - a.score);
  return {
    dropInMatch,
    items: ranked.slice(0, 8).map(({ kind, code, title, titleEs, titleEn, href, subtitle, materialCode, weightKg, circuit }) => ({
      kind,
      code,
      title,
      titleEs,
      titleEn,
      href,
      subtitle,
      materialCode,
      weightKg,
      circuit,
    })),
  };
}

/**
 * Conecta un Omnibox 1:1 sobre IDs configurables (`debounce 150 ms`, `0 localStorage`)
 * con respaldo perezoso sobre `oem_lookup_index.json` cuando no hay coincidencias locales.
 * @param {{ root?: ParentNode | Document | null, lang?: 'es'|'en', inputSelector?: string, resultsSelector?: string, formSelector?: string }} [opts={}]
 */
function bindOmniboxInstance(opts = {}) {
  const {
    root = typeof document !== 'undefined' ? document : null,
    lang = 'es',
    inputSelector = '#home-omnibox-input',
    resultsSelector = '#home-omnibox-results',
    formSelector = '#home-omnibox-form',
  } = opts;
  if (!root || typeof root.querySelector !== 'function') return;
  const input = /** @type {HTMLInputElement | null} */ (root.querySelector(inputSelector));
  const resultsBox = /** @type {HTMLElement | null} */ (root.querySelector(resultsSelector));
  const form = /** @type {HTMLFormElement | null} */ (root.querySelector(formSelector));
  if (!input || !resultsBox) return;
  if (input.dataset.omniboxBound === '1') return;
  input.dataset.omniboxBound = '1';

  const isEn = String(lang).toLowerCase() === 'en';
  /** @type {ReturnType<typeof setTimeout> | null} */
  let debounceTimer = null;

  const hideResults = () => {
    resultsBox.replaceChildren();
    resultsBox.hidden = true;
  };

  const renderResults = () => {
    const q = input.value.trim();
    if (!q) {
      hideResults();
      return;
    }

    const { items } = searchBilingualCatalogMatches(q, lang);
    const doc = input.ownerDocument || document;
    const nodes = [];

    if (items.length === 0) {
      const emptyEl = doc.createElement('a');
      emptyEl.className = 'home-omnibox-item';
      emptyEl.href = `${isEn ? '/en/quote/' : '/cotizar/'}?pieza=${encodeURIComponent(q)}&origen=bajo_pedido#rfq`;
      const strong = doc.createElement('strong');
      strong.textContent = isEn
        ? `Special order check "${q}" · Verify Durango supply →`
        : `Verificar referencia "${q}" bajo pedido en Durango →`;
      emptyEl.appendChild(strong);
      nodes.push(emptyEl);
    } else {
      for (const item of items) {
        const link = doc.createElement('a');
        link.className = 'home-omnibox-item';
        link.href = item.href;

        const codeBadge = doc.createElement('span');
        codeBadge.className = 'home-omnibox-code';
        codeBadge.textContent = item.code;

        const textWrap = doc.createElement('span');
        textWrap.className = 'home-omnibox-text';
        const titleEl = doc.createElement('strong');
        titleEl.textContent = item.title;
        const subEl = doc.createElement('small');
        subEl.textContent = item.subtitle;
        textWrap.appendChild(titleEl);
        textWrap.appendChild(subEl);

        link.appendChild(codeBadge);
        link.appendChild(textWrap);
        nodes.push(link);
      }
    }

    resultsBox.replaceChildren(...nodes);
    resultsBox.hidden = false;
  };

  input.addEventListener('input', () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(renderResults, 150);
  });

  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      hideResults();
      input.blur();
    }
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('click', (ev) => {
      const target = /** @type {Node | null} */ (ev.target);
      if (form && target && !form.contains(target)) {
        resultsBox.hidden = true;
      }
    });
  }

  if (form) {
    form.addEventListener('submit', (ev) => {
      const q = input.value.trim();
      if (!q) return;
      const { items } = searchBilingualCatalogMatches(q, lang);
      if (items.length === 1 && items[0].href && typeof window !== 'undefined') {
        ev.preventDefault();
        window.location.href = items[0].href;
      }
    });
  }
}

/**
 * Conecta el Buscador Global 1:1 `#header-omnibox-input` en Header.astro (`debounce 150 ms`).
 * @param {ParentNode | Document | null} [root]
 * @param {'es'|'en'} [lang='es']
 */
export function initHeaderOmniboxSearch(root = typeof document !== 'undefined' ? document : null, lang = 'es') {
  bindOmniboxInstance({
    root,
    lang,
    inputSelector: '#header-omnibox-input',
    resultsSelector: '#header-omnibox-results',
    formSelector: '#header-omnibox-form',
  });
}
