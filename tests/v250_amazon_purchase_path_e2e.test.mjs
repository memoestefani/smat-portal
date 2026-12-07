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
import { resolveVariantProjection } from '../src/scripts/variantConstraintEngine.js';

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
    assert.ok(readSiteFile('src/components/VerticalStorefrontSection.astro').includes('data-sparse-count'));
    assert.ok(readSiteFile('src/components/islands/HomeLandingIsland.astro').includes('data-home-area-chip='));
    assert.ok(readSiteFile('public/sw.js').includes("'smat-pwa-v29'"));
  });

  it('Recorrido 8 (V30 consolidado B01/B04/B05 + Entrada Dual): 5 verticales calculador->vitrina, P&ID colapsable y 5 píldoras Diagnóstico', () => {
    for (const [rel, calcToken, areaToken] of [
      ['src/components/islands/PumpingHubIsland.astro', '<PumpingAssistantStratum2', 'areaId="bombeo"'],
      ['src/components/islands/CycloneScreenIsland.astro', 'marcy-3cup-cyclone-calculator', 'areaId="clasificacion"'],
      ['src/components/islands/FlotationCalculatorIsland.astro', 'flot-sim-accordion', 'areaId="flotacion"'],
      ['src/components/islands/FiltrationCalculatorIsland.astro', 'filt-sim-accordion', 'areaId="filtracion"'],
      ['src/components/islands/ProcessControlIsland.astro', 'met-sim-accordion', 'areaId="control"'],
    ]) {
      const src = readSiteFile(rel);
      const calcIdx = src.indexOf(calcToken);
      const secIdx = src.indexOf(areaToken);
      assert.ok(calcIdx > 0 && secIdx > calcIdx, `${rel} debe montar Entrada Dual (calculador antes de VerticalStorefrontSection)`);
      assert.equal(src.includes('.slice('), false, `${rel} no debe truncar SKUs con .slice()`);
    }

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
    assert.ok(homeSrc.includes('area.stationEs') && !homeSrc.includes('href={`${catalogPath}?area=${area.key}`}'));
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

    const vStripSrc = readSiteFile('src/components/VerticalStorefrontSection.astro');
    assert.ok(vStripSrc.includes('{stripSkus.length > 1 && (') && vStripSrc.includes('data-vertical-catalog-link={areaId}'), 'VerticalStorefrontSection debe condicionar data-vertical-catalog-link a stripSkus.length > 1');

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
});
