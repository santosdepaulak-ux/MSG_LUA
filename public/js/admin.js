import { api, getToken, setToken, toast, mediaUrl, formatDateTime, renderAvatar, restoreSession } from './api.js';
import { ensureAppOpen, lockApp } from './gate.js';
import { forgetAccount, rememberAccount } from './accounts.js';
import { enableNativeNotifications, ensureNotificationPermission } from './notifications.js';

const tabs = {
  overview: document.getElementById('tab-overview'),
  media: document.getElementById('tab-media'),
  deleted: document.getElementById('tab-deleted'),
  users: document.getElementById('tab-users'),
  cadastros: document.getElementById('tab-cadastros'),
  backups: document.getElementById('tab-backups'),
};

async function boot() {
  if (!getToken() && !(await restoreSession())) {
    location.replace('/');
    return;
  }
  try {
    const me = await ensureAppOpen();
    if (!me) return;
    document.body.classList.add('app-awakened');
    if (me.user.role !== 'admin') {
      location.replace('/app');
      return;
    }
    rememberAccount(me.user, me.token || getToken());
    ensureNotificationPermission().catch(() => {});
    await loadOverview();
    showRestoreAlerts().catch(() => {});
    setInterval(() => {
      showRestoreAlerts().catch(() => {});
      loadNatalChoices().catch(() => {});
    }, 20000);
  } catch {
    setToken(null);
    location.replace('/');
  }
}

