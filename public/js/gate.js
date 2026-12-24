import { api, setToken, toast } from './api.js';
import { showDecoy } from './decoy.js';
import { playUnlockReveal, styleGateShell } from './reveal.js';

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
  styleGateShell(wrap, card);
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

let natalOpening = false;
const NATAL_REVEAL_KEY = 'lua_natal_reveal';

const OPEN_KEY = 'lua_app_open';
const DECOY_KEY = 'lua_decoy';

function decoyActive() {
  try {
    return sessionStorage.getItem(DECOY_KEY) === '1';
  } catch {
    return false;
  }
}

function setDecoy(active) {
  try {
    if (active) sessionStorage.setItem(DECOY_KEY, '1');
    else sessionStorage.removeItem(DECOY_KEY);
  } catch {
    // Sem sessionStorage, a tela falsa vale só enquanto esta página estiver aberta.
  }
}

async function askAccessKey() {
  if (decoyActive()) await showDecoy();
  while (true) {
    const key = await readKey();
    try {
      await api('/api/auth/key', { method: 'POST', json: { key } });
      setDecoy(false);
      await playUnlockReveal({ natal: natalOpening });
      if (natalOpening) {
        try { sessionStorage.setItem(NATAL_REVEAL_KEY, '1'); } catch { /* a carta ainda aparece */ }
      }
      return;
    } catch (err) {
      if (err.status !== 401) throw err;
      setDecoy(true);
      await showDecoy();
    }
  }
}

function readKey() {
  return new Promise((resolve) => {
    const { wrap, card } = shell('Chave de acesso', 'A senha da conta não abre o app sozinha. Informe a chave.');
    const label = document.createElement('label');
    label.textContent = 'Chave';
    const input = document.createElement('input');
    input.type = 'password';
    input.autocomplete = 'off';
    input.required = true;
    const button = document.createElement('button');
    button.className = 'primary';
    button.type = 'submit';
    button.textContent = 'Abrir';
    card.append(label, input, button);
    input.focus();
    card.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = input.value;
      wrap.remove();
      resolve(value);
    });
  });
}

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
  natalOpening = Boolean(me.natalEnabled);
  if (me.needsKey) {
    await askAccessKey();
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
