self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = { title: 'Lua', body: 'Nova mensagem', chatId: '' };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    data.body = event.data ? event.data.text() : data.body;
  }
  event.waitUntil((async () => {
    await self.registration.showNotification(data.title || 'Lua', {
      body: data.body || 'Nova mensagem',
      icon: '/assets/icon-192.png',
      badge: '/assets/icon-192.png',
      tag: `chat-${data.chatId || 'lua'}`,
      renotify: true,
      data: { chatId: data.chatId },
    });
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(fetch(event.request));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const chatId = event.notification.data && event.notification.data.chatId;
  const target = chatId ? `/app?chat=${chatId}` : '/app';
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
