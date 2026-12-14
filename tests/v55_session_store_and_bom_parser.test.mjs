import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  RFQ_SESSION_STORAGE_KEY,
  COMMERCIAL_LINE_SCHEMA_VERSION,
  addTrayItem,
  applyPrivatePasteBatch,
  buildShareableRfqUrl,
  clearRfqSession,
  getTrayState,
  hydrateRfqSessionFromUrl,
  isFieldUserDirty,
  loadRfqSession,
  markFieldUserDirty,
  mergeCartLineItemsMonotonic,
  migrateLegacyCartArray,
  removeTrayItem,
  resolveEmptyRequisitionViewState,
  saveRfqSession,
  shouldSuppressEmptyFolio,
  updateTrayItemQty,
  validateEngineeringMemo,
} from '../src/scripts/requisitionCartCore.js';
import {
  EPHEMERAL_TELEMETRY_KEY,
  saveEngineeringContextSnapshot,
} from '../src/scripts/ephemeralTelemetryStore.js';
import { reduceOrderState } from '../src/scripts/rfqOrderReducer.js';
import {
  RFQ_SHARE_MAX_CHARS,
  decodeRfqSharePayload,
  encodeRfqSharePayload,
} from '../src/scripts/rfqShareCodec.js';
import { parseBomPasteInput } from '../src/scripts/bomPasteParser.js';
import { loadOemHashIndex, lookupOemHashSync } from '../src/scripts/dropInEquivalenceGuard.js';
import {
  MINING_GROUPS_CATALOG,
  MINING_UNITS_COUNT,
  findMiningUnitByName,
} from '../src/scripts/wizardCatalogData.js';
import {
  findMiningGroupById,
  normalizeOutboxStatus,
} from '../src/server/rfqEdgeHelpers.js';
import { ENGINE_SCHEMA_REGISTRY } from '../src/scripts/engineSchemaRegistry.js';
import { getDomainRouteMode } from '../src/scripts/domainDomBinder.js';
import { calculateThreeCupMarcyCycloneBalance } from '../src/scripts/slurryEngine.js';
import {
  EXPRESS_FREIGHT_LIMIT_KG,
  LTL_FREIGHT_LIMIT_KG,
  buildLineKey,
  buildVariantUrl,
  classifyFreightBand,
  normalizeUnitWeightKg,
  resolveCatalogMassKg,
  summarizeCartMassAndFreight,
} from '../src/scripts/cartLineResolver.js';
import {
  OUTBOX_STATUS,
  canTransition,
  isPendingOutboxStatus,
} from '../src/scripts/leadOutboxStateMachine.js';
import {
  generateDeterministicFolio,
  validateOrderForCheckout,
} from '../src/scripts/rfqOrderReducer.js';
import { resolveCalculatedKitFromState } from '../src/scripts/verticalCalculatedKitResolver.js';

function installStorageStub() {
  const localMap = new Map();
  const sessionMap = new Map();
  globalThis.window = {
    location: { origin: 'https://www.smatminerals.com', search: '' },
    localStorage: {
      getItem: (k) => (localMap.has(k) ? localMap.get(k) : null),
      setItem: (k, v) => localMap.set(k, String(v)),
      removeItem: (k) => localMap.delete(k),
    },
    sessionStorage: {
      getItem: (k) => (sessionMap.has(k) ? sessionMap.get(k) : null),
      setItem: (k, v) => sessionMap.set(k, String(v)),
      removeItem: (k) => sessionMap.delete(k),
    },
    dispatchEvent: () => true,
  };
  return { localMap, sessionMap };
}

