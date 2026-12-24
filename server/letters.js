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

function saveSession(userId, step, recipientId, body, style) {
  getDb()
    .prepare(
      `INSERT INTO letter_sessions (user_id, step, recipient_id, body, style, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET step = excluded.step, recipient_id = excluded.recipient_id, body = excluded.body, style = excluded.style, updated_at = excluded.updated_at`
    )
    .run(userId, step, recipientId || null, body || null, style || null, nowIso());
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

function letterDate() {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
}

function defaultExtras(senderId, recipientId, style) {
  const sender = chatService.getUserById(senderId);
  const recipient = chatService.getUserById(recipientId);
  const seal = style === 'coracoes' ? 'coracao' : style === 'flores' ? 'flor' : style === 'noite' ? 'lua' : 'estrela';
  return {
    title: STYLES[style] || 'Carta',
    greeting: `Para ${recipient ? recipient.display_name : ''}`.trim(),
    signature: `Com carinho, ${sender ? sender.display_name : ''}`.trim(),
    dedication: '',
    place: '',
    dateLine: letterDate(),
    postscript: '',
    ink: 'padrao',
    seal,
    frame: 'estilo',
    font: 'classica',
    align: 'esquerda',
    showDate: true,
  };
}

const EXTRA_LIMITS = {
  title: 40,
  greeting: 60,
  signature: 80,
  dedication: 80,
  place: 40,
  dateLine: 40,
  postscript: 120,
};

const EXTRA_CHOICES = {
  ink: ['padrao', 'vinho', 'azul', 'dourado', 'clara'],
  seal: ['coracao', 'estrela', 'lua', 'flor', 'nenhum'],
  frame: ['estilo', 'simples', 'dupla', 'nenhuma'],
  font: ['classica', 'maquina', 'manuscrita'],
  align: ['esquerda', 'centro'],
};

function cleanExtras(raw, senderId, recipientId, style, auto) {
  const base = defaultExtras(senderId, recipientId, style);
  if (auto) return base;
  const input = raw && typeof raw === 'object' ? raw : {};
  const next = { ...base };
  Object.keys(EXTRA_LIMITS).forEach((key) => {
    const value = String(input[key] || '').replace(/\s+/g, ' ').trim().slice(0, EXTRA_LIMITS[key]);
    if (value) next[key] = value;
  });
  Object.keys(EXTRA_CHOICES).forEach((key) => {
    if (EXTRA_CHOICES[key].includes(input[key])) next[key] = input[key];
  });
  if (input.showDate === false || input.showDate === 'nao' || input.showDate === 'não') next.showDate = false;
  if (input.showDate === true || input.showDate === 'sim') next.showDate = true;
  return next;
}

function parseExtras(row) {
  if (!row || !row.extras) return null;
  try {
    const data = JSON.parse(row.extras);
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

function sessionState(userId) {
  const session = sessionFor(userId);
  const step = session && session.step ? session.step : 'recipient';
  const state = {
    step,
    people: step === 'recipient' ? listRecipients(userId) : [],
  };
  if (step === 'customize' && session) {
    const recipient = chatService.getUserById(session.recipient_id);
    const sender = chatService.getUserById(userId);
    state.style = session.style;
    state.styleLabel = STYLES[session.style] || 'Carta';
    state.body = session.body || '';
    state.recipientName = recipient ? recipient.display_name : '';
    state.senderName = sender ? sender.display_name : '';
    state.defaults = defaultExtras(userId, session.recipient_id, session.style);
  }
  return state;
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

function createLetter(senderId, recipientId, body, style, extras) {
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
      `INSERT INTO letters (sender_id, recipient_id, body, style, extras, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'waiting', ?)`
    )
    .run(senderId, recipientId, body, style, JSON.stringify(extras || defaultExtras(senderId, recipientId, style)), nowIso());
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
    extras: parseExtras(row),
    favorite: Boolean(row.favorite),
    inGallery: Boolean(row.in_gallery),
    sender: sender ? { id: sender.id, displayName: sender.display_name, username: sender.username } : null,
    recipient: recipient ? { id: recipient.id, displayName: recipient.display_name, username: recipient.username } : null,
  };
}

function letterSelect(userId) {
  return `
    SELECT letters.*,
      EXISTS(SELECT 1 FROM letter_favorites WHERE user_id = ${Number(userId)} AND letter_id = letters.id) AS favorite,
      EXISTS(SELECT 1 FROM letter_gallery WHERE user_id = ${Number(userId)} AND letter_id = letters.id) AS in_gallery
    FROM letters
  `;
}

function lettersHidden(userId) {
  return chatService.chatsSealed(userId);
}

function mailboxFor(userId) {
  if (lettersHidden(userId)) return [];
  return getDb()
    .prepare(`${letterSelect(userId)} WHERE recipient_id = ? ORDER BY id DESC LIMIT 200`)
    .all(userId)
    .map(publicLetter);
}

function galleryFor(userId) {
  if (lettersHidden(userId)) return [];
  return getDb()
    .prepare(
      `${letterSelect(userId)}
       WHERE recipient_id = ? AND id IN (SELECT letter_id FROM letter_gallery WHERE user_id = ?)
       ORDER BY id DESC LIMIT 200`
    )
    .all(userId, userId)
    .map(publicLetter);
}

function requireReceived(userId, letterId) {
  if (lettersHidden(userId)) {
    const err = new Error('Carta não encontrada.');
    err.status = 404;
    throw err;
  }
  const row = getDb().prepare('SELECT * FROM letters WHERE id = ? AND recipient_id = ?').get(letterId, userId);
  if (!row) {
    const err = new Error('Carta não encontrada.');
    err.status = 404;
    throw err;
  }
  return row;
}

function setFavorite(userId, letterId, favorite) {
  requireReceived(userId, letterId);
  if (favorite) {
    getDb()
      .prepare('INSERT OR IGNORE INTO letter_favorites (user_id, letter_id, created_at) VALUES (?, ?, ?)')
      .run(userId, letterId, nowIso());
  } else {
    getDb().prepare('DELETE FROM letter_favorites WHERE user_id = ? AND letter_id = ?').run(userId, letterId);
  }
  return mailboxFor(userId).find((letter) => letter.id === letterId);
}

function setGallery(userId, letterId, saved) {
  requireReceived(userId, letterId);
  if (saved) {
    getDb()
      .prepare('INSERT OR IGNORE INTO letter_gallery (user_id, letter_id, created_at) VALUES (?, ?, ?)')
      .run(userId, letterId, nowIso());
  } else {
    getDb().prepare('DELETE FROM letter_gallery WHERE user_id = ? AND letter_id = ?').run(userId, letterId);
  }
  return mailboxFor(userId).find((letter) => letter.id === letterId);
}

function pendingFor(userId) {
  if (lettersHidden(userId)) return [];
  return getDb()
    .prepare(`${letterSelect(userId)} WHERE recipient_id = ? AND status = 'waiting' ORDER BY id ASC`)
    .all(userId)
    .map(publicLetter);
}

function openLetter(userId, letterId) {
  if (lettersHidden(userId)) {
    const err = new Error('Carta não encontrada.');
    err.status = 404;
    throw err;
  }
  const row = getDb().prepare('SELECT * FROM letters WHERE id = ? AND recipient_id = ?').get(letterId, userId);
  if (!row) {
    const err = new Error('Carta não encontrada.');
    err.status = 404;
    throw err;
  }
  if (row.status !== 'opened') {
    getDb().prepare("UPDATE letters SET status = 'opened', opened_at = ? WHERE id = ?").run(nowIso(), row.id);
  }
  return mailboxFor(userId).find((letter) => letter.id === row.id);
}

function finishLetter(chatId, userId, options) {
  if (!isLetterChat(chatId, userId)) {
    const err = new Error('Conversa não encontrada.');
    err.status = 404;
    throw err;
  }
  const session = sessionFor(userId);
  if (!session || session.step !== 'customize' || !session.recipient_id || !session.body || !session.style) {
    const err = new Error('A carta ainda não está pronta para enviar.');
    err.status = 400;
    throw err;
  }
  const extras = cleanExtras(options && options.extras, userId, session.recipient_id, session.style, Boolean(options && options.auto));
  const letter = createLetter(userId, session.recipient_id, session.body, session.style, extras);
  clearSession(userId);
  const recipient = chatService.getUserById(session.recipient_id);
  const who = recipient.id === userId ? 'você' : recipient.display_name;
  const when = recipient.id === userId
    ? 'vai ficar no seu correio e aparecer quando você desbloquear o app.'
    : 'vai aparecer quando essa pessoa desbloquear o app.';
  const reply = botSay(chatId, `Pronto. ${STYLES[session.style]} para ${who} ${when}`);
  return { replies: [reply], letter: publicLetter(letter) };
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
    saveSession(userId, 'style', session.recipient_id, text, null);
    replies.push(botSay(chatId, stylePrompt()));
    return { handled: true, replies, letter: null };
  }

  if (session.step === 'style') {
    const style = STYLE_ALIASES[lower.normalize('NFD').replace(/\p{M}/gu, '')] || STYLE_ALIASES[lower];
    if (!style) {
      replies.push(botSay(chatId, stylePrompt()));
      return { handled: true, replies, letter: null };
    }
    saveSession(userId, 'customize', session.recipient_id, session.body, style);
    replies.push(
      botSay(
        chatId,
        'Quer personalizar a carta? A assinatura e os outros detalhes são opcionais.\nA prévia aparece no painel. Toque em Preencher Automático para completar com o padrão e depois em Enviar carta.'
      )
    );
    return { handled: true, replies, letter: null };
  }

  if (session.step === 'customize') {
    const plain = lower.normalize('NFD').replace(/\p{M}/gu, '');
    if (plain === 'preencher automatico' || plain === 'automatico' || plain === 'padrao' || plain === 'padrão') {
      replies.push(botSay(chatId, 'Toque em Preencher Automático no painel para ver a prévia. A carta só sai quando você tocar em Enviar carta.'));
      return { handled: true, replies, letter: null };
    }
    replies.push(botSay(chatId, 'Use o painel para personalizar e conferir a prévia antes de enviar.'));
    return { handled: true, replies, letter: null };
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
  galleryFor,
  openLetter,
  publicLetter,
  sessionState,
  finishLetter,
  setFavorite,
  setGallery,
};
