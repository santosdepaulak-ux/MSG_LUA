const ACCOUNTS_KEY = 'lua_accounts';

function readAccounts() {
  try {
    const parsed = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => item && item.username && item.token) : [];
  } catch {
    return [];
  }
}

function writeAccounts(accounts) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts.slice(0, 6)));
  } catch {
    // A troca de conta continua possível entrando de novo com a senha.
  }
}

export function listAccounts() {
  return readAccounts();
}

export function rememberAccount(user, token) {
  if (!user || !user.username || !token) return;
  const next = readAccounts().filter((item) => item.username !== user.username);
  next.unshift({
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role === 'admin' ? 'admin' : 'user',
    token,
  });
  writeAccounts(next);
}

export function forgetAccount(username) {
  if (!username) return;
  writeAccounts(readAccounts().filter((item) => item.username !== username));
}