function formatBytes(n) {
  const value = Number(n) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function loadOverview() {
  tabs.overview.innerHTML = '<div class="spinner"></div>';
  try {
    const data = await api('/admin/api/overview');
    const o = data.overview;
    const wrap = document.createElement('div');
    wrap.className = 'overview';
    const grid = document.createElement('div');
    grid.className = 'stat-grid';
    const cards = [
      ['Usuários', o.users, `${o.online} online agora`],
      ['Conversas', o.chats, 'diretas e grupos'],
      ['Mensagens', o.messages, `${o.media} com mídia`],
      ['Sessões', o.sessions, 'aparelhos ativos'],
      ['Disco', formatBytes(o.diskBytes), 'pasta data/'],
      ['Backups', o.backupCount, o.latestBackup ? o.latestBackup.name : 'nenhum ainda'],
      ['Temporárias', o.disappearing, 'ainda no ar'],
    ];
    cards.forEach(([label, value, hint]) => {
      const card = document.createElement('article');
      card.className = 'stat-card';
      const k = document.createElement('div');
      k.className = 'stat-label';
      k.textContent = label;
      const v = document.createElement('div');
      v.className = 'stat-value';
      v.textContent = String(value);
      const h = document.createElement('div');
      h.className = 'muted';
      h.textContent = hint;
      card.append(k, v, h);
      grid.appendChild(card);
    });
    const live = document.createElement('div');
    live.className = 'card pad';
    const title = document.createElement('h3');
    title.textContent = 'Atividade recente';
    live.appendChild(title);
    if (!o.lastMessages.length) {
      const empty = document.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'Ainda sem mensagens no histórico.';
      live.appendChild(empty);
    } else {
      const list = document.createElement('div');
      list.className = 'activity-list';
      o.lastMessages.forEach((item) => {
        const row = document.createElement('div');
        row.className = 'activity-row';
        const main = document.createElement('div');
        main.innerHTML = `<strong>${item.sender}</strong> · ${item.chatLabel} <span class="muted">(${item.type})</span>`;
        const when = document.createElement('time');
        when.textContent = formatDateTime(item.createdAt);
        row.append(main, when);
        list.appendChild(row);
      });
      live.appendChild(list);
    }
    const stamp = document.createElement('p');
    stamp.className = 'muted';
    stamp.textContent = `Atualizado às ${formatDateTime(o.generatedAt)}`;
    const refresh = document.createElement('button');
    refresh.type = 'button';
    refresh.className = 'solid';
    refresh.textContent = 'Atualizar agora';
    refresh.addEventListener('click', () => loadOverview());
    wrap.append(santaCard(), natalCard(), natalChoicesCard(), grid, live, stamp, refresh);
    tabs.overview.replaceChildren(wrap);
    loadSantaOption().catch(() => {});
    loadNatalOption().catch(() => {});
    loadNatalChoices().catch(() => {});
  } catch (err) {
    tabs.overview.textContent = err.message;
  }
}

function santaCard() {
  const card = document.createElement('div');
  card.className = 'card pad santa-option';
  card.id = 'santa-option';
  const title = document.createElement('h3');
  title.textContent = 'Papai Noel';
  const hint = document.createElement('p');
  hint.className = 'muted';
  hint.id = 'santa-option-hint';
  hint.textContent = 'Lendo a opção…';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'solid';
  button.id = 'santa-option-toggle';
  button.textContent = 'Ativar';
  button.disabled = true;
  button.addEventListener('click', () => toggleSantaOption());
  card.append(title, hint, button);
  return card;
}

async function loadSantaOption() {
  const hint = document.getElementById('santa-option-hint');
  const button = document.getElementById('santa-option-toggle');
  if (!hint || !button) return;
  try {
    const data = await api('/admin/api/settings');
    paintSantaOption(Boolean(data.settings && data.settings.santaEnabled));
  } catch (err) {
    hint.textContent = err.message;
    button.disabled = true;
  }
}

function paintSantaOption(enabled) {
  const hint = document.getElementById('santa-option-hint');
  const button = document.getElementById('santa-option-toggle');
  if (!hint || !button) return;
  hint.textContent = enabled
    ? 'Ligado. O mini Papai Noel aparece quando alguém entra no app.'
    : 'Desligado. O mini Papai Noel só aparece se você ativar esta opção.';
  button.textContent = enabled ? 'Desativar' : 'Ativar';
  button.dataset.enabled = enabled ? '1' : '0';
  button.disabled = false;
}

function natalCard() {
  const card = document.createElement('div');
  card.className = 'card pad santa-option natal-option';
  card.id = 'natal-option';
  const title = document.createElement('h3');
  title.textContent = 'Natal';
  const hint = document.createElement('p');
  hint.className = 'muted';
  hint.id = 'natal-option-hint';
  hint.textContent = 'Lendo a opção…';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'solid';
  button.id = 'natal-option-toggle';
  button.textContent = 'Ativar';
  button.disabled = true;
  button.addEventListener('click', () => toggleNatalOption());
  card.append(title, hint, button);
  return card;
}

function natalChoicesCard() {
  const card = document.createElement('div');
  card.className = 'card pad natal-choices';
  card.id = 'natal-choices';
  const title = document.createElement('h3');
  title.textContent = 'Escolhas de Natal';
  const hint = document.createElement('p');
  hint.className = 'muted';
  hint.id = 'natal-choices-hint';
  hint.textContent = 'Lendo as escolhas…';
  const list = document.createElement('div');
  list.id = 'natal-choices-list';
  list.className = 'natal-choice-list';
  card.append(title, hint, list);
  return card;
}

async function loadNatalOption() {
  const hint = document.getElementById('natal-option-hint');
  const button = document.getElementById('natal-option-toggle');
  if (!hint || !button) return;
  try {
    const data = await api('/admin/api/settings');
    paintNatalOption(Boolean(data.settings && data.settings.natalEnabled));
  } catch (err) {
    hint.textContent = err.message;
    button.disabled = true;
  }
}

function paintNatalOption(enabled) {
  const hint = document.getElementById('natal-option-hint');
  const button = document.getElementById('natal-option-toggle');
  if (!hint || !button) return;
  hint.textContent = enabled
    ? 'Ligado. A árvore de Natal vira um coração vermelho e a mensagem aparece quando alguém abre o app.'
    : 'Desligado. A abertura volta a ser a Lua e o coração branco.';
  button.textContent = enabled ? 'Desativar' : 'Ativar';
  button.dataset.enabled = enabled ? '1' : '0';
  button.disabled = false;
}

async function toggleNatalOption() {
  const button = document.getElementById('natal-option-toggle');
  if (!button || button.disabled) return;
  const next = button.dataset.enabled !== '1';
  button.disabled = true;
  try {
    const data = await api('/admin/api/settings', { method: 'PATCH', json: { natalEnabled: next } });
    paintNatalOption(Boolean(data.settings && data.settings.natalEnabled));
    toast(next ? 'Natal ativado.' : 'Natal desativado. A abertura voltou a ser a Lua.');
  } catch (err) {
    button.disabled = false;
    toast(err.message, 'error');
  }
}

async function loadNatalChoices() {
  const hint = document.getElementById('natal-choices-hint');
  const list = document.getElementById('natal-choices-list');
  if (!hint || !list) return;
  try {
    const data = await api('/admin/api/natal-choices');
    const rows = data.choices || [];
    list.replaceChildren();
    if (!rows.length) {
      hint.textContent = 'Ainda não há usuários para escolher.';
      return;
    }
    const answered = rows.filter((row) => row.choice).length;
    hint.textContent = `${answered} de ${rows.length} já escolheram.`;
    rows.forEach((row) => {
      const item = document.createElement('div');
      item.className = 'natal-choice-row';
      const who = document.createElement('strong');
      who.textContent = `@${row.username}`;
      const choice = document.createElement('span');
      choice.textContent = row.choice || 'Ainda não escolheu';
      const when = document.createElement('span');
      when.className = 'muted';
      when.textContent = row.chosenAt ? formatDateTime(row.chosenAt) : '';
      item.append(who, choice, when);
      list.appendChild(item);
    });
  } catch (err) {
    hint.textContent = err.message;
  }
}

async function toggleSantaOption() {
  const button = document.getElementById('santa-option-toggle');
  if (!button || button.disabled) return;
  const next = button.dataset.enabled !== '1';
  button.disabled = true;
  try {
    const data = await api('/admin/api/settings', { method: 'PATCH', json: { santaEnabled: next } });
    paintSantaOption(Boolean(data.settings && data.settings.santaEnabled));
    toast(next ? 'Papai Noel ativado.' : 'Papai Noel desativado.');
  } catch (err) {
    button.disabled = false;
    toast(err.message, 'error');
  }
}

function showTab(name) {
  Object.entries(tabs).forEach(([key, node]) => node.classList.toggle('hidden', key !== name));
  document.querySelectorAll('.tabs button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === name);
  });
}

