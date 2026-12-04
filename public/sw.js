// SMAT Minerals - Sovereign Offline-First Service Worker (Decisión 7-B / GOLD-180)
// Arquitectura PWA Soberana: Network-First para navegación HTML, Cache-First para estáticos versionados.
// Purga determinista de versiones previas en evento 'activate'.

const CACHE_NAME = 'smat-pwa-v16.0'; // Purges legacy BOM/pre-v16 caches & enforces /api NetworkOnly

const PRECACHE_SHELL = [
  '/',
  '/en/',
  '/cotizar/',
  '/en/quote/',
  '/bombeo/',
  '/en/pumping/',
  '/filtracion/',
  '/en/filtration/',
  '/flotacion/',
  '/en/flotation/',
  '/control-de-procesos/',
  '/en/process-control/',
  '/clasificacion/',
  '/en/classification/',
  '/catalogo/',
  '/en/catalog/',
  '/cumplimiento/',
  '/en/compliance/',
  '/diagnostico/',
  '/en/diagnostics/',
  '/garantia/',
  '/en/warranty/',
  '/nosotros/',
  '/en/about/',
  '/contacto/',
  '/en/contact/',
  '/cobertura/',
  '/en/coverage/',
  '/acuse/',
  '/en/thank-you/',
  '/favicon.svg',
  '/favicon.ico',
  '/images/og-card.jpg',
  '/images/logo-smat.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        await cache.addAll(PRECACHE_SHELL);
      } catch {
        // Tolerancia a fallos parciales durante pre-cacheo local
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log('[SW] Purgando caché obsoleto:', key);
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (event.request.method !== 'GET') return;

  const isHtmlNavigation = event.request.mode === 'navigate' || event.request.headers.get('accept')?.includes('text/html');

  if (isHtmlNavigation) {
    // 1. Estrategia Network-First para HTML: Siempre asegurar la versión más reciente en línea
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(event.request);
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            const cache = await caches.open(CACHE_NAME);
            await cache.put(event.request, clone);
          }
          return networkResponse;
        } catch {
          // Si no hay red, servir la versión en caché de la ruta o fallback a la portada
          const cached = await caches.match(event.request);
          if (cached) return cached;
          return caches.match(url.pathname.startsWith('/en') ? '/en/' : '/');
        }
      })()
    );
    return;
  }

  // 2. Estrategia Cache-First para Assets Estáticos Inmutables (/_astro/*, fuentes, imágenes)
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(event.request).then((networkResponse) => {
        if (!networkResponse || networkResponse.status !== 200) {
          return networkResponse;
        }
        const clone = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        return networkResponse;
      });
    })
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
