// MPL Tasks service worker — makes the app open instantly and work offline.
// Strategy: serve the app files from cache, refresh them in the background
// (so a new upload to GitHub reaches phones on the next open — no version bumps needed).
// Calls to Google Apps Script are never cached.
const CACHE = 'mpl-tasks-shell';
const SHELL = [
  './', './index.html', './app.css', './app.js', './api.js', './demo.js', './config.js',
  './manifest.webmanifest', './img/logo-full.png', './img/logo-mark.png', './icons/icon-192.png',
  './fonts/barlow-latin-400-normal.woff2', './fonts/barlow-latin-500-normal.woff2', './fonts/barlow-latin-600-normal.woff2',
  './fonts/barlow-condensed-latin-600-normal.woff2', './fonts/barlow-condensed-latin-700-normal.woff2'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // API & other sites: network only

  const key = url.pathname.endsWith('/') ? new Request('./') : req;
  const network = fetch(req).then(async (res) => {
    if (res && res.ok) (await caches.open(CACHE)).put(key, res.clone());
    return res;
  });
  e.waitUntil(network.then(() => {}, () => {})); // keep the SW alive until the background refresh is stored
  e.respondWith(
    caches.match(key, { ignoreSearch: true }).then((cached) => cached || network)
  );
});