test('SLICE-V55-05: requisitionCartCore + rfqShareCodec v4 round-trip, dirty-flag, aislamiento efímero y enlace compartible', () => {
  const { localMap, sessionMap } = installStorageStub();
  clearRfqSession();
  addTrayItem({ skuId: 'SMAT-PUMP-6X4-WETKIT', qty: 2, circuit: 'bombeo' });
  saveEngineeringContextSnapshot('pumping', { flowM3H: 210, criticalVelocityMs: 3.15 });
  assert.ok(sessionMap.has(EPHEMERAL_TELEMETRY_KEY), 'Simulacion efimera vive en sessionStorage sin contaminar committedRfq');
  saveRfqSession({ stationSnapshots: { pumping: { flowM3H: 210, criticalVelocityMs: 3.15 } } });
  markFieldUserDirty('company');

  const stored = JSON.parse(localMap.get(RFQ_SESSION_STORAGE_KEY));
  assert.equal(stored.version, 3);
  assert.equal(stored.items[0].qty, 2);
  assert.equal(isFieldUserDirty('company', stored), true);

  const shareSession = {
    ...stored,
    coreReturnEnabled: true,
    items: [{ skuId: 'SMAT-PUMP-BRG-005M', qty: 2, criticalityMode: 'PARO_DE_LINEA', size: 'E', material: 'GGG40', tradeInMode: true }],
    privatePartList: ['E4147 A05 x2'],
  };
  const token = encodeRfqSharePayload(shareSession);
  assert.ok(token.length > 20 && token.length <= RFQ_SHARE_MAX_CHARS);
  const decoded = decodeRfqSharePayload(token);
  assert.equal(decoded.version, 4);
  assert.equal(decoded.items[0].skuId, 'SMAT-PUMP-BRG-005M');
  assert.equal(decoded.items[0].size, 'E');
  assert.equal(decoded.items[0].material, 'GGG40');
  assert.equal(decoded.items[0].tradeInMode, true);
  assert.deepEqual(decoded.privatePartList, ['E4147 A05 x2']);
  assert.equal(decoded.stationSnapshots.pumping.flowM3H, 210);
  assert.equal(decodeRfqSharePayload('!!!bad_token!!!'), null);

  const shareUrl = buildShareableRfqUrl({ lang: 'es' });
  assert.ok(shareUrl.startsWith('https://www.smatminerals.com/cotizar/?rfq_v4='));

  clearRfqSession();
  const query = shareUrl.slice(shareUrl.indexOf('?'), shareUrl.indexOf('#'));
  const hydrated = hydrateRfqSessionFromUrl(query);
  assert.equal(hydrated.hydrated, true);
  assert.equal(loadRfqSession().items[0].qty, 2);

  applyPrivatePasteBatch({ unmatched: ['C2017MR55 x 2', 'D4147A05 x 1'], rawText: 'C2017MR55 x 2\nD4147A05 x 1' });
  assert.deepEqual(loadRfqSession().privatePartList, ['C2017MR55 x 2', 'D4147A05 x 1']);
  const privHydrated = hydrateRfqSessionFromUrl('?private_code=E4147A05');
  assert.equal(privHydrated.hydrated, true);
  assert.ok(loadRfqSession().privatePartList.includes('E4147A05'));
});

test('SLICE-V55-06: bomPasteParser tolera BOM UTF-8 y Excel/TSV; wizardCatalogData expone 52 unidades mineras', () => {
  assert.equal(MINING_GROUPS_CATALOG.length, 25);
  assert.equal(MINING_UNITS_COUNT, 52);
  const fresnillo = findMiningGroupById('fresnillo-plc');
  assert.ok(fresnillo && findMiningUnitByName('fresnillo-plc', 'Saucito'));

  const pasted = '\uFEFFSKU,Cantidad\nSMAT-PUMP-WETKIT-554\t3\n4x SMAT-CYC-D6-D20\nUNKNOWN-PART-999';
  const parsed = parseBomPasteInput(pasted);
  assert.equal(parsed.matched.length, 2);
  assert.equal(parsed.totalUnits, 7);
  assert.equal(parsed.unmatched.length, 1);
});

