const { getDb, withTransaction } = require('./db');
const { nowIso } = require('./time');
const { publicUser, verifyPassword } = require('./auth');
const { seal, reveal, openMessage } = require('./secret-box');

function chatsSealed(userId) {
  const row = getDb().prepare('SELECT chats_sealed FROM users WHERE id = ?').get(userId);
  return Boolean(row && row.chats_sealed);
}

function clearedBefore(chatId, userId) {
  const row = getDb()
    .prepare('SELECT cleared_before_id FROM chat_members WHERE chat_id = ? AND user_id = ?')
    .get(chatId, userId);
  return Number(row && row.cleared_before_id) || 0;
}

function visibleFor(chatId, userId) {
  if (chatsSealed(userId)) return { sql: '0', params: [] };
  return {
    sql: `messages.id > ? AND NOT EXISTS (
      SELECT 1 FROM message_hidden h WHERE h.message_id = messages.id AND h.user_id = ?
    )`,
    params: [clearedBefore(chatId, userId), userId],
  };
}

function getUserById(id) {
  return getDb().prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function listDirectoryUsers() {
  return getDb()
    .prepare(
      `SELECT id, username, display_name, avatar_path, role, online, last_seen_at, created_at, last_seen_privacy, status_text
       FROM users
       WHERE (role = 'user' OR username = 'cartas') AND blocked = 0
       ORDER BY CASE WHEN username = 'cartas' THEN 0 ELSE 1 END, display_name COLLATE NOCASE, username COLLATE NOCASE`
    )
    .all()
    .map((row) => {
      const user = publicUser(row);
      if (user.lastSeenHidden) {
        user.online = false;
        user.lastSeenAt = null;
      }
      return user;
    });
}

function isMember(chatId, userId) {
  return Boolean(
    getDb()
      .prepare('SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?')
      .get(chatId, userId)
  );
}

function getChat(chatId) {
  return getDb().prepare('SELECT * FROM chats WHERE id = ?').get(chatId);
}

function memberIds(chatId) {
  return getDb()
    .prepare('SELECT user_id FROM chat_members WHERE chat_id = ?')
    .all(chatId)
    .map((row) => row.user_id);
}

function chatMembersPublic(chatId) {
  return getDb()
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.avatar_path, u.role, u.online, u.last_seen_at, u.created_at, u.status_text, u.last_seen_privacy
       FROM chat_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.chat_id = ? AND (u.role = 'user' OR u.role = 'bot')
       ORDER BY u.display_name COLLATE NOCASE`
    )
    .all(chatId)
    .map((row) => publicUser(row));
}

function directKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function ensureDirectChat(userId, otherId) {
  const db = getDb();
  const other = getUserById(otherId);
  if (!other || (other.role !== 'user' && other.username !== 'cartas') || other.blocked) {
    const err = new Error('Usuário não encontrado.');
    err.status = 404;
    throw err;
  }
  if (userId === otherId) {
    const err = new Error('Não é possível conversar consigo mesmo.');
    err.status = 400;
    throw err;
  }
  if (other.username !== 'cartas' && isBlockedEitherWay(userId, otherId)) {
    const err = new Error('Esta conversa está bloqueada.');
    err.status = 403;
    throw err;
  }
  const key = directKey(userId, otherId);
  const existing = db.prepare('SELECT * FROM chats WHERE direct_key = ?').get(key);
  if (existing) {
    const membership = db
      .prepare('SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?')
      .get(existing.id, userId);
    if (!membership) {
      withTransaction(() => {
        db.prepare(
          'INSERT OR IGNORE INTO chat_members (chat_id, user_id, muted_until, last_read_at) VALUES (?, ?, NULL, NULL)'
        ).run(existing.id, userId);
      });
    }
    return existing;
  }
  return withTransaction(() => {
    const created = nowIso();
    const info = db
      .prepare(
        `INSERT INTO chats (type, title, owner_id, direct_key, created_at)
         VALUES ('direct', NULL, NULL, ?, ?)`
      )
      .run(key, created);
    const chatId = info.lastInsertRowid;
    const insertMember = db.prepare(
      'INSERT INTO chat_members (chat_id, user_id, muted_until, last_read_at) VALUES (?, ?, NULL, NULL)'
    );
    insertMember.run(chatId, userId);
    insertMember.run(chatId, otherId);
    return db.prepare('SELECT * FROM chats WHERE id = ?').get(chatId);
  });
}

function createGroup(ownerId, title, memberIdsInput) {
  const name = String(title || '').trim();
  if (name.length < 1 || name.length > 80) {
    const err = new Error('Informe um nome de grupo com até 80 caracteres.');
    err.status = 400;
    throw err;
  }
  const unique = [...new Set((memberIdsInput || []).map(Number).filter((id) => Number.isInteger(id) && id !== ownerId))];
  const db = getDb();
  const valid = unique.filter((id) => {
    const user = getUserById(id);
    return user && user.role === 'user' && !user.blocked;
  });
  if (valid.length < 1) {
    const err = new Error('Escolha pelo menos uma pessoa para o grupo.');
    err.status = 400;
    throw err;
  }
  return withTransaction(() => {
    const created = nowIso();
    const info = db
      .prepare(
        `INSERT INTO chats (type, title, owner_id, direct_key, created_at)
         VALUES ('group', ?, ?, NULL, ?)`
      )
      .run(name, ownerId, created);
    const chatId = info.lastInsertRowid;
    const insertMember = db.prepare(
      'INSERT INTO chat_members (chat_id, user_id, muted_until, last_read_at) VALUES (?, ?, NULL, ?)'
    );
    insertMember.run(chatId, ownerId, created);
    valid.forEach((id) => insertMember.run(chatId, id, null));
    return db.prepare('SELECT * FROM chats WHERE id = ?').get(chatId);
  });
}

function previewFor(message, viewerId) {
  if (!message) return '';
  message = openMessage(message);
  if (message.deleted_for_all) return 'Mensagem apagada';
  if (message.type === 'image') return 'Foto';
  if (message.type === 'audio') return 'Áudio';
  if (message.type === 'single_view_photo') return 'Foto de visualização única';
  if (message.type === 'sticker') return 'Figurinha';
  if (message.type === 'video') return 'Vídeo';
  if (message.type === 'location') return 'Localização';
  if (message.type === 'file') {
    try {
      const data = JSON.parse(message.content || '{}');
      return data.name ? `Arquivo · ${data.name}` : 'Arquivo';
    } catch {
      return 'Arquivo';
    }
  }
  if (message.type === 'wish') {
    try {
      const data = JSON.parse(message.content || '{}');
      return data.title ? `Desejo · ${data.title}` : 'Desejo';
    } catch {
      return 'Desejo';
    }
  }
  if (message.type === 'call') return message.content || 'Chamada de voz';
  if (message.type === 'notice') return message.content || 'Aviso';
  return message.content || '';
}

function unreadCount(chatId, userId, lastReadAt) {
  const db = getDb();
  if (chatsSealed(userId)) return 0;
  const cleared = clearedBefore(chatId, userId);
  if (!lastReadAt) {
    return db
      .prepare(
        `SELECT COUNT(*) AS n FROM messages m
         WHERE m.chat_id = ? AND m.sender_id != ? AND m.id > ?
           AND NOT EXISTS (
             SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?
           )`
      )
      .get(chatId, userId, cleared, userId).n;
  }
  return db
    .prepare(
      `SELECT COUNT(*) AS n FROM messages m
       WHERE m.chat_id = ? AND m.sender_id != ? AND m.created_at > ? AND m.id > ?
         AND NOT EXISTS (
           SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?
         )`
    )
    .get(chatId, userId, lastReadAt, cleared, userId).n;
}

function ensureLetterChat(userId) {
  const user = getUserById(userId);
  if (!user || user.role !== 'user') return null;
  const bot = getDb().prepare("SELECT id FROM users WHERE username = 'cartas'").get();
  if (!bot) return null;
  return ensureDirectChat(userId, bot.id);
}

function ensureLetterChatsForEveryone() {
  const bot = getDb().prepare("SELECT id FROM users WHERE username = 'cartas'").get();
  if (!bot) return;
  getDb()
    .prepare("SELECT id FROM users WHERE role = 'user'")
    .all()
    .forEach((user) => {
      try {
        ensureDirectChat(user.id, bot.id);
      } catch (err) {
        console.error('[cartas] não foi possível abrir a conversa', user.id, err.message);
      }
    });
}

function listChatsForUser(userId) {
  ensureLetterChat(userId);
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*, m.muted_until, m.last_read_at, m.wallpaper, m.archived, m.folder, m.chat_theme, m.pinned AS chat_pinned, m.marked_unread, m.locked
       FROM chat_members m
       JOIN chats c ON c.id = m.chat_id
       WHERE m.user_id = ?
       ORDER BY c.id DESC`
    )
    .all(userId);

  const chats = rows.map((chat) => {
    const visible = visibleFor(chat.id, userId);
    const last = openMessage(db
      .prepare(
        `SELECT * FROM messages
         WHERE chat_id = ?
           AND ${visible.sql}
         ORDER BY id DESC LIMIT 1`
      )
      .get(chat.id, ...visible.params));

    let title = chat.title;
    let avatarPath = null;
    let peer = null;
    let onlineCount = 0;
    const members = chatMembersPublic(chat.id);
    onlineCount = members.filter((member) => member.online).length;

    if (chat.type === 'direct') {
      peer = members.find((member) => member.id !== userId) || null;
      title = peer ? peer.displayName : 'Conversa';
      avatarPath = peer ? peer.avatarPath : null;
    }

    const muted = Boolean(chat.muted_until && chat.muted_until > nowIso());
    return {
      id: chat.id,
      type: chat.type,
      title,
      ownerId: chat.owner_id,
      avatarPath,
      peer,
      members,
      memberCount: members.length,
      onlineCount,
      muted,
      mutedUntil: muted ? chat.muted_until : null,
      wallpaper: chat.wallpaper || 'none',
      archived: Boolean(chat.archived),
      folder: chat.folder || '',
      chatTheme: chat.chat_theme === 'light' || chat.chat_theme === 'dark' ? chat.chat_theme : 'inherit',
      disappearSeconds: Number(chat.disappear_seconds) || 0,
      pinned: pinnedPayload(chat, userId),
      chatPinned: Boolean(chat.chat_pinned),
      locked: Boolean(chat.locked),
      unread: Math.max(unreadCount(chat.id, userId, chat.last_read_at), chat.marked_unread ? 1 : 0),
      lastMessage: last
        ? {
            id: last.id,
            type: last.type,
            preview: chat.locked ? 'Conversa trancada' : previewFor(last, userId),
            senderId: last.sender_id,
            createdAt: last.created_at,
            deletedForAll: Boolean(last.deleted_for_all),
          }
        : null,
      updatedAt: last ? last.created_at : chat.created_at,
    };
  });

  chats.forEach((chat) => {
    if (chat.peer && chat.peer.lastSeenHidden && chat.peer.id !== userId) {
      chat.peer.online = false;
      chat.peer.lastSeenAt = null;
    }
  });
  chats.sort((a, b) => {
    const pinned = Number(b.chatPinned) - Number(a.chatPinned);
    if (pinned) return pinned;
    const cartas = Number(b.peer && b.peer.username === 'cartas') - Number(a.peer && a.peer.username === 'cartas');
    if (cartas) return cartas;
    return String(b.updatedAt).localeCompare(String(a.updatedAt));
  });
  return chats;
}

