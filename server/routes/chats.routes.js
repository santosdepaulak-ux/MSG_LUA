const express = require('express');
const { requireUser } = require('../auth');
const chatService = require('../chat-service');

const router = express.Router();
router.use(requireUser);

router.get('/', (req, res) => {
  try {
    res.json({ chats: chatService.listChatsForUser(req.user.id) });
  } catch (err) {
    console.error('[chats] list', err);
    res.status(500).json({ error: 'Não foi possível carregar as conversas.' });
  }
});

router.get('/directory', (req, res) => {
  try {
    const users = chatService.listDirectoryUsers().filter((user) => user.id !== req.user.id);
    res.json({ users });
  } catch (err) {
    console.error('[chats] directory', err);
    res.status(500).json({ error: 'Não foi possível carregar os contatos.' });
  }
});

router.post('/direct', (req, res) => {
  try {
    const otherId = Number(req.body.userId);
    const chat = chatService.ensureDirectChat(req.user.id, otherId);
    const chats = chatService.listChatsForUser(req.user.id);
    res.json({ chat: chats.find((item) => item.id === chat.id) || { id: chat.id } });
  } catch (err) {
    console.error('[chats] direct', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível abrir a conversa.' });
  }
});

router.post('/group', (req, res) => {
  try {
    const chat = chatService.createGroup(req.user.id, req.body.title, req.body.memberIds);
    const chats = chatService.listChatsForUser(req.user.id);
    res.status(201).json({ chat: chats.find((item) => item.id === chat.id) });
  } catch (err) {
    console.error('[chats] group', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível criar o grupo.' });
  }
});

router.get('/:id', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const chats = chatService.listChatsForUser(req.user.id);
    const chat = chats.find((item) => item.id === chatId);
    if (!chat) return res.status(404).json({ error: 'Conversa não encontrada.' });
    res.json({ chat });
  } catch (err) {
    console.error('[chats] get', err);
    res.status(500).json({ error: 'Não foi possível abrir a conversa.' });
  }
});

router.post('/:id/mute', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const muted = chatService.setMuted(chatId, req.user.id, Boolean(req.body.muted));
    res.json({ muted });
  } catch (err) {
    console.error('[chats] mute', err);
    res.status(500).json({ error: 'Não foi possível atualizar o silêncio.' });
  }
});

router.post('/:id/members', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    const chat = chatService.getChat(chatId);
    if (!chat || !chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const added = chatService.addGroupMembers(chat, req.user.id, req.body.memberIds);
    res.json({ added, members: chatService.chatMembersPublic(chatId) });
  } catch (err) {
    console.error('[chats] add members', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível adicionar membros.' });
  }
});

router.delete('/:id/members/:userId', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    const targetId = Number(req.params.userId);
    const chat = chatService.getChat(chatId);
    if (!chat || !chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    chatService.removeGroupMember(chat, req.user.id, targetId);
    res.json({ ok: true });
  } catch (err) {
    console.error('[chats] remove member', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível atualizar o grupo.' });
  }
});

module.exports = router;
