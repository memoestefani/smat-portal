// @ts-check
/**
 * wizardEventBindings.js
 * ---------------------------------------------------------------------------
 * Enlaces DOM de Checkout B2B, FastLane BOM Parser y Memos Trans-Ruta (V25).
 * Podado de modales/exportaciones heredadas de LiveEngineeringDossier.
 */

import {
  MINING_GROUPS_CATALOG,
  findMiningUnitByName,
} from './wizardCatalogData.js';
import {
  matchMiningGroupByEmailDomain,
  matchMiningUnitFromCatalog,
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
} from './requisitionCartCore.js';
import { RFQ_SHARE_MAX_CHARS } from './rfqShareCodec.js';
import { bindDomainSchemaRoot } from './domainDomBinder.js';
import { normalizeCircuitSerie, normalizeMaterialKey } from './ephemeralTelemetryStore.js';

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
    pulpProfileBadge: byId('wb-step1-pulp-profile-badge'),
    miningTelemetryBox: byId('wb-mining-preset-telemetry'),
    btnShareLink: byId('btn-share-purchasing-link'),
    shareFeedback: byId('share-purchasing-feedback'),
    liveFolio: byId('live-folio'),
    wbToast: byId('wb-toast'),
  };
}

/**
 * @param {any} _doc
 * @param {Record<string, any>} dom
 * @param {any} session
 * @param {boolean} _isEs
 */
function hydrateCheckoutDomFromSession(_doc, dom, session, _isEs) {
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
    if (match?.id) {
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
        dom.inputCompany.dispatchEvent(new Event('change', { bubbles: true }));
      }
      renderMiningPresetTelemetry(dom.miningTelemetryBox || doc, match.id, isEs ? 'es' : 'en');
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

  dom.inputCompany?.addEventListener('change', () => {
    const hit = matchMiningUnitFromCatalog(dom.inputCompany?.value || '');
    if (!hit) return;
    const grp = MINING_GROUPS_CATALOG.find((g) => g.id === hit.groupId);
    const unit = /** @type {any} */ (findMiningUnitByName(hit.groupId, hit.unitName));
    const preset = unit ? resolveMiningUnitPulpPreset(grp, unit, unit.altitudeM || 2200) : null;
    if (dom.pulpProfileBadge && preset?.profileText) {
      dom.pulpProfileBadge.textContent = `${preset.companyLabel} — ${preset.profileText}`;
      dom.pulpProfileBadge.classList.remove('hidden');
    }
    if (dom.miningTelemetryBox) renderMiningPresetTelemetry(dom.miningTelemetryBox, hit.unitName, isEs ? 'es' : 'en');
    const current = /** @type {Record<string, any>} */ (loadRfqSession());
    saveRfqSession({
      ...current,
      plantContext: {
        ...(current.plantContext || {}),
        miningGroupId: hit.groupId,
        miningUnitName: hit.unitName,
        altitudeM: unit?.altitudeM || 2200,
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