function serializeMessage(message, viewerId) {
  message = openMessage(message);
  const db = getDb();
  const sender = getUserById(message.sender_id);
  const hidden = db
    .prepare('SELECT 1 FROM message_hidden WHERE message_id = ? AND user_id = ?')
    .get(message.id, viewerId);
  const receipts = db
    .prepare(
      `SELECT r.user_id, r.delivered_at, r.seen_at, u.display_name, u.username
       FROM message_receipts r
       JOIN users u ON u.id = r.user_id
       WHERE r.message_id = ?`
    )
    .all(message.id);

  const others = receipts.filter((r) => r.user_id !== message.sender_id);
  let status = 'sent';
  if (others.length && others.every((r) => r.seen_at)) status = 'seen';
  else if (others.length && others.every((r) => r.delivered_at)) status = 'delivered';
  else if (others.some((r) => r.delivered_at)) status = 'delivered';
  if (status === 'seen' && !receiptsEnabled(viewerId)) status = 'delivered';

  let singleView = null;
  if (message.type === 'single_view_photo') {
    const media = db.prepare('SELECT * FROM single_view_media WHERE message_id = ?').get(message.id);
    const seenBy = media ? safeJson(media.seen_by) : [];
    const mine = seenBy.find((entry) => entry.user_id === viewerId);
    singleView = {
      id: media ? media.id : null,
      openedByMe: Boolean(mine),
      seenBy,
      available: Boolean(media) && message.sender_id !== viewerId && !mine && !message.deleted_for_all,
    };
  }

  const deletedForAll = Boolean(message.deleted_for_all);
  let linkPreview = null;
  if (!deletedForAll && message.link_preview) {
    try {
      linkPreview = JSON.parse(message.link_preview);
    } catch {
      linkPreview = null;
    }
  }
  return {
    id: message.id,
    chatId: message.chat_id,
    senderId: message.sender_id,
    sender: sender
      ? { id: sender.id, username: sender.username, displayName: sender.display_name, avatarPath: sender.avatar_path }
      : null,
    type: message.type,
    content: deletedForAll ? null : message.content,
    attachmentPath: deletedForAll ? null : message.attachment_path,
    durationMs: message.duration_ms,
    createdAt: message.created_at,
    editedAt: deletedForAll ? null : message.edited_at || null,
    expiresAt: deletedForAll ? null : message.expires_at || null,
    linkPreview,
    deletedForAll,
    forwarded: Boolean(message.forwarded),
    replyTo: replyPreview(message.reply_to_id, viewerId),
    hiddenForMe: Boolean(hidden),
    status: message.sender_id === viewerId ? status : undefined,
    receipts: receipts.map((r) => ({
      userId: r.user_id,
      displayName: r.display_name,
      username: r.username,
      deliveredAt: r.delivered_at,
      seenAt: r.seen_at,
    })),
    singleView,
    transcript: deletedForAll ? null : message.transcript || null,
    reactions: deletedForAll ? [] : reactionsFor(message.id, viewerId),
    albumId: deletedForAll ? null : message.album_id || null,
    starred: Boolean(
      db.prepare('SELECT 1 FROM starred_messages WHERE user_id = ? AND message_id = ?').get(viewerId, message.id)
    ),
  };
}

