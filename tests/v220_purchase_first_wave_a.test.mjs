import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CHECKOUT_LANES,
  SUPPLY_REGIMES,
  isMadeToOrderRegime,
  normalizeCheckoutLane,
  normalizeSupplyRegime,
} from '../src/scripts/cartLineResolver.js';
import {
  formatAvailabilityBadgeHuman,
  formatCheckoutLaneHuman,
  SMAT_CART_LABELS,
} from '../src/scripts/i18nDomainLabels.js';
import { getQuickProductsCatalog, getSkuStorefrontAction } from '../src/scripts/quickProductsCatalog.js';
import { deriveCheckoutViewState } from '../src/scripts/quoteWizardController.js';
import { searchBilingualCatalogMatches, normalizeAndValidateSynonymGroups } from '../src/scripts/catalogOmniboxSearch.js';
import { renderCartLineItems } from '../src/scripts/cartLineItemsRenderer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function readSiteFile(relPath) {
  return fs.readFileSync(path.join(SITE_ROOT, relPath), 'utf8');
}

describe('V22 Wave A — Purchase-First Storefront, Cart Integrity & Checkout', () => {
  it('A03/A12: Zero double-add data-add-tray-sku on ProductStorefrontCard or bindAtomicPartTrayButtons on Home', () => {
    const cardSrc = readSiteFile('src/components/ProductStorefrontCard.astro');
    const homeSrc = readSiteFile('src/components/islands/HomeLandingIsland.astro');
    assert.equal(cardSrc.includes('data-add-tray-sku'), false, 'Bug #1 fix: ProductStorefrontCard must only emit data-quick-tray-add');
    assert.ok(cardSrc.includes('data-quick-tray-add'), 'ProductStorefrontCard must bind canonical data-quick-tray-add');
    assert.equal(homeSrc.includes('bindAtomicPartTrayButtons'), false, 'Bug #1 fix: HomeLandingIsland must not call legacy bindAtomicPartTrayButtons');
  });

  it('A02/A04: CHECKOUT_LANES normalizes ORDEN_COMPRA_SAP -> OC_SAP and supports EXPORT_USD', () => {
    assert.equal(normalizeCheckoutLane('ORDEN_COMPRA_SAP', 'es'), CHECKOUT_LANES.OC_SAP);
    assert.equal(normalizeCheckoutLane('OC_SAP', 'es'), 'OC_SAP');
    assert.equal(normalizeCheckoutLane('', 'en'), CHECKOUT_LANES.EXPORT_USD);
    assert.equal(normalizeCheckoutLane('', 'es'), CHECKOUT_LANES.DIRECT_CFDI);
    assert.ok(formatCheckoutLaneHuman('EXPORT_USD', 'en').includes('USD'));

    const qtraySrc = readSiteFile('src/components/QuickOrderTray.astro');
    assert.equal(qtraySrc.includes('data-qtray-lane'), false, 'V23 D02: los 3 carriles no deben duplicarse en QuickOrderTray');
    const qwSrc = readSiteFile('src/components/QuoteWizard.astro');
    assert.ok(qwSrc.includes('OC_SAP') && qwSrc.includes('EXPORT_USD'), 'QuoteWizard mantiene selector unico de carriles');
  });

  it('A02/A04/A06: SUPPLY_REGIMES & isMadeToOrderRegime trigger 50/50 terms on ingenieria_proyecto & FILT/FLOT', () => {
    assert.equal(normalizeSupplyRegime('ingenieria_proyecto'), SUPPLY_REGIMES.MADE_TO_ORDER);
    assert.equal(normalizeSupplyRegime('se_fabrica'), SUPPLY_REGIMES.MADE_TO_ORDER);
    assert.equal(normalizeSupplyRegime('cotizacion_directa'), SUPPLY_REGIMES.DIRECT_QUOTE);

    assert.equal(isMadeToOrderRegime({ skuId: 'SMAT-TRIT-QUIJADA', stockRegime: 'ingenieria_proyecto' }), true);
    assert.equal(isMadeToOrderRegime({ skuId: 'SMAT-FILT-CLOTH-PLATE', stockRegime: 'cotizacion_directa' }), true);
    assert.equal(isMadeToOrderRegime({ skuId: 'SMAT-PUMP-IMP-AH', stockRegime: 'cotizacion_directa' }), false);

    const badgeEs = formatAvailabilityBadgeHuman('cotizacion_directa', 'es');
    const badgeEn = formatAvailabilityBadgeHuman('ingenieria_proyecto', 'en');
    assert.equal(badgeEs.label.toLowerCase().includes('en stock'), false);
    assert.ok(badgeEs.label.includes('3–14'));
    assert.ok(badgeEn.label.includes('21–60'));
  });

  it('A05/A10: ProductDetailIsland strips human_verified_by from public payload, removes #print and promotes coupledSku', () => {
    const pdpSrc = readSiteFile('src/components/islands/ProductDetailIsland.astro');
    assert.equal(pdpSrc.includes('human_verified_by'), false, 'PDP public DOM must never expose internal human_verified_by');
    assert.equal(pdpSrc.includes('href="#print"'), false, 'Dead #print link removed from PDP');
    assert.equal(pdpSrc.includes('JrpReorderCore'), false, 'JRP moved post-folio to AcuseSheetIsland');
    assert.ok(pdpSrc.includes('data-coupled-inherited-variant'), 'Coupled companion promoted and synced with active variant');

    assert.equal(SMAT_CART_LABELS.es.headerLabel, 'Tu Requisición');
    assert.equal(SMAT_CART_LABELS.en.headerLabel, 'Your Requisition');
  });

  it('A06/A07/A08/A09: Header <=2 bands, zero local filter duplicate, anti-blind-add 2-mode storefront', () => {
    const headerSrc = readSiteFile('src/components/Header.astro');
    assert.equal(headerSrc.includes('header-omnibox-band'), false, 'Header Omnibox integrated cleanly without 3rd band');
    assert.ok(headerSrc.includes('header-omnibox-inline'));

    const catIsland = readSiteFile('src/components/islands/CatalogFacetedIsland.astro');
    assert.equal(catIsland.includes('catalog-local-filter-input'), false, 'Duplicate local filter input eliminated');
    assert.equal(catIsland.includes('Familias Comprables'), false, 'Internal PRD copy removed');

    const catalog = getQuickProductsCatalog();
    const impeller = catalog.find((s) => s.id === 'SMAT-PUMP-IMP-AH');
    const marcy = catalog.find((s) => s.id === 'SMAT-LAB-MARCY-1000');
    const actionImp = getSkuStorefrontAction(impeller, 'es');
    assert.equal(actionImp.kind, 'link', 'Configurable impeller must NOT allow blind add from card grid');
    assert.equal(actionImp.label, 'Elegir medida y material →');

    if (marcy && marcy.purchase_mode === 'fixed_unit') {
      const actionMarcy = getSkuStorefrontAction(marcy, 'es');
      assert.equal(actionMarcy.kind, 'add');
    }

    const omniboxHits = searchBilingualCatalogMatches('E4147', 'es').items;
    assert.ok(omniboxHits.length >= 1, 'Omnibox resolves E4147 alias');
    for (const hit of omniboxHits) {
      if (hit.buyMode !== 'fixed_unit') {
        assert.equal(hit.defaultSize, '', 'Omnibox must not blindly prefill sizes[0] for configurable SKUs');
      }
    }

    const directPrivView = deriveCheckoutViewState({ items: [], privatePartList: [], allowDirectPrivate: true });
    assert.equal(directPrivView.hasAny, true);
    assert.equal(directPrivView.showEmptyRecovery, false);
    assert.equal(directPrivView.showCheckoutPanels, true);

    const homeSrc = readSiteFile('src/components/islands/HomeLandingIsland.astro');
    const cardSrc = readSiteFile('src/components/ProductStorefrontCard.astro');
    assert.match(homeSrc, /const featuredIds = \[[\s\S]*?'SMAT-LAB-MARCY-1000'/);
    assert.equal((homeSrc.match(/Envío directo desde Durango/g) || []).length, 1);
    assert.equal(cardSrc.includes('tallas ·'), false, 'ProductStorefrontCard no debe mostrar "1 tallas"');
    assert.equal(cardSrc.includes('· {matsCount} mat.'), false, 'ProductStorefrontCard no debe emitir "· 1 mat." unitario');
    assert.ok(cardSrc.includes('smat-arrow-nowrap'));
    assert.throws(() => normalizeAndValidateSynonymGroups([['oem', ['warman clone']]]), /E_SYNONYM_OEM_LEAK/);

    const matrixSrc = readSiteFile('src/components/CatalogAvenuesMatrix.astro');
    assert.ok(matrixSrc.includes('id="catalog-total-sku-count"') && matrixSrc.includes('id="catalog-zero-results-rescue"'));
    assert.ok(matrixSrc.includes('searchBilingualCatalogMatches'), 'CatalogAvenuesMatrix debe compartir alias OC con Omnibox');

    const fakeUl = { innerHTML: '', querySelectorAll: () => [] };
    renderCartLineItems(fakeUl, [{ id: 'SMAT-PUMP-IMP-AH', skuId: 'SMAT-PUMP-IMP-AH', qty: 1 }], { lang: 'es', mode: 'checkout' });
    assert.ok(fakeUl.innerHTML.includes('class="smat-cart-line-thumb"') && fakeUl.innerHTML.includes('width="48"'));
    assert.equal(catIsland.includes('catalog-official-footer'), false, 'CatalogFacetedIsland no debe duplicar <footer>');
    assert.equal(catIsland.includes('data-pid-discovery-link'), false, 'V25 B07: Mapa P&ID movido fuera de /catalogo/ para priorizar card #1 above-the-fold');
    assert.ok(readSiteFile('src/pages/nosotros.astro').includes('catalog-circuit-navigator-drawer'));
    const footerSrc = readSiteFile('src/components/Footer.astro');
    assert.equal((footerSrc.match(/href=\{isEs \? '\/garantia\/'/g) || []).length, 1);
    assert.equal((footerSrc.match(/href=\{isEs \? '\/contacto\/'/g) || []).length, 1);
  });
});
