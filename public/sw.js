/* Offline support. Everything the game needs is saved on the first visit.
   Page, style and game code are fetched fresh when online, so a new deploy shows up on the next visit
   without touching this file. Library, fonts and icons come from the saved copy: change CACHE if one of
   those is replaced under the same name, or if CORE changes. */
const CACHE = 'husky-v1';
const CORE = [
  '/', '/style.css', '/game.js', '/pwa.js', '/manifest.webmanifest', '/favicon.svg',
  '/vendor/three-0.160.0.min.js',
  '/fonts/dela-gothic-one-latin-400-normal.woff2', '/fonts/figtree-latin-500-normal.woff2',
  '/fonts/figtree-latin-700-normal.woff2', '/fonts/figtree-latin-800-normal.woff2',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png'
];
const FIXED = /^\/(vendor|fonts|icons)\//;
const WAIT = 4000; // on a weak signal, fall back to the saved copy after this many ms

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('husky-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const page = e.request.mode === 'navigate' && url.pathname === '/';
  const key = page ? '/' : url.pathname;
  if (!CORE.includes(key)) return; // anything else goes to the network as usual

  const fresh = async () => {
    const res = await fetch(e.request);
    if (res.ok && !res.redirected) await (await caches.open(CACHE)).put(key, res.clone());
    return res;
  };
  const saved = async () => (await caches.open(CACHE)).match(key);

  if (FIXED.test(key)) { e.respondWith(saved().then(hit => hit || fresh())); return; }

  const net = fresh();
  e.waitUntil(net.catch(() => {}));
  e.respondWith((async () => {
    const slow = new Promise(r => setTimeout(r, WAIT));
    const res = await Promise.race([net.catch(() => null), slow]);
    if (res && res.status < 500) return res;
    return (await saved()) || net;
  })());
});
