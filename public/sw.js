// Service worker, after the Rooftop Acres one: the page is network-first, so updates arrive at once;
// built assets have hashed names and are cache-first, so the game works offline after one visit.
const CACHE = 'rte-backhoe-v1';
const assetsIn = (html) => [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => new URL(m[1], self.registration.scope).href);
/** Keep the page and exactly the files it names. Older builds' files go. */
async function keep(res) {
  const cache = await caches.open(CACHE), want = assetsIn(await res.clone().text());
  await Promise.all(want.map(async (u) => { if (!(await cache.match(u))) await cache.add(u); }));
  await cache.put(self.registration.scope, res);
  for (const k of await cache.keys()) if (k.url.includes('/assets/') && !want.includes(k.url)) await cache.delete(k);
}
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(fetch('./', { cache: 'no-cache' }).then(keep)); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req.url, { cache: 'no-cache' }).then((res) => { if (res.ok) e.waitUntil(keep(res.clone()).catch(() => {})); return res; })
      .catch(async () => (await caches.match(self.registration.scope, { cacheName: CACHE })) || Response.error()));
  } else e.respondWith(caches.match(req, { cacheName: CACHE, ignoreVary: true }).then((hit) => hit || fetch(req)));
});
