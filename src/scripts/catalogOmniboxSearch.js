// @ts-check
/**
 * catalogOmniboxSearch.js — Buscador Omnibox Bilingüe ES/EN con Alias de OC y Catálogo BOM SSOT (`SLICE-BOM-A14`)
 * - Normaliza consultas ES/EN sin depender de espacios/guiones ("throat bush" = "throatbush" = "E4083" = "cuello de succion").
 * - Busca sobre los SKUs de proceso y los 91+ átomos reales de `bom_catalog.json`.
 * - Muestra resultado bilingüe inline (ES + término técnico EN de OC).
 * - Ofrece cotizar código bajo pedido cuando el término corresponde a referencia histórica externa (`oem_lookup_index.json`).
 * - Cero lecturas/escrituras en `localStorage`.
 */

import { getQuickProductsCatalog, getQuickProductBySlugOrAlias } from './quickProductsCatalog.js';
import { addToRequisition } from './requisitionCartDispatcher.js';
import { emitFunnelTelemetryEvent } from './quoteOutboxDomBinder.js';
import { SMAT_CART_LABELS, SURFACE_CONTRACT } from './i18nDomainLabels.js';
import { loadOemHashIndex, lookupOemHashSync } from './dropInEquivalenceGuard.js';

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

const BANNED_OEM_TOKENS = Object.freeze(['warman', 'denver', 'metso', 'outotec']);

/** @type {Array<[string, string[]]>} */
const OC_SYNONYM_GROUPS = normalizeAndValidateSynonymGroups([
  ['throatbush', ['throat bush', 'throatbush', 'throat bushing', 'cuello de succion', '083', 'e4083']],
  ['coverplateliner', ['cover plate liner', 'cover liner', 'cpl', 'forro tapa succion', 'forro de tapa', '017', '018', 'enlainado']],
  ['frameplateliner', ['frame plate liner', 'frame liner', 'fpl', 'fpli', 'forro plato posterior', 'inserto plato', '036', '041', 'enlainado']],
  ['frameplate', ['frame plate', 'plato armazon', 'plato posterior', '032']],
  ['volute', ['volute', 'voluta', 'volute liner', 'carcasa interior', '110']],
  ['impeller', ['impeller', 'impulsor', 'impeller 5 vane', '5 alabes', '147']],
  ['expellerring', ['expeller ring', 'expeller', 'anillo expulsor', 'expulsor', '028', '029', 'e4147', 'd4147', '4147', 'sello seco']],
  ['shaftsleeve', ['shaft sleeve', 'camisa de flecha', 'camisa flecha', 'casquillo', '075']],
  ['bearing', ['bearing', 'bearings', 'bearing assembly', 'balero', 'baleros', 'rodamiento', 'rodamientos', '005', '005m', '009', 'ggg40', 'cartucho']],
  ['wetkit', ['5 5 4', '554', 'lote humedo', 'cr27', 'a05', 'r55']],
  ['slurrypump', ['slurry pump', 'bomba de lodos', 'bombas para lodos', 'refacciones bombas para lodos', 'ah']],
]);

/**
 * Pipeline puro (ArkeyWave/product-synonyms): normaliza, deduplica alias y veta marcas OEM externas.
 * @param {Array<[string, string[]]>} [groups=[]]
 * @returns {Array<[string, string[]]>}
 */
function normalizeAndValidateSynonymGroups(groups = []) {
  if (!Array.isArray(groups)) throw new Error('E_SYNONYM_GROUPS_ARRAY');
  /** @type {Array<[string, string[]]>} */
  const cleanGroups = [];
  const seenKeys = new Set();
  for (const entry of groups) {
    if (!Array.isArray(entry) || entry.length < 2) throw new Error('E_SYNONYM_GROUP_SHAPE');
    const canonicalKey = compactAlnumToken(entry[0]);
    if (!canonicalKey) throw new Error('E_SYNONYM_EMPTY_KEY');
    if (seenKeys.has(canonicalKey)) throw new Error(`E_SYNONYM_DUP_KEY:${canonicalKey}`);
    seenKeys.add(canonicalKey);
    const dedupAliases = [];
    const seenAliases = new Set();
    for (const rawAlias of entry[1] || []) {
      const norm = normalizeSearchText(rawAlias);
      if (!norm) continue;
      for (const oem of BANNED_OEM_TOKENS) {
        if (norm.includes(oem)) throw new Error(`E_SYNONYM_OEM_LEAK:${oem}`);
      }
      if (!seenAliases.has(norm)) {
        seenAliases.add(norm);
        dedupAliases.push(norm);
      }
    }
    if (dedupAliases.length === 0) throw new Error(`E_SYNONYM_EMPTY_ALIASES:${canonicalKey}`);
    cleanGroups.push([canonicalKey, dedupAliases]);
  }
  return cleanGroups;
}

