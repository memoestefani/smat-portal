/**
 * tools/ping_indexnow.mjs — Notificador delta cero-dependencias a IndexNow (Bing / ChatGPT Search / Yandex).
 * Absorbe pageFingerprint SHA-256 semantico (19nbrown) y cache de delta versionado con reintentos (velohost).
 * Uso:
 *   node tools/ping_indexnow.mjs --dry-run
 *   node tools/ping_indexnow.mjs --push [--force]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_HOST = 'smatminerals.com';
const SITE_ORIGIN = `https://${SITE_HOST}`;
const KEY_VALUE = 'a7d9e4c2b8f1406395a2c6e1d4b8f037';
const KEY_FILENAME = `${KEY_VALUE}.txt`;
const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
const STATE_REL_PATH = 'data/seo/indexnow_last_submitted.json';

const EXCLUDED_URL_PATTERNS = [
  /\/acuse(\/|$)/i,
  /\/thank-you(\/|$)/i,
  /\/cotizar(\/|$)/i,
  /\/quote(\/|$)/i,
  /\/admin(\/|$)/i,
];

function decodeXmlEntities(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Extrae las URLs publicas validas desde un sitemap XML sin dependencias externas.
 * @param {string} xmlText
 * @returns {string[]}
 */
export function extractUrlsFromSitemapXml(xmlText) {
  const urls = [];
  const seen = new Set();
  const matches = String(xmlText || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi);
  for (const m of matches) {
    const rawUrl = decodeXmlEntities(String(m[1] || '').trim());
    if (!rawUrl || !rawUrl.startsWith(SITE_ORIGIN)) continue;
    if (EXCLUDED_URL_PATTERNS.some((re) => re.test(rawUrl))) continue;
    if (!seen.has(rawUrl)) {
      seen.add(rawUrl);
      urls.push(rawUrl);
    }
  }
  return urls;
}

/**
 * Calcula huella SHA-256 semantica de HTML en dist/ ignorando hashes de CSS/JS.
 * Retorna null si la pagina declara noindex o canonical distinto al esperado.
 * @param {string} htmlText
 * @param {string} expectedUrl
 * @returns {string | null}
 */
export function computeDistPageFingerprint(htmlText, expectedUrl) {
  const html = String(htmlText || '');
  const robotsMatch = html.match(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']robots["']/i);
  if (robotsMatch && /\b(noindex|none)\b/i.test(robotsMatch[1])) {
    return null;
  }

  const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)
    || html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i);
  if (canonicalMatch) {
    try {
      const resolvedCanonical = new URL(canonicalMatch[1], expectedUrl).href;
      if (resolvedCanonical !== expectedUrl) return null;
    } catch {
      return null;
    }
  }

  const title = (html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').trim();
  const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const description = (descMatch?.[1] || '').trim();
  const mainHtml = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || html;
  const mainText = mainHtml
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ title, description, mainText }))
    .digest('hex');
}

function resolveDistHtmlPathForUrl(distDir, pageUrl) {
  const pathname = new URL(pageUrl).pathname;
  const trimmed = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  return trimmed ? path.join(distDir, trimmed, 'index.html') : path.join(distDir, 'index.html');
}

/**
 * Calcula delta de URLs publicables cuyas huellas semanticas cambiaron o son nuevas.
 * @param {{ sitemapXml: string, distDir: string, prevState?: { entries?: Record<string, string> }, force?: boolean }} params
 */
export function computeIndexNowDelta({ sitemapXml, distDir, prevState = { entries: {} }, force = false }) {
  const candidates = extractUrlsFromSitemapXml(sitemapXml);
  const prevEntries = prevState?.entries && typeof prevState.entries === 'object' ? prevState.entries : {};
  /** @type {Record<string, string>} */
  const nextEntries = {};
  /** @type {string[]} */
  const deltaUrls = [];
  /** @type {string[]} */
  const missingDistUrls = [];
  let skippedNoIndex = 0;

  for (const pageUrl of candidates) {
    const htmlPath = resolveDistHtmlPathForUrl(distDir, pageUrl);
    if (!fs.existsSync(htmlPath)) {
      missingDistUrls.push(pageUrl);
      continue;
    }
    const html = fs.readFileSync(htmlPath, 'utf8');
    const fp = computeDistPageFingerprint(html, pageUrl);
    if (!fp) {
      skippedNoIndex += 1;
      continue;
    }
    nextEntries[pageUrl] = fp;
    if (force || prevEntries[pageUrl] !== fp) {
      deltaUrls.push(pageUrl);
    }
  }

  return { candidates, deltaUrls, nextEntries, missingDistUrls, skippedNoIndex };
}

/**
 * Construye el payload JSON oficial de IndexNow.
 * @param {{ xmlText: string, keyText: string, urlListOverride?: string[] | null }} params
 */
export function buildIndexNowPayloadFromXml({ xmlText, keyText, urlListOverride = null }) {
  const key = String(keyText || '').trim();
  if (!/^[a-zA-Z0-9-]{8,128}$/.test(key)) {
    throw new Error(`[E_INDEXNOW_KEY_INVALID] Clave IndexNow invalida: '${key}'`);
  }
  const urlList = Array.isArray(urlListOverride) ? urlListOverride : extractUrlsFromSitemapXml(xmlText);
  return {
    host: SITE_HOST,
    key,
    keyLocation: `${SITE_ORIGIN}/${KEY_FILENAME}`,
    urlList,
  };
}

