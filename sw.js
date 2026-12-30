// Offline shell. tools/build.mjs replaces the two lines below; in development this file is not registered.
const VERSION = '5bac8e948c', FILES = ["./","app.css","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","index.html","js/app.js","js/catalog.js","js/config.js","js/logic.js","js/motion.js","js/net.js","js/simkl.js","js/spring.js","js/store.js","js/ui.js","manifest.webmanifest","quicklaughs.json"];
const SHELL = 'shell-' + VERSION, PICS = 'pics-1', MAX = 500;
self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== PICS).map(k => caches.delete(k)))).then(() => self.clients.claim())));
let puts = 0;
async function picture(req) {
  const c = await caches.open(PICS), hit = await c.match(req.url); if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) { c.put(req.url, r.clone()); if (++puts % 40 === 0) c.keys().then(ks => { for (const k of ks.slice(0, Math.max(0, ks.length - MAX))) c.delete(k); }); }
  return r;
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) return e.respondWith(caches.open(SHELL).then(c => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
  if (u.host === 'image.tmdb.org' || u.host === 'wsrv.nl') e.respondWith(picture(e.request)); // Simkl, TMDb and MDbList answers are never kept here
});
