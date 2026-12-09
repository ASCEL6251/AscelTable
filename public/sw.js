/* AscelTable service worker: keeps the app shell and its assets available offline.
   Data lives in IndexedDB; the API is never cached here. */
const VERSION = 'asceltable-v1';
const SHELL = ['/app/', '/manifest.webmanifest', '/mark.svg', '/mark-192.png', '/fonts/inter-latin.woff2'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  // Hashed build assets never change: cache first.
  if (url.pathname.startsWith('/_astro/') || url.pathname.startsWith('/fonts/')) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  // App navigations: network first, fall back to the cached shell when offline.
  if (req.mode === 'navigate' && url.pathname.startsWith('/app')) {
    event.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put('/app/', copy)); }
      return res;
    }).catch(() => caches.match('/app/').then((hit) => hit || new Response('Offline', { status: 503 }))));
    return;
  }
  // Small static files: stale while revalidate.
  if (/\.(svg|png|webp|ico|webmanifest)$/.test(url.pathname)) {
    event.respondWith(caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); } return res; }).catch(() => hit);
      return hit || net;
    }));
  }
});
