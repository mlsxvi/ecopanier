/* Cuisine Intelligente — Service Worker v4 (Network-First dans /cuisine/) */
const CACHE_NAME = 'cuisine-intelligente-v4';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './db.js',
  './sync.js',
  './decoder.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          CORE_ASSETS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' }))
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => key !== CACHE_NAME && key.toLowerCase().includes('cuisine')
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Ne jamais intercepter ÉcoPanier (hors /cuisine/) ni le Worker Cloudflare
  if (!req.url.startsWith(self.registration.scope)) return;

  const isNavigation = req.mode === 'navigate';

  // Network-First : toujours la version la plus récente en ligne, cache garanti hors ligne
  event.respondWith(
    fetch(req, { cache: 'no-store' })
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (isNavigation) {
          return (
            (await caches.match('./index.html', { ignoreSearch: true })) ||
            (await caches.match('./', { ignoreSearch: true }))
          );
        }
        return new Response('Hors ligne', { status: 503 });
      })
  );
});
