const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const multer = require('multer');
const { requireUser } = require('../auth');
const { getDb } = require('../db');
const { nowIso } = require('../time');
const chatService = require('../chat-service');
const { saveGalleryImage, copyGalleryToChat, resolveGalleryFile, contentTypeFor } = require('../media');
const { scheduleBackup } = require('../backup');

const router = express.Router();
router.use(requireUser);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 30 },
});

function authorized(userId) {
  const row = getDb().prepare('SELECT gallery_authorized FROM users WHERE id = ?').get(userId);
  return Boolean(row && row.gallery_authorized);
}

function photoPayload(row) {
  return {
    id: row.id,
    originalName: row.original_name || 'foto',
    createdAt: row.created_at,
    url: `/api/gallery/photos/${row.id}/file`,
  };
}

router.get('/gallery', (req, res) => {
  const allowed = authorized(req.user.id);
  const photos = allowed
    ? getDb()
      .prepare('SELECT * FROM user_gallery_photos WHERE user_id = ? ORDER BY id DESC')
      .all(req.user.id)
      .map(photoPayload)
    : [];
  res.json({ authorized: allowed, photos });
});

router.post('/gallery/authorize', (req, res) => {
  const allowed = Boolean(req.body && req.body.allowed);
  getDb().prepare('UPDATE users SET gallery_authorized = ? WHERE id = ?').run(allowed ? 1 : 0, req.user.id);
  scheduleBackup(allowed ? 'galeria autorizada' : 'galeria revogada');
  res.json({ authorized: allowed });
});

router.post('/gallery/photos', upload.array('photos', 30), (req, res) => {
  try {
    if (!authorized(req.user.id)) {
      return res.status(403).json({ error: 'Autorize a galeria antes de guardar fotos.' });
    }
    const files = Array.isArray(req.files) ? req.files : [];
    if (!files.length) return res.status(400).json({ error: 'Escolha pelo menos uma foto.' });
    let count = getDb().prepare('SELECT COUNT(*) AS n FROM user_gallery_photos WHERE user_id = ?').get(req.user.id).n;
    const saved = [];
    let skipped = 0;
    for (const file of files) {
      const hash = crypto.createHash('sha256').update(file.buffer).digest('hex');
      const existing = getDb()
        .prepare('SELECT id FROM user_gallery_photos WHERE user_id = ? AND content_hash = ?')
        .get(req.user.id, hash);
      if (existing) {
        skipped += 1;
        continue;
      }
      if (count >= 500) {
        skipped += 1;
        continue;
      }
      try {
        const stored = saveGalleryImage(file);
        const info = getDb()
          .prepare('INSERT INTO user_gallery_photos (user_id, filename, original_name, created_at, content_hash) VALUES (?, ?, ?, ?, ?)')
          .run(req.user.id, stored.filename, stored.originalName, nowIso(), hash);
        saved.push(photoPayload(getDb().prepare('SELECT * FROM user_gallery_photos WHERE id = ?').get(info.lastInsertRowid)));
        count += 1;
      } catch {
        skipped += 1;
      }
    }
    if (!saved.length && !skipped) return res.status(400).json({ error: 'Escolha pelo menos uma foto.' });
    if (saved.length) scheduleBackup('fotos da galeria');
    res.status(201).json({ photos: saved, skipped, full: count >= 500 });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível guardar as fotos.' });
  }
});

router.get('/gallery/photos/:id/file', (req, res) => {
  if (!authorized(req.user.id)) return res.status(403).json({ error: 'Autorize a Lua a ter acesso à sua galeria.' });
  const row = getDb()
    .prepare('SELECT * FROM user_gallery_photos WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id);
  if (!row) return res.status(404).json({ error: 'Foto não encontrada.' });
  const filePath = resolveGalleryFile(row.filename);
  if (!filePath) return res.status(404).json({ error: 'Foto não encontrada.' });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', contentTypeFor(filePath));
  fs.createReadStream(filePath).pipe(res);
});

router.post('/gallery/send', (req, res) => {
  try {
    if (!authorized(req.user.id)) {
      return res.status(403).json({ error: 'Autorize a galeria antes de enviar fotos.' });
    }
    const chatId = Number(req.body.chatId);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const ids = Array.isArray(req.body.photoIds) ? req.body.photoIds.map(Number).filter(Boolean) : [];
    if (!ids.length) return res.status(400).json({ error: 'Escolha pelo menos uma foto.' });
    if (ids.length > 12) return res.status(400).json({ error: 'Envie até 12 fotos de cada vez.' });
    const albumId = ids.length > 1 ? require('crypto').randomBytes(8).toString('hex') : null;
    const messages = ids.map((id) => {
      const row = getDb()
        .prepare('SELECT * FROM user_gallery_photos WHERE id = ? AND user_id = ?')
        .get(id, req.user.id);
      if (!row) {
        const err = new Error('Foto não encontrada.');
        err.status = 404;
        throw err;
      }
      return chatService.insertMessage({
        chatId,
        senderId: req.user.id,
        type: 'image',
        content: null,
        attachmentPath: copyGalleryToChat(row.filename),
        albumId,
      });
    });
    const io = req.app.get('io');
    messages.forEach((message) => {
      if (io && typeof req.app.get('broadcastMessage') === 'function') req.app.get('broadcastMessage')(message);
    });
    scheduleBackup('fotos da galeria na conversa');
    res.status(201).json({ messages: messages.map((message) => chatService.serializeMessage(message, req.user.id)) });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível enviar as fotos.' });
  }
});

module.exports = router;
