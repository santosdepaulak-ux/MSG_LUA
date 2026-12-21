const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { getDb, getJwtSecret } = require('./db');
const { nowIso } = require('./time');

const SESSION_DAYS = 30;
const COOKIE_NAME = 'lua_session';

function hashPassword(plain) {
  return bcrypt.hashSync(plain, 10);
}

function verifyPassword(plain, hash) {
  return bcrypt.compareSync(plain, hash);
}

function sessionExpiry() {
  return new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

function signSession(user, tokenId) {
  return jwt.sign(
    { uid: user.id, role: user.role, jti: tokenId },
    getJwtSecret(),
    { expiresIn: `${SESSION_DAYS}d` }
  );
}

function createSession(user) {
  const db = getDb();
  const jti = require('crypto').randomBytes(24).toString('hex');
  const token = signSession(user, jti);
  const created = nowIso();
  const expires = sessionExpiry();
  db.prepare(
    'INSERT INTO sessions (token, user_id, created_at, expires_at, key_ok, lock_ok) VALUES (?, ?, ?, ?, 0, 0)'
  ).run(token, user.id, created, expires);
  return { token, expiresAt: expires };
}

function destroySession(token) {
  if (!token) return;
  getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function readToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  if (req.cookies && req.cookies[COOKIE_NAME]) return req.cookies[COOKIE_NAME];
  if (req.query && typeof req.query.token === 'string') return req.query.token;
  return null;
}

function loadUserFromToken(token) {
  if (!token) return null;
  let payload;
  try {
    payload = jwt.verify(token, getJwtSecret());
  } catch {
    return null;
  }
  const db = getDb();
  const session = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!session) return null;
  if (session.expires_at < nowIso()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.uid);
  if (!user || user.id !== session.user_id) return null;
  if (user.blocked) return null;
  return { user, token, session };
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    avatarPath: user.avatar_path,
    role: user.role,
    online: Boolean(user.online),
    lastSeenAt: user.last_seen_at,
    createdAt: user.created_at,
    blocked: Boolean(user.blocked),
    lockEnabled: Boolean(user.lock_hash),
  };
}

function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
  });
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

function requireAuth(req, res, next) {
  const token = readToken(req);
  const loaded = loadUserFromToken(token);
  if (!loaded) {
    if (req.path.startsWith('/api/') || req.originalUrl.startsWith('/api/') || req.originalUrl.startsWith('/admin/api/')) {
      return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    }
    return res.redirect('/');
  }
  req.user = loaded.user;
  req.token = loaded.token;
  req.session = loaded.session;
  next();
}

function sessionUnlocked(req) {
  if (!req.session || !req.session.key_ok) return false;
  if (req.user.lock_hash && !req.session.lock_ok) return false;
  return true;
}

function requireUnlocked(req, res, next) {
  requireAuth(req, res, () => {
    if (!req.session.key_ok) {
      return res.status(403).json({ error: 'Informe a chave para abrir o app.', code: 'KEY_REQUIRED' });
    }
    if (req.user.lock_hash && !req.session.lock_ok) {
      return res.status(403).json({ error: 'Digite o código de bloqueio.', code: 'LOCK_REQUIRED' });
    }
    next();
  });
}

function requireUser(req, res, next) {
  requireUnlocked(req, res, () => {
    if (req.user.role !== 'user') {
      if (wantsJson(req)) return res.status(403).json({ error: 'Administrador não usa o chat.' });
      return res.redirect('/admin');
    }
    next();
  });
}

function requireAdmin(req, res, next) {
  requireUnlocked(req, res, () => {
    if (req.user.role !== 'admin') {
      if (wantsJson(req)) return res.status(403).json({ error: 'Acesso restrito ao administrador.' });
      return res.redirect('/');
    }
    next();
  });
}

function wantsJson(req) {
  return (
    req.originalUrl.startsWith('/api/') ||
    req.originalUrl.startsWith('/admin/api/') ||
    (req.headers.accept || '').includes('application/json')
  );
}

function parseCookies(req, _res, next) {
  const header = req.headers.cookie || '';
  const cookies = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) return;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  });
  req.cookies = cookies;
  next();
}

module.exports = {
  COOKIE_NAME,
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  readToken,
  loadUserFromToken,
  publicUser,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireUser,
  requireAdmin,
  requireUnlocked,
  sessionUnlocked,
  parseCookies,
};
