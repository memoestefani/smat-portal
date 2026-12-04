import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import rolesData from '../data/roles.json' with { type: 'json' };
import quickCatalog from '../data/quick_checkout_Catalog.json' with { type: 'json' };
import {
  buildAcuseViewModel,
} from '../src/scripts/acuseSheetController.js';
import { parseBomPasteInput } from '../src/scripts/bomPasteParser.js';
import { buildCatalogFacetedViewModel } from '../src/scripts/catalogFacetedViewModel.js';
import {
  buildBomPasteViewModel,
  buildMetrologyViewModel,
  buildTribologyAssemblyViewModel,
  projectViewModelToDom,
} from '../src/scripts/instrumentViewModels.js';
import {
  resolvePumpingTabDeepLink,
} from '../src/scripts/pumpingTabRouter.js';
import {
  buildCmuPrioritySubjectLine,
  computeCmuPriorityDescriptor,
} from '../src/scripts/requisitionTrayBus.js';
import {
  isCommittedCartActive,
} from '../src/scripts/rfqSessionStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function walkFiles(dirPath, exts) {
  const out = [];
  if (!fs.existsSync(dirPath)) return out;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

test('V58-G1: Zero Phantom DOM IDs across scripts vs components & live #wb-jrp-daily-hours', () => {
  const purgedPhantoms = [
    'trib-vtip-ms',
    'trib-branch',
    'cyc-res-recovery',
    'cyc-res-action',
    'csr-weibull-out',
    'filt-res-secondary',
    'filt-timoshenko-readout',
    'met-sg-input',
  ];

  const scriptFiles = walkFiles(path.join(SITE_ROOT, 'src/scripts'), ['.js']);
  for (const file of scriptFiles) {
    const code = fs.readFileSync(file, 'utf8');
    for (const ghost of purgedPhantoms) {
      assert.equal(
        code.includes(ghost),
        false,
        `Purged phantom ID '${ghost}' must not reappear in ${path.relative(SITE_ROOT, file)}`
      );
    }
  }

  const componentCorpus = walkFiles(path.join(SITE_ROOT, 'src/components'), ['.astro'])
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');

  for (const bridgeRel of [
    'src/scripts/pumpingSealAndTribologyCalculators.js',
    'src/scripts/cycloneScreenBridge.js',
    'src/scripts/flotationFiltrationBridge.js',
    'src/scripts/catalogDropInAndJrpProjector.js',
  ]) {
    const code = fs.readFileSync(path.join(SITE_ROOT, bridgeRel), 'utf8');
    const idMatches = [...code.matchAll(/querySelector(?:All)?\(['"`]#([a-z0-9-]+)['"`]\)|getElementById\(['"`]([a-z0-9-]+)['"`]\)/gi)];
    for (const m of idMatches) {
      const targetId = m[1] || m[2];
      if (!targetId) continue;
      assert.ok(
        componentCorpus.includes(`id="${targetId}"`) || componentCorpus.includes(`id='${targetId}'`),
        `Referenced DOM ID '#${targetId}' in ${bridgeRel} must exist in src/components/*.astro`
      );
    }
  }

  const qwSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/QuoteWizard.astro'), 'utf8');
  const jrpCoreSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/cores/JrpReorderCore.astro'), 'utf8');
  const bindingsSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/wizardEventBindings.js'), 'utf8');
  assert.ok(jrpCoreSrc.includes('id="wb-jrp-daily-hours"'));
  assert.equal(qwSrc.includes('id="wb-jrp-daily-hours"'), false, 'V23 D06: JRP no debe duplicarse en QuoteWizard');
  assert.equal(bindingsSrc.includes('wb-jrp-daily-hours'), false);
});

test('V58-G2: Native InstrumentShell visual order (no Flexbox order:) & preserved SI typography', () => {
  const css = fs.readFileSync(path.join(SITE_ROOT, 'src/styles/cores-apple.css'), 'utf8');
  const inputsBlock = css.match(/\.smat-instrument-inputs\s*\{[^}]*\}/)?.[0] || '';
  const verdictBlock = css.match(/\.smat-instrument-verdict\s*\{[^}]*\}/)?.[0] || '';
  const kpiStrongBlock = css.match(/\.instrument-kpi-cell\s+strong\s*\{[^}]*\}/)?.[0] || '';

  assert.ok(inputsBlock.length > 0 && verdictBlock.length > 0);
  assert.equal(/\border\s*:/.test(inputsBlock), false, '.smat-instrument-inputs must not use Flexbox order:');
  assert.equal(/\border\s*:/.test(verdictBlock), false, '.smat-instrument-verdict must not use Flexbox order:');
  assert.equal(/text-transform\s*:\s*uppercase/.test(kpiStrongBlock), false, '.instrument-kpi-cell strong must preserve SI symbol case');
});

