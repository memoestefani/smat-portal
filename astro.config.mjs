// @ts-check
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import partytown from '@astrojs/partytown';
import sitemap from '@astrojs/sitemap';
import { buildSitemapHreflangMap, resolveSitemapHreflangLinks } from './tools/sitemapHreflang.mjs';

/**
 * @param {string} relPath
 * @param {any} fallback
 */
function readJsonSafe(relPath, fallback) {
  const url = new URL(relPath, import.meta.url);
  if (!fs.existsSync(url)) return fallback;
  return JSON.parse(fs.readFileSync(url, 'utf8'));
}

/** @param {string} relPath */
function readFileIsoMtime(relPath) {
  const url = new URL(relPath, import.meta.url);
  const fsPath = fileURLToPath(url);
  const repoRel = relPath.replace(/^\.\//, '');
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cI', '--', repoRel], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (out) return out;
  } catch {
    // Fallback to mtime when git history is unavailable
  }
  if (!fs.existsSync(fsPath)) return '2026-12-01T00:00:00.000Z';
  return fs.statSync(fsPath).mtime.toISOString();
}

const quickSkus = readJsonSafe('./data/quick_checkout_Catalog.json', []);
const guidesDoc = readJsonSafe('./data/mining_districts_guides.json', { guides: [] });
const sitemapHreflangMap = buildSitemapHreflangMap({
  catalogSkus: quickSkus,
  guides: guidesDoc?.guides || [],
});

const LASTMOD_PRODUCTS = readFileIsoMtime('./data/quick_checkout_Catalog.json');
const LASTMOD_GUIDES = readFileIsoMtime('./data/mining_districts_guides.json');
const LASTMOD_CORE = readFileIsoMtime('./data/company.json');

/** @param {string} pageUrl */
function resolveDeterministicLastmod(pageUrl) {
  if (/\/(productos|en\/products)\//.test(pageUrl)) return LASTMOD_PRODUCTS;
  if (/\/(guias|en\/guides|cobertura|en\/coverage)\//.test(pageUrl)) return LASTMOD_GUIDES;
  return LASTMOD_CORE;
}

/** @param {string} page */
export function shouldIncludeInSitemap(page) {
  return (
    !page.includes('/acuse') &&
    !page.includes('/thank-you') &&
    !page.includes('/cotizar') &&
    !page.includes('/en/quote') &&
    !page.includes('/api/') &&
    !page.includes('/admin')
  );
}

// https://astro.build/config
export default defineConfig({
  site: 'https://smatminerals.com',
  output: 'static',
  adapter: cloudflare({
    imageService: 'passthrough',
  }),
  integrations: [
    ...(process.env.PUBLIC_GA_ID
      ? [
          partytown({
            config: {
              forward: ['dataLayer.push', 'gtag'],
            },
          }),
        ]
      : []),
    sitemap({
      filter: shouldIncludeInSitemap,
      namespaces: {
        xhtml: true,
      },
      i18n: {
        defaultLocale: 'es',
        locales: {
          es: 'es-MX',
          en: 'en-US',
        },
      },
      serialize(item) {
        const links = resolveSitemapHreflangLinks(item.url, sitemapHreflangMap);
        const lastmod = resolveDeterministicLastmod(item.url);
        return links ? { ...item, lastmod, links } : { ...item, lastmod };
      },
    }),
  ],
  build: {
    format: 'directory',
  },
});
