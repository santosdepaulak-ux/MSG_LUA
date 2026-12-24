const express = require('express');
const multer = require('multer');
const { getDb, withTransaction } = require('../db');
const {
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  listSessions,
  revokeSession,
  touchSession,
  publicUser,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireUser,
  requireUnlocked,
} = require('../auth');
const { rateLimit } = require('../security');
const { nowIso } = require('../time');
const { scheduleBackup } = require('../backup');
const { saveAvatar, httpError } = require('../media');
const push = require('../push');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

const authLimit = rateLimit({ windowMs: 60 * 1000, max: 10, prefix: 'auth' });

function validUsername(username) {
  return /^[A-Za-z0-9_]{3,32}$/.test(username);
}

function accessKeyOk(value) {
  return String(value || '').trim() === 'LUA';
}

function validLockCode(code) {
  return /^\d{4,8}$/.test(code);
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
    lockOnHide: Boolean(row.lock_on_hide),
    bubbleDensity: ['compact', 'cozy', 'roomy'].includes(row.bubble_density) ? row.bubble_density : 'cozy',
    receiptsEnabled: row.receipts_enabled !== 0,
    lastSeenPrivacy: (() => {
      const user = db.prepare('SELECT last_seen_privacy FROM users WHERE id = ?').get(userId);
      return user && user.last_seen_privacy === 'nobody' ? 'nobody' : 'everyone';
    })(),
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
    require('../chat-service').ensureLetterChat(userId);

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    const session = createSession(user, { userAgent: req.get('user-agent') });
    setSessionCookie(res, session.token, req);
    scheduleBackup('novo usuário');
    res.status(201).json({
      token: session.token,
      user: publicUser(user),
      settings: settingsFor(user.id),
      needsKey: true,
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
    if (!user || user.role === 'bot' || !verifyPassword(password, user.password_hash) || user.blocked) {
      return res.status(401).json({ error: 'Usuário ou senha inválidos' });
    }
    let session;
    try {
      session = createSession(user, { userAgent: req.get('user-agent') });
    } catch (err) {
      console.error('[auth] login write', err);
      require('../backup').recoverDiskSpace();
      session = createSession(user, { userAgent: req.get('user-agent') });
    }
    setSessionCookie(res, session.token, req);
    res.json({
      token: session.token,
      user: publicUser(user),
      settings: settingsFor(user.id),
      needsKey: true,
    });
  } catch (err) {
    console.error('[auth] login', err);
    res.status(500).json({ error: 'Não foi possível entrar.' });
  }
});

router.post('/logout', requireAuth, (req, res) => {
  try {
    destroySession(req.token);
    clearSessionCookie(res, req);
    res.json({ ok: true });
  } catch (err) {
    console.error('[auth] logout', err);
    res.status(500).json({ error: 'Não foi possível sair.' });
  }
});

async function alertAdminUnlockFailure(req, reason) {
  const chatService = require('../chat-service');
  chatService.sealUserChats(req.user.id);
  const note = chatService.noteKeyFailure(req.user.id);
  if (!note || note.already) return;
  const body = reason === 'lock'
    ? `O @${note.username} errou o código do aparelho. As conversas foram apagadas, restaurar?`
    : `O @${note.username} errou a chave. As conversas foram apagadas, restaurar?`;
  await require('../push').notifyAdmins({ title: 'Lua', body, url: '/admin' });
}

router.post('/key', authLimit, requireAuth, async (req, res) => {
  try {
    if (!accessKeyOk(req.body.key)) {
      await alertAdminUnlockFailure(req, 'key');
      return res.status(401).json({ error: 'Chave inválida', chatsSealed: true });
    }
    getDb().prepare('UPDATE sessions SET key_ok = 1 WHERE token = ?').run(req.token);
    const lockEnabled = Boolean(req.user.lock_hash);
    res.json({ ok: true, needsLock: lockEnabled });
  } catch (err) {
    console.error('[auth] key', err);
    res.status(500).json({ error: 'Não foi possível conferir a chave.' });
  }
});

