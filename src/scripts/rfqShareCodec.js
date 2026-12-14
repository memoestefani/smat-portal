/**
 * rfqShareCodec.js
 * ---------------------------------------------------------------------------
 * Codec URL-safe determinista, compacto y lossless (?rfq_v4=..., compatible ?rfq_v3=...)
 * para transferir una requisición completa de Ingeniero a Compras en 1 clic en URL local.
 * Preserva size, material, tradeInMode y privatePartList (`ARB-SMAT-98` / `adrienverhaert/compact`).
 */

import { toCompactShareMemo, validateEngineeringMemo } from './commercialLineContract.js';

export const RFQ_SHARE_QUERY_PARAM = 'rfq_v4';
export const RFQ_SHARE_MAX_CHARS = 1800;

function toBase64UrlUtf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof btoa === 'function'
    ? btoa(bin)
    : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64UrlUtf8(token) {
  const padded = String(token || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const b64 = `${padded}${'='.repeat(padLen)}`;
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(b64, 'base64').toString('utf8');
}

function sanitizeShareStationSnapshot(snap = {}) {
  if (!snap || typeof snap !== 'object') return null;
  const clean = {};
  for (const [k, v] of Object.entries(snap)) {
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'number' && Number.isFinite(v)) clean[k] = Number(v.toFixed(4));
    else if (typeof v === 'boolean') clean[k] = v;
    else if (typeof v === 'string') clean[k] = v.slice(0, 64);
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

/**
 * Codifica el estado compartido de requisición B2B (v4 lossless) dentro del límite URL-safe.
 * Tupla de ítem v4: [skuId, qty, crit, size, material, tradeInFlag]
 * @param {Record<string, any>} session
 * @returns {string}
 */
export function encodeRfqSharePayload(session = {}) {
  const ctx = session.plantContext || {};
  const rawItems = Array.isArray(session.items) ? session.items : [];
  const compactItems = rawItems
    .slice(0, 24)
    .map((it) => {
      const size = String(it.size || '').trim().slice(0, 24);
      const needsConfirm = Boolean(it.sizeConfirmationRequired) && !size;
      const oemBlind = Boolean(it.oemMatchedBlind);
      const compactMemo = toCompactShareMemo(it.attachedEngineeringMemo ?? it.engineeringMemo);
      const flags = (needsConfirm ? 1 : 0) | (oemBlind ? 2 : 0) | (compactMemo ? 4 : 0);
      const isTradeIn = Boolean(it.tradeInMode === 'exchange' || it.tradeInMode === true || session.coreReturnEnabled);
      /** @type {any[]} */
      const row = [
        String(it.skuId || it.id || '').trim().toUpperCase().slice(0, 48),
        Math.max(1, Math.min(999, Math.round(Number(it.qty) || 1))),
        it.criticalityMode === 'STOCK_SS' ? 'S' : 'P',
        size,
        String(it.material || '').trim().toUpperCase().slice(0, 24),
        isTradeIn ? 1 : 0,
      ];
      if (flags > 0) {
        row.push(flags);
        if (compactMemo) row.push(compactMemo);
      }
      return row;
    })
    .filter(([id]) => Boolean(id));

  const privatePartList = Array.isArray(session.privatePartList)
    ? session.privatePartList.map((x) => String(x || '').trim().slice(0, 80)).filter(Boolean).slice(0, 20)
    : [];

  const stations = {};
  const rawSnaps = session.stationSnapshots || {};
  for (const [key, val] of Object.entries(rawSnaps)) {
    const s = sanitizeShareStationSnapshot(val);
    if (s) stations[key.slice(0, 20)] = s;
  }

  const compact = {
    v: 4,
    p: {
      g: String(ctx.miningGroupId || '').slice(0, 40),
      u: String(ctx.miningUnitName || '').slice(0, 80),
      c: String(ctx.company || '').slice(0, 80),
      k: String(ctx.circuit || 'bombeo').slice(0, 24),
      r: ctx.urgency === 'STOCK_SS' ? 'S' : 'P',
    },
    i: compactItems,
    ...(privatePartList.length > 0 ? { pl: privatePartList } : {}),
    s: stations,
  };

  let token = toBase64UrlUtf8(JSON.stringify(compact));
  if (token.length > RFQ_SHARE_MAX_CHARS) {
    compact.i = compact.i.map((row) => row.slice(0, 7));
    token = toBase64UrlUtf8(JSON.stringify(compact));
  }
  if (token.length > RFQ_SHARE_MAX_CHARS) {
    compact.s = {};
    token = toBase64UrlUtf8(JSON.stringify(compact));
  }
  if (token.length > RFQ_SHARE_MAX_CHARS) {
    compact.i = compact.i.slice(0, 12);
    token = toBase64UrlUtf8(JSON.stringify(compact));
  }
  return token.slice(0, RFQ_SHARE_MAX_CHARS);
}

/**
 * Decodifica tokens `?rfq_v4=...` o `?rfq_v3=...` devolviendo `null` si es inválido.
 * @param {string} rawToken
 * @returns {Record<string, any> | null}
 */
export function decodeRfqSharePayload(rawToken = '') {
  const clean = String(rawToken || '').trim();
  if (!clean || clean.length > RFQ_SHARE_MAX_CHARS) return null;
  if (!/^[A-Za-z0-9\-_]+$/.test(clean)) return null;
  try {
    const parsed = JSON.parse(fromBase64UrlUtf8(clean));
    if (!parsed || typeof parsed !== 'object' || (parsed.v !== 3 && parsed.v !== 4)) return null;
    const p = parsed.p && typeof parsed.p === 'object' ? parsed.p : {};
    const items = Array.isArray(parsed.i)
      ? parsed.i
          .filter((row) => Array.isArray(row) && typeof row[0] === 'string' && row[0].trim())
          .map((row) => {
            const sku = String(row[0]).trim().toUpperCase();
            const size = typeof row[3] === 'string' ? row[3].trim() : '';
            const material = typeof row[4] === 'string' ? row[4].trim().toUpperCase() : '';
            const tradeInMode = Boolean(row[5]);
            const flags = typeof row[6] === 'number' ? row[6] : 0;
            const sizeConfirmationRequired = !size && Boolean(flags & 1);
            const oemMatchedBlind = Boolean(flags & 2);
            const rawCompactMemo = row[7] && typeof row[7] === 'object' ? row[7] : null;
            const attachedEngineeringMemo = rawCompactMemo
              ? validateEngineeringMemo({
                  engineId: rawCompactMemo.e,
                  domain: rawCompactMemo.d || rawCompactMemo.e,
                  summary: rawCompactMemo.s || {},
                  physicsSimulated: true,
                })
              : null;
            return {
              id: sku,
              skuId: sku,
              qty: Math.max(1, Math.min(999, Math.round(Number(row[1]) || 1))),
              criticalityMode: row[2] === 'S' ? 'STOCK_SS' : 'PARO_DE_LINEA',
              ...(size ? { size } : {}),
              ...(material ? { material } : {}),
              ...(row.length > 5 ? { tradeInMode } : {}),
              ...(sizeConfirmationRequired ? { sizeConfirmationRequired } : {}),
              ...(oemMatchedBlind ? { oemMatchedBlind } : {}),
              ...(attachedEngineeringMemo ? { attachedEngineeringMemo } : {}),
            };
          })
      : [];
    const privatePartList = Array.isArray(parsed.pl)
      ? parsed.pl.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    const stationSnapshots = {};
    if (parsed.s && typeof parsed.s === 'object') {
      for (const [k, v] of Object.entries(parsed.s)) {
        const sanitized = sanitizeShareStationSnapshot(v);
        if (sanitized) stationSnapshots[k] = sanitized;
      }
    }
    return {
      version: parsed.v,
      plantContext: {
        miningGroupId: String(p.g || ''),
        miningUnitName: String(p.u || ''),
        company: String(p.c || ''),
        circuit: String(p.k || 'bombeo'),
        urgency: p.r === 'S' ? 'STOCK_SS' : 'PARO_DE_LINEA',
      },
      items,
      privatePartList,
      stationSnapshots,
    };
  } catch (_e) {
    return null;
  }
}
