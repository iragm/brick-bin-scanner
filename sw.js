// Offline cache: the app page is network first, part pictures cache first.
const C = 'bin-scanner-v1', IMG = 'bin-scanner-img-v1';
// Part pictures are kept for offline use, but capped so they never crowd out
// the bins and lists, which share the same storage.
let trimming = false, puts = 0;
async function trim(c) {
  if (trimming || ++puts % 50) return; trimming = true;
  try { const keys = await c.keys(); if (keys.length > 1200) for (const k of keys.slice(0, keys.length - 1000)) await c.delete(k) } finally { trimming = false }
}
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(['./', 'manifest.webmanifest', 'icon.svg', 'parts.json.gz', 'common-parts.xml']).catch(() => {}))) });
self.addEventListener('activate', e => e.waitUntil((async () => {
  // Pictures used to share the app cache: move to the capped one by dropping them.
  const c = await caches.open(C);
  for (const k of await c.keys()) if (!k.url.startsWith(self.registration.scope)) await c.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || r.headers.has('authorization') || r.headers.get('accept') === 'application/json') return; // server calls are never cached
  const u = new URL(r.url);
  if (u.hostname === 'img.bricklink.com' || u.hostname === 'cdn.rebrickable.com' || u.hostname.endsWith('gstatic.com') || u.hostname.endsWith('googleapis.com')) {
    e.respondWith(caches.open(IMG).then(async c => (await c.match(r)) || fetch(r).then(res => { if (res.ok || res.type === 'opaque') c.put(r, res.clone()).then(() => trim(c)); return res })));
  } else if (u.origin === location.origin) {
    e.respondWith(fetch(r).then(res => { if (res.ok) caches.open(C).then(c => c.put(r, res.clone())); return res }).catch(() => caches.match(r, { ignoreSearch: true })));
  }
});
