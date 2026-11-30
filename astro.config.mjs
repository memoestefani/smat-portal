// @ts-check
import fs from 'node:fs';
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

const quickSkus = readJsonSafe('./data/quick_checkout_Catalog.json', []);
const atomicParts = readJsonSafe('./data/atomic_parts.json', []);
const guidesDoc = readJsonSafe('./data/mining_districts_guides.json', { guides: [] });
const sitemapHreflangMap = buildSitemapHreflangMap({
  catalogSkus: quickSkus,
  atomicParts,
  guides: guidesDoc?.guides || [],
});

/** @param {string} page */
export function shouldIncludeInSitemap(page) {
  return (
    !page.includes('/acuse') &&
    !page.includes('/thank-you') &&
    !page.includes('/cotizar') &&
    !page.includes('/en/quote') &&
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
        return links ? { ...item, links } : item;
      },
    }),
  ],
  build: {
    format: 'directory',
  },
});
