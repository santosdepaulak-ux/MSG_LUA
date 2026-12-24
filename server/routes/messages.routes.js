const express = require('express');
const multer = require('multer');
const { requireUser } = require('../auth');
const chatService = require('../chat-service');
const { saveImage, saveAudio, saveVideo, saveSingleView, saveFile } = require('../media');
const { scheduleBackup } = require('../backup');
const { isBuiltin } = require('../stickers');
const { rememberSticker } = require('./stickers.routes');

const router = express.Router();
router.use(requireUser);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024, files: 1 },
});

function assertMember(req, res) {
  const chatId = Number(req.params.chatId || req.params.id);
  if (!chatService.isMember(chatId, req.user.id)) {
    res.status(404).json({ error: 'Conversa não encontrada.' });
    return null;
  }
  return chatId;
}

router.get('/starred', (req, res) => {
  try {
    res.json({ messages: chatService.listStarred(req.user.id) });
  } catch (err) {
    console.error('[messages] starred', err);
    res.status(500).json({ error: 'Não foi possível carregar as favoritas.' });
  }
});

router.get('/chat/:chatId', (req, res) => {
  try {
    const chatId = assertMember(req, res);
    if (!chatId) return;
    const beforeId = req.query.before ? Number(req.query.before) : null;
    const messages = chatService.listMessages(chatId, req.user.id, beforeId, req.query.limit);
    res.json({ messages });
  } catch (err) {
    console.error('[messages] list', err);
    res.status(500).json({ error: 'Não foi possível carregar as mensagens.' });
  }
});

router.get('/chat/:chatId/search', (req, res) => {
  try {
    const chatId = assertMember(req, res);
    if (!chatId) return;
    const results = chatService.searchMessages(chatId, req.user.id, req.query.q);
    res.json({ results });
  } catch (err) {
    console.error('[messages] search', err);
    res.status(500).json({ error: 'Não foi possível buscar nesta conversa.' });
  }
});

router.get('/chat/:chatId/around/:messageId', (req, res) => {
  try {
    const chatId = assertMember(req, res);
    if (!chatId) return;
    const messageId = Number(req.params.messageId);
    if (!Number.isInteger(messageId) || messageId < 1) {
      return res.status(400).json({ error: 'Mensagem inválida.' });
    }
    const messages = chatService.listMessagesAround(chatId, req.user.id, messageId);
    if (!messages) return res.status(404).json({ error: 'Mensagem não encontrada.' });
    res.json({ messages });
  } catch (err) {
    console.error('[messages] around', err);
    res.status(500).json({ error: 'Não foi possível abrir essa mensagem.' });
  }
});

router.get('/chat/:chatId/photos', (req, res) => {
  try {
    const chatId = assertMember(req, res);
    if (!chatId) return;
    res.json({ photos: chatService.listChatPhotos(chatId, req.user.id) });
  } catch (err) {
    console.error('[messages] photos', err);
    res.status(500).json({ error: 'Não foi possível abrir a galeria.' });
  }
});

router.post('/chat/:chatId/read', (req, res) => {
  try {
    const chatId = assertMember(req, res);
    if (!chatId) return;
    const result = chatService.markChatRead(chatId, req.user.id);
    const io = req.app.get('io');
    if (io) {
      io.to(`chat:${chatId}`).emit('receipt:read', {
        chatId,
        readerId: req.user.id,
        messageIds: result.messageIds,
        seenAt: result.stamp,
      });
    }
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('[messages] read', err);
    res.status(500).json({ error: 'Não foi possível marcar como lida.' });
  }
});

