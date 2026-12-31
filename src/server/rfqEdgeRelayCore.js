// @ts-check
/**
 * rfqEdgeRelayCore.js
 * ---------------------------------------------------------------------------
 * Pure deterministic edge validation, HMAC-SHA256 signing, and upstream relay
 * orchestration for `/api/rfq` (Cloudflare Pages Worker + Node unit tests).
 */

import {
  signLeadPayloadHmacSha256,
  validateRfqSubmissionBody,
} from './rfqEdgeHelpers.js';
import {
  ALLOWED_FUNNEL_EVENTS,
  sanitizeTelemetryEventPayload,
} from '../scripts/telemetryEventContract.js';

export { ALLOWED_FUNNEL_EVENTS };

const TELEMETRY_KV_TTL_SECONDS = 15552000; // 180 días

function isProductionRuntime(env = {}, requestUrl = '') {
  const explicitEnv = String(env?.ENVIRONMENT || env?.NODE_ENV || '').trim().toLowerCase();
  if (explicitEnv === 'development' || explicitEnv === 'test' || explicitEnv === 'local') {
    return false;
  }
  const url = String(requestUrl || '').trim();
  if (/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(url)) {
    return false;
  }
  return String(env?.CF_PAGES || '') === '1' || explicitEnv === 'production';
}

async function processFunnelTelemetryRelay(body, env = {}, fetchImpl = typeof fetch === 'function' ? fetch : null) {
  const honeypot = String(body.website ?? body.website_honeypot ?? '').trim();
  if (honeypot.length > 0) {
    return { status: 403, payload: { ok: false, status: 'honeypot_blocked', error: 'honeypot_blocked' } };
  }
  const parsedEvent = sanitizeTelemetryEventPayload(body);
  if (!parsedEvent.ok || !parsedEvent.payload) {
    return {
      status: 400,
      payload: {
        ok: false,
        status: 'invalid_telemetry_event',
        error: 'invalid_telemetry_event',
        allowed_events: ALLOWED_FUNNEL_EVENTS,
      },
    };
  }
  const cleanEvent = parsedEvent.cleanEvent;
  const cleanRoute = parsedEvent.payload.route_path;
  const cleanSkuId = parsedEvent.payload.sku_id || '';
  const cleanVariant = parsedEvent.payload.variant || '';
  const cleanQueryTerm = parsedEvent.payload.query_term || '';
  const dayUtc = new Date().toISOString().slice(0, 10);

  const kv = env?.SMAT_TELEMETRY_KV;
  if (kv && typeof kv.get === 'function' && typeof kv.put === 'function') {
    try {
      const kvKey = `funnel:${dayUtc}:${cleanEvent}`;
      const prev = Number(await kv.get(kvKey)) || 0;
      const nextCount = prev + 1;
      await kv.put(kvKey, String(nextCount), { expirationTtl: TELEMETRY_KV_TTL_SECONDS });
      if (cleanEvent === 'unmatched_oem_query' && cleanQueryTerm) {
        const qKey = `unmatched:${dayUtc}:${cleanQueryTerm}`;
        const prevQ = Number(await kv.get(qKey)) || 0;
        await kv.put(qKey, String(prevQ + 1), { expirationTtl: TELEMETRY_KV_TTL_SECONDS });
        const queueKey = `unmatched_queue:${dayUtc}`;
        const rawQueue = await kv.get(queueKey);
        const queue = rawQueue ? JSON.parse(rawQueue) : [];
        if (Array.isArray(queue) && !queue.includes(cleanQueryTerm)) {
          const bounded = [cleanQueryTerm, ...queue].slice(0, 50);
          await kv.put(queueKey, JSON.stringify(bounded), { expirationTtl: TELEMETRY_KV_TTL_SECONDS });
        }
      }
      return {
        status: 200,
        payload: {
          ok: true,
          status: 'telemetry_persisted',
          sink: 'kv',
          event_name: cleanEvent,
          route_path: cleanRoute,
          ...(cleanSkuId ? { sku_id: cleanSkuId } : {}),
          ...(cleanVariant ? { variant: cleanVariant } : {}),
          ...(cleanQueryTerm ? { query_term: cleanQueryTerm } : {}),
          count: nextCount,
        },
      };
    } catch {
      return { status: 502, payload: { ok: false, status: 'telemetry_kv_error', error: 'telemetry_kv_error' } };
    }
  }

  // Aislamiento estricto R2: telemetry jamás cae al webhook de leads ni genera leads falsos
  const telemetryUrl = String(env?.SMAT_TELEMETRY_WEBHOOK_URL || '').trim();
  if (!telemetryUrl || !/^https?:\/\//i.test(telemetryUrl) || /REPLACE_WITH_DEPLOY_ID|PLACEHOLDER/i.test(telemetryUrl)) {
    return {
      status: 202,
      payload: {
        ok: true,
        status: 'telemetry_accepted_ephemeral',
        sink: 'ephemeral',
        event_name: cleanEvent,
        route_path: cleanRoute,
      },
    };
  }
  if (typeof fetchImpl !== 'function') {
    return { status: 503, payload: { ok: false, status: 'telemetry_unconfigured', error: 'fetch_unavailable' } };
  }
  try {
    const resp = await fetchImpl(telemetryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        event_type: 'telemetry',
        event_name: cleanEvent,
        route_path: cleanRoute,
        ...(cleanSkuId ? { sku_id: cleanSkuId } : {}),
        ...(cleanVariant ? { variant: cleanVariant } : {}),
        ...(cleanQueryTerm ? { query_term: cleanQueryTerm } : {}),
        day_utc: dayUtc,
      }),
    });
    if (resp.ok) {
      return {
        status: 200,
        payload: {
          ok: true,
          status: 'telemetry_persisted',
          sink: 'webhook',
          event_name: cleanEvent,
          route_path: cleanRoute,
        },
      };
    }
    return {
      status: Number(resp.status) || 502,
      payload: { ok: false, status: 'telemetry_upstream_error', error: 'telemetry_upstream_error' },
    };
  } catch {
    return { status: 502, payload: { ok: false, status: 'telemetry_upstream_error', error: 'telemetry_network_error' } };
  }
}

