import { api, setToken, toast } from './api.js';

const loginForm = document.getElementById('login-form');
const registerForm = document.getElementById('register-form');

function showRegister(on) {
  loginForm.classList.toggle('hidden', on);
  registerForm.classList.toggle('hidden', !on);
  document.title = on ? 'Lua — Criar conta' : 'Lua — Entrar';
}

showRegister(location.pathname === '/registrar');

async function resume() {
  try {
    const me = await api('/api/auth/me');
    if (me.token) setToken(me.token);
    location.replace(me.user.role === 'admin' ? '/admin' : '/app');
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
    location.replace(data.user.role === 'admin' ? '/admin' : '/app');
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