test('V58-G3: Runtime EMPTY Guard, bilingual roles/catalog, reactive ViewModels & pumpingTabRouter', () => {
  const emptyEs = buildCmuPrioritySubjectLine({ items: [] }, { lang: 'es' });
  const emptyEn = buildCmuPrioritySubjectLine({ items: [] }, { lang: 'en' });
  for (const str of [emptyEs, emptyEn]) {
    assert.equal(/PARO DE L[IÍ]NEA|1 SKU|SMAT-23FC-5C55|P1-PARO-PLANTA/i.test(str), false, `Empty line leaked: ${str}`);
  }

  const emptyDescEn = computeCmuPriorityDescriptor({ items: [], lang: 'en' });
  assert.equal(emptyDescEn.cmuScore, 0);
  assert.equal(emptyDescEn.priorityCode.includes('PARO'), false);

  const urgentDescEn = computeCmuPriorityDescriptor({
    items: [{ id: 'X', qty: 1 }],
    criticalityMode: 'PARO_DE_LINEA',
    lang: 'en',
  });
  assert.equal(urgentDescEn.priorityCode, 'P1-LINE-STOP');

  const tribVm = buildTribologyAssemblyViewModel(
    { d80Um: 950, u2Ms: 28.5, ph: 7, material: 'ceramica_sic', series: '6x4', impellerDiameterMm: 381 },
    'es'
  );
  assert.ok(Array.isArray(tribVm.primaryKpis) && tribVm.primaryKpis.length >= 3);
  assert.ok(tribVm.technicalDetails.length > 0);

  const slotList = [
    { getAttribute: (k) => (k === 'data-vm-slot' ? 'headline' : null), textContent: '' },
    { getAttribute: (k) => (k === 'data-vm-slot' ? 'collisionAlert' : null), textContent: '', classList: { toggle() { } } },
  ];
  const mockRoot = {
    querySelectorAll(sel) {
      return sel === '[data-vm-slot]' ? slotList : [];
    },
    querySelector(sel) {
      const m = sel.match(/\[data-vm-slot="([^"]+)"\]/);
      return m ? slotList.find((el) => el.getAttribute('data-vm-slot') === m[1]) || null : null;
    },
  };
  const projCount = projectViewModelToDom(mockRoot, tribVm);
  assert.ok(projCount >= 2);
  assert.ok(slotList[0].textContent.length > 0);

  const metVm = buildMetrologyViewModel({ topSizeD95Mm: 9.5, liberationSizeMicrons: 105 }, 'en');
  assert.ok(metVm.gyRecommendation && metVm.gyRecommendation.length > 5);
  assert.equal(metVm.gyRecommendation.includes('Pierre Gy'), false);
  assert.equal(metVm.gyRecommendation.includes("y'="), false);

  const bomVm = buildBomPasteViewModel(parseBomPasteInput('SMAT-PUMP-WETKIT-554 2\nUNKNOWN-PART-999'), 'es');
  assert.equal(bomVm.matchedCount, 1);
  assert.equal(bomVm.unmatchedCount, 1);

  assert.equal(resolvePumpingTabDeepLink('?tab=seals&sub=bearing')?.subTab, 'bearing');
  assert.equal(resolvePumpingTabDeepLink('?tab=tribology&focus=liners')?.focus, 'liners');
  assert.equal(resolvePumpingTabDeepLink('', '#como-se-arma-una-bomba')?.station, 'assembly');

  const catVmEn = buildCatalogFacetedViewModel({ rolesData, catalogSkus: quickCatalog, locale: 'en' });
  assert.equal(catVmEn.bombeoPowerRange, undefined, 'INV-ERG-26: bombeoPowerRange no proyectado eliminado');
  assert.ok(catVmEn.totalCatalogSkusCount >= 23 && catVmEn.catalogIntegrity.valid);

  const summarySrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/CheckoutOrderSummary.astro'), 'utf8');
  assert.equal(summarySrc.includes('40,000 USD'), false);
  const acuseCtrl = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/acuseSheetController.js'), 'utf8');
  assert.equal(acuseCtrl.includes('isEmptyRequisition'), true);
  assert.ok(acuseCtrl.includes('hideEmptyGuide'));
  assert.equal(acuseCtrl.includes('formatAcuseTrayRowHtml'), true);

  assert.equal(
    isCommittedCartActive({ items: [], stationSnapshots: { pumping: { passive: true, flowM3H: 200 } } }, ''),
    false,
    'Telemetría pasiva sin partidas no debe activar el carrito'
  );
  assert.equal(
    isCommittedCartActive({ items: [{ skuId: 'SMAT-PUMP-6X4-WETKIT', qty: 1 }] }, ''),
    true
  );
  assert.equal(isCommittedCartActive({ items: [] }, '?sku=SMAT-CYC-D6-D20'), true);
  assert.equal(buildAcuseViewModel({ items: [], locale: 'es' }).isEmptyRequisition, true);
});

