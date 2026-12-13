// @ts-check
import {
  OUTBOX_STATUS,
  WEBHOOK_OUTBOX_STATES,
  canTransition,
  isPendingOutboxStatus,
  isPlaceholderWebhookUrl,
  recoverInterruptedOutboxEntries,
  enqueueIdempotentOutboxEntry,
  resolveHonestWebhookStatus,
  computeOutboxRetryJitterMs,
} from './leadOutboxStateMachine.js';
import { DEFAULT_SMAT_LEAD_WEBHOOK_URL } from './districtProfilesAndSkuCatalog.js';
import {
  buildIdempotencyKey,
  canonicalizeValue,
  dispatchLeadWebhookAsync,
} from './leadWebhookTransport.js';
import { summarizeCartMassAndFreight } from './cartLineResolver.js';
import { buildStructuredWhatsAppOrderUrl } from './leadPayloadSerializer.js';
import {
  generateDeterministicFolio,
  loadRfqSession,
  saveRfqSession,
  validateOrderForCheckout,
} from './requisitionCartCore.js';

/**
 * Construye payload estructurado completo del pedido B2B (`SLICE-V18A-12`).
 * Incluye `items[]` con variante/masa y `lista_partidas_privada` serializada para Apps Script.
 * @param {Record<string, any>} [input={}]
 */
export function buildFullQuoteOutboxPayload(input = {}) {
  const items = Array.isArray(input.items)
    ? input.items.map((it) => ({
        skuId: String(it?.skuId || it?.id || '').trim().toUpperCase(),
        lineKey: String(it?.lineKey || '').trim(),
        size: String(it?.size || '').trim(),
        material: String(it?.material || '').trim(),
        qty: Math.max(1, Math.round(Number(it?.qty) || 1)),
        unitWeightKg: it?.unitWeightKg ?? null,
        criticalityMode: String(it?.criticalityMode || 'PARO_DE_LINEA'),
        tradeInMode: String(it?.tradeInMode || 'none'),
      }))
    : [];
  const privatePartList = Array.isArray(input.privatePartList)
    ? input.privatePartList.map((x) => String(x || '').trim()).filter(Boolean)
    : [];

  const folio = String(input.folio || generateDeterministicFolio({ items, privatePartList })).trim();
  const name = String(input.name || '').trim();
  const company = String(input.company || '').trim();
  const phone = String(input.phone || '').trim();
  const email = String(input.email || '').trim();
  const details = String(input.details || '').trim();
  const lang = String(input.lang || 'es').toLowerCase() === 'en' ? 'en' : 'es';
  const lane = String(input.lane || '').trim();
  const miningGroup = String(input.mining_group ?? input.miningGroup ?? '').trim();
  const miningUnit = String(input.mining_unit ?? input.miningUnit ?? '').trim();
  const intent = String(input.intent || '').trim();
  const destination = String(input.destination || '').trim();
  const erpDestination = String(input.erp_destination ?? input.erpDestination ?? '').trim();
  const g5AdvanceConfirmed = Boolean(input.g5_advance_confirmed ?? input.g5AdvanceConfirmed ?? false);
  const coreReturnEnabled = Boolean(input.core_return_enabled ?? input.coreReturnEnabled ?? false);

  return {
    folio,
    name,
    company,
    phone,
    email,
    details,
    lang,
    lane,
    mining_group: miningGroup,
    mining_unit: miningUnit,
    intent,
    destination,
    erp_destination: erpDestination,
    g5_advance_confirmed: g5AdvanceConfirmed,
    core_return_enabled: coreReturnEnabled,
    items,
    privatePartList,
    lista_partidas_privada: privatePartList.join('\n'),
  };
}

/**
 * Construye URL de respaldo por WhatsApp siempre viva con folio, partidas y lista privada.
 * @param {Record<string, any>} [payload={}]
 * @returns {string}
 */
export function buildWhatsappOrderUrl(payload = {}) {
  const data = buildFullQuoteOutboxPayload(payload);
  const massSummary = summarizeCartMassAndFreight(data.items);
  return buildStructuredWhatsAppOrderUrl({
    folio: data.folio,
    items: data.items,
    privatePartList: data.privatePartList,
    company: data.company,
    name: data.name,
    miningGroup: data.mining_group,
    miningUnit: data.mining_unit,
    lane: data.lane,
    intent: data.intent,
    destination: data.destination,
    details: data.details,
    totalMassKg: massSummary.totalKnownMassKg,
    freightBand: data.items.length ? massSummary.freightBand : '',
    g5AdvanceConfirmed: data.g5_advance_confirmed,
    coreReturnEnabled: data.core_return_enabled,
    lang: data.lang,
  });
}

