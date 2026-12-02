/**
 * SMAT Minerals — Despacho de Transporte Webhook Outbox (`SLICE-V15A-13`)
 * Separa el transporte HTTP `fetch()` del núcleo puro exportador SAP/TSV
 * e implementa canonicalización determinista + llave SHA-256 idempotente (`local-first-outbox-sync`).
 */

import { DEFAULT_SMAT_LEAD_WEBHOOK_URL } from './districtProfilesAndSkuCatalog.js';
import { isPlaceholderWebhookUrl } from './leadOutboxStateMachine.js';
import { loadRfqSession } from './rfqSessionStore.js';
import { buildLeadWebhookPayload } from './sapAndLeadExportEngine.js';

const _dispatchInFlight = new Set();

/**
 * Canonicaliza recursivamente objetos y arreglos con orden lexicográfico de llaves.
 * @param {any} value
 * @returns {any}
 */
export function canonicalizeValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => canonicalizeValue(item));
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] !== undefined) out[key] = canonicalizeValue(value[key]);
  }
  return out;
}

/**
 * Genera huella idempotente SHA-256 determinista del envío (con fallback FNV-1a).
 * @param {Record<string, any>} [payload={}]
 * @returns {Promise<string>}
 */
export async function buildIdempotencyKey(payload = {}) {
  const canonicalJson = JSON.stringify(canonicalizeValue({
    folio: payload.folio || '',
    correo: payload.correo || payload.email || '',
    empresa: payload.empresa || payload.company || '',
    codigo_smat: payload.codigo_smat || payload.codigo || '',
    lista_partidas_privada: payload.lista_partidas_privada || '',
    detalles: payload.detalles || '',
  }));
  try {
    if (globalThis.crypto?.subtle && typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(canonicalJson);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
      return `smat-idem-${hex}`;
    }
  } catch { /* fallback determinista */ }
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonicalJson.length; i++) {
    hash ^= canonicalJson.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `smat-idem-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Resuelve el endpoint de leads con precedencia explícita.
 * @param {string} [webhookUrl='']
 * @returns {string}
 */
function resolveLeadWebhookEndpoint(webhookUrl = '') {
  /** @type {any} */
  const meta = import.meta;
  const envUrl = meta && meta.env && typeof meta.env.PUBLIC_LEAD_WEBHOOK_URL === 'string'
    ? meta.env.PUBLIC_LEAD_WEBHOOK_URL
    : '';
  const winUrl = typeof window !== 'undefined' && window.SMAT_LEAD_WEBHOOK_URL ? window.SMAT_LEAD_WEBHOOK_URL : '';
  return String(webhookUrl || envUrl || winUrl || DEFAULT_SMAT_LEAD_WEBHOOK_URL).trim();
}

/**
 * Despacho asíncrono con deduplicación en vuelo (`_dispatchInFlight`) y verificación `code === 200`.
 * @param {Record<string, any>} [d={}]
 * @param {string} [channelOrigin='web_quote_outbox']
 * @param {string} [webhookUrl='']
 * @returns {Promise<{ httpStatus: number, dispatched: boolean, payload?: any, idempotencyKey?: string, error?: string }>}
 */
export async function dispatchLeadWebhookAsync(d = {}, channelOrigin = 'web_quote_outbox', webhookUrl = '') {
  const honeypotVal = d.website || d.website_honeypot || '';
  if (honeypotVal && String(honeypotVal).trim().length > 0) {
    return { httpStatus: 403, dispatched: false, error: 'honeypot_blocked' };
  }
  const resolvedEndpoint = resolveLeadWebhookEndpoint(webhookUrl);
  if (isPlaceholderWebhookUrl(resolvedEndpoint) || typeof fetch !== 'function') {
    return { httpStatus: 0, dispatched: false };
  }
  const sessionPrivateList = typeof window !== 'undefined' ? (loadRfqSession().privatePartList || []) : [];
  const rawPrivate = d.lista_partidas_privada ?? d.privatePartList ?? sessionPrivateList;
  const listaPrivada = Array.isArray(rawPrivate) ? rawPrivate.join(' | ') : String(rawPrivate || '').trim();
  const basePayload = buildLeadWebhookPayload(d, channelOrigin);
  const enriched = { ...basePayload, lista_partidas_privada: listaPrivada };
  const idempotencyKey = await buildIdempotencyKey(enriched);
  const payload = { ...enriched, idempotency_key: idempotencyKey };

  if (_dispatchInFlight.has(idempotencyKey)) {
    return { httpStatus: 429, dispatched: false, payload, idempotencyKey, error: 'duplicate_in_flight' };
  }
  _dispatchInFlight.add(idempotencyKey);
  try {
    const resp = await fetch(resolvedEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    let code = Number(resp?.status) || (resp?.ok ? 200 : 500);
    if (code === 200 && resp && typeof resp.text === 'function') {
      try {
        const bodyText = await resp.text();
        const parsed = bodyText ? JSON.parse(bodyText) : null;
        if (parsed && Number.isFinite(Number(parsed.code))) code = Number(parsed.code);
      } catch { /* Conserva HTTP status de transporte */ }
    }
    return { httpStatus: code, dispatched: code === 200, payload, idempotencyKey };
  } catch (err) {
    return { httpStatus: 503, dispatched: false, payload, idempotencyKey, error: String(err?.message || err || 'network_error') };
  } finally {
    _dispatchInFlight.delete(idempotencyKey);
  }
}
