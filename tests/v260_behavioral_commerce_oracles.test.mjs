// tests/v260_behavioral_commerce_oracles.test.mjs
// Suite de 6 Oráculos Conductuales Invariantes (RC-0.1 / D01-RC / ARB-SMAT-94..97).
// Reemplaza aserciones frágiles sobre selectores clonados por invariantes de negocio y conversión.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  normalizeCartLineItem,
  resolveCatalogMassKg,
  classifyFreightBand,
} from '../src/scripts/cartLineResolver.js';
import { reduceOrderState, validateOrderForCheckout } from '../src/scripts/rfqOrderReducer.js';
import { buildStructuredWhatsAppOrderUrl } from '../src/scripts/leadPayloadSerializer.js';
import { resolveVariantProjection } from '../src/scripts/variantConstraintEngine.js';
import {
  buildStructuredPdpWhatsAppUrl,
  emitPdpWhatsAppTelemetry,
  formatBuyBoxWeightValue,
} from '../src/scripts/pdpBuyBoxProjection.js';
import {
  getCatalogVisibilityCounts,
  getQuickProductsCatalog,
  getVerticalCatalogSubset,
} from '../src/scripts/quickProductsCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function readSiteFile(rel) {
  return fs.readFileSync(path.join(SITE_ROOT, rel), 'utf8');
}