function cleanReactionEmoji(value) {
  const emoji = String(value || '').trim();
  if (!emoji || emoji.length > 24) return null;
  if (/[<>&"'`\\\u0000-\u001f]/.test(emoji)) return null;
  if (!/\p{Extended_Pictographic}/u.test(emoji)) return null;
  return emoji;
}

function reactionsFor(messageId, viewerId) {
  const rows = getDb()
    .prepare(
      `SELECT r.emoji, r.user_id, u.display_name
       FROM message_reactions r
       JOIN users u ON u.id = r.user_id
       WHERE r.message_id = ?
       ORDER BY r.created_at ASC, r.user_id ASC`
    )
    .all(messageId);
  const groups = [];
  const index = new Map();
  rows.forEach((row) => {
    let group = index.get(row.emoji);
    if (!group) {
      group = { emoji: row.emoji, count: 0, mine: false, people: [] };
      index.set(row.emoji, group);
      groups.push(group);
    }
    group.count += 1;
    group.people.push(row.display_name);
    if (row.user_id === viewerId) group.mine = true;
  });
  return groups;
}

function setReaction(messageId, userId, rawEmoji) {
  const emoji = cleanReactionEmoji(rawEmoji);
  if (!emoji) {
    const err = new Error('Escolha um emoji para reagir.');
    err.status = 400;
    throw err;
  }
  const db = getDb();
  const message = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
  if (!message || !isMember(message.chat_id, userId)) {
    const err = new Error('Mensagem não encontrada.');
    err.status = 404;
    throw err;
  }
  if (message.deleted_for_all) {
    const err = new Error('Não é possível reagir a uma mensagem apagada.');
    err.status = 400;
    throw err;
  }
  const existing = db
    .prepare('SELECT emoji FROM message_reactions WHERE message_id = ? AND user_id = ?')
    .get(messageId, userId);
  if (existing && existing.emoji === emoji) {
    db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?').run(messageId, userId);
  } else {
    db.prepare(
      `INSERT INTO message_reactions (message_id, user_id, emoji, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(message_id, user_id) DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at`
    ).run(messageId, userId, emoji, nowIso());
  }
  return message;
}

function pinnedPayload(chat, viewerId) {
  if (!chat || !chat.pinned_message_id) return null;
  const message = getDb()
    .prepare('SELECT * FROM messages WHERE id = ? AND chat_id = ?')
    .get(chat.pinned_message_id, chat.id);
  if (!message || message.deleted_for_all) return null;
  const sender = getUserById(message.sender_id);
  return {
    id: message.id,
    preview: previewFor(message, viewerId),
    senderName: sender ? sender.display_name : 'Mensagem',
  };
}

function setPinnedMessage(chatId, userId, messageId) {
  if (!isMember(chatId, userId)) {
    const err = new Error('Conversa não encontrada.');
    err.status = 404;
    throw err;
  }
  const db = getDb();
  if (messageId == null || messageId === '') {
    db.prepare('UPDATE chats SET pinned_message_id = NULL WHERE id = ?').run(chatId);
    return getChat(chatId);
  }
  const id = Number(messageId);
  const message = db.prepare('SELECT * FROM messages WHERE id = ? AND chat_id = ?').get(id, chatId);
  if (!message || message.deleted_for_all) {
    const err = new Error('Mensagem não encontrada.');
    err.status = 404;
    throw err;
  }
  db.prepare('UPDATE chats SET pinned_message_id = ? WHERE id = ?').run(id, chatId);
  return getChat(chatId);
}

function safeJson(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function purgeExpiredMessages(chatId) {
  const db = getDb();
  const stamp = nowIso();
  const rows = chatId
    ? db
      .prepare(
        `SELECT * FROM messages
         WHERE chat_id = ?
           AND expires_at IS NOT NULL
           AND expires_at <= ?
           AND deleted_for_all = 0`
      )
      .all(chatId, stamp)
    : db
      .prepare(
        `SELECT * FROM messages
         WHERE expires_at IS NOT NULL
           AND expires_at <= ?
           AND deleted_for_all = 0`
      )
      .all(stamp);
  rows.map((row) => openMessage(row)).forEach((row) => {
    try {
      deleteForAll(row, row.sender_id);
    } catch (err) {
      console.error('[chat] expire', err.message);
    }
  });
  return rows.map((row) => ({ chatId: row.chat_id, messageId: row.id }));
}

function listMessages(chatId, viewerId, beforeId, limit = 80) {
  purgeExpiredMessages(chatId);
  const db = getDb();
  const take = Math.min(Math.max(Number(limit) || 80, 1), 150);
  const visible = visibleFor(chatId, viewerId);
  let rows;
  if (beforeId) {
    rows = db
      .prepare(
        `SELECT * FROM messages
         WHERE chat_id = ? AND id < ?
           AND ${visible.sql}
         ORDER BY id DESC LIMIT ?`
      )
      .all(chatId, beforeId, ...visible.params, take);
  } else {
    rows = db
      .prepare(
        `SELECT * FROM messages
         WHERE chat_id = ?
           AND ${visible.sql}
         ORDER BY id DESC LIMIT ?`
      )
      .all(chatId, ...visible.params, take);
  }
  return rows.reverse().map((row) => serializeMessage(row, viewerId));
}

function visibleMessageClause(chatId, viewerId) {
  return visibleFor(chatId, viewerId);
}

function searchMessages(chatId, viewerId, rawQuery) {
  const query = String(rawQuery || '').trim().slice(0, 80).toLowerCase();
  if (!query) return [];
  const visible = visibleFor(chatId, viewerId);
  const rows = getDb()
    .prepare(
      `SELECT * FROM messages
       WHERE chat_id = ?
         AND deleted_for_all = 0
         AND type = 'text'
         AND ${visible.sql}
       ORDER BY id DESC
       LIMIT 400`
    )
    .all(chatId, ...visible.params)
    .map((row) => openMessage(row))
    .filter((row) => String(row.content || '').toLowerCase().includes(query))
    .slice(0, 40);
  return rows.map((row) => {
    const sender = getUserById(row.sender_id);
    return {
      id: row.id,
      content: row.content || '',
      createdAt: row.created_at,
      senderName: sender ? sender.display_name : 'Mensagem',
    };
  });
}

function listMessagesAround(chatId, viewerId, messageId) {
  const db = getDb();
  const visible = visibleFor(chatId, viewerId);
  const target = db
    .prepare(
      `SELECT id FROM messages
       WHERE chat_id = ? AND id = ?
         AND ${visible.sql}`
    )
    .get(chatId, messageId, ...visible.params);
  if (!target) return null;
  const before = db
    .prepare(
      `SELECT * FROM messages
       WHERE chat_id = ? AND id < ?
         AND ${visible.sql}
       ORDER BY id DESC LIMIT 40`
    )
    .all(chatId, messageId, ...visible.params);
  const after = db
    .prepare(
      `SELECT * FROM messages
       WHERE chat_id = ? AND id >= ?
         AND ${visible.sql}
       ORDER BY id ASC LIMIT 41`
    )
    .all(chatId, messageId, ...visible.params);
  return before.reverse().concat(after).map((row) => serializeMessage(row, viewerId));
}

function listChatPhotos(chatId, viewerId) {
  const rows = getDb()
    .prepare(
      `SELECT * FROM messages
       WHERE chat_id = ?
         AND type = 'image'
         AND deleted_for_all = 0
         AND attachment_path IS NOT NULL
         AND ${visibleFor(chatId, viewerId).sql}
       ORDER BY id DESC
       LIMIT 200`
    )
    .all(chatId, ...visibleFor(chatId, viewerId).params);
  return rows.map((row) => serializeMessage(row, viewerId));
}

function replyPreview(replyToId, viewerId) {
  if (!replyToId) return null;
  const original = openMessage(getDb().prepare('SELECT * FROM messages WHERE id = ?').get(replyToId));
  if (!original) return null;
  if (viewerId && (chatsSealed(viewerId) || original.id <= clearedBefore(original.chat_id, viewerId))) {
    return {
      id: original.id,
      senderName: 'Mensagem',
      type: original.type,
      preview: 'Mensagem anterior',
    };
  }
  const sender = getUserById(original.sender_id);
  let preview = original.content || '';
  if (original.deleted_for_all) preview = 'Mensagem apagada';
  else if (original.type === 'image') preview = 'Foto';
  else if (original.type === 'audio') preview = 'Áudio';
  else if (original.type === 'single_view_photo') preview = 'Foto de visualização única';
  else if (original.type === 'sticker') preview = 'Figurinha';
  else if (original.type === 'video') preview = 'Vídeo';
  else if (original.type === 'location') preview = 'Localização';
  else if (original.type === 'call') preview = original.content || 'Chamada de voz';
  else if (original.type === 'notice') preview = original.content || 'Aviso';
  return {
    id: original.id,
    senderName: sender ? sender.display_name : 'Mensagem',
    type: original.type,
    preview,
  };
}

function insertMessage({ chatId, senderId, type, content, attachmentPath, durationMs, singleView, replyToId, forwarded, linkPreview, expiresAt, albumId }) {
  const db = getDb();
  const created = nowIso();
  const members = memberIds(chatId);
  const chat = getChat(chatId);
  assertCanSend(chatId, senderId);
  let replyId = null;
  if (replyToId) {
    const original = db.prepare('SELECT * FROM messages WHERE id = ? AND chat_id = ?').get(Number(replyToId), chatId);
    if (!original) {
      const err = new Error('A mensagem respondida não está nesta conversa.');
      err.status = 400;
      throw err;
    }
    replyId = original.id;
  }
  let expire = expiresAt || null;
  const seconds = Number(chat && chat.disappear_seconds) || 0;
  if (!expire && seconds > 0 && type !== 'single_view_photo') {
    expire = new Date(Date.now() + seconds * 1000).toISOString();
  }
  const previewJson = linkPreview ? JSON.stringify(linkPreview) : null;
  const messageId = withTransaction(() => {
    const info = db
      .prepare(
        `INSERT INTO messages (chat_id, sender_id, type, content, attachment_path, duration_ms, reply_to_id, forwarded, created_at, deleted_for_all, expires_at, link_preview, album_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(
        chatId,
        senderId,
        type,
        seal(content || null),
        attachmentPath || null,
        durationMs || null,
        replyId,
        forwarded ? 1 : 0,
        created,
        expire,
        previewJson ? seal(previewJson) : null,
        albumId || null
      );
    const id = info.lastInsertRowid;
    const receipt = db.prepare(
      'INSERT INTO message_receipts (message_id, user_id, delivered_at, seen_at) VALUES (?, ?, ?, ?)'
    );
    members.forEach((memberId) => {
      if (memberId === senderId) receipt.run(id, memberId, created, created);
      else receipt.run(id, memberId, null, null);
    });
    if (singleView) {
      db.prepare(
        `INSERT INTO single_view_media
          (message_id, sender_id, recipient_id, stored_name, original_name, mime_type, size_bytes, seen_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?)`
      ).run(
        id,
        senderId,
        singleView.recipientId || null,
        singleView.storedName,
        singleView.originalName,
        singleView.mime,
        singleView.size,
        created
      );
    }
    return id;
  });
  return openMessage(db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId));
}

function markDelivered(messageId, userId) {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM message_receipts WHERE message_id = ? AND user_id = ?')
    .get(messageId, userId);
  if (!row || row.delivered_at) return row;
  const stamp = nowIso();
  db.prepare(
    'UPDATE message_receipts SET delivered_at = ? WHERE message_id = ? AND user_id = ? AND delivered_at IS NULL'
  ).run(stamp, messageId, userId);
  return db.prepare('SELECT * FROM message_receipts WHERE message_id = ? AND user_id = ?').get(messageId, userId);
}

function markChatRead(chatId, userId) {
  const db = getDb();
  const stamp = nowIso();
  const changed = [];
  withTransaction(() => {
    db.prepare('UPDATE chat_members SET last_read_at = ? WHERE chat_id = ? AND user_id = ?').run(
      stamp,
      chatId,
      userId
    );
    const pending = db
      .prepare(
        `SELECT m.id FROM messages m
         JOIN message_receipts r ON r.message_id = m.id AND r.user_id = ?
         WHERE m.chat_id = ? AND m.sender_id != ? AND r.seen_at IS NULL`
      )
      .all(userId, chatId, userId);
    const update = db.prepare(
      `UPDATE message_receipts
       SET delivered_at = COALESCE(delivered_at, ?), seen_at = ?
       WHERE message_id = ? AND user_id = ?`
    );
    const showSeen = receiptsEnabled(userId);
    pending.forEach((row) => {
      update.run(stamp, showSeen ? stamp : null, row.id, userId);
      if (showSeen) changed.push(row.id);
    });
    db.prepare('UPDATE chat_members SET marked_unread = 0 WHERE chat_id = ? AND user_id = ?').run(chatId, userId);
  });
  return { stamp, messageIds: changed };
}

function editMessage(message, content) {
  const stamp = nowIso();
  getDb()
    .prepare('UPDATE messages SET content = ?, edited_at = ? WHERE id = ?')
    .run(seal(content), stamp, message.id);
  return openMessage(getDb().prepare('SELECT * FROM messages WHERE id = ?').get(message.id));
}

function deleteForAll(message, actorId) {
  const db = getDb();
  withTransaction(() => {
    db.prepare('UPDATE messages SET deleted_for_all = 1 WHERE id = ?').run(message.id);
    db.prepare('DELETE FROM message_reactions WHERE message_id = ?').run(message.id);
    db.prepare('UPDATE chats SET pinned_message_id = NULL WHERE id = ? AND pinned_message_id = ?').run(
      message.chat_id,
      message.id
    );
    db.prepare(
      `INSERT INTO deleted_messages_log
        (message_id, chat_id, original_sender_id, original_type, original_content, attachment_path, deleted_by, deleted_for_all, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      message.id,
      message.chat_id,
      message.sender_id,
      message.type,
      seal(reveal(message.content)),
      message.attachment_path,
      actorId,
      nowIso()
    );
  });
}

function deleteForMe(message, actorId) {
  const db = getDb();
  withTransaction(() => {
    db.prepare(
      'INSERT OR IGNORE INTO message_hidden (message_id, user_id, hidden_at) VALUES (?, ?, ?)'
    ).run(message.id, actorId, nowIso());
    db.prepare(
      `INSERT INTO deleted_messages_log
        (message_id, chat_id, original_sender_id, original_type, original_content, attachment_path, deleted_by, deleted_for_all, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(
      message.id,
      message.chat_id,
      message.sender_id,
      message.type,
      seal(reveal(message.content)),
      message.attachment_path,
      actorId,
      nowIso()
    );
  });
}

function setMuted(chatId, userId, muted, duration) {
  let until = null;
  if (muted || duration) {
    const mode = String(duration || (muted ? 'always' : 'off'));
    if (mode === '8h') until = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
    else if (mode === '1d') until = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    else if (mode === 'always' || muted) until = '9999-12-31T23:59:59.000Z';
    else until = null;
  }
  getDb()
    .prepare('UPDATE chat_members SET muted_until = ? WHERE chat_id = ? AND user_id = ?')
    .run(until, chatId, userId);
  return { muted: Boolean(until && until > nowIso()), mutedUntil: until };
}

function setWallpaper(chatId, userId, wallpaper) {
  getDb()
    .prepare('UPDATE chat_members SET wallpaper = ? WHERE chat_id = ? AND user_id = ?')
    .run(wallpaper, chatId, userId);
  return wallpaper;
}

function setDisappearSeconds(chatId, seconds) {
  const allowed = [0, 30, 3600, 86400, 604800];
  const value = allowed.includes(Number(seconds)) ? Number(seconds) : 0;
  getDb().prepare('UPDATE chats SET disappear_seconds = ? WHERE id = ?').run(value, chatId);
  return value;
}

function setLinkPreview(messageId, preview) {
  getDb()
    .prepare('UPDATE messages SET link_preview = ? WHERE id = ?')
    .run(preview ? seal(JSON.stringify(preview)) : null, messageId);
  return openMessage(getDb().prepare('SELECT * FROM messages WHERE id = ?').get(messageId));
}

function isMuted(chatId, userId) {
  const row = getDb()
    .prepare('SELECT muted_until FROM chat_members WHERE chat_id = ? AND user_id = ?')
    .get(chatId, userId);
  return Boolean(row && row.muted_until && row.muted_until > nowIso());
}

function addGroupMembers(chat, actorId, ids) {
  if (chat.type !== 'group') {
    const err = new Error('Só grupos aceitam novos membros.');
    err.status = 400;
    throw err;
  }
  if (chat.owner_id !== actorId) {
    const err = new Error('Somente o dono pode adicionar membros.');
    err.status = 403;
    throw err;
  }
  const db = getDb();
  const added = [];
  withTransaction(() => {
    const insert = db.prepare(
      'INSERT OR IGNORE INTO chat_members (chat_id, user_id, muted_until, last_read_at) VALUES (?, ?, NULL, NULL)'
    );
    (ids || []).forEach((raw) => {
      const id = Number(raw);
      const user = getUserById(id);
      if (!user || user.role !== 'user' || user.blocked) return;
      const result = insert.run(chat.id, id);
      if (result.changes) added.push(id);
    });
  });
  return added;
}

function removeGroupMember(chat, actorId, targetId) {
  if (chat.type !== 'group') {
    const err = new Error('Esta conversa não é um grupo.');
    err.status = 400;
    throw err;
  }
  const leaving = actorId === targetId;
  if (!leaving && chat.owner_id !== actorId) {
    const err = new Error('Somente o dono pode remover membros.');
    err.status = 403;
    throw err;
  }
  if (!leaving && targetId === chat.owner_id) {
    const err = new Error('O dono não pode ser removido.');
    err.status = 400;
    throw err;
  }
  getDb().prepare('DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?').run(chat.id, targetId);
}

function markSingleViewSeen(messageId, userId) {
  const db = getDb();
  const media = db.prepare('SELECT * FROM single_view_media WHERE message_id = ?').get(messageId);
  if (!media) {
    const err = new Error('Foto não encontrada.');
    err.status = 404;
    throw err;
  }
  const seen = safeJson(media.seen_by);
  if (seen.some((entry) => entry.user_id === userId)) {
    const err = new Error('Esta foto já foi visualizada.');
    err.status = 410;
    throw err;
  }
  seen.push({ user_id: userId, seen_at: nowIso() });
  db.prepare('UPDATE single_view_media SET seen_by = ? WHERE id = ?').run(JSON.stringify(seen), media.id);
  return { media, seen };
}

module.exports = {
  getUserById,
  listDirectoryUsers,
  isMember,
  getChat,
  memberIds,
  chatMembersPublic,
  ensureDirectChat,
  ensureLetterChat,
  ensureLetterChatsForEveryone,
  createGroup,
  listChatsForUser,
  listMessages,
  searchMessages,
  listMessagesAround,
  listChatPhotos,
  serializeMessage,
  insertMessage,
  editMessage,
  markDelivered,
  markChatRead,
  deleteForAll,
  deleteForMe,
  setMuted,
  isMuted,
  setWallpaper,
  setDisappearSeconds,
  setLinkPreview,
  purgeExpiredMessages,
  addGroupMembers,
  removeGroupMember,
  markSingleViewSeen,
  safeJson,
  replyPreview,
  setReaction,
  reactionsFor,
  setPinnedMessage,
  pinnedPayload,
  setArchived,
  setFolder,
  setChatTheme,
  unarchiveChat,
  isBlockedEitherWay,
  setBlocked,
  listBlocked,
  setChatPinned,
  setMarkedUnread,
  setChatLocked,
  unlockChatWithCode,
  setStarred,
  listStarred,
  chatsSealed,
  sealUserChats,
  noteKeyFailure,
  restoreUserChats,
  restoreRequestedAt,
  requestChatRestore,
  clearChatForUser,
  messageHiddenFor,
  receiptsEnabled,
};

function setArchived(chatId, userId, archived) {
  getDb()
    .prepare('UPDATE chat_members SET archived = ? WHERE chat_id = ? AND user_id = ?')
    .run(archived ? 1 : 0, chatId, userId);
  return Boolean(archived);
}

function setFolder(chatId, userId, folder) {
  const value = String(folder || '').trim().slice(0, 24);
  getDb()
    .prepare('UPDATE chat_members SET folder = ? WHERE chat_id = ? AND user_id = ?')
    .run(value, chatId, userId);
  return value;
}

function setChatTheme(chatId, userId, theme) {
  const value = theme === 'light' || theme === 'dark' ? theme : 'inherit';
  getDb()
    .prepare('UPDATE chat_members SET chat_theme = ? WHERE chat_id = ? AND user_id = ?')
    .run(value, chatId, userId);
  return value;
}

function unarchiveChat(chatId, userId) {
  getDb()
    .prepare('UPDATE chat_members SET archived = 0 WHERE chat_id = ? AND user_id = ? AND archived = 1')
    .run(chatId, userId);
}

function isBlockedEitherWay(a, b) {
  return Boolean(
    getDb()
      .prepare(
        `SELECT 1 FROM user_blocks
         WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`
      )
      .get(a, b, b, a)
  );
}

function assertCanSend(chatId, senderId) {
  const chat = getChat(chatId);
  if (!chat || chat.type !== 'direct') return;
  const otherId = memberIds(chatId).find((id) => id !== senderId);
  if (!otherId) return;
  const other = getUserById(otherId);
  if (other && other.username === 'cartas') return;
  if (isBlockedEitherWay(senderId, otherId)) {
    const err = new Error('Esta conversa está bloqueada.');
    err.status = 403;
    throw err;
  }
}

function setBlocked(blockerId, blockedId, blocked) {
  const other = getUserById(blockedId);
  if (!other || other.role !== 'user' || blockerId === blockedId) {
    const err = new Error('Contato não encontrado.');
    err.status = 404;
    throw err;
  }
  if (blocked) {
    getDb()
      .prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)')
      .run(blockerId, blockedId, nowIso());
  } else {
    getDb().prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(blockerId, blockedId);
  }
  return Boolean(blocked);
}

function listBlocked(userId) {
  return getDb()
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.avatar_path
       FROM user_blocks b JOIN users u ON u.id = b.blocked_id
       WHERE b.blocker_id = ?
       ORDER BY u.display_name COLLATE NOCASE`
    )
    .all(userId)
    .map((row) => publicUser(row));
}

function setChatPinned(chatId, userId, pinned) {
  getDb().prepare('UPDATE chat_members SET pinned = ? WHERE chat_id = ? AND user_id = ?').run(pinned ? 1 : 0, chatId, userId);
  return Boolean(pinned);
}

function setMarkedUnread(chatId, userId, unread) {
  getDb()
    .prepare('UPDATE chat_members SET marked_unread = ? WHERE chat_id = ? AND user_id = ?')
    .run(unread ? 1 : 0, chatId, userId);
  return Boolean(unread);
}

function setChatLocked(chatId, userId, locked) {
  const user = getUserById(userId);
  if (locked && !user.lock_hash) {
    const err = new Error('Crie um código de bloqueio no perfil antes de trancar a conversa.');
    err.status = 400;
    throw err;
  }
  getDb().prepare('UPDATE chat_members SET locked = ? WHERE chat_id = ? AND user_id = ?').run(locked ? 1 : 0, chatId, userId);
  return Boolean(locked);
}

function unlockChatWithCode(chatId, userId, code) {
  const user = getUserById(userId);
  if (!user || !user.lock_hash || !verifyPassword(String(code || ''), user.lock_hash)) {
    const err = new Error('Código incorreto.');
    err.status = 400;
    throw err;
  }
  const row = getDb().prepare('SELECT locked FROM chat_members WHERE chat_id = ? AND user_id = ?').get(chatId, userId);
  if (!row) {
    const err = new Error('Conversa não encontrada.');
    err.status = 404;
    throw err;
  }
  return true;
}

function receiptsEnabled(userId) {
  const row = getDb().prepare('SELECT receipts_enabled FROM user_settings WHERE user_id = ?').get(userId);
  return !row || row.receipts_enabled !== 0;
}

function setStarred(userId, messageId, starred) {
  const message = getDb().prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
  if (!message || !isMember(message.chat_id, userId) || message.deleted_for_all) {
    const err = new Error('Mensagem não encontrada.');
    err.status = 404;
    throw err;
  }
  if (starred) {
    getDb()
      .prepare('INSERT OR IGNORE INTO starred_messages (user_id, message_id, created_at) VALUES (?, ?, ?)')
      .run(userId, messageId, nowIso());
  } else {
    getDb().prepare('DELETE FROM starred_messages WHERE user_id = ? AND message_id = ?').run(userId, messageId);
  }
  return Boolean(starred);
}

function listStarred(userId) {
  if (chatsSealed(userId)) return [];
  return getDb()
    .prepare(
      `SELECT m.* FROM starred_messages s
       JOIN messages m ON m.id = s.message_id
       WHERE s.user_id = ? AND m.deleted_for_all = 0
         AND NOT EXISTS (SELECT 1 FROM message_hidden h WHERE h.message_id = m.id AND h.user_id = ?)
       ORDER BY s.created_at DESC
       LIMIT 200`
    )
    .all(userId, userId)
    .filter((row) => row.id > clearedBefore(row.chat_id, userId))
    .map((row) => serializeMessage(row, userId));
}

function sealUserChats(userId) {
  getDb()
    .prepare("UPDATE users SET chats_sealed = 1, chats_sealed_at = ? WHERE id = ? AND role = 'user'")
    .run(nowIso(), userId);
}

function noteKeyFailure(userId) {
  const user = getUserById(userId);
  if (!user || user.role !== 'user') return null;
  const already = Boolean(user.key_failed_at) && chatsSealed(userId);
  const stamp = nowIso();
  getDb()
    .prepare('UPDATE users SET key_failed_at = ?, restore_requested_at = COALESCE(restore_requested_at, ?) WHERE id = ?')
    .run(stamp, stamp, userId);
  return { already, username: user.username };
}

function messageHiddenFor(message, userId) {
  if (!message || !userId) return true;
  if (chatsSealed(userId)) return true;
  if (message.id <= clearedBefore(message.chat_id, userId)) return true;
  const hidden = getDb()
    .prepare('SELECT 1 FROM message_hidden WHERE message_id = ? AND user_id = ?')
    .get(message.id, userId);
  return Boolean(hidden && message.sender_id !== userId);
}

function restoreUserChats(userId) {
  getDb()
    .prepare('UPDATE users SET chats_sealed = 0, chats_sealed_at = NULL, restore_requested_at = NULL, key_failed_at = NULL WHERE id = ?')
    .run(userId);
}

function restoreRequestedAt(userId) {
  const row = getDb().prepare('SELECT restore_requested_at FROM users WHERE id = ?').get(userId);
  return row && row.restore_requested_at ? row.restore_requested_at : null;
}

function requestChatRestore(userId) {
  if (!chatsSealed(userId)) {
    const err = new Error('Não há conversas para restaurar.');
    err.status = 400;
    throw err;
  }
  const previous = restoreRequestedAt(userId);
  const recent = previous && Date.now() - Date.parse(previous) < 60 * 1000;
  if (!recent) {
    getDb().prepare('UPDATE users SET restore_requested_at = ? WHERE id = ?').run(nowIso(), userId);
  }
  const user = getUserById(userId);
  return {
    already: Boolean(recent),
    username: user ? user.username : '',
    requestedAt: restoreRequestedAt(userId),
  };
}

function clearChatForUser(chatId, userId) {
  if (!isMember(chatId, userId)) {
    const err = new Error('Conversa não encontrada.');
    err.status = 404;
    throw err;
  }
  const last = getDb().prepare('SELECT MAX(id) AS id FROM messages WHERE chat_id = ?').get(chatId);
  getDb()
    .prepare('UPDATE chat_members SET cleared_before_id = ?, marked_unread = 0 WHERE chat_id = ? AND user_id = ?')
    .run(Number(last && last.id) || 0, chatId, userId);
}