/**
 * Hook perezoso para escalar a índices > 50 SKUs sin bloquear el hilo principal en SSR/hidratación inicial.
 * @returns {Promise<Array<Record<string, any>>>}
 */
async function loadDeferredCatalogIndex() {
  await loadOemHashIndex();
  return getQuickProductsCatalog();
}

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
 * @returns {{ items: Array<{ kind: 'sku'|'atomic', code: string, title: string, titleEs?: string, titleEn?: string, href: string, thumbSrc?: string, subtitle: string, materialCode?: string, defaultSize?: string, stockRegime?: string, buyMode?: string, weightKg?: number|null, circuit?: string }> }}
 */
export function searchBilingualCatalogMatches(rawQuery = '', lang = 'es') {
  const isEn = String(lang).toLowerCase() === 'en';
  const query = String(rawQuery || '').trim();
  if (!query) return { items: [] };

  const normQuery = normalizeSearchText(query);
  const compactQuery = compactAlnumToken(query);
  const { tokens, expandedCompact } = expandQueryAliases(query);

  /** @type {Array<Record<string, any>>} */
  const ranked = [];
  const seenKey = new Set();

  const catalog = getQuickProductsCatalog();
  for (const sku of catalog) {
    if (seenKey.has(sku.id)) continue;
    const href = isEn ? `/en/products/${sku.slug_en}/` : `/productos/${sku.slug_es}/`;
    const thumbSrc = String(sku.photo_webp || `/images/productos/${sku.slug_es}.webp`);
    const blob = normalizeSearchText([
      sku.id,
      sku.title_es,
      sku.title_en,
      sku.compat_short_es,
      sku.compat_short_en,
      sku.vertical,
      ...(Array.isArray(sku.search_aliases_es) ? sku.search_aliases_es : []),
      ...(Array.isArray(sku.aliases_es) ? sku.aliases_es : []),
      ...(Array.isArray(sku.aliases_en) ? sku.aliases_en : []),
      ...(Array.isArray(sku.available_materials) ? sku.available_materials : []),
      ...(Array.isArray(sku.variant_matrix?.sizes) ? sku.variant_matrix.sizes : []),
    ].join(' '));
    const blobCompact = blob.replace(/\s+/g, '');
    const matchTokens = tokens.length > 0 && tokens.every((tok) => blob.includes(tok));
    const matchCompact = compactQuery.length >= 3 && (blobCompact.includes(compactQuery) || expandedCompact.some((ex) => ex.length >= 4 && blobCompact.includes(ex)));
    if (matchTokens || matchCompact) {
      seenKey.add(sku.id);
      const activeTitle = isEn ? sku.title_en : sku.title_es;
      const isFixedUnit = sku.purchase_mode === 'fixed_unit';
      ranked.push({
        kind: 'sku',
        code: sku.id,
        title: activeTitle,
        titleEs: sku.title_es,
        titleEn: sku.title_en,
        href,
        thumbSrc,
        subtitle: (isEn ? sku.compat_short_en : sku.compat_short_es) || sku.default_material || 'A05',
        materialCode: sku.default_material || 'A05',
        defaultSize: '',
        stockRegime: sku.stock_regime || 'cotizacion_directa',
        buyMode: isFixedUnit ? 'fixed_unit' : 'configure_on_pdp',
        weightKg: sku.mass_kg || null,
        circuit: sku.vertical || 'bombeo',
        score: normalizeSearchText(sku.id) === normQuery ? 95 : matchTokens ? 65 : 42,
      });
    }
  }

  const oemCandidates = [query, ...tokens.filter((tok) => tok.length >= 3)];
  for (const candidate of oemCandidates) {
    const oemMatch = lookupOemHashSync(candidate);
    if (oemMatch && oemMatch.matched && oemMatch.skuId) {
      const targetSku = /** @type {Record<string, any> | null} */ (getQuickProductBySlugOrAlias(oemMatch.skuId));
      if (targetSku) {
        const href = isEn ? `/en/products/${targetSku.slug_en}/` : `/productos/${targetSku.slug_es}/`;
        const sizeParam = oemMatch.size ? `?serie=${encodeURIComponent(oemMatch.size)}&mat=${encodeURIComponent(oemMatch.material)}` : '';
        const activeTitle = isEn ? targetSku.title_en : targetSku.title_es;
        const isFixedUnit = targetSku.purchase_mode === 'fixed_unit';
        const matchSub = isEn
          ? `Direct cross-match (${oemMatch.material}${oemMatch.size ? ` · ${oemMatch.size}` : ''}) -> ${targetSku.id}`
          : `Equivalencia directa (${oemMatch.material}${oemMatch.size ? ` · ${oemMatch.size}` : ''}) -> ${targetSku.id}`;
        const existing = ranked.find((r) => r.code === targetSku.id);
        if (existing) {
          existing.href = `${href}${sizeParam}`;
          existing.subtitle = matchSub;
          existing.materialCode = oemMatch.material || existing.materialCode;
          existing.defaultSize = oemMatch.size || existing.defaultSize;
          existing.score = 94;
        } else {
          seenKey.add(targetSku.id);
          ranked.push({
            kind: 'sku',
            code: targetSku.id,
            title: activeTitle,
            titleEs: targetSku.title_es,
            titleEn: targetSku.title_en,
            href: `${href}${sizeParam}`,
            thumbSrc: String(targetSku.photo_webp || `/images/productos/${targetSku.slug_es}.webp`),
            subtitle: matchSub,
            materialCode: oemMatch.material || targetSku.default_material || 'A05',
            defaultSize: oemMatch.size || '',
            stockRegime: targetSku.stock_regime || 'cotizacion_directa',
            buyMode: isFixedUnit ? 'fixed_unit' : 'configure_on_pdp',
            weightKg: targetSku.mass_kg || null,
            circuit: targetSku.vertical || 'bombeo',
            score: 94,
          });
        }
        break;
      }
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  return {
    items: ranked.slice(0, 8).map(({ kind, code, title, titleEs, titleEn, href, thumbSrc, subtitle, materialCode, defaultSize, stockRegime, buyMode, weightKg, circuit }) => ({
      kind,
      code,
      title,
      titleEs,
      titleEn,
      href,
      thumbSrc,
      subtitle,
      materialCode,
      defaultSize,
      stockRegime,
      buyMode,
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
  let cachedLoadTriggered = false;

  const hideResults = () => {
    resultsBox.replaceChildren();
    resultsBox.hidden = true;
  };

  const renderResults = () => {
    const docRef = input.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (docRef && docRef.getElementById('catalog-open-sku-grid')) {
      hideResults();
      return;
    }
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
      emptyEl.setAttribute('data-omnibox-unmatched-cta', '1');
      emptyEl.href = `${isEn ? '/en/quote/?mode=list' : '/cotizar/?mode=lista'}&private_code=${encodeURIComponent(q)}#rfq`;
      const strong = doc.createElement('strong');
      strong.textContent = isEn
        ? `Quote private part code "${q}" directly in Durango →`
        : `Cotizar código o pieza "${q}" en privado →`;
      emptyEl.appendChild(strong);
      emptyEl.addEventListener('click', () => {
        emitFunnelTelemetryEvent('unmatched_oem_query', { doc, queryTerm: q });
      });
      nodes.push(emptyEl);
    } else {
      for (const item of items) {
        const row = doc.createElement('div');
        row.className = 'home-omnibox-row smat-flex-between';

        const link = doc.createElement('a');
        link.className = 'home-omnibox-item';
        link.href = item.href;

        if (item.thumbSrc) {
          const thumbEl = doc.createElement('img');
          thumbEl.className = 'home-omnibox-thumb';
          thumbEl.src = item.thumbSrc;
          thumbEl.alt = item.titleEs || item.title;
          thumbEl.width = 48;
          thumbEl.height = 48;
          thumbEl.loading = 'lazy';
          thumbEl.decoding = 'async';
          link.appendChild(thumbEl);
        }

        const metaWrap = doc.createElement('span');
        metaWrap.className = 'home-omnibox-meta';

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

        metaWrap.appendChild(codeBadge);
        metaWrap.appendChild(textWrap);
        link.appendChild(metaWrap);
        row.appendChild(link);

        if (item.buyMode === 'fixed_unit') {
          const quoteBtn = doc.createElement('button');
          quoteBtn.type = 'button';
          quoteBtn.className = 'btn btn-primary btn-sm home-omnibox-quote-btn';
          quoteBtn.setAttribute('data-omnibox-add-sku', item.code);
          quoteBtn.textContent = isEn ? SMAT_CART_LABELS.en.addShort : SMAT_CART_LABELS.es.addShort;
          quoteBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            addToRequisition({
              id: item.code,
              skuId: item.code,
              size: '',
              atomicCode: item.code,
              nameEs: item.titleEs || item.title,
              nameEn: item.titleEn || item.title,
              material: item.materialCode || 'A05',
              unitWeightKg: item.weightKg ?? null,
              qty: 1,
              stockRegime: item.stockRegime || 'cotizacion_directa',
            }, { openDrawer: true, doc });
            hideResults();
          });
          row.appendChild(quoteBtn);
        } else {
          const configLink = doc.createElement('a');
          configLink.className = 'btn btn-outline btn-sm home-omnibox-quote-btn';
          configLink.href = item.href;
          configLink.textContent = isEn ? 'Select →' : 'Elegir →';
          row.appendChild(configLink);
        }

        nodes.push(row);
      }
    }

    const stickyPrivate = doc.createElement('a');
    stickyPrivate.className = 'home-omnibox-sticky-private';
    stickyPrivate.setAttribute('data-omnibox-sticky-private', '1');
    stickyPrivate.href = isEn ? SURFACE_CONTRACT.pasteList.hrefEn : SURFACE_CONTRACT.pasteList.hrefEs;
    stickyPrivate.textContent = isEn
      ? `${SURFACE_CONTRACT.pasteList.en} →`
      : `${SURFACE_CONTRACT.pasteList.es} →`;
    nodes.push(stickyPrivate);

    resultsBox.replaceChildren(...nodes);
    resultsBox.hidden = false;
  };

  input.addEventListener('focus', () => {
    void loadDeferredCatalogIndex().then(() => {
      if (input.value.trim()) renderResults();
    });
  }, { once: true });

  input.addEventListener('input', () => {
    if (!cachedLoadTriggered) {
      cachedLoadTriggered = true;
      void loadDeferredCatalogIndex().then(() => {
        if (input.value.trim()) renderResults();
      });
    }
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
      const docRef = input.ownerDocument || (typeof document !== 'undefined' ? document : null);
      const openGrid = docRef ? docRef.getElementById('catalog-open-sku-grid') : null;
      if (openGrid) {
        ev.preventDefault();
        hideResults();
        input.dispatchEvent(new Event('input', { bubbles: true }));
        openGrid.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
        const readout = docRef?.getElementById('catalog-visible-readout');
        if (readout) readout.setAttribute('aria-live', 'polite');
        return;
      }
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

/**
 * Conecta el buscador rapido OEM/SKU dentro de Etapa 01 de /cotizar/ y /en/quote/ (`D07-V28`).
 * @param {ParentNode | Document | null} [root]
 * @param {'es'|'en'} [lang='es']
 */
export function initStage1QuoteOmniboxSearch(root = typeof document !== 'undefined' ? document : null, lang = 'es') {
  bindOmniboxInstance({
    root,
    lang,
    inputSelector: '#qw-stage1-omnibox-input',
    resultsSelector: '#qw-stage1-omnibox-results',
    formSelector: '#qw-stage1-omnibox-form',
  });
}