test('SLICE-V55-07/08: interactiveRoutes vs readonlyRoutes y clasificacion nominal spray al inicio', () => {
  assert.equal(getDomainRouteMode('pumping', '/bombeo/'), 'interactive');
  assert.equal(getDomainRouteMode('pumping', '/cotizar/'), 'none');
  assert.equal(getDomainRouteMode('erpExport', '/acuse/'), 'readonly');
  assert.equal(getDomainRouteMode('jrp', '/productos/kit-wet-end-6x4/'), 'readonly');
  assert.deepEqual(ENGINE_SCHEMA_REGISTRY.pumping.readonlyRoutes, []);

  const nominalCyc = calculateThreeCupMarcyCycloneBalance();
  assert.ok(nominalCyc.cvUnderflow < 0.52, `cvUnderflow inicial debe ser <0.52 (actual=${nominalCyc.cvUnderflow})`);
  assert.ok(nominalCyc.circulatingLoadPct < 400, `CC% inicial debe ser nominal (actual=${nominalCyc.circulatingLoadPct})`);
  assert.equal(nominalCyc.isRopingCritical, false);

  const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const qwSrc = fs.readFileSync(path.join(siteRoot, 'src/components/QuoteWizard.astro'), 'utf8')
    + '\n' + fs.readFileSync(path.join(siteRoot, 'src/components/QuotePrivateListPanel.astro'), 'utf8');
  assert.ok(qwSrc.includes('id="qw-private-parts-input"'), 'QuoteWizard/QuotePrivateListPanel debe unificar la captura de listas/códigos en #qw-private-parts-input');
});

test('SLICE-V10-C23/C25: EMPTY_CART_GATE suprime folios sintéticos y expone arranque honesto', () => {
  assert.equal(shouldSuppressEmptyFolio({ items: [] }, false), true);
  assert.equal(shouldSuppressEmptyFolio({ items: [] }, true), false);
  assert.equal(shouldSuppressEmptyFolio({ items: [{ id: 'SMAT-PUMP-IMP-AH', qty: 1 }] }, false), false);

  const emptyEs = resolveEmptyRequisitionViewState({ items: [] }, 'es', false);
  assert.equal(emptyEs.isEmpty, true);
  assert.equal(emptyEs.showDossierTabs, false);
  assert.equal(emptyEs.showHeaderThumb, false);
  assert.equal(emptyEs.allowNextStep, false);
  assert.equal(emptyEs.emptyFolioLabel, '');
  assert.ok(emptyEs.emptyStatusLabel.includes('Aún no has generado una requisición'));

  const activeEn = resolveEmptyRequisitionViewState({ items: [{ id: 'SMAT-CYC-D6-D20', qty: 2 }] }, 'en', false);
  assert.equal(activeEn.isEmpty, false);
  assert.equal(activeEn.showDossierTabs, true);
  assert.equal(activeEn.allowNextStep, true);

  const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const acuseSrc = fs.readFileSync(path.join(siteRoot, 'src/components/islands/AcuseSheetIsland.astro'), 'utf8');
  assert.equal(acuseSrc.includes('SMAT-2026-RFQ'), false, 'AcuseSheetIsland SSR vacío no debe emitir SMAT-2026-RFQ');
  assert.ok(acuseSrc.includes('id="acuse-empty-state-card"'), 'AcuseSheetIsland debe renderizar tarjeta honesta vacía');
});

