const { getDb } = require('./db');
const { nowIso } = require('./time');
const chatService = require('./chat-service');

const STYLES = {
  decorada: 'Carta decorada',
  coracoes: 'Carta com corações',
  antigo: 'Papel antigo',
  noite: 'Carta da noite',
  flores: 'Carta com flores',
};

const STYLE_ALIASES = {
  '1': 'decorada',
  decorada: 'decorada',
  decorado: 'decorada',
  '2': 'coracoes',
  coracoes: 'coracoes',
  corações: 'coracoes',
  coracao: 'coracoes',
  coração: 'coracoes',
  '3': 'antigo',
  antigo: 'antigo',
  antiga: 'antigo',
  '4': 'noite',
  noite: 'noite',
  '5': 'flores',
  flores: 'flores',
  flor: 'flores',
};

function botUser() {
  return getDb().prepare("SELECT * FROM users WHERE username = 'cartas'").get();
}

function isLetterChat(chatId, userId) {
  const bot = botUser();
  if (!bot) return false;
  const chat = chatService.getChat(chatId);
  if (!chat || chat.type !== 'direct') return false;
  const members = chatService.memberIds(chatId);
  return members.includes(bot.id) && members.includes(userId);
}

function botSay(chatId, text) {
  const bot = botUser();
  return chatService.insertMessage({
    chatId,
    senderId: bot.id,
    type: 'text',
    content: text,
  });
}

function sessionFor(userId) {
  return getDb().prepare('SELECT * FROM letter_sessions WHERE user_id = ?').get(userId);
}

function saveSession(userId, step, recipientId, body) {
  getDb()
    .prepare(
      `INSERT INTO letter_sessions (user_id, step, recipient_id, body, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET step = excluded.step, recipient_id = excluded.recipient_id, body = excluded.body, updated_at = excluded.updated_at`
    )
    .run(userId, step, recipientId || null, body || null, nowIso());
}

function clearSession(userId) {
  getDb().prepare('DELETE FROM letter_sessions WHERE user_id = ?').run(userId);
}

function findRecipient(raw, senderId) {
  const text = String(raw || '').trim().replace(/^@/, '').toLowerCase();
  if (!text) return null;
  const plain = text.normalize('NFD').replace(/\p{M}/gu, '');
  if (plain === 'eu' || plain === 'mim' || plain === 'para mim') {
    return chatService.getUserById(senderId);
  }
  const users = getDb()
    .prepare("SELECT * FROM users WHERE role = 'user' AND blocked = 0")
    .all();
  return (
    users.find((user) => user.username.toLowerCase() === text) ||
    users.find((user) => user.display_name.toLowerCase() === text) ||
    null
  );
}

function listRecipients(senderId) {
  return getDb()
    .prepare(
      `SELECT id, username, display_name, avatar_path
       FROM users
       WHERE role = 'user' AND blocked = 0
       ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, display_name COLLATE NOCASE, username COLLATE NOCASE`
    )
    .all(senderId)
    .filter((user) => user.id === senderId || !chatService.isBlockedEitherWay(senderId, user.id))
    .map((user) => ({
      id: user.id,
      username: user.username,
      displayName: user.id === senderId ? 'Você' : user.display_name,
      avatarPath: user.avatar_path || null,
      self: user.id === senderId,
    }));
}

function sessionState(userId) {
  const session = sessionFor(userId);
  const step = session && session.step ? session.step : 'recipient';
  return {
    step,
    people: step === 'recipient' ? listRecipients(userId) : [],
  };
}

function stylePrompt() {
  return [
    'Como vai ser a carta?',
    '1 · Carta decorada',
    '2 · Carta com corações',
    '3 · Papel antigo',
    '4 · Carta da noite',
    '5 · Carta com flores',
    'Responda com o número ou o nome.',
  ].join('\n');
}

function ensureWelcome(chatId, userId) {
  if (!isLetterChat(chatId, userId)) return [];
  const count = getDb().prepare('SELECT COUNT(*) AS n FROM messages WHERE chat_id = ?').get(chatId).n;
  if (count) return [];
  saveSession(userId, 'recipient', null, null);
  return [
    botSay(
      chatId,
      'Oi, eu sou o Cartas. Escrevo uma carta para alguém e ela aparece quando a pessoa desbloquear o app.\n\nPara quem você quer enviar? Toque no nome da pessoa na lista.\nSe quiser parar, escreva cancelar.'
    ),
  ];
}

function createLetter(senderId, recipientId, body, style) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recent = getDb()
    .prepare('SELECT COUNT(*) AS n FROM letters WHERE sender_id = ? AND created_at > ?')
    .get(senderId, since).n;
  if (recent >= 20) {
    const err = new Error('Você já enviou muitas cartas hoje. Tente de novo amanhã.');
    err.status = 429;
    throw err;
  }
  const info = getDb()
    .prepare(
      `INSERT INTO letters (sender_id, recipient_id, body, style, status, created_at)
       VALUES (?, ?, ?, ?, 'waiting', ?)`
    )
    .run(senderId, recipientId, body, style, nowIso());
  return getDb().prepare('SELECT * FROM letters WHERE id = ?').get(info.lastInsertRowid);
}