router.post('/unlock', authLimit, requireAuth, async (req, res) => {
  try {
    if (!req.session.key_ok) {
      return res.status(403).json({ error: 'Informe a chave para abrir o app.', code: 'KEY_REQUIRED' });
    }
    if (!req.user.lock_hash) {
      getDb().prepare('UPDATE sessions SET lock_ok = 1 WHERE token = ?').run(req.token);
      return res.json({ ok: true });
    }
    const code = String(req.body.code || '');
    if (!verifyPassword(code, req.user.lock_hash)) {
      await alertAdminUnlockFailure(req, 'lock');
      return res.status(401).json({ error: 'Código incorreto', chatsSealed: true });
    }
    getDb().prepare('UPDATE sessions SET lock_ok = 1 WHERE token = ?').run(req.token);
    res.json({ ok: true });
  } catch (err) {
    console.error('[auth] unlock', err);
    res.status(500).json({ error: 'Não foi possível abrir o app.' });
  }
});

router.post('/relock', requireAuth, (req, res) => {
  try {
    getDb().prepare('UPDATE sessions SET key_ok = 0, lock_ok = 0 WHERE token = ?').run(req.token);
    res.json({ ok: true });
  } catch (err) {
    console.error('[auth] relock', err);
    res.status(500).json({ error: 'Não foi possível bloquear o app.' });
  }
});

router.post('/lock-code', requireUnlocked, (req, res) => {
  try {
    const current = String(req.body.currentPassword || '');
    const code = String(req.body.code || '');
    const confirm = String(req.body.confirmCode || '');
    if (!verifyPassword(current, req.user.password_hash)) {
      return res.status(400).json({ error: 'A senha atual está incorreta.' });
    }
    if (!validLockCode(code) || code !== confirm) {
      return res.status(400).json({ error: 'Use um código de 4 a 8 números e confirme o mesmo código.' });
    }
    getDb().prepare('UPDATE users SET lock_hash = ? WHERE id = ?').run(hashPassword(code), req.user.id);
    getDb().prepare('UPDATE sessions SET lock_ok = 1 WHERE token = ?').run(req.token);
    res.json({ ok: true, lockEnabled: true });
  } catch (err) {
    console.error('[auth] lock-code', err);
    res.status(500).json({ error: 'Não foi possível salvar o código.' });
  }
});

router.post('/lock-code/remove', requireUnlocked, (req, res) => {
  try {
    const current = String(req.body.currentPassword || '');
    if (!verifyPassword(current, req.user.password_hash)) {
      return res.status(400).json({ error: 'A senha atual está incorreta.' });
    }
    getDb().prepare('UPDATE users SET lock_hash = NULL WHERE id = ?').run(req.user.id);
    getDb().prepare('UPDATE sessions SET lock_ok = 1 WHERE user_id = ?').run(req.user.id);
    res.json({ ok: true, lockEnabled: false });
  } catch (err) {
    console.error('[auth] lock-remove', err);
    res.status(500).json({ error: 'Não foi possível remover o código.' });
  }
});

router.get('/push-key', requireAuth, (req, res) => {
  try {
    res.json({ publicKey: push.getPublicKey() });
  } catch (err) {
    console.error('[auth] push-key', err);
    res.status(500).json({ error: 'Não foi possível preparar as notificações.' });
  }
});