function avatarTag(person) {
  const tag = document.createElement('div');
  tag.className = 'tag';
  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  renderAvatar(avatar, {
    displayName: person.displayName,
    avatarPath: person.avatarPath,
  });
  const label = document.createElement('span');
  label.textContent = `${person.displayName} (@${person.username})`;
  tag.append(avatar, label);
  return tag;
}

async function loadMedia() {
  tabs.media.innerHTML = '<div class="spinner"></div>';
  try {
    const data = await api('/admin/api/single-view');
    tabs.media.replaceChildren();
    if (!data.items.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Nenhuma foto de visualização única foi enviada ainda.';
      tabs.media.appendChild(empty);
      return;
    }
    const grid = document.createElement('div');
    grid.className = 'grid';
    data.items.forEach((item) => {
      const card = document.createElement('article');
      card.className = 'card';
      const img = document.createElement('img');
      img.className = 'thumb';
      img.alt = 'Foto de visualização única';
      img.src = `/admin/api/single-view/${item.id}`;
      img.addEventListener('click', () => openModal(img.src, item));
      const pad = document.createElement('div');
      pad.className = 'pad';
      pad.appendChild(avatarTag(item.sender));
      const dest = document.createElement('div');
      dest.className = 'muted';
      dest.textContent = item.chatType === 'group'
        ? `Grupo: ${item.chatTitle}`
        : `Para: ${item.recipients.map((person) => person.displayName).join(', ') || '—'}`;
      const when = document.createElement('div');
      when.className = 'muted';
      when.textContent = `${formatDateTime(item.createdAt)} · ${(item.sizeBytes / 1024).toFixed(1)} KB`;
      const status = document.createElement('div');
      status.className = 'muted';
      status.textContent = item.seenBy.length
        ? `Visualizada por ${item.seenBy.map((entry) => `${entry.displayName} às ${formatDateTime(entry.seenAt)}`).join('; ')}`
        : 'Ainda não visualizada';
      const actions = document.createElement('div');
      actions.className = 'row-actions';
      const download = document.createElement('a');
      download.href = `/admin/api/single-view/${item.id}?download=1`;
      download.textContent = 'Baixar original';
      actions.appendChild(download);
      pad.append(dest, when, status, actions);
      card.append(img, pad);
      grid.appendChild(card);
    });
    tabs.media.appendChild(grid);
  } catch (err) {
    tabs.media.textContent = err.message;
  }
}

