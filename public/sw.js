// SMAT Minerals - Sovereign Offline-First Service Worker (D10-MA99 / GOLD-180)
// Minimal Shell precacheado (4 activos núcleo), Network-First para HTML, Strict NetworkOnly en /api/, SWR bajo demanda.

const CACHE_NAME = 'smat-pwa-v30';

const PRECACHE_SHELL = [
  '/',
  '/en/',
  '/favicon.svg',
  '/images/logo-smat.webp',
];

function normalizeCacheRequest(request) {
  const url = new URL(request.url);
  if (url.searchParams.has('fbclid') || url.searchParams.has('gclid') || url.searchParams.has('utm_source')) {
    url.searchParams.delete('fbclid');
    url.searchParams.delete('gclid');
    url.searchParams.delete('utm_source');
    url.searchParams.delete('utm_medium');
    url.searchParams.delete('utm_campaign');
  }
  return new Request(url.toString(), { method: 'GET' });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        await cache.addAll(PRECACHE_SHELL);
      } catch {
        // Tolerancia parcial en arranque local
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Regla fail-closed D10: /api/* (incluyendo /api/rfq) nunca toca caché ni recibe respuestas sintéticas
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(event.request));
    return;
  }
  if (event.request.method !== 'GET') return;

  const isHtmlNavigation = event.request.mode === 'navigate' || event.request.headers.get('accept')?.includes('text/html');
  const cacheKey = normalizeCacheRequest(event.request);

  if (isHtmlNavigation) {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(event.request);
          if (networkResponse && networkResponse.status === 200) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(cacheKey, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          const cached = await caches.match(cacheKey);
          if (cached) return cached;
          return caches.match(url.pathname.startsWith('/en') ? '/en/' : '/');
        }
      })()
    );
    return;
  }

  // Stale-while-revalidate bajo demanda para activos estáticos (/_astro/*, fuentes, imágenes)
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(cacheKey).then((cachedResponse) => {
        const networkFetch = fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              cache.put(cacheKey, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(() => cachedResponse);
        return cachedResponse || networkFetch;
      })
    )
  );
});

self.addEventListener('message', (event) => {
  if (event?.data?.type === 'SMAT_FLUSH_OUTBOX') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: 'SMAT_OUTBOX_RETRY' });
        }
      })
    );
  }
});