test('SLICE-V18A-09/10: cartLineResolver separa variantes por talla/material, preserva masa null y suprime flete express si hay desconocidos', () => {
  installStorageStub();
  clearRfqSession();

  assert.equal(buildLineKey({ skuId: 'SMAT-PUMP-IMP-AH', size: '3x2', material: 'A05' }), 'SMAT-PUMP-IMP-AH::3X2::A05');
  assert.equal(normalizeUnitWeightKg(null), null);
  assert.equal(normalizeUnitWeightKg(''), null);
  assert.equal(normalizeUnitWeightKg(0), null);
  assert.equal(normalizeUnitWeightKg(14.5), 14.5);
  assert.equal(
    buildVariantUrl('/productos/impulsor-bomba-lodos/', { serie: '4x3', mat: 'R55', qty: 3 }),
    '/productos/impulsor-bomba-lodos/?serie=4x3&mat=R55&qty=3'
  );

  addTrayItem({ skuId: 'SMAT-PUMP-IMP-AH', size: '3x2', material: 'A05', unitWeightKg: 18, qty: 1 });
  addTrayItem({ skuId: 'SMAT-PUMP-IMP-AH', size: '4x3', material: 'R55', unitWeightKg: null, qty: 2 });
  addTrayItem({ skuId: 'SMAT-PUMP-IMP-AH', size: '3x2', material: 'A05', unitWeightKg: 18, qty: 2 });

  const state = getTrayState();
  assert.equal(state.items.length, 2, 'Dos variantes del mismo SKU deben mantenerse como líneas separadas');
  const line3x2 = state.items.find((i) => i.lineKey === 'SMAT-PUMP-IMP-AH::3X2::A05');
  const line4x3 = state.items.find((i) => i.lineKey === 'SMAT-PUMP-IMP-AH::4X3::R55');
  assert.equal(line3x2.qty, 3);
  assert.equal(line4x3.unitWeightKg, null, 'Nunca debe inventar 12/15 kg cuando falta masa');

  const summaryWithUnknown = summarizeCartMassAndFreight(state.items);
  assert.equal(summaryWithUnknown.hasUnknownMass, true);
  assert.equal(summaryWithUnknown.showExpressFreightBadge, false);

  updateTrayItemQty('SMAT-PUMP-IMP-AH::4X3::R55', 4);
  assert.equal(getTrayState().items.find((i) => i.lineKey === 'SMAT-PUMP-IMP-AH::4X3::R55').qty, 4);

  removeTrayItem('SMAT-PUMP-IMP-AH::4X3::R55');
  const remaining = getTrayState();
  assert.equal(remaining.items.length, 1);
  const knownSummary = summarizeCartMassAndFreight(remaining.items);
  assert.equal(knownSummary.hasUnknownMass, false);
  assert.equal(knownSummary.totalKnownMassKg, 54);
  assert.equal(knownSummary.freightBand, 'LTL-TARIMA-POLIPASTO');
  assert.equal(knownSummary.showExpressFreightBadge, false, '54 kg supera el limite fisico de 30 kg Express (INV-SMAT-SCI-40)');

  // SLICE-V24-A01/A02: fronteras fisicas 30 kg / 150 kg, fusion monotonica y kits calculados con masa SSOT
  assert.equal(EXPRESS_FREIGHT_LIMIT_KG, 30);
  assert.equal(LTL_FREIGHT_LIMIT_KG, 150);
  assert.equal(classifyFreightBand(29.9, false), 'EXPRESS-30KG');
  assert.equal(classifyFreightBand(30.0, false), 'EXPRESS-30KG');
  assert.equal(classifyFreightBand(30.1, false), 'LTL-TARIMA-POLIPASTO');
  assert.equal(classifyFreightBand(150.0, false), 'LTL-TARIMA-POLIPASTO');
  assert.equal(classifyFreightBand(150.1, false), 'DEDICADO-GRUA');
  assert.equal(classifyFreightBand(245.0, false), 'DEDICADO-GRUA');
  assert.equal(classifyFreightBand(12.0, true), 'POR_CONFIRMAR');

  clearRfqSession();
  addTrayItem({ skuId: 'SMAT-PUMP-WETKIT-554', size: '6x4', material: 'A05', unitWeightKg: 245, qty: 1 });
  addTrayItem({ skuId: 'SMAT-PUMP-WETKIT-554', size: '6x4', material: 'A05', unitWeightKg: null, qty: 1 });
  const wetkitMerged = getTrayState().items.find((i) => i.lineKey === 'SMAT-PUMP-WETKIT-554::6X4::A05');
  assert.equal(wetkitMerged.qty, 2);
  assert.equal(wetkitMerged.unitWeightKg, 245, 'Fusión monótona: null entrante jamás borra 245 kg conocidos');
  assert.equal(mergeCartLineItemsMonotonic({ skuId: 'X', qty: 1, unitWeightKg: 245 }, { skuId: 'X', qty: 1, unitWeightKg: null }).unitWeightKg, 245);

  const pumpKit6x4 = resolveCalculatedKitFromState('bombeo', { pipeSeries: '6x4', materialKey: 'A05' }, 'es');
  assert.equal(pumpKit6x4.items[0].unitWeightKg, 245, 'Kit calculado 6x4 debe conservar masa SSOT real de 245 kg');

  const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  for (const relBridge of [
    'src/scripts/cycloneScreenBridge.js',
    'src/scripts/flotationFiltrationBridge.js',
    'src/scripts/pumpingSealAndTribologyCalculators.js',
  ]) {
    const src = fs.readFileSync(path.join(siteRoot, relBridge), 'utf8');
    assert.equal(src.includes('saveStationSnapshot('), false, `${relBridge} no debe escribir saveStationSnapshot pasivamente`);
    assert.ok(src.includes('saveEphemeralStationTelemetry('), `${relBridge} debe aislar telemetria pasiva en sessionStorage`);
  }
});

