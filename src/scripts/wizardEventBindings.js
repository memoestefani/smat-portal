// @ts-check
/**
 * wizardEventBindings.js
 * ---------------------------------------------------------------------------
 * Enlaces DOM de Checkout B2B, FastLane BOM Parser y Memos Trans-Ruta (V25).
 * Podado de modales/exportaciones heredadas de LiveEngineeringDossier.
 */

import {
  MINING_GROUPS_CATALOG,
  findMiningGroupById,
  findMiningUnitByName,
} from './wizardCatalogData.js';
import {
  matchMiningGroupByEmailDomain,
  renderMiningPresetTelemetry,
  resolveMiningUnitPulpPreset,
} from './wizardMiningAndCodeDecoder.js';
import {
  buildShareableRfqUrl,
  hydrateRfqSessionFromUrl,
  isFieldUserDirty,
  loadRfqSession,
  markFieldUserDirty,
  saveRfqSession,
  subscribeRfqSession,
} from './rfqSessionStore.js';
import { RFQ_SHARE_MAX_CHARS } from './rfqShareCodec.js';
import { bindDomainSchemaRoot } from './schemaRuntimeBinder.js';
import { normalizeCircuitSerie, normalizeMaterialKey } from './workbenchBus.js';

/**
 * Recolecta referencias DOM exclusivas del Checkout /cotizar/.
 * @param {Document} doc
 * @returns {Record<string, any>}
 */
export function collectWizardDomRefs(doc) {
  if (!doc) return {};
  const byId = (id) => doc.getElementById(id);
  return {
    doc,
    container: byId('rfq'),
    formEl: byId('qw-checkout-form'),
    btnOpex: byId('btn-intent-opex'),
    btnCapex: byId('btn-intent-capex'),
    inputDetails: byId('wb-details'),
    inputClientRef: byId('wb-client-ref'),
    inputName: byId('wb-name'),
    inputCompany: byId('wb-company'),
    inputPhone: byId('wb-phone'),
    inputEmail: byId('wb-email'),
    inputDest: byId('wb-destination'),
    erpDestination: byId('wb-erp-destination'),
    coreTradeInToggle: byId('wb-core-tradein-toggle'),
    selectMiningGroup: byId('wb-mining-group-select'),
    selectMiningUnit: byId('wb-mining-unit-select'),
    pulpProfileBadge: byId('wb-step1-pulp-profile-badge'),
    miningTelemetryBox: byId('wb-mining-preset-telemetry'),
    btnShareLink: byId('btn-share-purchasing-link'),
    shareFeedback: byId('share-purchasing-feedback'),
    liveFolio: byId('live-folio'),
    wbToast: byId('wb-toast'),
  };
}

/**
 * @param {any} doc
 * @param {Record<string, any>} dom
 * @param {any} groupObj
 * @param {string} [selectedUnit='']
 * @param {boolean} [isEs=true]
 */
function hydrateMiningUnitsDropdown(doc, dom, groupObj, selectedUnit = '', isEs = true) {
  if (!doc || !dom.selectMiningUnit) return;
  const placeholder = doc.createElement('option');
  placeholder.value = '';
  placeholder.textContent = isEs ? '— Seleccionar unidad o distrito —' : '— Select site or district —';
  const options = [placeholder];
  for (const unit of groupObj?.units || []) {
    const opt = doc.createElement('option');
    opt.value = unit.name;
    opt.textContent = `${unit.name} (${unit.state || 'MX'} • ${unit.altitudeM || 1900} m)`;
    options.push(opt);
  }
  dom.selectMiningUnit.replaceChildren(...options);
  if (selectedUnit) dom.selectMiningUnit.value = selectedUnit;
}

/**
 * @param {any} doc
 * @param {Record<string, any>} dom
 * @param {any} session
 * @param {boolean} isEs
 */
