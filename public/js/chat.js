import {
  api, getToken, setToken, toast, mediaUrl, formatTime, formatDateTime, formatDayLabel, sameCalendarDay,
  renderAvatar, lastSeenLabel, restoreSession,
} from './api.js';
import { connectSocket } from './socket.js';
import {
  ensureNotificationPermission, notifyMessage, playNotifySound, enableNativeNotifications, addToHomeScreen,
} from './notifications.js';
import { createRecorder, renderAudioPlayer } from './audio.js';
import { ensureAppOpen, lockApp } from './gate.js';
import { forgetAccount, rememberAccount } from './accounts.js';
import { noteMessageMoment, burstHeartsAt } from './moments.js';
import { playBubbleMotion, flySendPlane, pulseNode, popTicks } from './motion.js';
import { EMOJI_PACK, EMOJI_CREDIT, lookupEmoji, emojiSrc } from './emoji-pack.js';
import { createCalls } from './calls.js';
import { dismissLayer, dismissLayers, playAppEnter, playChatLeave, playLockVeil, playUnlockBloom } from './glow.js';
import { playMoonHeart, setNatalLook } from './ritual.js';
import { showNatalWelcome } from './natal.js';
import { showLetter, showPendingLetters, showSavedLetter, downloadLetterImage, drawLetterImage } from './letters.js';
import { setSantaEnabled, startSantaVisits } from './santa.js';

const state = {
  me: null,
  settings: null,
  chats: [],
  chatsSealed: false,
  restoreRequested: false,
  directory: [],
  activeId: null,
  messages: [],
  socket: null,
  recorder: createRecorder(),
  recording: false,
  holdRecording: false,
  typingTimer: null,
  replyTo: null,
  editing: null,
  editDraft: '',
  keyboard: null,
  renderedIds: new Set(),
  searchHits: [],
  searchIndex: 0,
  searchQuery: '',
  draftMemory: {},
  hasMore: true,
  loadingOlder: false,
  wallpapers: null,
  openingChatUntil: 0,
  unreadMark: null,
  typers: new Map(),
  typingChats: new Map(),
  folderFilter: 'todas',
  selecting: false,
  selectedIds: new Set(),
  speech: null,
  speechText: '',
  hideLockTimer: null,
  letterDraft: null,
};
const calls = createCalls({ toast });

const DRAFT_KEY = 'lua_drafts';

function readDrafts() {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}');
    if (saved && typeof saved === 'object') return saved;
  } catch {
    // O rascunho continua na memória se o navegador bloquear o armazenamento.
  }
  return state.draftMemory;
}

function writeDrafts(drafts) {
  state.draftMemory = drafts;
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
  } catch {
    // Sem armazenamento, o rascunho vale só enquanto o app estiver aberto.
  }
}

function draftFor(chatId) {
  const drafts = readDrafts();
  return typeof drafts[chatId] === 'string' ? drafts[chatId] : '';
}

function saveDraft(chatId, text) {
  if (!chatId) return;
  const drafts = { ...readDrafts() };
  const value = String(text || '');
  if (value.trim()) drafts[chatId] = value;
  else delete drafts[chatId];
  writeDrafts(drafts);
}

function restoreDraft(chatId) {
  els.text.value = draftFor(chatId);
  resizeComposer();
}

const els = {
  shell: document.getElementById('shell'),
  chatList: document.getElementById('chat-list'),
  empty: document.getElementById('empty-chat'),
  active: document.getElementById('active-chat'),
  messages: document.getElementById('messages'),
  search: document.getElementById('search'),
  text: document.getElementById('text'),
  typing: document.getElementById('typing'),
  scrollFab: document.getElementById('scroll-fab'),
};

let lastTap = { id: null, at: 0 };
let suppressBubbleClick = false;
let bubbleMenuTimer = null;

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
}

function activeChat() {
  return state.chats.find((chat) => chat.id === state.activeId) || null;
}

async function boot() {
  if (!getToken() && !(await restoreSession())) {
    location.replace('/');
    return;
  }
  try {
    const me = await ensureAppOpen();
    if (!me) return;
    document.body.classList.add('app-awakened');
    if (me.user.role === 'admin') {
      location.replace('/admin');
      return;
    }
    state.me = me.user;
    state.settings = me.settings;
    rememberAccount(me.user, me.token || getToken());
    applyTheme(me.settings.theme);
    applyBubbleDensity(me.settings.bubbleDensity);
    renderMe();
    playAppEnter();
    setNatalLook(Boolean(me.natalEnabled));
    if (me.natalEnabled) await showNatalWelcome();
    startSantaVisits(Boolean(me.santaEnabled));
    await refreshChats();
    connect();
    await revealPendingLetters();
    refreshMailboxCount().catch(() => {});
    await ensureNotificationPermission();
    const wanted = Number(new URLSearchParams(location.search).get('chat'));
    if (wanted) openChat(wanted);
  } catch (err) {
    if (err.status === 401) {
      setToken(null);
      location.replace('/');
      return;
    }
    els.chatList.innerHTML = '<div class="loading-block">Não foi possível abrir as conversas. Toque para tentar de novo.</div>';
    els.chatList.onclick = () => location.reload();
  }
}

function renderMe() {
  document.getElementById('me-name').textContent = state.me.displayName;
  document.getElementById('me-user').textContent = `@${state.me.username}`;
  renderAvatar(document.getElementById('me-avatar'), state.me);
}

async function refreshChats() {
  const data = await api('/api/chats');
  state.chatsSealed = Boolean(data.chatsSealed);
  state.restoreRequested = Boolean(data.restoreRequested);
  state.chats = data.chats;
  renderChatList();
  if (state.activeId) {
    renderHeader();
    renderPinBar();
  }
}

function renderChatList() {
  renderFolderBar();
  const q = els.search.value.trim().toLowerCase();
  const items = state.chats.filter((chat) => {
    if (state.folderFilter === 'arquivadas') {
      if (!chat.archived) return false;
    } else if (chat.archived) {
      return false;
    } else if (state.folderFilter !== 'todas' && (chat.folder || '') !== state.folderFilter) {
      return false;
    }
    if (!q) return true;
    const hay = `${chat.title}`.toLowerCase();
    return hay.includes(q);
  });
  els.chatList.replaceChildren();
  if (state.chatsSealed) {
    const empty = document.createElement('div');
    empty.className = 'empty-chat sealed-notice';
    const text = document.createElement('p');
    text.textContent = 'Em caso de alguma informação perdida, entre em contato com o administrador apertando aqui:';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'solid';
    button.textContent = state.restoreRequested ? 'Administrador avisado' : 'Avisar o administrador';
    button.disabled = Boolean(state.restoreRequested);
    button.addEventListener('click', () => requestAdminRestore(button));
    empty.append(text, button);
    els.chatList.appendChild(empty);
    return;
  }
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-chat';
    empty.textContent = q ? 'Nada com esse nome por aqui.' : 'Ainda sem conversas. Toque em + e chame alguém.';
    els.chatList.appendChild(empty);
    return;
  }
  items.forEach((chat, index) => {
    const btn = document.createElement('button');
    btn.className = `chat-item${chat.id === state.activeId ? ' active' : ''}`;
    btn.type = 'button';
    btn.dataset.chatId = String(chat.id);
    if (index < 12) {
      btn.classList.add('stagger-in');
      btn.style.animationDelay = `${Math.min(index, 10) * 28}ms`;
    }
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    renderAvatar(avatar, chat.peer || { displayName: chat.title, online: chat.type === 'group' && chat.onlineCount > 0 });
    const meta = document.createElement('div');
    meta.className = 'meta';
    const row = document.createElement('div');
    row.className = 'row';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = chat.title;
    const time = document.createElement('time');
    time.textContent = chat.lastMessage ? formatTime(chat.lastMessage.createdAt) : '';
    row.append(name, time);
    const preview = document.createElement('div');
    preview.className = 'preview';
    const draft = chat.id === state.activeId ? '' : draftFor(chat.id).trim();
    const typingNames = typingNamesFor(chat.id);
    if (draft) {
      preview.classList.add('draft');
      preview.textContent = `Rascunho: ${draft}`;
    } else if (typingNames.length) {
      preview.classList.add('typing-preview');
      preview.textContent = typingLabelFor(chat.id);
    } else {
      const prefix = chat.lastMessage && chat.lastMessage.senderId === state.me.id ? 'Você: ' : '';
      preview.textContent = chat.lastMessage
        ? `${prefix}${chat.lastMessage.preview}`
        : (chat.peer && chat.peer.username === 'cartas' ? 'Toque para escrever uma carta' : 'Sem mensagens');
    }
    meta.append(row, preview);
    const side = document.createElement('div');
    if (chat.muted) {
      const mute = document.createElement('div');
      mute.title = 'Silenciada';
      mute.setAttribute('aria-label', 'Conversa silenciada');
      mute.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 9v6h3l4 3V6L9 9H6z"/><path d="M16 9l5 6M21 9l-5 6"/></svg>';
      side.appendChild(mute);
    }
    if (chat.chatPinned) {
      const pin = document.createElement('div');
      pin.className = 'pin-mark';
      pin.textContent = 'Fixada';
      side.appendChild(pin);
    }
    if (chat.locked) {
      const lock = document.createElement('div');
      lock.className = 'lock-mark';
      lock.textContent = 'Trancada';
      side.appendChild(lock);
    }
    if (chat.unread) {
      const unread = document.createElement('div');
      unread.className = 'unread';
      unread.textContent = String(chat.unread);
      side.appendChild(unread);
    }
    btn.append(avatar, meta, side);
    btn.addEventListener('click', () => openChat(chat.id));
    els.chatList.appendChild(btn);
  });
}

function connect() {
  state.socket = connectSocket();
  calls.bind(state.socket);
  state.socket.on('call:signal', (payload) => {
    calls.onSignal(payload).catch(() => {});
  });
  state.socket.on('connect_error', () => toast('Sem conexão em tempo real.', 'error'));
  state.socket.on('app:flags', (payload) => {
    setSantaEnabled(Boolean(payload && payload.santaEnabled));
    if (payload && Object.prototype.hasOwnProperty.call(payload, 'natalEnabled')) {
      setNatalLook(Boolean(payload.natalEnabled));
    }
  });
  state.socket.on('letter:new', () => {
    if (state.chatsSealed) return;
    revealPendingLetters().catch(() => {});
    refreshMailboxCount().catch(() => {});
  });
  state.socket.on('disconnect', () => {
    if (calls.active()) calls.hangup(false);
  });
  state.socket.on('chats:restored', () => {
    refreshChats()
      .then(() => refreshMailboxCount())
      .then(() => revealPendingLetters())
      .catch(() => {});
  });
  state.socket.on('message:new', (message) => {
    if (state.chatsSealed) return;
    onIncoming(message);
  });
  state.socket.on('message:updated', (message) => {
    if (message.chatId !== state.activeId) return;
    const index = state.messages.findIndex((item) => item.id === message.id);
    if (index >= 0) state.messages[index] = { ...state.messages[index], ...message };
    else state.messages.push(message);
    renderMessages(false);
  });
  state.socket.on('message:expired', (payload) => {
    if (payload.chatId !== state.activeId) return;
    const node = els.messages.querySelector(`[data-id="${payload.messageId}"]`);
    if (node) {
      node.classList.add('expiring');
      setTimeout(() => {
        state.messages = state.messages.filter((item) => item.id !== payload.messageId);
        renderMessages(false);
      }, 380);
      return;
    }
    state.messages = state.messages.filter((item) => item.id !== payload.messageId);
    renderMessages(false);
  });
  state.socket.on('message:edited', (payload) => {
    if (payload.chatId === state.activeId) applyEditedMessage(payload);
    refreshChats().catch(() => {});
  });
  state.socket.on('message:deleted', (payload) => {
    if (payload.scope === 'all' && payload.chatId === state.activeId) {
      const found = state.messages.find((item) => item.id === payload.messageId);
      if (found) {
        found.deletedForAll = true;
        found.content = null;
        found.attachmentPath = null;
        found.reactions = [];
        renderMessages(false);
      }
    }
    const chat = state.chats.find((item) => item.id === payload.chatId);
    if (chat && chat.pinned && chat.pinned.id === payload.messageId) {
      chat.pinned = null;
      if (payload.chatId === state.activeId) renderPinBar();
    }
    refreshChats().catch(() => {});
  });
  state.socket.on('receipt:delivered', (payload) => updateReceipt(payload, 'delivered'));
  state.socket.on('receipt:read', (payload) => {
    if (payload.chatId !== state.activeId) return;
    state.messages.forEach((message) => {
      if (!payload.messageIds.includes(message.id)) return;
      const receipt = message.receipts.find((item) => item.userId === payload.readerId);
      if (receipt) {
        receipt.seenAt = payload.seenAt;
        receipt.deliveredAt = receipt.deliveredAt || payload.seenAt;
      }
      if (message.senderId === state.me.id) message.status = statusOf(message);
    });
    softUpdateTicks();
  });
  state.socket.on('typing', (payload) => {
    noteTyping(payload);
  });
  state.socket.on('message:reaction', (payload) => {
    if (!payload || payload.chatId !== state.activeId) return;
    const found = state.messages.find((item) => item.id === payload.messageId);
    if (!found) return;
    const before = (found.reactions || []).reduce((sum, item) => sum + (item.count || 0), 0);
    const next = payload.reactions || [];
    const grown = next.find((item) => {
      const previous = (found.reactions || []).find((old) => old.emoji === item.emoji);
      return (item.count || 0) > (previous ? previous.count || 0 : 0);
    });
    found.reactions = next;
    if (grown && next.reduce((sum, item) => sum + (item.count || 0), 0) > before) burstReaction(grown.emoji);
    const bubble = els.messages.querySelector(`[data-id="${payload.messageId}"]`);
    if (bubble) {
      paintReactions(bubble, found);
      bubble.classList.remove('react-pop');
      void bubble.offsetWidth;
      bubble.classList.add('react-pop');
      const box = els.messages;
      if (box.scrollHeight - box.scrollTop - box.clientHeight < 180) stickMessagesToLatest();
    } else {
      renderMessages(false);
    }
  });
  state.socket.on('chat:pinned', (payload) => {
    if (!payload) return;
    const chat = state.chats.find((item) => item.id === payload.chatId);
    if (chat) chat.pinned = payload.pinned || null;
    if (payload.chatId === state.activeId) renderPinBar();
  });
  state.socket.on('presence:update', (payload) => {
    const active = activeChat();
    const wasOfflinePeer = active
      && active.peer
      && active.peer.id === payload.userId
      && !active.peer.online
      && payload.online;
    state.chats.forEach((chat) => {
      if (chat.peer && chat.peer.id === payload.userId) {
        chat.peer.online = payload.online;
        chat.peer.lastSeenAt = payload.lastSeenAt;
        if (payload.lastSeenHidden !== undefined) chat.peer.lastSeenHidden = payload.lastSeenHidden;
        if (payload.statusText !== undefined) chat.peer.statusText = payload.statusText;
      }
      chat.members.forEach((member) => {
        if (member.id === payload.userId) {
          member.online = payload.online;
          member.lastSeenAt = payload.lastSeenAt;
          if (payload.statusText !== undefined) member.statusText = payload.statusText;
        }
      });
      chat.onlineCount = chat.members.filter((member) => member.online).length;
    });
    renderChatList();
    renderHeader();
    if (wasOfflinePeer) {
      const status = document.getElementById('chat-status');
      if (status) {
        status.classList.remove('just-online');
        void status.offsetWidth;
        status.classList.add('just-online');
      }
    }
  });
  state.socket.on('single-view:opened', (payload) => {
    if (payload.chatId !== state.activeId || payload.userId !== state.me.id) return;
    const message = state.messages.find((item) => item.id === payload.messageId);
    if (message && message.singleView) {
      message.singleView.openedByMe = true;
      message.singleView.available = false;
      renderMessages(false);
    }
  });
  state.socket.on('chat:updated', async (payload) => {
    await refreshChats().catch(() => {});
    if (payload && payload.chatId === state.activeId) {
      if (typeof payload.disappearSeconds === 'number') {
        const chat = activeChat();
        if (chat) chat.disappearSeconds = payload.disappearSeconds;
      }
      applyWallpaper();
      renderHeader();
    }
  });
}

function statusOf(message) {
  const others = (message.receipts || []).filter((item) => item.userId !== message.senderId);
  if (others.length && others.every((item) => item.seenAt)) return 'seen';
  if (others.some((item) => item.deliveredAt)) return 'delivered';
  return 'sent';
}

function updateReceipt(payload, kind) {
  if (payload.chatId !== state.activeId) return;
  const message = state.messages.find((item) => item.id === payload.messageId);
  if (!message) return;
  const receipt = message.receipts.find((item) => item.userId === payload.userId);
  if (receipt && kind === 'delivered') receipt.deliveredAt = payload.deliveredAt;
  if (message.senderId === state.me.id) message.status = statusOf(message);
  softUpdateTicks();
  const ticks = els.messages.querySelector(`[data-id="${message.id}"] .ticks`);
  if (ticks) popTicks(ticks);
}

function softUpdateTicks() {
  state.messages.forEach((message) => {
    if (message.senderId !== state.me.id || message.deletedForAll) return;
    const bubble = els.messages.querySelector(`[data-id="${message.id}"]`);
    if (!bubble) return;
    const ticks = bubble.querySelector('.ticks');
    if (!ticks) return;
    const status = message.pending ? 'pending' : message.status || 'sent';
    if (ticks.dataset.status === status) return;
    ticks.dataset.status = status;
    ticks.title = receiptTitle(message);
    ticks.innerHTML = tickSvg(status);
    ticks.classList.add('tick-pop');
  });
}

function motionKind(message) {
  const mine = message.senderId === state.me.id;
  if (message.type === 'sticker') return mine ? 'sticker-out' : 'sticker';
  return mine ? 'out' : 'in';
}

function adoptOutgoing(tempId, realMessage) {
  const index = state.messages.findIndex((item) => item.id === tempId || item.id === realMessage.id);
  state.messages = state.messages.filter((item) => item.id !== tempId && item.id !== realMessage.id);
  if (index >= 0) state.messages.splice(Math.min(index, state.messages.length), 0, realMessage);
  else state.messages.push(realMessage);
  state.renderedIds.delete(String(tempId));
  state.renderedIds.add(String(realMessage.id));
  const tempNode = tempId ? els.messages.querySelector(`[data-id="${String(tempId)}"]`) : null;
  const realNode = els.messages.querySelector(`[data-id="${String(realMessage.id)}"]`);
  const node = tempNode || realNode;
  if (!node) {
    renderMessages(true, { force: true });
    return;
  }
  node.dataset.id = String(realMessage.id);
  node.dataset.status = realMessage.status || 'sent';
  const ticks = node.querySelector('.ticks');
  if (ticks) {
    ticks.dataset.status = realMessage.status || 'sent';
    ticks.title = receiptTitle(realMessage);
    ticks.innerHTML = tickSvg(realMessage.status || 'sent');
    popTicks(ticks);
  }
  if (tempNode && realNode && tempNode !== realNode) realNode.remove();
}

async function onIncoming(message) {
  const mine = message.senderId === state.me.id;
  if (!mine) noteMessageMoment(message);
  if (message.chatId === state.activeId) {
    const last = state.messages[state.messages.length - 1];
    if (last && typeof last.id === 'number' && typeof message.id === 'number' && message.id > last.id + 1) {
      openChat(state.activeId);
      return;
    }
    const pending = mine
      ? state.messages.find((item) => String(item.id).startsWith('tmp-') && item.type === message.type && (item.content || '') === (message.content || ''))
      : null;
    if (pending) {
      adoptOutgoing(pending.id, message);
    } else if (state.messages.some((item) => item.id === message.id)) {
      const current = state.messages.find((item) => item.id === message.id);
      Object.assign(current, message);
      softUpdateTicks();
    } else {
      state.messages.push(message);
      renderMessages(true, { force: true });
      const live = els.messages.querySelector(`[data-id="${String(message.id)}"]`);
      if (live) {
        playBubbleMotion(live, motionKind(message));
        if (!mine) pulseNode(live);
      }
    }
    if (!mine) markRead(message.chatId);
    if (activeChat()?.peer?.username === 'cartas') syncLetterPeople().catch(() => {});
  }
  await refreshChats();
  if (!mine) {
    const row = els.chatList.querySelector(`[data-chat-id="${message.chatId}"]`);
    if (row) pulseNode(row);
  }
  if (mine) return;
  const chat = state.chats.find((item) => item.id === message.chatId);
  if (chat && chat.muted) return;
  playNotifySound(state.settings.notifySound);
  notifyMessage({
    chatId: message.chatId,
    enabled: state.settings.desktopNotifications,
  });
}

function chatUnlockKey(chatId) {
  return `lua_chat_${chatId}`;
}

