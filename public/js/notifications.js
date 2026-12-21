import { api, getToken } from './api.js';

const COVER_TITLE = 'LUA I.A';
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

function coverNotification() {
  return {
    title: COVER_TITLE,
    body: COVER_BODIES[Math.floor(Math.random() * COVER_BODIES.length)],
  };
}

let registrationPromise = null;
let deferredInstall = null;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstall = event;
});

export function installPromptReady() {
  return Boolean(deferredInstall);
}

export async function registerMessagingWorker() {
  if (!('serviceWorker' in navigator)) return null;
  if (!registrationPromise) {
    registrationPromise = navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
      console.error('sw', err);
      return null;
    });
  }
  return registrationPromise;
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

export async function enableNativeNotifications({ announce = true } = {}) {
  if (!('Notification' in window)) {
    return { ok: false, reason: 'Este navegador não mostra notificações do sistema.' };
  }
  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, reason: 'A permissão de notificação não foi concedida.' };
  }
  const registration = await registerMessagingWorker();
  if (registration && 'PushManager' in window) {
    try {
      const { publicKey } = await api('/api/auth/push-key');
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      await api('/api/auth/push-subscribe', {
        method: 'POST',
        json: { subscription: subscription.toJSON() },
      });
    } catch (err) {
      console.error('push', err);
    }
  }
  if (announce) {
    await showNativeNotification({
      title: COVER_TITLE,
      body: 'Notificações do assistente ativadas.',
      chatId: '',
    });
  }
  return { ok: true };
}

export async function ensureNotificationPermission() {
  await registerMessagingWorker();
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (!getToken()) return;
  try {
    await enableNativeNotifications({ announce: false });
  } catch {
    /* a permissão já existe; a inscrição pode ser renovada nas configurações */
  }
}

export async function showNativeNotification({ title, body, chatId }) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  const registration = await registerMessagingWorker();
  const options = {
    body,
    icon: '/assets/icon-192.png',
    badge: '/assets/icon-192.png',
    tag: `chat-${chatId || 'lua'}`,
    renotify: true,
    data: { chatId },
  };
  if (registration && registration.showNotification) {
    await registration.showNotification(title, options);
    return true;
  }
  const note = new Notification(title, options);
  note.onclick = () => {
    window.focus();
    if (chatId) location.href = `/app?chat=${chatId}`;
    note.close();
  };
  return true;
}

export async function notifyMessage({ chatId, enabled }) {
  if (!enabled) return;
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  const registration = await registerMessagingWorker();
  const subscription = registration && 'pushManager' in registration
    ? await registration.pushManager.getSubscription()
    : null;
  if (subscription) return;
  const cover = coverNotification();
  const shown = await showNativeNotification({
    title: cover.title,
    body: cover.body,
    chatId,
  });
  if (!shown) showInAppBanner(cover.title, cover.body, chatId);
}

function showInAppBanner(title, body, chatId) {
  const banner = document.createElement('button');
  banner.type = 'button';
  banner.className = 'notify-banner';
  const strong = document.createElement('strong');
  strong.textContent = title;
  const span = document.createElement('span');
  span.textContent = body;
  banner.append(strong, span);
  banner.addEventListener('click', () => {
    banner.remove();
    if (chatId) location.href = `/app?chat=${chatId}`;
  });
  document.body.appendChild(banner);
  setTimeout(() => banner.remove(), 5000);
}

export function playNotifySound(enabled) {
  if (!enabled) return;
  const audio = new Audio('/assets/sound.mp3');
  audio.volume = 0.7;
  audio.play().catch(() => {});
}

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export async function addToHomeScreen() {
  if (deferredInstall) {
    deferredInstall.prompt();
    const choice = await deferredInstall.userChoice;
    deferredInstall = null;
    return choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
  }
  if (isStandalone()) return 'already';
  if (isIos()) return 'ios';
  return 'manual';
}