async function postBatchWithRetry(endpoint, payload, retryAttempts = 3) {
  let lastError = null;
  for (let attempt = 1; attempt <= retryAttempts; attempt += 1) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok || res.status === 202) {
        return { ok: true, status: res.status };
      }
      const bodyText = await res.text().catch(() => '');
      lastError = new Error(`[E_INDEXNOW_HTTP_${res.status}] ${bodyText}`);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
    if (attempt < retryAttempts) {
      const delayMs = 1000 * attempt;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError || new Error('[E_INDEXNOW_UNKNOWN]');
}

export async function runIndexNowCli(argv = process.argv.slice(2)) {
  const isPush = argv.includes('--push');
  const isForce = argv.includes('--force');
  const useLiveSitemap = argv.includes('--live-sitemap');
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const siteRoot = path.resolve(scriptDir, '..');
  const keyPath = path.join(siteRoot, 'public', KEY_FILENAME);
  const distDir = path.join(siteRoot, 'dist');
  const sitemapPath = path.join(distDir, 'sitemap-0.xml');
  const statePath = path.join(siteRoot, STATE_REL_PATH);

  const keyText = fs.readFileSync(keyPath, 'utf8');
  const prevState = fs.existsSync(statePath)
    ? JSON.parse(fs.readFileSync(statePath, 'utf8'))
    : { schema_version: 1, host: SITE_HOST, last_pushed_at: null, entries: {} };

  let xmlText = '';
  let delta;
  if (useLiveSitemap) {
    const res = await fetch(`${SITE_ORIGIN}/sitemap-0.xml`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      throw new Error(`[E_LIVE_SITEMAP_HTTP_${res.status}] No se pudo leer ${SITE_ORIGIN}/sitemap-0.xml`);
    }
    xmlText = await res.text();
    const candidates = extractUrlsFromSitemapXml(xmlText);
    const prevEntries = prevState?.entries && typeof prevState.entries === 'object' ? prevState.entries : {};
    const nextEntries = { ...prevEntries };
    const urlBlocks = [...xmlText.matchAll(/<url>([\s\S]*?)<\/url>/gi)];
    const lastmodByUrl = new Map();
    for (const m of urlBlocks) {
      const loc = decodeXmlEntities((m[1].match(/<loc>\s*([^<\s]+)\s*<\/loc>/i)?.[1] || '').trim());
      const lastmod = (m[1].match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i)?.[1] || '').trim();
      if (loc) lastmodByUrl.set(loc, lastmod);
    }
    const deltaUrls = [];
    for (const pageUrl of candidates) {
      const liveSig = crypto.createHash('sha256').update(`${pageUrl}|${lastmodByUrl.get(pageUrl) || ''}`).digest('hex');
      if (isForce || prevEntries[pageUrl] !== liveSig) {
        deltaUrls.push(pageUrl);
        nextEntries[pageUrl] = prevEntries[pageUrl] || liveSig;
      }
    }
    delta = { candidates, deltaUrls, nextEntries, missingDistUrls: [], skippedNoIndex: 0 };
  } else {
    if (!fs.existsSync(sitemapPath)) {
      throw new Error(`[E_SITEMAP_MISSING] Ejecute 'npm run build' antes de IndexNow (${sitemapPath})`);
    }
    xmlText = fs.readFileSync(sitemapPath, 'utf8');
    delta = computeIndexNowDelta({ sitemapXml: xmlText, distDir, prevState, force: isForce });
    if (delta.missingDistUrls.length > 0) {
      throw new Error(`[E_INDEXNOW_0404] URLs en sitemap sin HTML en dist/: ${delta.missingDistUrls.join(', ')}`);
    }
  }

  const payload = buildIndexNowPayloadFromXml({
    xmlText,
    keyText,
    urlListOverride: delta.deltaUrls,
  });

  if (!isPush) {
    console.log(
      `[DRY-RUN IndexNow] host=${payload.host} keyLocation=${payload.keyLocation} total=${delta.candidates.length} delta=${payload.urlList.length} skippedNoIndex=${delta.skippedNoIndex}`
    );
    return { mode: 'dry-run', status: 0, payload, delta };
  }

  if (payload.urlList.length === 0) {
    console.log(`[PUSH IndexNow] Sin delta pendiente (${delta.candidates.length} URLs ya sincronizadas).`);
    return { mode: 'push', status: 200, payload, delta };
  }

  let finalStatus = 200;
  for (let i = 0; i < payload.urlList.length; i += 10000) {
    const batch = payload.urlList.slice(i, i + 10000);
    const res = await postBatchWithRetry(INDEXNOW_ENDPOINT, {
      ...payload,
      urlList: batch,
    });
    finalStatus = res.status;
  }

  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(
    statePath,
    JSON.stringify(
      {
        schema_version: 1,
        host: SITE_HOST,
        key_location: payload.keyLocation,
        last_pushed_at: new Date().toISOString(),
        last_http_status: finalStatus,
        last_batch_count: payload.urlList.length,
        entries: delta.nextEntries,
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  console.log(`[PUSH IndexNow] HTTP ${finalStatus} (${payload.urlList.length} URLs delta enviadas y guardadas)`);
  return { mode: 'push', status: finalStatus, payload, delta };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  runIndexNowCli().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
