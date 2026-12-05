// @ts-check
/**
 * zeroCookieAttribution.js — Atribucion en memoria RAM sin cookies ni localStorage (`V20.0`).
 * Proyecta origen de referencia (`SRC`) y ruta de origen (`REF`) hacia enlaces WhatsApp
 * y notas de compras sin scripts de terceros ni stubs gtag zombis.
 */

/**
 * Extrae el dominio de referencia limpio sin PII ni query strings.
 * @param {string} [referrerStr]
 * @param {string} [ownHost]
 * @returns {string}
 */
function extractReferrerHost(referrerStr = '', ownHost = 'smatminerals.com') {
  const raw = String(referrerStr || '').trim();
  if (!raw) return 'direct';
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
    if (!host || host === ownHost.toLowerCase().replace(/^www\./, '')) {
      return 'direct';
    }
    return host;
  } catch {
    return 'direct';
  }
}

/**
 * Construye etiqueta compacta de atribucion en memoria (`[SMAT-DGO | REF: ... | SRC: ...]`).
 * @param {{ pathname?: string, referrer?: string, extra?: string }} [params]
 * @returns {string}
 */
function buildAttributionTag({ pathname = '/', referrer = '', extra = '' } = {}) {
  const cleanPath = String(pathname || '/').split('?')[0].split('#')[0] || '/';
  const srcHost = extractReferrerHost(referrer);
  const parts = ['SMAT-DGO', `REF: ${cleanPath}`, `SRC: ${srcHost}`];
  if (extra) parts.push(String(extra).trim());
  return `[${parts.join(' | ')}]`;
}

/**
 * Enriquece un enlace `https://wa.me/...` con el host de referencia en memoria sin mutar historial.
 * @param {string} href
 * @param {{ pathname?: string, referrer?: string }} [ctx]
 * @returns {string}
 */
function enrichWhatsappHref(href, ctx = {}) {
  const raw = String(href || '');
  if (!raw.startsWith('https://wa.me/')) return raw;
  try {
    const parsed = new URL(raw);
    const text = parsed.searchParams.get('text') || '';
    if (/\bSRC:\s*/i.test(text)) return raw;
    const srcHost = extractReferrerHost(ctx.referrer);
    const tag = buildAttributionTag({ pathname: ctx.pathname, referrer: ctx.referrer });
    const nextText = text
      ? (/\[SMAT-DGO\b/i.test(text) ? `${text} | SRC: ${srcHost}` : `${tag} ${text}`)
      : tag;
    parsed.searchParams.set('text', nextText);
    return parsed.toString();
  } catch {
    return raw;
  }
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
  if (!navigatorRef || typeof navigatorRef.sendBeacon !== 'function') return false;
  if (!String(endpoint || '').startsWith('/')) return false;
  const cleanPath = String(pathname || '/').split('?')[0].split('#')[0] || '/';
  const payload = JSON.stringify({
    event_type: 'telemetry',
    event_name: String(eventName || 'commerce_surface_view').slice(0, 64),
    route_path: cleanPath.slice(0, 128),
    vertical: String(vertical || '').slice(0, 32),
    ts: Date.now(),
  });
  try {
    const body = typeof Blob !== 'undefined' ? new Blob([payload], { type: 'application/json' }) : payload;
    return Boolean(navigatorRef.sendBeacon(endpoint, body));
  } catch {
    return false;
  }
}

/**
 * Inicializa el enriquecimiento en memoria para todos los enlaces WhatsApp del documento.
 * @param {Document | any | null} [doc]
 * @param {{ pathname?: string, referrer?: string, skipBeacon?: boolean }} [overrideCtx]
 * @returns {number}
 */
export function initZeroCookieWhatsappAttribution(
  doc = typeof document !== 'undefined' ? document : null,
  overrideCtx = {}
) {
  if (!doc || typeof doc.querySelectorAll !== 'function') return 0;
  const pathname =
    overrideCtx.pathname ?? (typeof window !== 'undefined' && window.location ? window.location.pathname : '/');
  const referrer = overrideCtx.referrer ?? (typeof doc.referrer === 'string' ? doc.referrer : '');
  const links = doc.querySelectorAll('a[href^="https://wa.me/"]');
  let updated = 0;
  links.forEach((el) => {
    const current = el.getAttribute('href') || '';
    const enriched = enrichWhatsappHref(current, { pathname, referrer });
    if (enriched !== current) {
      el.setAttribute('href', enriched);
      updated += 1;
    }
  });
  if (!overrideCtx.skipBeacon && typeof window !== 'undefined' && /^https?:$/i.test(window.location?.protocol || '')) {
    sendZeroCookieTelemetryBeacon({ pathname });
  }
  return updated;
}
