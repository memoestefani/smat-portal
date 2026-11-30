/**
 * tools/ping_indexnow.mjs — Notificador cero-dependencias a IndexNow (Bing / ChatGPT Search / Yandex).
 * Uso:
 *   node tools/ping_indexnow.mjs --dry-run
 *   node tools/ping_indexnow.mjs --push
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_HOST = 'smatminerals.com';
const SITE_ORIGIN = `https://${SITE_HOST}`;
const KEY_FILENAME = 'smat-indexnow-key.txt';
const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';

const EXCLUDED_URL_PATTERNS = [
  /\/acuse(\/|$)/i,
  /\/thank-you(\/|$)/i,
  /\/cotizar(\/|$)/i,
  /\/quote(\/|$)/i,
  /\/admin(\/|$)/i,
];

/**
 * Extrae las URLs publicas validas desde un sitemap XML sin dependencias externas.
 */
export function extractUrlsFromSitemapXml(xmlText) {
  const urls = [];
  const seen = new Set();
  const matches = String(xmlText || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi);
  for (const m of matches) {
    const rawUrl = String(m[1] || '').trim();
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
 * Construye el payload JSON oficial de IndexNow.
 */
export function buildIndexNowPayloadFromXml({ xmlText, keyText }) {
  const key = String(keyText || '').trim();
  if (!/^[a-zA-Z0-9-]{8,128}$/.test(key)) {
    throw new Error(`[E_INDEXNOW_KEY_INVALID] Clave IndexNow invalida: '${key}'`);
  }
  const urlList = extractUrlsFromSitemapXml(xmlText);
  return {
    host: SITE_HOST,
    key,
    keyLocation: `${SITE_ORIGIN}/${KEY_FILENAME}`,
    urlList,
  };
}

export async function runIndexNowCli(argv = process.argv.slice(2)) {
  const isPush = argv.includes('--push');
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const siteRoot = path.resolve(scriptDir, '..');
  const keyPath = path.join(siteRoot, 'public', KEY_FILENAME);
  const sitemapPath = path.join(siteRoot, 'dist', 'sitemap-0.xml');

  const keyText = fs.readFileSync(keyPath, 'utf8');
  if (!fs.existsSync(sitemapPath)) {
    throw new Error(`[E_SITEMAP_MISSING] Ejecute 'npm run build' antes de IndexNow (${sitemapPath})`);
  }
  const xmlText = fs.readFileSync(sitemapPath, 'utf8');
  const payload = buildIndexNowPayloadFromXml({ xmlText, keyText });

  if (!isPush) {
    console.log(
      `[DRY-RUN IndexNow] host=${payload.host} keyLocation=${payload.keyLocation} urls=${payload.urlList.length}`
    );
    return { mode: 'dry-run', status: 0, payload };
  }

  const res = await fetch(INDEXNOW_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
  });
  console.log(`[PUSH IndexNow] HTTP ${res.status} (${payload.urlList.length} URLs enviadas)`);
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`[E_INDEXNOW_HTTP_${res.status}] ${bodyText}`);
  }
  return { mode: 'push', status: res.status, payload };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  runIndexNowCli().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
