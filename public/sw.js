// Service worker de la web: solo enseña los avisos del club como notificaciones.
// No guarda nada en caché (la web se sigue cargando siempre de internet).
// Los avisos los manda la función send-notice de Supabase.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const scope = self.registration.scope;
  event.waitUntil(self.registration.showNotification(data.title || 'Uros de Rivas', {
    body: data.body || '',
    icon: scope + 'assets/icon-192.png',
    badge: scope + 'assets/badge-96.png',
    image: data.image,
    data: { url: data.url || scope },
    lang: 'es',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil(self.clients.openWindow(url));
});