function hydrateCheckoutDomFromSession(doc, dom, session, isEs) {
  if (!session) return;
  const contact = { ...(session.plantContext || {}), ...(session.contact || {}) };
  /** @type {Array<[string, any]>} */
  const map = [
    ['name', dom.inputName],
    ['company', dom.inputCompany],
    ['phone', dom.inputPhone],
    ['email', dom.inputEmail],
    ['clientRef', dom.inputClientRef],
    ['details', dom.inputDetails],
  ];
  for (const [key, el] of map) {
    if (el && contact[key] && (!el.value || !isFieldUserDirty(key, session))) {
      el.value = contact[key];
    }
  }
  if (dom.erpDestination && contact.destination && contact.destination !== 'warehouse_durango_pickup' && !isFieldUserDirty('destination', session)) {
    dom.erpDestination.value = contact.destination;
  }
  const grpId = session.plantContext?.miningGroupId;
  if (dom.selectMiningGroup && grpId) {
    dom.selectMiningGroup.value = grpId;
    const grpObj = findMiningGroupById(grpId);
    hydrateMiningUnitsDropdown(doc, dom, grpObj, session.plantContext?.miningUnitName || '', isEs);
  }
}

/**
 * @param {Record<string, any>} dom
 * @param {string} msg
 */
function showToastFeedback(dom, msg) {
  if (!dom.wbToast) return;
  dom.wbToast.textContent = msg;
  dom.wbToast.classList.remove('hidden');
  setTimeout(() => dom.wbToast?.classList.add('hidden'), 2600);
}

/**
 * @param {any} win
 * @param {string} text
 */
function copyTextSafe(win, text) {
  try {
    win?.navigator?.clipboard?.writeText?.(text);
  } catch {
    /* headless / clipboard denied */
  }
}

/**
 * Conecta todos los listeners del flujo Task-First de Checkout B2B.
 * @param {Record<string, any>} ctx
 */