test('SLICE-V25-A02..A05: resolveCatalogMassKg, tradeInMode, folio FNV-1a, validateOrderForCheckout y OUTBOX_TRANSITIONS', () => {
  installStorageStub();
  clearRfqSession();

  assert.equal(resolveCatalogMassKg('', { mass_kg: 245, variant_matrix: { mass_by_size_kg: { '6x4': 245 } } }, '6x4'), 245);
  assert.equal(resolveCatalogMassKg('', { mass_kg: 245, variant_matrix: { mass_by_size_kg: { '8x6': 410 } } }, '8x6'), 410);

  addTrayItem({ skuId: 'SMAT-PUMP-BRG-005M', size: '6x4', material: 'GGG40', tradeInMode: 'exchange', unitWeightKg: 117, qty: 1 });
  applyPrivatePasteBatch({ unmatched: ['E4147A05 x 2'], rawText: 'E4147A05 x 2' });
  const s = loadRfqSession();
  assert.equal(s.items[0].tradeInMode, 'exchange');
  assert.deepEqual(s.privatePartList, ['E4147A05 x 2']);

  const f1 = generateDeterministicFolio({ items: s.items, privatePartList: s.privatePartList, email: 'a@mina.mx', company: 'Mina X' }, '2026-12-03T12:00:00Z');
  const f2 = generateDeterministicFolio({ items: s.items, privatePartList: s.privatePartList, email: 'a@mina.mx', company: 'Mina X' }, '2026-12-03T12:00:00Z');
  assert.ok(/^SMAT-20261203-[A-Z0-9]{4}$/.test(f1) && f1 === f2);

  assert.equal(validateOrderForCheckout({ items: [], privatePartList: [] }).valid, false);
  assert.equal(validateOrderForCheckout({ items: s.items, privatePartList: s.privatePartList, contact: { name: 'Ing. Ruiz', email: 'r@mina.mx', company: 'Unidad Minera', phone: '6181234567' } }).valid, true);

  assert.equal(normalizeOutboxStatus('pending'), OUTBOX_STATUS.QUEUED);
  assert.equal(normalizeOutboxStatus('sent'), OUTBOX_STATUS.DISPATCHED);
  assert.equal(isPendingOutboxStatus('pending'), true);
  assert.equal(isPendingOutboxStatus('SENT'), false);
  assert.equal(canTransition(OUTBOX_STATUS.QUEUED, OUTBOX_STATUS.DISPATCHED), true);
  assert.equal(canTransition(OUTBOX_STATUS.DISPATCHED, OUTBOX_STATUS.QUEUED), false);
});