router.post('/push-subscribe', requireUnlocked, (req, res) => {
  try {
    push.saveSubscription(req.user.id, req.body.subscription);
    res.json({ ok: true });
  } catch (err) {
    console.error('[auth] push-subscribe', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível ativar as notificações.' });
  }
});

router.get('/sessions', requireUnlocked, (req, res) => {
  try {
    touchSession(req.token);
    const sessions = listSessions(req.user.id, req.token).map((item) => ({
      id: item.id,
      current: item.current,
      label: item.label,
      createdAt: item.createdAt,
      lastSeenAt: item.lastSeenAt,
      expiresAt: item.expiresAt,
      token: item.current ? undefined : item.token,
    }));
    res.json({ sessions });
  } catch (err) {
    console.error('[auth] sessions', err);
    res.status(500).json({ error: 'Não foi possível listar as sessões.' });
  }
});

router.delete('/sessions/:token', requireUnlocked, (req, res) => {
  try {
    revokeSession(req.user.id, req.params.token, req.token);
    res.json({ ok: true });
  } catch (err) {
    console.error('[auth] revoke session', err);
    res.status(err.status || 500).json({
      error: err.status ? err.message : 'Não foi possível encerrar a sessão.',
    });
  }
});

router.get('/me', requireAuth, (req, res) => {
  try {
    setSessionCookie(res, req.token, req);
    touchSession(req.token);
    const db = getDb();
    const chatCount = db
      .prepare('SELECT COUNT(*) AS n FROM chat_members WHERE user_id = ?')
      .get(req.user.id).n;
    const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const session = db.prepare('SELECT * FROM sessions WHERE token = ?').get(req.token);
    res.json({
      user: publicUser(fresh),
      settings: settingsFor(req.user.id),
      chatCount,
      token: req.token,
      needsKey: !session.key_ok,
      needsLock: Boolean(session.key_ok && fresh.lock_hash && !session.lock_ok),
      santaEnabled: require('../app-settings').santaEnabled(),
      natalEnabled: require('../app-settings').natalEnabled(),
      chatsSealed: require('../chat-service').chatsSealed(req.user.id),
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
    const statusText = req.body.statusText === undefined
      ? null
      : String(req.body.statusText || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    getDb().prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, req.user.id);
    if (statusText !== null) {
      getDb().prepare('UPDATE users SET status_text = ? WHERE id = ?').run(statusText, req.user.id);
    }
    const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const io = req.app.get('io');
    if (io) {
      io.emit('presence:update', {
        userId: user.id,
        online: Boolean(user.online),
        lastSeenAt: user.last_seen_at,
        statusText: user.status_text || '',
      });
    }
    res.json({ user: publicUser(user) });
  } catch (err) {
    console.error('[auth] profile', err);
    res.status(500).json({ error: 'Não foi possível salvar o nome.' });
  }
});

router.post('/password', requireUnlocked, (req, res) => {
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
    const lockOnHide = req.body.lockOnHide === undefined ? current.lockOnHide : Boolean(req.body.lockOnHide);
    const bubbleDensity = ['compact', 'cozy', 'roomy'].includes(req.body.bubbleDensity)
      ? req.body.bubbleDensity
      : current.bubbleDensity;
    const receiptsEnabled = req.body.receiptsEnabled === undefined ? current.receiptsEnabled : Boolean(req.body.receiptsEnabled);
    const lastSeenPrivacy = req.body.lastSeenPrivacy === 'nobody' || req.body.lastSeenPrivacy === 'everyone'
      ? req.body.lastSeenPrivacy
      : current.lastSeenPrivacy;
    getDb()
      .prepare(
        `UPDATE user_settings
         SET notify_sound = ?, desktop_notifications = ?, theme = ?, lock_on_hide = ?, bubble_density = ?, receipts_enabled = ?
         WHERE user_id = ?`
      )
      .run(notifySound ? 1 : 0, desktopNotifications ? 1 : 0, theme, lockOnHide ? 1 : 0, bubbleDensity, receiptsEnabled ? 1 : 0, req.user.id);
    getDb().prepare('UPDATE users SET last_seen_privacy = ? WHERE id = ?').run(lastSeenPrivacy, req.user.id);
    const io = req.app.get('io');
    if (io) {
      const fresh = getDb().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      const hidden = lastSeenPrivacy === 'nobody';
      io.emit('presence:update', {
        userId: fresh.id,
        online: hidden ? false : Boolean(fresh.online),
        lastSeenAt: hidden ? null : fresh.last_seen_at,
        lastSeenHidden: hidden,
        statusText: fresh.status_text || '',
      });
    }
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