/**
 * Processes an edge RFQ POST request and forwards it to the configured upstream webhook.
 * Never masks 4xx/5xx failures into fake 200 responses.
 * @param {object} opts
 * @param {string} [opts.method='POST']
 * @param {Record<string, any> | null} [opts.body=null]
 * @param {Record<string, any>} [opts.env={}]
 * @param {string} [opts.requestUrl='']
 * @param {typeof fetch | null} [opts.fetchImpl]
 * @returns {Promise<{ status: number, payload: Record<string, any> }>}
 */
export async function processRfqEdgeRelay({
  method = 'POST',
  body = null,
  env = {},
  requestUrl = '',
  fetchImpl = typeof fetch === 'function' ? fetch : null,
} = {}) {
  if (String(method || '').toUpperCase() !== 'POST') {
    return {
      status: 405,
      payload: { ok: false, status: 'method_not_allowed', error: 'method_not_allowed' },
    };
  }

  if (body && typeof body === 'object' && !Array.isArray(body) && String(body.event_type || '').toLowerCase() === 'telemetry') {
    return processFunnelTelemetryRelay(body, env, fetchImpl);
  }

  const validation = validateRfqSubmissionBody(body);
  if (!validation.ok || !validation.normalized) {
    return {
      status: validation.status,
      payload: { ok: false, status: validation.error, error: validation.error },
    };
  }
  const normalized = validation.normalized;

  const upstreamUrl = String(
    env?.GSHEET_WEBHOOK_URL ||
    env?.SMAT_LEAD_UPSTREAM_URL ||
    env?.PUBLIC_LEAD_INTAKE_URL ||
    ''
  ).trim();

  if (!upstreamUrl || !/^https?:\/\//i.test(upstreamUrl) || /REPLACE_WITH_DEPLOY_ID|PLACEHOLDER/i.test(upstreamUrl)) {
    return {
      status: 503,
      payload: {
        ok: false,
        status: 'offline_queued',
        code: 503,
        folio: normalized.folio,
        error: 'upstream_webhook_unconfigured',
      },
    };
  }

  if (typeof fetchImpl !== 'function') {
    return {
      status: 503,
      payload: { ok: false, status: 'offline_queued', code: 503, error: 'fetch_unavailable' },
    };
  }

  const hmacSecret = String(env?.RFQ_HMAC_SECRET || '').trim();
  const isProd = isProductionRuntime(env, requestUrl);
  if (isProd && !hmacSecret) {
    return {
      status: 503,
      payload: {
        ok: false,
        status: 'hmac_secret_unconfigured',
        code: 503,
        folio: normalized.folio,
        error: 'hmac_secret_unconfigured',
      },
    };
  }

  /** @type {Record<string, any>} */
  const signedPayload = { ...normalized, _ts: Date.now() };
  delete signedPayload._sig;
  const canonicalKeys = Object.keys(signedPayload).sort();
  /** @type {Record<string, any>} */
  const canonicalBody = {};
  for (const k of canonicalKeys) canonicalBody[k] = signedPayload[k];
  const canonicalMessage = JSON.stringify(canonicalBody);
  const signature = hmacSecret ? await signLeadPayloadHmacSha256(canonicalMessage, hmacSecret) : '';
  if (signature) {
    signedPayload._sig = signature;
  }
  const serializedBody = JSON.stringify(signedPayload);
  /** @type {Record<string, string>} */
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
  };
  if (normalized.idempotency_key) {
    headers['X-SMAT-Idempotency-Key'] = normalized.idempotency_key;
  }
  if (signature) {
    headers['X-SMAT-Signature'] = `sha256=${signature}`;
  }

  try {
    const resp = await fetchImpl(upstreamUrl, {
      method: 'POST',
      headers,
      body: serializedBody,
    });
    const text = typeof resp.text === 'function' ? await resp.text() : '';
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }

    const upstreamCode = Number(parsed?.code) || Number(resp.status) || 502;
    if (resp.ok && upstreamCode >= 200 && upstreamCode < 300) {
      return {
        status: 200,
        payload: {
          ok: true,
          status: 'confirmed_server',
          code: 200,
          folio: String(parsed?.folio || normalized.folio || ''),
          idempotency_key: normalized.idempotency_key,
        },
      };
    }

    const errorStatus = upstreamCode >= 400 && upstreamCode < 500 ? upstreamCode : (upstreamCode >= 500 ? upstreamCode : 502);
    return {
      status: errorStatus,
      payload: {
        ok: false,
        status: errorStatus >= 500 ? 'offline_queued' : 'upstream_rejected',
        code: errorStatus,
        folio: normalized.folio,
        error: String(parsed?.error || parsed?.message || 'upstream_error'),
      },
    };
  } catch (err) {
    return {
      status: 503,
      payload: {
        ok: false,
        status: 'offline_queued',
        code: 503,
        folio: normalized.folio,
        error: String(/** @type {any} */ (err)?.message || 'upstream_unreachable'),
      },
    };
  }
}
