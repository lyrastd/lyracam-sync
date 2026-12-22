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

const CACHE_NAME = 'lyracam-v3';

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

// Notificação push (2026-12-22): o backend envia título, corpo e a
// tela de destino da notificação do app. A tag por notificação evita
// duplicar o mesmo aviso na bandeja; o painel do sino continua sendo
// a lista completa. Mostrar sempre é exigência do Web Push
// (userVisibleOnly): pular a exibição com o app aberto faz o Chrome
// mostrar aviso genérico e pode revogar a permissão.
self.addEventListener('push', function (event) {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'LyraCam Sync';
  const options = {
    body: data.body || 'Você tem uma nova notificação.',
    icon: self.registration.scope + 'icons/icon-192.png',
    badge: self.registration.scope + 'icons/icon-192.png',
    tag: data.tag || 'lyracam-notificacao',
    renotify: false,
    data: {
      url: data.url || self.registration.scope,
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const target = new URL(
    (event.notification.data && event.notification.data.url) || self.registration.scope,
    self.location.origin
  ).href;
  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (windowClients) {
        for (const client of windowClients) {
          if ('focus' in client) {
            if ('navigate' in client && client.url !== target) {
              return client.navigate(target).then(function (c) {
                return c && c.focus();
              }).catch(function () {
                return client.focus();
              });
            }
            return client.focus();
          }
        }
        return clients.openWindow(target);
      })
  );
});

// Assinatura renovada pelo navegador: reassina com a mesma chave; o
// registro no backend é refeito na próxima abertura do aplicativo
// (syncPushSubscription), porque aqui não há token do usuário.
self.addEventListener('pushsubscriptionchange', function (event) {
  const key =
    event.oldSubscription &&
    event.oldSubscription.options &&
    event.oldSubscription.options.applicationServerKey;
  if (!key) return;
  event.waitUntil(
    self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    }).catch(function () {})
  );
});
