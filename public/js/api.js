const TOKEN_KEY = 'lua_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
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
  if (person.online) return 'online';
  if (!person.lastSeenAt && !person.last_seen_at) return 'visto por último recentemente';
  const iso = person.lastSeenAt || person.last_seen_at;
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  if (diff < 60 * 1000) return 'visto por último agora';
  return `visto por último às ${formatTime(iso)}`;
}
