const fs = require('fs');
const path = require('path');
const express = require('express');
const { requireAdmin } = require('../auth');
const { getDb, closeDatabase, openDatabase } = require('../db');
const { publicUser } = require('../auth');
const chatService = require('../chat-service');
const { resolveUpload, resolveSingleView, resolveGalleryFile, contentTypeFor } = require('../media');
const { listBackupFiles, resolveBackupFile, backupBeforeChange, restoreBackupFile } = require('../backup');
const { publicFlags, setSantaEnabled, setNatalEnabled } = require('../app-settings');
const { NATAL_CHOICES } = require('../natal');

const router = express.Router();
router.use(requireAdmin);

function sendStream(res, filePath, mime, downloadName) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', mime || contentTypeFor(filePath));
  if (downloadName) {
    const safe = String(downloadName).replace(/[^\w.\-]+/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safe}"`);
  } else {
    res.setHeader('Content-Disposition', 'inline');
  }
  fs.createReadStream(filePath).pipe(res);
}

router.get('/settings', (_req, res) => {
  try {
    res.json({ settings: publicFlags() });
  } catch (err) {
    console.error('[admin] settings', err);
    res.status(500).json({ error: 'Não foi possível ler as opções do app.' });
  }
});

router.patch('/settings', (req, res) => {
  try {
    const hasSanta = typeof req.body?.santaEnabled === 'boolean';
    const hasNatal = typeof req.body?.natalEnabled === 'boolean';
    if (!hasSanta && !hasNatal) {
      return res.status(400).json({ error: 'Informe qual opção fica ligada ou desligada.' });
    }
    if (hasSanta) setSantaEnabled(req.body.santaEnabled);
    if (hasNatal) setNatalEnabled(req.body.natalEnabled);
    const settings = publicFlags();
    const io = req.app.get('io');
    if (io) io.emit('app:flags', settings);
    res.json({ settings });
  } catch (err) {
    console.error('[admin] settings save', err);
    res.status(500).json({ error: 'Não foi possível salvar a opção.' });
  }
});

router.get('/natal-choices', (_req, res) => {
  try {
    const rows = getDb()
      .prepare(
        `SELECT u.id, u.username, u.display_name, c.choice, c.chosen_at
         FROM users u
         LEFT JOIN natal_choices c ON c.user_id = u.id
         WHERE u.role = 'user'
         ORDER BY u.username COLLATE NOCASE`
      )
      .all();
    res.json({
      choices: rows.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        choice: NATAL_CHOICES.includes(row.choice) ? row.choice : null,
        chosenAt: row.chosen_at || null,
      })),
    });
  } catch (err) {
    console.error('[admin] natal choices', err);
    res.status(500).json({ error: 'Não foi possível ler as escolhas de Natal.' });
  }
});

