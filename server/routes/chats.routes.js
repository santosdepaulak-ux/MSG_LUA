const express = require('express');
const { requireUser } = require('../auth');
const chatService = require('../chat-service');
const { rateLimit } = require('../security');
const { notifyAdmins } = require('../push');

const router = express.Router();
router.use(requireUser);
const restoreLimit = rateLimit({ windowMs: 60 * 1000, max: 6, prefix: 'restore' });

router.get('/', (req, res) => {
  try {
    const chatsSealed = chatService.chatsSealed(req.user.id);
    res.json({
      chats: chatsSealed ? [] : chatService.listChatsForUser(req.user.id),
      chatsSealed,
      restoreRequested: Boolean(chatsSealed && chatService.restoreRequestedAt(req.user.id)),
    });
  } catch (err) {
    console.error('[chats] list', err);
    res.status(500).json({ error: 'Não foi possível carregar as conversas.' });
  }
});

router.post('/restore-request', restoreLimit, async (req, res) => {
  try {
    const result = chatService.requestChatRestore(req.user.id);
    if (!result.already) {
      const body = `O @${result.username} perdeu as conversas, restaurar?`;
      await notifyAdmins({ title: 'Lua', body, url: '/admin' });
      const io = req.app.get('io');
      if (io) {
        const admins = require('../db').getDb().prepare("SELECT id FROM users WHERE role = 'admin'").all();
        admins.forEach((admin) => {
          io.to(`user:${admin.id}`).emit('restore:requested', {
            userId: req.user.id,
            username: result.username,
            body,
          });
        });
      }
    }
    res.json({ ok: true, restoreRequested: true });
  } catch (err) {
    console.error('[chats] restore request', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível avisar o administrador.' });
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
    const letters = require('../letters');
    if (letters.isLetterChat(chat.id, req.user.id)) {
      const replies = letters.ensureWelcome(chat.id, req.user.id);
      const io = req.app.get('io');
      replies.forEach((message) => {
        if (io && typeof req.app.get('broadcastMessage') === 'function') req.app.get('broadcastMessage')(message);
      });
    }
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

router.get('/meta/wallpapers', (_req, res) => {
  res.json({ wallpapers: require('../wallpapers').WALLPAPERS });
});

router.post('/:id/clear', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    chatService.clearChatForUser(chatId, req.user.id);
    const chats = chatService.listChatsForUser(req.user.id);
    res.json({ chat: chats.find((item) => item.id === chatId) || null });
  } catch (err) {
    console.error('[chats] clear', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível limpar a conversa.' });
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
    const duration = req.body.duration || (req.body.muted ? 'always' : 'off');
    const result = chatService.setMuted(chatId, req.user.id, Boolean(req.body.muted), duration);
    res.json(result);
  } catch (err) {
    console.error('[chats] mute', err);
    res.status(500).json({ error: 'Não foi possível atualizar o silêncio.' });
  }
});

router.post('/:id/wallpaper', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const { isWallpaper } = require('../wallpapers');
    const wallpaper = String(req.body.wallpaper || 'none');
    if (!isWallpaper(wallpaper)) {
      return res.status(400).json({ error: 'Papel de parede inválido.' });
    }
    res.json({ wallpaper: chatService.setWallpaper(chatId, req.user.id, wallpaper) });
  } catch (err) {
    console.error('[chats] wallpaper', err);
    res.status(500).json({ error: 'Não foi possível salvar o fundo.' });
  }
});

router.post('/:id/disappear', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    const chat = chatService.getChat(chatId);
    if (!chat || !chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    if (chat.type === 'group' && chat.owner_id !== req.user.id) {
      return res.status(403).json({ error: 'Só o dono do grupo altera mensagens temporárias.' });
    }
    const disappearSeconds = chatService.setDisappearSeconds(chatId, req.body.seconds);
    const io = req.app.get('io');
    if (io) io.to(`chat:${chatId}`).emit('chat:updated', { chatId, disappearSeconds });
    res.json({ disappearSeconds });
  } catch (err) {
    console.error('[chats] disappear', err);
    res.status(500).json({ error: 'Não foi possível alterar as mensagens temporárias.' });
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

router.post('/:id/archive', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const archived = chatService.setArchived(chatId, req.user.id, Boolean(req.body && req.body.archived));
    res.json({ archived });
  } catch (err) {
    console.error('[chats] archive', err);
    res.status(500).json({ error: 'Não foi possível arquivar a conversa.' });
  }
});

router.post('/:id/folder', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const folder = chatService.setFolder(chatId, req.user.id, req.body && req.body.folder);
    res.json({ folder });
  } catch (err) {
    console.error('[chats] folder', err);
    res.status(500).json({ error: 'Não foi possível salvar a pasta.' });
  }
});

router.post('/:id/theme', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const chatTheme = chatService.setChatTheme(chatId, req.user.id, req.body && req.body.theme);
    res.json({ chatTheme });
  } catch (err) {
    console.error('[chats] theme', err);
    res.status(500).json({ error: 'Não foi possível salvar o tema da conversa.' });
  }
});

router.post('/:id/pin', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const raw = req.body ? req.body.messageId : null;
    const messageId = raw == null || raw === '' ? null : Number(raw);
    if (messageId != null && (!Number.isInteger(messageId) || messageId < 1)) {
      return res.status(400).json({ error: 'Mensagem inválida.' });
    }
    const chat = chatService.setPinnedMessage(chatId, req.user.id, messageId);
    const pinned = chatService.pinnedPayload(chat, req.user.id);
    const io = req.app.get('io');
    if (io) {
      io.to(`chat:${chatId}`).emit('chat:pinned', { chatId, pinned });
      io.to(`chat:${chatId}`).emit('chat:updated', { chatId });
    }
    res.json({ pinned });
  } catch (err) {
    console.error('[chats] pin', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível fixar a mensagem.' });
  }
});

router.post('/:id/pin-chat', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const pinned = chatService.setChatPinned(chatId, req.user.id, Boolean(req.body && req.body.pinned));
    res.json({ pinned });
  } catch (err) {
    console.error('[chats] pin-chat', err);
    res.status(500).json({ error: 'Não foi possível fixar a conversa.' });
  }
});

router.post('/:id/unread', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const unread = chatService.setMarkedUnread(chatId, req.user.id, req.body && req.body.unread !== false);
    res.json({ unread });
  } catch (err) {
    console.error('[chats] unread', err);
    res.status(500).json({ error: 'Não foi possível marcar a conversa.' });
  }
});

router.post('/:id/lock', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    const locked = chatService.setChatLocked(chatId, req.user.id, Boolean(req.body && req.body.locked));
    res.json({ locked });
  } catch (err) {
    console.error('[chats] lock', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível trancar a conversa.' });
  }
});

router.post('/:id/unlock-chat', (req, res) => {
  try {
    const chatId = Number(req.params.id);
    if (!chatService.isMember(chatId, req.user.id)) {
      return res.status(404).json({ error: 'Conversa não encontrada.' });
    }
    chatService.unlockChatWithCode(chatId, req.user.id, req.body && req.body.code);
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível abrir a conversa.' });
  }
});

module.exports = router;
