const CACHE_NAME = 'cuisine-intelligente-v0.1';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './db.js'
];

// Installation : met en mémoire les fichiers de base de l'app
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

// Activation : nettoie les anciennes versions du cache
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// Permet de forcer la mise à jour depuis l'interface au besoin
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Stratégie : réseau d'abord (pour avoir les mises à jour), repli sur le cache hors ligne
self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Ne jamais intercepter les envois (POST) ni les appels vers le Worker Cloudflare
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((networkRes) => {
        if (networkRes && networkRes.ok) {
          const copy = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return networkRes;
      })
      .catch(() =>
        caches.match(req).then((cached) => {
          if (cached) return cached;
          if (req.mode === 'navigate') return caches.match('./index.html');
          return new Response('Hors ligne', { status: 503, statusText: 'Offline' });
        })
      )
  );
});
