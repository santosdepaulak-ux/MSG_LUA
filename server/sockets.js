const { loadUserFromToken } = require('./auth');
const { getDb } = require('./db');
const { nowIso } = require('./time');
const chatService = require('./chat-service');
const { scheduleBackup, backupBeforeChange } = require('./backup');
const { notifyOfflineMembers } = require('./push');

const socketsByUser = new Map();

function addSocket(userId, socketId) {
  if (!socketsByUser.has(userId)) socketsByUser.set(userId, new Set());
  socketsByUser.get(userId).add(socketId);
}

function removeSocket(userId, socketId) {
  const set = socketsByUser.get(userId);
  if (!set) return 0;
  set.delete(socketId);
  if (set.size === 0) socketsByUser.delete(userId);
  return set.size;
}

function isUserConnected(userId) {
  return socketsByUser.has(userId) && socketsByUser.get(userId).size > 0;
}

function presencePayload(user) {
  const hidden = user.last_seen_privacy === 'nobody';
  return {
    userId: user.id,
    online: hidden ? false : Boolean(user.online),
    lastSeenAt: hidden ? null : user.last_seen_at,
    lastSeenHidden: hidden,
  };
}

function attachSockets(io) {
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      const loaded = loadUserFromToken(token);
      if (!loaded || loaded.user.role !== 'user') {
        return next(new Error('unauthorized'));
      }
      if (!loaded.session.key_ok || (loaded.user.lock_hash && !loaded.session.lock_ok)) {
        return next(new Error('locked'));
      }
      socket.user = loaded.user;
      next();
    } catch (err) {
      console.error('[socket] auth', err);
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.user.id;
    try {
      addSocket(userId, socket.id);
      socket.join(`user:${userId}`);
      const chats = chatService.listChatsForUser(userId);
      chats.forEach((chat) => socket.join(`chat:${chat.id}`));

      const stamp = nowIso();
      getDb().prepare('UPDATE users SET online = 1, last_seen_at = ? WHERE id = ?').run(stamp, userId);
      const fresh = chatService.getUserById(userId);
      socket.broadcast.emit('presence:update', presencePayload(fresh));

      const undelivered = getDb()
        .prepare(
          `SELECT m.id, m.chat_id, m.sender_id
           FROM messages m
           JOIN message_receipts r ON r.message_id = m.id
           WHERE r.user_id = ? AND r.delivered_at IS NULL AND m.sender_id != ?`
        )
        .all(userId, userId);
      undelivered.forEach((row) => {
        chatService.markDelivered(row.id, userId);
        io.to(`user:${row.sender_id}`).emit('receipt:delivered', {
          chatId: row.chat_id,
          messageId: row.id,
          userId,
          deliveredAt: nowIso(),
        });
      });
    } catch (err) {
      console.error('[socket] connection', err);
    }

    socket.on('chat:join', (payload, ack) => {
      try {
        const chatId = Number(payload && payload.chatId);
        if (!chatService.isMember(chatId, userId)) {
          if (typeof ack === 'function') ack({ error: 'Conversa não encontrada.' });
          return;
        }
        socket.join(`chat:${chatId}`);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        console.error('[socket] chat:join', err);
        if (typeof ack === 'function') ack({ error: 'Não foi possível entrar na conversa.' });
      }
    });

    socket.on('typing', (payload) => {
      try {
        const chatId = Number(payload && payload.chatId);
        if (!chatService.isMember(chatId, userId)) return;
        const activity = payload.activity === 'recording' ? 'recording' : 'typing';
        socket.to(`chat:${chatId}`).emit('typing', {
          chatId,
          userId,
          displayName: socket.user.display_name,
          typing: Boolean(payload.typing),
          activity,
        });
      } catch (err) {
        console.error('[socket] typing', err);
      }
    });

    socket.on('message:send', async (payload, ack) => {
      try {
        try {
          await backupBeforeChange('mensagem');
        } catch (err) {
          console.error('[socket] backup antes da mensagem', err);
          require('./backup').recoverDiskSpace();
        }
        const chatId = Number(payload && payload.chatId);
        const content = String((payload && payload.content) || '').replace(/\r\n/g, '\n').trim();
        if (!chatService.isMember(chatId, userId)) {
          if (typeof ack === 'function') ack({ error: 'Conversa não encontrada.' });
          return;
        }
        if (!content || content.length > 4000) {
          if (typeof ack === 'function') ack({ error: 'Escreva uma mensagem de até 4000 caracteres.' });
          return;
        }
        let message;
        try {
          message = chatService.insertMessage({
            chatId,
            senderId: userId,
            type: 'text',
            content,
            replyToId: payload && payload.replyToId,
          });
        } catch (err) {
          console.error('[socket] gravar mensagem', err);
          require('./backup').recoverDiskSpace();
          message = chatService.insertMessage({
            chatId,
            senderId: userId,
            type: 'text',
            content,
            replyToId: payload && payload.replyToId,
          });
        }
        scheduleBackup('mensagem');
        broadcastMessage(io, message);
        const serialized = chatService.serializeMessage(message, userId);
        if (typeof ack === 'function') ack({ message: serialized });
        void enrichLinkPreview(io, message);
        const letters = require('./letters');
        if (letters.isLetterChat(chatId, userId)) {
          const result = letters.handleUserText(chatId, userId, content);
          result.replies.forEach((reply) => broadcastMessage(io, reply));
          if (result.letter) {
            io.to(`user:${result.letter.recipient.id}`).emit('letter:new', { letter: result.letter });
          }
        }
      } catch (err) {
        console.error('[socket] message:send', err);
        if (typeof ack === 'function') ack({ error: 'Não foi possível enviar a mensagem.' });
      }
    });

    socket.on('chat:read', (payload, ack) => {
      try {
        const chatId = Number(payload && payload.chatId);
        if (!chatService.isMember(chatId, userId)) {
          if (typeof ack === 'function') ack({ error: 'Conversa não encontrada.' });
          return;
        }
        const result = chatService.markChatRead(chatId, userId);
        io.to(`chat:${chatId}`).emit('receipt:read', {
          chatId,
          readerId: userId,
          messageIds: result.messageIds,
          seenAt: result.stamp,
        });
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        console.error('[socket] chat:read', err);
        if (typeof ack === 'function') ack({ error: 'Não foi possível marcar como lida.' });
      }
    });

    socket.on('chat:screenshot', (payload) => {
      try {
        const chatId = Number(payload && payload.chatId);
        if (!chatService.isMember(chatId, userId)) return;
        const chat = chatService.getChat(chatId);
        if (!chat || chat.type !== 'direct') return;
        const recent = getDb()
          .prepare(
            `SELECT id FROM messages
             WHERE chat_id = ? AND sender_id = ? AND type = 'notice'
             ORDER BY id DESC LIMIT 1`
          )
          .get(chatId, userId);
        if (recent) {
          const last = getDb().prepare('SELECT created_at FROM messages WHERE id = ?').get(recent.id);
          if (last && Date.now() - new Date(last.created_at).getTime() < 8000) return;
        }
        const message = chatService.insertMessage({
          chatId,
          senderId: userId,
          type: 'notice',
          content: `${socket.user.display_name} pode ter tirado um print. O navegador só percebe isso em alguns aparelhos.`,
        });
        broadcastMessage(io, message);
      } catch (err) {
        console.error('[socket] screenshot', err);
      }
    });

    socket.on('call:signal', (payload) => {
      try {
        const chatId = Number(payload && payload.chatId);
        const chat = chatService.getChat(chatId);
        if (!chat || chat.type !== 'direct' || !chatService.isMember(chatId, userId)) return;
        const kind = String((payload && payload.kind) || '');
        if (!['invite', 'accept', 'reject', 'offer', 'answer', 'ice', 'hangup'].includes(kind)) return;
        const members = chatService.memberIds(chatId).filter((id) => id !== userId);
        members.forEach((memberId) => {
          io.to(`user:${memberId}`).emit('call:signal', {
            chatId,
            fromId: userId,
            fromName: socket.user.display_name,
            kind,
            sdp: payload.sdp || null,
            candidate: payload.candidate || null,
          });
        });
        if (kind === 'hangup' || kind === 'reject') {
          const lastCall = getDb()
            .prepare(
              `SELECT created_at FROM messages
               WHERE chat_id = ? AND type = 'call'
               ORDER BY id DESC LIMIT 1`
            )
            .get(chatId);
          if (lastCall && Date.now() - new Date(lastCall.created_at).getTime() < 4000) return;
          const seconds = Math.max(0, Math.min(60 * 60 * 4, Number(payload.seconds) || 0));
          const label = kind === 'reject'
            ? 'Chamada de voz recusada'
            : seconds > 0
              ? `Chamada de voz · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
              : 'Chamada de voz encerrada';
          const message = chatService.insertMessage({
            chatId,
            senderId: userId,
            type: 'call',
            content: label,
          });
          broadcastMessage(io, message);
        }
      } catch (err) {
        console.error('[socket] call', err);
      }
    });

    socket.on('disconnect', () => {
      try {
        const remaining = removeSocket(userId, socket.id);
        if (remaining === 0) {
          const stamp = nowIso();
          getDb().prepare('UPDATE users SET online = 0, last_seen_at = ? WHERE id = ?').run(stamp, userId);
          const fresh = chatService.getUserById(userId);
          socket.broadcast.emit('presence:update', presencePayload(fresh));
        }
      } catch (err) {
        console.error('[socket] disconnect', err);
      }
    });
  });
}

function broadcastMessage(io, message) {
  const members = chatService.memberIds(message.chat_id);
  members.forEach((memberId) => {
    if (memberId !== message.sender_id) chatService.unarchiveChat(message.chat_id, memberId);
    const payload = chatService.serializeMessage(message, memberId);
    io.to(`user:${memberId}`).emit('message:new', payload);
    if (memberId !== message.sender_id && isUserConnected(memberId)) {
      chatService.markDelivered(message.id, memberId);
      io.to(`user:${message.sender_id}`).emit('receipt:delivered', {
        chatId: message.chat_id,
        messageId: message.id,
        userId: memberId,
        deliveredAt: nowIso(),
      });
    }
  });
  io.to(`chat:${message.chat_id}`).emit('chat:updated', { chatId: message.chat_id });
  notifyOfflineMembers(message).catch((err) => console.error('[push] notify', err));
}

async function enrichLinkPreview(io, message) {
  if (!message || message.type !== 'text' || !message.content) return;
  try {
    const { buildPreview } = require('./link-preview');
    const preview = await buildPreview(message.content);
    if (!preview) return;
    const updated = chatService.setLinkPreview(message.id, preview);
    const members = chatService.memberIds(updated.chat_id);
    members.forEach((memberId) => {
      io.to(`user:${memberId}`).emit('message:updated', chatService.serializeMessage(updated, memberId));
    });
  } catch (err) {
    console.error('[socket] link preview', err.message);
  }
}

function purgeAndBroadcastExpired(io) {
  try {
    const expired = chatService.purgeExpiredMessages();
    expired.forEach((row) => {
      io.to(`chat:${row.chatId}`).emit('message:expired', {
        chatId: row.chatId,
        messageId: row.messageId,
      });
      io.to(`chat:${row.chatId}`).emit('chat:updated', { chatId: row.chatId });
    });
  } catch (err) {
    console.error('[socket] purge expired', err);
  }
}

module.exports = {
  attachSockets,
  broadcastMessage,
  isUserConnected,
  enrichLinkPreview,
  purgeAndBroadcastExpired,
};
