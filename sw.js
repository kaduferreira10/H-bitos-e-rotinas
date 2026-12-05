// Cache para funcionar offline. Mude a versão ao publicar mudanças.
const CACHE = 'habitos-v10';
const FILES = ['./', 'index.html', 'styles.css?v=10', 'app.js?v=10', 'manifest.webmanifest', 'icon.svg', 'theme.js?v=10', 'sync.js?v=10', 'config.js?v=10', 'vendor/neon.js?v=10'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Rede primeiro (pega atualizações), cache como reserva quando offline.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request))
  );
});
