const TOKEN_KEY = 'lua_token';
let memoryToken = null;

export function getToken() {
  if (memoryToken) return memoryToken;
  try {
    memoryToken = localStorage.getItem(TOKEN_KEY);
  } catch {
    memoryToken = null;
  }
  return memoryToken;
}

export function setToken(token) {
  memoryToken = token || null;
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // A tela de início do iPhone às vezes abre sem o armazenamento do Safari.
  }
}

export function toast(message, kind = 'ok') {
  const stack = document.getElementById('toasts');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

export async function restoreSession() {
  try {
    const me = await api('/api/auth/me');
    if (me && me.token) setToken(me.token);
    return Boolean(me && me.user);
  } catch {
    setToken(null);
    return false;
  }
}

export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (options.json) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.json ? JSON.stringify(options.json) : options.body,
    credentials: 'same-origin',
  });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    const sessionGone = res.status === 401 && data && data.error === 'Sessão inválida ou expirada.';
    if (sessionGone && token && !options.retried) {
      setToken(null);
      return api(path, { ...options, retried: true });
    }
    const error = new Error((data && data.error) || 'Não foi possível concluir.');
    error.status = res.status;
    throw error;
  }
  return data;
}

export function mediaUrl(relative) {
  if (!relative) return '';
  return `/api/media/${relative}`;
}

export function formatTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('pt-BR');
}

export function formatDayLabel(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startMsg = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((startToday - startMsg) / 86400000);
  if (diffDays === 0) return 'Hoje';
  if (diffDays === 1) return 'Ontem';
  if (diffDays > 1 && diffDays < 7) {
    return date.toLocaleDateString('pt-BR', { weekday: 'long' });
  }
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function sameCalendarDay(a, b) {
  if (!a || !b) return false;
  const left = new Date(a);
  const right = new Date(b);
  if (Number.isNaN(left.getTime()) || Number.isNaN(right.getTime())) return false;
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0] || '').join('').toUpperCase() || '?';
}

export function renderAvatar(el, person) {
  el.replaceChildren();
  const label = person.displayName || person.display_name || person.username || '?';
  if (person.avatarPath || person.avatar_path) {
    const img = document.createElement('img');
    img.alt = '';
    img.src = mediaUrl(person.avatarPath || person.avatar_path);
    el.appendChild(img);
  } else {
    el.textContent = initials(label);
  }
  if (person.online) {
    const dot = document.createElement('span');
    dot.className = 'dot';
    el.appendChild(dot);
  }
}

export function lastSeenLabel(person) {
  if (!person) return '';
  if (person.lastSeenHidden || person.last_seen_hidden) return 'visto por último oculto';
  if (person.online) return 'online';
  if (!person.lastSeenAt && !person.last_seen_at) return 'visto por último recentemente';
  const iso = person.lastSeenAt || person.last_seen_at;
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  if (diff < 60 * 1000) return 'visto por último agora';
  return `visto por último às ${formatTime(iso)}`;
}