router.get('/overview', (req, res) => {
  try {
    const db = getDb();
    const users = db.prepare('SELECT COUNT(*) AS n FROM users WHERE role = ?').get('user').n;
    const online = db.prepare('SELECT COUNT(*) AS n FROM users WHERE role = ? AND online = 1').get('user').n;
    const chats = db.prepare('SELECT COUNT(*) AS n FROM chats').get().n;
    const messages = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE deleted_for_all = 0').get().n;
    const media = db
      .prepare(
        `SELECT COUNT(*) AS n FROM messages
         WHERE deleted_for_all = 0 AND type IN ('image','video','audio','file','sticker')`
      )
      .get().n;
    const sessions = db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
    const disappearing = db
      .prepare('SELECT COUNT(*) AS n FROM messages WHERE expires_at IS NOT NULL AND deleted_for_all = 0')
      .get().n;
    const lastMessages = db
      .prepare(
        `SELECT m.id, m.type, m.created_at, m.chat_id, u.display_name, u.username, c.type AS chat_type, c.title
         FROM messages m
         JOIN users u ON u.id = m.sender_id
         JOIN chats c ON c.id = m.chat_id
         WHERE m.deleted_for_all = 0
         ORDER BY m.id DESC
         LIMIT 12`
      )
      .all()
      .map((row) => ({
        id: row.id,
        type: row.type,
        createdAt: row.created_at,
        chatId: row.chat_id,
        chatLabel: row.chat_type === 'group' ? row.title || 'Grupo' : row.display_name || row.username,
        sender: row.display_name || row.username,
      }));
    const dataDir = path.join(__dirname, '..', '..', 'data');
    let diskBytes = 0;
    function walk(dir) {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else {
          try {
            diskBytes += fs.statSync(full).size;
          } catch {
            /* ignore */
          }
        }
      }
    }
    walk(dataDir);
    const backups = listBackupFiles();
    res.json({
      overview: {
        users,
        online,
        chats,
        messages,
        media,
        sessions,
        disappearing,
        diskBytes,
        backupCount: backups.length,
        latestBackup: backups.length ? backups[backups.length - 1] : null,
        lastMessages,
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error('[admin] overview', err);
    res.status(500).json({ error: 'Não foi possível montar o painel.' });
  }
});

router.get('/single-view', (req, res) => {
  try {
    const rows = getDb()
      .prepare(
        `SELECT s.*, u.username, u.display_name, u.avatar_path, m.chat_id, m.deleted_for_all, c.type AS chat_type, c.title AS chat_title
         FROM single_view_media s
         JOIN users u ON u.id = s.sender_id
         JOIN messages m ON m.id = s.message_id
         JOIN chats c ON c.id = m.chat_id
         ORDER BY s.id DESC`
      )
      .all();

    const items = rows.map((row) => {
      const members = chatService.chatMembersPublic(row.chat_id);
      const seen = chatService.safeJson(row.seen_by).map((entry) => {
        const person = members.find((member) => member.id === entry.user_id) || chatService.getUserById(entry.user_id);
        return {
          userId: entry.user_id,
          seenAt: entry.seen_at,
          displayName: person ? person.display_name || person.displayName : `Usuário ${entry.user_id}`,
          username: person ? person.username : '',
        };
      });
      return {
        id: row.id,
        messageId: row.message_id,
        chatId: row.chat_id,
        chatType: row.chat_type,
        chatTitle: row.chat_title,
        recipients: members.filter((member) => member.id !== row.sender_id),
        sender: {
          id: row.sender_id,
          username: row.username,
          displayName: row.display_name,
          avatarPath: row.avatar_path,
        },
        originalName: row.original_name,
        mimeType: row.mime_type,
        sizeBytes: row.size_bytes,
        seenBy: seen,
        createdAt: row.created_at,
        deletedForAll: Boolean(row.deleted_for_all),
      };
    });
    res.json({ items });
  } catch (err) {
    console.error('[admin] single-view list', err);
    res.status(500).json({ error: 'Não foi possível carregar o repositório.' });
  }
});

router.get('/single-view/:id', (req, res) => {
  try {
    const media = getDb().prepare('SELECT * FROM single_view_media WHERE id = ?').get(Number(req.params.id));
    if (!media) return res.status(404).json({ error: 'Foto não encontrada.' });
    const filePath = resolveSingleView(media.stored_name);
    if (!filePath) return res.status(404).json({ error: 'Arquivo não encontrado.' });
    const download = req.query.download === '1';
    const ext = media.mime_type === 'image/png' ? 'png' : media.mime_type === 'image/webp' ? 'webp' : media.mime_type === 'image/gif' ? 'gif' : 'jpg';
    sendStream(res, filePath, media.mime_type, download ? `visualizacao-unica-${media.id}.${ext}` : null);
  } catch (err) {
    console.error('[admin] single-view file', err);
    res.status(500).json({ error: 'Não foi possível abrir a foto.' });
  }
});

router.get('/deleted', (req, res) => {
  try {
    const sender = String(req.query.sender || '').trim();
    const q = String(req.query.q || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const clauses = [];
    const params = [];
    if (sender) {
      clauses.push('(su.username LIKE ? OR su.display_name LIKE ?)');
      params.push(`%${sender}%`, `%${sender}%`);
    }
    if (q) {
      clauses.push('l.original_type LIKE ?');
      params.push(`%${q}%`);
    }
    if (from) {
      clauses.push('l.deleted_at >= ?');
      params.push(from);
    }
    if (to) {
      clauses.push('l.deleted_at <= ?');
      params.push(`${to}T23:59:59.999Z`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = getDb()
      .prepare(
        `SELECT l.*,
                su.username AS sender_username, su.display_name AS sender_name, su.avatar_path AS sender_avatar,
                du.username AS deleter_username, du.display_name AS deleter_name,
                c.type AS chat_type, c.title AS chat_title
         FROM deleted_messages_log l
         JOIN users su ON su.id = l.original_sender_id
         JOIN users du ON du.id = l.deleted_by
         LEFT JOIN chats c ON c.id = l.chat_id
         ${where}
         ORDER BY l.id DESC
         LIMIT 400`
      )
      .all(...params)
      .map((row) => ({ ...row, original_content: require('../secret-box').reveal(row.original_content) }))
      .filter((row) => {
        if (!q) return true;
        const hay = `${row.original_content || ''} ${row.original_type || ''}`.toLowerCase();
        return hay.includes(q.toLowerCase());
      });

    res.json({
      items: rows.map((row) => ({
        id: row.id,
        messageId: row.message_id,
        chatId: row.chat_id,
        chatType: row.chat_type,
        chatTitle: row.chat_title,
        originalType: row.original_type,
        originalContent: row.original_content,
        attachmentPath: row.attachment_path,
        deletedForAll: Boolean(row.deleted_for_all),
        deletedAt: row.deleted_at,
        sender: {
          id: row.original_sender_id,
          username: row.sender_username,
          displayName: row.sender_name,
          avatarPath: row.sender_avatar,
        },
        deletedBy: {
          id: row.deleted_by,
          username: row.deleter_username,
          displayName: row.deleter_name,
        },
      })),
    });
  } catch (err) {
    console.error('[admin] deleted', err);
    res.status(500).json({ error: 'Não foi possível carregar as mensagens apagadas.' });
  }
});

router.get('/attachment/:messageId', (req, res) => {
  try {
    const message = getDb().prepare('SELECT * FROM messages WHERE id = ?').get(Number(req.params.messageId));
    if (!message) return res.status(404).json({ error: 'Mensagem não encontrada.' });
    if (message.type === 'single_view_photo') {
      const media = getDb().prepare('SELECT * FROM single_view_media WHERE message_id = ?').get(message.id);
      if (!media) return res.status(404).json({ error: 'Arquivo não encontrado.' });
      const filePath = resolveSingleView(media.stored_name);
      if (!filePath) return res.status(404).json({ error: 'Arquivo não encontrado.' });
      return sendStream(res, filePath, media.mime_type, req.query.download === '1' ? `mensagem-${message.id}` : null);
    }
    if (!message.attachment_path) return res.status(404).json({ error: 'Esta mensagem não tem mídia.' });
    const [kind, filename] = message.attachment_path.split('/');
    const filePath = resolveUpload(kind, filename);
    if (!filePath) return res.status(404).json({ error: 'Arquivo não encontrado.' });
    sendStream(res, filePath, null, req.query.download === '1' ? filename : null);
  } catch (err) {
    console.error('[admin] attachment', err);
    res.status(500).json({ error: 'Não foi possível abrir a mídia.' });
  }
});

router.get('/users', (req, res) => {
  try {
    const rows = getDb()
      .prepare(
        `SELECT u.*,
                (SELECT COUNT(*) FROM messages m WHERE m.sender_id = u.id) AS message_count
         FROM users u
         WHERE u.role = 'user'
         ORDER BY u.created_at DESC`
      )
      .all();
    res.json({
      users: rows.map((row) => ({
        ...publicUser(row),
        messageCount: row.message_count,
        galleryAuthorized: Boolean(row.gallery_authorized),
        chatsSealed: Boolean(row.chats_sealed),
        chatsSealedAt: row.chats_sealed_at || null,
        restoreRequestedAt: row.restore_requested_at || null,
        keyFailedAt: row.key_failed_at || null,
      })),
    });
  } catch (err) {
    console.error('[admin] users', err);
    res.status(500).json({ error: 'Não foi possível carregar os usuários.' });
  }
});

router.post('/users/:id/restore-chats', (req, res) => {
  try {
    const userId = Number(req.params.id);
    const user = getDb().prepare("SELECT id FROM users WHERE id = ? AND role = 'user'").get(userId);
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
    require('../chat-service').restoreUserChats(userId);
    const io = req.app.get('io');
    if (io) io.to(`user:${userId}`).emit('chats:restored', { userId });
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin] restore chats', err);
    res.status(500).json({ error: 'Não foi possível restaurar as conversas.' });
  }
});

router.get('/users/:id/gallery', (req, res) => {
  try {
    const userId = Number(req.params.id);
    const user = getDb().prepare("SELECT * FROM users WHERE id = ? AND role = 'user'").get(userId);
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
    if (!user.gallery_authorized) {
      return res.json({
        authorized: false,
        user: { id: user.id, username: user.username, displayName: user.display_name },
        photos: [],
      });
    }
    const photos = getDb()
      .prepare('SELECT * FROM user_gallery_photos WHERE user_id = ? ORDER BY id DESC')
      .all(userId)
      .map((row) => ({
        id: row.id,
        originalName: row.original_name || 'foto',
        createdAt: row.created_at,
        url: `/admin/api/gallery-file/${row.id}`,
      }));
    res.json({
      authorized: true,
      user: { id: user.id, username: user.username, displayName: user.display_name },
      photos,
    });
  } catch (err) {
    console.error('[admin] gallery', err);
    res.status(500).json({ error: 'Não foi possível abrir a galeria.' });
  }
});

router.get('/gallery-file/:photoId', (req, res) => {
  try {
    const row = getDb()
      .prepare(
        `SELECT p.*, u.gallery_authorized
         FROM user_gallery_photos p
         JOIN users u ON u.id = p.user_id
         WHERE p.id = ?`
      )
      .get(Number(req.params.photoId));
    if (!row || !row.gallery_authorized) return res.status(404).json({ error: 'Foto não encontrada.' });
    const filePath = resolveGalleryFile(row.filename);
    if (!filePath) return res.status(404).json({ error: 'Foto não encontrada.' });
    sendStream(res, filePath, contentTypeFor(filePath));
  } catch (err) {
    console.error('[admin] gallery file', err);
    res.status(500).json({ error: 'Não foi possível abrir a foto.' });
  }
});

router.get('/accounts', (req, res) => {
  try {
    const rows = getDb()
      .prepare(
        `SELECT id, username, display_name, avatar_path, role, online, last_seen_at, created_at, blocked, lock_hash
         FROM users
         ORDER BY role DESC, username COLLATE NOCASE`
      )
      .all();
    res.json({
      accounts: rows.map((row) => ({
        ...publicUser(row),
        lockEnabled: Boolean(row.lock_hash),
      })),
    });
  } catch (err) {
    console.error('[admin] accounts', err);
    res.status(500).json({ error: 'Não foi possível carregar os cadastros.' });
  }
});

router.post('/accounts/:id/password', (req, res) => {
  try {
    const id = Number(req.params.id);
    const next = String(req.body.newPassword || '');
    const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user) return res.status(404).json({ error: 'Cadastro não encontrado.' });
    if (next.length < 4 || next.length > 72) {
      return res.status(400).json({ error: 'A nova senha deve ter entre 4 e 72 caracteres.' });
    }
    const { hashPassword } = require('../auth');
    getDb().prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), id);
    if (id !== req.user.id) {
      getDb().prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin] account password', err);
    res.status(500).json({ error: 'Não foi possível alterar a senha.' });
  }
});

router.post('/users/:id/block', (req, res) => {
  try {
    const id = Number(req.params.id);
    const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user || user.role !== 'user') {
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }
    const blocked = req.body.blocked ? 1 : 0;
    getDb().prepare('UPDATE users SET blocked = ?, online = 0 WHERE id = ?').run(blocked, id);
    if (blocked) {
      getDb().prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    const updated = getDb().prepare('SELECT * FROM users WHERE id = ?').get(id);
    res.json({ user: publicUser(updated) });
  } catch (err) {
    console.error('[admin] block', err);
    res.status(500).json({ error: 'Não foi possível atualizar o usuário.' });
  }
});

router.get('/backups', (req, res) => {
  try {
    res.json({ backups: listBackupFiles().slice().reverse() });
  } catch (err) {
    console.error('[admin] backups', err);
    res.status(500).json({ error: 'Não foi possível listar os backups.' });
  }
});

router.post('/backups/:name/restore', async (req, res) => {
  try {
    const file = resolveBackupFile(req.params.name);
    if (!file) return res.status(404).json({ error: 'Backup não encontrado.' });
    await backupBeforeChange('restaurar backup');
    closeDatabase();
    restoreBackupFile(req.params.name);
    await openDatabase();
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin] restore', err);
    try {
      await openDatabase();
    } catch (reopenErr) {
      console.error('[admin] reopen after restore', reopenErr);
    }
    res.status(500).json({ error: 'Não foi possível restaurar o backup.' });
  }
});

module.exports = router;
