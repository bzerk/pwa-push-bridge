const cacheName = 'pwa-push-bridge-v1';
const shell = [
  './',
  './index.html',
  './app.js',
  './styles.css',
  './manifest.webmanifest',
  './icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== cacheName).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.pathname.includes('/api/')) return;
  event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const id = data.id || `push-${Date.now()}`;
  const title = data.title || 'Push Bridge';
  const body = data.body || 'Update available.';
  const source = data.source || data.agent || 'unknown';
  const target = data.target || 'default';
  const openUrl = sameOriginUrl(data.url || './');
  const replyUrl = new URL('./', self.location.origin);
  replyUrl.searchParams.set('reply', id);

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: './icon.svg',
      badge: './icon.svg',
      tag: id,
      data: {
        id,
        url: openUrl.href,
        reply: replyUrl.href,
        source,
        target
      }
    })
  );
});

function sameOriginUrl(value) {
  try {
    const url = new URL(value || './', self.location.origin);
    return url.origin === self.location.origin ? url : new URL('./', self.location.origin);
  } catch {
    return new URL('./', self.location.origin);
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.reply || data.url || './';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.navigate(targetUrl)
            .then((navigatedClient) => (navigatedClient || client).focus())
            .catch(() => clients.openWindow(targetUrl));
        }
      }
      return clients.openWindow(targetUrl);
    })
  );
});