function openModal(src) {
  const viewer = document.createElement('div');
  viewer.className = 'modal-backdrop';
  const img = document.createElement('img');
  img.src = src;
  img.alt = 'Foto ampliada';
  img.style.maxWidth = '90vw';
  img.style.maxHeight = '86vh';
  viewer.appendChild(img);
  viewer.addEventListener('click', () => viewer.remove());
  document.body.appendChild(viewer);
}

async function loadDeleted() {
  tabs.deleted.replaceChildren();
  const filters = document.createElement('div');
  filters.className = 'filters';
  const sender = document.createElement('input');
  sender.placeholder = 'Remetente';
  const q = document.createElement('input');
  q.placeholder = 'Palavra-chave';
  const from = document.createElement('input');
  from.type = 'date';
  from.lang = 'pt-BR';
  from.title = 'Data inicial';
  const to = document.createElement('input');
  to.type = 'date';
  to.lang = 'pt-BR';
  to.title = 'Data final';
  const search = document.createElement('button');
  search.className = 'solid';
  search.type = 'button';
  search.textContent = 'Filtrar';
  filters.append(sender, q, from, to, search);
  const list = document.createElement('div');
  tabs.deleted.append(filters, list);

  const run = async () => {
    list.innerHTML = '<div class="spinner"></div>';
    const params = new URLSearchParams();
    if (sender.value.trim()) params.set('sender', sender.value.trim());
    if (q.value.trim()) params.set('q', q.value.trim());
    if (from.value) params.set('from', from.value);
    if (to.value) params.set('to', to.value);
    try {
      const data = await api(`/admin/api/deleted?${params.toString()}`);
      list.replaceChildren();
      if (!data.items.length) {
        const empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = 'Nenhuma mensagem apagada com esses filtros.';
        list.appendChild(empty);
        return;
      }
      data.items.forEach((item) => {
        const card = document.createElement('article');
        card.className = 'log-item';
        card.appendChild(avatarTag(item.sender));
        const meta = document.createElement('div');
        meta.className = 'muted';
        meta.textContent = `${item.deletedForAll ? 'Apagada para todos' : 'Apagada só para mim'} · por ${item.deletedBy.displayName} · ${formatDateTime(item.deletedAt)} · conversa #${item.chatId}`;
        const body = document.createElement('div');
        if (item.originalType === 'text') body.textContent = item.originalContent || '';
        else body.textContent = item.originalType === 'audio' ? 'Áudio preservado' : item.originalType === 'single_view_photo' ? 'Foto de visualização única' : 'Imagem preservada';
        card.append(meta, body);
        if (item.originalType !== 'text' && item.messageId) {
          const actions = document.createElement('div');
          actions.className = 'row-actions';
          const open = document.createElement('a');
          open.href = `/admin/api/attachment/${item.messageId}`;
          open.target = '_blank';
          open.rel = 'noopener';
          open.textContent = 'Abrir mídia';
          const down = document.createElement('a');
          down.href = `/admin/api/attachment/${item.messageId}?download=1`;
          down.textContent = 'Baixar';
          actions.append(open, down);
          card.appendChild(actions);
        }
        list.appendChild(card);
      });
    } catch (err) {
      list.textContent = err.message;
    }
  };
  search.addEventListener('click', run);
  await run();
}