router.post('/chat/:chatId/media', upload.single('file'), (req, res) => {
  try {
    const chatId = assertMember(req, res);
    if (!chatId) return;
    const kind = String(req.body.kind || '');
    const singleView = String(req.body.singleView || '') === '1' || req.body.singleView === true;
    const chat = chatService.getChat(chatId);
    let message;

    if (kind === 'image' && singleView) {
      const saved = saveSingleView(req.file);
      const members = chatService.memberIds(chatId).filter((id) => id !== req.user.id);
      message = chatService.insertMessage({
        chatId,
        senderId: req.user.id,
        type: 'single_view_photo',
        content: null,
        attachmentPath: null,
        singleView: {
          recipientId: chat.type === 'direct' ? members[0] || null : null,
          storedName: saved.storedName,
          originalName: saved.originalName,
          mime: saved.mime,
          size: saved.size,
        },
      });
      scheduleBackup('foto de visualização única');
    } else if (kind === 'image') {
      const saved = saveImage(req.file);
      message = chatService.insertMessage({
        chatId,
        senderId: req.user.id,
        type: 'image',
        content: null,
        attachmentPath: saved.relative,
        replyToId: req.body.replyToId,
      });
      scheduleBackup('imagem');
    } else if (kind === 'audio') {
      const saved = saveAudio(req.file);
      const durationMs = Number(req.body.durationMs) || null;
      message = chatService.insertMessage({
        chatId,
        senderId: req.user.id,
        type: 'audio',
        content: null,
        attachmentPath: saved.relative,
        durationMs,
        replyToId: req.body.replyToId,
      });
      const transcript = String(req.body.transcript || '').replace(/\s+/g, ' ').trim().slice(0, 2000);
      if (transcript) {
        require('../db').getDb().prepare('UPDATE messages SET transcript = ? WHERE id = ?').run(require('../secret-box').seal(transcript), message.id);
        message = require('../secret-box').openMessage(
          require('../db').getDb().prepare('SELECT * FROM messages WHERE id = ?').get(message.id)
        );
      }
      scheduleBackup('áudio');
    } else if (kind === 'video') {
      const saved = saveVideo(req.file);
      const durationMs = Number(req.body.durationMs) || null;
      message = chatService.insertMessage({
        chatId,
        senderId: req.user.id,
        type: 'video',
        content: null,
        attachmentPath: saved.relative,
        durationMs,
        replyToId: req.body.replyToId,
      });
      scheduleBackup('vídeo');
    } else if (kind === 'file') {
      const saved = saveFile(req.file);
      message = chatService.insertMessage({
        chatId,
        senderId: req.user.id,
        type: 'file',
        content: JSON.stringify({ name: saved.originalName, size: saved.size }),
        attachmentPath: saved.relative,
        replyToId: req.body.replyToId,
      });
      scheduleBackup('arquivo');
    } else {
      return res.status(400).json({ error: 'Tipo de mídia inválido.' });
    }

    const payload = chatService.serializeMessage(message, req.user.id);
    const io = req.app.get('io');
    if (io && typeof req.app.get('broadcastMessage') === 'function') {
      req.app.get('broadcastMessage')(message);
    }
    res.status(201).json({ message: payload });
  } catch (err) {
    console.error('[messages] media', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível enviar a mídia.' });
  }
});

const albumUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 8 },
});

router.post('/chat/:chatId/album', albumUpload.array('files', 8), (req, res) => {
  try {
    const chatId = assertMember(req, res);
    if (!chatId) return;
    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length < 2) return res.status(400).json({ error: 'Escolha pelo menos duas fotos para o álbum.' });
    const albumId = require('crypto').randomBytes(8).toString('hex');
    const messages = files.map((file) => {
      const saved = saveImage(file);
      return chatService.insertMessage({
        chatId,
        senderId: req.user.id,
        type: 'image',
        content: null,
        attachmentPath: saved.relative,
        albumId,
      });
    });
    const io = req.app.get('io');
    messages.forEach((message) => {
      if (io && typeof req.app.get('broadcastMessage') === 'function') req.app.get('broadcastMessage')(message);
    });
    scheduleBackup('álbum');
    res.status(201).json({ messages: messages.map((message) => chatService.serializeMessage(message, req.user.id)) });
  } catch (err) {
    console.error('[messages] album', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível enviar o álbum.' });
  }
});

router.post('/:id/star', (req, res) => {
  try {
    const starred = chatService.setStarred(req.user.id, Number(req.params.id), Boolean(req.body && req.body.starred));
    res.json({ starred });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível favoritar.' });
  }
});

