const express = require('express');
const multer = require('multer');
const { getDb, withTransaction } = require('../db');
const {
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  publicUser,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireUser,
} = require('../auth');
const { rateLimit } = require('../security');
const { nowIso } = require('../time');
const { scheduleBackup } = require('../backup');
const { saveAvatar, httpError } = require('../media');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

const authLimit = rateLimit({ windowMs: 60 * 1000, max: 10, prefix: 'auth' });

function validUsername(username) {
  return /^[A-Za-z0-9_]{3,32}$/.test(username);
}

function settingsFor(userId) {
  const db = getDb();
  let row = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(userId);
  if (!row) {
    db.prepare(
      'INSERT INTO user_settings (user_id, notify_sound, desktop_notifications, theme) VALUES (?, 1, 1, ?)'
    ).run(userId, 'dark');
    row = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(userId);
  }
  return {
    notifySound: Boolean(row.notify_sound),
    desktopNotifications: Boolean(row.desktop_notifications),
    theme: row.theme === 'light' ? 'light' : 'dark',
  };
}

router.post('/register', authLimit, (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const confirm = String(req.body.confirmPassword || '');
    const key = String(req.body.registrationKey || '').trim();

    if (key !== 'LUA') {
      return res.status(400).json({ error: 'Chave de registro inválida' });
    }
    if (!validUsername(username)) {
      return res.status(400).json({
        error: 'Use de 3 a 32 caracteres: letras, números ou underline, sem espaços.',
      });
    }
    if (username.toLowerCase() === 'admin') {
      return res.status(400).json({ error: 'Este nome de usuário não está disponível.' });
    }
    if (password.length < 4 || password.length > 72) {
      return res.status(400).json({ error: 'A senha deve ter entre 4 e 72 caracteres.' });
    }
    if (password !== confirm) {
      return res.status(400).json({ error: 'A confirmação de senha não confere.' });
    }

    const db = getDb();
    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (exists) {
      return res.status(409).json({ error: 'Este nome de usuário já está em uso.' });
    }

    const created = nowIso();
    const userId = withTransaction(() => {
      const info = db
        .prepare(
          `INSERT INTO users (username, password_hash, display_name, role, online, created_at)
           VALUES (?, ?, ?, 'user', 0, ?)`
        )
        .run(username, hashPassword(password), username, created);
      db.prepare(
        'INSERT INTO user_settings (user_id, notify_sound, desktop_notifications, theme) VALUES (?, 1, 1, ?)'
      ).run(info.lastInsertRowid, 'dark');
      return info.lastInsertRowid;
    });

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    const session = createSession(user);
    setSessionCookie(res, session.token);
    scheduleBackup('novo usuário');
    res.status(201).json({
      token: session.token,
      user: publicUser(user),
      settings: settingsFor(user.id),
    });
  } catch (err) {
    console.error('[auth] register', err);
    res.status(500).json({ error: 'Não foi possível criar a conta.' });
  }
});

router.post('/login', authLimit, (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const user = getDb().prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user || !verifyPassword(password, user.password_hash) || user.blocked) {
      return res.status(401).json({ error: 'Usuário ou senha inválidos' });
    }
    const session = createSession(user);
    setSessionCookie(res, session.token);
    res.json({
      token: session.token,
      user: publicUser(user),
      settings: settingsFor(user.id),
    });
  } catch (err) {
    console.error('[auth] login', err);
    res.status(500).json({ error: 'Não foi possível entrar.' });
  }
});

router.post('/logout', requireAuth, (req, res) => {
  try {
    destroySession(req.token);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    console.error('[auth] logout', err);
    res.status(500).json({ error: 'Não foi possível sair.' });
  }
});

router.get('/me', requireAuth, (req, res) => {
  try {
    setSessionCookie(res, req.token);
    const db = getDb();
    const chatCount = db
      .prepare('SELECT COUNT(*) AS n FROM chat_members WHERE user_id = ?')
      .get(req.user.id).n;
    res.json({
      user: publicUser(req.user),
      settings: settingsFor(req.user.id),
      chatCount,
    });
  } catch (err) {
    console.error('[auth] me', err);
    res.status(500).json({ error: 'Não foi possível carregar o perfil.' });
  }
});

router.patch('/profile', requireUser, (req, res) => {
  try {
    const displayName = String(req.body.displayName || '').trim();
    if (displayName.length < 1 || displayName.length > 60) {
      return res.status(400).json({ error: 'O nome de exibição deve ter entre 1 e 60 caracteres.' });
    }
    getDb().prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, req.user.id);
    const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({ user: publicUser(user) });
  } catch (err) {
    console.error('[auth] profile', err);
    res.status(500).json({ error: 'Não foi possível salvar o nome.' });
  }
});

router.post('/password', requireUser, (req, res) => {
  try {
    const current = String(req.body.currentPassword || '');
    const next = String(req.body.newPassword || '');
    if (!verifyPassword(current, req.user.password_hash)) {
      return res.status(400).json({ error: 'A senha atual está incorreta.' });
    }
    if (next.length < 4 || next.length > 72) {
      return res.status(400).json({ error: 'A nova senha deve ter entre 4 e 72 caracteres.' });
    }
    getDb().prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), req.user.id);
    res.json({ ok: true });
  } catch (err) {
    console.error('[auth] password', err);
    res.status(500).json({ error: 'Não foi possível alterar a senha.' });
  }
});

router.patch('/settings', requireUser, (req, res) => {
  try {
    const current = settingsFor(req.user.id);
    const notifySound = req.body.notifySound === undefined ? current.notifySound : Boolean(req.body.notifySound);
    const desktopNotifications =
      req.body.desktopNotifications === undefined
        ? current.desktopNotifications
        : Boolean(req.body.desktopNotifications);
    const theme = req.body.theme === 'light' || req.body.theme === 'dark' ? req.body.theme : current.theme;
    getDb()
      .prepare(
        'UPDATE user_settings SET notify_sound = ?, desktop_notifications = ?, theme = ? WHERE user_id = ?'
      )
      .run(notifySound ? 1 : 0, desktopNotifications ? 1 : 0, theme, req.user.id);
    res.json({ settings: settingsFor(req.user.id) });
  } catch (err) {
    console.error('[auth] settings', err);
    res.status(500).json({ error: 'Não foi possível salvar as preferências.' });
  }
});

router.post('/avatar', requireUser, upload.single('avatar'), (req, res) => {
  try {
    const saved = saveAvatar(req.file);
    getDb().prepare('UPDATE users SET avatar_path = ? WHERE id = ?').run(saved.relative, req.user.id);
    scheduleBackup('avatar');
    const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({ user: publicUser(user) });
  } catch (err) {
    console.error('[auth] avatar', err);
    const status = err.status || 500;
    res.status(status).json({ error: err.status ? err.message : 'Não foi possível salvar a foto.' });
  }
});

router.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: 'Arquivo inválido ou grande demais.' });
  }
  console.error('[auth] upload', err);
  res.status(500).json({ error: 'Falha no envio do arquivo.' });
});

module.exports = router;