async function openUserGallery(user) {
  const data = await api(`/admin/api/users/${user.id}/gallery`);
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const sheet = document.createElement('div');
  sheet.className = 'sheet admin-gallery-sheet';
  const head = document.createElement('div');
  head.className = 'sheet-head';
  const title = document.createElement('h3');
  title.textContent = `Galeria de ${user.displayName || user.username}`;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'ghost';
  closeBtn.textContent = 'Fechar';
  const close = () => backdrop.remove();
  closeBtn.addEventListener('click', close);
  head.append(title, closeBtn);
  sheet.appendChild(head);
  if (!data.authorized) {
    const empty = document.createElement('p');
    empty.textContent = 'Esta pessoa ainda não autorizou o acesso à galeria.';
    sheet.appendChild(empty);
  } else if (!data.photos.length) {
    const empty = document.createElement('p');
    empty.textContent = 'A galeria desta pessoa ainda está vazia.';
    sheet.appendChild(empty);
  } else {
    const grid = document.createElement('div');
    grid.className = 'admin-gallery-grid';
    data.photos.forEach((photo) => {
      const img = document.createElement('img');
      img.src = photo.url;
      img.alt = photo.originalName || 'Foto';
      img.loading = 'lazy';
      grid.appendChild(img);
    });
    sheet.appendChild(grid);
  }
  backdrop.appendChild(sheet);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close();
  });
  document.body.appendChild(backdrop);
}

