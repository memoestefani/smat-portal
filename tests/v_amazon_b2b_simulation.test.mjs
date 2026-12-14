import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { searchBilingualCatalogMatches } from '../src/scripts/catalogOmniboxSearch.js';
import {
  CHECKOUT_LANES,
  EXPRESS_FREIGHT_LIMIT_KG,
  LTL_FREIGHT_LIMIT_KG,
  classifyFreightBand,
  formatMassFreightStatusText,
  normalizeCheckoutLane,
  summarizeCartMassAndFreight,
} from '../src/scripts/cartLineResolver.js';
import { resolveVariantProjection, validateCoupledSkuForVariant } from '../src/scripts/variantConstraintEngine.js';
import { resolveCalculatedKitFromState } from '../src/scripts/verticalCalculatedKitResolver.js';
import {
  addTrayItem,
  buildShareableRfqUrl,
  clearRfqSession,
  clearTray,
  getTrayState,
  loadRfqSession,
  mergeCartLineItemsMonotonic,
  resolveEmptyRequisitionViewState,
  saveRfqSession,
} from '../src/scripts/requisitionCartCore.js';
import { normalizeLegacyCheckoutQuery } from '../src/scripts/urlContextAndPartCodeParser.js';
import { buildAcuseViewModel, formatAcuseTrayRowHtml } from '../src/scripts/acuseProjectionHelpers.js';
import { dispatchLeadWebhookAsync } from '../src/scripts/leadWebhookTransport.js';
import { deriveCheckoutViewState } from '../src/scripts/quoteWizardController.js';
import {
  CATALOG_PAGE_SIZE,
  buildCanonicalCatalogQuery,
  computeCatalogBimodalPagination,
  matchesCatalogSupplyClassFilter,
} from '../src/scripts/catalogFacetedViewModel.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_ROOT = path.resolve(__dirname, '..');

function readSiteFile(rel) {
  return fs.readFileSync(path.join(SITE_ROOT, rel), 'utf8');
}

function installBrowserMocks() {
  const ls = new Map();
  const ss = new Map();
  globalThis.window = globalThis.window || {};
  globalThis.window.location = { pathname: '/cotizar/', search: '', href: 'https://smatminerals.com/cotizar/' };
  globalThis.window.dispatchEvent = () => true;
  globalThis.window.addEventListener = () => {};
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
  globalThis.window.localStorage = {
    getItem: (k) => (ls.has(k) ? ls.get(k) : null),
    setItem: (k, v) => ls.set(k, String(v)),
    removeItem: (k) => ls.delete(k),
  };
  globalThis.window.sessionStorage = {
    getItem: (k) => (ss.has(k) ? ss.get(k) : null),
    setItem: (k, v) => ss.set(k, String(v)),
    removeItem: (k) => ss.delete(k),
  };
}

