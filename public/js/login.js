import { api, getToken, setToken, toast } from './api.js';
import { forgetAccount, listAccounts, rememberAccount } from './accounts.js';

const loginForm = document.getElementById('login-form');
const registerForm = document.getElementById('register-form');
const savedBox = document.getElementById('saved-accounts');
const switchCancel = document.getElementById('switch-cancel');
const switching = new URLSearchParams(location.search).get('trocar') === '1';

function showRegister(on) {
  loginForm.classList.toggle('hidden', on);
  registerForm.classList.toggle('hidden', !on);
  document.title = on ? 'Lua — Criar conta' : 'Lua — Entrar';
}

function destination(user) {
  return user.role === 'admin' ? '/admin' : '/app';
}

function openAccount(user) {
  location.replace(destination(user));
}

showRegister(location.pathname === '/registrar');

function renderSavedAccounts() {
  if (!switching) return;
  const accounts = listAccounts();
  savedBox.replaceChildren();
  const title = document.createElement('h2');
  title.textContent = 'Trocar de conta';
  savedBox.appendChild(title);
  if (!accounts.length) {
    const empty = document.createElement('p');
    empty.className = 'notice';
    empty.textContent = 'Entre com a outra conta. Ela fica salva neste aparelho para você alternar depois.';
    savedBox.appendChild(empty);
  }
  accounts.forEach((account) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'account-btn';
    const name = document.createElement('strong');
    name.textContent = account.displayName || account.username;
    const detail = document.createElement('small');
    detail.textContent = account.role === 'admin' ? `@${account.username} · administrador` : `@${account.username}`;
    button.append(name, detail);
    button.addEventListener('click', () => activateSaved(account, button));
    savedBox.appendChild(button);
  });
  savedBox.classList.remove('hidden');
  switchCancel.classList.remove('hidden');
  loginForm.querySelector('h2').textContent = 'Entrar com outra conta';
  document.title = 'Lua — Trocar de conta';
}

async function activateSaved(account, button) {
  button.disabled = true;
  const previous = getToken();
  try {
    setToken(account.token);
    const me = await api('/api/auth/me');
    if (me.token) setToken(me.token);
    rememberAccount(me.user, me.token || account.token);
    openAccount(me.user);
  } catch {
    setToken(previous);
    forgetAccount(account.username);
    loginForm.username.value = account.username;
    loginForm.password.value = '';
    loginForm.password.focus();
    toast('Essa conta precisa entrar de novo com a senha.', 'error');
    renderSavedAccounts();
    button.disabled = false;
  }
}

async function resume() {
  if (switching) {
    renderSavedAccounts();
    return;
  }
  try {
    const me = await api('/api/auth/me');
    if (me.token) setToken(me.token);
    rememberAccount(me.user, me.token || getToken());
    location.replace(destination(me.user));
  } catch {
    setToken(null);
  }
}

resume();

async function submit(form, path, payload) {
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const data = await api(path, { method: 'POST', json: payload });
    setToken(data.token);
    rememberAccount(data.user, data.token);
    openAccount(data.user);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
}

loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submit(loginForm, '/api/auth/login', {
    username: loginForm.username.value,
    password: loginForm.password.value,
  });
});

registerForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submit(registerForm, '/api/auth/register', {
    username: registerForm.username.value,
    password: registerForm.password.value,
    confirmPassword: registerForm.confirmPassword.value,
    registrationKey: registerForm.registrationKey.value,
  });
});
