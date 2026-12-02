// @ts-check
import {
  WEBHOOK_OUTBOX_STATES,
  isPlaceholderWebhookUrl,
  recoverInterruptedOutboxEntries,
  enqueueIdempotentOutboxEntry,
  resolveHonestWebhookStatus,
  computeOutboxRetryJitterMs,
} from './leadOutboxStateMachine.js';
import {
  buildIdempotencyKey,
  canonicalizeValue,
  dispatchLeadWebhookAsync,
} from './leadWebhookTransport.js';
import { loadRfqSession, saveStationSnapshot } from './rfqSessionStore.js';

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
      }))
    : [];
  const privatePartList = Array.isArray(input.privatePartList)
    ? input.privatePartList.map((x) => String(x || '').trim()).filter(Boolean)
    : [];

  const folio = String(input.folio || 'SMAT-2026-8810').trim();
  const name = String(input.name || '').trim();
  const company = String(input.company || '').trim();
  const phone = String(input.phone || '').trim();
  const email = String(input.email || '').trim();
  const details = String(input.details || '').trim();
  const lang = String(input.lang || 'es').toLowerCase() === 'en' ? 'en' : 'es';

  return {
    folio,
    name,
    company,
    phone,
    email,
    details,
    lang,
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
  const itemLines = data.items.map((it) => {
    const dims = [it.size, it.material].filter(Boolean).join(' ');
    const wt = it.unitWeightKg ? `${it.unitWeightKg} kg` : (data.lang === 'en' ? 'wt TBD' : 'peso x conf.');
    return `${it.skuId}${dims ? ` (${dims})` : ''} x${it.qty} [${wt}]`;
  });
  const header = data.lang === 'en' ? '[SMAT-DGO B2B RFQ]' : '[SMAT-DGO COTIZACION B2B]';
  const parts = [
    header,
    `Folio: ${data.folio}`,
    data.company ? `Empresa/Mina: ${data.company}` : '',
    data.name ? `Solicitante: ${data.name}` : '',
    itemLines.length ? `Partidas: ${itemLines.join('; ')}` : '',
    data.privatePartList.length ? `Lista privada: ${data.privatePartList.join(' | ')}` : '',
    data.details ? `Notas/Tag: ${data.details}` : '',
  ].filter(Boolean);
  return `https://wa.me/526183670664?text=${encodeURIComponent(parts.join(' | '))}`;
}

/**
 * Monta la cola outbox idempotente y navegacion FSM del asistente en DOM vivo.
 * @param {Document | null} [doc]
 * @param {Window | null} [win]
 */
