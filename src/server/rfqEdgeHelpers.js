// @ts-check
/**
 * rfqEdgeHelpers.js
 * ---------------------------------------------------------------------------
 * Server-side & test-verification helpers segregated from UI entry modules
 * (SLICE-MA99-B13 / GOLD-705 zero dead UI exports).
 */

import miningGroupsJson from '../../data/mining_groups.json' with { type: 'json' };
import { dispatchZeroCookieTelemetryEvent } from '../scripts/telemetryEventContract.js';

const OUTBOX_CANONICAL = Object.freeze({
  QUEUED: 'QUEUED',
  SENDING: 'SENDING',
  DISPATCHED: 'DISPATCHED',
  FAILED: 'FAILED',
});

/**
 * Tabla inmutable de transiciones legales en la máquina de estados del outbox.
 */
export const OUTBOX_TRANSITIONS = Object.freeze({
  [OUTBOX_CANONICAL.QUEUED]: Object.freeze([OUTBOX_CANONICAL.SENDING, OUTBOX_CANONICAL.DISPATCHED, OUTBOX_CANONICAL.FAILED]),
  [OUTBOX_CANONICAL.SENDING]: Object.freeze([OUTBOX_CANONICAL.QUEUED, OUTBOX_CANONICAL.DISPATCHED, OUTBOX_CANONICAL.FAILED]),
  [OUTBOX_CANONICAL.FAILED]: Object.freeze([OUTBOX_CANONICAL.QUEUED, OUTBOX_CANONICAL.SENDING]),
  [OUTBOX_CANONICAL.DISPATCHED]: Object.freeze([]),
});

/**
 * Normaliza aliases históricos (`pending`, `draft`, `sending`, `sent`) hacia `OUTBOX_STATUS`.
 * @param {unknown} rawStatus
 * @returns {'QUEUED' | 'SENDING' | 'DISPATCHED' | 'FAILED'}
 */
export function normalizeOutboxStatus(rawStatus = '') {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'sending') return OUTBOX_CANONICAL.SENDING;
  if (s === 'sent' || s === 'dispatched' || s === 'confirmed_200' || s === 'confirmado_http_200') {
    return OUTBOX_CANONICAL.DISPATCHED;
  }
  if (s === 'failed' || s === 'error' || s === 'error_http' || s === 'blocked') {
    return OUTBOX_CANONICAL.FAILED;
  }
  return OUTBOX_CANONICAL.QUEUED;
}

/**
 * Computes HMAC-SHA256 lowercase hex digest using Web Crypto SubtleCrypto.
 * Returns empty string if no secret is supplied.
 * @param {string} message
 * @param {string} [secret='']
 * @returns {Promise<string>}
 */
export async function signLeadPayloadHmacSha256(message = '', secret = '') {
  const cleanSecret = String(secret || '').trim();
  if (!cleanSecret || !globalThis.crypto?.subtle || typeof TextEncoder === 'undefined') {
    return '';
  }
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(cleanSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(String(message || '')));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Validates incoming RFQ JSON payload before relaying upstream.
 * @param {Record<string, any> | null | undefined} body
 */
export function validateRfqSubmissionBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: 'invalid_json_body' };
  }
  const honeypot = String(body.website ?? body.website_honeypot ?? '').trim();
  if (honeypot.length > 0) {
    return { ok: false, status: 403, error: 'honeypot_blocked' };
  }

  const contactName = String(body.contact_name ?? body.nombre ?? body.name ?? '').trim();
  const email = String(body.email_address ?? body.correo ?? body.email ?? '').trim();
  const company = String(body.company_name ?? body.empresa ?? body.company ?? '').trim();
  const phone = String(body.phone_number ?? body.telefono ?? body.phone ?? '').trim();

  if (!contactName || !email || !email.includes('@')) {
    return { ok: false, status: 400, error: 'missing_required_contact' };
  }

  const items = Array.isArray(body.items) ? body.items : [];
  const rawPrivate = body.lista_partidas_privada ?? body.privatePartList ?? '';
  const privateText = Array.isArray(rawPrivate)
    ? rawPrivate.map((x) => String(x || '').trim()).filter(Boolean).join('\n')
    : String(rawPrivate || '').trim();

  if (items.length === 0 && privateText.length === 0 && !String(body.codigo_smat || body.codigo || '').trim()) {
    return { ok: false, status: 400, error: 'empty_requisition' };
  }

  const rawSubject = String(body.subject || body.asunto || '').trim();
  const subject = rawSubject.startsWith('[SMAT-DGO]')
    ? rawSubject
    : `[SMAT-DGO] ${rawSubject || `Requisición B2B ${String(body.folio || 'SMAT').trim()}`}`.trim();

  const normalized = {
    ...body,
    folio: String(body.folio || '').trim(),
    contact_name: contactName,
    email_address: email,
    company_name: company,
    phone_number: phone,
    lista_partidas_privada: privateText,
    subject,
    idempotency_key: String(body.idempotency_key || body.idempotencyKey || '').trim(),
  };

  return { ok: true, status: 200, normalized };
}

/**
 * Busca un grupo minero por ID en el catálogo SSOT.
 * @param {string} [groupId='']
 */
export function findMiningGroupById(groupId = '') {
  const groups = Array.isArray(miningGroupsJson?.groups) ? miningGroupsJson.groups : [];
  const id = String(groupId || '').trim().toLowerCase();
  if (!id) return null;
  return groups.find((g) => String(g.id || '').toLowerCase() === id) || null;
}

/**
 * Emite un evento de telemetría same-origin Zero-Cookie vía `navigator.sendBeacon('/api/rfq', ...)`
 * sin PII, sin cookies ni scripts externos.
 * @param {{ endpoint?: string, eventName?: string, pathname?: string, vertical?: string, navigatorRef?: any }} [opts]
 * @returns {boolean}
 */
export function sendZeroCookieTelemetryBeacon(opts = {}) {
  const {
    endpoint = '/api/rfq',
    eventName = 'commerce_surface_view',
    pathname = '/',
    vertical = '',
    navigatorRef = typeof navigator !== 'undefined' ? navigator : null,
  } = opts;
  return dispatchZeroCookieTelemetryEvent(eventName, {
    endpoint,
    routePath: pathname,
    vertical,
    navigatorRef,
  });
}
