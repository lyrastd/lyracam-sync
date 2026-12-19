
self.addEventListener('push', function(event) {
  const data = event.data.json();
  const title = data.title || 'LyraCam Alerta';
  const options = {
    body: data.body || 'Movimento detectado!',
    icon: self.registration.scope + 'favicon.ico',
    badge: self.registration.scope + 'favicon.ico',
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
