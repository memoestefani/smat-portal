/**
 * SMAT Minerals — Despacho de Transporte Webhook Outbox (`SLICE-V54-05`)
 * Separa el transporte HTTP `fetch()` del núcleo puro exportador SAP/TSV
 * para respetar el Invariante Zero-Network en `sapAndLeadExportEngine.js`.
 */

import { DEFAULT_SMAT_LEAD_WEBHOOK_URL } from './districtProfilesAndSkuCatalog.js';
import { isPlaceholderWebhookUrl } from './leadOutboxStateMachine.js';
import { buildLeadWebhookPayload } from './sapAndLeadExportEngine.js';

/**
 * Resuelve el endpoint de leads con precedencia explícita:
 * argumento > `PUBLIC_LEAD_WEBHOOK_URL` (build Astro/Vite) > `window.SMAT_LEAD_WEBHOOK_URL` > default SSOT.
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
 * Despacho asíncrono con verificación real de código HTTP para la FSM outbox del Paso 3.
 * Google Apps Script responde siempre HTTP 200 a nivel transporte; el código honesto
 * se lee del cuerpo JSON (`code`) y solo `code === 200` cuenta como `dispatched`.
 * @param {Record<string, any>} [d={}]
 * @param {string} [channelOrigin='web_quote_outbox']
 * @param {string} [webhookUrl='']
 * @returns {Promise<{ httpStatus: number, dispatched: boolean, payload?: any, error?: string }>}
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
  const payload = buildLeadWebhookPayload(d, channelOrigin);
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
      } catch {
        /* Cuerpo no-JSON: se conserva el código HTTP de transporte */
      }
    }
    return { httpStatus: code, dispatched: code === 200, payload };
  } catch (err) {
    return { httpStatus: 503, dispatched: false, payload, error: String(err?.message || err || 'network_error') };
  }
}
