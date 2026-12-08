// @ts-check
/**
 * pdpBuyBoxProjection.js
 * ---------------------------------------------------------------------------
 * Proyecciones puras LCOM4=1 para el Buy Box atómico (RC-2.1 / RC-2.2 / ARB-SMAT-97):
 * escritor único de masa sin prefijo duplicado, enlace WhatsApp estructurado y telemetría.
 */

const SMAT_WA_ENDPOINT = 'https://wa.me/526183670664';

/**
 * Normaliza el valor de masa para <dd data-pdp-mass-badge> cuando el <dt> ya provee 'Peso:' / 'Weight:'.
 * @param {string | number | null | undefined} massDisplay
 * @returns {string}
 */
export function formatBuyBoxWeightValue(massDisplay) {
  if (massDisplay === null || massDisplay === undefined) return 'Según configuración';
  const cleaned = String(massDisplay)
    .replace(/^(?:Peso|Weight)\s*:\s*/i, '')
    .trim();
  return cleaned || 'Según configuración';
}

/**
 * Construye URL WhatsApp estructurada co-primaria con SKU, medida/serie, material, modalidad y masa.
 * @param {{
 *   skuId?: string,
 *   title?: string,
 *   size?: string,
 *   material?: string,
 *   qty?: number,
 *   massDisplay?: string,
 *   tradeInMode?: string,
 *   lang?: 'es' | 'en'
 * }} [params]
 * @returns {string}
 */
export function buildStructuredPdpWhatsAppUrl(params = {}) {
  const {
    skuId = '',
    title = '',
    size = '',
    material = '',
    qty = 1,
    massDisplay = '',
    tradeInMode = 'none',
    lang = 'es',
  } = params;
  const isEn = String(lang).toLowerCase() === 'en';
  const cleanQty = Math.max(1, Math.min(999, Math.round(Number(qty) || 1)));
  const cleanMass = formatBuyBoxWeightValue(massDisplay);
  const tradeInNote = tradeInMode === 'exchange'
    ? (isEn ? ' | GGG40 Core Exchange (-22%)' : ' | Intercambio Casco GGG40 (-22%)')
    : '';
  const msg = isEn
    ? `[SMAT-DGO] Please quote ${cleanQty}x ${title || skuId} (${skuId} | Size: ${size} | Material: ${material} | Weight: ${cleanMass}${tradeInNote}).`
    : `[SMAT-DGO] Solicito cotizar ${cleanQty}x ${title || skuId} (${skuId} | Medida: ${size} | Material: ${material} | Peso: ${cleanMass}${tradeInNote}).`;
  return `${SMAT_WA_ENDPOINT}?text=${encodeURIComponent(msg)}`;
}

/**
 * Emite baliza zero-cookie `whatsapp_click` a /api/rfq sin bloquear navegación hacia wa.me.
 * @param {{ routeOrigin?: string, skuId?: string, variant?: string }} [meta]
 * @returns {boolean}
 */
export function emitPdpWhatsAppTelemetry(meta = {}) {
  const rawRoute = String(meta.routeOrigin || (typeof window !== 'undefined' ? window.location?.pathname || '/productos/' : '/productos/'));
  const routePath = rawRoute.split('?')[0].slice(0, 128) || '/productos/';
  const payload = JSON.stringify({
    event_type: 'telemetry',
    event_name: 'whatsapp_click',
    route_path: routePath,
    sku_id: String(meta.skuId || '').slice(0, 48),
    variant: String(meta.variant || '').slice(0, 48),
  });
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' });
      return navigator.sendBeacon('/api/rfq', blob);
    }
    if (typeof fetch === 'function') {
      fetch('/api/rfq', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