test('SLICE-V28-A08..A10: dropInEquivalenceGuard FNV-1a cero-OEM y bomPasteParser 4x E4147 A05', async () => {
  const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const hashJsonPath = path.join(siteRoot, 'public', 'data', 'oem_hash_lookup.json');
  const rawHashFile = fs.readFileSync(hashJsonPath, 'utf8');
  assert.equal(rawHashFile.includes('E4147'), false, 'INV-SMAT-SCI-34: Cero codigos OEM en texto plano');
  assert.equal(rawHashFile.toLowerCase().includes('warman'), false, 'Cero marcas ajenas en tabla hash');

  const compiledHashIdx = JSON.parse(rawHashFile);
  assert.equal(compiledHashIdx.schema, 'oem-hash-v1');
  assert.ok(compiledHashIdx.count >= 5000);

  const hashMatch = lookupOemHashSync('E4147A05', compiledHashIdx);
  assert.ok(hashMatch && hashMatch.matched && hashMatch.skuId);
  assert.equal(hashMatch.digest.length, 8);

  await loadOemHashIndex(compiledHashIdx);
  const parsedMulti = parseBomPasteInput('4x E4147 A05\nF6040A05 x 2\nPIEZA-ESPECIAL-99');
  assert.equal(parsedMulti.matched.length, 2, '4x E4147 A05 y F6040A05 x 2 deben hidratarse directo');
  assert.equal(parsedMulti.matched[0].qty, 4);
  assert.equal(parsedMulti.matched[0].material, 'A05');
  assert.equal(parsedMulti.matched[1].qty, 2);
  assert.equal(parsedMulti.unmatched.length, 1);
  const panelSrc = fs.readFileSync(path.join(siteRoot, 'src/components/QuotePrivateListPanel.astro'), 'utf8');
  assert.equal(panelSrc.includes("addEventListener('blur', () => { void syncPrivateList"), false, 'SEV-1: blur no debe mutar cantidades en sesion');
  assert.ok(panelSrc.includes('applyPrivatePasteBatch('), 'Panel privado debe usar reemplazo idempotente por lote');

  // Carrera blur -> click o doble click en SET_PASTE_BATCH no duplica 4x -> 8x
  clearRfqSession();
  addTrayItem({ skuId: 'SMAT-LAB-MARCY-1000', size: '1000ml', material: 'SS304', unitWeightKg: 6.5, qty: 1 });
  const batch4 = {
    rawText: '4x E4147 A05',
    matched: [{ skuId: 'SMAT-PUMP-IMP-AH', size: '6x4', material: 'A05', unitWeightKg: 68, qty: 4, source: 'private_list' }],
    unmatched: ['PIEZA-ESPECIAL-99'],
  };
  applyPrivatePasteBatch(batch4);
  applyPrivatePasteBatch(batch4);
  const afterDoubleDispatch = loadRfqSession();
  const pastedItem = afterDoubleDispatch.items.find((i) => i.skuId === 'SMAT-PUMP-IMP-AH');
  assert.equal(pastedItem?.qty, 4, 'SET_PASTE_BATCH repetido debe preservar exactamente qty=4 (nunca 8)');
  assert.equal(afterDoubleDispatch.items.find((i) => i.skuId === 'SMAT-LAB-MARCY-1000')?.qty, 1, 'Partida manual intacta');

  // Editar lote reemplaza cantidad sin sumar 4+6=10
  applyPrivatePasteBatch({
    rawText: '6x E4147 A05',
    matched: [{ skuId: 'SMAT-PUMP-IMP-AH', size: '6x4', material: 'A05', unitWeightKg: 68, qty: 6, source: 'private_list' }],
    unmatched: [],
  });
  const afterEdit = loadRfqSession();
  assert.equal(afterEdit.items.find((i) => i.skuId === 'SMAT-PUMP-IMP-AH')?.qty, 6);

  // Reducer puro conserva source manual separado ante SET_PASTE_BATCH
  const pureReduced = reduceOrderState({ items: [{ skuId: 'SMAT-LAB-MARCY-1000', qty: 1 }], privatePartList: [] }, {
    type: 'SET_PASTE_BATCH',
    payload: batch4,
  });
  assert.equal(pureReduced.items.length, 2);
  await loadOemHashIndex(null);
});

