/**
 * v230_single_purchase_contract_and_checkout.test.mjs
 * Contrato estructural V23 (Ola A): Compra Unica, Shell Checkout Limpio, SSOT de Bandeja y Acuse Honesto.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CHECKOUT_LANES, EXPRESS_FREIGHT_LIMIT_KG, buildLineKey, normalizeCheckoutLane, normalizeUnitWeightKg } from '../src/scripts/cartLineResolver.js';
import { renderCartLineItems } from '../src/scripts/cartLineItemsRenderer.js';
import * as requisitionFormatters from '../src/scripts/requisitionFormatters.js';
import { buildSmatVendorVcardString } from '../src/scripts/vendorPassportAndTradeInController.js';
import {
  buildAcuseSapAndTsvLines,
  enrichTrayItemsPreservingMetadata,
  formatAcuseTrayRowHtml,
} from '../src/scripts/acuseProjectionHelpers.js';
import { buildAcuseViewModel } from '../src/scripts/acuseSheetController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

test('V23-A01..A05: Dispatcher O(1), Renderer Compartido por lineKey, Shell Checkout <=56px y Purga DEBRIS-V23-01', () => {
  assert.equal(
    fs.existsSync(path.join(SITE_ROOT, 'src/components/RequisitionTraySummary.astro')),
    false,
    'DEBRIS-V23-01: RequisitionTraySummary.astro debe haber sido eliminado'
  );

  const qtAstro = fs.readFileSync(path.join(SITE_ROOT, 'src/components/QuickOrderTray.astro'), 'utf8');
  assert.equal(qtAstro.includes('data-qtray-lane'), false, 'Carriles duplicados prohibidos en QuickOrderTray.astro');

  const headerAstro = fs.readFileSync(path.join(SITE_ROOT, 'src/components/Header.astro'), 'utf8');
  assert.ok(headerAstro.includes('site-header--checkout') && headerAstro.includes('data-shell-mode={resolvedShellMode}'), 'Header.astro debe soportar shellMode checkout minimal');

  const baseLayout = fs.readFileSync(path.join(SITE_ROOT, 'src/layouts/BaseLayout.astro'), 'utf8');
  assert.ok(baseLayout.includes('initRequisitionCartDispatcher'), 'BaseLayout debe montar delegacion global O(1)');
  assert.ok(baseLayout.includes('shellMode={resolvedShellMode}'), 'BaseLayout debe derivar shellMode checkout');

  const globalCss = fs.readFileSync(path.join(SITE_ROOT, 'src/styles/global.css'), 'utf8');
  assert.ok(globalCss.includes('.sr-only') && globalCss.includes('.visually-hidden'), 'global.css debe definir .sr-only real sin leak');

  assert.equal(normalizeCheckoutLane('CAJA_CHICA_CFDI40'), CHECKOUT_LANES.DIRECT_CFDI);
  assert.equal(normalizeCheckoutLane('ORDEN_COMPRA_SAP'), CHECKOUT_LANES.OC_SAP);
  assert.equal(normalizeCheckoutLane('OC_SAP'), CHECKOUT_LANES.OC_SAP);
  assert.equal(normalizeCheckoutLane('EXPORT_USD'), CHECKOUT_LANES.EXPORT_USD);

  const keyA = buildLineKey({ skuId: 'SMAT-PUMP-IMP-AH', variantId: '6x4', material: 'A05' });
  const keyB = buildLineKey({ skuId: 'SMAT-PUMP-IMP-AH', variantId: '8x6', material: 'R55' });
  assert.notEqual(keyA, keyB, 'Distintas variantes/materiales no deben colisionar en lineKey');

  const fakeList = {
    innerHTML: '',
    querySelectorAll() {
      return [];
    },
  };
  renderCartLineItems(fakeList, [{ id: 'SMAT-FLOT-LINER', skuId: 'SMAT-FLOT-LINER', qty: 2, unitWeightKg: null }], {
    lang: 'es',
    mode: 'checkout',
  });
  assert.ok(fakeList.innerHTML.includes('data-checkout-item-row="1"'));
  assert.ok(fakeList.innerHTML.includes('data-tray-qty-delta="-1"'));
  assert.ok(fakeList.innerHTML.includes('data-tray-qty-delta="1"'));
});

test('V23-A06..A09: QuoteWizard Checkout Limpio & Acuse sin 12.0 kg / SMAT-PUMP-WETKIT-554 inventados', () => {
  assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/components/LiveEngineeringDossier.astro')), false, 'DEBRIS-V25: LiveEngineeringDossier.astro debe haberse eliminado');
  assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/scripts/wizardDossierProjector.js')), false, 'DEBRIS-V25: wizardDossierProjector.js debe haberse eliminado');
  const cosSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/CheckoutOrderSummary.astro'), 'utf8');
  assert.equal(cosSrc.includes('SSOT'), false, 'CheckoutOrderSummary no debe exponer jerga SSOT');
  assert.ok(cosSrc.includes('id="btn-share-purchasing-link"'));
  assert.match(cosSrc, /id="btn-share-purchasing-link"[^>]*disabled/, 'Boton Compartir debe iniciar disabled con 0 partidas');

  const qwSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/QuoteWizard.astro'), 'utf8');
  assert.equal(qwSrc.includes('LiveEngineeringDossier'), false, 'QuoteWizard debe usar CheckoutOrderSummary en lugar de LiveEngineeringDossier');
  assert.equal(qwSrc.includes('RequisitionTraySummary'), false, 'QuoteWizard no debe importar RequisitionTraySummary');
  assert.equal(qwSrc.includes('SMAT-PUMP-BRG-005M'), false, 'Boton muerto + Cartucho 005M debe permanecer eliminado');
  assert.equal(qwSrc.includes('/cumplimiento/'), false, 'Link de fuga /cumplimiento/ no debe aparecer en checkout');
  assert.equal(qwSrc.includes('qw-active-lane-badge'), false, 'Badge redundante de carril debe permanecer eliminado');
  assert.equal(qwSrc.includes('wb-step2-tradein-wrap'), false, 'Trade-In Step 2 fuera de contexto debe permanecer eliminado');
  assert.equal(qwSrc.includes('almacen-patio-cotizador.webp'), false, 'V26: retirar miniatura decorativa fija Goodhart en QuoteWizard');
  assert.equal(qwSrc.includes('minmax(0, 1.05fr) minmax(0, 1fr)'), false, 'V26: QuoteWizard no debe dividir .qw-one-screen-grid en 3 columnas');
  assert.ok(qwSrc.includes('id="qw-cart-items-list"'), 'Checkout debe usar lista unica #qw-cart-items-list');

  assert.equal(normalizeUnitWeightKg(undefined), null);
  assert.equal(normalizeUnitWeightKg(0), null);

  const enriched = enrichTrayItemsPreservingMetadata(
    [{ id: 'SMAT-MARCY-DENSITY-01', qty: 1 }],
    [{ id: 'SMAT-MARCY-DENSITY-01', variantId: 'STD', unitWeightKg: null }]
  );
  assert.equal(enriched[0].unitWeightKg, null, 'Nunca inventar peso 12.0 kg para metrologia');
  assert.equal(enriched[0].coupledPairSku, '', 'Nunca inyectar SMAT-PUMP-WETKIT-554 como par por defecto');

  // SLICE-V24-A08: cero 'undefined' en fila HTML ni titulo crudo en /acuse/
  const rowHtml = formatAcuseTrayRowHtml(enriched[0], {}, 'Compra Directa', false);
  assert.equal(rowHtml.includes('undefined'), false, 'La fila de acuse nunca debe imprimir undefined');
  const populatedVm = buildAcuseViewModel({ items: enriched, locale: 'es' });
  assert.equal(populatedVm.hideEmptyGuide, true);
  assert.ok(populatedVm.dossierTitle.includes('1 PARTIDA') && !populatedVm.dossierTitle.includes('Bandeja:'));
  assert.equal(EXPRESS_FREIGHT_LIMIT_KG, 30);

  const qtAstroV24 = fs.readFileSync(path.join(SITE_ROOT, 'src/components/QuickOrderTray.astro'), 'utf8');
  assert.ok(qtAstroV24.includes('id="smat-qtray-share-btn"') && qtAstroV24.includes('id="smat-qtray-continue-btn"'));
  assert.match(qtAstroV24, /id="smat-qtray-share-btn"[^>]*hidden[^>]*disabled/, 'Share button del drawer debe iniciar oculto y disabled');
  assert.equal(qtAstroV24.includes('DAM005'), false, 'QuickOrderTray no debe exponer codigo DAM005 (usar GGG40)');
  assert.ok(qtAstroV24.includes('grid-template-columns:'), 'QuickOrderTray debe maquetar filas de partidas con grid sin overflow horizontal');
  const cosSrcV27 = fs.readFileSync(path.join(SITE_ROOT, 'src/components/CheckoutOrderSummary.astro'), 'utf8');
  const wizardSrcV29 = fs.readFileSync(path.join(SITE_ROOT, 'src/components/QuoteWizard.astro'), 'utf8');
  assert.ok(cosSrcV27.includes('id="cos-primary-submit-btn"') && cosSrcV27.includes('form="qw-checkout-form"'), 'CheckoutOrderSummary debe alojar el boton submit primario sticky conectado al formulario');
  assert.equal(wizardSrcV29.includes('id="cos-primary-submit-btn"'), false, 'QuoteWizard #stage-3 no debe duplicar el submit movido al rail sticky');

  const acuseAstroV26 = fs.readFileSync(path.join(SITE_ROOT, 'src/components/islands/AcuseSheetIsland.astro'), 'utf8');
  assert.equal(acuseAstroV26.includes('almacen-patio-cotizador.webp'), false, 'Acuse no debe incluir miniatura decorativa Goodhart');
  assert.ok(acuseAstroV26.includes('data-acuse-state="EMPTY_STATE"') && acuseAstroV26.includes('id="acuse-retry-outbox-btn"'));
  const baseLayoutV26 = fs.readFileSync(path.join(SITE_ROOT, 'src/layouts/BaseLayout.astro'), 'utf8');
  const globalCssV26 = fs.readFileSync(path.join(SITE_ROOT, 'src/styles/global.css'), 'utf8');
  const baseResetV26 = fs.readFileSync(path.join(SITE_ROOT, 'src/styles/base-reset.css'), 'utf8');
  assert.ok(baseLayoutV26.includes('global.css') && globalCssV26.includes('base-reset.css') && baseResetV26.includes('min-height: 100dvh'), 'BaseLayout -> global.css -> base-reset.css debe fijar altura minima 100dvh para eliminar banda blanca bajo footer');

  const tsv = buildAcuseSapAndTsvLines(enriched, { lane: 'DIRECT_CFDI' }, 'es');
  assert.ok(tsv.includes('\tS/D\t'), 'TSV debe imprimir S/D cuando unitWeightKg es null');

  const acuseHelpersSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/acuseProjectionHelpers.js'), 'utf8');
  const acuseCtrlSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/acuseSheetController.js'), 'utf8');
  const reqFmtSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/requisitionFormatters.js'), 'utf8');
  assert.ok(acuseCtrlSrc.includes('./requisitionFormatters.js') && reqFmtSrc.includes('buildAcuseSapPlaintextBlock'));
  assert.ok(acuseAstroV26.includes('id="copy-sap-acuse-btn"') && acuseAstroV26.includes('id="download-tsv-acuse-btn"'));
  assert.equal(acuseAstroV26.includes('E4147'), false, 'V29-B01: AcuseSheetIsland SSR no debe hardcodear E4147');
  for (const forbidden of ['12.0', 'SMAT-PUMP-WETKIT-554', 'TODO', 'FIXME']) {
    assert.equal(acuseHelpersSrc.includes(forbidden), false, `acuseProjectionHelpers.js no debe contener ${forbidden}`);
    assert.equal(acuseCtrlSrc.includes(forbidden), false, `acuseSheetController.js no debe contener ${forbidden}`);
  }

  const sfCardSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/ProductStorefrontCard.astro'), 'utf8');
  const qcSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/quickProductsCatalog.js'), 'utf8');
  const seoSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/seoStructuredData.js'), 'utf8');
  assert.equal(/\btallas?\b/i.test(sfCardSrc), false, 'V29-B03: ProductStorefrontCard no debe usar talla/tallas');
  assert.equal(qcSrc.includes('Seleccionar talla'), false, 'V29-B03: quickProductsCatalog no debe usar talla');
  assert.equal(seoSrc.includes('Tallas y series'), false, 'V29-B03: seoStructuredData no debe usar Tallas');
  assert.ok(sfCardSrc.includes("purchase_mode || '') === 'fixed_unit'"), 'V29-B02: + Agregar directo restringido a fixed_unit');

  const matrixFacetSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/CatalogAvenuesMatrix.astro'), 'utf8');
  assert.ok(matrixFacetSrc.includes('id="catalog-material-select"') && matrixFacetSrc.includes('matchesCatalogMaterialFilter'), 'V29-B04: Catalogo expone faceta Material');
  assert.equal(matrixFacetSrc.includes('id="catalog-availability-select"'), false, 'V30: Catalogo Cero-Disponibilidad omite select de disponibilidad');
  assert.equal(sfCardSrc.includes('Suministro directo'), false, 'V30: ProductStorefrontCard omite pildora repetitiva de disponibilidad');
});

test('V23-B01..B16: PDP Trade-In unico, Catalogo abierto, Bridges unificados y Zero Debris V23', () => {
  const buyBoxSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/ProductBuyBox.astro'), 'utf8');
  const tradeInPanelSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/BuyBoxTradeInPanel.astro'), 'utf8');
  assert.equal(buyBoxSrc.includes('smat-tradein-radio-group'), false, 'PDP BuyBox no debe duplicar selector Trade-In radio');
  assert.ok(buyBoxSrc.includes('<BuyBoxTradeInPanel') && tradeInPanelSrc.includes('data-tradein-info-panel'), 'PDP BuyBox debe incluir BuyBoxTradeInPanel sin doble toggle competidor');

  const pdpIslandSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/islands/ProductDetailIsland.astro'), 'utf8');
  assert.equal(pdpIslandSrc.includes('data-add-coupled-pair-btn'), false, 'PDP no debe usar listener acoplado legacy data-add-coupled-pair-btn');

  const matrixSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/CatalogAvenuesMatrix.astro'), 'utf8');
  assert.equal(matrixSrc.includes('smat-rfq-list'), false, 'Catalogo debe renderizar 23 familias comprables abiertas sin bloque smat-rfq-list');
  assert.equal(matrixSrc.includes('content-visibility: auto'), false, 'Catalogo (23 SKUs) evita content-visibility: auto para eliminar saltos de scroll movil');
  assert.ok(matrixSrc.includes('overscroll-behavior-x: contain'), 'Barra de filtros movil debe aislar el scroll horizontal');
  assert.ok(matrixSrc.includes('grid-template-columns: minmax(0, 1fr)'), 'Toolbar de catalogo debe fijar columna minmax(0, 1fr) para evitar desbordamiento');

  const omniboxSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/catalogOmniboxSearch.js'), 'utf8');
  assert.ok(omniboxSrc.includes("getElementById('catalog-open-sku-grid')"), 'Omnibox debe detectar grilla abierta en /catalogo/ para no duplicar dropdown');
  assert.ok(omniboxSrc.includes('addToRequisition'), 'Omnibox debe delegar en addToRequisition SSOT');

  const pipeCore = fs.readFileSync(path.join(SITE_ROOT, 'src/components/cores/PumpingHydraulicsCore.astro'), 'utf8');
  const pipeSelectMatch = pipeCore.match(/id="wb-pipe-size"[\s\S]*?<\/select>/);
  assert.ok(pipeSelectMatch, 'Debe existir #wb-pipe-size');
  const optMatches = [...pipeSelectMatch[0].matchAll(/<option[^>]*>([^<]+)<\/option>/g)].flatMap((m) => {
    const raw = m[1].trim();
    const quoted = [...raw.matchAll(/'([^']+)'/g)].map((q) => q[1].trim());
    return quoted.length > 0 ? quoted : [raw];
  });
  assert.ok(optMatches.length >= 9, 'Debe haber opciones de tamano de tuberia');
  for (const label of optMatches) {
    assert.ok(label.length <= 24, `Etiqueta #wb-pipe-size demasiado larga (>24 chars): ${label}`);
  }

  const scanDirs = [
    path.join(SITE_ROOT, 'src/components'),
    path.join(SITE_ROOT, 'src/scripts'),
    path.join(SITE_ROOT, 'data'),
    path.join(SITE_ROOT, 'src/pages'),
  ];
  const badFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(astro|js|mjs|ts|json)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8');
        if (
          text.includes('bindAtomicPartTrayButtons') ||
          text.includes('data-add-tray-sku') ||
          text.includes('/cotizar/?circuito=')
        ) {
          badFiles.push(path.relative(SITE_ROOT, full));
        }
      }
    }
  };
  for (const dir of scanDirs) walk(dir);
  assert.deepEqual(badFiles, [], `Debris residual prohibido encontrado en src/: ${badFiles.join(', ')}`);

  // SLICE-MA99-A09/A10: 005M default neutro compra nueva + cero checkbox duplicado en tray + etiquetas ciegas/confirmar
  const buyBoxNeutral = fs.readFileSync(path.join(SITE_ROOT, 'src/components/ProductBuyBox.astro'), 'utf8');
  assert.ok(buyBoxNeutral.includes('<option value="new" selected>'), '005M debe iniciar en Compra nueva directa por defecto');
  assert.ok(buyBoxNeutral.includes("showTradeIn ? 'new' : 'none'"), 'CTA inicial de BuyBox debe emitir new por defecto');
  const qtClean = fs.readFileSync(path.join(SITE_ROOT, 'src/components/QuickOrderTray.astro'), 'utf8');
  assert.equal(qtClean.includes('smat-qtray-core-tradein'), false, 'QuickOrderTray no debe duplicar checkbox Core Trade-In');

  const lineList = { innerHTML: '', querySelectorAll() { return []; } };
  renderCartLineItems(lineList, [{
    id: 'SMAT-PUMP-IMP-AH',
    skuId: 'SMAT-PUMP-IMP-AH',
    qty: 2,
    size: '',
    sizeConfirmationRequired: true,
    oemMatchedBlind: true,
    unitWeightKg: null,
  }], { lang: 'es', mode: 'drawer' });
  assert.ok(lineList.innerHTML.includes('Medida: Por confirmar'));
  assert.ok(lineList.innerHTML.includes('Equivalente verificado'));

  // SLICE-MA99-B07..B10: vCard 3.0 único sin VERSION:4.0 ni buildAcuseVendorPassportJson huérfano, SLA real
  const vcfStr = buildSmatVendorVcardString({ lang: 'es' });
  assert.ok(vcfStr.includes('BEGIN:VCARD\r\nVERSION:3.0'), 'vCard unificado debe emitir VERSION:3.0');
  assert.equal(vcfStr.includes('VERSION:4.0'), false, 'Sin generador divergente VERSION:4.0');
  assert.equal(typeof requisitionFormatters.buildAcuseVendorPassportJson, 'undefined', 'ERG-SMAT-007 cerrado');
  assert.ok(fs.readFileSync(path.join(SITE_ROOT, 'src/components/islands/AcuseSheetIsland.astro'), 'utf8').includes('btn-download-vendor-json'));
  const cosSrcB10 = fs.readFileSync(path.join(SITE_ROOT, 'src/components/CheckoutOrderSummary.astro'), 'utf8');
  assert.ok(buyBoxNeutral.includes('SUPPLY_REGIME_LABELS') && cosSrcB10.includes('SUPPLY_REGIME_LABELS'));
});