export const ALLOWED_FUNNEL_EVENTS = Object.freeze([
  'pdp_add',
  'list_attach',
  'rfq_submit_ok',
  'whatsapp_click',
  'unmatched_oem_query',
]);

/**
 * Emite un evento cerrado del embudo B2B sin cookies ni PII hacia `/api/rfq`.
 * @param {'pdp_add' | 'list_attach' | 'rfq_submit_ok' | 'whatsapp_click' | 'unmatched_oem_query' | string} eventName
 * @param {{ routePath?: string, skuId?: string, variant?: string, queryTerm?: string, endpointUrl?: string, doc?: Document | null, win?: Window | null }} [opts={}]
 * @returns {boolean}
 */
export function emitFunnelTelemetryEvent(eventName, opts = {}) {
  const cleanEvent = String(eventName || '').trim();
  if (!ALLOWED_FUNNEL_EVENTS.includes(cleanEvent)) return false;
  const win = opts.win ?? (typeof window !== 'undefined' ? window : null);
  const doc = opts.doc ?? (typeof document !== 'undefined' ? document : null);
  const routePath = String(opts.routePath || win?.location?.pathname || '/').split('?')[0].slice(0, 128) || '/';
  const cleanSkuId = String(opts.skuId || '').trim().slice(0, 48);
  const cleanVariant = String(opts.variant || '').trim().slice(0, 48);
  const cleanQueryTerm = String(opts.queryTerm || '').trim().slice(0, 64);
  const endpoint = String(
    opts.endpointUrl || doc?.getElementById('rfq')?.getAttribute('data-lead-endpoint') || '/api/rfq'
  ).trim();
  if (!endpoint || isPlaceholderWebhookUrl(endpoint)) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const body = JSON.stringify({
    event_type: 'telemetry',
    event_name: cleanEvent,
    route_path: routePath,
    ...(cleanSkuId ? { sku_id: cleanSkuId } : {}),
    ...(cleanVariant ? { variant: cleanVariant } : {}),
    ...(cleanQueryTerm ? { query_term: cleanQueryTerm } : {}),
  });
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function' && typeof Blob === 'function') {
      return Boolean(navigator.sendBeacon(endpoint, new Blob([body], { type: 'application/json' })));
    }
    if (typeof fetch === 'function') {
      void fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function readOutboxStorageQueue(win, storageKey) {
  try {
    const raw = win.localStorage?.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    const recovered = recoverInterruptedOutboxEntries(Array.isArray(parsed) ? parsed : []);
    win.localStorage?.setItem(storageKey, JSON.stringify(recovered));
    return recovered;
  } catch {
    return [];
  }
}

function resolveLeadEndpoint(doc, win) {
  return (
    doc.getElementById('rfq')?.getAttribute('data-lead-endpoint') ||
    /** @type {any} */ (win).SMAT_LEAD_WEBHOOK_URL ||
    DEFAULT_SMAT_LEAD_WEBHOOK_URL
  ).trim();
}

function readDomInputValue(doc, id) {
  const el = doc.getElementById(id);
  return el && 'value' in el ? String(/** @type {HTMLInputElement} */ (el).value || '').trim() : '';
}

/**
 * @param {Record<string, any>} [payload]
 * @param {{ state?: string; dataAttr?: string; cssClass?: string; message?: string; verifiedDelivery?: boolean } | null} [resolution]
 * @param {string} [endpointUrl]
 * @param {number} [httpStatus]
 */
function syncOutboxStateSnapshot(payload = {}, resolution = null, endpointUrl = '', httpStatus = 0) {
  const resolvedAttr = resolution?.dataAttr || 'offline_queued';
  saveRfqSession({
    outbox: {
      dispatchStatus: {
        status: resolution?.state || OUTBOX_STATUS.QUEUED,
        dataAttr: resolvedAttr,
        endpointUrl,
        httpStatus: Number(httpStatus || 0),
        blocked: !resolution?.verifiedDelivery,
        updatedAtIso: new Date().toISOString(),
      },
      lastPayload: payload,
    },
  });
}

function renderOutboxStatusBanner(doc, win, attemptCount = 1, httpStatus = 0) {
  const statusEl = doc.getElementById('wb-outbox-status-msg');
  if (!statusEl) return null;
  const isEn = doc.documentElement?.lang === 'en';
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  const endpointUrl = resolveLeadEndpoint(doc, win);
  const resolution = resolveHonestWebhookStatus({ endpointUrl, httpStatus, isOnline, isEn });
  statusEl.textContent = resolution.message;
  statusEl.setAttribute('data-outbox-state', resolution.dataAttr);
  statusEl.className = `wb-outbox-status font-mono-tech ${resolution.cssClass}`;
  win.dispatchEvent(new CustomEvent('smat:outbox-updated', { detail: { attemptCount, isOnline, state: resolution.state } }));
  return resolution;
}

function showCheckoutValidationError(doc, firstError, isEn) {
  const box = doc.getElementById('qw-form-validation-msg');
  const msg = isEn ? firstError.messageEn : firstError.messageEs;
  if (box) {
    box.textContent = msg;
    box.classList.remove('hidden');
    box.removeAttribute('hidden');
  }
  if (firstError.field === 'items') {
    doc.getElementById('stage-diagnostic')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  } else {
    const targetInput = /** @type {HTMLElement | null} */ (doc.getElementById(firstError.field));
    targetInput?.setAttribute('aria-invalid', 'true');
    targetInput?.focus?.();
  }
}

function clearCheckoutValidationError(doc) {
  const box = doc.getElementById('qw-form-validation-msg');
  if (box) {
    box.textContent = '';
    box.classList.add('hidden');
    box.setAttribute('hidden', '');
  }
  ['wb-name', 'wb-email', 'wb-company', 'wb-phone'].forEach((id) => {
    doc.getElementById(id)?.removeAttribute('aria-invalid');
  });
}

function readCheckoutFieldContext(doc, isEn) {
  const laneEl = /** @type {HTMLSelectElement | null} */ (doc.getElementById('qw-lane-select'));
  const groupEl = /** @type {HTMLSelectElement | null} */ (doc.getElementById('wb-mining-group-select'));
  const unitEl = /** @type {HTMLSelectElement | null} */ (doc.getElementById('wb-mining-unit-select'));
  const intentEl = /** @type {HTMLInputElement | null} */ (doc.querySelector('input[name="intent"]:checked'));
  const destModeEl = /** @type {HTMLSelectElement | null} */ (doc.getElementById('wb-destination'));
  const erpDestEl = /** @type {HTMLInputElement | null} */ (doc.getElementById('wb-erp-destination'));
  const g5El = /** @type {HTMLInputElement | null} */ (doc.getElementById('wb-g5-advance-confirm'));
  const coreEl = /** @type {HTMLInputElement | null} */ (doc.getElementById('wb-core-tradein-toggle'));
  const sessNow = loadRfqSession();
  return {
    lane: laneEl ? String(laneEl.value || '').trim() : String(sessNow.procurementLane || (isEn ? 'EXPORT_USD' : 'CAJA_CHICA_CFDI40')),
    miningGroup: groupEl ? String(groupEl.value || '').trim() : String(sessNow.miningGroup || ''),
    miningUnit: unitEl ? String(unitEl.value || '').trim() : String(sessNow.miningUnit || ''),
    intent: intentEl ? String(intentEl.value || '').trim() : String(sessNow.requestIntent || 'opex_paro'),
    deliveryMode: destModeEl ? String(destModeEl.value || '').trim() : String(sessNow.deliveryMode || ''),
    erpDestination: erpDestEl ? String(erpDestEl.value || '').trim() : String(sessNow.contact?.destination || 'Durango'),
    g5AdvanceConfirmed: g5El ? Boolean(g5El.checked) : Boolean(sessNow.g5AdvanceConfirmed),
    coreReturnEnabled: coreEl ? Boolean(coreEl.checked) : Boolean(sessNow.coreReturnEnabled),
  };
}

/**
 * Monta validación fail-closed `<form novalidate>`, cola outbox idempotente y redirección real a `/acuse/`.
 * @param {Document | null} [doc]
 * @param {Window | null} [win]
 */
export function initQuoteOutboxController(
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null
) {
  if (!doc || !win) return;
  const OUTBOX_STORAGE_KEY = 'smat_lead_outbox_v1';
  readOutboxStorageQueue(win, OUTBOX_STORAGE_KEY);

  const handleCheckoutSubmit = async () => {
    clearCheckoutValidationError(doc);
    const session = loadRfqSession();
    const isEn = doc.documentElement?.lang === 'en';
    const lang = isEn ? 'en' : 'es';
    const name = readDomInputValue(doc, 'wb-name');
    const email = readDomInputValue(doc, 'wb-email');
    const company = readDomInputValue(doc, 'wb-company');
    const phone = readDomInputValue(doc, 'wb-phone');
    const details = readDomInputValue(doc, 'wb-details');
    const ctxFields = readCheckoutFieldContext(doc, isEn);
    const destination = ctxFields.deliveryMode || ctxFields.erpDestination || 'Durango';
    const clientRef = readDomInputValue(doc, 'wb-client-ref');

    const validation = validateOrderForCheckout({
      items: session?.items || [],
      privatePartList: session?.privatePartList || [],
      contact: { name, email, company, phone },
    });
    if (!validation.valid) {
      showCheckoutValidationError(doc, validation.errors[0], isEn);
      return;
    }

    const folio = generateDeterministicFolio({
      items: session?.items || [],
      privatePartList: session?.privatePartList || [],
      email,
      company,
    });
    saveRfqSession({
      ...session,
      procurementLane: ctxFields.lane,
      miningGroup: ctxFields.miningGroup,
      miningUnit: ctxFields.miningUnit,
      requestIntent: ctxFields.intent,
      deliveryMode: ctxFields.deliveryMode,
      g5AdvanceConfirmed: ctxFields.g5AdvanceConfirmed,
      coreReturnEnabled: ctxFields.coreReturnEnabled,
      contact: { name, email, company, phone, destination: ctxFields.erpDestination || destination, clientRef, details },
      plantContext: {
        ...(session.plantContext || {}),
        name, email, company, phone,
        destination: ctxFields.erpDestination || destination,
        clientRef, details, folio,
        miningGroupId: ctxFields.miningGroup || session.plantContext?.miningGroupId || '',
        miningUnitName: ctxFields.miningUnit || session.plantContext?.miningUnitName || '',
      },
    });

    const payload = buildFullQuoteOutboxPayload({
      folio,
      name,
      company,
      phone,
      email,
      details,
      lane: ctxFields.lane,
      mining_group: ctxFields.miningGroup,
      mining_unit: ctxFields.miningUnit,
      intent: ctxFields.intent,
      destination,
      erp_destination: ctxFields.erpDestination,
      g5_advance_confirmed: ctxFields.g5AdvanceConfirmed,
      core_return_enabled: ctxFields.coreReturnEnabled,
      items: session?.items || [],
      privatePartList: session?.privatePartList || [],
      lang,
    });
    const endpointUrl = resolveLeadEndpoint(doc, win);
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    const canDispatchNow = isOnline && !isPlaceholderWebhookUrl(endpointUrl);

    const queuedIdempotencyKey = await buildIdempotencyKey(canonicalizeValue({
      folio,
      email,
      company,
      details,
      lane: payload.lane,
      mining_group: payload.mining_group,
      mining_unit: payload.mining_unit,
      intent: payload.intent,
      destination: payload.destination,
      g5_advance_confirmed: payload.g5_advance_confirmed,
      items: payload.items,
      lista_partidas_privada: payload.lista_partidas_privada,
    }));
    const initialStatus = !isOnline || !canDispatchNow ? OUTBOX_STATUS.QUEUED : OUTBOX_STATUS.SENDING;
    const updated = enqueueIdempotentOutboxEntry(readOutboxStorageQueue(win, OUTBOX_STORAGE_KEY), {
      idempotencyKey: queuedIdempotencyKey,
      folio,
      email,
      payload,
      status: initialStatus,
    });
    try { win.localStorage?.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(updated)); } catch { /* ignore */ }

    const waFallback = /** @type {HTMLAnchorElement | null} */ (doc.getElementById('qw-wa-fallback-link'));
    if (waFallback) waFallback.href = buildWhatsappOrderUrl(payload);

    let httpStatus = 0;
    if (canDispatchNow) {
      const sendResult = await dispatchLeadWebhookAsync(payload, 'web_quote_outbox', endpointUrl);
      httpStatus = sendResult.httpStatus || 0;
      const targetStatus = httpStatus === 200 ? OUTBOX_STATUS.DISPATCHED : OUTBOX_STATUS.QUEUED;
      const nextStatus = canTransition(initialStatus, targetStatus) ? targetStatus : OUTBOX_STATUS.QUEUED;
      const settled = enqueueIdempotentOutboxEntry(readOutboxStorageQueue(win, OUTBOX_STORAGE_KEY), {
        idempotencyKey: queuedIdempotencyKey,
        folio,
        email,
        payload,
        status: nextStatus,
      });
      try { win.localStorage?.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(settled)); } catch { /* ignore */ }
      if (httpStatus === 200) {
        emitFunnelTelemetryEvent('rfq_submit_ok', { doc, win, endpointUrl });
      }
    }

    const res = renderOutboxStatusBanner(doc, win, updated.length, httpStatus);
    syncOutboxStateSnapshot(payload, res, endpointUrl, httpStatus);

    const laneParam = encodeURIComponent(ctxFields.lane || (isEn ? 'EXPORT_USD' : 'CAJA_CHICA_CFDI40'));
    const statusParam = encodeURIComponent(res?.verifiedDelivery ? 'confirmed_server' : 'offline_queued');
    const baseAcuse = isEn ? '/en/thank-you/' : '/acuse/';
    const targetUrl = `${baseAcuse}?folio=${encodeURIComponent(folio)}&lane=${laneParam}&status=${statusParam}`;
    if (win.location) {
      if (typeof win.location.assign === 'function') win.location.assign(targetUrl);
      else win.location.href = targetUrl;
    }
  };

  const formEl = doc.getElementById('qw-checkout-form');
  if (formEl && formEl.getAttribute('data-outbox-form-bound') !== '1') {
    formEl.setAttribute('data-outbox-form-bound', '1');
    formEl.addEventListener('submit', (ev) => {
      ev.preventDefault();
      void handleCheckoutSubmit();
    });
  }

  const outboxBtn = doc.getElementById('cos-primary-submit-btn');
  if (outboxBtn && outboxBtn.getAttribute('data-outbox-bound') !== '1') {
    outboxBtn.setAttribute('data-outbox-bound', '1');
    outboxBtn.addEventListener('click', (ev) => {
      if (!formEl) {
        ev.preventDefault();
        void handleCheckoutSubmit();
      }
    });

    const flushPendingOutbox = async () => {
      const q = readOutboxStorageQueue(win, OUTBOX_STORAGE_KEY);
      const pending = q.filter((x) => isPendingOutboxStatus(x?.status));
      if (pending.length === 0) {
        renderOutboxStatusBanner(doc, win, q.length, 0);
        return;
      }
      const endpointUrl = resolveLeadEndpoint(doc, win);
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
      if (!isOnline || isPlaceholderWebhookUrl(endpointUrl)) {
        renderOutboxStatusBanner(doc, win, q.length, 0);
        return;
      }
      let currentQueue = q;
      let lastHttp = 0;
      let lastPayload = {};
      for (const entry of pending) {
        lastPayload = entry.payload && typeof entry.payload === 'object'
          ? entry.payload
          : { folio: entry.folio, email: entry.email || '' };
        const res = await dispatchLeadWebhookAsync(lastPayload, 'web_quote_outbox_retry', endpointUrl);
        lastHttp = res.httpStatus || 0;
        currentQueue = enqueueIdempotentOutboxEntry(currentQueue, {
          ...entry,
          idempotencyKey: entry.idempotencyKey,
          attempts: (Number(entry.attempts) || 1) + 1,
          status: lastHttp === 200 ? OUTBOX_STATUS.DISPATCHED : OUTBOX_STATUS.QUEUED,
        });
      }
      try { win.localStorage?.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(currentQueue)); } catch { /* ignore */ }
      const rendered = renderOutboxStatusBanner(doc, win, currentQueue.length, lastHttp);
      syncOutboxStateSnapshot(lastPayload, rendered, endpointUrl, lastHttp);
    };

    win.addEventListener('online', () => {
      const q = readOutboxStorageQueue(win, OUTBOX_STORAGE_KEY);
      if (!q.some((x) => isPendingOutboxStatus(x?.status))) return;
      const delayMs = computeOutboxRetryJitterMs(q.length);
      win.setTimeout(() => { void flushPendingOutbox(); }, Math.min(delayMs, 2500));
    });
    win.addEventListener('smat:outbox-retry', () => { void flushPendingOutbox(); });
  }

  const syncFallbackAndMobileSummary = () => {
    const sess = loadRfqSession();
    const items = Array.isArray(sess?.items) ? sess.items : [];
    const priv = Array.isArray(sess?.privatePartList) ? sess.privatePartList : [];
    const isEs = doc.documentElement?.lang !== 'en';
    const waFallback = /** @type {HTMLAnchorElement | null} */ (doc.getElementById('qw-wa-fallback-link'));
    const ctxFields = readCheckoutFieldContext(doc, !isEs);
    if (waFallback) {
      waFallback.href = buildWhatsappOrderUrl(
        buildFullQuoteOutboxPayload({
          folio: generateDeterministicFolio({ items, privatePartList: priv, contact: sess?.contact }),
          name: readDomInputValue(doc, 'wb-name'),
          company: readDomInputValue(doc, 'wb-company'),
          phone: readDomInputValue(doc, 'wb-phone'),
          email: readDomInputValue(doc, 'wb-email'),
          details: readDomInputValue(doc, 'wb-details'),
          lane: ctxFields.lane,
          mining_group: ctxFields.miningGroup,
          mining_unit: ctxFields.miningUnit,
          intent: ctxFields.intent,
          destination: ctxFields.deliveryMode || ctxFields.erpDestination,
          g5_advance_confirmed: ctxFields.g5AdvanceConfirmed,
          core_return_enabled: ctxFields.coreReturnEnabled,
          items,
          privatePartList: priv,
          lang: isEs ? 'es' : 'en',
        })
      );
      if (waFallback.getAttribute('data-wa-telemetry-bound') !== '1') {
        waFallback.setAttribute('data-wa-telemetry-bound', '1');
        waFallback.addEventListener('click', () => {
          emitFunnelTelemetryEvent('whatsapp_click', { doc, win });
        });
      }
    }
    const compactWrap = doc.getElementById('qw-mobile-compact-toggle-wrap');
    const compactBtn = doc.getElementById('qw-mobile-summary-toggle');
    const diagStage = doc.getElementById('stage-diagnostic');
    if (compactWrap && compactBtn && diagStage) {
      const needCompact = items.length >= 3;
      compactWrap.classList.toggle('hidden', !needCompact);
      compactWrap.hidden = !needCompact;
      if (needCompact && !diagStage.getAttribute('data-mobile-toggled')) {
        diagStage.setAttribute('data-mobile-compact', '1');
        compactBtn.textContent = isEs ? `Ver ${items.length} partidas ▾` : `Show ${items.length} items ▾`;
      }
      if (compactBtn.getAttribute('data-bound') !== '1') {
        compactBtn.setAttribute('data-bound', '1');
        compactBtn.addEventListener('click', () => {
          diagStage.setAttribute('data-mobile-toggled', '1');
          const nextCollapsed = diagStage.getAttribute('data-mobile-compact') !== '1';
          diagStage.setAttribute('data-mobile-compact', nextCollapsed ? '1' : '0');
          compactBtn.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
          const countNow = (loadRfqSession()?.items || []).length;
          compactBtn.textContent = isEs
            ? (nextCollapsed ? `Ver partidas (${countNow}) ▾` : 'Ocultar partidas ▴')
            : (nextCollapsed ? `Show items (${countNow}) ▾` : 'Hide items ▴');
        });
      }
    }
  };
  syncFallbackAndMobileSummary();
  win.addEventListener('smat:tray-updated', syncFallbackAndMobileSummary);
  win.addEventListener('smat:rfq-session-updated', syncFallbackAndMobileSummary);
  ['wb-name', 'wb-company', 'wb-phone', 'wb-email', 'wb-details'].forEach((id) => {
    doc.getElementById(id)?.addEventListener('input', syncFallbackAndMobileSummary);
  });
}
