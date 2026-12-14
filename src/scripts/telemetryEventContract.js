// @ts-check
/**
 * telemetryEventContract.js
 * ---------------------------------------------------------------------------
 * Contrato único compartido (Edge Worker + Cliente) para telemetría zero-cookie.
 * Consolida allowlist de 6 eventos, sanitización 0-PII y emisor único navegador -> `/api/rfq`.
 */

export const ALLOWED_FUNNEL_EVENTS = Object.freeze([
  'commerce_surface_view',
  'pdp_add',
  'list_attach',
  'rfq_submit_ok',
  'whatsapp_click',
  'unmatched_oem_query',
]);

/**
 * Verifica pertenencia estricta al catálogo cerrado de eventos de embudo.
 * @param {unknown} eventName
 * @returns {boolean}
 */
function isAllowedFunnelEvent(eventName) {
  return ALLOWED_FUNNEL_EVENTS.includes(String(eventName || '').trim());
}

/**
 * Sanitiza un token libre evitando filtrar correos electrónicos o teléfonos en telemetría 0-PII.
 * @param {unknown} raw
 * @param {number} [maxLen=48]
 * @returns {string}
 */
function sanitizeTelemetryToken(raw, maxLen = 48) {
  return String(raw || '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b\d{7,}\b/g, '[num]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Normaliza y valida un evento crudo recibido en `/api/rfq` o construido en navegador.
 * @param {Record<string, any> | null | undefined} body
 */
export function sanitizeTelemetryEventPayload(body) {
  const src = body && typeof body === 'object' ? body : {};
  const cleanEvent = String(src.event_name || src.event || '').trim();
  if (!isAllowedFunnelEvent(cleanEvent)) {
    return { ok: false, error: 'invalid_telemetry_event', cleanEvent };
  }
  const routePath = String(src.route_path || src.route_origin || '/').split('?')[0].split('#')[0].slice(0, 128) || '/';
  const skuId = sanitizeTelemetryToken(src.sku_id ?? src.skuId, 48);
  const variant = sanitizeTelemetryToken(src.variant, 48);
  const queryTerm = sanitizeTelemetryToken(src.query_term ?? src.queryTerm, 64);
  const vertical = sanitizeTelemetryToken(src.vertical, 32);
  return {
    ok: true,
    cleanEvent,
    payload: {
      event_type: 'telemetry',
      event_name: cleanEvent,
      route_path: routePath,
      ...(skuId ? { sku_id: skuId } : {}),
      ...(variant ? { variant } : {}),
      ...(queryTerm ? { query_term: queryTerm } : {}),
      ...(vertical ? { vertical } : {}),
    },
  };
}

/**
 * Emisor navegador único zero-cookie hacia `/api/rfq` via sendBeacon o fetch keepalive.
 * @param {string} eventName
 * @param {{ endpoint?: string, routePath?: string, skuId?: string, variant?: string, queryTerm?: string, vertical?: string, navigatorRef?: any }} [opts={}]
 * @returns {boolean}
 */
export function dispatchZeroCookieTelemetryEvent(eventName, opts = {}) {
  const endpoint = String(opts.endpoint || '/api/rfq').trim();
  if (!endpoint.startsWith('/')) return false;
  const nav = opts.navigatorRef !== undefined
    ? opts.navigatorRef
    : (typeof navigator !== 'undefined' ? navigator : null);
  if (nav && nav.onLine === false) return false;
  const sanitized = sanitizeTelemetryEventPayload({
    event_name: eventName,
    route_path: opts.routePath || (typeof window !== 'undefined' ? window.location?.pathname || '/' : '/'),
    sku_id: opts.skuId,
    variant: opts.variant,
    query_term: opts.queryTerm,
    vertical: opts.vertical,
  });
  if (!sanitized.ok) return false;
  const body = JSON.stringify(sanitized.payload);
  try {
    if (nav && typeof nav.sendBeacon === 'function' && typeof Blob === 'function') {
      return Boolean(nav.sendBeacon(endpoint, new Blob([body], { type: 'application/json' })));
    }
    if (typeof fetch === 'function') {
      void fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {});
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
