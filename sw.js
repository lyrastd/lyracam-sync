// Service worker do LyraCam Sync.
//
// Estratégia de cache pensada para nunca segurar versão velha:
// - Navegação (HTML): rede primeiro, sem cache HTTP; o cache local é
//   só reserva para abrir offline. Publicação nova aparece no próximo
//   carregamento, mesmo dentro do WebView2 do programa Windows.
// - Assets com hash no nome (/assets/*): imutáveis, cache primeiro.
// - Restante (ícones etc.): rede primeiro com reserva em cache.
// - install/activate: assume o controle imediatamente e apaga caches
//   de versões anteriores deste worker.

const CACHE_NAME = 'lyracam-v2';

self.addEventListener('install', function (event) {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (key) {
              return key !== CACHE_NAME;
            })
            .map(function (key) {
              return caches.delete(key);
            })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return;

  // Assets versionados por hash: nunca mudam de conteúdo.
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.match(request).then(function (cached) {
        if (cached) return cached;
        return fetch(request).then(function (response) {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put(request, copy);
            });
          }
          return response;
        });
      })
    );
    return;
  }

  // Navegação e demais arquivos: rede primeiro (HTML sem cache HTTP
  // para a publicação nova não ficar presa), cache só como reserva.
  const networkRequest =
    request.mode === 'navigate'
      ? new Request(request.url, { cache: 'no-store', credentials: 'same-origin' })
      : request;
  event.respondWith(
    fetch(networkRequest)
      .then(function (response) {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(request, copy);
          });
        }
        return response;
      })
      .catch(function () {
        return caches.match(request).then(function (cached) {
          if (cached) return cached;
          if (request.mode === 'navigate') {
            return caches.match(self.registration.scope);
          }
          throw new Error('offline e sem cache');
        });
      })
  );
});

self.addEventListener('push', function(event) {
  const data = event.data.json();
  const title = data.title || 'LyraCam Alerta';
  const options = {
    body: data.body || 'Movimento detectado!',
    icon: self.registration.scope + 'icons/icon-192.png',
    badge: self.registration.scope + 'icons/icon-192.png',
    data: {
      url: data.url || self.registration.scope
    }
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();
  event.waitUntil(
    clients.openWindow(event.notification.data.url)
  );
});