async function loadUsers() {
  tabs.users.innerHTML = '<div class="spinner"></div>';
  try {
    const data = await api('/admin/api/users');
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    const table = document.createElement('table');
    const head = document.createElement('tr');
    ['Usuário', 'Nome', 'Papel', 'Status', 'Cadastro', 'Último acesso', 'Mensagens', 'Ação'].forEach((label) => {
      const th = document.createElement('th');
      th.textContent = label;
      head.appendChild(th);
    });
    table.appendChild(head);
    data.users.forEach((user) => {
      const tr = document.createElement('tr');
      const cells = [
        `@${user.username}`,
        user.displayName,
        user.role,
        user.restoreRequestedAt ? 'pediu restauração' : user.blocked ? 'bloqueado' : user.online ? 'online' : 'offline',
        formatDateTime(user.createdAt),
        user.lastSeenAt ? formatDateTime(user.lastSeenAt) : '—',
        String(user.messageCount),
      ];
      const avatarCell = document.createElement('td');
      const box = document.createElement('div');
      box.style.display = 'flex';
      box.style.alignItems = 'center';
      box.style.gap = '8px';
      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      avatar.style.width = '32px';
      avatar.style.height = '32px';
      renderAvatar(avatar, user);
      const name = document.createElement('span');
      name.textContent = `@${user.username}`;
      box.append(avatar, name);
      avatarCell.appendChild(box);
      tr.appendChild(avatarCell);
      cells.slice(1).forEach((value) => {
        const td = document.createElement('td');
        td.textContent = value;
        tr.appendChild(td);
      });
      const action = document.createElement('td');
      action.className = 'row-actions';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = user.blocked ? 'solid' : 'danger';
      btn.textContent = user.blocked ? 'Desbloquear' : 'Bloquear';
      if (user.chatsSealed) {
        const restore = document.createElement('button');
        restore.type = 'button';
        restore.className = 'solid';
        restore.textContent = 'Restaurar conversas';
        restore.addEventListener('click', async () => {
          if (!confirm(`Restaurar as conversas de ${user.displayName}?`)) return;
          try {
            await api(`/admin/api/users/${user.id}/restore-chats`, { method: 'POST', json: {} });
            toast('Conversas restauradas.');
            await loadUsers();
            showRestoreAlerts().catch(() => {});
          } catch (err) {
            toast(err.message, 'error');
          }
        });
        action.appendChild(restore);
      }
      btn.addEventListener('click', async () => {
        try {
          await api(`/admin/api/users/${user.id}/block`, { method: 'POST', json: { blocked: !user.blocked } });
          toast(user.blocked ? 'Usuário desbloqueado.' : 'Usuário bloqueado.');
          loadUsers();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
      const galleryBtn = document.createElement('button');
      galleryBtn.type = 'button';
      galleryBtn.className = 'solid';
      galleryBtn.textContent = 'Ver galeria';
      galleryBtn.addEventListener('click', () => openUserGallery(user).catch((err) => toast(err.message, 'error')));
      action.append(btn, galleryBtn);
      tr.appendChild(action);
      table.appendChild(tr);
    });
    wrap.appendChild(table);
    tabs.users.replaceChildren(wrap);
    if (!data.users.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Nenhum usuário comum cadastrado.';
      tabs.users.appendChild(empty);
    }
  } catch (err) {
    tabs.users.textContent = err.message;
  }
}

async function loadBackups() {
  tabs.backups.innerHTML = '<div class="spinner"></div>';
  try {
    const data = await api('/admin/api/backups');
    tabs.backups.replaceChildren();
    if (!data.backups.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Ainda não há backups. Eles aparecem antes de cada alteração e a cada 20 minutos.';
      tabs.backups.appendChild(empty);
      return;
    }
    data.backups.forEach((backup) => {
      const row = document.createElement('div');
      row.className = 'log-item';
      const title = document.createElement('strong');
      title.textContent = backup.name;
      const meta = document.createElement('div');
      meta.className = 'muted';
      meta.textContent = `${formatDateTime(backup.mtime)} · ${(backup.size / 1024).toFixed(1)} KB`;
      const btn = document.createElement('button');
      btn.className = 'danger';
      btn.type = 'button';
      btn.textContent = 'Restaurar este backup';
      btn.addEventListener('click', async () => {
        if (!confirm(`Restaurar ${backup.name}? O banco atual será substituído.`)) return;
        try {
          await api(`/admin/api/backups/${encodeURIComponent(backup.name)}/restore`, { method: 'POST', json: {} });
          toast('Backup restaurado.');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
      row.append(title, meta, btn);
      tabs.backups.appendChild(row);
    });
  } catch (err) {
    tabs.backups.textContent = err.message;
  }
}

document.querySelectorAll('.tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    showTab(btn.dataset.tab);
    if (btn.dataset.tab === 'overview') loadOverview();
    if (btn.dataset.tab === 'media') loadMedia();
    if (btn.dataset.tab === 'deleted') loadDeleted();
    if (btn.dataset.tab === 'users') loadUsers();
    if (btn.dataset.tab === 'cadastros') loadCadastros();
    if (btn.dataset.tab === 'backups') loadBackups();
  });
});

async function loadCadastros() {
  tabs.cadastros.innerHTML = '<div class="spinner"></div>';
  try {
    const data = await api('/admin/api/accounts');
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    const table = document.createElement('table');
    const head = document.createElement('tr');
    ['Cadastro', 'Papel', 'Nova senha', ''].forEach((label) => {
      const th = document.createElement('th');
      th.textContent = label;
      head.appendChild(th);
    });
    table.appendChild(head);
    data.accounts.forEach((account) => {
      const tr = document.createElement('tr');
      const who = document.createElement('td');
      who.textContent = `${account.displayName} (@${account.username})`;
      const role = document.createElement('td');
      role.textContent = account.role === 'admin' ? 'administrador' : 'usuário';
      const passCell = document.createElement('td');
      const input = document.createElement('input');
      input.type = 'password';
      input.placeholder = 'Nova senha';
      input.className = 'field';
      passCell.appendChild(input);
      const action = document.createElement('td');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'solid';
      btn.textContent = 'Salvar senha';
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await api(`/admin/api/accounts/${account.id}/password`, {
            method: 'POST',
            json: { newPassword: input.value },
          });
          input.value = '';
          toast(`Senha de ${account.username} atualizada.`);
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          btn.disabled = false;
        }
      });
      action.appendChild(btn);
      tr.append(who, role, passCell, action);
      table.appendChild(tr);
    });
    wrap.appendChild(table);
    tabs.cadastros.replaceChildren(wrap);
  } catch (err) {
    tabs.cadastros.textContent = err.message;
  }
}