export function bindAllWizardEventListeners(ctx = {}) {
  const { doc, win, dom = {}, state = {}, actions = {} } = ctx;
  if (!doc) return;
  const isEs = Boolean(state.isEs);

  if (win?.location?.search) hydrateRfqSessionFromUrl(win.location.search);
  hydrateCheckoutDomFromSession(doc, dom, loadRfqSession(), isEs);

  bindDomainSchemaRoot(doc, ['jrp', 'erpExport'], () => actions.updateDossier?.());

  const persistContact = (dirtyKey = '') => {
    if (dirtyKey) markFieldUserDirty(dirtyKey);
    const current = /** @type {Record<string, any>} */ (loadRfqSession());
    const contactPatch = {
      name: dom.inputName?.value.trim() || '',
      company: dom.inputCompany?.value.trim() || '',
      phone: dom.inputPhone?.value.trim() || '',
      email: dom.inputEmail?.value.trim() || '',
      destination: dom.erpDestination?.value.trim() || '',
      clientRef: dom.inputClientRef?.value.trim() || '',
      details: dom.inputDetails?.value.trim() || '',
    };
    saveRfqSession({
      ...current,
      plantContext: {
        ...(current.plantContext || {}),
        ...contactPatch,
      },
      contact: contactPatch,
    });
    actions.updateDossier?.();
  };

  /** @type {Array<[string, any]>} */
  ([
    ['name', dom.inputName],
    ['company', dom.inputCompany],
    ['phone', dom.inputPhone],
    ['email', dom.inputEmail],
    ['destination', dom.erpDestination],
    ['clientRef', dom.inputClientRef],
    ['details', dom.inputDetails],
  ]).forEach(([key, el]) => {
    el?.addEventListener('input', () => {
      el?.removeAttribute?.('aria-invalid');
      persistContact(key);
    });
  });

  dom.inputDest?.addEventListener('change', () => persistContact('logisticsMode'));

  dom.inputEmail?.addEventListener('blur', () => {
    const email = dom.inputEmail?.value.trim() || '';
    const match = /** @type {Record<string, any> | null} */ (matchMiningGroupByEmailDomain(email, MINING_GROUPS_CATALOG));
    if (match?.id && dom.selectMiningGroup && !dom.selectMiningGroup.value) {
      dom.selectMiningGroup.value = match.id;
      hydrateMiningUnitsDropdown(doc, dom, match, '', isEs);
      const current = /** @type {Record<string, any>} */ (loadRfqSession());
      saveRfqSession({
        ...current,
        plantContext: {
          ...(current.plantContext || {}),
          miningGroupId: match.id,
          company: (!isFieldUserDirty('company') && match.name) ? match.name : (current.plantContext?.company || ''),
        },
      });
      if (match.name && dom.inputCompany && !isFieldUserDirty('company')) {
        dom.inputCompany.value = match.name;
      }
      actions.updateDossier?.();
    }
  });

  const setIntent = (isOpex) => {
    state.isOpex = Boolean(isOpex);
    dom.btnOpex?.classList.toggle('selected', state.isOpex);
    dom.btnCapex?.classList.toggle('selected', !state.isOpex);
    actions.updateDossier?.();
  };
  dom.btnOpex?.addEventListener('click', () => setIntent(true));
  dom.btnCapex?.addEventListener('click', () => setIntent(false));

  dom.selectMiningGroup?.addEventListener('change', () => {
    const grp = /** @type {Record<string, any> | null} */ (findMiningGroupById(dom.selectMiningGroup.value));
    hydrateMiningUnitsDropdown(doc, dom, grp, '', isEs);
    if (grp?.name && dom.inputCompany && !isFieldUserDirty('company')) {
      dom.inputCompany.value = grp.name;
    }
    const current = /** @type {Record<string, any>} */ (loadRfqSession());
    saveRfqSession({
      ...current,
      plantContext: {
        ...(current.plantContext || {}),
        miningGroupId: grp?.id || '',
        miningUnitName: '',
      },
    });
    actions.updateDossier?.();
  });

  dom.selectMiningUnit?.addEventListener('change', () => {
    const grp = /** @type {Record<string, any> | null} */ (findMiningGroupById(dom.selectMiningGroup?.value || ''));
    const unit = /** @type {Record<string, any> | null} */ (findMiningUnitByName(grp?.id || '', dom.selectMiningUnit.value));
    if (!unit) return;
    const preset = /** @type {Record<string, any> | null} */ (resolveMiningUnitPulpPreset(grp, unit, unit.altitudeM || 2200));
    if (dom.pulpProfileBadge && preset?.summaryEs) {
      dom.pulpProfileBadge.textContent = isEs ? preset.summaryEs : (preset.summaryEn || preset.summaryEs);
      dom.pulpProfileBadge.classList.remove('hidden');
    }
    if (dom.miningTelemetryBox) renderMiningPresetTelemetry(dom.miningTelemetryBox, preset, isEs ? 'es' : 'en');
    const current = /** @type {Record<string, any>} */ (loadRfqSession());
    saveRfqSession({
      ...current,
      plantContext: {
        ...(current.plantContext || {}),
        miningGroupId: grp?.id || '',
        miningUnitName: unit.name,
        altitudeM: unit.altitudeM || 2200,
      },
    });
    actions.updateDossier?.();
  });

  dom.btnShareLink?.addEventListener('click', () => {
    const url = buildShareableRfqUrl({
      origin: win?.location?.origin || 'https://www.smatminerals.com',
      lang: isEs ? 'es' : 'en',
    });
    copyTextSafe(win, url);
    if (dom.shareFeedback) {
      dom.shareFeedback.textContent = isEs
        ? `Enlace de requisición copiado (${Math.min(url.length, RFQ_SHARE_MAX_CHARS)} chars).`
        : `Purchasing requisition link copied (${Math.min(url.length, RFQ_SHARE_MAX_CHARS)} chars).`;
      dom.shareFeedback.classList.remove('hidden');
    }
    showToastFeedback(dom, isEs ? 'Enlace para Compras copiado.' : 'Purchasing link copied.');
  });

  subscribeRfqSession(() => {
    actions.updateDossier?.();
  });
  if (state.urlCtx?.material) state.normalizedMat = normalizeMaterialKey(state.urlCtx.material);
  if (state.urlCtx?.serie) normalizeCircuitSerie(state.currentCircuit || 'bombeo', state.urlCtx.serie);
}