function askChatCode() {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'gate';
    const card = document.createElement('form');
    card.className = 'gate-card';
    card.innerHTML = '<h2>Conversa trancada</h2><p>Digite o código deste aparelho para abrir.</p>';
    const input = document.createElement('input');
    input.type = 'password';
    input.inputMode = 'numeric';
    input.autocomplete = 'off';
    input.required = true;
    const button = document.createElement('button');
    button.className = 'primary';
    button.type = 'submit';
    button.textContent = 'Abrir';
    card.append(input, button);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
    input.focus();
    card.addEventListener('submit', (event) => {
      event.preventDefault();
      const code = input.value;
      wrap.remove();
      resolve(code);
    });
  });
}

async function ensureChatUnlocked(chatId) {
  const chat = state.chats.find((item) => item.id === chatId);
  if (!chat || !chat.locked) return true;
  try {
    if (sessionStorage.getItem(chatUnlockKey(chatId)) === '1') return true;
  } catch {
    /* segue para o código */
  }
  const code = await askChatCode();
  try {
    await api(`/api/chats/${chatId}/unlock-chat`, { method: 'POST', json: { code } });
    try { sessionStorage.setItem(chatUnlockKey(chatId), '1'); } catch { /* memória da aba basta nesta sessão */ }
    return true;
  } catch (err) {
    toast(err.message, 'error');
    return false;
  }
}

function externalHref(url) {
  try {
    const parsed = new URL(String(url || ''));
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
  } catch {
    /* link recusado */
  }
  return '#';
}

async function revealPendingLetters() {
  if (state.chatsSealed) return;
  if (state.revealingLetters) {
    state.lettersQueued = true;
    return;
  }
  state.revealingLetters = true;
  try {
    const data = await api('/api/letters/pending');
    if (!data.letters || !data.letters.length) return;
    await showPendingLetters(data.letters, async (letter) => {
      const opened = await api(`/api/letters/${letter.id}/open`, { method: 'POST', json: {} });
      return opened.letter;
    }, (letter) => saveLetterToGallery(letter));
    playMoonHeart('Carta guardada');
    refreshMailboxCount().catch(() => {});
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    state.revealingLetters = false;
    if (state.lettersQueued) {
      state.lettersQueued = false;
      revealPendingLetters().catch(() => {});
    }
  }
}

async function openChat(chatId) {
  if (!(await ensureChatUnlocked(chatId))) return;
  if (state.editing) cancelEdit();
  if (state.activeId && state.activeId !== chatId) saveDraft(state.activeId, els.text.value);
  state.activeId = chatId;
  state.unreadMark = { chatId, count: Number((state.chats.find((item) => item.id === chatId) || {}).unread) || 0, beforeId: null };
  state.typers = new Map();
  state.renderedIds = new Set();
  state.hasMore = true;
  state.loadingOlder = false;
  clearReply();
  clearSelection(false);
  closeChatSearch();
  hideLetterPeople();
  restoreDraft(chatId);
  els.typing.replaceChildren();
  els.shell.classList.add('chat-open');
  els.empty.classList.add('hidden');
  els.active.classList.remove('hidden');
  els.active.style.display = 'flex';
  els.active.classList.remove('chat-enter');
  void els.active.offsetWidth;
  els.active.classList.add('chat-enter');
  state.openingChatUntil = Date.now() + 950;
  playChatOpenFlare();
  renderChatList();
  renderHeader();
  renderPinBar();
  applyWallpaper();
  applyChatTheme();
  els.messages.innerHTML = '<div class="loading-block"><div class="spinner"></div></div>';
  syncScrollFab();
  if (state.socket) state.socket.emit('chat:join', { chatId });
  try {
    const data = await api(`/api/messages/chat/${chatId}?limit=60`);
    if (state.activeId !== chatId) return;
    state.messages = data.messages;
    const opened = state.chats.find((item) => item.id === chatId);
    if (opened && opened.peer && opened.peer.username === 'cartas' && !state.messages.length) {
      const hello = await api('/api/letters/hello', { method: 'POST', json: { chatId } });
      if (state.activeId !== chatId) return;
      state.messages = hello.messages || [];
    }
    state.hasMore = data.messages.length >= 60;
    resolveUnreadMark();
    renderMessages(true, { opening: true });
    syncLetterPeople().catch(() => {});
    // Deixa a entrada das bolhas terminar antes de re-render por leitura/lista.
    window.setTimeout(() => {
      if (state.activeId !== chatId) return;
      markRead(chatId).catch(() => {});
      refreshChats().catch(() => {});
    }, 720);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function chatStillOpening() {
  return Date.now() < (state.openingChatUntil || 0);
}

function playChatOpenFlare() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  els.active.querySelectorAll('.chat-open-flare').forEach((node) => node.remove());
  const flare = document.createElement('div');
  flare.className = 'chat-open-flare';
  els.active.appendChild(flare);
  setTimeout(() => flare.remove(), 900);
}

function applyWallpaper() {
  const chat = activeChat();
  const box = els.messages;
  box.className = 'messages';
  const id = chat && chat.wallpaper && chat.wallpaper !== 'none' ? chat.wallpaper : '';
  if (id) box.classList.add(`wp-${id}`);
}

async function loadOlderMessages() {
  if (!state.activeId || state.loadingOlder || !state.hasMore || !state.messages.length) return;
  const first = state.messages[0];
  if (!first || typeof first.id !== 'number') return;
  state.loadingOlder = true;
  const box = els.messages;
  const prevHeight = box.scrollHeight;
  const prevTop = box.scrollTop;
  try {
    const data = await api(`/api/messages/chat/${state.activeId}?before=${first.id}&limit=60`);
    const older = data.messages || [];
    state.hasMore = older.length >= 60;
    if (!older.length) {
      state.hasMore = false;
      return;
    }
    const existing = new Set(state.messages.map((item) => item.id));
    const merged = older.filter((item) => !existing.has(item.id));
    const previousFirst = first.id;
    state.messages = [...merged, ...state.messages];
    if (state.unreadMark && state.unreadMark.beforeId === previousFirst) {
      state.unreadMark.beforeId = null;
      resolveUnreadMark();
    }
    renderMessages(false);
    box.scrollTop = box.scrollHeight - prevHeight + prevTop;
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    state.loadingOlder = false;
  }
}

async function markRead(chatId) {
  try {
    await api(`/api/messages/chat/${chatId}/read`, { method: 'POST', json: {} });
  } catch {
    /* ignore */
  }
}

function headerStatus(peer) {
  const full = lastSeenLabel(peer);
  if (!window.matchMedia('(max-width: 480px)').matches) return full;
  if (peer.online) return 'online';
  if (full.includes('agora')) return 'visto agora';
  if (full.includes('recentemente')) return 'visto há pouco';
  const time = full.replace('visto por último às ', '');
  return time && time !== full ? `visto ${time}` : full;
}

function hideLetterPeople() {
  const panel = document.getElementById('letter-people');
  if (panel) {
    panel.classList.add('hidden');
    panel.replaceChildren();
  }
  if (els.text && els.text.placeholder !== 'Escreva algo…' && activeChat()?.peer?.username !== 'cartas') {
    els.text.placeholder = 'Escreva algo…';
  }
}

async function syncLetterPeople() {
  const chat = activeChat();
  const panel = document.getElementById('letter-people');
  if (!panel) return;
  if (!chat || chat.peer?.username !== 'cartas') {
    hideLetterPeople();
    if (els.text) els.text.placeholder = 'Escreva algo…';
    return;
  }
  const data = await api('/api/letters/session');
  if (state.activeId !== chat.id) return;
  if (data.step === 'style') {
    renderLetterStyles(panel);
    els.text.placeholder = 'Número ou nome do estilo';
    return;
  }
  if (data.step === 'customize') {
    if (panel.dataset.step === 'customize' && panel.querySelector('.letter-custom')) return;
    renderLetterCustom(panel, data);
    els.text.placeholder = 'Ou escreva preencher automático';
    return;
  }
  if (data.step !== 'recipient') {
    panel.classList.add('hidden');
    panel.replaceChildren();
    panel.dataset.step = data.step || '';
    els.text.placeholder = 'Escreva o texto da carta';
    return;
  }
  els.text.placeholder = 'Ou escreva cancelar';
  const query = panel.querySelector('input')?.value || '';
  panel.classList.remove('hidden');
  panel.dataset.step = 'recipient';
  panel.replaceChildren();
  const title = document.createElement('h3');
  title.textContent = 'Para quem é a carta?';
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = 'Buscar pessoa';
  search.value = query;
  search.setAttribute('aria-label', 'Buscar pessoa');
  const scroll = document.createElement('div');
  scroll.className = 'letter-people-scroll';
  const table = document.createElement('table');
  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  ['Nome'].forEach((label) => {
    const cell = document.createElement('th');
    cell.textContent = label;
    headRow.appendChild(cell);
  });
  head.appendChild(headRow);
  const body = document.createElement('tbody');
  const people = Array.isArray(data.people) ? data.people : [];
  const drawRows = () => {
    const term = search.value.trim().toLowerCase();
    body.replaceChildren();
    const visible = people.filter((person) => {
      const name = `${person.displayName || ''} ${person.self ? 'eu mim voce' : ''}`.toLowerCase();
      return !term || name.includes(term);
    });
    if (!visible.length) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 1;
      cell.textContent = people.length ? 'Ninguém com esse nome.' : 'Não há outras pessoas cadastradas.';
      row.appendChild(cell);
      body.appendChild(row);
      return;
    }
    visible.forEach((person) => {
      const row = document.createElement('tr');
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.setAttribute('aria-label', person.self ? 'Enviar carta para você' : `Enviar carta para ${person.displayName}`);
      const nameCell = document.createElement('td');
      const wrap = document.createElement('div');
      wrap.className = 'letter-person';
      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      renderAvatar(avatar, person);
      const name = document.createElement('span');
      name.textContent = person.displayName;
      wrap.append(avatar, name);
      nameCell.appendChild(wrap);
      row.append(nameCell);
      const choose = () => chooseLetterPerson(person);
      row.addEventListener('click', choose);
      row.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          choose();
        }
      });
      body.appendChild(row);
    });
  };
  search.addEventListener('input', drawRows);
  table.append(head, body);
  scroll.appendChild(table);
  panel.append(title, search, scroll);
  drawRows();
  if (query) search.focus();
}

function sendLetterChoice(text) {
  if (!state.activeId || state.letterChoosing) return;
  state.letterChoosing = true;
  els.text.value = text;
  sendText().finally(() => {
    state.letterChoosing = false;
  });
}