describe('V26.0 Oráculos Conductuales Invariantes (SMAT RC-0..RC-7)', () => {
  it('Oráculo 1 (Cero Inventario en Patio y Léxico Limpio): 2 regímenes honestos en catálogo y cero jerga prohibida', () => {
    const catalog = getQuickProductsCatalog();
    assert.ok(catalog.length >= 23, `Catálogo debe conservar >= 23 SKUs (actual=${catalog.length})`);

    const forbiddenRe = /\b(OPEX|CAPEX|stock en almac[eé]n|entrega inmediata|en stock|disponibilidad inmediata)\b/i;
    for (const sku of catalog) {
      const serialized = JSON.stringify(sku);
      assert.equal(
        forbiddenRe.test(serialized),
        false,
        `SKU ${sku.id} contiene término prohibido o de stock en patio`,
      );
      if (sku.purchase_mode === 'configurable') {
        assert.ok(sku.variant_matrix, `SKU configurable ${sku.id} requiere variant_matrix`);
      }
    }

    const labelsJs = readSiteFile('src/scripts/i18nDomainLabels.js');
    assert.ok(labelsJs.includes('Cotización directa · Durango'));
    assert.ok(labelsJs.includes('Fabricación bajo plano · Durango'));
  });

  it('Oráculo 2 (Propagación Íntegra Catálogo -> Buy Box -> Tray -> Acuse + WhatsApp Estructurado)', () => {
    const catalog = getQuickProductsCatalog();
    const imp = catalog.find((s) => s.id === 'SMAT-PUMP-IMP-AH');
    assert.ok(imp, 'Debe existir SMAT-PUMP-IMP-AH');

    const proj = resolveVariantProjection(imp, '6x4', 'A05', 'es');
    assert.ok(proj.massKg > 0 && proj.massKg < 80, `Masa 6x4 fuera de cota física: ${proj.massKg}`);

    const line = normalizeCartLineItem({
      skuId: imp.id,
      title: imp.title_es,
      size: '6x4',
      material: 'A05',
      qty: 2,
      unitWeightKg: resolveCatalogMassKg('', imp, '6x4'),
    });
    assert.equal(classifyFreightBand(line.unitWeightKg * line.qty, false), 'LTL-TARIMA-POLIPASTO');

    const nextState = reduceOrderState({ items: [], privatePartList: [] }, {
      type: 'UPSERT_ITEM',
      payload: line,
    });
    const order = {
      ...nextState,
      contact: {
        name: 'Ing. Laura Mendez',
        email: 'compras@minera.mx',
        company: 'Minera Durango',
        phone: '6181234567',
      },
    };
    assert.equal(validateOrderForCheckout(order).valid, true);

    const waUrl = buildStructuredWhatsAppOrderUrl(
      {
        folio: 'SMAT-20261208-ABCD',
        lane: 'PLANTA_OP_MXN',
        items: nextState.items,
        privatePartList: [],
        contact: order.contact,
      },
      'es',
    );
    assert.ok(waUrl.startsWith('https://wa.me/526183670664?text='), 'URL WhatsApp debe dirigir al canal oficial SMAT');
    const decoded = decodeURIComponent(waUrl);
    assert.ok(decoded.includes('SMAT-20261208-ABCD') && decoded.includes('SMAT-PUMP-IMP-AH'));
  });

  it('Oráculo 3 (Paridad ES/EN y Cobertura Completa de Rutas en ergos/tour.toml)', () => {
    const catalog = getQuickProductsCatalog();
    const counts = getCatalogVisibilityCounts();
    assert.equal(counts.totalCount, catalog.length);

    for (const areaId of ['bombeo', 'clasificacion', 'flotacion', 'filtracion', 'control']) {
      const subset = getVerticalCatalogSubset(areaId);
      assert.ok(subset.length >= 1, `Vertical '${areaId}' sin SKUs asignados`);
    }

    const tourToml = fs.readFileSync(path.resolve(SITE_ROOT, '..', 'ergos', 'tour.toml'), 'utf8');
    for (const actId of [
      'act_01_home',
      'act_02_catalogo',
      'act_03_pdp_impulsor',
      'act_05_pdp_wetkit',
      'act_08_flotacion',
      'act_37_pdp_005m',
      'act_40_stateful_checkout_lista_rapida',
    ]) {
      assert.ok(tourToml.includes(actId), `tour.toml debe auditar act '${actId}'`);
    }
    assert.ok(tourToml.includes('Peso: Peso:'), 'tour.toml debe vetar literal "Peso: Peso:"');
  });

  it('Oráculo 4 (Presupuesto CSS @layer y Regla BEM Storefront)', () => {
    for (const cssRel of [
      'src/styles/productSlugSolar.css',
      'src/styles/storefront-layout.css',
      'src/styles/workbench-core.css',
      'src/styles/global.css',
    ]) {
      const css = readSiteFile(cssRel);
      assert.ok(css.includes('@layer '), `${cssRel} debe encapsular estilos en @layer`);
    }
    const sfCss = readSiteFile('src/styles/storefront-layout.css');
    const whereIdx = sfCss.indexOf(':where(.smat-sf-card');
    const horizIdx = sfCss.indexOf('.smat-sf-card--horizontal');
    assert.ok(whereIdx !== -1 && horizIdx !== -1 && whereIdx < horizIdx, 'Cascada BEM de tarjetas preservada');
  });

  it('Oráculo 5 (Telemetría Zero-Cookie Cerrada en /api/rfq)', () => {
    const telemetryContract = readSiteFile('src/scripts/telemetryEventContract.js');
    const relay = readSiteFile('src/scripts/rfqEdgeRelayCore.js');
    assert.ok(relay.includes('telemetryEventContract.js'), 'rfqEdgeRelayCore debe importar allowlist SSOT de telemetryEventContract.js');
    for (const evt of ['commerce_surface_view', 'pdp_add', 'list_attach', 'rfq_submit_ok', 'whatsapp_click', 'unmatched_oem_query']) {
      assert.ok(telemetryContract.includes(`'${evt}'`), `telemetryEventContract debe aceptar evento cerrado '${evt}'`);
    }
  });

  it('Oráculo 6 (Integridad de Contrato Surface y Paridad Bilingüe en Catálogo)', () => {
    const catalog = getQuickProductsCatalog();
    const seenEs = new Set();
    const seenEn = new Set();
    for (const sku of catalog) {
      assert.ok(sku.slug_es && !seenEs.has(sku.slug_es), `slug_es único requerido en ${sku.id}`);
      assert.ok(sku.slug_en && !seenEn.has(sku.slug_en), `slug_en único requerido en ${sku.id}`);
      seenEs.add(sku.slug_es);
      seenEn.add(sku.slug_en);
    }
    const contractJs = readSiteFile('src/scripts/commercialSurfaceContract.js');
    assert.ok(contractJs.includes('SMAT_PLANT_AREAS_CANONICAL'));
  });

  it('Oráculo 7 (Buy Box Atómico A3): Cero Peso: Peso:, WhatsApp co-primario, A·B·C íntegro y ExtendedSpecs', () => {
    assert.equal(formatBuyBoxWeightValue('Peso: 68 kg'), '68 kg');
    assert.equal(formatBuyBoxWeightValue('Weight: 68 kg'), '68 kg');
    assert.equal(formatBuyBoxWeightValue('186 kg'), '186 kg');

    const waUrl = buildStructuredPdpWhatsAppUrl({
      skuId: 'SMAT-PUMP-BRG-005M',
      title: 'Cartucho 005M',
      size: 'E',
      material: 'SAE4140',
      qty: 2,
      massDisplay: 'Peso: 117 kg',
      tradeInMode: 'exchange',
      lang: 'es',
    });
    const decoded = decodeURIComponent(waUrl);
    assert.ok(decoded.includes('SMAT-PUMP-BRG-005M') && decoded.includes('Casco GGG40 (-22%)') && !decoded.includes('Peso: Peso:'));
    assert.equal(typeof emitPdpWhatsAppTelemetry, 'function');

    const slugCss = readSiteFile('src/styles/productSlugSolar.css');
    assert.equal(slugCss.includes('max-height: 46px'), false, 'No debe recortar Medidas A·B·C con max-height: 46px en móvil');

    const buyBox = readSiteFile('src/components/ProductBuyBox.astro');
    assert.ok(buyBox.includes('smat-slug-cta-pair') && buyBox.includes('smat-slug-btn-wa'));
    assert.ok(buyBox.includes("tradeInMode={is005mCartridge ? 'new' : 'none'}") || buyBox.includes('value="new"'), '005M debe iniciar en compra nueva neutra');
    assert.equal(readSiteFile('src/components/BuyBoxTradeInPanel.astro').includes('id="wb-core-tradein-toggle"'), false);
    assert.equal(readSiteFile('src/components/QuickOrderTray.astro').includes('id="smat-qtray-core-tradein"'), false);

    const pdpIsland = readSiteFile('src/components/islands/ProductDetailIsland.astro');
    assert.ok(pdpIsland.includes('<ProductExtendedSpecsSection'));
    assert.ok(fs.existsSync(path.join(SITE_ROOT, 'src/components/ProductExtendedSpecsSection.astro')));
  });

  it('Oráculo 8 (Tienda Única A4): 1 CTA por tarjeta, título clickable en compact, filtro supply_class y chips a /catalogo/?vertical=', () => {
    const sfCard = readSiteFile('src/components/ProductStorefrontCard.astro');
    assert.equal(sfCard.includes('smat-sf-btn-quickstd'), false, 'Sin 2do botón rápido ciego en tarjetas configurables');
    assert.ok(sfCard.includes('<a href={detailHref} class="smat-sf-title-link">{title}</a>') && !sfCard.includes('<span>{title}</span>'), 'Títulos siempre enlazables aunque compact={true}');

    const catMatrix = readSiteFile('src/components/CatalogAvenuesMatrix.astro');
    const catIsland = readSiteFile('src/components/islands/CatalogFacetedIsland.astro');
    assert.ok(catMatrix.includes('data-cat-supply-filter') && (catMatrix + '\n' + catIsland).includes('matchesCatalogSupplyClassFilter'));
    assert.ok(catIsland.includes("spUrl.has('area')") && catIsland.includes("'vertical'"), 'Catálogo debe canonicalizar ?area= y ?avenida= hacia ?vertical=');

    const surfaceContract = readSiteFile('src/scripts/commercialSurfaceContract.js');
    const facetedVm = readSiteFile('src/scripts/catalogFacetedViewModel.js');
    assert.ok(surfaceContract.includes('Conminución y Clasificación') && surfaceContract.includes('Instrumentos de Laboratorio'));
    assert.ok(facetedVm.includes('Equipos de Laboratorio'));

    const home = readSiteFile('src/components/islands/HomeLandingIsland.astro');
    assert.ok(home.includes('area.slugEs') && home.includes('smat-home-intro-prose'));
  });

  it('Oráculo 9 (Verticales Adaptativas B1 / RC-3): Catalog-first (N>=2) + Split-hero (N=1), conteo dinámico y sin banner redundante en hero', () => {
    const vShell = readSiteFile('src/components/VerticalDepartmentShell.astro');
    assert.ok(vShell.includes('data-dept-mode="catalog-first"') && vShell.includes("areaId === 'flotacion' || areaSkus.length <= 1 ? 'split-hero'") && vShell.includes('data-vertical-handoff-strip={areaId}'), 'Verticales deben renderizar modo adaptable según N_area (split-hero para N=1)');
    assert.equal(vShell.includes('data-vertical-catalog-link'), false, 'Sin enlace circular heredado');
    assert.equal(vShell.includes('smat-vheader-media-link'), false, 'VerticalDepartmentShell sin enlace gráfico competidor');
    assert.equal(vShell.includes('<h2'), false, 'Sin doble <h2>');

    const flot = readSiteFile('src/components/islands/FlotationCalculatorIsland.astro');
    assert.equal(flot.includes('mecanismo-suspendido-flotacion-18sp.webp'), false, '/flotacion/ no debe clonar la foto del héroe split');
    assert.equal(flot.includes('showVerticalActions={true}'), false, 'FlotationCore sin botones competidores');

    for (const islRel of [
      'src/components/islands/PumpingHubIsland.astro',
      'src/components/islands/CycloneScreenIsland.astro',
      'src/components/islands/FlotationCalculatorIsland.astro',
      'src/components/islands/FiltrationCalculatorIsland.astro',
      'src/components/islands/ProcessControlIsland.astro',
    ]) {
      const src = readSiteFile(islRel);
      assert.ok(src.includes('getVerticalCatalogSubset('), `${islRel} debe calcular productCount dinámicamente`);
      assert.equal(/<div[^>]*wb-progressive-summary/.test(src), false, `${islRel} no debe usar div falso con .wb-progressive-summary`);
    }

    assert.equal(
      readSiteFile('src/components/islands/PumpingAssistantStratum2.astro').includes('atomic-silo-card'),
      false,
      'Sin tarjetas 5-5-4 clonadas dentro de PumpingAssistantStratum2',
    );
    assert.ok(readSiteFile('src/components/cores/InstrumentShell.astro').includes('<slot name="actions" />'));
  });

  it('Oráculo 10 (Checkout Aditivo & Acuse B2): Cero [data-private-hide], sticky móvil, y acuseActionBarBinder LCOM4=1', () => {
    const qwSrc = readSiteFile('src/components/QuoteWizard.astro');
    assert.equal(qwSrc.includes('data-private-hide'), false, 'QuoteWizard no debe ocultar #qw-cart-items-host con data-private-hide');
    assert.equal(qwSrc.includes('[data-private-mode="1"] [data-private-hide="1"]'), false);

    const privPanel = readSiteFile('src/components/QuotePrivateListPanel.astro');
    assert.ok(privPanel.includes('rows="2"') && privPanel.includes('min-height: 46px'));

    const cosSrc = readSiteFile('src/components/CheckoutOrderSummary.astro');
    assert.ok(cosSrc.includes('position: sticky;') && !cosSrc.includes('position: fixed;') && cosSrc.includes('max-width: 959px') && cosSrc.includes('bottom: 0;'));

    const binderPath = path.join(SITE_ROOT, 'src/scripts/acuseActionBarBinder.js');
    assert.ok(fs.existsSync(binderPath), 'acuseActionBarBinder.js debe existir como módulo LCOM4=1');
    assert.ok(readSiteFile('src/scripts/acuseSheetController.js').includes('bindAcuseActionBar'));

    const acuseIsland = readSiteFile('src/components/islands/AcuseSheetIsland.astro');
    assert.ok(acuseIsland.includes('btn-wa-acuse') && acuseIsland.indexOf('acuse-whatsapp-folio-link') < acuseIsland.indexOf('acuse-secondary-actions-row'));
  });

  it('Oráculo 11 (Satélites B3): Diagnóstico 100% foto real, puentes en /guias/ y /cobertura/, /contacto/ sin .vcf duplicado', () => {
    const diagJson = JSON.parse(readSiteFile('data/diagnostics.json'));
    for (const entry of diagJson.diagnostics) {
      assert.ok(entry.photo_webp && entry.photo_webp.endsWith('.webp'), `Diagnóstico ${entry.id} debe tener fotografía real .webp`);
    }
    const guiaSlug = readSiteFile('src/pages/guias/[slug].astro');
    assert.ok(guiaSlug.includes('data-guide-top-bridge') && guiaSlug.includes('/cotizar/?distrito='));
    const contacto = readSiteFile('src/pages/contacto.astro');
    assert.ok(contacto.includes('href="/cumplimiento/"') && !contacto.includes('id="contact-download-vcard-btn"'));
    assert.ok(readSiteFile('src/pages/nosotros.astro').includes('smat-about-narrative'));
    assert.ok(readSiteFile('src/pages/en/about.astro').includes('smat-about-narrative'));
    assert.ok(readSiteFile('src/pages/cobertura/index.astro').includes('data-cov-wa-corridor="1"'));
  });

  it('Oráculo 12 (Cierre quirúrgico Amazon-grade): Áreas unificadas, P&ID visible, Buy Box limpio, verticales sin doble foto y checkout fijo móvil', () => {
    const header = readSiteFile('src/components/Header.astro');
    assert.ok(header.includes('AREA_SIZER_LABELS') && !header.includes('Asistente:'), 'Header debe listar áreas limpias sin prefijo "Asistente:"');

    const catalog = readSiteFile('src/components/islands/CatalogFacetedIsland.astro');
    assert.ok(catalog.includes('id="catalog-jump-pid-btn"'), 'Catalogo debe ofrecer salto directo al Mapa P&ID');

    const buyBox = readSiteFile('src/components/ProductBuyBox.astro');
    assert.ok(!buyBox.includes('smat-slug-econ-anchor'), 'BuyBox no debe repetir ancla económica duplicada en 005M');

    const ctrl = readSiteFile('src/scripts/pdpBuyBoxController.js');
    const massBadgeCount = (ctrl.match(/massBadge\.textContent\s*=/g) || []).length;
    assert.strictEqual(massBadgeCount, 1, 'massBadge.textContent debe asignarse una sola vez');

    const acuse = readSiteFile('src/components/islands/AcuseSheetIsland.astro');
    assert.ok(acuse.includes('id="btn-download-vendor-json"') && acuse.includes('id="btn-download-vendor-vcf"') && !acuse.includes('download-vendor-vcard-btn'), 'Acuse expone alta de proveedor única .json/.vcf (.no-print)');

    const privPanel = readSiteFile('src/components/QuotePrivateListPanel.astro');
    assert.ok(!privPanel.includes('scrollIntoView'), 'QuotePrivateListPanel no debe desplazar la vista con scrollIntoView');

    const diagCard = readSiteFile('src/components/DiagnosticFailureCard.astro');
    assert.ok(diagCard.includes('height: 100%;'), 'DiagnosticFailureCard debe llenar 100% del contenedor sin franja gris');

    const checkoutSummary = readSiteFile('src/components/CheckoutOrderSummary.astro');
    assert.ok(
      checkoutSummary.includes('position: sticky;') &&
        checkoutSummary.includes('bottom: 0;') &&
        checkoutSummary.includes('grid-template-columns: 1.2fr 1fr;'),
      'CheckoutOrderSummary debe fijar barra móvil al fondo en 2 columnas sin ocluir #wb-email'
    );

    const qwSrc = readSiteFile('src/components/QuoteWizard.astro');
    assert.equal(qwSrc.includes('qw-stage1-omnibox-drawer'), false, 'RC-9: sin <details> buscador redundante en /cotizar/');
    assert.ok(readSiteFile('src/pages/nosotros.astro').includes('data-about-buyable-skus="1"'), 'RC-10a: /nosotros/ debe exponer SKUs comprables');
    assert.ok(readSiteFile('src/pages/en/about.astro').includes('data-about-buyable-skus="1"'), 'RC-10a: /en/about/ debe exponer SKUs comprables');
    assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/components/VerticalStorefrontSection.astro')), false, 'VerticalStorefrontSection eliminado como residuo');

    const smatPlantPattern = /\b(Planta Durango|Planta Central|Planta SMAT|nuestra planta|Durango Plant|Durango Facility)\b/i;
    for (const rel of [
      'src/components/Header.astro',
      'src/components/Footer.astro',
      'src/pages/nosotros.astro',
      'src/pages/en/about.astro',
      'src/components/ProductBuyBox.astro',
      'src/components/islands/HomeLandingIsland.astro',
      'src/pages/cumplimiento.astro',
      'src/pages/en/compliance.astro',
      'src/pages/cobertura/index.astro',
      'src/pages/en/coverage/index.astro',
    ]) {
      assert.equal(smatPlantPattern.test(readSiteFile(rel)), false, `${rel} debe referirse a SMAT como Almacén / Warehouse y no como Planta / Facility`);
    }
  });
});
