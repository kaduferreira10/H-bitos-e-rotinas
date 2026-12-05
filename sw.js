// Cache para funcionar offline. Mude a versão ao publicar mudanças.
const CACHE = 'habitos-v21';
const FILES = ['./', 'index.html', 'styles.css?v=21', 'app.js?v=21', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'badge-96.png', 'theme.js?v=21', 'sync.js?v=21', 'config.js?v=21', 'vendor/neon.js?v=21'];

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

// Lembretes: notificação enviada pelo servidor
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Hábitos e Rotinas', {
    body: d.body || 'Como foi seu dia? Toque para registrar.',
    icon: 'icon-192.png', badge: 'badge-96.png', tag: d.tag || 'lembrete',
    data: { url: d.url || './' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) { c.postMessage({ type: 'lembrete' }); return c.focus(); }
    return self.clients.openWindow((e.notification.data?.url || './').split('#')[0] + '#lembrete');
  }));
});
