// tests/v250_amazon_purchase_path_e2e.test.mjs
// Suite conductual E2E de los 6 recorridos Amazon M&A Compra-First ES+EN (V25.0).

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  classifyFreightBand,
  normalizeCartLineItem,
  resolveCatalogMassKg,
} from '../src/scripts/cartLineResolver.js';
import {
  generateDeterministicFolio,
  reduceOrderState,
  validateOrderForCheckout,
} from '../src/scripts/rfqOrderReducer.js';
import {
  OUTBOX_STATUS,
  canTransition,
  isPendingOutboxStatus,
} from '../src/scripts/leadOutboxStateMachine.js';
import { isFixedUnitPdpSku } from '../src/scripts/pdpDomainCalculatorLoader.js';
import { formatImageOriginLabel, resolveVariantProjection, validateCoupledSkuForVariant } from '../src/scripts/variantConstraintEngine.js';
import { getCatalogVisibilityCounts, getVerticalCatalogSubset } from '../src/scripts/quickProductsCatalog.js';
import { LB_TO_KG, lbToKg, verifyGroundTruthCatalog } from '../tools/verify_ground_truth_2smat.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function readSiteFile(rel) {
  return fs.readFileSync(path.join(SITE_ROOT, rel), 'utf8');
}

describe('V25.0 Amazon M&A — 6 Recorridos Completos de Compra B2B (ES + EN)', () => {
  it('Recorrido 1: Header compacto <=2 filas + Storefront limpio -> PDP Buy Box causal 1->2->3->CTA -> CheckoutOrderSummary -> /acuse/', () => {
    const headerSrc = readSiteFile('src/components/Header.astro');
    assert.equal(headerSrc.includes('isQuoteCheckout'), false);
    assert.ok(headerSrc.includes('isPendingOutboxStatus'));
    assert.ok(headerSrc.includes('ALLOWED_SWITCH_PARAMS'));

    const buyBoxSrc = readSiteFile('src/components/ProductBuyBox.astro');
    const condIdx = buyBoxSrc.indexOf('data-pdp-condition-wrap');
    const ctaIdx = buyBoxSrc.indexOf('smat-slug-cta-stack');
    assert.ok(condIdx > 0 && ctaIdx > condIdx && buyBoxSrc.includes('data-pdp-bundle-wrap') === false);

    const qwSrc = readSiteFile('src/components/QuoteWizard.astro');
    assert.ok(qwSrc.includes('<CheckoutOrderSummary'));
    assert.ok(qwSrc.includes('<form class="qw-col-checkout" id="qw-checkout-form" novalidate>'));
    assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/components/LiveEngineeringDossier.astro')), false);
    assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/scripts/wizardDossierProjector.js')), false);
  });

  it('Recorrido 2: Lote 5-5-4 hidrata masa catalog/variant_matrix >= 245 kg, fuerza DEDICADO-GRUA y la preserva en reduceOrderState', () => {
    const catalog = JSON.parse(readSiteFile('data/quick_checkout_Catalog.json'));
    const lot554 = catalog.find((s) => s.id === 'SMAT-PUMP-WETKIT-554');
    const resolvedMass = resolveCatalogMassKg('', lot554, '6x4');
    assert.ok(resolvedMass && resolvedMass >= 245, `Lote 5-5-4 debe resolver masa real >=245 kg (actual: ${resolvedMass})`);
    assert.equal(classifyFreightBand(resolvedMass, false), 'DEDICADO-GRUA');

    const buyCtrlSrc = readSiteFile('src/scripts/pdpBuyBoxController.js');
    assert.equal(buyCtrlSrc.includes('isLot554'), false, 'SLICE-V28-B01: lot_554 removido del Buy Box de desgaste');

    let state = { items: [], privatePartList: ['PN-9910'] };
    state = reduceOrderState(state, {
      type: 'UPSERT_ITEM',
      payload: {
        skuId: 'SMAT-PUMP-WETKIT-554',
        size: '6x4',
        material: 'A05',
        qty: 1,
        unitWeightKg: resolvedMass,
        bundleMode: 'lot_554',
      },
    });
    assert.equal(state.items.length, 1);
    assert.equal(state.privatePartList.length, 1);
    assert.equal(state.items[0].bundleMode, 'lot_554');
    state = reduceOrderState(state, {
      type: 'UPSERT_ITEM',
      payload: {
        skuId: 'SMAT-PUMP-WETKIT-554',
        size: '6x4',
        material: 'A05',
        qty: 1,
        unitWeightKg: null,
      },
    });
    assert.ok(state.items[0].unitWeightKg >= 245, 'Semirretículo monotónico preserva masa ante fusión nula');
  });

  it('Recorrido 3: Casco GGG40 (-22%) propagado via normalizeCartLineItem y dispatcher + /acuse/ condicional sin filas técnicas vacías', () => {
    const dispSrc = readSiteFile('src/scripts/requisitionCartDispatcher.js');
    assert.ok(dispSrc.includes('data-sku-tradein') && dispSrc.includes('data-sku-bundle'));
    const payload = normalizeCartLineItem({
      skuId: 'SMAT-PUMP-BRG-005M',
      title: 'Cartucho 005M',
      size: 'E',
      material: 'SAE4140',
      unitWeightKg: 62,
      qty: 1,
      tradeInMode: 'exchange',
      bundleMode: 'single',
    });
    assert.equal(payload.tradeInMode, 'exchange');
    assert.equal(payload.bundleMode, 'single');
    assert.equal(payload.unitWeightKg, 62);

    const acuseSrc = readSiteFile('src/components/islands/AcuseSheetIsland.astro');
    assert.ok(acuseSrc.includes('id="row-field-hydraulics" class="hidden" hidden'));
  });

  it('Recorrido 4: Checkout Zero-SKU privado, validación fail-closed, folio determinista FNV-1a y máquina Outbox', () => {
    const invalid = validateOrderForCheckout({ items: [], privatePartList: [], contact: { name: 'A', email: 'bad', company: '', phone: '12' } });
    assert.equal(invalid.valid, false);
    assert.ok(invalid.errors.some((e) => e.code === 'E_EMPTY_ORDER'));
    assert.ok(invalid.errors.some((e) => e.code === 'E_INVALID_CONTACT'));

    const validOrder = {
      items: [],
      privatePartList: ['LOTE-PRIV-402'],
      contact: { name: 'Ing. Morales', email: 'compras@mina.mx', company: 'Minera Sierra', phone: '6181234567' },
    };
    const okCheck = validateOrderForCheckout(validOrder);
    assert.equal(okCheck.valid, true);
    const f1 = generateDeterministicFolio(validOrder, new Date('2026-12-03T12:00:00Z'));
    const f2 = generateDeterministicFolio(validOrder, new Date('2026-12-03T12:00:00Z'));
    assert.equal(f1, f2);
    assert.match(f1, /^SMAT-20261203-[0-9A-Z]{4}$/);

    assert.equal(canTransition(OUTBOX_STATUS.PENDING, OUTBOX_STATUS.SENDING), true);
    assert.equal(canTransition(OUTBOX_STATUS.SENT, OUTBOX_STATUS.PENDING), false);
    assert.equal(isPendingOutboxStatus(OUTBOX_STATUS.QUEUED), true);
  });

  it('Recorrido 5: 5 Verticales sin slice(0,4), Flotación dinámico (#18 SP/#24/#30), #met-quote-cta PDP y 5 fixed_unit sin calc global', () => {
    for (const rel of [
      'src/components/islands/PumpingHubIsland.astro',
      'src/components/islands/CycloneScreenIsland.astro',
      'src/components/islands/FiltrationCalculatorIsland.astro',
      'src/components/islands/ProcessControlIsland.astro',
    ]) {
      assert.equal(readSiteFile(rel).includes('.slice(0, 4)'), false);
    }
    const flot = readSiteFile('src/components/islands/FlotationCalculatorIsland.astro');
    assert.ok(flot.includes('syncFlotVariantCta') && flot.includes('#30 (300 ft³)'));
    const ctrl = readSiteFile('src/components/islands/ProcessControlIsland.astro');
    assert.ok(ctrl.includes('marcyPdpPath') && !ctrl.includes('?circuito=control_procesos&equipo=balanza_marcy'));

    assert.equal(isFixedUnitPdpSku('SMAT-LAB-MARCY-1000', 1), true);
    assert.equal(isFixedUnitPdpSku('SMAT-PUMP-IMP-AH', 5), false);
  });

  it('Recorrido 6: Diagnóstico inline, Cobertura ?distrito=, 5 Áreas en /nosotros/ y cero etiquetas internas filtradas', () => {
    const diagCard = readSiteFile('src/components/DiagnosticFailureCard.astro');
    assert.ok(diagCard.includes('data-diag-configure-link') && diagCard.includes('data-quick-tray-add'));
    assert.equal(diagCard.includes('data-diag-size-select'), false, 'V30: piezas configurables en diagnostico enlazan a PDP sin alta ciega');
    const diagHub = readSiteFile('src/components/DiagnosticsHub.astro');
    assert.equal(diagHub.includes('(secundario)'), false);
    assert.equal(diagHub.includes('(secondary)'), false);

    const nos = readSiteFile('src/pages/nosotros.astro');
    const abt = readSiteFile('src/pages/en/about.astro');
    assert.ok(nos.includes('Áreas de Planta') && abt.includes('Plant Areas'));

    const covEs = readSiteFile('src/pages/cobertura/index.astro');
    const covEn = readSiteFile('src/pages/en/coverage/index.astro');
    assert.ok(covEs.includes('?distrito=') && covEn.includes('?distrito='));

    const catalog = JSON.parse(readSiteFile('data/quick_checkout_Catalog.json'));
    const imp = catalog.find((s) => s.id === 'SMAT-PUMP-IMP-AH');
    const proj = resolveVariantProjection(imp, '6x4', 'A05', 'es');
    assert.equal(proj.imageOriginLabel.includes('Fotografía física de equipo'), false);
  });

  it('Recorrido 7 (V26 A15-A16): Roles telefónicos en company.json, .diag-pill unificado en @layer y count humano vacío', () => {
    const company = JSON.parse(readSiteFile('data/company.json'));
    assert.ok(company.contact.whatsapp.label_es.includes('WhatsApp'));
    assert.ok(company.contact.phones[0].label_es.includes('Oficina') && company.contact.phones[0].secondary === false);
    assert.equal(company.contact.phones[1].secondary, true);

    const sfLayout = readSiteFile('src/styles/storefront-layout.css');
    assert.ok(sfLayout.includes('--smat-diag-pill-radius'));

    const qwCtrl = readSiteFile('src/scripts/quoteWizardController.js');
    assert.ok(qwCtrl.includes('Sin partidas agregadas'));

    const qwAstro = readSiteFile('src/components/QuoteWizard.astro');
    const cosAstro = readSiteFile('src/components/CheckoutOrderSummary.astro');
    assert.ok(cosAstro.includes('id="cos-primary-submit-btn"') && qwAstro.includes('id="gate-lead-status"'));
    assert.ok(readSiteFile('src/components/CatalogAvenuesMatrix.astro').includes('id="catalog-material-select"'));
    assert.ok(readSiteFile('src/components/VerticalDepartmentShell.astro').includes('data-vertical-handoff-strip'));
    assert.ok(readSiteFile('src/components/islands/HomeLandingIsland.astro').includes('data-home-area-chip='));
    assert.match(readSiteFile('public/sw.js'), /const CACHE_NAME = 'smat-pwa-[a-f0-9]{8}'/);
  });

  it('Recorrido 8 (One Storefront / RC-3): 5 verticales en VerticalDepartmentShell assistant-first, Drawer 2 filas y WhatsApp Folio', () => {
    for (const [rel, areaToken, calcToken] of [
      ['src/components/islands/PumpingHubIsland.astro', 'areaId="bombeo"', '<PumpingAssistantStratum2'],
      ['src/components/islands/CycloneScreenIsland.astro', 'areaId="clasificacion"', 'marcy-3cup-cyclone-calculator'],
      ['src/components/islands/FlotationCalculatorIsland.astro', 'areaId="flotacion"', 'flot-sim-accordion'],
      ['src/components/islands/FiltrationCalculatorIsland.astro', 'areaId="filtracion"', 'filt-sim-accordion'],
      ['src/components/islands/ProcessControlIsland.astro', 'areaId="control"', 'met-sim-accordion'],
    ]) {
      const src = readSiteFile(rel);
      assert.ok(src.includes('<VerticalDepartmentShell') && src.includes(areaToken) && src.includes(calcToken), `${rel} debe usar VerticalDepartmentShell con asistente directo (${areaToken} -> ${calcToken})`);
      assert.equal(src.includes('<VerticalStorefrontSection'), false, `${rel} no debe clonar rejilla VerticalStorefrontSection`);
      assert.equal(src.includes('.slice('), false, `${rel} no debe truncar SKUs con .slice()`);
    }

    const vShell = readSiteFile('src/components/VerticalDepartmentShell.astro');
    assert.ok(vShell.includes('data-dept-mode="catalog-first"') && vShell.includes('data-dept-mode="split-hero"') && vShell.includes('data-vertical-handoff-strip={areaId}'));
    const cartRenderer = readSiteFile('src/scripts/cartLineItemsRenderer.js');
    assert.ok(cartRenderer.includes('smat-qtray-item-top') && cartRenderer.includes('smat-qtray-item-bottom'));
    const outboxBinder = readSiteFile('src/scripts/quoteOutboxDomBinder.js');
    for (const evt of ['pdp_add', 'list_attach', 'rfq_submit_ok', 'whatsapp_click']) {
      assert.ok(outboxBinder.includes(evt), `quoteOutboxDomBinder debe incluir evento '${evt}'`);
    }
    const leadSerializer = readSiteFile('src/scripts/leadPayloadSerializer.js');
    assert.ok(leadSerializer.includes('buildStructuredWhatsAppOrderUrl'));

    const catSrc = readSiteFile('src/components/islands/CatalogFacetedIsland.astro');
    assert.ok(catSrc.includes('<CircuitNavigator lang={lang} />') && catSrc.includes('id="catalog-circuit-navigator-drawer"'));
    assert.equal(readSiteFile('src/pages/nosotros.astro').includes('CircuitNavigator'), false);
    assert.equal(readSiteFile('src/pages/en/about.astro').includes('CircuitNavigator'), false);

    const diagSrc = readSiteFile('src/components/DiagnosticsHub.astro');
    assert.equal(diagSrc.includes('<select'), false);
    assert.equal((diagSrc.match(/class="diag-pill/g) || []).length, 5);
    assert.ok(diagSrc.includes('data-diag-private-fallback'));

    const headerSrc = readSiteFile('src/components/Header.astro');
    const homeSrc = readSiteFile('src/components/islands/HomeLandingIsland.astro');
    assert.ok(headerSrc.includes('SMAT_PLANT_AREAS_CANONICAL.map') && headerSrc.includes('area.stationEs'));
    assert.ok(homeSrc.includes('area.slugEs') && homeSrc.includes('data-home-area-chip='));
    assert.ok(homeSrc.includes('.equipment-showcase-section :global(.smat-sf-media-link)'));

    for (const [rel, forbidden] of [
      ['src/components/CatalogAvenuesMatrix.astro', 'Cotizar código privado o pegar lista'],
      ['src/components/islands/PumpingAssistantStratum2.astro', 'Cotizar lista privada o códigos'],
      ['src/scripts/catalogOmniboxSearch.js', '¿Traes lista Excel/SAP?'],
      ['src/pages/contacto.astro', 'Subir Lista Privada RFQ'],
      ['src/pages/garantia.astro', 'Subir Lista Privada RFQ'],
      ['src/pages/nosotros.astro', 'Subir Lista Privada RFQ'],
      ['src/pages/en/contact.astro', 'Upload Private Part List'],
      ['src/pages/en/warranty.astro', 'Upload Private Part List'],
      ['src/pages/en/about.astro', 'Upload Private Part List'],
    ]) {
      const content = readSiteFile(rel);
      assert.equal(content.includes(forbidden), false, `${rel} no debe conservar texto divergente "${forbidden}"`);
      assert.ok(content.includes('SURFACE_CONTRACT.pasteList'), `${rel} debe consumir SURFACE_CONTRACT.pasteList`);
    }

    assert.ok(vShell.includes('data-dept-mode="catalog-first"') && vShell.includes('getVerticalCatalogSubset'), 'VerticalDepartmentShell debe renderizar catalog-first (N>=2) con getVerticalCatalogSubset');

    const catalogJson = JSON.parse(readSiteFile('data/quick_checkout_Catalog.json'));
    const ahSku = (Array.isArray(catalogJson) ? catalogJson : (catalogJson.products || [])).find((p) => p.id === 'SMAT-PUMP-IMP-AH');
    const v3Idx = ahSku.gallery_webp.findIndex((g) => g.slot === 'v3');
    const v2Idx = ahSku.gallery_webp.findIndex((g) => g.slot === 'v2');
    assert.ok(v3Idx !== -1 && v2Idx !== -1 && v3Idx < v2Idx, 'SMAT-PUMP-IMP-AH debe colocar v3 antes que v2 en gallery_webp');
    assert.ok(ahSku.gallery_webp[v2Idx].caption_es.includes('pintura anticorrosiva azul'), 'SMAT-PUMP-IMP-AH v2 debe aclarar pintura anticorrosiva azul');

    const contactSrc = readSiteFile('src/pages/contacto.astro');
    assert.ok(contactSrc.includes('id="contact-quick-form"'), 'contacto.astro debe incluir formulario rápido inline');
    assert.equal(contactSrc.includes('logistics-protocol-box'), false, 'contacto.astro no debe duplicar .logistics-protocol-box');

    for (const warrantyRel of ['src/pages/garantia.astro', 'src/pages/en/warranty.astro']) {
      const wSrc = readSiteFile(warrantyRel);
      assert.ok(wSrc.includes('impulsor-bomba-lodos-serie-ah-v3.webp'), `${warrantyRel} debe usar foto XRF v3.webp`);
      for (const badLead of ['(3–14 días)', '(21–60 días)', '(3–14 days)', '(21–60 days)']) {
        assert.equal(wSrc.includes(badLead), false, `${warrantyRel} no debe contener plazo sintético ${badLead}`);
      }
    }
  });

  it('Recorrido 9 (V31-B10 Verdad Física SI, Variantes, Paridad 23/23 y WebP reales en disco)', () => {
    assert.ok(Math.abs(LB_TO_KG - 0.45359237) < 1e-8);
    assert.equal(lbToKg(27.0), 12.2);
    assert.equal(lbToKg(150.0), 68.0);
    const truth = verifyGroundTruthCatalog({ siteRoot: SITE_ROOT });
    assert.equal(truth.checkedSkus, 23);

    const catalog = JSON.parse(readSiteFile('data/quick_checkout_Catalog.json'));
    const imp = catalog.find((s) => s.id === 'SMAT-PUMP-IMP-AH');
    const a05Small = resolveVariantProjection(imp, '3x2', 'A05', 'es');
    const r55Large = resolveVariantProjection(imp, '8x6', 'R55', 'es');
    assert.equal(a05Small.massKg, 12.2);
    assert.equal(r55Large.massKg, 186.0);
    assert.equal(r55Large.showNiosh, false);
    assert.equal(formatImageOriginLabel('durango_real', 'es', 'approved_don_guillermo_20261202'), 'Fotografía · Almacén Durango');

    const disc = catalog.find((s) => s.id === 'SMAT-LAB-PULV-DISC');
    const discProj = resolveVariantProjection(disc, 'UA-6', 'A05', 'es');
    assert.equal(discProj.massKg, null);
    assert.equal(discProj.showNiosh, false);

    const counts = getCatalogVisibilityCounts();
    const bucketSum = Object.values(counts.byBucket).reduce((a, b) => a + b, 0);
    const publicBucketSum = Object.values(counts.byPublicBucket).reduce((a, b) => a + b, 0);
    assert.equal(counts.totalCount, 23);
    assert.equal(counts.publicCount, 23);
    assert.equal(counts.rfqOnlyCount, 0);
    assert.equal(bucketSum, counts.totalCount);
    assert.equal(publicBucketSum, counts.publicCount);
    assert.equal(getVerticalCatalogSubset('flotacion').some((s) => s.id === 'SMAT-FLOT-MECH-18SP'), true);

    const cSiCBlock = validateCoupledSkuForVariant({ id: 'SMAT-PUMP-IMP-AH' }, { id: 'SMAT-PUMP-TB-083', variant_matrix: { sizes: ['3x2', '4x3', '6x4', '8x6'], materials: ['A05', 'R55'] }, default_material: 'A05' }, '6x4', 'SiC', 'es');
    assert.equal(cSiCBlock.valid, false);
    assert.equal(cSiCBlock.compatibleMaterial, 'A05');

    const prodDir = path.join(SITE_ROOT, 'public/images/productos');
    const urls = new Set();
    for (const sku of catalog) {
      if (typeof sku.photo_webp === 'string' && sku.photo_webp.startsWith('/images/productos/')) urls.add(sku.photo_webp);
      if (Array.isArray(sku.gallery_webp)) {
        for (const slide of sku.gallery_webp) {
          if (typeof slide?.src === 'string' && slide.src.startsWith('/images/productos/')) urls.add(slide.src);
        }
      }
    }
    assert.ok(urls.size >= 50);
    for (const url of urls) {
      const filePath = path.join(prodDir, path.basename(url));
      assert.equal(fs.existsSync(filePath) && fs.statSync(filePath).size > 0, true, `Falta WebP: ${url}`);
    }
  });

  it('Recorrido 10 (V31-C Cierre de 6 pendientes: lead-gate sutil, quick-std, calculador add, auto-paste, submit móvil y cierres)', () => {
    const qwSrc = readSiteFile('src/components/QuoteWizard.astro');
    const cosSrc = readSiteFile('src/components/CheckoutOrderSummary.astro');
    const decoderSrc = readSiteFile('src/scripts/wizardMiningAndCodeDecoder.js');
    assert.ok(qwSrc.includes('id="gate-lead-status" class="qw-lead-status hidden" hidden'));
    assert.ok(decoderSrc.includes('revealLeadStatus') && decoderSrc.includes("addEventListener('focus'"));
    assert.ok(!qwSrc.includes('id="cos-primary-submit-btn"') && !qwSrc.includes('id="qw-mobile-submit-btn"'));
    assert.ok(cosSrc.includes('id="cos-primary-submit-btn"') && cosSrc.includes('position: sticky') && cosSrc.includes('max-width: 959px'));

    const cardSrc = readSiteFile('src/components/ProductStorefrontCard.astro');
    assert.equal(cardSrc.includes('data-add-tray-sku'), false, 'ProductStorefrontCard no debe usar data-add-tray-sku duplicado');
    assert.ok(cardSrc.includes("purchase_mode || '') === 'fixed_unit'"));
    assert.equal(cardSrc.includes('|| 15'), false);

    const buyBoxSrc = readSiteFile('src/components/ProductBuyBox.astro');
    const calcLoaderSrc = readSiteFile('src/scripts/pdpDomainCalculatorLoader.js');
    assert.ok(buyBoxSrc.includes('data-pdp-calc-add') && calcLoaderSrc.includes('[data-pdp-calc-add]'));

    const listSrc = readSiteFile('src/components/QuotePrivateListPanel.astro');
    assert.ok(listSrc.includes('scheduleAutoSync') && listSrc.includes('syncPrivateList(false)'));
    assert.equal(listSrc.includes('MODO CAPTURA PRIVADA ACTIVO'), false);

    const compEs = readSiteFile('src/pages/cumplimiento.astro');
    assert.equal((compEs.match(/class="btn btn-primary/g) || []).length, 1);
    const acuseSrc = readSiteFile('src/components/islands/AcuseSheetIsland.astro');
    assert.equal(acuseSrc.includes('SURFACE_CONTRACT.pasteList'), false);

    // SLICE-MA99-A10/A11: Verificacion default neutro 005M sin checkbox redundante en drawer
    const pbbSrc = readSiteFile('src/components/ProductBuyBox.astro');
    assert.ok(pbbSrc.includes('<option value="new" selected>'));
    assert.equal(readSiteFile('src/components/QuickOrderTray.astro').includes('smat-qtray-core-tradein'), false);
  });
});
