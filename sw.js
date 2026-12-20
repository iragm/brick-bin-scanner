// Offline cache: the app page is network first, part pictures cache first.
const C = 'bin-scanner-v1';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(['./', 'manifest.webmanifest', 'icon.svg', 'parts.json.gz']).catch(() => {}))) });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || r.headers.has('authorization') || r.headers.get('accept') === 'application/json') return; // server calls are never cached
  const u = new URL(r.url);
  if (u.hostname === 'img.bricklink.com' || u.hostname === 'cdn.rebrickable.com' || u.hostname.endsWith('gstatic.com') || u.hostname.endsWith('googleapis.com')) {
    e.respondWith(caches.open(C).then(async c => (await c.match(r)) || fetch(r).then(res => { if (res.ok || res.type === 'opaque') c.put(r, res.clone()); return res })));
  } else if (u.origin === location.origin) {
    e.respondWith(fetch(r).then(res => { if (res.ok) caches.open(C).then(c => c.put(r, res.clone())); return res }).catch(() => caches.match(r, { ignoreSearch: true })));
  }
});
