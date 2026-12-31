import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getCatalogVisibilityCounts,
  getQuickProductsCatalog,
  getVerticalCatalogSubset,
  verifyCatalogReferentialIntegrity,
} from '../src/scripts/quickProductsCatalog.js';
import { formatImageOriginLabel } from '../src/scripts/variantConstraintEngine.js';
import {
  buildLineKey,
  normalizeUnitWeightKg,
  summarizeCartMassAndFreight,
} from '../src/scripts/cartLineResolver.js';
import {
  buildFullQuoteOutboxPayload,
  buildWhatsappOrderUrl,
} from '../src/scripts/quoteOutboxDomBinder.js';
import { formatNioshErgonomicStatus } from '../src/scripts/districtProfilesAndSkuCatalog.js';
import { searchBilingualCatalogMatches } from '../src/scripts/catalogOmniboxSearch.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function readSiteFile(relPath) {
  return fs.readFileSync(path.join(SITE_ROOT, relPath), 'utf8');
}

describe('V18 Amazon M&A — Paridad 23/23, Verdad Fotográfica, Variantes en Carrito y 1-Screen Checkout', () => {
  it('D06/D12: Paridad 23/23 SKUs verificados (17 foto real + 6 ilustración técnica honesta) y rescate /flotacion/', () => {
    const counts = getCatalogVisibilityCounts();
    assert.equal(counts.totalCount, 23);
    assert.equal(counts.publicCount, 23);
    assert.equal(counts.rfqOnlyCount, 0);
    assert.ok(counts.byBucket.flotacion >= 1, 'Flotación debe tener al menos 1 SKU navegable en filtro');

    const catMatrix = readSiteFile('src/components/CatalogAvenuesMatrix.astro');
    assert.ok(catMatrix.includes('isCatalogPublicPhotoVerified'), 'Grid principal debe filtrar fail-closed por verdad visual');
    assert.ok(catMatrix.includes('id="catalog-rfq-direct-list"'), 'Bloque RFQ textual se conserva para futuros SKUs sin imagen');

    const cardSrc = readSiteFile('src/components/ProductStorefrontCard.astro');
    assert.ok(cardSrc.includes('Ilustración técnica') && cardSrc.includes('data-origin-badge="technical_cad"'), 'Tarjetas technical_cad deben exhibir etiqueta honesta');

    const catalogRaw = JSON.parse(readSiteFile('data/quick_checkout_Catalog.json'));
    const techCadSkus = catalogRaw.filter((s) => s.image_origin === 'technical_cad');
    assert.equal(techCadSkus.length, 7, 'Exactamente 7 SKUs deben usar ilustración técnica honesta');

    const flotSubset = getVerticalCatalogSubset('flotacion');
    assert.ok(flotSubset.some((s) => s.id === 'SMAT-FLOT-MECH-18SP'));

    const flotIsland = readSiteFile('src/components/islands/FlotationCalculatorIsland.astro');
    assert.equal(flotIsland.includes("catalog_visibility !== 'rfq_list_only'"), false, 'FlotationCalculatorIsland no debe ocultar SKUs');

    const ref = verifyCatalogReferentialIntegrity();
    assert.equal(ref.valid, true);
    assert.equal('atomicPartCount' in ref, false, 'Campo muerto INV-ERG-26 podado');

    const catalog = getQuickProductsCatalog();
    assert.equal('default_variant' in catalog[0], false, 'Campo muerto default_variant podado');
    assert.equal('avenueMeta' in catalog[0], false, 'Campo muerto avenueMeta podado');
  });

  it('D03/D07/D10: Etiqueta fotográfica honesta pendiente Don Guillermo, cero materiales fantasma y alias mexicanos', () => {
    const pendingLabelEs = formatImageOriginLabel('durango_real', 'es', 'pendiente_don_guillermo');
    assert.equal(pendingLabelEs.includes('Almacén Durango'), false, 'No puede afirmar Almacén Durango sin firma');
    assert.equal(pendingLabelEs, 'Vista verificada de refacción');

    const approvedLabelEs = formatImageOriginLabel('durango_real', 'es', 'approved_don_guillermo_2026-12-03');
    assert.equal(approvedLabelEs, 'Fotografía · Almacén Durango');

    const catalog = JSON.parse(readSiteFile('data/quick_checkout_Catalog.json'));
    const byId = new Map(catalog.map((s) => [s.id, s]));

    const vaso = byId.get('SMAT-LAB-VASO-1000');
    const marcy = byId.get('SMAT-LAB-MARCY-1000');
    const plato = byId.get('SMAT-LAB-PLATO-TENT');
    assert.equal(vaso.available_materials.includes('Acrílico'), false);
    assert.equal(marcy.available_materials.includes('Acrílico'), false);
    assert.equal(plato.available_materials.includes('POLIMERO-14IN'), false);
    assert.ok(Array.isArray(byId.get('SMAT-PUMP-LINERS-AH').search_aliases_es));
    assert.ok(byId.get('SMAT-PUMP-LINERS-AH').search_aliases_es.includes('Laina succión'));
  });

  it('D08/D09/D11/D14: Carrito por variante (lineKey), peso nullable, payload outbox y vitrina diferenciada', () => {
    assert.notEqual(
      buildLineKey({ skuId: 'SMAT-PUMP-IMP-AH', size: '3x2', material: 'A05' }),
      buildLineKey({ skuId: 'SMAT-PUMP-IMP-AH', size: '4x3', material: 'R55' })
    );
    assert.equal(normalizeUnitWeightKg(undefined), null);
    assert.equal(normalizeUnitWeightKg(15), 15);

    const massCheck = summarizeCartMassAndFreight([
      { skuId: 'SMAT-PUMP-IMP-AH', qty: 1, unitWeightKg: 18 },
      { skuId: 'SMAT-LAB-PULV-DISC', qty: 1, unitWeightKg: null },
    ]);
    assert.equal(massCheck.hasUnknownMass, true);
    assert.equal(massCheck.showExpressFreightBadge, false);

    const payload = buildFullQuoteOutboxPayload({
      folio: 'SMAT-2026-V18',
      name: 'Ing. Ruiz',
      company: 'Minera Norte',
      phone: '6181000000',
      email: 'compras@minanorte.mx',
      details: 'Bomba 4x3',
      items: [{ skuId: 'SMAT-PUMP-IMP-AH', size: '4x3', material: 'R55', qty: 2, unitWeightKg: null }],
      privatePartList: ['E4147A05 x 1'],
      lang: 'es',
    });
    assert.equal(payload.items.length, 1);
    assert.ok(buildWhatsappOrderUrl(payload).startsWith('https://wa.me/526183670664?text='));

    const traySrc = readSiteFile('src/components/QuickOrderTray.astro');
    assert.ok(traySrc.includes('smat-qtray-item-top') && traySrc.includes('smat-qtray-pdf-link'), 'V31-A04: Bandeja rápida 2 filas y CTA primario a /cotizar/');
    assert.ok(traySrc.includes('smat-qtray-share-btn'), 'Bandeja rápida debe exponer Compartir enlace a Compras');
    assert.ok(traySrc.includes('smat-qtray-continue-btn'), 'Bandeja rápida debe permitir Seguir agregando');

    const cardSrc = readSiteFile('src/components/ProductStorefrontCard.astro');
    assert.equal(cardSrc.includes('|| 15'), false, 'ProductStorefrontCard no debe inyectar fallback 15 kg');
    assert.ok(cardSrc.includes('smat-sf-btn-config'), 'Debe diferenciar botón sólido vs configurar outline');
  });

  it('D11/D12/D13/D15: 4 bandas neutras sin rojo, visor móvil 4:3, omnibox miniatura/alias y consolidación 15 suites', () => {
    const bandHeavy = formatNioshErgonomicStatus(220, 'es');
    assert.equal(bandHeavy.cssTone, 'neutral');
    assert.equal(bandHeavy.badgeText.includes('LI_eje'), false);
    assert.equal(formatNioshErgonomicStatus(18, 'es').cssTone, 'safe');

    const slugCss = readSiteFile('src/styles/productSlugSolar.css');
    assert.equal(slugCss.includes('max-height: 150px'), false);
    assert.equal(slugCss.includes('#dc2626'), false);

    const qcardSrc = readSiteFile('src/components/ProductQuickCard.astro');
    assert.equal(qcardSrc.includes('max-height: 150px'), false);
    assert.equal(qcardSrc.includes("mode === 'card'"), false);

    const lainaHits = searchBilingualCatalogMatches('laina', 'es').items;
    const fplHits = searchBilingualCatalogMatches('plato fpl', 'es').items;
    assert.ok(lainaHits.length >= 1 && lainaHits[0].thumbSrc, 'Omnibox debe resolver "laina" con miniatura');
    assert.ok(fplHits.length >= 1 && fplHits[0].code === 'SMAT-PUMP-LINERS-AH');

    assert.equal(readSiteFile('src/pages/cumplimiento.astro').includes('almacen-filtro-prensa-planta.webp'), false);
    assert.equal(readSiteFile('src/pages/en/compliance.astro').includes('almacen-filtro-prensa-planta.webp'), false);
    assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/scripts/homeAndEquipmentCatalogFilter.js')), false);
    assert.ok(fs.existsSync(path.join(SITE_ROOT, 'src/components/ProductSeoKnowledgeBlock.astro')));
    assert.equal(fs.existsSync(path.join(SITE_ROOT, 'public/smat-indexnow-key.txt')), false);

    assert.equal(readSiteFile('src/components/islands/HomeLandingIsland.astro').includes('con fotos'), false);
    assert.equal(readSiteFile('src/components/islands/HomeLandingIsland.astro').includes('photo catalog'), false);
    assert.ok(readSiteFile('src/scripts/i18nDomainLabels.js').toLowerCase().includes('bajo pedido'));
    assert.equal(readSiteFile('src/components/CatalogAvenuesMatrix.astro').includes('catalog-availability-select'), false);
    const flotSrc = readSiteFile('src/components/islands/FlotationCalculatorIsland.astro');
    const vShellSrc = readSiteFile('src/components/VerticalDepartmentShell.astro');
    assert.ok(!flotSrc.includes('<VerticalStorefrontSection'), 'Verticales no deben clonar rejilla de tienda');
    assert.ok(flotSrc.includes('<VerticalDepartmentShell') && flotSrc.includes('flot-sim-accordion'), 'RC-3: VerticalDepartmentShell monta FlotationCore para Flotación');
    assert.ok(vShellSrc.includes('data-dept-mode="catalog-first"') && vShellSrc.includes('data-dept-mode="split-hero"') && vShellSrc.includes('data-vertical-handoff-strip={areaId}'));
    assert.equal(readSiteFile('src/components/islands/PumpingAssistantStratum2.astro').includes('<details class="wb-progressive-drawer smat-sim-accordion" id="bombeo-calculator-accordion"'), false);

    const testFiles = fs.readdirSync(path.join(SITE_ROOT, 'tests')).filter((f) => f.endsWith('.test.mjs'));
    assert.ok(testFiles.length >= 12, `Suite mínima >= 12 archivos vigentes tras consolidar MA26 (v50/v51/v59), actual: ${testFiles.length}`);
  });

  it('V26 A15/A17: Copy libre de jerga interna y cero debris photo_signoff en .cache o tools', () => {
    for (const rel of [
      'src/components/PumpAssemblyReport.astro',
      'src/pages/contacto.astro',
      'src/pages/cumplimiento.astro',
      'src/pages/garantia.astro',
      'src/pages/nosotros.astro',
      'src/pages/en/contact.astro',
      'src/pages/en/compliance.astro',
      'src/pages/en/warranty.astro',
      'src/pages/en/about.astro',
    ]) {
      const content = readSiteFile(rel);
      assert.equal(content.includes('Buy Box'), false, `${rel} no debe exponer "Buy Box" en UI`);
      assert.equal(content.includes('0.78x'), false, `${rel} no debe exponer "0.78x" en UI`);
      assert.equal(content.includes('Catálogo Comprable'), false, `${rel} no debe exponer "Catálogo Comprable"`);
      assert.equal(content.includes('Shoppable Catalog'), false, `${rel} no debe exponer "Shoppable Catalog"`);
    }
    assert.equal(fs.existsSync(path.join(SITE_ROOT, 'tools/build_don_manuel_photo_signoff.mjs')), false);
    const cacheDir = path.join(SITE_ROOT, '.cache');
    if (fs.existsSync(cacheDir)) {
      const signoffs = fs.readdirSync(cacheDir).filter((f) => f.includes('photo_signoff'));
      assert.equal(signoffs.length, 0, 'No deben persistir archivos temporales photo_signoff en .cache/');
    }
    assert.ok(fs.existsSync(path.join(SITE_ROOT, 'src/components/BuyBoxTradeInPanel.astro')), 'V27-A13: panel Trade-In extraído');
    assert.ok(readSiteFile('src/components/ProductBuyBox.astro').includes('data-pdp-vertical={skuVertical}'));
    assert.ok(readSiteFile('src/components/ProductBuyBox.astro').includes('data-pdp-trust-proofs="1"'));
    assert.ok(readSiteFile('src/components/CheckoutOrderSummary.astro').includes('data-cos-trust-proofs="1"'));
    const homeSrcV29 = readSiteFile('src/components/islands/HomeLandingIsland.astro');
    assert.ok(homeSrcV29.includes('data-home-area-chip=') && homeSrcV29.includes('aspect-ratio: 16 / 10'));
    assert.ok(readSiteFile('src/server/rfqEdgeHelpers.js').includes('sendZeroCookieTelemetryBeacon'));
    assert.ok(readSiteFile('src/scripts/telemetryEventContract.js').includes('ALLOWED_FUNNEL_EVENTS'));
  });
});