export function initQuoteOutboxController(
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null
) {
  if (!doc || !win) return;
  const OUTBOX_STORAGE_KEY = 'smat_lead_outbox_v1';
  const readOutboxQueue = () => {
    try {
      const raw = win.localStorage?.getItem(OUTBOX_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      const recovered = recoverInterruptedOutboxEntries(Array.isArray(parsed) ? parsed : []);
      win.localStorage?.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(recovered));
      return recovered;
    } catch {
      return [];
    }
  };
  readOutboxQueue();

  const resolveEndpointUrl = () => (
    doc.getElementById('rfq')?.getAttribute('data-lead-endpoint') ||
    /** @type {any} */ (win).SMAT_LEAD_WEBHOOK_URL ||
    ''
  ).trim();

  const readInputValue = (id) => {
    const el = doc.getElementById(id);
    return el && 'value' in el ? String(/** @type {HTMLInputElement} */ (el).value || '').trim() : '';
  };

  /**
   * @param {Record<string, any>} [payload={}]
   * @param {any} [resolution=null]
   * @param {string} [endpointUrl='']
   * @param {number} [httpStatus=0]
   */
  const syncOutboxSnapshot = (payload = {}, resolution = null, endpointUrl = '', httpStatus = 0) => {
    saveStationSnapshot('outbox', {
      dispatchStatus: {
        status: resolution?.state || 'draft',
        dataAttr: resolution?.dataAttr || 'draft',
        endpointUrl,
        httpStatus: Number(httpStatus || 0),
        blocked: resolution?.dataAttr === 'draft' || resolution?.state === WEBHOOK_OUTBOX_STATES.DRAFT_LOCAL,
        updatedAtIso: new Date().toISOString(),
      },
      lastPayload: payload,
    });
  };

  const renderOutboxStatus = (attemptCount = 1, httpStatus = 0) => {
    const statusEl = doc.getElementById('wb-outbox-status-msg');
    if (!statusEl) return null;
    const isEn = doc.documentElement?.lang === 'en';
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    const endpointUrl = resolveEndpointUrl();
    const resolution = resolveHonestWebhookStatus({ endpointUrl, httpStatus, isOnline, isEn });
    statusEl.textContent = resolution.message;
    statusEl.setAttribute('data-outbox-state', resolution.dataAttr);
    statusEl.className = `wb-outbox-status font-mono-tech ${resolution.cssClass}`;
    win.dispatchEvent(new CustomEvent('smat:outbox-updated', { detail: { attemptCount, isOnline, state: resolution.state } }));
    return resolution;
  };

  const outboxBtn = doc.getElementById('wb-submit-outbox-btn');
  if (outboxBtn && outboxBtn.getAttribute('data-outbox-bound') !== '1') {
    outboxBtn.setAttribute('data-outbox-bound', '1');
    outboxBtn.addEventListener('click', async () => {
      const folio = (doc.getElementById('live-folio')?.textContent || 'SMAT-2026-8810').trim();
      const email = readInputValue('wb-email');
      const name = readInputValue('wb-name');
      const company = readInputValue('wb-company');
      const phone = readInputValue('wb-phone');
      const details = readInputValue('wb-details');
      const session = loadRfqSession();
      const lang = doc.documentElement?.lang === 'en' ? 'en' : 'es';
      const payload = buildFullQuoteOutboxPayload({
        folio,
        name,
        company,
        phone,
        email,
        details,
        items: session?.items || [],
        privatePartList: session?.privatePartList || [],
        lang,
      });
      const endpointUrl = resolveEndpointUrl();
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
      const canDispatchNow = isOnline && !isPlaceholderWebhookUrl(endpointUrl);

      const idempotencyKey = await buildIdempotencyKey(canonicalizeValue({
        folio,
        email,
        company,
        details,
        items: payload.items,
        lista_partidas_privada: payload.lista_partidas_privada,
      }));
      const updated = enqueueIdempotentOutboxEntry(readOutboxQueue(), {
        idempotencyKey,
        folio,
        email,
        status: !isOnline ? 'pending' : (canDispatchNow ? 'sending' : 'draft'),
      });
      try {
        win.localStorage?.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        /* ignore */
      }

      const waFallback = /** @type {HTMLAnchorElement | null} */ (doc.getElementById('qw-wa-fallback-link'));
      if (waFallback) waFallback.href = buildWhatsappOrderUrl(payload);

      if (!canDispatchNow) {
        const res = renderOutboxStatus(updated.length, 0);
        syncOutboxSnapshot(payload, res, endpointUrl, 0);
        return;
      }

      const sendResult = await dispatchLeadWebhookAsync(payload, 'web_quote_outbox', endpointUrl);
      const nextStatus = sendResult.httpStatus === 200 ? 'sent' : 'pending';
      const settled = enqueueIdempotentOutboxEntry(readOutboxQueue(), {
        idempotencyKey: `${folio}:${email || 'anon'}`,
        folio,
        email,
        status: nextStatus === 'sent' ? WEBHOOK_OUTBOX_STATES.CONFIRMED_HTTP_200 : 'pending',
      });
      try {
        win.localStorage?.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(settled));
      } catch {
        /* ignore */
      }
      const res = renderOutboxStatus(settled.length, sendResult.httpStatus);
      syncOutboxSnapshot(payload, res, endpointUrl, sendResult.httpStatus);
    });

    const flushPendingOutbox = async () => {
      const q = readOutboxQueue();
      const pending = q.filter((x) => x?.status === 'pending');
      if (pending.length === 0) {
        renderOutboxStatus(q.length, 0);
        return;
      }
      const endpointUrl = resolveEndpointUrl();
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
      if (!isOnline || isPlaceholderWebhookUrl(endpointUrl)) {
        renderOutboxStatus(q.length, 0);
        return;
      }
      let currentQueue = q;
      let lastHttp = 0;
      let lastPayload = {};
      for (const entry of pending) {
        lastPayload = { folio: entry.folio, email: entry.email || '' };
        const res = await dispatchLeadWebhookAsync(lastPayload, 'web_quote_outbox_retry', endpointUrl);
        lastHttp = res.httpStatus || 0;
        currentQueue = enqueueIdempotentOutboxEntry(currentQueue, {
          ...entry,
          attempts: (Number(entry.attempts) || 1) + 1,
          status: lastHttp === 200 ? WEBHOOK_OUTBOX_STATES.CONFIRMED_HTTP_200 : 'pending',
        });
      }
      try {
        win.localStorage?.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(currentQueue));
      } catch {
        /* ignore */
      }
      const rendered = renderOutboxStatus(currentQueue.length, lastHttp);
      syncOutboxSnapshot(lastPayload, rendered, endpointUrl, lastHttp);
    };

    win.addEventListener('online', () => {
      const q = readOutboxQueue();
      if (!q.some((x) => x?.status === 'pending')) return;
      const delayMs = computeOutboxRetryJitterMs(q.length);
      win.setTimeout(() => { void flushPendingOutbox(); }, Math.min(delayMs, 2500));
    });
    win.addEventListener('smat:outbox-retry', () => { void flushPendingOutbox(); });
  }

  const syncFallbackAndMobileSummary = () => {
    const sess = loadRfqSession();
    const items = Array.isArray(sess?.items) ? sess.items : [];
    const isEs = doc.documentElement?.lang !== 'en';
    const waFallback = /** @type {HTMLAnchorElement | null} */ (doc.getElementById('qw-wa-fallback-link'));
    if (waFallback) {
      waFallback.href = buildWhatsappOrderUrl(
        buildFullQuoteOutboxPayload({
          folio: doc.getElementById('live-folio')?.textContent?.trim() || 'SMAT-2026-8810',
          name: readInputValue('wb-name'),
          company: readInputValue('wb-company'),
          phone: readInputValue('wb-phone'),
          email: readInputValue('wb-email'),
          details: readInputValue('wb-details'),
          items,
          privatePartList: sess?.privatePartList || [],
          lang: isEs ? 'es' : 'en',
        })
      );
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

  doc.querySelectorAll('.qw-fsm-nav-btn[data-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target') || '';
      const targetEl = targetId ? doc.getElementById(targetId) : null;
      if (!targetEl) return;
      const detailsEl = targetEl.querySelector('details');
      if (detailsEl) detailsEl.open = true;
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}