test('SLICE-MA99-A07..A09: CommercialCartLine v2 migracion, D-08-A+ sin talla sintetica 6x4 ni leak OEM', () => {
  installStorageStub();
  clearRfqSession();

  // Simular almacenamiento v1 legado en localStorage (GOLD-191) + clave pasiva residual
  window.localStorage.setItem('smat_workbench_state_v2', JSON.stringify({ flowM3h: 180 }));
  window.localStorage.setItem(
    RFQ_SESSION_STORAGE_KEY,
    JSON.stringify({
      version: 2,
      items: [{ skuId: 'SMAT-PUMP-IMP-AH', size: '6x4', material: 'A05', qty: 2, unitWeightKg: 68 }],
    })
  );
  const migratedSession = loadRfqSession();
  assert.equal(migratedSession.version, 3);
  assert.equal(migratedSession.items.length, 1);
  assert.equal(migratedSession.items[0].schemaVersion, COMMERCIAL_LINE_SCHEMA_VERSION);
  assert.equal(migratedSession.items[0].unitWeightKg, 68);
  assert.equal(window.localStorage.getItem('smat_workbench_state_v2'), null);

  // D-08-A+: SKU configurable pegado sin medida NO imputa 6x4 ni masa, e impide EXPRESS-30KG
  const ambiguous = parseBomPasteInput('SMAT-PUMP-IMP-AH x 2\nSMAT-PUMP-IMP-AH 6x4 A05 x 1\nSMAT-PUMP-IMP-AH 6x4 A05 x 3');
  assert.equal(ambiguous.matched.length, 2, 'Sin talla (::STD) y talla explicita 6x4 no deben colisionar; duplicados 6x4 fusionan monotono');
  const unconfirmed = ambiguous.matched.find((m) => m.sizeConfirmationRequired === true);
  const confirmed = ambiguous.matched.find((m) => String(m.size).toLowerCase() === '6x4');
  assert.ok(unconfirmed && unconfirmed.size === '' && unconfirmed.unitWeightKg === null);
  assert.ok(confirmed && confirmed.qty === 4 && confirmed.unitWeightKg > 0);
  const freightCheck = summarizeCartMassAndFreight([unconfirmed]);
  assert.equal(freightCheck.freightBand, 'POR_CONFIRMAR');
  assert.equal(freightCheck.showExpressFreightBadge, false);

  // Round-trip ?rfq_v4= con EngineeringMemoSchema v1 + sizeConfirmationRequired
  const memo = validateEngineeringMemo({
    domain: 'bombeo',
    engineId: 'pumpAssemblyAndDriveEngine',
    summary: { qM3h: 210, tdhM: 38 },
    physicsSimulated: true,
  });
  assert.ok(memo && memo.schemaVersion === 1);
  const token = encodeRfqSharePayload({
    items: [
      { ...confirmed, attachedEngineeringMemo: memo },
      { ...unconfirmed },
    ],
  });
  const decoded = decodeRfqSharePayload(token);
  assert.ok(decoded && decoded.items.length === 2);
  assert.equal(decoded.items[0].attachedEngineeringMemo.engineId, 'pumpAssemblyAndDriveEngine');
  assert.equal(decoded.items[1].sizeConfirmationRequired, true);
  assert.equal(migrateLegacyCartArray([], null).items.length, 0);
});