function publicLetter(row) {
  const sender = chatService.getUserById(row.sender_id);
  const recipient = chatService.getUserById(row.recipient_id);
  return {
    id: row.id,
    body: row.body,
    style: row.style,
    styleLabel: STYLES[row.style] || 'Carta',
    status: row.status,
    createdAt: row.created_at,
    openedAt: row.opened_at || null,
    sender: sender ? { id: sender.id, displayName: sender.display_name, username: sender.username } : null,
    recipient: recipient ? { id: recipient.id, displayName: recipient.display_name, username: recipient.username } : null,
  };
}

function mailboxFor(userId) {
  return getDb()
    .prepare('SELECT * FROM letters WHERE recipient_id = ? ORDER BY id DESC LIMIT 200')
    .all(userId)
    .map(publicLetter);
}

function pendingFor(userId) {
  return getDb()
    .prepare("SELECT * FROM letters WHERE recipient_id = ? AND status = 'waiting' ORDER BY id ASC")
    .all(userId)
    .map(publicLetter);
}

function openLetter(userId, letterId) {
  const row = getDb().prepare('SELECT * FROM letters WHERE id = ? AND recipient_id = ?').get(letterId, userId);
  if (!row) {
    const err = new Error('Carta não encontrada.');
    err.status = 404;
    throw err;
  }
  if (row.status !== 'opened') {
    getDb().prepare("UPDATE letters SET status = 'opened', opened_at = ? WHERE id = ?").run(nowIso(), row.id);
  }
  return publicLetter(getDb().prepare('SELECT * FROM letters WHERE id = ?').get(row.id));
}

function handleUserText(chatId, userId, content) {
  if (!isLetterChat(chatId, userId)) return { handled: false, replies: [], letter: null };
  const text = String(content || '').trim();
  const lower = text.toLowerCase();
  const replies = [];
  if (lower === 'cancelar' || lower === 'parar') {
    clearSession(userId);
    replies.push(botSay(chatId, 'Tudo bem, parei. Quando quiser, escolha na lista para quem é a próxima carta.'));
    return { handled: true, replies, letter: null };
  }

  let session = sessionFor(userId);
  if (!session) {
    saveSession(userId, 'recipient', null, null);
    session = sessionFor(userId);
    if (!findRecipient(text, userId)) {
      replies.push(botSay(chatId, 'Para quem é a carta? Toque no nome da pessoa na lista.'));
      return { handled: true, replies, letter: null };
    }
  }

  if (session.step === 'recipient') {
    const recipient = findRecipient(text, userId);
    if (!recipient) {
      replies.push(botSay(chatId, 'Não achei essa pessoa. Toque no nome dela na lista.'));
      return { handled: true, replies, letter: null };
    }
    if (recipient.id !== userId && chatService.isBlockedEitherWay(userId, recipient.id)) {
      replies.push(botSay(chatId, 'Não consigo mandar carta para essa pessoa porque a conversa está bloqueada.'));
      return { handled: true, replies, letter: null };
    }
    saveSession(userId, 'body', recipient.id, null);
    const who = recipient.id === userId ? 'você' : recipient.display_name;
    replies.push(botSay(chatId, `Carta para ${who}. Agora escreva o texto da carta.`));
    return { handled: true, replies, letter: null };
  }

  if (session.step === 'body') {
    if (text.length < 2 || text.length > 800) {
      replies.push(botSay(chatId, 'A carta precisa ter entre 2 e 800 caracteres.'));
      return { handled: true, replies, letter: null };
    }
    saveSession(userId, 'style', session.recipient_id, text);
    replies.push(botSay(chatId, stylePrompt()));
    return { handled: true, replies, letter: null };
  }

  if (session.step === 'style') {
    const style = STYLE_ALIASES[lower.normalize('NFD').replace(/\p{M}/gu, '')] || STYLE_ALIASES[lower];
    if (!style) {
      replies.push(botSay(chatId, stylePrompt()));
      return { handled: true, replies, letter: null };
    }
    const letter = createLetter(userId, session.recipient_id, session.body, style);
    clearSession(userId);
    const recipient = chatService.getUserById(session.recipient_id);
    const who = recipient.id === userId ? 'você' : recipient.display_name;
    const when = recipient.id === userId
      ? 'vai ficar no seu correio e aparecer quando você desbloquear o app.'
      : 'vai aparecer quando essa pessoa desbloquear o app.';
    replies.push(botSay(chatId, `Pronto. ${STYLES[style]} para ${who} ${when}`));
    return { handled: true, replies, letter: publicLetter(letter) };
  }

  saveSession(userId, 'recipient', null, null);
  replies.push(botSay(chatId, 'Para quem você quer enviar a carta? Toque no nome na lista.'));
  return { handled: true, replies, letter: null };
}

module.exports = {
  STYLES,
  isLetterChat,
  ensureWelcome,
  handleUserText,
  pendingFor,
  mailboxFor,
  openLetter,
  publicLetter,
  sessionState,
};
