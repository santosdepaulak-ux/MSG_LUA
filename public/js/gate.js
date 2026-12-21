import { api, setToken, toast } from './api.js';

function rememberSession(me) {
  if (me && me.token) setToken(me.token);
  return me;
}

function shell(title, hint) {
  const wrap = document.createElement('div');
  wrap.className = 'gate';
  const card = document.createElement('form');
  card.className = 'gate-card';
  const heading = document.createElement('h2');
  heading.textContent = title;
  const text = document.createElement('p');
  text.textContent = hint;
  card.append(heading, text);
  wrap.appendChild(card);
  document.body.appendChild(wrap);
  return { wrap, card };
}

function ask(title, hint, fields, submitLabel) {
  return new Promise((resolve) => {
    const { wrap, card } = shell(title, hint);
    const inputs = fields.map((field) => {
      const label = document.createElement('label');
      label.textContent = field.label;
      const input = document.createElement('input');
      input.type = field.type || 'password';
      input.autocomplete = 'off';
      input.required = true;
      if (field.inputMode) input.inputMode = field.inputMode;
      card.append(label, input);
      return input;
    });
    const button = document.createElement('button');
    button.className = 'primary';
    button.type = 'submit';
    button.textContent = submitLabel;
    card.appendChild(button);
    inputs[0].focus();
    card.addEventListener('submit', async (event) => {
      event.preventDefault();
      button.disabled = true;
      try {
        await resolveStep(fields, inputs);
        wrap.remove();
        resolve(true);
      } catch (err) {
        toast(err.message, 'error');
        button.disabled = false;
        inputs.forEach((input) => { input.value = ''; });
        inputs[0].focus();
      }
    });
  });
}

async function resolveStep(fields, inputs) {
  if (fields[0].name === 'key') {
    const result = await api('/api/auth/key', { method: 'POST', json: { key: inputs[0].value } });
    return result;
  }
  await api('/api/auth/unlock', { method: 'POST', json: { code: inputs[0].value } });
}

const OPEN_KEY = 'lua_app_open';

function appSessionOpen() {
  try {
    return sessionStorage.getItem(OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

function markAppSessionOpen() {
  try {
    sessionStorage.setItem(OPEN_KEY, '1');
  } catch {
    // Sem sessionStorage, o próximo carregamento pede a chave de novo.
  }
}

function clearAppSession() {
  try {
    sessionStorage.removeItem(OPEN_KEY);
  } catch {
    // O bloqueio no servidor continua valendo.
  }
}

export async function ensureAppOpen() {
  let me;
  try {
    if (!appSessionOpen()) {
      await api('/api/auth/relock', { method: 'POST', json: {} });
    }
    me = rememberSession(await api('/api/auth/me'));
  } catch {
    setToken(null);
    location.replace('/');
    return null;
  }
  if (me.needsKey) {
    await ask('Chave de acesso', 'A senha da conta não abre o app sozinha. Informe a chave.', [
      { name: 'key', label: 'Chave', type: 'password' },
    ], 'Abrir');
    me = rememberSession(await api('/api/auth/me'));
  }
  if (me.needsLock) {
    await ask('Código de bloqueio', 'Digite o código deste aparelho para continuar.', [
      { name: 'code', label: 'Código', type: 'password', inputMode: 'numeric' },
    ], 'Desbloquear');
    me = rememberSession(await api('/api/auth/me'));
  }
  markAppSessionOpen();
  return me;
}

export async function lockApp() {
  clearAppSession();
  await api('/api/auth/relock', { method: 'POST', json: {} });
  return ensureAppOpen();
}