router.post('/chat/:chatId/location', (req, res) => {
  try {
    const chatId = assertMember(req, res);
    if (!chatId) return;
    const lat = Number(req.body && req.body.lat);
    const lng = Number(req.body && req.body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'Localização inválida.' });
    }
    const label = String((req.body && req.body.label) || '').trim().slice(0, 80);
    const message = chatService.insertMessage({
      chatId,
      senderId: req.user.id,
      type: 'location',
      content: JSON.stringify({ lat, lng, label }),
      replyToId: req.body && req.body.replyToId,
    });
    scheduleBackup('localização');
    if (typeof req.app.get('broadcastMessage') === 'function') req.app.get('broadcastMessage')(message);
    res.status(201).json({ message: chatService.serializeMessage(message, req.user.id) });
  } catch (err) {
    console.error('[messages] location', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível enviar a localização.' });
  }
});

router.post('/chat/:chatId/sticker', (req, res) => {
  try {
    const chatId = assertMember(req, res);
    if (!chatId) return;
    const kind = String(req.body.kind || '');
    const ref = String(req.body.ref || '');
    let content = null;
    let attachmentPath = null;
    if (kind === 'builtin' && isBuiltin(ref)) {
      content = ref;
    } else if (kind === 'file' && /^stickers\/[a-f0-9]{32}\.(jpg|png|webp|gif)$/.test(ref)) {
      const owned = require('../db').getDb()
        .prepare('SELECT 1 FROM stickers WHERE user_id = ? AND kind = ? AND ref = ?')
        .get(req.user.id, 'file', ref);
      if (!owned) return res.status(404).json({ error: 'Figurinha não encontrada.' });
      attachmentPath = ref;
    } else {
      return res.status(400).json({ error: 'Figurinha inválida.' });
    }
    const message = chatService.insertMessage({
      chatId,
      senderId: req.user.id,
      type: 'sticker',
      content,
      attachmentPath,
      replyToId: req.body.replyToId,
    });
    rememberSticker(req.user.id, kind, kind === 'file' ? ref : ref);
    scheduleBackup('figurinha');
    if (typeof req.app.get('broadcastMessage') === 'function') req.app.get('broadcastMessage')(message);
    res.status(201).json({ message: chatService.serializeMessage(message, req.user.id) });
  } catch (err) {
    console.error('[messages] sticker', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível enviar a figurinha.' });
  }
});

router.post('/:id/forward', (req, res) => {
  try {
    const messageId = Number(req.params.id);
    const source = require('../secret-box').openMessage(
      require('../db').getDb().prepare('SELECT * FROM messages WHERE id = ?').get(messageId)
    );
    if (!source || !chatService.isMember(source.chat_id, req.user.id)) {
      return res.status(404).json({ error: 'Mensagem não encontrada.' });
    }
    if (source.deleted_for_all) {
      return res.status(400).json({ error: 'Não é possível encaminhar uma mensagem apagada.' });
    }
    if (source.type === 'single_view_photo') {
      return res.status(400).json({ error: 'Foto de visualização única não pode ser encaminhada.' });
    }
    if (source.type === 'notice' || source.type === 'call') {
      return res.status(400).json({ error: 'Este aviso não pode ser encaminhado.' });
    }
    const chatIds = [...new Set((req.body.chatIds || []).map(Number).filter(Boolean))];
    if (!chatIds.length) return res.status(400).json({ error: 'Escolha pelo menos uma conversa.' });
    const created = [];
    chatIds.forEach((chatId) => {
      if (!chatService.isMember(chatId, req.user.id)) return;
      const message = chatService.insertMessage({
        chatId,
        senderId: req.user.id,
        type: source.type,
        content: source.content,
        attachmentPath: source.attachment_path,
        durationMs: source.duration_ms,
        forwarded: true,
      });
      if (source.transcript) {
        require('../db').getDb().prepare('UPDATE messages SET transcript = ? WHERE id = ?').run(require('../secret-box').seal(source.transcript), message.id);
        message.transcript = source.transcript;
      }
      scheduleBackup('encaminhar');
      if (typeof req.app.get('broadcastMessage') === 'function') req.app.get('broadcastMessage')(message);
      created.push(chatService.serializeMessage(message, req.user.id));
    });
    if (!created.length) return res.status(400).json({ error: 'Nenhuma conversa válida para encaminhar.' });
    res.status(201).json({ messages: created });
  } catch (err) {
    console.error('[messages] forward', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível encaminhar.' });
  }
});

router.post('/:id/react', (req, res) => {
  try {
    const messageId = Number(req.params.id);
    if (!Number.isInteger(messageId) || messageId < 1) {
      return res.status(400).json({ error: 'Mensagem inválida.' });
    }
    const message = chatService.setReaction(messageId, req.user.id, req.body && req.body.emoji);
    const io = req.app.get('io');
    if (io) {
      chatService.memberIds(message.chat_id).forEach((memberId) => {
        io.to(`user:${memberId}`).emit('message:reaction', {
          chatId: message.chat_id,
          messageId: message.id,
          reactions: chatService.reactionsFor(message.id, memberId),
        });
      });
    }
    res.json({ reactions: chatService.reactionsFor(message.id, req.user.id) });
  } catch (err) {
    console.error('[messages] react', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível reagir.' });
  }
});

router.post('/:id/edit', (req, res) => {
  try {
    const messageId = Number(req.params.id);
    const dbMessage = require('../secret-box').openMessage(
      require('../db').getDb().prepare('SELECT * FROM messages WHERE id = ?').get(messageId)
    );
    if (!dbMessage || !chatService.isMember(dbMessage.chat_id, req.user.id)) {
      return res.status(404).json({ error: 'Mensagem não encontrada.' });
    }
    if (dbMessage.sender_id !== req.user.id) {
      return res.status(403).json({ error: 'Só o autor pode editar a mensagem.' });
    }
    if (dbMessage.deleted_for_all || dbMessage.type !== 'text') {
      return res.status(400).json({ error: 'Só é possível editar uma mensagem de texto.' });
    }
    const content = String(req.body.content || '').replace(/\r\n/g, '\n').trim();
    if (!content || content.length > 4000) {
      return res.status(400).json({ error: 'Escreva uma mensagem de até 4000 caracteres.' });
    }
    const updated = content === dbMessage.content ? dbMessage : chatService.editMessage(dbMessage, content);
    if (content !== dbMessage.content) scheduleBackup('editar mensagem');
    const io = req.app.get('io');
    if (io && content !== dbMessage.content) {
      io.to(`chat:${dbMessage.chat_id}`).emit('message:edited', {
        chatId: dbMessage.chat_id,
        messageId: dbMessage.id,
        content: updated.content,
        editedAt: updated.edited_at,
      });
    }
    res.json({ message: chatService.serializeMessage(updated, req.user.id) });
  } catch (err) {
    console.error('[messages] edit', err);
    res.status(500).json({ error: 'Não foi possível editar a mensagem.' });
  }
});

router.post('/:id/delete', (req, res) => {
  try {
    const messageId = Number(req.params.id);
    const scope = String(req.body.scope || '');
    const dbMessage = require('../db').getDb().prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    if (!dbMessage || !chatService.isMember(dbMessage.chat_id, req.user.id)) {
      return res.status(404).json({ error: 'Mensagem não encontrada.' });
    }
    if (scope === 'all') {
      if (dbMessage.sender_id !== req.user.id) {
        return res.status(403).json({ error: 'Só o autor pode apagar para todos.' });
      }
      if (!dbMessage.deleted_for_all) chatService.deleteForAll(dbMessage, req.user.id);
      const io = req.app.get('io');
      if (io) {
        io.to(`chat:${dbMessage.chat_id}`).emit('message:deleted', {
          chatId: dbMessage.chat_id,
          messageId: dbMessage.id,
          scope: 'all',
        });
        const chat = chatService.getChat(dbMessage.chat_id);
        io.to(`chat:${dbMessage.chat_id}`).emit('chat:pinned', {
          chatId: dbMessage.chat_id,
          pinned: chatService.pinnedPayload(chat, req.user.id),
        });
      }
      return res.json({ ok: true });
    }
    if (scope === 'me') {
      chatService.deleteForMe(dbMessage, req.user.id);
      return res.json({ ok: true });
    }
    res.status(400).json({ error: 'Escolha apagar para todos ou só para você.' });
  } catch (err) {
    console.error('[messages] delete', err);
    res.status(500).json({ error: 'Não foi possível apagar a mensagem.' });
  }
});

router.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: 'Arquivo inválido ou grande demais.' });
  }
  console.error('[messages] upload', err);
  res.status(500).json({ error: 'Falha no envio do arquivo.' });
});

module.exports = router;
