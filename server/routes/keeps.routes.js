const express = require('express');
const { requireUser } = require('../auth');
const { getDb } = require('../db');
const { nowIso } = require('../time');
const chatService = require('../chat-service');
const letters = require('../letters');
const { scheduleBackup } = require('../backup');

const router = express.Router();
router.use(requireUser);

function cleanUrl(raw) {
  let parsed;
  try {
    parsed = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const href = parsed.toString();
  if (href.length > 500) return null;
  return href;
}

function wishPayload(row) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    url: row.url,
    note: row.note || '',
    createdAt: row.created_at,
  };
}

router.get('/wishes', (req, res) => {
  const rows = getDb().prepare('SELECT * FROM wishes WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.json({ wishes: rows.map(wishPayload) });
});

router.get('/wishes/of/:userId', (req, res) => {
  const userId = Number(req.params.userId);
  const user = chatService.getUserById(userId);
  if (!user || user.role !== 'user') return res.status(404).json({ error: 'Pessoa não encontrada.' });
  if (userId !== req.user.id && chatService.isBlockedEitherWay(req.user.id, userId)) {
    return res.status(404).json({ error: 'Pessoa não encontrada.' });
  }
  const rows = getDb().prepare('SELECT * FROM wishes WHERE user_id = ? ORDER BY id DESC').all(userId);
  res.json({
    user: { id: user.id, displayName: user.display_name, username: user.username },
    wishes: rows.map(wishPayload),
  });
});

router.post('/wishes', (req, res) => {
  try {
    const title = String(req.body.title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const url = cleanUrl(req.body.url);
    const note = String(req.body.note || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (title.length < 2) return res.status(400).json({ error: 'Dê um nome ao desejo.' });
    if (!url) return res.status(400).json({ error: 'Cole um link que comece com http ou https.' });
    const count = getDb().prepare('SELECT COUNT(*) AS n FROM wishes WHERE user_id = ?').get(req.user.id).n;
    if (count >= 40) return res.status(400).json({ error: 'A lista de desejos já está cheia.' });
    const info = getDb()
      .prepare('INSERT INTO wishes (user_id, title, url, note, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(req.user.id, title, url, note, nowIso());
    scheduleBackup('desejo');
    const row = getDb().prepare('SELECT * FROM wishes WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ wish: wishPayload(row) });
  } catch (err) {
    console.error('[wishes] create', err);
    res.status(500).json({ error: 'Não foi possível salvar o desejo.' });
  }
});

router.delete('/wishes/:id', (req, res) => {
  const id = Number(req.params.id);
  const row = getDb().prepare('SELECT * FROM wishes WHERE id = ? AND user_id = ?').get(id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Desejo não encontrado.' });
  getDb().prepare('DELETE FROM wishes WHERE id = ?').run(id);
  res.json({ ok: true });
});

router.post('/wishes/:id/share', (req, res) => {
  try {
    const wish = getDb().prepare('SELECT * FROM wishes WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!wish) return res.status(404).json({ error: 'Desejo não encontrado.' });
    const chatId = Number(req.body.chatId);
    if (!chatService.isMember(chatId, req.user.id)) return res.status(404).json({ error: 'Conversa não encontrada.' });
    const message = chatService.insertMessage({
      chatId,
      senderId: req.user.id,
      type: 'wish',
      content: JSON.stringify({ title: wish.title, url: wish.url, note: wish.note || '' }),
    });
    const io = req.app.get('io');
    if (io && typeof req.app.get('broadcastMessage') === 'function') req.app.get('broadcastMessage')(message);
    scheduleBackup('desejo na conversa');
    res.status(201).json({ message: chatService.serializeMessage(message, req.user.id) });
  } catch (err) {
    console.error('[wishes] share', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível enviar o desejo.' });
  }
});

router.get('/letters/pending', (req, res) => {
  res.json({ letters: letters.pendingFor(req.user.id) });
});

router.get('/letters/mailbox', (req, res) => {
  try {
    res.json({ letters: letters.mailboxFor(req.user.id) });
  } catch (err) {
    console.error('[letters] mailbox', err);
    res.status(500).json({ error: 'Não foi possível abrir o correio.' });
  }
});

router.get('/letters/gallery', (req, res) => {
  try {
    res.json({ letters: letters.galleryFor(req.user.id) });
  } catch (err) {
    console.error('[letters] gallery', err);
    res.status(500).json({ error: 'Não foi possível abrir a galeria de cartas.' });
  }
});

router.post('/letters/finish', (req, res) => {
  try {
    const chatId = Number(req.body.chatId);
    const result = letters.finishLetter(chatId, req.user.id, {
      auto: Boolean(req.body.auto),
      extras: req.body.extras,
    });
    const io = req.app.get('io');
    result.replies.forEach((message) => {
      if (io && typeof req.app.get('broadcastMessage') === 'function') req.app.get('broadcastMessage')(message);
    });
    if (result.letter && io) {
      io.to(`user:${result.letter.recipient.id}`).emit('letter:new', { letter: result.letter });
    }
    scheduleBackup('carta');
    res.status(201).json({
      letter: result.letter,
      messages: result.replies.map((message) => chatService.serializeMessage(message, req.user.id)),
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível enviar a carta.' });
  }
});

router.get('/letters/session', (req, res) => {
  try {
    res.json(letters.sessionState(req.user.id));
  } catch (err) {
    console.error('[letters] session', err);
    res.status(500).json({ error: 'Não foi possível carregar as pessoas da carta.' });
  }
});

router.post('/letters/:id/favorite', (req, res) => {
  try {
    const letter = letters.setFavorite(req.user.id, Number(req.params.id), Boolean(req.body && req.body.favorite));
    res.json({ letter });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível favoritar a carta.' });
  }
});

router.post('/letters/:id/gallery', (req, res) => {
  try {
    const letter = letters.setGallery(req.user.id, Number(req.params.id), req.body && req.body.saved !== false);
    scheduleBackup('carta na galeria');
    res.json({ letter });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível salvar a carta na galeria.' });
  }
});

router.post('/letters/:id/open', (req, res) => {
  try {
    res.json({ letter: letters.openLetter(req.user.id, Number(req.params.id)) });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível abrir a carta.' });
  }
});

router.post('/letters/hello', (req, res) => {
  try {
    const chatId = Number(req.body.chatId);
    if (!chatService.isMember(chatId, req.user.id) || !letters.isLetterChat(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const replies = letters.ensureWelcome(chatId, req.user.id);
    const io = req.app.get('io');
    replies.forEach((message) => {
      if (io && typeof req.app.get('broadcastMessage') === 'function') req.app.get('broadcastMessage')(message);
    });
    res.json({ messages: replies.map((message) => chatService.serializeMessage(message, req.user.id)) });
  } catch (err) {
    console.error('[letters] hello', err);
    res.status(500).json({ error: 'Não foi possível falar com o Cartas.' });
  }
});

router.get('/blocks', (req, res) => {
  res.json({ users: chatService.listBlocked(req.user.id) });
});

router.post('/blocks', (req, res) => {
  try {
    const userId = Number(req.body.userId);
    const blocked = chatService.setBlocked(req.user.id, userId, Boolean(req.body.blocked));
    scheduleBackup('bloqueio de contato');
    res.json({ blocked });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível atualizar o bloqueio.' });
  }
});

module.exports = router;