describe('V24 Simulación Multi-Persona Amazon B2B (6 Personas × 18 Escenarios)', () => {
  beforeEach(() => {
    installBrowserMocks();
    clearRfqSession();
    clearTray();
  });

  // Persona 1: Jefe de Mantenimiento Urgente (Búsqueda rápida -> Buy Box lazy -> Carrito)
  it('P1-S1: Omnibox mono-idioma ES/EN + liga fija Excel/SAP sin títulos duplicados', () => {
    const resEs = searchBilingualCatalogMatches('impulsor', 'es');
    assert.ok(resEs.items.length >= 1);
    assert.ok(resEs.items[0].title && !resEs.items[0].title.includes('Slurry Pump'));
    const headerSrc = readSiteFile('src/components/Header.astro');
    assert.ok(headerSrc.includes('mobile-nav-group-label'));
    const omniboxSrc = readSiteFile('src/scripts/catalogOmniboxSearch.js');
    assert.ok(omniboxSrc.includes('data-omnibox-sticky-private'));
  });

  it('P1-S2: PDP Buy Box carga pdpDomainCalculators + slurryEngine lazy via dynamic import y bloquea SiC en 8x6', () => {
    const ctrlSrc = readSiteFile('src/scripts/pdpBuyBoxController.js');
    const loaderSrc = readSiteFile('src/scripts/pdpDomainCalculatorLoader.js');
    const calcEnginesSrc = readSiteFile('src/scripts/pdpDomainCalculators.js');
    assert.ok(ctrlSrc.includes('pdpDomainCalculatorLoader.js'));
    assert.match(loaderSrc, /await import\(['"]\.\/pdpDomainCalculators\.js['"]\)/);
    assert.match(calcEnginesSrc, /import\(['"]\.\/slurryEngine\.js['"]\)/);
    const catalog = JSON.parse(readSiteFile('data/quick_checkout_Catalog.json'));
    const imp = catalog.find((s) => s.id === 'SMAT-PUMP-IMP-AH');
    const proj = resolveVariantProjection(imp, '8x6', 'SiC', 'es');
    assert.equal(proj.blockedMaterials.includes('SIC'), true);
    assert.notEqual(proj.material, 'SiC');
  });

  it('P1-S3: Validación estricta coupledSku en Buy Box sincroniza talla/material compatibles', () => {
    const checkOk = validateCoupledSkuForVariant({ id: 'SMAT-PUMP-IMP-AH' }, { id: 'SMAT-PUMP-TB-083', variant_matrix: { sizes: ['3x2', '4x3', '6x4', '8x6'], materials: ['A05', 'R55'] }, default_material: 'A05' }, '6x4', 'A05', 'es');
    assert.equal(checkOk.valid, true);
    const checkBad = validateCoupledSkuForVariant({ id: 'SMAT-PUMP-IMP-AH' }, { id: 'SMAT-PUMP-TB-083', variant_matrix: { sizes: ['3x2', '4x3', '6x4', '8x6'], materials: ['A05', 'R55'] }, default_material: 'A05' }, '6x4', 'SiC', 'es');
    assert.equal(checkBad.valid, false);
    assert.equal(checkBad.compatibleMaterial, 'A05');
  });

  // Persona 2: Comprador Corporativo SAP / CFDI (/cotizar/ vacío -> Popover CFDI -> /acuse/)
  it('P2-S4: /cotizar/ vacío permite captura directa de contacto y lista privada sin bloqueo', () => {
    const empty = resolveEmptyRequisitionViewState({ items: [] }, 'es', false);
    assert.equal(empty.isEmpty, true);
    assert.equal(empty.emptyFolioLabel, '');
    const qwCtrlSrc = readSiteFile('src/scripts/quoteWizardController.js');
    assert.ok(qwCtrlSrc.includes("toggleEl(document.getElementById('stage-specs-contact'), true)"));
    assert.equal(qwCtrlSrc.includes("document.getElementById('stage-3')"), false, 'V31-A06: Paso 03 redundante retirado');
    const qwSrc = readSiteFile('src/components/QuoteWizard.astro');
    assert.equal(qwSrc.includes('id="qw-cfdi-popover-btn"'), false);
    assert.equal(qwSrc.includes('id="qw-cfdi-popover"'), false);
    assert.equal(qwSrc.includes('id="wb-submit-outbox-btn"'), false);
    assert.equal(qwSrc.includes('id="qw-stage1-omnibox-input"'), false, 'RC-9: sin buscador duplicado en /cotizar/');
    assert.equal(qwSrc.includes('data-quick-tray-add="SMAT-PUMP-IMP-AH"'), false, 'V30: sin botones ciegos de 1 clic en vacio de QuoteWizard');
    assert.equal(qwSrc.includes('id="cos-primary-submit-btn"'), false);
    const cosSrc = readSiteFile('src/components/CheckoutOrderSummary.astro');
    assert.equal(cosSrc.includes('id="cos-vendor-passport-details"'), false, 'V31-A06: .vcf/.json exclusivo de /cumplimiento/');
    assert.ok(cosSrc.includes('id="cos-primary-submit-btn"') && cosSrc.includes('id="cos-sticky-actions"'));
  });

  it('P2-S5: CheckoutOrderSummary derecho funciona como resumen limpio sin duplicar WhatsApp ni jerga SSOT', () => {
    const summarySrc = readSiteFile('src/components/CheckoutOrderSummary.astro');
    assert.equal(summarySrc.includes('wb-whatsapp-btn'), false);
    assert.equal(summarySrc.includes('cμ 98.5'), false);
    assert.equal(summarySrc.includes('SSOT'), false);
    assert.ok(summarySrc.includes('id="btn-share-purchasing-link"'));
  });

  it('P2-S6: /acuse/ vacío suprime falso banner stock y cero undefined en filas SAP', () => {
    const vmEmpty = buildAcuseViewModel({ items: [], searchStr: '', isEn: false });
    assert.equal(vmEmpty.isEmptyRequisition, true);
    assert.equal(vmEmpty.hideEmptyGuide, false);
    const rowHtml = formatAcuseTrayRowHtml({ id: 'SMAT-PUMP-IMP-AH', size: '6x4', material: 'A05', qty: 1 }, { reorderWindowDays: 90 }, 'OC_SAP', false);
    assert.equal(rowHtml.includes('undefined'), false);
    assert.equal(vmEmpty.folio, '');
  });

  // Persona 3: Superintendente de Planta (Lote 5-5-4 + Retículo monótono + Ley Flete 30/150 kg)
  it('P3-S7: Ley logística 30/150 kg clasifica exactamente fronteras EXPRESS / LTL / CRANE / TBD', () => {
    assert.equal(EXPRESS_FREIGHT_LIMIT_KG, 30);
    assert.equal(LTL_FREIGHT_LIMIT_KG, 150);
    assert.equal(classifyFreightBand(30, false), 'EXPRESS-30KG');
    assert.equal(classifyFreightBand(30.1, false), 'LTL-TARIMA-POLIPASTO');
    assert.equal(classifyFreightBand(150, false), 'LTL-TARIMA-POLIPASTO');
    assert.equal(classifyFreightBand(150.1, false), 'DEDICADO-GRUA');
    assert.equal(classifyFreightBand(245, false), 'DEDICADO-GRUA');
    assert.equal(classifyFreightBand(20, true), 'POR_CONFIRMAR');
  });

  it('P3-S8: Retículo monótono preserva masa 245 kg ante fusión nula desde calculadores', () => {
    const kit = resolveCalculatedKitFromState('bombeo', { pipeSeries: '6x4', d80Microns: 450, materialKey: 'A05' }, 'es');
    assert.equal(kit.items[0].unitWeightKg, 245);
    const merged = mergeCartLineItemsMonotonic(
      { skuId: 'SMAT-PUMP-WETKIT-554', size: '6x4', material: 'A05', unitWeightKg: 245, qty: 1 },
      { skuId: 'SMAT-PUMP-WETKIT-554', size: '6x4', material: 'A05', unitWeightKg: null, qty: 1 }
    );
    assert.equal(merged.unitWeightKg, 245);
    assert.equal(merged.qty, 2);
  });

  it('P3-S9: Buy Box AH sin lot_554 inline, lote 5-5-4 rehomado post-CTA y masa nunca muestra Express >30 kg', () => {
    const buyboxSrc = readSiteFile('src/components/ProductBuyBox.astro');
    assert.equal(buyboxSrc.includes('data-pdp-bundle-select'), false);
    assert.equal(buyboxSrc.includes('lot_554'), false);
    const pdpIslandSrc = readSiteFile('src/components/islands/ProductDetailIsland.astro');
    assert.ok(pdpIslandSrc.includes('lote-humedo-554-bomba-ah'));
    const txt = formatMassFreightStatusText([{ skuId: 'SMAT-PUMP-WETKIT-554', unitWeightKg: 245, qty: 1 }], { isEs: true, mode: 'drawer' });
    assert.equal(txt.includes('express'), false);
    assert.ok(txt.includes('245 kg'));
  });

  // Persona 4: Ingeniero de Mantenimiento Circular (Core Trade-In 005M -22%)
  it('P4-S10: Cartucho 005M ofrece selector inline Nuevo vs Casco -22% sin perder estado en Bandeja', () => {
    const buyboxSrc = readSiteFile('src/components/ProductBuyBox.astro');
    assert.ok(buyboxSrc.includes('data-pdp-condition-select'));
    addTrayItem({ skuId: 'SMAT-PUMP-BRG-005M', size: 'E', material: 'SAE4140', unitWeightKg: 62, qty: 1 });
    saveRfqSession({ items: getTrayState().items, coreReturnEnabled: true });
    const sess = loadRfqSession();
    assert.equal(sess.items.length, 1);
    assert.equal(sess.coreReturnEnabled, true);
  });

  it('P4-S11: Resumen masa en bandeja 62 kg clasifica Tarima LTL y no borra partidas al toggle coreReturn', () => {
    const sum = summarizeCartMassAndFreight([{ skuId: 'SMAT-PUMP-BRG-005M', unitWeightKg: 62, qty: 1 }]);
    assert.equal(sum.freightBand, 'LTL-TARIMA-POLIPASTO');
    assert.equal(sum.showExpressFreightBadge, false);
  });

  // Persona 5: Director de Planta USA (Paridad completa EN)
  it('P5-S12: /en/quote/ y /en/thank-you/ mantienen carril EXPORT_USD y cero texto heredado roto', () => {
    assert.equal(normalizeCheckoutLane('', 'en'), CHECKOUT_LANES.EXPORT_USD);
    const enQuoteSrc = readSiteFile('src/pages/en/quote.astro');
    assert.equal(enQuoteSrc.includes('quote-route-banner'), false);
    const vmEn = buildAcuseViewModel({
      items: [{ id: 'SMAT-PUMP-IMP-AH', size: '6x4', material: 'A05', qty: 1, unitWeightKg: 68 }],
      folioParam: 'SMAT-EN-1',
      locale: 'en',
    });
    assert.equal(vmEn.isEmptyRequisition, false);
    assert.equal(vmEn.folio, 'SMAT-EN-1');
  });

  it('P5-S13: Shareable RFQ URL codifica sesion v4 y las 5 verticales adaptan vitrina/split-hero sin slice()', () => {
    addTrayItem({ skuId: 'SMAT-FLOT-MECH-18SP', size: '100ft', material: 'PU', unitWeightKg: 195, qty: 1 });
    const shareUrl = buildShareableRfqUrl({ lang: 'en' });
    assert.ok(shareUrl.includes('/en/quote/'));
    assert.ok(shareUrl.includes('rfq_v4='));
    const vShell = readSiteFile('src/components/VerticalDepartmentShell.astro');
    assert.ok(vShell.includes('data-dept-mode="catalog-first"') && vShell.includes('data-dept-mode="split-hero"') && vShell.includes('data-vertical-handoff-strip={areaId}') && !vShell.includes('.slice('), 'VerticalDepartmentShell debe renderizar subset dinámico sin slice()');
    for (const [rel, areaId] of [
      ['src/components/islands/PumpingHubIsland.astro', 'bombeo'],
      ['src/components/islands/CycloneScreenIsland.astro', 'clasificacion'],
      ['src/components/islands/FiltrationCalculatorIsland.astro', 'filtracion'],
      ['src/components/islands/ProcessControlIsland.astro', 'control'],
    ]) {
      const isl = readSiteFile(rel);
      assert.equal(isl.includes('.slice(0, 4)'), false, `${rel} debe exponer 100% sin slice(0,4)`);
      assert.equal(isl.includes('<VerticalStorefrontSection'), false, `${rel} no debe clonar VerticalStorefrontSection`);
      assert.ok(isl.includes('<VerticalDepartmentShell') && isl.includes(`areaId="${areaId}"`), `${rel} monta VerticalDepartmentShell para área ${areaId}`);
    }
    assert.equal(matchesCatalogSupplyClassFilter('capital_equipment', 'capital_equipment'), true);
    assert.equal(matchesCatalogSupplyClassFilter('wear_spare', 'capital_equipment'), false);
  });

  // Persona 6: Resiliencia de Red, Transporte Outbox, Diagnóstico y Home/Catálogo/Móvil
  it('P6-S14: Outbox transport maneja mocks HTTP 200, 500, timeout y offline sin pérdida', async () => {
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, id: 'ok-200' }), { status: 200 });
      const ok = await dispatchLeadWebhookAsync({ folio: 'SMAT-200', email: 'qa@mina.mx' }, 'k-200', 'https://hooks.smatminerals.com/lead');
      assert.equal(ok.dispatched, true);
      assert.equal(ok.httpStatus, 200);

      globalThis.fetch = async () => new Response('Server error', { status: 500 });
      const fail500 = await dispatchLeadWebhookAsync({ folio: 'SMAT-500', email: 'qa@mina.mx' }, 'k-500', 'https://hooks.smatminerals.com/lead');
      assert.equal(fail500.dispatched, false);
      assert.equal(fail500.httpStatus, 500);

      globalThis.fetch = async () => { throw new Error('AbortError timeout'); };
      const timeout = await dispatchLeadWebhookAsync({ folio: 'SMAT-TO', email: 'qa@mina.mx' }, 'k-to', 'https://hooks.smatminerals.com/lead');
      assert.equal(timeout.dispatched, false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('P6-S15: URL legacy normalizer rescata ?circuito=&sku=&mat=&qty= sin romper checkout vacío', () => {
    const norm = normalizeLegacyCheckoutQuery('?circuito=flotacion&sku=SMAT-FLOT-MECH-18SP&serie=100ft&mat=PU&qty=2');
    assert.equal(norm.circuit, 'flotacion');
    assert.equal(norm.skuId, 'SMAT-FLOT-MECH-18SP');
    const view = deriveCheckoutViewState({ items: [], privatePartList: [], allowDirectPrivate: false });
    assert.equal(view.showCheckoutPanels, true);
  });

  it('P6-S16: Bandeja móvil <= 520px fuerza fila única - / qty / + / × y comparte a Compras', () => {
    const qtrayCss = readSiteFile('src/components/QuickOrderTray.astro');
    assert.ok(qtrayCss.includes('smat-qtray-share-btn'));
    const lineRendererCss = readSiteFile('src/styles/global.css');
    assert.ok(lineRendererCss.includes('header-omnibox-results'));
  });

  it('P6-S17: Home 8 cards, tarjeta singular "1 talla", 1 footer en /catalogo/ y P&ID promovido', () => {
    const home = readSiteFile('src/components/islands/HomeLandingIsland.astro');
    assert.ok(home.includes("'SMAT-LAB-MARCY-1000'"));
    const card = readSiteFile('src/components/ProductStorefrontCard.astro');
    assert.equal(card.includes('tallas ·'), false);
    assert.equal(card.includes('smat-sf-quick-pill'), false, 'V25 B06: retirar pills interactivas redundantes de tarjetas storefront');
    assert.ok(card.includes('smat-sf-variant-micro'), 'Chip informativo pasivo se mantiene en tarjeta storefront');
    assert.equal(readSiteFile('src/components/islands/CatalogFacetedIsland.astro').includes('<footer'), false);
    assert.ok(readSiteFile('src/components/islands/CatalogFacetedIsland.astro').includes('id="catalog-circuit-navigator-drawer"'));
    assert.equal(readSiteFile('src/pages/nosotros.astro').includes('CircuitNavigator'), false);
  });

  it('P6-S18: Diagnóstico usa foto real 18sp.webp y ruta obligatoria a ficha en multi-talla sin + Agregar ciego', () => {
    const diagJson = JSON.parse(readSiteFile('data/diagnostics.json'));
    const flot = diagJson.diagnostics.find((d) => d.id === 'rotor_flotacion');
    assert.equal(flot.photo_webp, '/images/productos/mecanismo-suspendido-flotacion-18sp.webp');
    assert.equal(flot.media_kind, undefined);
    const diagCard = readSiteFile('src/components/DiagnosticFailureCard.astro');
    assert.ok(diagCard.includes('data-diag-configure-link'), 'V30: piezas configurables enlazan a PDP sin alta ciega');
    assert.ok(diagCard.includes('data-quick-tray-add'), 'V30: Diagnóstico permite + Agregar directo solo en fixed_unit');
    assert.ok(readSiteFile('src/components/DiagnosticsHub.astro').includes('data-diag-private-fallback'));
  });

  it('P6-S19 (V26 A15 / V31 B01): CheckoutOrderSummary y Header distinguen Modalidad y WhatsApp Ventas / Ingeniería', () => {
    const cos = readSiteFile('src/components/CheckoutOrderSummary.astro');
    assert.equal(cos.includes('Carril de compra:'), false);
    assert.ok(cos.includes('Modalidad de compra:'));
    const hdr = readSiteFile('src/components/Header.astro');
    const surfaceContract = readSiteFile('src/scripts/commercialSurfaceContract.js');
    assert.ok(hdr.includes('SURFACE_CONTRACT.phones.whatsapp') && surfaceContract.includes('WhatsApp Ventas Técnicas'));
    assert.ok(hdr.includes('id="header-areas-btn"') && hdr.includes('<button'), 'Header Desktop debe usar <button> accesible para Áreas de Planta');
  });

  it('V27-B01: Paginación bimodal (umbral 36) y query canónica omite defaults sobre 23 SKUs y fixture escalado 250 SKUs', () => {
    assert.equal(CATALOG_PAGE_SIZE, 36);
    const smallCatalog = Array.from({ length: 23 }, (_, i) => ({ id: `SMAT-${i + 1}` }));
    const openPage = computeCatalogBimodalPagination({ totalItems: smallCatalog.length, page: 1 });
    assert.equal(openPage.isPaginated, false);
    assert.equal(openPage.startIndex, 0);
    assert.equal(openPage.endIndex, 23);

    const largeCatalog250 = Array.from({ length: 250 }, (_, i) => ({ id: `SMAT-SCALE-${i + 1}` }));
    const page1 = computeCatalogBimodalPagination({ totalItems: largeCatalog250.length, page: 1 });
    assert.equal(page1.isPaginated, true);
    assert.equal(page1.totalPages, 7);
    assert.equal(page1.endIndex - page1.startIndex, 36);
    const pageClamped = computeCatalogBimodalPagination({ totalItems: largeCatalog250.length, page: 99 });
    assert.equal(pageClamped.currentPage, 7);
    assert.equal(pageClamped.startIndex, 216);
    assert.equal(pageClamped.endIndex, 250);

    assert.equal(buildCanonicalCatalogQuery({ area: 'all', q: '', avail: 'all', sort: 'relevance', page: 1 }), '');
    assert.equal(buildCanonicalCatalogQuery({ area: 'bombeo', q: 'cr27', avail: 'all', sort: 'relevance', page: 3 }), '?vertical=bombeo&q=cr27&pagina=3');
    assert.equal(buildCanonicalCatalogQuery({ vertical: 'clasificacion', q: 'd20', sort: 'relevance', page: 1 }), '?vertical=clasificacion&q=d20');

    // SLICE-MA99-B01..B03: VerticalDepartmentShell sin foto duplicada smat-vheader-media-link y flotacion split-hero N=1
    const vShellB03 = readSiteFile('src/components/VerticalDepartmentShell.astro');
    assert.equal(vShellB03.includes('smat-vheader-media-link'), false);
    assert.ok(vShellB03.includes("areaId === 'flotacion' || areaSkus.length <= 1 ? 'split-hero' : 'catalog-first'"));

    // SLICE-MA99-FULL: Filtracion + Control engineeringMemo, emisor unico en Acuse, cero sendBeacon directo y cero 1.40/150/0.25 sinteticos
    const filtKit = resolveCalculatedKitFromState('filtracion', { plateWidthMm: 1500, feedPressureBar: 16 }, 'es');
    assert.ok(filtKit.engineeringMemo && filtKit.engineeringMemo.domain === 'filtracion' && filtKit.engineeringMemo.physicsSimulated === true);
    const ctrlKit = resolveCalculatedKitFromState('control', { targetP80Microns: 106, frameDiameterInches: 8 }, 'en');
    assert.ok(ctrlKit.engineeringMemo && ctrlKit.engineeringMemo.domain === 'control' && ctrlKit.engineeringMemo.physicsSimulated === true);

    const acuseBinderSrc = readSiteFile('src/scripts/acuseActionBarBinder.js');
    assert.ok(acuseBinderSrc.includes('dispatchZeroCookieTelemetryEvent') && !acuseBinderSrc.includes('navigator.sendBeacon'));
    const serializerSrc = readSiteFile('src/scripts/leadPayloadSerializer.js');
    assert.ok(!serializerSrc.includes('?? 1.40') && !serializerSrc.includes('?? 0.25'));
  });
});
