self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><meta name="viewport" content="width=device-width"><title>Offline | Ascelstack Table</title><body style="margin:12vw;background:#f6f4ee;color:#26372d;font:18px system-ui"><h1>Connection lost</h1><p>Reconnect and reload to resume service. Orders require a live connection.</p><button onclick="location.reload()">Try again</button></body>',
    {headers:{'Content-Type':'text/html;charset=UTF-8'}})));
});
