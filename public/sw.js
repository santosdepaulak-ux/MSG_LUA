self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

const COVER_BODIES = [
  'Créditos renovados em: 40 dias',
  'Créditos renovados em: 28 dias',
  'Créditos renovados em: 12 dias',
  'Créditos renovados em: 7 dias',
  'Sua cota semanal foi atualizada',
  'Limite de tokens restaurado',
  'Modelo Atria 2 disponível',
  'Processamento concluído',
  'Novo resumo pronto para revisão',
  'Sessão de análise disponível',
  'Backup automático concluído',
  'Preferências sincronizadas',
  'Fila de geração liberada',
  'Índice de memória atualizado',
  'Espaço de contexto liberado',
  'Sincronização do histórico concluída',
  'Atualização do modelo aplicada',
  'Assistente pronto para novas solicitações',
  'Quota gratuita renovada parcialmente',
  'Relatório diário gerado com sucesso',
];

function coverFallback() {
  return COVER_BODIES[Math.floor(Math.random() * COVER_BODIES.length)];
}

self.addEventListener('push', (event) => {
  let data = { title: 'LUA I.A', body: coverFallback(), chatId: '' };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    data.body = coverFallback();
  }
  event.waitUntil((async () => {
    await self.registration.showNotification(data.title || 'LUA I.A', {
      body: data.body || coverFallback(),
      icon: '/assets/icon-192.png',
      badge: '/assets/icon-192.png',
      tag: `chat-${data.chatId || 'lua'}`,
      renotify: true,
      data: { chatId: data.chatId },
    });
  })());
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
