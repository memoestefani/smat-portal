// @ts-check
/**
 * rfqEdgeRelayCore.js
 * ---------------------------------------------------------------------------
 * Pure deterministic edge validation, HMAC-SHA256 signing, and upstream relay
 * orchestration for `/api/rfq` (Cloudflare Pages Worker + Node unit tests).
 */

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
 * Processes an edge RFQ POST request and forwards it to the configured upstream webhook.
 * Never masks 4xx/5xx failures into fake 200 responses.
 * @param {object} opts
 * @param {string} [opts.method='POST']
 * @param {Record<string, any> | null} [opts.body=null]
 * @param {Record<string, any>} [opts.env={}]
 * @param {typeof fetch | null} [opts.fetchImpl]
 * @returns {Promise<{ status: number, payload: Record<string, any> }>}
 */
export async function processRfqEdgeRelay({
  method = 'POST',
  body = null,
  env = {},
  fetchImpl = typeof fetch === 'function' ? fetch : null,
} = {}) {
  if (String(method || '').toUpperCase() !== 'POST') {
    return {
      status: 405,
      payload: { ok: false, status: 'method_not_allowed', error: 'method_not_allowed' },
    };
  }

  if (body && typeof body === 'object' && !Array.isArray(body) && String(body.event_type || '').toLowerCase() === 'telemetry') {
    const honeypot = String(body.website ?? body.website_honeypot ?? '').trim();
    if (honeypot.length > 0) {
      return {
        status: 403,
        payload: { ok: false, status: 'honeypot_blocked', error: 'honeypot_blocked' },
      };
    }
    const cleanEvent = String(body.event_name || 'commerce_surface_view').replace(/[^a-zA-Z0-9_:-]/g, '').slice(0, 64) || 'commerce_surface_view';
    const cleanRoute = String(body.route_path || '/').split('?')[0].slice(0, 128) || '/';
    return {
      status: 202,
      payload: {
        ok: true,
        status: 'telemetry_accepted',
        event_name: cleanEvent,
        route_path: cleanRoute,
      },
    };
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

  const serializedBody = JSON.stringify(normalized);
  const signature = await signLeadPayloadHmacSha256(serializedBody, String(env?.RFQ_HMAC_SECRET || ''));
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