test('V58-G4: Mobile Menu, 1-Screen Adaptive Checkout, Pumping Station 4 & SSOT Surface', () => {
  const headerSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/Header.astro'), 'utf8');
  const globalCss = fs.readFileSync(path.join(SITE_ROOT, 'src/styles/global.css'), 'utf8');
  assert.ok(headerSrc.includes('id="header-mobile-menu"'));
  assert.ok(headerSrc.includes('Menú') && headerSrc.includes('Menu'));
  assert.ok(globalCss.includes('.header-mobile-trigger'));

  const qwSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/QuoteWizard.astro'), 'utf8');
  assert.equal(qwSrc.includes('id="qw-stepper-bar"'), false, 'QuoteWizard no debe mostrar barra muerta de 3 tabs');
  assert.ok(qwSrc.includes('id="qw-empty-state-card"') && qwSrc.includes('data-open-private-list="1"'));
  assert.ok(qwSrc.includes('wb-mining-unit-select') && qwSrc.includes('id="qw-private-parts-input"'));
  assert.ok(qwSrc.includes('id="attached-station-snapshots-list"'));

  const pumpingSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/islands/PumpingAssistantStratum2.astro'), 'utf8');
  const pumpingCtrlSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/scripts/pumpingStratum2Controller.js'), 'utf8');
  assert.ok(pumpingSrc.includes('pumpingStratum2Controller.js'));
  assert.ok(pumpingCtrlSrc.includes('pumpingTabRouter.js'));
  assert.ok(pumpingSrc.includes('id="pumping-assembly-station"'));
  assert.ok(pumpingSrc.includes('id="bombeo-calculator-accordion"'));
  for (const [rel, accId] of [
    ['src/components/islands/PumpingAssistantStratum2.astro', 'bombeo-calculator-accordion'],
    ['src/components/islands/CycloneScreenIsland.astro', 'cyc-sim-accordion'],
  ]) {
    const src = fs.readFileSync(path.join(SITE_ROOT, rel), 'utf8');
    const tagMatch = src.match(new RegExp(`<(?:details|section|div)[^>]*id="${accId}"[^>]*>`));
    assert.ok(tagMatch, `${rel} debe declarar calculadora #${accId}`);
  }
  for (const [rel, accId] of [
    ['src/components/islands/FiltrationCalculatorIsland.astro', 'filt-sim-accordion'],
    ['src/components/islands/FlotationCalculatorIsland.astro', 'flot-sim-accordion'],
  ]) {
    const src = fs.readFileSync(path.join(SITE_ROOT, rel), 'utf8');
    const tagMatch = src.match(new RegExp(`<(?:details|section|div)[^>]*id="${accId}"[^>]*>`));
    assert.ok(tagMatch, `${rel} debe declarar calculadora #${accId}`);
  }

  const summaryCheckSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/CheckoutOrderSummary.astro'), 'utf8');
  assert.equal(summaryCheckSrc.includes('SMAT-PUMP-6X4-WETKIT'), false, 'CheckoutOrderSummary SSR vacío no debe inyectar SKU sintético');
  assert.equal(summaryCheckSrc.includes('Kit Extremo Húmedo Completo'), false, 'CheckoutOrderSummary SSR vacío no debe inyectar ficha sintética');
  assert.equal(summaryCheckSrc.includes('wb-whatsapp-btn'), false, 'D06: CheckoutOrderSummary no debe duplicar WhatsApp sobre #stage-3');
  assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/components/LiveEngineeringDossier.astro')), false, 'DEBRIS-V25: LiveEngineeringDossier.astro debe haberse eliminado');
  assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/scripts/wizardDossierProjector.js')), false, 'DEBRIS-V25: wizardDossierProjector.js debe haberse eliminado');
  assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/scripts/quoteDossierRenderer.js')), false, 'DEBRIS-V24-A06: quoteDossierRenderer.js debe haberse eliminado');
  assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/scripts/emptyRequisitionGate.js')), false, 'DEBRIS-V24-A02: emptyRequisitionGate.js debe estar absorbido en rfqSessionStore.js');

  assert.equal(fs.existsSync(path.join(SITE_ROOT, 'src/pages/catalogo/[code].astro')), false);
  assert.equal(fs.existsSync(path.join(SITE_ROOT, 'data/atomic_parts.json')), false);
  const buyBoxSrc = fs.readFileSync(path.join(SITE_ROOT, 'src/components/ProductBuyBox.astro'), 'utf8');
  assert.ok(buyBoxSrc.includes('slug-size-select') && buyBoxSrc.includes('smat-slug-mat-select'));

  const distEnQuote = path.join(SITE_ROOT, 'dist/en/quote/index.html');
  if (fs.existsSync(distEnQuote)) {
    const html = fs.readFileSync(distEnQuote, 'utf8');
    assert.equal(html.includes('P1-PARO-PLANTA'), false);
    assert.equal(html.includes('≥ 650 HB (60–62 HRC)'), false);
  }
});
