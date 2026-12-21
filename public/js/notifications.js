let permissionAsked = false;

export async function ensureNotificationPermission() {
  if (!('Notification' in window) || permissionAsked) return;
  permissionAsked = true;
  if (Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch {
      /* ignore */
    }
  }
}

export function notifyMessage({ title, body, chatId, enabled }) {
  if (!enabled || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  const note = new Notification(title, { body, tag: `chat-${chatId}` });
  note.onclick = () => {
    window.focus();
    location.href = `/app?chat=${chatId}`;
    note.close();
  };
}

export function playNotifySound(enabled) {
  if (!enabled) return;
  const audio = new Audio('/assets/sound.mp3');
  audio.volume = 0.7;
  audio.play().catch(() => {});
}
