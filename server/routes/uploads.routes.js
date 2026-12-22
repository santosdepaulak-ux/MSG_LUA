const fs = require('fs');
const express = require('express');
const { requireUnlocked, requireUser } = require('../auth');
const chatService = require('../chat-service');
const { getDb } = require('../db');
const { resolveUpload, resolveSingleView, contentTypeFor } = require('../media');

const router = express.Router();

function sendFile(req, res, filePath, mime, downloadName) {
  const type = mime || contentTypeFor(filePath);
  const stat = fs.statSync(filePath);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', type);
  res.setHeader('Accept-Ranges', 'bytes');
  if (downloadName) {
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  }
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.status(416).end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Number(match[2]) : stat.size - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end || start >= stat.size) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    const safeEnd = Math.min(end, stat.size - 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${stat.size}`);
    res.setHeader('Content-Length', String(safeEnd - start + 1));
    fs.createReadStream(filePath, { start, end: safeEnd }).pipe(res);
    return;
  }
  res.setHeader('Content-Length', String(stat.size));
  fs.createReadStream(filePath).pipe(res);
}

function mimeForUpload(kind, filePath) {
  const ext = require('path').extname(filePath).toLowerCase();
  if (kind === 'videos') return ext === '.mp4' ? 'video/mp4' : 'video/webm';
  if (kind === 'audio') return ext === '.mp4' ? 'audio/mp4' : ext === '.ogg' ? 'audio/ogg' : 'audio/webm';
  return contentTypeFor(filePath);
}

router.get('/media/:kind/:filename', requireUnlocked, (req, res) => {
  try {
    const kind = req.params.kind;
    const filename = req.params.filename;
    const filePath = resolveUpload(kind, filename);
    if (!filePath) return res.status(404).json({ error: 'Arquivo não encontrado.' });

    if (req.user.role === 'admin') {
      return sendFile(req, res, filePath, mimeForUpload(kind, filePath));
    }

    if (kind === 'avatars') {
      return sendFile(req, res, filePath, mimeForUpload(kind, filePath));
    }

    const relative = `${kind}/${filename}`;
    if (kind === 'stickers') {
      const owned = getDb()
        .prepare('SELECT 1 FROM stickers WHERE user_id = ? AND kind = ? AND ref = ?')
        .get(req.user.id, 'file', relative);
      if (owned) return sendFile(req, res, filePath, mimeForUpload(kind, filePath));
    }

    const message = getDb()
      .prepare('SELECT * FROM messages WHERE attachment_path = ?')
      .get(relative);
    if (!message || !chatService.isMember(message.chat_id, req.user.id)) {
      return res.status(404).json({ error: 'Arquivo não encontrado.' });
    }
    const hidden = getDb()
      .prepare('SELECT 1 FROM message_hidden WHERE message_id = ? AND user_id = ?')
      .get(message.id, req.user.id);
    if (hidden && message.sender_id !== req.user.id) {
      return res.status(404).json({ error: 'Arquivo não encontrado.' });
    }
    if (message.deleted_for_all) {
      return res.status(404).json({ error: 'Arquivo não encontrado.' });
    }
    const downloadName = kind === 'files' ? filename : null;
    if (kind === 'files') {
      const named = getDb().prepare('SELECT content FROM messages WHERE attachment_path = ?').get(relative);
      let pretty = filename;
      try {
        const data = JSON.parse((named && named.content) || '{}');
        if (data.name) pretty = String(data.name).replace(/["\r\n]/g, '_').slice(0, 120);
      } catch {
        pretty = filename;
      }
      return sendFile(req, res, filePath, mimeForUpload(kind, filePath), pretty);
    }
    sendFile(req, res, filePath, mimeForUpload(kind, filePath), downloadName);
  } catch (err) {
    console.error('[uploads] media', err);
    res.status(500).json({ error: 'Não foi possível abrir o arquivo.' });
  }
});

router.get('/single-view/:messageId', requireUser, (req, res) => {
  try {
    const messageId = Number(req.params.messageId);
    const message = getDb().prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    if (!message || message.type !== 'single_view_photo' || message.deleted_for_all) {
      return res.status(404).json({ error: 'Foto não encontrada.' });
    }
    if (!chatService.isMember(message.chat_id, req.user.id)) {
      return res.status(404).json({ error: 'Foto não encontrada.' });
    }
    if (message.sender_id === req.user.id) {
      return res.status(403).json({ error: 'O remetente não reabre a visualização única.' });
    }
    const media = getDb().prepare('SELECT * FROM single_view_media WHERE message_id = ?').get(messageId);
    if (!media) return res.status(404).json({ error: 'Foto não encontrada.' });
    const seen = chatService.safeJson(media.seen_by);
    if (seen.some((entry) => entry.user_id === req.user.id)) {
      return res.status(410).json({ error: 'Esta foto já foi visualizada.' });
    }
    const filePath = resolveSingleView(media.stored_name);
    if (!filePath) return res.status(404).json({ error: 'Arquivo não encontrado.' });

    chatService.markSingleViewSeen(messageId, req.user.id);
    const io = req.app.get('io');
    if (io) {
      io.to(`chat:${message.chat_id}`).emit('single-view:opened', {
        chatId: message.chat_id,
        messageId,
        userId: req.user.id,
      });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', media.mime_type || 'image/jpeg');
    res.setHeader('Content-Disposition', 'inline');
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error('[uploads] single-view', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível abrir a foto.' });
  }
});

module.exports = router;