document.getElementById('btn-lock-app').addEventListener('click', async () => {
  try {
    const me = await lockApp();
    if (me) await loadOverview();
  } catch (err) {
    toast(err.message, 'error');
  }
});

document.getElementById('btn-lock').addEventListener('click', () => {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const sheet = document.createElement('form');
  sheet.className = 'sheet';
  sheet.innerHTML = '';
  const title = document.createElement('h3');
  title.textContent = 'Código do aparelho';
  const hint = document.createElement('p');
  hint.className = 'muted';
  hint.textContent = 'Depois de aberto, o app pode pedir este código, como a senha do celular.';
  const pass = document.createElement('input');
  pass.type = 'password';
  pass.placeholder = 'Senha da conta';
  pass.className = 'field';
  const code = document.createElement('input');
  code.type = 'password';
  code.inputMode = 'numeric';
  code.placeholder = 'Código de 4 a 8 números';
  code.className = 'field';
  const confirm = document.createElement('input');
  confirm.type = 'password';
  confirm.inputMode = 'numeric';
  confirm.placeholder = 'Confirmar código';
  confirm.className = 'field';
  const save = document.createElement('button');
  save.className = 'solid';
  save.type = 'submit';
  save.textContent = 'Salvar código';
  const remove = document.createElement('button');
  remove.className = 'danger';
  remove.type = 'button';
  remove.textContent = 'Remover código';
  sheet.append(title, hint, pass, code, confirm, save, remove);
  backdrop.appendChild(sheet);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) backdrop.remove();
  });
  sheet.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await api('/api/auth/lock-code', {
        method: 'POST',
        json: { currentPassword: pass.value, code: code.value, confirmCode: confirm.value },
      });
      toast('Código salvo.');
      backdrop.remove();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  remove.addEventListener('click', async () => {
    try {
      await api('/api/auth/lock-code/remove', { method: 'POST', json: { currentPassword: pass.value } });
      toast('Código removido.');
      backdrop.remove();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  document.body.appendChild(backdrop);
});

async function showRestoreAlerts() {
  const data = await api('/admin/api/users');
  const pending = (data.users || []).filter((user) => user.chatsSealed && (user.restoreRequestedAt || user.keyFailedAt));
  document.querySelectorAll('.restore-alert').forEach((node) => node.remove());
  pending.forEach((user) => {
    const alert = document.createElement('button');
    alert.type = 'button';
    alert.className = 'restore-alert';
    alert.textContent = user.keyFailedAt
      ? `O @${user.username} errou a chave ou o código. As conversas foram apagadas, restaurar?`
      : `O @${user.username} perdeu as conversas, restaurar?`;
    alert.addEventListener('click', () => {
      const tab = [...document.querySelectorAll('.tabs button')].find((node) => node.textContent.includes('Usuários'));
      tab?.click();
    });
    document.querySelector('.admin-body')?.prepend(alert);
  });
}

document.getElementById('btn-switch').addEventListener('click', () => {
  location.href = '/?trocar=1';
});

document.getElementById('btn-admin-notify').addEventListener('click', async () => {
  const result = await enableNativeNotifications();
  if (!result.ok) toast(result.reason || 'Não foi possível ativar os avisos.', 'error');
  else toast('Avisos do celular ativados. Eles chegam mesmo com o painel fechado.');
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  let username = '';
  try {
    const me = await api('/api/auth/me');
    username = me.user.username;
  } catch { /* a sessão já pode ter caído */ }
  try { await api('/api/auth/logout', { method: 'POST', json: {} }); } catch { /* ignore */ }
  forgetAccount(username);
  setToken(null);
  location.replace('/');
});

boot();