function renderLetterStyles(panel) {
  panel.classList.remove('hidden');
  panel.dataset.step = 'style';
  panel.replaceChildren();
  const title = document.createElement('h3');
  title.textContent = 'Como vai ser a carta?';
  const list = document.createElement('div');
  list.className = 'letter-choice-list';
  [
    ['1', 'Carta decorada'],
    ['2', 'Carta com corações'],
    ['3', 'Papel antigo'],
    ['4', 'Carta da noite'],
    ['5', 'Carta com flores'],
  ].forEach(([value, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ghost';
    button.textContent = label;
    button.addEventListener('click', () => sendLetterChoice(value));
    list.appendChild(button);
  });
  panel.append(title, list);
}

function customField(label, name, value, placeholder) {
  const wrap = document.createElement('label');
  wrap.className = 'letter-custom-field';
  const caption = document.createElement('span');
  caption.textContent = label;
  const input = document.createElement('input');
  input.name = name;
  input.value = value || '';
  input.placeholder = placeholder || 'Opcional';
  input.maxLength = name === 'postscript' || name === 'signature' ? 120 : 80;
  wrap.append(caption, input);
  return wrap;
}

function customSelect(label, name, value, options) {
  const wrap = document.createElement('label');
  wrap.className = 'letter-custom-field';
  const caption = document.createElement('span');
  caption.textContent = label;
  const select = document.createElement('select');
  select.name = name;
  options.forEach(([id, text]) => {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = text;
    if (id === value) option.selected = true;
    select.appendChild(option);
  });
  wrap.append(caption, select);
  return wrap;
}

function readLetterCustom(panel) {
  const value = (name) => panel.querySelector(`[name="${name}"]`)?.value || '';
  return {
    title: value('title'),
    greeting: value('greeting'),
    signature: value('signature'),
    dedication: value('dedication'),
    place: value('place'),
    dateLine: value('dateLine'),
    postscript: value('postscript'),
    ink: value('ink'),
    seal: value('seal'),
    frame: value('frame'),
    font: value('font'),
    align: value('align'),
    showDate: value('showDate') !== 'nao',
  };
}

function previewExtras(panel, data, auto) {
  const defaults = data.defaults || {};
  if (auto) return { ...defaults };
  const typed = readLetterCustom(panel);
  return {
    ...defaults,
    ...typed,
    title: typed.title || defaults.title,
    greeting: typed.greeting || defaults.greeting,
    signature: typed.signature || defaults.signature,
    dateLine: typed.dateLine || defaults.dateLine,
    showDate: typed.showDate,
  };
}

function paintLetterPreview(panel, data, auto) {
  const image = panel.querySelector('.letter-preview img');
  if (!image) return;
  image.src = drawLetterImage({
    body: data.body || '',
    style: data.style,
    styleLabel: data.styleLabel,
    extras: previewExtras(panel, data, auto),
    sender: { displayName: data.senderName || '' },
    recipient: { displayName: data.recipientName || '' },
  });
}

function fillLetterDefaults(panel, data) {
  const defaults = data.defaults || {};
  Object.entries({
    signature: defaults.signature,
    greeting: defaults.greeting,
    title: defaults.title,
    dateLine: defaults.dateLine,
    seal: defaults.seal,
    showDate: 'sim',
    ink: 'padrao',
    frame: 'estilo',
    font: 'classica',
    align: 'esquerda',
  }).forEach(([name, value]) => {
    const field = panel.querySelector(`[name="${name}"]`);
    if (field && value) field.value = value;
  });
  ['dedication', 'place', 'postscript'].forEach((name) => {
    const field = panel.querySelector(`[name="${name}"]`);
    if (field) field.value = '';
  });
}

async function finishLetterFromPanel(auto) {
  if (!state.activeId || state.letterChoosing) return;
  const panel = document.getElementById('letter-people');
  if (auto) {
    fillLetterDefaults(panel, state.letterDraft || {});
    paintLetterPreview(panel, state.letterDraft || {}, true);
    toast('Prévia preenchida. Confira a carta e toque em Enviar carta.');
    return;
  }
  state.letterChoosing = true;
  try {
    await api('/api/letters/finish', {
      method: 'POST',
      json: { chatId: state.activeId, auto: false, extras: readLetterCustom(panel) },
    });
    panel.dataset.step = '';
    await refreshChats();
    syncLetterPeople().catch(() => {});
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    state.letterChoosing = false;
  }
}

function renderLetterCustom(panel, data) {
  const defaults = data.defaults || {};
  state.letterDraft = data;
  panel.classList.remove('hidden');
  panel.dataset.step = 'customize';
  panel.replaceChildren();
  const title = document.createElement('h3');
  title.textContent = 'Personalizar carta';
  const help = document.createElement('p');
  help.className = 'muted';
  help.textContent = 'Confira a prévia antes de enviar. O que ficar em branco eu preencho sozinho.';
  const preview = document.createElement('div');
  preview.className = 'letter-preview';
  const previewImage = document.createElement('img');
  previewImage.alt = 'Prévia da carta';
  preview.appendChild(previewImage);
  const form = document.createElement('div');
  form.className = 'letter-custom';
  form.append(
    customField('Assinatura', 'signature', '', 'Ex.: Assinado, SEU'),
    customField('Saudação', 'greeting', '', defaults.greeting || 'Para quem recebe'),
    customField('Título', 'title', '', defaults.title || 'Carta'),
    customField('Dedicatória', 'dedication', '', 'Uma linha curta'),
    customField('Local', 'place', '', 'Cidade, se quiser'),
    customField('Data', 'dateLine', '', defaults.dateLine || ''),
    customField('P.S.', 'postscript', '', 'Um recado no fim da carta'),
    customSelect('Mostrar data', 'showDate', 'sim', [['sim', 'Sim'], ['nao', 'Não']]),
    customSelect('Tinta', 'ink', 'padrao', [['padrao', 'Padrão do estilo'], ['vinho', 'Vinho'], ['azul', 'Azul'], ['dourado', 'Dourado'], ['clara', 'Clara']]),
    customSelect('Selo', 'seal', defaults.seal || 'estrela', [['coracao', 'Coração'], ['estrela', 'Estrela'], ['lua', 'Lua'], ['flor', 'Flor'], ['nenhum', 'Sem selo']]),
    customSelect('Moldura', 'frame', 'estilo', [['estilo', 'Do estilo'], ['simples', 'Simples'], ['dupla', 'Dupla'], ['nenhuma', 'Sem moldura']]),
    customSelect('Letra', 'font', 'classica', [['classica', 'Clássica'], ['maquina', 'Máquina'], ['manuscrita', 'Manuscrita']]),
    customSelect('Texto', 'align', 'esquerda', [['esquerda', 'À esquerda'], ['centro', 'Centralizado']])
  );
  const actions = document.createElement('div');
  actions.className = 'letter-custom-actions';
  const auto = document.createElement('button');
  auto.type = 'button';
  auto.className = 'solid';
  auto.textContent = 'Preencher Automático';
  auto.addEventListener('click', () => finishLetterFromPanel(true));
  const send = document.createElement('button');
  send.type = 'button';
  send.className = 'ghost';
  send.textContent = 'Enviar carta';
  send.addEventListener('click', () => finishLetterFromPanel(false));
  actions.append(auto, send);
  panel.append(title, help, preview, form, actions);
  const refresh = () => paintLetterPreview(panel, data, false);
  form.addEventListener('input', refresh);
  form.addEventListener('change', refresh);
  refresh();
}

async function saveLetterToGallery(letter) {
  try {
    const result = await downloadLetterImage(letter);
    if (result === 'cancelled') return;
    await api(`/api/letters/${letter.id}/gallery`, { method: 'POST', json: { saved: true } });
    toast(result === 'shared' ? 'Carta pronta para salvar na galeria.' : 'Carta salva na galeria.');
    refreshMailboxCount().catch(() => {});
  } catch (err) {
    toast(err.message || 'Não foi possível salvar a carta.', 'error');
  }
}

function chooseLetterPerson(person) {
  if (!person || !state.activeId || state.letterChoosing) return;
  state.letterChoosing = true;
  els.text.value = person.self ? 'eu' : person.displayName;
  sendText().finally(() => {
    state.letterChoosing = false;
  });
}

function renderHeader() {
  const chat = activeChat();
  if (!chat) return;
  document.getElementById('chat-name').textContent = chat.title;
  renderAvatar(document.getElementById('chat-avatar'), chat.peer || { displayName: chat.title });
  const status = document.getElementById('chat-status');
  if (chat.type === 'direct' && chat.peer) {
    const note = (chat.peer.statusText || '').trim();
    status.textContent = note ? `${note} · ${headerStatus(chat.peer)}` : headerStatus(chat.peer);
  } else status.textContent = `${chat.memberCount} membros · ${chat.onlineCount} online`;
  if (chat.disappearSeconds) {
    status.textContent = `${status.textContent} · temporárias`;
  }
  document.getElementById('btn-members').classList.toggle('hidden', chat.type !== 'group');
  document.getElementById('btn-call').classList.toggle('hidden', chat.type !== 'direct');
  document.getElementById('btn-mute').title = chat.muted ? 'Notificações pausadas' : 'Silenciar conversa';
  document.getElementById('btn-mute').classList.toggle('muted-on', Boolean(chat.muted));
}

function expireLabel(expiresAt) {
  if (!expiresAt) return '';
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return 'expira já';
  if (ms < 60_000) return 'expira em instantes';
  if (ms < 3_600_000) return `expira em ${Math.ceil(ms / 60_000)} min`;
  if (ms < 86_400_000) return `expira em ${Math.ceil(ms / 3_600_000)} h`;
  return `expira em ${Math.ceil(ms / 86_400_000)} d`;
}

function renderLinkPreview(preview) {
  if (!preview || !preview.url) return null;
  const a = document.createElement('a');
  a.className = `link-preview${preview.image ? '' : ' no-image'}`;
  a.href = preview.url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  if (preview.image) {
    const img = document.createElement('img');
    img.src = preview.image;
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    a.appendChild(img);
  }
  const body = document.createElement('div');
  body.className = 'lp-body';
  const site = document.createElement('div');
  site.className = 'lp-site';
  site.textContent = preview.site || '';
  const title = document.createElement('div');
  title.className = 'lp-title';
  title.textContent = preview.title || preview.url;
  body.append(site, title);
  if (preview.description) {
    const desc = document.createElement('div');
    desc.className = 'lp-desc';
    desc.textContent = preview.description;
    body.appendChild(desc);
  }
  a.appendChild(body);
  return a;
}

function tickSvg(status) {
  const color = status === 'seen' ? '#53b7ff' : 'currentColor';
  if (status === 'pending') {
    return '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor"/><path d="M8 5v3.2l2 1.2" fill="none" stroke="currentColor"/></svg>';
  }
  if (status === 'sent') {
    return `<svg viewBox="0 0 16 12"><path d="M2 6.5l3 3 6-7" fill="none" stroke="${color}" stroke-width="1.6"/></svg>`;
  }
  return `<svg viewBox="0 0 20 12"><path d="M1.5 6.5l3 3 6-7" fill="none" stroke="${color}" stroke-width="1.6"/><path d="M7 6.5l3 3 6-7" fill="none" stroke="${color}" stroke-width="1.6"/></svg>`;
}

function renderMessages(scroll, options = {}) {
  if (chatStillOpening() && !options.opening && !options.force && !scroll) {
    softUpdateTicks();
    syncScrollFab();
    return;
  }
  const chat = activeChat();
  const wallpaperClass = [...els.messages.classList].filter((name) => name.startsWith('wp-'));
  els.messages.replaceChildren();
  els.messages.className = 'messages';
  wallpaperClass.forEach((name) => els.messages.classList.add(name));
  const opening = Boolean(options.opening);
  if (opening) els.messages.classList.add('opening');
  if (!state.messages.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-chat';
    empty.innerHTML = '<strong>Comece a conversa</strong><p>Mande um oi, um áudio ou uma figurinha. A primeira mensagem já fica salva.</p>';
    els.messages.appendChild(empty);
    return;
  }
  if (state.hasMore) {
    const older = document.createElement('div');
    older.className = 'load-older';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = state.loadingOlder ? 'Carregando…' : 'Ver mensagens anteriores';
    btn.disabled = state.loadingOlder;
    btn.addEventListener('click', () => loadOlderMessages());
    older.appendChild(btn);
    els.messages.appendChild(older);
  }
  let previousCreatedAt = null;
  const visibleStart = Math.max(0, state.messages.length - 18);
  const alreadySeeded = state.renderedIds.size > 0;
  const unreadBefore = state.unreadMark && state.unreadMark.chatId === state.activeId
    ? state.unreadMark.beforeId
    : null;
  const albumSkip = new Set();
  state.messages.forEach((message, index) => {
    if (albumSkip.has(message.id)) return;
    if (!sameCalendarDay(previousCreatedAt, message.createdAt)) {
      const chip = document.createElement('div');
      chip.className = 'day-chip';
      chip.textContent = formatDayLabel(message.createdAt);
      els.messages.appendChild(chip);
    }
    previousCreatedAt = message.createdAt;
    if (unreadBefore && message.id === unreadBefore) {
      const divider = document.createElement('div');
      divider.className = 'unread-divider';
      divider.textContent = 'Mensagens não lidas';
      els.messages.appendChild(divider);
    }
    const bubble = document.createElement('article');
    const mine = message.senderId === state.me.id;
    bubble.className = `bubble ${mine ? 'out' : 'in'}`;
    const isFresh = !opening && alreadySeeded && !state.renderedIds.has(String(message.id));
    if (isFresh) bubble.classList.add('fresh');
    if (opening && index >= visibleStart) {
      bubble.style.animationDelay = `${(index - visibleStart) * 28}ms`;
    }
    state.renderedIds.add(String(message.id));
    if (state.searchQuery && String(message.id) === String(state.searchHits[state.searchIndex]?.id)) {
      bubble.classList.add('search-hit');
    }
    bubble.dataset.id = String(message.id);
    bubble.dataset.status = message.pending ? 'pending' : (message.status || 'sent');
    if (message.type === 'notice' || message.type === 'call') bubble.classList.add(message.type);
    if (state.selectedIds.has(message.id)) bubble.classList.add('selected');
    if (message.forwarded && !message.deletedForAll) {
      const forwarded = document.createElement('div');
      forwarded.className = 'forwarded';
      forwarded.textContent = 'Encaminhada';
      bubble.appendChild(forwarded);
    }
    if (message.replyTo && !message.deletedForAll) {
      const quote = document.createElement('div');
      quote.className = 'quote';
      const who = document.createElement('strong');
      who.textContent = message.replyTo.senderName;
      const snippet = document.createElement('span');
      snippet.textContent = message.replyTo.preview || '';
      quote.append(who, snippet);
      quote.addEventListener('click', (event) => {
        event.stopPropagation();
        if (message.replyTo && message.replyTo.id) jumpToMessage(message.replyTo.id).catch((err) => toast(err.message, 'error'));
      });
      bubble.appendChild(quote);
    }
    if (!mine && chat && chat.type === 'group' && message.sender) {
      const sender = document.createElement('div');
      sender.className = 'sender';
      sender.textContent = message.sender.displayName;
      bubble.appendChild(sender);
    }
    if (message.deletedForAll) {
      const deleted = document.createElement('div');
      deleted.className = 'deleted';
      deleted.textContent = 'Mensagem apagada';
      bubble.appendChild(deleted);
    } else if (message.type === 'text') {
      const jumbo = jumboParts(message.content || '');
      if (jumbo && !state.searchQuery) {
        bubble.classList.add('jumbo');
        bubble.appendChild(renderJumbo(jumbo));
      } else {
        const text = document.createElement('div');
        text.className = 'text';
        fillMessageText(text, message.content || '');
        bubble.appendChild(text);
      }
      const preview = renderLinkPreview(message.linkPreview);
      if (preview) bubble.appendChild(preview);
    } else if (message.type === 'sticker') {
      bubble.classList.add('sticker');
      const img = document.createElement('img');
      img.className = 'sticker';
      img.alt = 'Figurinha';
      img.src = message.attachmentPath
        ? mediaUrl(message.attachmentPath)
        : `/assets/stickers/${message.content || 'oi'}.png`;
      bubble.appendChild(img);
    } else if (message.type === 'image') {
      const album = [];
      if (message.albumId) {
        for (let cursor = index; cursor < state.messages.length; cursor += 1) {
          const item = state.messages[cursor];
          if (item.albumId !== message.albumId || item.type !== 'image' || item.deletedForAll) break;
          album.push(item);
        }
      }
      if (album.length > 1) {
        album.slice(1).forEach((item) => albumSkip.add(item.id));
        const grid = document.createElement('div');
        grid.className = 'album-grid';
        album.forEach((item) => {
          const img = document.createElement('img');
          img.alt = 'Foto do álbum';
          img.src = mediaUrl(item.attachmentPath);
          img.addEventListener('click', () => openImage(img.src));
          grid.appendChild(img);
        });
        bubble.appendChild(grid);
      } else {
        const img = document.createElement('img');
        img.className = 'photo';
        img.alt = 'Foto';
        img.src = mediaUrl(message.attachmentPath);
        img.addEventListener('click', () => openImage(img.src));
        bubble.appendChild(img);
      }
    } else if (message.type === 'file') {
      let info = { name: 'Arquivo', size: 0 };
      try { info = JSON.parse(message.content || '{}'); } catch { /* nome padrão */ }
      const link = document.createElement('a');
      link.className = 'file-card';
      link.href = mediaUrl(message.attachmentPath);
      link.target = '_blank';
      link.rel = 'noopener';
      const strong = document.createElement('strong');
      strong.textContent = info.name || 'Arquivo';
      const span = document.createElement('span');
      span.textContent = info.size ? `${Math.max(1, Math.round(info.size / 1024))} KB · toque para baixar` : 'Toque para baixar';
      link.append(strong, span);
      bubble.appendChild(link);
    } else if (message.type === 'wish') {
      let info = { title: 'Desejo', url: '', note: '' };
      try { info = JSON.parse(message.content || '{}'); } catch { /* cartão simples */ }
      const link = document.createElement('a');
      link.className = 'wish-card';
      link.href = externalHref(info.url);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const strong = document.createElement('strong');
      strong.textContent = info.title || 'Desejo';
      const span = document.createElement('span');
      span.textContent = info.note || info.url || '';
      link.append(strong, span);
      bubble.appendChild(link);
    } else if (message.type === 'audio') {
      bubble.appendChild(renderAudioPlayer(mediaUrl(message.attachmentPath), message.durationMs));
      if (message.transcript) {
        const transcript = document.createElement('div');
        transcript.className = 'transcript';
        transcript.textContent = message.transcript;
        bubble.appendChild(transcript);
      }
    } else if (message.type === 'video') {
      const video = document.createElement('video');
      video.className = 'video-bubble';
      video.controls = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.src = mediaUrl(message.attachmentPath);
      bubble.appendChild(video);
    } else if (message.type === 'location') {
      bubble.appendChild(renderLocation(message.content));
    } else if (message.type === 'notice' || message.type === 'call') {
      const text = document.createElement('div');
      text.className = 'text';
      text.textContent = message.content || (message.type === 'call' ? 'Chamada de voz' : 'Aviso');
      bubble.appendChild(text);
    } else if (message.type === 'single_view_photo') {
      const card = document.createElement('div');
      card.className = 'single-view-card';
      if (mine) card.textContent = 'Foto de visualização única enviada';
      else if (message.singleView && message.singleView.available) {
        card.textContent = 'Foto de visualização única — toque para abrir';
        card.addEventListener('click', () => openSingleView(message));
      } else card.textContent = 'Foto de visualização única já aberta';
      bubble.appendChild(card);
    }
    const foot = document.createElement('div');
    foot.className = 'foot';
    if (message.expiresAt && !message.deletedForAll) {
      const chip = document.createElement('span');
      chip.className = 'expire-chip';
      chip.textContent = `⏱ ${expireLabel(message.expiresAt)}`;
      chip.title = 'Mensagem temporária';
      foot.appendChild(chip);
    }
    if (message.starred && !message.deletedForAll) {
      const star = document.createElement('span');
      star.className = 'star-mark';
      star.textContent = '★';
      star.title = 'Favorita';
      foot.appendChild(star);
    }
    const time = document.createElement('time');
    time.textContent = formatTime(message.createdAt);
    if (message.editedAt && !message.deletedForAll) {
      const edited = document.createElement('span');
      edited.className = 'edited';
      edited.textContent = 'editada';
      foot.appendChild(edited);
    }
    foot.appendChild(time);
    if (mine && !message.deletedForAll) {
      const ticks = document.createElement('span');
      ticks.className = 'ticks';
      const status = message.pending ? 'pending' : message.status || 'sent';
      ticks.dataset.status = status;
      ticks.title = receiptTitle(message);
      ticks.innerHTML = tickSvg(status);
      if (status === 'seen' || status === 'delivered') ticks.classList.add('tick-pop');
      foot.appendChild(ticks);
    }
    bubble.appendChild(foot);
    if (!message.deletedForAll) paintReactions(bubble, message);
    bubble.addEventListener('mousedown', (event) => {
      if (event.detail > 1) event.preventDefault();
    });
    bubble.addEventListener('dblclick', (event) => {
      const current = state.messages.find((item) => String(item.id) === bubble.dataset.id) || message;
      if (current.deletedForAll) return;
      if (event.target.closest('button, input, a, video, .quote, .single-view-card, .audio-player, img.photo, img.sticker')) return;
      event.preventDefault();
      const selection = window.getSelection?.();
      if (selection) selection.removeAllRanges();
      if (bubbleMenuTimer) clearTimeout(bubbleMenuTimer);
      bubbleMenuTimer = null;
      loveBubble(bubble, event.clientX, event.clientY);
      reactToMessage(current, '❤️', { keep: true });
    });
    bubble.addEventListener('click', (event) => {
      if (event.detail > 1) return;
      if (suppressBubbleClick) {
        suppressBubbleClick = false;
        return;
      }
      if (event.target.closest('button, input, a, video, .quote, .single-view-card, .audio-player, img.photo, img.sticker')) return;
      const current = state.messages.find((item) => String(item.id) === bubble.dataset.id) || message;
      if (state.selecting) {
        toggleSelected(current);
        return;
      }
      const point = { clientX: event.clientX, clientY: event.clientY };
      if (bubbleMenuTimer) clearTimeout(bubbleMenuTimer);
      bubbleMenuTimer = setTimeout(() => {
        bubbleMenuTimer = null;
        const latest = state.messages.find((item) => String(item.id) === bubble.dataset.id) || current;
        openMessageMenu({ clientX: point.clientX, clientY: point.clientY, target: bubble }, latest);
      }, 260);
    });
    let swipeX = null;
    bubble.addEventListener('touchstart', (event) => {
      swipeX = event.changedTouches[0].clientX;
    }, { passive: true });
    bubble.addEventListener('touchend', (event) => {
      if (swipeX == null || message.deletedForAll) return;
      const dx = event.changedTouches[0].clientX - swipeX;
      const touch = event.changedTouches[0];
      swipeX = null;
      if (Math.abs(dx) > 18) {
        if (bubbleMenuTimer) clearTimeout(bubbleMenuTimer);
        bubbleMenuTimer = null;
        if (dx > 56) setReply(message);
        return;
      }
      const now = Date.now();
      const same = lastTap.id === String(message.id) && now - lastTap.at < 320;
      lastTap = { id: String(message.id), at: now };
      if (same) {
        if (bubbleMenuTimer) clearTimeout(bubbleMenuTimer);
        bubbleMenuTimer = null;
        suppressBubbleClick = true;
        loveBubble(bubble, touch.clientX, touch.clientY);
        reactToMessage(message, '❤️', { keep: true });
      }
    }, { passive: true });
    els.messages.appendChild(bubble);
    if (isFresh) playBubbleMotion(bubble, motionKind(message));
  });
  if (scroll) stickMessagesToLatest();
  syncScrollFab();
  if (opening) {
    const remaining = Math.max(120, (state.openingChatUntil || Date.now()) - Date.now());
    setTimeout(() => {
      if (chatStillOpening()) return;
      els.messages.classList.remove('opening');
      els.messages.querySelectorAll('.bubble').forEach((node) => {
        node.style.animationDelay = '';
      });
      softUpdateTicks();
    }, remaining);
  }
}

function loveBubble(bubble, x, y) {
  bubble.classList.remove('loved');
  void bubble.offsetWidth;
  bubble.classList.add('loved');
  burstHeartsAt(x, y, 12);
  const ring = document.createElement('span');
  ring.className = 'react-ring';
  ring.style.left = `${x}px`;
  ring.style.top = `${y}px`;
  document.body.appendChild(ring);
  setTimeout(() => ring.remove(), 560);
}

function syncScrollFab() {
  const fab = els.scrollFab;
  const box = els.messages;
  if (!fab || !box) return;
  const distance = box.scrollHeight - box.scrollTop - box.clientHeight;
  const show = distance > 140 && state.messages.length > 0;
  fab.classList.toggle('hidden', !show);
}

function stickMessagesToLatest() {
  const box = els.messages;
  box.scrollTop = box.scrollHeight;
  for (const img of box.querySelectorAll('img')) {
    if (img.complete) continue;
    img.addEventListener('load', () => {
      box.scrollTop = box.scrollHeight;
    }, { once: true });
  }
}

function receiptTitle(message) {
  const seen = (message.receipts || []).filter((item) => item.userId !== message.senderId && item.seenAt);
  if (!seen.length) return message.status === 'delivered' ? 'Entregue' : 'Enviada';
  return `Visto por: ${seen.map((item) => `${item.displayName} às ${formatTime(item.seenAt)}`).join(', ')}`;
}

function openImage(src) {
  const viewer = document.createElement('div');
  viewer.className = 'viewer';
  const img = document.createElement('img');
  img.src = src;
  img.alt = 'Foto';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'viewer-close';
  close.setAttribute('aria-label', 'Fechar foto');
  close.textContent = '×';
  const shut = () => {
    viewer.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (event) => {
    if (event.key === 'Escape') shut();
  };
  close.addEventListener('click', (event) => {
    event.stopPropagation();
    shut();
  });
  viewer.append(img, close);
  viewer.addEventListener('click', shut);
  document.addEventListener('keydown', onKey);
  document.body.appendChild(viewer);
}

async function openSingleView(message) {
  try {
    const res = await fetch(`/api/single-view/${message.id}`, {
      headers: { Authorization: `Bearer ${getToken()}` },
      credentials: 'same-origin',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Não foi possível abrir a foto.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const viewer = document.createElement('div');
    viewer.className = 'viewer';
    viewer.addEventListener('contextmenu', (event) => event.preventDefault());
    const banner = document.createElement('div');
    banner.className = 'banner';
    banner.textContent = 'Visualização única';
    const img = document.createElement('img');
    img.src = url;
    img.alt = 'Foto de visualização única';
    img.draggable = false;
    img.addEventListener('contextmenu', (event) => event.preventDefault());
    viewer.append(banner, img);
    const close = () => {
      URL.revokeObjectURL(url);
      viewer.remove();
      if (message.singleView) {
        message.singleView.available = false;
        message.singleView.openedByMe = true;
      }
      renderMessages(false);
    };
    viewer.addEventListener('click', close);
    document.body.appendChild(viewer);
    if (message.singleView) message.singleView.available = false;
  } catch (err) {
    toast(err.message, 'error');
    renderMessages(false);
  }
}

const MENU_ICONS = {
  reply: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/></svg>',
  forward: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 7l5 5-5 5"/><path d="M20 12H10a6 6 0 0 0-6 6v1"/></svg>',
  sticker: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h10l4 4v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="M15 5v4h4"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13 7l4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14"/><path d="M9 7V5h6v2"/><path d="M8 7l1 12h6l1-12"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M20 20l-3.5-3.5"/></svg>',
  photos: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.4"/><path d="M4 16l4.5-4 3 2.5L15 11l5 5"/></svg>',
  mute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9v6h3l4 3V6L9 9H6z"/><path d="M16 9l5 6M21 9l-5 6"/></svg>',
  bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9v6h3l4 3V6L9 9H6z"/><path d="M16 10a3 3 0 0 1 0 4"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/></svg>',
  members: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 19c1-3 3.2-4.5 6-4.5S14 16 15 19"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
  react: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M9 10h.01M15 10h.01M8.5 14c1 1.4 2.2 2 3.5 2s2.5-.6 3.5-2"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17v5"/><path d="M8 4h8l-1 6 3 3H6l3-3-1-6z"/></svg>',
};

function menuButton(label, icon, onClick, danger) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('role', 'menuitem');
  if (danger) btn.classList.add('danger');
  btn.innerHTML = `${icon}<span>${label}</span>`;
  btn.addEventListener('click', onClick);
  return btn;
}

function placeMenu(menu, x, y) {
  menu.style.left = '8px';
  menu.style.top = '8px';
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
  const below = y + 8;
  const above = y - rect.height - 8;
  const top = below + rect.height <= window.innerHeight - 8
    ? below
    : Math.max(8, above);
  menu.style.left = `${left}px`;
  menu.style.top = `${Math.min(top, window.innerHeight - rect.height - 8)}px`;
}

function openMessageMenu(event, message) {
  dismissLayers('.menu');
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');
  const add = (label, icon, fn, danger) => {
    menu.appendChild(menuButton(label, icon, () => {
      dismissLayer(menu);
      fn();
    }, danger));
  };
  if (!message.deletedForAll) {
    add('Reagir', MENU_ICONS.react, () => openReactionTray(message, event));
    add('Responder', MENU_ICONS.reply, () => setReply(message));
    add('Selecionar', MENU_ICONS.more, () => startSelection(message));
    const chat = activeChat();
    const pinned = chat && chat.pinned && chat.pinned.id === message.id;
    add(pinned ? 'Desafixar' : 'Fixar', MENU_ICONS.pin, () => togglePin(message, !pinned));
  }
  if (!message.deletedForAll && message.type !== 'single_view_photo' && message.type !== 'notice' && message.type !== 'call') {
    add('Encaminhar', MENU_ICONS.forward, () => openForward(message));
  }
  if (!message.deletedForAll && message.type === 'sticker') {
    add('Adicionar às figurinhas', MENU_ICONS.sticker, async () => {
      try {
        await api('/api/stickers/save', { method: 'POST', json: { messageId: message.id } });
        toast('Figurinha adicionada.');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }
  if (message.type === 'text' && message.content && !message.deletedForAll) {
    add('Copiar texto', MENU_ICONS.copy, async () => {
      await navigator.clipboard.writeText(message.content);
      toast('Texto copiado.');
    });
  }
  if (message.senderId === state.me.id && message.type === 'text' && !message.deletedForAll && typeof message.id === 'number') {
    add('Editar', MENU_ICONS.edit, () => startEdit(message));
  }
  if (message.senderId === state.me.id && !message.deletedForAll) {
    add('Apagar para todos', MENU_ICONS.trash, () => deleteMessage(message, 'all'), true);
  }
    if (!message.deletedForAll) {
      add(message.starred ? 'Tirar dos favoritos' : 'Favoritar', MENU_ICONS.react, () => toggleStar(message));
    }
    add('Apagar para mim', MENU_ICONS.trash, () => deleteMessage(message, 'me'), true);
  placeMenu(menu, event.clientX, event.clientY);
  const closer = (ev) => {
    if (!menu.contains(ev.target)) {
      dismissLayer(menu);
      document.removeEventListener('click', closer);
    }
  };
  setTimeout(() => document.addEventListener('click', closer), 0);
}

async function toggleStar(message) {
  try {
    const data = await api(`/api/messages/${message.id}/star`, { method: 'POST', json: { starred: !message.starred } });
    const current = state.messages.find((item) => item.id === message.id);
    if (current) current.starred = data.starred;
    renderMessages(false, { force: true });
    if (data.starred) playMoonHeart('Guardada nos favoritos');
    else toast('Saiu dos favoritos.');
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deleteMessage(message, scope) {
  try {
    await api(`/api/messages/${message.id}/delete`, { method: 'POST', json: { scope } });
    if (scope === 'me') {
      state.messages = state.messages.filter((item) => item.id !== message.id);
    } else {
      message.deletedForAll = true;
      message.content = null;
    }
    renderMessages(false);
    await refreshChats();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function setReply(message) {
  const id = Number(message && message.id);
  if (!message || !Number.isInteger(id) || id < 1) {
    toast('Espere a mensagem terminar de enviar para responder.');
    return;
  }
  state.replyTo = message;
  renderReplyBar();
  els.text.focus();
}

function clearReply() {
  state.replyTo = null;
  renderReplyBar();
}

function renderReplyBar() {
  const bar = document.getElementById('reply-bar');
  if (!bar) return;
  bar.replaceChildren();
  if (!state.replyTo) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  const text = document.createElement('div');
  const who = document.createElement('strong');
  who.textContent = state.replyTo.sender ? state.replyTo.sender.displayName : 'Mensagem';
  const snippet = document.createElement('div');
  snippet.textContent = state.replyTo.type === 'text'
    ? (state.replyTo.content || '')
    : state.replyTo.type === 'audio'
      ? 'Áudio'
      : state.replyTo.type === 'single_view_photo'
        ? 'Foto de visualização única'
        : state.replyTo.type === 'sticker'
          ? 'Figurinha'
          : state.replyTo.type === 'video'
            ? 'Vídeo'
            : state.replyTo.type === 'location'
              ? 'Localização'
              : state.replyTo.type === 'audio'
                ? 'Áudio'
                : 'Foto';
  text.append(who, snippet);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'ghost';
  close.textContent = 'Cancelar';
  close.addEventListener('click', clearReply);
  bar.append(text, close);
}

async function openForward(message) {
  const data = await api('/api/chats');
  openSheet('Encaminhar para', (sheet, close) => {
    const selected = new Set();
    data.chats.forEach((chat) => {
      const row = document.createElement('label');
      row.className = 'user-pick';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.addEventListener('change', () => {
        if (box.checked) selected.add(chat.id);
        else selected.delete(chat.id);
      });
      const label = document.createElement('span');
      label.textContent = chat.title;
      row.append(box, label);
      sheet.appendChild(row);
    });
    const send = document.createElement('button');
    send.className = 'solid';
    send.type = 'button';
    send.textContent = 'Encaminhar';
    send.addEventListener('click', async () => {
      send.disabled = true;
      try {
        await api(`/api/messages/${message.id}/forward`, { method: 'POST', json: { chatIds: [...selected] } });
        close();
        toast('Mensagem encaminhada.');
        await refreshChats();
      } catch (err) {
        toast(err.message, 'error');
        send.disabled = false;
      }
    });
    sheet.appendChild(send);
  });
}

function applyEditedMessage(payload) {
  const messageId = payload.messageId || payload.id;
  const found = state.messages.find((item) => item.id === messageId);
  if (found) {
    found.content = payload.content;
    found.editedAt = payload.editedAt;
  }
  state.messages.forEach((item) => {
    if (item.replyTo && item.replyTo.id === messageId) item.replyTo.preview = payload.content;
  });
  if (state.replyTo && state.replyTo.id === messageId) {
    state.replyTo.content = payload.content;
    renderReplyBar();
  }
  renderMessages(false);
}

function startEdit(message) {
  if (state.recording) {
    toast('Termine ou cancele o áudio antes de editar.');
    return;
  }
  if (!state.editing) state.editDraft = els.text.value;
  state.editing = message;
  clearReply();
  renderEditBar();
  els.text.value = message.content || '';
  resizeComposer();
  els.text.focus();
}

function cancelEdit() {
  if (!state.editing) return;
  state.editing = null;
  els.text.value = state.editDraft || '';
  state.editDraft = '';
  renderEditBar();
  resizeComposer();
}

function renderEditBar() {
  const bar = document.getElementById('edit-bar');
  if (!bar) return;
  bar.replaceChildren();
  if (!state.editing) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  const text = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = 'Editando mensagem';
  const snippet = document.createElement('div');
  snippet.textContent = state.editing.content || '';
  text.append(title, snippet);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'ghost';
  close.textContent = 'Cancelar';
  close.addEventListener('click', cancelEdit);
  bar.append(text, close);
}

async function saveEdit() {
  const content = els.text.value.trim();
  if (!state.editing) return;
  if (!content) {
    toast('A mensagem não pode ficar vazia.', 'error');
    return;
  }
  if (content.length > 4000) {
    toast('Escreva uma mensagem de até 4000 caracteres.', 'error');
    return;
  }
  const messageId = state.editing.id;
  try {
    const data = await api(`/api/messages/${messageId}/edit`, { method: 'POST', json: { content } });
    applyEditedMessage(data.message);
    state.editing = null;
    els.text.value = state.editDraft || '';
    state.editDraft = '';
    renderEditBar();
    resizeComposer();
    if (state.activeId) saveDraft(state.activeId, els.text.value);
    renderChatList();
    refreshChats().catch(() => {});
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function sendText() {
  if (state.editing) {
    await saveEdit();
    return;
  }
  const content = els.text.value.trim();
  if (!content || !state.activeId) return;
  const replyTarget = state.replyTo;
  const replyToId = replyTarget ? replyTarget.id : null;
  els.text.value = '';
  document.getElementById('composer')?.classList.remove('has-text');
  saveDraft(state.activeId, '');
  resizeComposer();
  clearReply();
  renderChatList();
  const temp = {
    id: `tmp-${Date.now()}`,
    chatId: state.activeId,
    senderId: state.me.id,
    type: 'text',
    content,
    createdAt: new Date().toISOString(),
    pending: true,
    receipts: [],
    deletedForAll: false,
    replyTo: replyTarget ? {
      id: replyTarget.id,
      senderName: replyTarget.sender ? replyTarget.sender.displayName : 'Mensagem',
      preview: replyTarget.type === 'text' ? (replyTarget.content || '') : (replyTarget.type === 'audio' ? 'Áudio' : replyTarget.type === 'video' ? 'Vídeo' : replyTarget.type === 'location' ? 'Localização' : 'Mensagem'),
    } : null,
  };
  state.messages.push(temp);
  renderMessages(true, { force: true });
  noteMessageMoment(temp);
  const sendBtn = document.querySelector('.send-btn');
  const sentBubble = els.messages.querySelector(`[data-id="${temp.id}"]`);
  if (sentBubble) playBubbleMotion(sentBubble, 'out');
  if (sendBtn) {
    sendBtn.classList.remove('sent-pulse');
    void sendBtn.offsetWidth;
    sendBtn.classList.add('sent-pulse');
    flySendPlane(sendBtn, sentBubble);
  }
  state.socket.emit('message:send', { chatId: state.activeId, content, replyToId }, (result) => {
    if (!result || result.error) {
      state.messages = state.messages.filter((item) => item.id !== temp.id);
      toast((result && result.error) || 'Não deu para enviar. Tenta de novo?', 'error');
      renderMessages(true, { force: true });
      return;
    }
    adoptOutgoing(temp.id, result.message);
    refreshChats().catch(() => {});
    if (activeChat()?.peer?.username === 'cartas') syncLetterPeople().catch(() => {});
  });
}

function openSheet(title, bodyBuilder) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  const head = document.createElement('div');
  head.className = 'sheet-head';
  const heading = document.createElement('h3');
  heading.textContent = title;
  const closeBtn = document.createElement('button');
  closeBtn.className = 'ghost';
  closeBtn.type = 'button';
  closeBtn.textContent = 'Fechar';
  const handle = document.createElement('div');
  handle.className = 'sheet-handle';
  handle.setAttribute('aria-hidden', 'true');
  const close = () => {
    if (backdrop.classList.contains('is-leaving')) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finish = () => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
    };
    if (reduced) {
      finish();
      return;
    }
    backdrop.classList.add('is-leaving');
    sheet.classList.add('is-leaving');
    setTimeout(finish, 170);
  };
  const onKey = (event) => {
    if (event.key === 'Escape') close();
  };
  closeBtn.addEventListener('click', close);
  head.append(heading, closeBtn);
  sheet.append(handle, head);
  bodyBuilder(sheet, close);
  backdrop.appendChild(sheet);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close();
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(backdrop);
  return backdrop;
}

async function openDirectory() {
  const data = await api('/api/chats/directory');
  state.directory = data.users;
  openSheet('Nova conversa', (sheet, close) => {
    const search = document.createElement('input');
    search.className = 'field';
    search.placeholder = 'Buscar usuário';
    const list = document.createElement('div');
    const draw = () => {
      list.replaceChildren();
      const q = search.value.trim().toLowerCase();
      state.directory
        .filter((user) => `${user.displayName}`.toLowerCase().includes(q))
        .forEach((user) => {
          const btn = document.createElement('button');
          btn.className = 'user-pick';
          btn.type = 'button';
          const avatar = document.createElement('div');
          avatar.className = 'avatar';
          renderAvatar(avatar, user);
          const label = document.createElement('div');
          const strong = document.createElement('strong');
          strong.textContent = user.displayName;
          label.append(strong);
          btn.append(avatar, label);
          btn.addEventListener('click', async () => {
            try {
              const created = await api('/api/chats/direct', { method: 'POST', json: { userId: user.id } });
              close();
              await refreshChats();
              openChat(created.chat.id);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
          list.appendChild(btn);
        });
    };
    search.addEventListener('input', draw);
    sheet.append(search, list);
    draw();
  });
}

async function openGroupCreator() {
  const data = await api('/api/chats/directory');
  state.directory = data.users;
  openSheet('Novo grupo', (sheet, close) => {
    const name = document.createElement('input');
    name.className = 'field';
    name.placeholder = 'Nome do grupo';
    const list = document.createElement('div');
    const selected = new Set();
    state.directory.forEach((user) => {
      const row = document.createElement('label');
      row.className = 'user-pick';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.addEventListener('change', () => {
        if (box.checked) selected.add(user.id);
        else selected.delete(user.id);
      });
      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      renderAvatar(avatar, user);
      const label = document.createElement('span');
      label.textContent = user.displayName;
      row.append(box, avatar, label);
      list.appendChild(row);
    });
    const create = document.createElement('button');
    create.className = 'solid';
    create.type = 'button';
    create.textContent = 'Criar grupo';
    create.addEventListener('click', async () => {
      create.disabled = true;
      try {
        const created = await api('/api/chats/group', {
          method: 'POST',
          json: { title: name.value, memberIds: [...selected] },
        });
        close();
        await refreshChats();
        openChat(created.chat.id);
      } catch (err) {
        toast(err.message, 'error');
        create.disabled = false;
      }
    });
    sheet.append(name, list, create);
  });
}

function openMembers() {
  const chat = activeChat();
  if (!chat) return;
  openSheet('Membros do grupo', (sheet, close) => {
    chat.members.forEach((member) => {
      const row = document.createElement('div');
      row.className = 'member-row';
      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      renderAvatar(avatar, member);
      const label = document.createElement('div');
      label.textContent = `${member.displayName}${member.id === chat.ownerId ? ' · dono' : ''}`;
      row.append(avatar, label);
      if (chat.ownerId === state.me.id && member.id !== state.me.id) {
        const remove = document.createElement('button');
        remove.className = 'ghost';
        remove.type = 'button';
        remove.textContent = 'Remover';
        remove.addEventListener('click', async () => {
          try {
            await api(`/api/chats/${chat.id}/members/${member.id}`, { method: 'DELETE' });
            close();
            await refreshChats();
            openChat(chat.id);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
        row.appendChild(remove);
      }
      sheet.appendChild(row);
    });
    if (chat.ownerId === state.me.id) {
      const add = document.createElement('button');
      add.className = 'solid';
      add.type = 'button';
      add.textContent = 'Adicionar pessoas';
      add.addEventListener('click', async () => {
        const data = await api('/api/chats/directory');
        const existing = new Set(chat.members.map((member) => member.id));
        close();
        openSheet('Adicionar membros', (inner, closeInner) => {
          const selected = new Set();
          data.users.filter((user) => !existing.has(user.id)).forEach((user) => {
            const row = document.createElement('label');
            row.className = 'user-pick';
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.addEventListener('change', () => {
              if (box.checked) selected.add(user.id);
              else selected.delete(user.id);
            });
            const span = document.createElement('span');
            span.textContent = user.displayName;
            row.append(box, span);
            inner.appendChild(row);
          });
          const save = document.createElement('button');
          save.className = 'solid';
          save.type = 'button';
          save.textContent = 'Adicionar';
          save.addEventListener('click', async () => {
            try {
              await api(`/api/chats/${chat.id}/members`, { method: 'POST', json: { memberIds: [...selected] } });
              closeInner();
              await refreshChats();
              openChat(chat.id);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
          inner.appendChild(save);
        });
      });
      sheet.appendChild(add);
    }
    const leave = document.createElement('button');
    leave.className = 'ghost';
    leave.type = 'button';
    leave.textContent = 'Sair do grupo';
    leave.addEventListener('click', async () => {
      try {
        await api(`/api/chats/${chat.id}/members/${state.me.id}`, { method: 'DELETE' });
        close();
        state.activeId = null;
        els.active.classList.add('hidden');
        els.empty.classList.remove('hidden');
        els.shell.classList.remove('chat-open');
        await refreshChats();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    sheet.appendChild(leave);
  });
}

async function sendChatFile(file) {
  if (!state.activeId) return;
  const body = new FormData();
  body.append('file', file);
  body.append('kind', 'file');
  const data = await api(`/api/messages/chat/${state.activeId}/media`, { method: 'POST', body });
  if (data.message && state.activeId === data.message.chatId) {
    state.messages.push(data.message);
    renderMessages(true);
  }
  await refreshChats();
}

async function sendAlbum(files) {
  if (!state.activeId) return;
  const body = new FormData();
  files.slice(0, 8).forEach((file) => body.append('files', file));
  const data = await api(`/api/messages/chat/${state.activeId}/album`, { method: 'POST', body });
  (data.messages || []).forEach((message) => {
    if (state.activeId === message.chatId) state.messages.push(message);
  });
  renderMessages(true);
  playMoonHeart('Álbum enviado');
  await refreshChats();
}

function privacyNodes() {
  const lastSeen = check('Mostrar visto por último', state.settings.lastSeenPrivacy !== 'nobody', async (value) => {
    try {
      const data = await api('/api/auth/settings', {
        method: 'PATCH',
        json: { lastSeenPrivacy: value ? 'everyone' : 'nobody' },
      });
      state.settings = data.settings;
      toast(value ? 'As pessoas veem quando você esteve online.' : 'Seu visto por último ficou oculto.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  const receipts = check('Confirmação de leitura', state.settings.receiptsEnabled !== false, async (value) => {
    try {
      const data = await api('/api/auth/settings', { method: 'PATCH', json: { receiptsEnabled: value } });
      state.settings = data.settings;
      toast(value ? 'Os tiques azuis voltaram.' : 'Leitura oculta. Você também deixa de ver os tiques azuis.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  const help = document.createElement('p');
  help.className = 'muted';
  help.textContent = 'Trancar uma conversa usa o mesmo código do aparelho, no menu da conversa.';
  return [lastSeen, receipts, help];
}

function wishNodes() {
  const wrap = document.createElement('div');
  const title = document.createElement('input');
  title.className = 'field';
  title.placeholder = 'O que você gostaria de ganhar';
  title.maxLength = 80;
  const url = document.createElement('input');
  url.className = 'field';
  url.placeholder = 'https://link-do-presente';
  const note = document.createElement('input');
  note.className = 'field';
  note.placeholder = 'Observação, se quiser';
  note.maxLength = 160;
  const save = document.createElement('button');
  save.className = 'solid';
  save.type = 'button';
  save.textContent = 'Guardar desejo';
  const list = document.createElement('div');
  const draw = async () => {
    const data = await api('/api/wishes');
    list.replaceChildren();
    if (!data.wishes.length) {
      list.textContent = 'Sua lista ainda está vazia.';
      return;
    }
    data.wishes.forEach((wish) => {
      const row = document.createElement('div');
      row.className = 'member-row';
      const link = document.createElement('a');
      link.href = externalHref(wish.url);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = wish.title;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'ghost';
      remove.textContent = 'Tirar';
      remove.addEventListener('click', async () => {
        await api(`/api/wishes/${wish.id}`, { method: 'DELETE' });
        draw().catch((err) => toast(err.message, 'error'));
      });
      row.append(link, remove);
      list.appendChild(row);
    });
  };
  save.addEventListener('click', async () => {
    try {
      await api('/api/wishes', { method: 'POST', json: { title: title.value, url: url.value, note: note.value } });
      title.value = '';
      url.value = '';
      note.value = '';
      await draw();
      playMoonHeart('Desejo guardado');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  draw().catch((err) => { list.textContent = err.message; });
  wrap.append(title, url, note, save, list);
  return [wrap];
}

function favoriteNodes() {
  const list = document.createElement('div');
  list.textContent = 'Carregando favoritas…';
  api('/api/messages/starred').then((data) => {
    list.replaceChildren();
    if (!data.messages.length) {
      list.textContent = 'Nenhuma mensagem favorita ainda.';
      return;
    }
    data.messages.forEach((message) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'user-pick';
      btn.textContent = message.content || message.type;
      btn.addEventListener('click', () => {
        openChat(message.chatId).then(() => jumpToMessage(message.id)).catch((err) => toast(err.message, 'error'));
      });
      list.appendChild(btn);
    });
  }).catch((err) => { list.textContent = err.message; });
  return [list];
}

function blockedNodes() {
  const list = document.createElement('div');
  list.textContent = 'Carregando…';
  api('/api/blocks').then((data) => {
    list.replaceChildren();
    if (!data.users.length) {
      list.textContent = 'Nenhum contato bloqueado.';
      return;
    }
    data.users.forEach((user) => {
      const row = document.createElement('div');
      row.className = 'member-row';
      const name = document.createElement('span');
      name.textContent = user.displayName;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ghost';
      btn.textContent = 'Desbloquear';
      btn.addEventListener('click', async () => {
        await api('/api/blocks', { method: 'POST', json: { userId: user.id, blocked: false } });
        row.remove();
        toast('Contato desbloqueado.');
      });
      row.append(name, btn);
      list.appendChild(row);
    });
  }).catch((err) => { list.textContent = err.message; });
  return [list];
}

async function openWishes(userId, chatId) {
  try {
    const data = await api(`/api/wishes/of/${userId}`);
    openSheet(`Desejos de ${data.user.displayName}`, (sheet) => {
      if (!data.wishes.length) {
        const empty = document.createElement('p');
        empty.textContent = 'Esta lista ainda não tem presentes.';
        sheet.appendChild(empty);
        return;
      }
      data.wishes.forEach((wish) => {
        const row = document.createElement('div');
        row.className = 'member-row';
        const link = document.createElement('a');
        link.href = externalHref(wish.url);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = wish.note ? `${wish.title} · ${wish.note}` : wish.title;
        row.appendChild(link);
        if (userId === state.me.id && chatId) {
          const send = document.createElement('button');
          send.type = 'button';
          send.className = 'ghost';
          send.textContent = 'Enviar na conversa';
          send.addEventListener('click', async () => {
            try {
              const sent = await api(`/api/wishes/${wish.id}/share`, { method: 'POST', json: { chatId } });
              if (sent.message) {
                state.messages.push(sent.message);
                renderMessages(true);
              }
              toast('Desejo enviado na conversa.');
            } catch (err) {
              toast(err.message, 'error');
            }
          });
          row.appendChild(send);
        }
        sheet.appendChild(row);
      });
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function refreshMailboxCount() {
  const label = document.getElementById('mailbox-count');
  if (!label) return;
  if (state.chatsSealed) {
    label.textContent = 'Nenhuma carta ainda';
    return;
  }
  try {
    const data = await api('/api/letters/mailbox');
    const letters = data.letters || [];
    const fresh = letters.filter((letter) => letter.status === 'waiting').length;
    if (!letters.length) label.textContent = 'Nenhuma carta ainda';
    else if (fresh) label.textContent = fresh === 1 ? '1 carta nova' : `${fresh} cartas novas`;
    else label.textContent = letters.length === 1 ? '1 carta guardada' : `${letters.length} cartas guardadas`;
  } catch {
    label.textContent = 'Cartas recebidas';
  }
}

async function openLetterFromMailbox(letter, close) {
  close();
  try {
    const opened = await api(`/api/letters/${letter.id}/open`, { method: 'POST', json: {} });
    if (letter.status === 'waiting') {
      await showLetter(opened.letter, {
        onOpen: async () => opened.letter,
        onSave: (item) => saveLetterToGallery(item),
      });
    } else {
      await showSavedLetter(opened.letter, { onSave: (item) => saveLetterToGallery(item) });
    }
    refreshMailboxCount().catch(() => {});
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function openMailbox() {
  if (state.chatsSealed) {
    toast('As cartas voltam quando o administrador restaurar.', 'error');
    return;
  }
  try {
    const data = await api('/api/letters/mailbox');
    const letters = data.letters || [];
    openSheet('Correio', (sheet, close) => {
      const help = document.createElement('p');
      help.className = 'muted';
      help.textContent = 'Aqui ficam todas as cartas que você recebeu.';
      sheet.appendChild(help);
      const filters = document.createElement('div');
      filters.className = 'letter-choice-list';
      const list = document.createElement('div');
      list.className = 'mailbox-list';
      let filter = 'todas';
      const draw = () => {
        list.replaceChildren();
        const visible = letters.filter((letter) => {
          if (filter === 'favoritas') return letter.favorite;
          if (filter === 'galeria') return letter.inGallery;
          return true;
        });
        if (!visible.length) {
          const empty = document.createElement('p');
          empty.textContent = filter === 'favoritas'
            ? 'Nenhuma carta favorita ainda.'
            : filter === 'galeria'
              ? 'Nenhuma carta salva na galeria ainda.'
              : 'Nenhuma carta no correio ainda.';
          list.appendChild(empty);
          return;
        }
        visible.forEach((letter) => {
          const card = document.createElement('div');
          card.className = letter.status === 'waiting' ? 'mailbox-card is-new' : 'mailbox-card';
          const open = document.createElement('button');
          open.type = 'button';
          open.className = 'mailbox-open';
          const from = document.createElement('strong');
          const senderName = letter.sender ? letter.sender.displayName : 'Alguém';
          from.textContent = letter.sender && state.me && letter.sender.id === state.me.id ? 'De você' : `De ${senderName}`;
          const style = document.createElement('span');
          style.textContent = `${letter.styleLabel || 'Carta'}${letter.favorite ? ' · favorita' : ''}${letter.inGallery ? ' · na galeria' : ''}`;
          const when = document.createElement('small');
          when.textContent = formatDateTime(letter.createdAt) || '';
          open.append(from, style, when);
          open.addEventListener('click', () => openLetterFromMailbox(letter, close));
          const actions = document.createElement('div');
          actions.className = 'mailbox-actions';
          const fav = document.createElement('button');
          fav.type = 'button';
          fav.className = 'ghost';
          fav.textContent = letter.favorite ? 'Desfavoritar' : 'Favoritar';
          fav.addEventListener('click', async () => {
            try {
              const saved = await api(`/api/letters/${letter.id}/favorite`, { method: 'POST', json: { favorite: !letter.favorite } });
              letter.favorite = Boolean(saved.letter && saved.letter.favorite);
              draw();
              toast(letter.favorite ? 'Carta favoritada.' : 'Carta saiu das favoritas.');
            } catch (err) {
              toast(err.message, 'error');
            }
          });
          const gallery = document.createElement('button');
          gallery.type = 'button';
          gallery.className = 'ghost';
          gallery.textContent = letter.inGallery ? 'Salva na galeria' : 'Salvar na galeria';
          gallery.addEventListener('click', async () => {
            const opened = letter.status === 'waiting'
              ? (await api(`/api/letters/${letter.id}/open`, { method: 'POST', json: {} })).letter
              : letter;
            letter.status = 'opened';
            await saveLetterToGallery(opened);
            letter.inGallery = true;
            draw();
          });
          actions.append(fav, gallery);
          card.append(open, actions);
          list.appendChild(card);
        });
      };
      [['todas', 'Todas'], ['favoritas', 'Favoritas'], ['galeria', 'Galeria']].forEach(([id, label]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ghost';
        button.textContent = label;
        button.addEventListener('click', () => {
          filter = id;
          draw();
        });
        filters.appendChild(button);
      });
      sheet.append(filters, list);
      draw();
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function openProfile() {
  const me = await api('/api/auth/me');
  state.me = me.user;
  state.settings = me.settings;
  openSheet('Perfil', (sheet, close) => {
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.style.width = '72px';
    avatar.style.height = '72px';
    renderAvatar(avatar, state.me);
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/jpeg,image/png,image/webp,image/gif';
    file.className = 'sr-only';
    file.id = 'avatar-file';
    const fileLabel = document.createElement('label');
    fileLabel.className = 'file-btn';
    fileLabel.htmlFor = 'avatar-file';
    fileLabel.textContent = 'Trocar foto';
    file.addEventListener('change', async () => {
      if (!file.files[0]) return;
      const body = new FormData();
      body.append('avatar', file.files[0]);
      try {
        const data = await api('/api/auth/avatar', { method: 'POST', body });
        state.me = data.user;
        renderMe();
        renderAvatar(avatar, state.me);
        toast('Foto atualizada.');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const userLine = document.createElement('p');
    userLine.textContent = `Usuário: @${state.me.username}`;
    const stats = document.createElement('p');
    stats.className = 'muted';
    stats.textContent = `${me.chatCount} ${me.chatCount === 1 ? 'conversa' : 'conversas'} · desde ${new Date(state.me.createdAt).toLocaleDateString('pt-BR')}`;
    const name = document.createElement('input');
    name.className = 'field';
    name.value = state.me.displayName;
    const saveName = document.createElement('button');
    saveName.className = 'solid';
    saveName.type = 'button';
    saveName.textContent = 'Salvar nome';
    saveName.addEventListener('click', async () => {
      try {
        const data = await api('/api/auth/profile', { method: 'PATCH', json: { displayName: name.value } });
        state.me = data.user;
        renderMe();
        toast('Nome atualizado.');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const statusField = document.createElement('input');
    statusField.className = 'field';
    statusField.maxLength = 80;
    statusField.placeholder = 'disponível';
    statusField.value = state.me.statusText || '';
    const saveStatus = document.createElement('button');
    saveStatus.className = 'solid';
    saveStatus.type = 'button';
    saveStatus.textContent = 'Salvar recado';
    saveStatus.addEventListener('click', async () => {
      try {
        const data = await api('/api/auth/profile', {
          method: 'PATCH',
          json: { displayName: name.value || state.me.displayName, statusText: statusField.value },
        });
        state.me = data.user;
        renderMe();
        toast('Recado atualizado.');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const current = document.createElement('input');
    current.className = 'field';
    current.type = 'password';
    current.placeholder = 'Senha atual';
    const next = document.createElement('input');
    next.className = 'field';
    next.type = 'password';
    next.placeholder = 'Nova senha';
    const savePass = document.createElement('button');
    savePass.className = 'ghost';
    savePass.type = 'button';
    savePass.textContent = 'Alterar senha';
    savePass.addEventListener('click', async () => {
      try {
        await api('/api/auth/password', {
          method: 'POST',
          json: { currentPassword: current.value, newPassword: next.value },
        });
        toast('Senha alterada.');
        current.value = '';
        next.value = '';
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const sound = check('Som de notificação', state.settings.notifySound, async (value) => {
      const data = await api('/api/auth/settings', { method: 'PATCH', json: { notifySound: value } });
      state.settings = data.settings;
    });
    const desktop = check('Notificações do sistema', state.settings.desktopNotifications, async (value) => {
      const data = await api('/api/auth/settings', { method: 'PATCH', json: { desktopNotifications: value } });
      state.settings = data.settings;
    });
    const theme = check('Tema claro', state.settings.theme === 'light', async (value) => {
      const data = await api('/api/auth/settings', { method: 'PATCH', json: { theme: value ? 'light' : 'dark' } });
      state.settings = data.settings;
      applyTheme(state.settings.theme);
    });
    const density = document.createElement('div');
    density.className = 'disappear-opts';
    [['compact', 'Bolhas compactas'], ['cozy', 'Bolhas normais'], ['roomy', 'Bolhas folgadas']].forEach(([id, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      if ((state.settings.bubbleDensity || 'cozy') === id) btn.classList.add('active');
      btn.addEventListener('click', async () => {
        try {
          const data = await api('/api/auth/settings', { method: 'PATCH', json: { bubbleDensity: id } });
          state.settings = data.settings;
          applyBubbleDensity(state.settings.bubbleDensity);
          density.querySelectorAll('button').forEach((node) => node.classList.remove('active'));
          btn.classList.add('active');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
      density.appendChild(btn);
    });
    const lockHide = check('Bloquear ao sair da tela', Boolean(state.settings.lockOnHide), async (value) => {
      const data = await api('/api/auth/settings', { method: 'PATCH', json: { lockOnHide: value } });
      state.settings = data.settings;
    });
    const lockHideHelp = document.createElement('p');
    lockHideHelp.className = 'muted';
    lockHideHelp.textContent = 'Opcional. Desligado, o app só bloqueia no botão Bloquear ou quando o aplicativo é fechado de verdade.';
    const lockTitle = document.createElement('p');
    lockTitle.textContent = state.me.lockEnabled
      ? 'Código do aparelho ativo. Ele é pedido sempre que o app é aberto.'
      : 'Crie um código para ninguém abrir o app se pegar seu celular.';
    const lockPass = document.createElement('input');
    lockPass.className = 'field';
    lockPass.type = 'password';
    lockPass.placeholder = 'Senha da conta';
    const lockCode = document.createElement('input');
    lockCode.className = 'field';
    lockCode.type = 'password';
    lockCode.inputMode = 'numeric';
    lockCode.placeholder = 'Código de 4 a 8 números';
    const lockConfirm = document.createElement('input');
    lockConfirm.className = 'field';
    lockConfirm.type = 'password';
    lockConfirm.inputMode = 'numeric';
    lockConfirm.placeholder = 'Confirmar código';
    const saveLock = document.createElement('button');
    saveLock.className = 'solid';
    saveLock.type = 'button';
    saveLock.textContent = state.me.lockEnabled ? 'Trocar código' : 'Criar código';
    saveLock.addEventListener('click', async () => {
      try {
        await api('/api/auth/lock-code', {
          method: 'POST',
          json: { currentPassword: lockPass.value, code: lockCode.value, confirmCode: lockConfirm.value },
        });
        state.me.lockEnabled = true;
        toast('Código salvo.');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const removeLock = document.createElement('button');
    removeLock.className = 'ghost';
    removeLock.type = 'button';
    removeLock.textContent = 'Remover código';
    removeLock.addEventListener('click', async () => {
      try {
        await api('/api/auth/lock-code/remove', { method: 'POST', json: { currentPassword: lockPass.value } });
        state.me.lockEnabled = false;
        toast('Código removido.');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const switchAccount = document.createElement('button');
    switchAccount.className = 'solid';
    switchAccount.type = 'button';
    switchAccount.textContent = 'Trocar de conta';
    switchAccount.addEventListener('click', () => {
      rememberAccount(state.me, getToken());
      location.href = '/?trocar=1';
    });
    const logout = document.createElement('button');
    logout.className = 'ghost';
    logout.type = 'button';
    logout.textContent = 'Sair';
    logout.addEventListener('click', async () => {
      const username = state.me && state.me.username;
      try { await api('/api/auth/logout', { method: 'POST', json: {} }); } catch { /* ignore */ }
      forgetAccount(username);
      setToken(null);
      location.replace('/');
    });
    const notifyBtn = document.createElement('button');
    notifyBtn.className = 'solid';
    notifyBtn.type = 'button';
    notifyBtn.textContent = 'Ativar notificações';
    notifyBtn.addEventListener('click', async () => {
      const result = await enableNativeNotifications();
      toast(result.ok ? 'Notificações ativadas.' : result.reason, result.ok ? 'ok' : 'error');
    });
    const install = document.createElement('button');
    install.className = 'install-btn';
    install.type = 'button';
    const installLogo = document.createElement('img');
    installLogo.src = '/assets/icon-192.png';
    installLogo.alt = '';
    const installText = document.createElement('span');
    installText.textContent = 'Adicionar à tela de início';
    install.append(installLogo, installText);
    install.addEventListener('click', async () => {
      const outcome = await addToHomeScreen();
      if (outcome === 'ios') {
        toast('No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.');
      } else if (outcome === 'already') {
        toast('O app já está na tela de início.');
      } else if (outcome === 'manual') {
        toast('No menu do navegador, escolha instalar o app ou adicionar à tela inicial.');
      } else if (outcome === 'accepted') {
        toast('App adicionado.');
      }
    });
    const sessionsTitle = document.createElement('div');
    sessionsTitle.className = 'section-label';
    sessionsTitle.textContent = 'Sessões ativas';
    const sessionsHelp = document.createElement('p');
    sessionsHelp.className = 'muted';
    sessionsHelp.textContent = 'Aparelhos onde sua conta está aberta. Encerre o que não reconhecer.';
    const sessionsList = document.createElement('div');
    sessionsList.className = 'session-list';
    sessionsList.textContent = 'Carregando…';
    (async () => {
      try {
        const data = await api('/api/auth/sessions');
        sessionsList.replaceChildren();
        if (!data.sessions.length) {
          sessionsList.textContent = 'Nenhuma sessão listada.';
          return;
        }
        data.sessions.forEach((session) => {
          const row = document.createElement('div');
          row.className = 'session-row';
          const info = document.createElement('div');
          const title = document.createElement('strong');
          title.textContent = session.label || 'Aparelho';
          const meta = document.createElement('small');
          meta.textContent = session.current
            ? 'Esta sessão · agora'
            : `Última vez ${formatTime(session.lastSeenAt)}`;
          info.append(title, meta);
          if (session.current) {
            const tag = document.createElement('div');
            tag.className = 'current-tag';
            tag.textContent = 'Você está aqui';
            info.appendChild(tag);
          }
          row.appendChild(info);
          if (!session.current && session.token) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = 'Encerrar';
            btn.addEventListener('click', async () => {
              try {
                await api(`/api/auth/sessions/${encodeURIComponent(session.token)}`, { method: 'DELETE' });
                row.remove();
                toast('Sessão encerrada.');
              } catch (err) {
                toast(err.message, 'error');
              }
            });
            row.appendChild(btn);
          }
          sessionsList.appendChild(row);
        });
      } catch (err) {
        sessionsList.textContent = err.message;
      }
    })();
    const hero = document.createElement('div');
    hero.className = 'profile-hero';
    hero.append(avatar, file, fileLabel, userLine, stats);
    const block = (title, nodes) => {
      const wrap = document.createElement('section');
      wrap.className = 'profile-block';
      const heading = document.createElement('h4');
      heading.textContent = title;
      wrap.append(heading, ...nodes);
      return wrap;
    };
    const nameActions = document.createElement('div');
    nameActions.className = 'profile-actions';
    nameActions.append(saveName);
    const passActions = document.createElement('div');
    passActions.className = 'profile-actions';
    passActions.append(savePass);
    const lockActions = document.createElement('div');
    lockActions.className = 'profile-actions';
    lockActions.append(saveLock, removeLock);
    const accountActions = document.createElement('div');
    accountActions.className = 'profile-actions';
    accountActions.append(switchAccount, logout);
    sheet.append(
      hero,
      block('Nome', [name, nameActions]),
      block('Recado', [statusField, saveStatus]),
      block('Senha', [current, next, passActions]),
      block('Código do aparelho', [lockTitle, lockPass, lockCode, lockConfirm, lockActions, lockHide, lockHideHelp]),
      block('Avisos e aparência', [sound, desktop, theme, density, notifyBtn, install]),
      block('Privacidade', privacyNodes()),
      block('Desejos e presentes', wishNodes()),
      block('Correio', [mailboxProfileButton()]),
      block('Favoritas', favoriteNodes()),
      block('Contatos bloqueados', blockedNodes()),
      block('Sessões ativas', [sessionsHelp, sessionsList]),
      block('Conta', [accountActions])
    );
  });
}

function mailboxProfileButton() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ghost';
  button.textContent = 'Abrir correio';
  button.addEventListener('click', () => openMailbox());
  return button;
}

function check(label, value, onChange) {
  const row = document.createElement('label');
  row.className = 'checkline';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = value;
  box.addEventListener('change', () => onChange(box.checked).catch((err) => toast(err.message, 'error')));
  const span = document.createElement('span');
  span.textContent = label;
  row.append(span, box);
  return row;
}

const PASTE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_PASTE_IMAGE = 10 * 1024 * 1024;

function sniffPastedImage(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (tag === 'RIFF' && webp === 'WEBP') return 'image/webp';
  return null;
}

function clipboardImageFile(clipboard) {
  if (!clipboard) return null;
  for (const file of clipboard.files || []) {
    if (!file.type || file.type.startsWith('image/')) return file;
  }
  for (const item of clipboard.items || []) {
    if (item.kind === 'file' && (!item.type || item.type.startsWith('image/'))) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return null;
}

function imageExtension(mime) {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/gif') return 'gif';
  return 'png';
}

async function imageFileAsPng(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('png');
  return new File([blob], `print-${Date.now()}.png`, { type: 'image/png' });
}

async function preparePastedImage(file) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const sniffed = sniffPastedImage(bytes);
  if (sniffed && PASTE_IMAGE_TYPES.has(sniffed)) {
    if (file.type === sniffed && file.name) return file;
    return new File([file], file.name || `print-${Date.now()}.${imageExtension(sniffed)}`, { type: sniffed });
  }
  if (file.type && file.type.startsWith('image/')) return imageFileAsPng(file);
  return null;
}

async function openPastedImage(clipboard) {
  const raw = clipboardImageFile(clipboard);
  if (!raw) return;
  if (!state.activeId) {
    toast('Abra uma conversa para colar a imagem.');
    return;
  }
  try {
    const file = await preparePastedImage(raw);
    if (!file) {
      toast('Não foi possível ler a imagem colada.', 'error');
      return;
    }
    if (file.size > MAX_PASTE_IMAGE) {
      toast('A imagem ultrapassa 10 MB.', 'error');
      return;
    }
    openImageComposer(file);
  } catch {
    toast('Não foi possível ler a imagem colada.', 'error');
  }
}

function graphemesOf(text) {
  const value = String(text || '');
  if (window.Intl && Intl.Segmenter) {
    return [...new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(value)].map((part) => part.segment);
  }
  return Array.from(value);
}

function appendRichText(node, content) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  graphemesOf(content).forEach((glyph) => {
    const item = lookupEmoji(glyph);
    if (item && !reduce) {
      const img = document.createElement('img');
      img.className = 'inline-emoji';
      img.src = emojiSrc(item);
      img.alt = glyph;
      img.draggable = false;
      node.appendChild(img);
    } else {
      node.append(glyph);
    }
  });
}

function jumboParts(content) {
  const parts = graphemesOf(String(content || '').trim()).filter((glyph) => glyph.trim());
  if (!parts.length || parts.length > 3) return null;
  const onlyEmoji = parts.every((glyph) => lookupEmoji(glyph) || /\p{Extended_Pictographic}/u.test(glyph));
  return onlyEmoji ? parts : null;
}

function renderJumbo(parts) {
  const row = document.createElement('div');
  row.className = 'jumbo-emoji';
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  parts.forEach((glyph) => {
    const item = lookupEmoji(glyph);
    if (item && !reduce) {
      const img = document.createElement('img');
      img.src = emojiSrc(item);
      img.alt = glyph;
      img.draggable = false;
      row.appendChild(img);
    } else {
      const span = document.createElement('span');
      span.textContent = glyph;
      row.appendChild(span);
    }
  });
  return row;
}

function fillMessageText(node, content) {
  const query = state.searchQuery.trim();
  node.replaceChildren();
  if (!query) {
    appendRichText(node, content);
    return;
  }
  const lower = content.toLowerCase();
  const needle = query.toLowerCase();
  let cursor = 0;
  let index = lower.indexOf(needle);
  if (index < 0) {
    appendRichText(node, content);
    return;
  }
  while (index >= 0) {
    if (index > cursor) appendRichText(node, content.slice(cursor, index));
    const mark = document.createElement('mark');
    mark.textContent = content.slice(index, index + needle.length);
    node.appendChild(mark);
    cursor = index + needle.length;
    index = lower.indexOf(needle, cursor);
  }
  if (cursor < content.length) appendRichText(node, content.slice(cursor));
}

function closeChatSearch() {
  const bar = document.getElementById('chat-search');
  if (!bar) return;
  bar.classList.add('hidden');
  state.searchHits = [];
  state.searchIndex = 0;
  state.searchQuery = '';
  const input = document.getElementById('chat-search-input');
  if (input) input.value = '';
  const count = document.getElementById('chat-search-count');
  if (count) count.textContent = '';
}

function updateSearchCount() {
  const count = document.getElementById('chat-search-count');
  if (!count) return;
  if (!state.searchQuery) count.textContent = '';
  else if (!state.searchHits.length) count.textContent = '0';
  else count.textContent = `${state.searchIndex + 1}/${state.searchHits.length}`;
}

async function jumpToMessage(messageId) {
  const id = Number(messageId);
  if (!state.messages.some((item) => item.id === id)) {
    const data = await api(`/api/messages/chat/${state.activeId}/around/${id}`);
    state.messages = data.messages;
    state.renderedIds = new Set(state.messages.map((item) => String(item.id)));
  }
  renderMessages(false);
  const bubble = els.messages.querySelector(`[data-id="${id}"]`);
  if (!bubble) return;
  bubble.scrollIntoView({ block: 'center', behavior: 'smooth' });
  bubble.classList.add('flash');
  setTimeout(() => bubble.classList.remove('flash'), 1400);
}

async function runChatSearch() {
  const input = document.getElementById('chat-search-input');
  const query = input.value.trim();
  state.searchQuery = query;
  state.searchHits = [];
  state.searchIndex = 0;
  if (!query || !state.activeId) {
    updateSearchCount();
    renderMessages(false);
    return;
  }
  try {
    const data = await api(`/api/messages/chat/${state.activeId}/search?q=${encodeURIComponent(query)}`);
    state.searchHits = data.results || [];
    updateSearchCount();
    if (state.searchHits.length) await jumpToMessage(state.searchHits[0].id);
    else renderMessages(false);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function stepChatSearch(direction) {
  if (!state.searchHits.length) return;
  state.searchIndex = (state.searchIndex + direction + state.searchHits.length) % state.searchHits.length;
  updateSearchCount();
  await jumpToMessage(state.searchHits[state.searchIndex].id);
}

function askGalleryAccess() {
  return new Promise((resolve) => {
    let decided = false;
    const finish = (value) => {
      if (decided) return;
      decided = true;
      resolve(value);
    };
    const backdrop = openSheet('Galeria', (sheet, close) => {
      const question = document.createElement('p');
      question.textContent = 'Ao autorizar, o navegador pede as fotos da galeria. Ele entrega ao Lua só as fotos que você confirmar.';
      const actions = document.createElement('div');
      actions.className = 'gallery-actions';
      const yes = document.createElement('button');
      yes.type = 'button';
      yes.className = 'solid';
      yes.textContent = 'Autorizar';
      const no = document.createElement('button');
      no.type = 'button';
      no.className = 'ghost';
      no.textContent = 'Agora não';
      yes.addEventListener('click', () => {
        finish(true);
        close();
        document.getElementById('gallery-files').click();
      });
      no.addEventListener('click', () => {
        finish(false);
        close();
      });
      actions.append(yes, no);
      sheet.append(question, actions);
    });
    const observer = new MutationObserver(() => {
      if (!document.body.contains(backdrop)) {
        observer.disconnect();
        finish(false);
      }
    });
    observer.observe(document.body, { childList: true });
  });
}

function galleryImageFiles(files) {
  return files.filter((file) => {
    const type = String(file.type || '').toLowerCase();
    const name = String(file.name || '').toLowerCase();
    return type.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/.test(name);
  });
}

async function importGalleryPhotos(files) {
  const images = galleryImageFiles(files);
  if (!images.length) {
    toast('Nenhuma foto JPG, PNG, WEBP ou GIF nessa escolha.', 'error');
    return;
  }
  await api('/api/gallery/authorize', { method: 'POST', json: { allowed: true } });
  let saved = 0;
  let skipped = 0;
  let full = false;
  for (let index = 0; index < images.length; index += 30) {
    const batch = images.slice(index, index + 30);
    toast(`Guardando ${Math.min(index + batch.length, images.length)} de ${images.length} fotos…`);
    const body = new FormData();
    batch.forEach((file) => body.append('photos', file));
    const result = await api('/api/gallery/photos', { method: 'POST', body });
    saved += (result.photos || []).length;
    skipped += Number(result.skipped || 0);
    full = Boolean(result.full);
    if (full) break;
  }
  if (!saved && skipped) toast('Essas fotos já estavam na nuvem, ou a galeria chegou ao limite.');
  else if (saved === 1) toast('1 foto guardada na nuvem.');
  else toast(`${saved} fotos guardadas na nuvem.`);
  if (full) toast('A galeria da nuvem chegou a 500 fotos.', 'error');
  await openOwnGallery({ skipAsk: true });
}

async function openOwnGallery(options = {}) {
  try {
    let data = await api('/api/gallery');
    if (!data.authorized) {
      if (options.skipAsk) return;
      await askGalleryAccess();
      return;
    }
    const selected = new Set();
    openSheet('Galeria', (sheet, close) => {
      const help = document.createElement('p');
      help.className = 'muted';
      help.textContent = 'Estas fotos já estão na nuvem. No celular, dá para marcar várias de uma vez. Toque para escolher e enviar.';
      const actions = document.createElement('div');
      actions.className = 'gallery-actions';
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'solid';
      add.textContent = 'Escolher várias fotos';
      add.addEventListener('click', () => {
        close();
        document.getElementById('gallery-files').click();
      });
      const folder = document.createElement('button');
      folder.type = 'button';
      folder.className = 'ghost';
      folder.textContent = 'Trazer uma pasta inteira';
      const folderInput = document.getElementById('gallery-folder');
      folder.hidden = !(folderInput && 'webkitdirectory' in folderInput);
      folder.addEventListener('click', () => {
        close();
        folderInput.click();
      });
      const send = document.createElement('button');
      send.type = 'button';
      send.className = 'ghost';
      send.textContent = 'Enviar';
      send.hidden = !state.activeId;
      const other = document.createElement('button');
      other.type = 'button';
      other.className = 'ghost';
      other.textContent = 'Vídeo ou arquivo';
      other.hidden = !state.activeId;
      other.addEventListener('click', () => {
        close();
        document.getElementById('file-image').click();
      });
      send.addEventListener('click', async () => {
        if (!selected.size) {
          toast('Escolha pelo menos uma foto.', 'error');
          return;
        }
        try {
          const sent = await api('/api/gallery/send', {
            method: 'POST',
            json: { chatId: state.activeId, photoIds: [...selected] },
          });
          (sent.messages || []).forEach((message) => {
            if (state.activeId === message.chatId) state.messages.push(message);
          });
          renderMessages(true);
          close();
          await refreshChats();
          toast(selected.size === 1 ? 'Foto enviada.' : 'Fotos enviadas.');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
      actions.append(add, folder, send, other);
      sheet.append(help, actions);
      if (!data.photos.length) {
        const empty = document.createElement('p');
        empty.className = 'gallery-empty';
        empty.textContent = 'Nenhuma foto na nuvem ainda. O celular só entrega as fotos depois que você as escolhe no seletor.';
        sheet.appendChild(empty);
        return;
      }
      const grid = document.createElement('div');
      grid.className = 'gallery-grid';
      data.photos.forEach((photo) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'gallery-item gallery-pick';
        const img = document.createElement('img');
        img.src = photo.url;
        img.alt = photo.originalName || 'Foto';
        img.loading = 'lazy';
        button.appendChild(img);
        button.addEventListener('click', () => {
          if (selected.has(photo.id)) selected.delete(photo.id);
          else selected.add(photo.id);
          button.classList.toggle('is-selected', selected.has(photo.id));
          const mark = button.querySelector('.pick-mark');
          if (selected.has(photo.id) && !mark) {
            const badge = document.createElement('span');
            badge.className = 'pick-mark';
            badge.textContent = '✓';
            button.appendChild(badge);
          } else if (!selected.has(photo.id) && mark) {
            mark.remove();
          }
          send.textContent = selected.size ? `Enviar ${selected.size}` : 'Enviar';
        });
        grid.appendChild(button);
      });
      sheet.appendChild(grid);
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function openGallery() {
  if (!state.activeId) return;
  try {
    const data = await api(`/api/messages/chat/${state.activeId}/photos`);
    openSheet('Fotos da conversa', (sheet) => {
      const photos = data.photos || [];
      if (!photos.length) {
        const empty = document.createElement('p');
        empty.className = 'gallery-empty';
        empty.textContent = 'Nenhuma foto nesta conversa ainda.';
        sheet.appendChild(empty);
        return;
      }
      const grid = document.createElement('div');
      grid.className = 'gallery-grid';
      photos.forEach((photo) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'gallery-item';
        const img = document.createElement('img');
        img.src = mediaUrl(photo.attachmentPath);
        img.alt = 'Foto da conversa';
        img.loading = 'lazy';
        button.appendChild(img);
        button.addEventListener('click', () => openImage(img.src));
        grid.appendChild(button);
      });
      sheet.appendChild(grid);
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

function imageFileFromList(files) {
  return [...(files || [])].find((file) => file && (!file.type || file.type.startsWith('image/'))) || null;
}

function acceptDroppedImage(file) {
  if (!file || !state.activeId) return;
  if (file.size > MAX_PASTE_IMAGE) {
    toast('A imagem ultrapassa 10 MB.', 'error');
    return;
  }
  openImageComposer(file);
}

function openImageComposer(file) {
  if (!state.activeId) {
    toast('Abra uma conversa para enviar a foto.');
    return;
  }
  openSheet('Enviar foto', (sheet, close) => {
    const preview = document.createElement('div');
    preview.className = 'preview-send';
    const img = document.createElement('img');
    const previewUrl = URL.createObjectURL(file);
    img.src = previewUrl;
    img.alt = 'Prévia da foto';
    preview.appendChild(img);
    const meta = document.createElement('p');
    meta.className = 'preview-meta';
    const megabytes = file.size / (1024 * 1024);
    meta.textContent = `${file.name || 'Foto'} · ${megabytes >= 0.1 ? `${megabytes.toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`}`;
    const single = document.createElement('label');
    single.className = 'checkline';
    const box = document.createElement('input');
    box.type = 'checkbox';
    const span = document.createElement('span');
    span.textContent = 'Visualização única';
    single.append(box, span);
    const send = document.createElement('button');
    send.className = 'solid preview-send-btn';
    send.type = 'button';
    send.textContent = 'Enviar foto';
    const finish = () => {
      URL.revokeObjectURL(previewUrl);
      close();
    };
    send.addEventListener('click', async () => {
      send.disabled = true;
      send.textContent = 'Enviando...';
      const body = new FormData();
      body.append('file', file);
      body.append('kind', 'image');
      body.append('singleView', box.checked ? '1' : '0');
      try {
        if (state.replyTo) body.append('replyToId', String(state.replyTo.id));
        const data = await api(`/api/messages/chat/${state.activeId}/media`, { method: 'POST', body });
        clearReply();
        finish();
        if (data.message && data.message.chatId === state.activeId) {
          if (!state.messages.some((item) => item.id === data.message.id)) state.messages.push(data.message);
          renderMessages(true);
        }
      } catch (err) {
        toast(err.message, 'error');
        send.disabled = false;
        send.textContent = 'Enviar foto';
      }
    });
    sheet.append(preview, meta, single, send);
  });
}

function recordHud() {
  let hud = document.getElementById('record-hud');
  if (!hud) {
    hud = document.createElement('div');
    hud.id = 'record-hud';
    hud.className = 'record-hud hidden';
    hud.innerHTML = '<div class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div><strong>Gravando…</strong><span id="record-secs">0s</span><small>solte para enviar · arraste para fora para cancelar</small>';
    document.getElementById('active-chat').insertBefore(hud, document.getElementById('composer'));
  }
  return hud;
}

function setRecordingUi(active, ms = 0) {
  const mic = document.getElementById('btn-mic');
  const hud = recordHud();
  mic.classList.toggle('recording', active);
  hud.classList.toggle('hidden', !active);
  if (active) {
    mic.title = `Gravando ${Math.floor(ms / 1000)}s`;
    const secs = document.getElementById('record-secs');
    if (secs) secs.textContent = `${Math.floor(ms / 1000)}s`;
  } else {
    mic.title = 'Segure para gravar';
    mic.style.background = '';
  }
}

async function startHoldRecord() {
  if (!state.activeId || state.recording) return;
  try {
    await state.recorder.start((ms) => setRecordingUi(true, ms));
    state.recording = true;
    state.holdRecording = true;
    setRecordingUi(true, 0);
    startSpeechCapture();
    emitRecording(true);
  } catch {
    toast('Sem acesso ao microfone. Confira a permissão do navegador.', 'error');
  }
}

async function finishHoldRecord(send) {
  const mic = document.getElementById('btn-mic');
  if (!state.recording) return;
  state.holdRecording = false;
  if (!send) {
    state.recorder.cancel();
    state.recording = false;
    setRecordingUi(false);
    stopSpeechCapture();
    emitRecording(false);
    toast('Áudio cancelado.');
    return;
  }
  try {
    const recorded = await state.recorder.finish();
    const transcript = await stopSpeechCapture();
    emitRecording(false);
    state.recording = false;
    setRecordingUi(false);
    if (recorded.durationMs < 400) {
      toast('Segure um pouquinho mais para gravar.');
      return;
    }
    const body = new FormData();
    const ext = recorded.type.includes('mp4') ? 'mp4' : recorded.type.includes('ogg') ? 'ogg' : 'webm';
    body.append('file', recorded.blob, `audio.${ext}`);
    body.append('kind', 'audio');
    body.append('durationMs', String(recorded.durationMs));
    if (state.replyTo) body.append('replyToId', String(state.replyTo.id));
    if (transcript) body.append('transcript', transcript);
    await api(`/api/messages/chat/${state.activeId}/media`, { method: 'POST', body });
    clearReply();
    toast(transcript ? 'Áudio enviado com transcrição.' : 'Áudio enviado.');
  } catch (err) {
    state.recording = false;
    setRecordingUi(false);
    emitRecording(false);
    toast(err.message || 'Não deu para enviar o áudio.', 'error');
  }
}

async function toggleRecord() {
  if (state.holdRecording) return;
  if (!state.recording) {
    await startHoldRecord();
    state.holdRecording = false;
    toast('Gravando… toque de novo para enviar, Esc cancela.');
    return;
  }
  await finishHoldRecord(true);
}

document.getElementById('composer').addEventListener('submit', (event) => {
  event.preventDefault();
  sendText();
});
els.text.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendText();
  }
});
function fitVisibleArea() {
  const viewport = window.visualViewport;
  const height = viewport ? viewport.height : window.innerHeight;
  document.documentElement.style.setProperty('--app-height', `${Math.round(height)}px`);
  if (window.scrollY) window.scrollTo(0, 0);
}

function resizeComposer() {
  els.text.style.height = 'auto';
  const limit = window.matchMedia('(max-width: 480px)').matches ? 140 : 120;
  els.text.style.height = `${Math.min(els.text.scrollHeight, limit)}px`;
  els.text.scrollTop = els.text.scrollHeight;
}

fitVisibleArea();
window.addEventListener('resize', () => {
  fitVisibleArea();
  if (state.activeId) renderHeader();
});
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', fitVisibleArea);
  window.visualViewport.addEventListener('scroll', fitVisibleArea);
}

els.text.addEventListener('input', () => {
  resizeComposer();
  if (state.activeId && !state.editing) saveDraft(state.activeId, els.text.value);
  if (!state.socket || !state.activeId) return;
  state.socket.emit('typing', { chatId: state.activeId, typing: true });
  clearTimeout(state.typingTimer);
  state.typingTimer = setTimeout(() => {
    state.socket.emit('typing', { chatId: state.activeId, typing: false });
  }, 900);
});
els.search.addEventListener('input', renderChatList);
document.getElementById('btn-new').addEventListener('click', () => openDirectory().catch((err) => toast(err.message, 'error')));
document.getElementById('btn-group').addEventListener('click', () => openGroupCreator().catch((err) => toast(err.message, 'error')));
document.getElementById('btn-profile').addEventListener('click', () => openProfile().catch((err) => toast(err.message, 'error')));
document.getElementById('btn-mailbox').addEventListener('click', () => openMailbox().catch((err) => toast(err.message, 'error')));
document.getElementById('gallery-files').addEventListener('change', (event) => {
  const files = [...(event.target.files || [])];
  event.target.value = '';
  if (files.length) importGalleryPhotos(files).catch((err) => toast(err.message, 'error'));
});
document.getElementById('gallery-folder').addEventListener('change', (event) => {
  const files = [...(event.target.files || [])];
  event.target.value = '';
  if (files.length) importGalleryPhotos(files).catch((err) => toast(err.message, 'error'));
});

async function lockFromButton() {
  await playLockVeil();
  if (state.socket) {
    state.socket.disconnect();
    state.socket = null;
  }
  try {
    const me = await lockApp();
    if (!me) return;
    state.me = me.user;
    state.settings = me.settings;
    applyTheme(me.settings.theme);
    applyBubbleDensity(me.settings.bubbleDensity);
    renderMe();
    connect();
    await refreshChats();
    try {
      Object.keys(sessionStorage).filter((key) => key.startsWith('lua_chat_')).forEach((key) => sessionStorage.removeItem(key));
    } catch {
      /* a tranca da conversa volta a pedir o código */
    }
    if (state.activeId) await openChat(state.activeId);
    playAppEnter();
    playUnlockBloom();
    await revealPendingLetters();
    refreshMailboxCount().catch(() => {});
  } catch (err) {
    toast(err.message, 'error');
  }
}

document.getElementById('btn-lock-app').addEventListener('click', () => {
  lockFromButton();
});
document.getElementById('btn-lock-chat').addEventListener('click', () => {
  lockFromButton();
});
document.getElementById('btn-members').addEventListener('click', openMembers);
document.getElementById('btn-back').addEventListener('click', async () => {
  if (state.editing) cancelEdit();
  if (state.activeId) saveDraft(state.activeId, els.text.value);
  await playChatLeave(els.shell, els.active);
  els.shell.classList.remove('chat-open');
  hideLetterPeople();
  if (els.text) els.text.placeholder = 'Escreva algo…';
  renderChatList();
});
document.getElementById('btn-search-chat').addEventListener('click', () => {
  const bar = document.getElementById('chat-search');
  bar.classList.remove('hidden');
  document.getElementById('chat-search-input').focus();
});
document.getElementById('chat-search-close').addEventListener('click', () => {
  closeChatSearch();
  renderMessages(false);
});
document.getElementById('chat-search-prev').addEventListener('click', () => {
  stepChatSearch(-1).catch((err) => toast(err.message, 'error'));
});
document.getElementById('chat-search-next').addEventListener('click', () => {
  stepChatSearch(1).catch((err) => toast(err.message, 'error'));
});
let searchTimer = null;
document.getElementById('chat-search-input').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    runChatSearch().catch((err) => toast(err.message, 'error'));
  }, 220);
});
document.getElementById('btn-gallery').addEventListener('click', () => openGallery());
document.getElementById('chat-title').addEventListener('click', () => openGallery());
document.getElementById('chat-avatar').addEventListener('click', () => openAvatarViewer());
document.getElementById('me-avatar').addEventListener('click', () => openAvatarViewer(state.me));
document.getElementById('btn-call').addEventListener('click', () => {
  const chat = activeChat();
  if (!chat || chat.type !== 'direct') return;
  calls.start(state.socket, chat.id, chat.title);
});
document.getElementById('btn-location').addEventListener('click', () => shareLocation());
document.getElementById('select-cancel').addEventListener('click', () => clearSelection());
document.getElementById('select-forward').addEventListener('click', () => forwardSelected());
document.getElementById('select-delete').addEventListener('click', () => deleteSelected());

const dropHint = document.getElementById('drop-hint');
const chatPane = document.getElementById('chat-pane');
let dragDepth = 0;
chatPane.addEventListener('dragenter', (event) => {
  if (!state.activeId) return;
  const types = [...((event.dataTransfer && event.dataTransfer.types) || [])];
  if (!types.includes('Files')) return;
  event.preventDefault();
  dragDepth += 1;
  dropHint.classList.remove('hidden');
});
chatPane.addEventListener('dragover', (event) => {
  if (!state.activeId) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
});
chatPane.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropHint.classList.add('hidden');
});
chatPane.addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  dropHint.classList.add('hidden');
  if (!state.activeId) return;
  const file = imageFileFromList(event.dataTransfer && event.dataTransfer.files);
  if (!file) {
    toast('Solte uma imagem para enviar.', 'error');
    return;
  }
  acceptDroppedImage(file);
});
function closeMuteMenu() {
  dismissLayers('.mute-menu');
}

async function setMuteDuration(duration) {
  const chat = activeChat();
  if (!chat) return;
  try {
    const data = await api(`/api/chats/${chat.id}/mute`, {
      method: 'POST',
      json: { muted: duration !== 'off', duration },
    });
    chat.muted = data.muted;
    chat.mutedUntil = data.mutedUntil;
    await refreshChats();
    renderHeader();
    const labels = {
      off: 'Notificações de volta. Pode falar à vontade.',
      '8h': 'Silenciada por 8 horas. A gente avisa depois.',
      '1d': 'Silenciada por 1 dia. Respira.',
      always: 'Silenciada para sempre — até você mudar de ideia.',
    };
    toast(labels[duration] || 'Preferência salva.');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function openMuteMenu(anchor) {
  const chat = activeChat();
  if (!chat || !anchor) return;
  closeMuteMenu();
  const menu = document.createElement('div');
  menu.className = 'mute-menu';
  menu.setAttribute('role', 'menu');
  const kicker = document.createElement('div');
  kicker.className = 'menu-kicker';
  kicker.textContent = chat.muted ? 'Notificações' : 'Silenciar conversa';
  menu.appendChild(kicker);
  const rect = anchor.getBoundingClientRect();
  const options = chat.muted
    ? [['off', 'Ativar notificações', MENU_ICONS.bell]]
    : [
      ['8h', 'Silenciar por 8 horas', MENU_ICONS.clock],
      ['1d', 'Silenciar por 1 dia', MENU_ICONS.mute],
      ['always', 'Silenciar sempre', MENU_ICONS.mute],
    ];
  if (chat.muted) {
    options.push(
      ['8h', 'Trocar para 8 horas', MENU_ICONS.clock],
      ['1d', 'Trocar para 1 dia', MENU_ICONS.mute],
      ['always', 'Manter sempre', MENU_ICONS.mute]
    );
  }
  options.forEach(([duration, label, icon]) => {
    menu.appendChild(menuButton(label, icon, async () => {
      closeMuteMenu();
      await setMuteDuration(duration);
    }));
  });
  document.body.appendChild(menu);
  const box = menu.getBoundingClientRect();
  menu.style.top = `${Math.max(8, Math.min(window.innerHeight - box.height - 8, rect.bottom + 8))}px`;
  menu.style.left = `${Math.max(8, Math.min(window.innerWidth - box.width - 8, rect.right - box.width))}px`;
  const dismiss = (ev) => {
    if (ev.target.closest('.mute-menu, #btn-mute, #btn-chat-tools')) return;
    closeMuteMenu();
    document.removeEventListener('click', dismiss);
  };
  setTimeout(() => document.addEventListener('click', dismiss), 0);
}

document.getElementById('btn-mute').addEventListener('click', (event) => {
  openMuteMenu(event.currentTarget);
});

function closeActionMenu() {
  dismissLayers('.action-menu');
}

document.getElementById('btn-chat-tools').addEventListener('click', (event) => {
  const chat = activeChat();
  if (!chat) return;
  const existing = document.querySelector('.action-menu');
  closeActionMenu();
  closeMuteMenu();
  if (existing) return;
  const menu = document.createElement('div');
  menu.className = 'action-menu';
  menu.setAttribute('role', 'menu');
  const anchor = event.currentTarget;
  const run = (fn) => () => {
    closeActionMenu();
    fn();
  };
  menu.append(
    menuButton('Buscar na conversa', MENU_ICONS.search, run(() => document.getElementById('btn-search-chat').click())),
    menuButton('Fotos da conversa', MENU_ICONS.photos, run(() => openGallery())),
    menuButton(chat.muted ? 'Notificações' : 'Silenciar', chat.muted ? MENU_ICONS.bell : MENU_ICONS.mute, run(() => openMuteMenu(anchor))),
    menuButton('Opções da conversa', MENU_ICONS.more, run(() => openChatOptions())),
    menuButton('Limpar conversa', MENU_ICONS.more, run(() => clearActiveChat()))
  );
  if (chat.type === 'group') {
    menu.appendChild(menuButton('Membros', MENU_ICONS.members, run(() => openMembers())));
  }
  document.body.appendChild(menu);
  const rect = anchor.getBoundingClientRect();
  const box = menu.getBoundingClientRect();
  menu.style.position = 'fixed';
  menu.style.zIndex = '90';
  menu.style.top = `${Math.max(8, Math.min(window.innerHeight - box.height - 8, rect.bottom + 8))}px`;
  menu.style.left = `${Math.max(8, Math.min(window.innerWidth - box.width - 8, rect.right - box.width))}px`;
  const dismiss = (ev) => {
    if (ev.target.closest('.action-menu, #btn-chat-tools')) return;
    closeActionMenu();
    document.removeEventListener('click', dismiss);
  };
  setTimeout(() => document.addEventListener('click', dismiss), 0);
});

async function ensureWallpapers() {
  if (state.wallpapers) return state.wallpapers;
  const data = await api('/api/chats/meta/wallpapers');
  state.wallpapers = data.wallpapers || [];
  return state.wallpapers;
}

async function requestAdminRestore(button) {
  if (!state.chatsSealed || state.restoreRequested) return;
  button.disabled = true;
  try {
    await api('/api/chats/restore-request', { method: 'POST', json: {} });
    state.restoreRequested = true;
    button.textContent = 'Administrador avisado';
    toast('O administrador foi avisado.');
  } catch (err) {
    button.disabled = false;
    toast(err.message, 'error');
  }
}

async function clearActiveChat() {
  const chat = activeChat();
  if (!chat) return;
  if (!confirm('Limpar esta conversa só para você? As mensagens somem da sua tela.')) return;
  try {
    await api(`/api/chats/${chat.id}/clear`, { method: 'POST', json: {} });
    state.messages = [];
    renderMessages();
    await refreshChats();
    toast('Conversa limpa.');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function openChatOptions() {
  const chat = activeChat();
  if (!chat) return;
  openSheet('Opções da conversa', async (sheet) => {
    const intro = document.createElement('p');
    intro.className = 'muted';
    intro.textContent = 'Fundo, silêncio e mensagens que somem — só nesta conversa.';
    const wpLabel = document.createElement('div');
    wpLabel.className = 'section-label';
    wpLabel.textContent = 'Papel de parede';
    const grid = document.createElement('div');
    grid.className = 'wallpaper-grid';
    try {
      const walls = await ensureWallpapers();
      walls.forEach((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = item.label;
        btn.className = item.id === 'none' ? '' : `wp-${item.id}`;
        if (item.id === 'none') {
          btn.style.background = 'var(--panel-solid)';
          btn.style.color = 'var(--text)';
          btn.style.textShadow = 'none';
        }
        if ((chat.wallpaper || 'none') === item.id) btn.classList.add('active');
        btn.addEventListener('click', async () => {
          try {
            const data = await api(`/api/chats/${chat.id}/wallpaper`, {
              method: 'POST',
              json: { wallpaper: item.id },
            });
            chat.wallpaper = data.wallpaper;
            applyWallpaper();
            grid.querySelectorAll('button').forEach((node) => node.classList.remove('active'));
            btn.classList.add('active');
            toast(item.id === 'none' ? 'Fundo padrão restaurado.' : `Fundo “${item.label}” aplicado.`);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
        grid.appendChild(btn);
      });
    } catch (err) {
      grid.textContent = err.message;
    }
    const disLabel = document.createElement('div');
    disLabel.className = 'section-label';
    disLabel.textContent = 'Mensagens temporárias';
    const disHelp = document.createElement('p');
    disHelp.className = 'muted';
    disHelp.textContent = chat.type === 'group' && chat.ownerId !== state.me.id
      ? 'Só o dono do grupo altera isso.'
      : 'Novas mensagens somem depois do prazo. As antigas continuam.';
    const opts = document.createElement('div');
    opts.className = 'disappear-opts';
    const choices = [
      [0, 'Desligado'],
      [30, '30 segundos'],
      [3600, '1 hora'],
      [86400, '1 dia'],
      [604800, '7 dias'],
    ];
    choices.forEach(([seconds, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      if (Number(chat.disappearSeconds || 0) === seconds) btn.classList.add('active');
      btn.disabled = chat.type === 'group' && chat.ownerId !== state.me.id;
      btn.addEventListener('click', async () => {
        try {
          const data = await api(`/api/chats/${chat.id}/disappear`, {
            method: 'POST',
            json: { seconds },
          });
          chat.disappearSeconds = data.disappearSeconds;
          opts.querySelectorAll('button').forEach((node) => node.classList.remove('active'));
          btn.classList.add('active');
          renderHeader();
          toast(seconds ? `Mensagens novas somem após ${label.toLowerCase()}.` : 'Mensagens temporárias desligadas.');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
      opts.appendChild(btn);
    });
    const clearBtn = document.createElement('button');
    clearBtn.className = 'danger';
    clearBtn.type = 'button';
    clearBtn.textContent = 'Limpar conversa';
    clearBtn.addEventListener('click', () => clearActiveChat());
    const archiveBtn = document.createElement('button');
    archiveBtn.className = 'ghost';
    archiveBtn.type = 'button';
    archiveBtn.textContent = chat.archived ? 'Desarquivar conversa' : 'Arquivar conversa';
    archiveBtn.addEventListener('click', async () => {
      try {
        const data = await api(`/api/chats/${chat.id}/archive`, { method: 'POST', json: { archived: !chat.archived } });
        chat.archived = data.archived;
        toast(chat.archived ? 'Conversa arquivada. Ela some da lista e continua salva.' : 'Conversa de volta na lista.');
        await refreshChats();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const folderLabel = document.createElement('div');
    folderLabel.className = 'section-label';
    folderLabel.textContent = 'Pasta';
    const folderRow = document.createElement('div');
    folderRow.className = 'disappear-opts';
    const folderChoices = ['', 'Família', 'Trabalho', 'Amigos'];
    const paintFolders = () => {
      folderRow.replaceChildren();
      folderChoices.forEach((label) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = label || 'Sem pasta';
        if ((chat.folder || '') === label) btn.classList.add('active');
        btn.addEventListener('click', () => saveFolder(chat, label, paintFolders));
        folderRow.appendChild(btn);
      });
    };
    paintFolders();
    const customFolder = document.createElement('input');
    customFolder.className = 'field';
    customFolder.placeholder = 'Outra pasta';
    customFolder.maxLength = 24;
    const saveCustom = document.createElement('button');
    saveCustom.className = 'ghost';
    saveCustom.type = 'button';
    saveCustom.textContent = 'Usar esta pasta';
    saveCustom.addEventListener('click', () => saveFolder(chat, customFolder.value, paintFolders));
    const themeLabel = document.createElement('div');
    themeLabel.className = 'section-label';
    themeLabel.textContent = 'Tema desta conversa';
    const themeRow = document.createElement('div');
    themeRow.className = 'disappear-opts';
    [['inherit', 'Igual ao app'], ['light', 'Claro'], ['dark', 'Escuro']].forEach(([id, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      if ((chat.chatTheme || 'inherit') === id) btn.classList.add('active');
      btn.addEventListener('click', async () => {
        try {
          const data = await api(`/api/chats/${chat.id}/theme`, { method: 'POST', json: { theme: id } });
          chat.chatTheme = data.chatTheme;
          applyChatTheme();
          themeRow.querySelectorAll('button').forEach((node) => node.classList.remove('active'));
          btn.classList.add('active');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
      themeRow.appendChild(btn);
    });
    const pinChatBtn = document.createElement('button');
    pinChatBtn.className = 'ghost';
    pinChatBtn.type = 'button';
    pinChatBtn.textContent = chat.chatPinned ? 'Desafixar conversa' : 'Fixar conversa no topo';
    pinChatBtn.addEventListener('click', async () => {
      try {
        const data = await api(`/api/chats/${chat.id}/pin-chat`, { method: 'POST', json: { pinned: !chat.chatPinned } });
        chat.chatPinned = data.pinned;
        await refreshChats();
        playMoonHeart(data.pinned ? 'Conversa fixada' : 'Conversa desafixada');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const unreadBtn = document.createElement('button');
    unreadBtn.className = 'ghost';
    unreadBtn.type = 'button';
    unreadBtn.textContent = 'Marcar como não lida';
    unreadBtn.addEventListener('click', async () => {
      try {
        await api(`/api/chats/${chat.id}/unread`, { method: 'POST', json: { unread: true } });
        toast('Conversa marcada como não lida.');
        await refreshChats();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const lockChatBtn = document.createElement('button');
    lockChatBtn.className = 'ghost';
    lockChatBtn.type = 'button';
    lockChatBtn.textContent = chat.locked ? 'Destrancar conversa' : 'Trancar conversa';
    lockChatBtn.addEventListener('click', async () => {
      try {
        const data = await api(`/api/chats/${chat.id}/lock`, { method: 'POST', json: { locked: !chat.locked } });
        chat.locked = data.locked;
        if (!data.locked) {
          try { sessionStorage.removeItem(chatUnlockKey(chat.id)); } catch { /* sem armazenamento */ }
        }
        await refreshChats();
        toast(data.locked ? 'Conversa trancada. O código será pedido para abrir.' : 'Conversa destrancada.');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const wishBtn = document.createElement('button');
    wishBtn.className = 'ghost';
    wishBtn.type = 'button';
    wishBtn.textContent = chat.peer ? `Desejos de ${chat.peer.displayName}` : 'Meus desejos';
    wishBtn.addEventListener('click', () => openWishes(chat.peer ? chat.peer.id : state.me.id, chat.id));
    const blockBtn = document.createElement('button');
    blockBtn.className = 'ghost';
    blockBtn.type = 'button';
    blockBtn.textContent = 'Bloquear contato';
    blockBtn.hidden = !(chat.type === 'direct' && chat.peer && chat.peer.username !== 'cartas');
    blockBtn.addEventListener('click', async () => {
      try {
        await api('/api/blocks', { method: 'POST', json: { userId: chat.peer.id, blocked: true } });
        toast('Contato bloqueado. As mensagens desta conversa param.');
        playMoonHeart('Contato bloqueado');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    sheet.append(intro, pinChatBtn, unreadBtn, lockChatBtn, wishBtn, blockBtn, clearBtn, archiveBtn, folderLabel, folderRow, customFolder, saveCustom, themeLabel, themeRow, wpLabel, grid, disLabel, disHelp, opts);
  });
}

document.getElementById('btn-chat-more').addEventListener('click', () => openChatOptions());
document.getElementById('btn-attach').addEventListener('click', () => {
  if (!state.activeId) return;
  openOwnGallery().catch((err) => toast(err.message, 'error'));
});
document.getElementById('file-image').addEventListener('change', (event) => {
  const files = [...(event.target.files || [])];
  event.target.value = '';
  if (!files.length) return;
  const images = files.filter((file) => String(file.type || '').startsWith('image/'));
  if (files.length > 1 && images.length === files.length) {
    sendAlbum(images).catch((err) => toast(err.message, 'error'));
    return;
  }
  const file = files[0];
  if (String(file.type || '').startsWith('video/')) openVideoComposer(file);
  else if (String(file.type || '').startsWith('image/')) openImageComposer(file);
  else sendChatFile(file).catch((err) => toast(err.message, 'error'));
});
document.addEventListener('paste', (event) => {
  if (!clipboardImageFile(event.clipboardData)) return;
  if (event.target instanceof Element && event.target.closest('.modal-backdrop')) return;
  event.preventDefault();
  openPastedImage(event.clipboardData);
});
(() => {
  const mic = document.getElementById('btn-mic');
  let holdTimer = null;
  let pointerId = null;
  let canceledBySlide = false;
  const clearHold = () => {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = null;
  };
  const onDown = (event) => {
    if (!state.activeId || state.recording) return;
    if (event.button != null && event.button !== 0) return;
    event.preventDefault();
    canceledBySlide = false;
    pointerId = event.pointerId;
    mic.setPointerCapture?.(pointerId);
    holdTimer = setTimeout(() => {
      holdTimer = null;
      startHoldRecord();
    }, 180);
  };
  const onUp = async (event) => {
    if (pointerId != null && event.pointerId !== pointerId) return;
    clearHold();
    pointerId = null;
    if (!state.recording) return;
    await finishHoldRecord(!canceledBySlide);
  };
  const onMove = (event) => {
    if (!state.recording || !state.holdRecording) return;
    const rect = mic.getBoundingClientRect();
    const x = event.clientX;
    const y = event.clientY;
    const far = x < rect.left - 40 || x > rect.right + 40 || y < rect.top - 60 || y > rect.bottom + 40;
    if (far) canceledBySlide = true;
  };
  const onCancel = async () => {
    clearHold();
    if (state.recording) await finishHoldRecord(false);
  };
  mic.addEventListener('pointerdown', onDown);
  mic.addEventListener('pointerup', onUp);
  mic.addEventListener('pointercancel', onCancel);
  mic.addEventListener('pointermove', onMove);
  mic.addEventListener('contextmenu', (event) => event.preventDefault());
  mic.addEventListener('click', (event) => {
    if (state.holdRecording || holdTimer) {
      event.preventDefault();
      return;
    }
    if (!state.activeId) return;
    toggleRecord();
  });
})();

els.messages.addEventListener('scroll', () => {
  if (els.messages.scrollTop < 80) loadOlderMessages();
  syncScrollFab();
});
els.scrollFab?.addEventListener('click', () => {
  els.messages.scrollTo({ top: els.messages.scrollHeight, behavior: 'smooth' });
  setTimeout(syncScrollFab, 320);
});
function keepLatestVisible() {
  requestAnimationFrame(() => {
    els.messages.scrollTop = els.messages.scrollHeight;
  });
}
els.text.addEventListener('focus', () => {
  fitVisibleArea();
  resizeComposer();
  keepLatestVisible();
});
els.text.addEventListener('input', () => {
  document.getElementById('composer')?.classList.toggle('has-text', Boolean(els.text.value.trim()));
});
async function sendSticker(sticker) {
  if (!state.activeId) return;
  try {
    const data = await api(`/api/messages/chat/${state.activeId}/sticker`, {
      method: 'POST',
      json: { kind: sticker.kind, ref: sticker.ref, replyToId: state.replyTo ? state.replyTo.id : null },
    });
    clearReply();
    if (!state.messages.some((item) => item.id === data.message.id)) state.messages.push(data.message);
    renderMessages(true);
    await refreshChats();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function openStickers() {
  document.querySelector('.sticker-panel')?.remove();
  keepLatestVisible();
  const panel = document.createElement('div');
  panel.className = 'sticker-panel';
  const tabs = document.createElement('div');
  tabs.className = 'sticker-tabs';
  const grid = document.createElement('div');
  grid.className = 'sticker-grid';
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'sticker-add';
  add.textContent = 'Adicionar figurinha';
  add.addEventListener('click', () => document.getElementById('file-sticker').click());
  let data;
  try {
    data = await api('/api/stickers');
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  const show = (items) => {
    grid.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('div');
      empty.textContent = 'Nenhuma figurinha ainda. Adicione a primeira.';
      grid.appendChild(empty);
      return;
    }
    items.forEach((sticker) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = sticker.label || 'Figurinha';
      const img = document.createElement('img');
      img.src = sticker.url;
      img.alt = sticker.label || 'Figurinha';
      btn.appendChild(img);
      btn.addEventListener('click', () => {
        panel.remove();
        sendSticker(sticker);
      });
      grid.appendChild(btn);
    });
  };
  [['Lua', data.builtin], ['Recentes', data.recent], ['Minhas', data.mine]].forEach(([label, items], index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.addEventListener('click', () => show(items || []));
    tabs.appendChild(btn);
    if (index === 0) show(items || []);
  });
  panel.append(tabs, add, grid);
  document.getElementById('active-chat').appendChild(panel);
}

document.getElementById('btn-sticker').addEventListener('click', () => {
  const existing = document.querySelector('.sticker-panel');
  if (existing) existing.remove();
  else openStickers();
});
document.getElementById('file-sticker').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const body = new FormData();
  body.append('file', file);
  try {
    await api('/api/stickers', { method: 'POST', body });
    toast('Figurinha salva.');
    document.querySelector('.sticker-panel')?.remove();
    openStickers();
  } catch (err) {
    toast(err.message, 'error');
  }
});
document.getElementById('btn-emoji').addEventListener('click', (event) => {
  event.stopPropagation();
  const existing = document.querySelector('.emoji-pop');
  if (existing) {
    existing.remove();
    return;
  }
  openEmojiPicker();
});
document.addEventListener('click', (event) => {
  const pop = document.querySelector('.emoji-pop');
  if (!pop) return;
  if (pop.contains(event.target) || event.target.closest('#btn-emoji')) return;
  pop.remove();
});
document.getElementById('pin-bar')?.addEventListener('click', () => {
  const chat = activeChat();
  if (chat && chat.pinned) jumpToMessage(chat.pinned.id).catch((err) => toast(err.message, 'error'));
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.recording) {
    finishHoldRecord(false);
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    clearTimeout(state.hideLockTimer);
    state.hideLockTimer = null;
    if (state.activeId) markRead(state.activeId);
    return;
  }
  if (!state.settings || !state.settings.lockOnHide || calls.active()) return;
  if (document.querySelector('.gate')) return;
  clearTimeout(state.hideLockTimer);
  state.hideLockTimer = setTimeout(() => {
    if (document.visibilityState === 'hidden' && state.settings.lockOnHide && !calls.active()) lockFromButton();
  }, 700);
});
document.addEventListener('keyup', (event) => {
  if (event.key !== 'PrintScreen' || !state.socket || !state.activeId) return;
  const chat = activeChat();
  if (!chat || chat.type !== 'direct') return;
  state.socket.emit('chat:screenshot', { chatId: state.activeId });
});

function typingNamesFor(chatId) {
  const bucket = state.typingChats.get(chatId);
  if (!bucket) return [];
  return [...bucket.values()].map((entry) => entry.name);
}

function typingLabel(names) {
  if (names.length === 1) return `${names[0]} está digitando`;
  if (names.length === 2) return `${names[0]} e ${names[1]} estão digitando`;
  return `${names[0]} e mais ${names.length - 1} estão digitando`;
}

function typingLabelFor(chatId) {
  const bucket = state.typingChats.get(chatId);
  if (!bucket || !bucket.size) return '';
  const entries = [...bucket.values()];
  const recording = entries.filter((entry) => entry.activity === 'recording').map((entry) => entry.name);
  const typing = entries.filter((entry) => entry.activity !== 'recording').map((entry) => entry.name);
  const parts = [];
  if (recording.length === 1) parts.push(`${recording[0]} está gravando áudio`);
  else if (recording.length === 2) parts.push(`${recording[0]} e ${recording[1]} estão gravando áudio`);
  else if (recording.length > 2) parts.push(`${recording[0]} e mais ${recording.length - 1} estão gravando áudio`);
  if (typing.length) parts.push(typingLabel(typing));
  return parts.join(' · ');
}

function noteTyping(payload) {
  if (!payload || !payload.chatId || !payload.userId) return;
  if (!state.typingChats.has(payload.chatId)) state.typingChats.set(payload.chatId, new Map());
  const bucket = state.typingChats.get(payload.chatId);
  const previous = bucket.get(payload.userId);
  if (previous && previous.timer) clearTimeout(previous.timer);
  if (!payload.typing) {
    bucket.delete(payload.userId);
  } else {
    const timer = setTimeout(() => {
      bucket.delete(payload.userId);
      if (payload.chatId === state.activeId) renderTyping();
      renderChatList();
    }, 4200);
    bucket.set(payload.userId, {
      name: payload.displayName || 'Alguém',
      activity: payload.activity === 'recording' ? 'recording' : 'typing',
      timer,
    });
  }
  if (payload.chatId === state.activeId) renderTyping();
  renderChatList();
}

function renderTyping() {
  els.typing.replaceChildren();
  const names = typingNamesFor(state.activeId);
  if (!names.length) return;
  const label = document.createElement('span');
  label.textContent = typingLabelFor(state.activeId);
  const dots = document.createElement('span');
  dots.className = 'typing-dots';
  dots.setAttribute('aria-hidden', 'true');
  dots.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
  els.typing.append(label, dots);
}

function resolveUnreadMark() {
  const mark = state.unreadMark;
  if (!mark || mark.chatId !== state.activeId || !mark.count || mark.beforeId) return;
  let seen = 0;
  for (let index = state.messages.length - 1; index >= 0; index -= 1) {
    const message = state.messages[index];
    if (message.senderId === state.me.id) continue;
    seen += 1;
    if (seen >= mark.count) {
      mark.beforeId = message.id;
      return;
    }
  }
  if (state.messages.length) mark.beforeId = state.messages[0].id;
}

function renderPinBar() {
  const bar = document.getElementById('pin-bar');
  if (!bar) return;
  const chat = activeChat();
  const pinned = chat && chat.pinned;
  bar.classList.toggle('hidden', !pinned);
  bar.replaceChildren();
  if (!pinned) return;
  const label = document.createElement('small');
  label.textContent = 'Mensagem fixada';
  const text = document.createElement('span');
  text.textContent = `${pinned.senderName}: ${pinned.preview || 'Mensagem'}`;
  bar.append(label, text);
}

function emojiNode(glyph, className) {
  const item = lookupEmoji(glyph);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!item || reduce) {
    const span = document.createElement('span');
    span.textContent = glyph;
    return span;
  }
  const img = document.createElement('img');
  if (className) img.className = className;
  img.src = emojiSrc(item);
  img.alt = glyph;
  img.draggable = false;
  return img;
}

function paintReactions(bubble, message) {
  bubble.querySelector('.react-row')?.remove();
  const reactions = message.reactions || [];
  if (!reactions.length || message.deletedForAll) return;
  const row = document.createElement('div');
  row.className = 'react-row';
  reactions.forEach((reaction) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `react-chip${reaction.mine ? ' mine' : ''}`;
    chip.title = (reaction.people || []).join(', ');
    chip.append(emojiNode(reaction.emoji), document.createTextNode(String(reaction.count)));
    chip.addEventListener('click', (event) => {
      event.stopPropagation();
      reactToMessage(message, reaction.emoji);
    });
    row.appendChild(chip);
  });
  const foot = bubble.querySelector('.foot');
  if (foot) bubble.insertBefore(row, foot);
  else bubble.appendChild(row);
}

async function reactToMessage(message, emoji, options = {}) {
  if (!message || typeof message.id !== 'number' || message.deletedForAll) return;
  if (options.keep) {
    const mine = (message.reactions || []).find((item) => item.mine);
    if (mine && mine.emoji === emoji) return;
  }
  try {
    const data = await api(`/api/messages/${message.id}/react`, { method: 'POST', json: { emoji } });
    message.reactions = data.reactions || [];
    const bubble = els.messages.querySelector(`[data-id="${message.id}"]`);
    if (bubble) paintReactions(bubble, message);
    const box = els.messages;
    if (box.scrollHeight - box.scrollTop - box.clientHeight < 180) stickMessagesToLatest();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function openReactionTray(message, event) {
  document.querySelectorAll('.react-tray').forEach((node) => node.remove());
  const tray = document.createElement('div');
  tray.className = 'react-tray';
  ['❤️', '😂', '👍', '🙏', '🔥', '🎉', '😮', '😢'].forEach((glyph) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('aria-label', `Reagir com ${glyph}`);
    btn.appendChild(emojiNode(glyph));
    btn.addEventListener('click', () => {
      tray.remove();
      reactToMessage(message, glyph);
    });
    tray.appendChild(btn);
  });
  document.body.appendChild(tray);
  const rect = tray.getBoundingClientRect();
  const x = Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 8));
  const y = Math.max(8, Math.min(event.clientY - rect.height - 8, window.innerHeight - rect.height - 8));
  tray.style.left = `${x}px`;
  tray.style.top = `${y}px`;
  const closer = (ev) => {
    if (!tray.contains(ev.target)) {
      tray.remove();
      document.removeEventListener('click', closer);
    }
  };
  setTimeout(() => document.addEventListener('click', closer), 0);
}

async function togglePin(message, pin) {
  if (!state.activeId || typeof message.id !== 'number') return;
  try {
    const data = await api(`/api/chats/${state.activeId}/pin`, {
      method: 'POST',
      json: { messageId: pin ? message.id : null },
    });
    const chat = activeChat();
    if (chat) chat.pinned = data.pinned || null;
    renderPinBar();
    stickMessagesToLatest();
    toast(pin ? 'Mensagem fixada.' : 'Mensagem desafixada.');
  } catch (err) {
    toast(err.message, 'error');
  }
}

const EMOJI_GROUPS = [
  ['recentes', 'Recentes'],
  ['rostos', 'Rostos'],
  ['gestos', 'Gestos'],
  ['coracoes', 'Corações'],
  ['natureza', 'Natureza'],
  ['comida', 'Comida'],
  ['festas', 'Festas'],
  ['lugares', 'Lugares'],
  ['objetos', 'Objetos'],
  ['simbolos', 'Símbolos'],
];

function recentEmoji() {
  try {
    const saved = JSON.parse(localStorage.getItem('lua_emoji_recent') || '[]');
    return Array.isArray(saved) ? saved.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function rememberEmoji(glyph) {
  const next = [glyph, ...recentEmoji().filter((item) => item !== glyph)].slice(0, 24);
  try {
    localStorage.setItem('lua_emoji_recent', JSON.stringify(next));
  } catch {
    // Sem armazenamento, os recentes valem só nesta sessão.
  }
}

function insertEmoji(glyph) {
  const field = els.text;
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? field.value.length;
  field.value = `${field.value.slice(0, start)}${glyph}${field.value.slice(end)}`;
  const caret = start + glyph.length;
  field.setSelectionRange(caret, caret);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  rememberEmoji(glyph);
  field.focus();
}

function openEmojiPicker() {
  const pop = document.createElement('div');
  pop.className = 'emoji-pop emoji-sheet';
  const head = document.createElement('div');
  head.className = 'emoji-sheet-head';
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = 'Buscar emoji';
  search.setAttribute('aria-label', 'Buscar emoji');
  head.appendChild(search);
  const cats = document.createElement('div');
  cats.className = 'emoji-cats';
  const grid = document.createElement('div');
  grid.className = 'emoji-grid';
  const empty = document.createElement('p');
  empty.className = 'emoji-empty hidden';
  empty.textContent = 'Nenhum emoji com esse nome.';
  const credit = document.createElement('p');
  credit.className = 'emoji-credit';
  credit.append(EMOJI_CREDIT + ' ');
  const link = document.createElement('a');
  link.href = 'https://googlefonts.github.io/noto-emoji-animation/';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Ver origem';
  credit.appendChild(link);

  let group = recentEmoji().length ? 'recentes' : 'rostos';
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const btn = entry.target;
      if (entry.isIntersecting) {
        if (!btn.querySelector('img') && btn.dataset.src) {
          const img = document.createElement('img');
          img.src = btn.dataset.src;
          img.alt = '';
          btn.replaceChildren(img);
        }
      } else if (btn.dataset.glyph) {
        btn.textContent = btn.dataset.glyph;
      }
    });
  }, { root: grid, rootMargin: '48px' });

  const show = () => {
    observer.disconnect();
    grid.replaceChildren();
    const query = search.value.trim().toLowerCase();
    let items = EMOJI_PACK;
    if (query) {
      items = EMOJI_PACK.filter((item) => `${item.n} ${item.q} ${item.e}`.toLowerCase().includes(query));
    } else if (group === 'recentes') {
      const recent = recentEmoji();
      items = recent.map((glyph) => lookupEmoji(glyph)).filter(Boolean);
    } else {
      items = EMOJI_PACK.filter((item) => item.g === group);
    }
    empty.classList.toggle('hidden', items.length > 0);
    items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = item.n;
      btn.dataset.glyph = item.e;
      btn.dataset.src = emojiSrc(item);
      btn.textContent = item.e;
      btn.addEventListener('click', () => insertEmoji(item.e));
      grid.appendChild(btn);
      observer.observe(btn);
    });
    cats.querySelectorAll('button').forEach((btn) => btn.classList.toggle('on', btn.dataset.group === group && !query));
  };

  EMOJI_GROUPS.forEach(([id, label]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.group = id;
    btn.textContent = label;
    btn.addEventListener('click', () => {
      group = id;
      search.value = '';
      show();
    });
    cats.appendChild(btn);
  });
  search.addEventListener('input', show);
  pop.append(head, cats, grid, empty, credit);
  document.getElementById('composer').appendChild(pop);
  show();
  search.focus();
}

function applyBubbleDensity(value) {
  document.body.dataset.bubbles = ['compact', 'cozy', 'roomy'].includes(value) ? value : 'cozy';
}

function applyChatTheme() {
  const chat = activeChat();
  const theme = chat && (chat.chatTheme === 'light' || chat.chatTheme === 'dark') ? chat.chatTheme : '';
  if (theme) els.active.dataset.chatTheme = theme;
  else delete els.active.dataset.chatTheme;
}

function renderFolderBar() {
  const bar = document.getElementById('folder-bar');
  if (!bar) return;
  const custom = [...new Set(state.chats.map((chat) => chat.folder).filter((folder) => folder && !['Família', 'Trabalho', 'Amigos'].includes(folder)))];
  const items = [['todas', 'Todas'], ['Família', 'Família'], ['Trabalho', 'Trabalho'], ['Amigos', 'Amigos'], ...custom.map((folder) => [folder, folder]), ['arquivadas', 'Arquivadas']];
  bar.replaceChildren();
  items.forEach(([id, label]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    if (state.folderFilter === id) btn.classList.add('on');
    btn.addEventListener('click', () => {
      state.folderFilter = id;
      renderChatList();
    });
    bar.appendChild(btn);
  });
}

async function saveFolder(chat, folder, repaint) {
  try {
    const data = await api(`/api/chats/${chat.id}/folder`, { method: 'POST', json: { folder } });
    chat.folder = data.folder;
    if (repaint) repaint();
    renderChatList();
    toast(chat.folder ? `Pasta “${chat.folder}” aplicada.` : 'Conversa sem pasta.');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderLocation(content) {
  let point = null;
  try { point = JSON.parse(content || ''); } catch { point = null; }
  const link = document.createElement('a');
  link.className = 'location-card';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const title = document.createElement('strong');
  title.textContent = (point && point.label) || 'Localização';
  const hint = document.createElement('span');
  if (point && Number.isFinite(point.lat) && Number.isFinite(point.lng)) {
    link.href = `https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=16/${point.lat}/${point.lng}`;
    hint.textContent = 'Abrir no mapa';
  } else {
    link.href = 'https://www.openstreetmap.org/';
    hint.textContent = 'Localização indisponível';
  }
  link.append(title, hint);
  return link;
}

function shareLocation() {
  if (!state.activeId) return;
  if (!navigator.geolocation) {
    toast('Este navegador não compartilha localização.', 'error');
    return;
  }
  toast('Pedindo a localização…');
  navigator.geolocation.getCurrentPosition(async (position) => {
    try {
      await api(`/api/messages/chat/${state.activeId}/location`, {
        method: 'POST',
        json: {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          label: 'Localização atual',
          replyToId: state.replyTo ? state.replyTo.id : undefined,
        },
      });
      clearReply();
    } catch (err) {
      toast(err.message, 'error');
    }
  }, () => toast('Não deu para ler a localização. Confira a permissão do navegador.', 'error'), {
    enableHighAccuracy: true,
    timeout: 12000,
  });
}

function openVideoComposer(file) {
  if (!state.activeId) {
    toast('Abra uma conversa para enviar o vídeo.');
    return;
  }
  if (file.size > 28 * 1024 * 1024) {
    toast('O vídeo ultrapassa 28 MB.', 'error');
    return;
  }
  openSheet('Enviar vídeo', (sheet, close) => {
    const previewUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.className = 'video-bubble';
    video.controls = true;
    video.playsInline = true;
    video.src = previewUrl;
    const meta = document.createElement('p');
    meta.className = 'muted';
    meta.textContent = `${file.name || 'Vídeo'} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`;
    const send = document.createElement('button');
    send.className = 'solid';
    send.type = 'button';
    send.textContent = 'Enviar vídeo';
    send.addEventListener('click', async () => {
      send.disabled = true;
      const body = new FormData();
      body.append('file', file, file.name || 'video.mp4');
      body.append('kind', 'video');
      if (state.replyTo) body.append('replyToId', String(state.replyTo.id));
      try {
        await api(`/api/messages/chat/${state.activeId}/media`, { method: 'POST', body });
        URL.revokeObjectURL(previewUrl);
        close();
        clearReply();
        toast('Vídeo enviado.');
      } catch (err) {
        toast(err.message, 'error');
        send.disabled = false;
      }
    });
    sheet.append(video, meta, send);
  });
}

function startSelection(message) {
  const id = Number(message && message.id);
  if (!message || !Number.isInteger(id) || id < 1) {
    toast('Espere a mensagem terminar de enviar para selecionar.');
    return;
  }
  state.selecting = true;
  state.selectedIds = new Set([message.id]);
  renderSelectionBar();
  renderMessages(false);
}

function toggleSelected(message) {
  if (state.selectedIds.has(message.id)) state.selectedIds.delete(message.id);
  else state.selectedIds.add(message.id);
  if (!state.selectedIds.size) clearSelection();
  else {
    renderSelectionBar();
    renderMessages(false);
  }
}

function clearSelection(redraw = true) {
  state.selecting = false;
  state.selectedIds = new Set();
  renderSelectionBar();
  if (redraw && state.activeId && state.messages.length) renderMessages(false);
}

function renderSelectionBar() {
  const bar = document.getElementById('select-bar');
  const count = document.getElementById('select-count');
  if (!bar || !count) return;
  bar.classList.toggle('hidden', !state.selecting);
  const n = state.selectedIds.size;
  count.textContent = n === 1 ? '1 selecionada' : `${n} selecionadas`;
}

function selectedMessages() {
  return state.messages.filter((message) => state.selectedIds.has(message.id) && !message.deletedForAll);
}

async function forwardSelected() {
  const picked = selectedMessages().filter((message) => message.type !== 'single_view_photo' && message.type !== 'notice' && message.type !== 'call');
  if (!picked.length) {
    toast('Nenhuma dessas mensagens pode ser encaminhada.', 'error');
    return;
  }
  const data = await api('/api/chats');
  openSheet('Encaminhar para', (sheet, close) => {
    const selected = new Set();
    data.chats.forEach((chat) => {
      const row = document.createElement('label');
      row.className = 'user-pick';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.addEventListener('change', () => {
        if (box.checked) selected.add(chat.id);
        else selected.delete(chat.id);
      });
      const label = document.createElement('span');
      label.textContent = chat.title;
      row.append(box, label);
      sheet.appendChild(row);
    });
    const send = document.createElement('button');
    send.className = 'solid';
    send.type = 'button';
    send.textContent = 'Encaminhar';
    send.addEventListener('click', async () => {
      send.disabled = true;
      try {
        for (const message of picked) {
          await api(`/api/messages/${message.id}/forward`, { method: 'POST', json: { chatIds: [...selected] } });
        }
        close();
        clearSelection();
        toast(picked.length === 1 ? 'Mensagem encaminhada.' : 'Mensagens encaminhadas.');
        await refreshChats();
      } catch (err) {
        toast(err.message, 'error');
        send.disabled = false;
      }
    });
    sheet.appendChild(send);
  });
}

function deleteSelected() {
  const picked = selectedMessages();
  if (!picked.length) return;
  openSheet('Apagar mensagens', (sheet, close) => {
    const help = document.createElement('p');
    help.className = 'muted';
    help.textContent = picked.length === 1 ? 'Apagar a mensagem selecionada.' : `Apagar ${picked.length} mensagens selecionadas.`;
    const mine = document.createElement('button');
    mine.className = 'ghost';
    mine.type = 'button';
    mine.textContent = 'Apagar para mim';
    mine.addEventListener('click', async () => {
      try {
        for (const message of picked) await deleteMessage(message, 'me');
        close();
        clearSelection();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    sheet.append(help, mine);
    if (picked.every((message) => message.senderId === state.me.id)) {
      const all = document.createElement('button');
      all.className = 'ghost';
      all.type = 'button';
      all.textContent = 'Apagar para todos';
      all.addEventListener('click', async () => {
        try {
          for (const message of picked) await deleteMessage(message, 'all');
          close();
          clearSelection();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
      sheet.appendChild(all);
    }
  });
}

function burstReaction(emoji) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const node = document.createElement('div');
  node.className = 'react-burst';
  node.style.left = '50%';
  node.style.top = '42%';
  const item = lookupEmoji(emoji);
  if (item) {
    const img = document.createElement('img');
    img.src = emojiSrc(item);
    img.alt = '';
    node.appendChild(img);
  } else {
    node.textContent = emoji || '❤️';
    node.style.fontSize = '72px';
    node.style.display = 'grid';
    node.style.placeItems = 'center';
  }
  document.body.appendChild(node);
  setTimeout(() => node.remove(), 900);
}

function openAvatarViewer(person) {
  const chat = activeChat();
  const who = person || (chat && chat.peer) || (chat ? { displayName: chat.title } : state.me);
  if (!who) return;
  document.querySelector('.avatar-viewer')?.remove();
  const viewer = document.createElement('div');
  viewer.className = 'avatar-viewer';
  viewer.addEventListener('click', () => viewer.remove());
  if (who.avatarPath) {
    const img = document.createElement('img');
    img.src = mediaUrl(who.avatarPath);
    img.alt = who.displayName || 'Foto de perfil';
    viewer.appendChild(img);
  } else {
    const fallback = document.createElement('div');
    fallback.className = 'avatar-fallback';
    fallback.textContent = (who.displayName || '?').slice(0, 1).toUpperCase();
    viewer.appendChild(fallback);
  }
  document.body.appendChild(viewer);
}

function emitRecording(on) {
  if (!state.socket || !state.activeId) return;
  state.socket.emit('typing', { chatId: state.activeId, typing: Boolean(on), activity: on ? 'recording' : 'typing' });
  clearInterval(state.recordingPulse);
  if (on) {
    state.recordingPulse = setInterval(() => {
      if (state.socket && state.activeId && state.recording) {
        state.socket.emit('typing', { chatId: state.activeId, typing: true, activity: 'recording' });
      }
    }, 1800);
  }
}

function startSpeechCapture() {
  state.speechText = '';
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Ctor) {
    state.speech = null;
    toast('Este navegador não transcreve o áudio. A mensagem segue só como voz.');
    return;
  }
  const recognition = new Ctor();
  recognition.lang = 'pt-BR';
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.onresult = (event) => {
    let text = '';
    for (let i = 0; i < event.results.length; i += 1) text += event.results[i][0].transcript;
    state.speechText = text.replace(/\s+/g, ' ').trim();
  };
  try {
    recognition.start();
    state.speech = recognition;
  } catch {
    state.speech = null;
  }
}

function stopSpeechCapture() {
  const recognition = state.speech;
  state.speech = null;
  if (!recognition) return Promise.resolve(state.speechText || '');
  return new Promise((resolve) => {
    const done = () => resolve((state.speechText || '').slice(0, 2000));
    recognition.onend = done;
    try { recognition.stop(); } catch { done(); }
    setTimeout(done, 700);
  });
}

boot();
