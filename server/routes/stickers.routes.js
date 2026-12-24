const express = require('express');
const multer = require('multer');
const { requireUser } = require('../auth');
const { getDb } = require('../db');
const { nowIso } = require('../time');
const { saveSticker } = require('../media');
const chatService = require('../chat-service');
const { BUILTIN, isBuiltin, builtinPublic } = require('../stickers');

const router = express.Router();
router.use(requireUser);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
});

function filePublic(row) {
  return {
    id: row.id,
    kind: row.kind,
    ref: row.ref,
    label: row.kind === 'builtin' ? row.ref : 'Figurinha',
    url: row.kind === 'builtin' ? `/assets/stickers/${row.ref}.png` : `/api/media/${row.ref}`,
  };
}

function remember(userId, kind, ref) {
  const now = nowIso();
  getDb()
    .prepare(
      `INSERT INTO stickers (user_id, kind, ref, created_at, last_used_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, kind, ref) DO UPDATE SET last_used_at = excluded.last_used_at`
    )
    .run(userId, kind, ref, now, now);
}

router.get('/', (req, res) => {
  try {
    const rows = getDb()
      .prepare('SELECT * FROM stickers WHERE user_id = ? ORDER BY COALESCE(last_used_at, created_at) DESC')
      .all(req.user.id);
    res.json({
      builtin: BUILTIN.map(builtinPublic),
      mine: rows.map(filePublic),
      recent: rows.filter((row) => row.last_used_at).slice(0, 16).map(filePublic),
    });
  } catch (err) {
    console.error('[stickers] list', err);
    res.status(500).json({ error: 'Não foi possível abrir as figurinhas.' });
  }
});

router.post('/', upload.single('file'), (req, res) => {
  try {
    const saved = saveSticker(req.file);
    remember(req.user.id, 'file', saved.relative);
    const row = getDb()
      .prepare('SELECT * FROM stickers WHERE user_id = ? AND kind = ? AND ref = ?')
      .get(req.user.id, 'file', saved.relative);
    res.status(201).json({ sticker: filePublic(row) });
  } catch (err) {
    console.error('[stickers] create', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível salvar a figurinha.' });
  }
});

router.post('/save', (req, res) => {
  try {
    const messageId = Number(req.body.messageId);
    const message = require('../secret-box').openMessage(
      getDb().prepare('SELECT * FROM messages WHERE id = ?').get(messageId)
    );
    if (!message || message.type !== 'sticker' || message.deleted_for_all) {
      return res.status(404).json({ error: 'Figurinha não encontrada.' });
    }
    if (!chatService.isMember(message.chat_id, req.user.id) || chatService.messageHiddenFor(message, req.user.id)) {
      return res.status(404).json({ error: 'Figurinha não encontrada.' });
    }
    if (message.attachment_path && message.attachment_path.startsWith('stickers/')) {
      remember(req.user.id, 'file', message.attachment_path);
    } else if (isBuiltin(message.content)) {
      remember(req.user.id, 'builtin', message.content);
    } else {
      return res.status(400).json({ error: 'Figurinha inválida.' });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('[stickers] save', err);
    res.status(500).json({ error: 'Não foi possível adicionar a figurinha.' });
  }
});

module.exports = router;
module.exports.rememberSticker = remember;
