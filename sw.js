const CACHE_NAME = 'attrack-offline-v7';
const APP_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './icons/attrack-logo.svg',
  './js/store.js',
  './js/charts.js',
  './js/scanner.js',
  './js/importer.js',
  './js/chatbot.js',
  './js/config.js',
  './js/cloud.js',
  './js/vendor/gsap.min.js',
  './js/vendor/CustomEase.min.js',
  './js/vendor/Flip.min.js',
  './js/vendor/DrawSVGPlugin.min.js',
  './js/vendor/SplitText.min.js',
  './js/vendor/ScrambleTextPlugin.min.js',
  './js/ui-motion.js',
  './js/app.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Network-first when online so updates appear immediately; falls back to cache offline
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then(resp => {
        if (resp && resp.status === 200) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        }
        return resp;
      })
      .catch(() => caches.match(event.request).then(cached => cached || caches.match('./index.html')))
  );
});
