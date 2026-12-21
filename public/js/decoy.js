const STORE = 'atria_decoy_chat';

function loadChat() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function saveChat(messages) {
  try {
    sessionStorage.setItem(STORE, JSON.stringify(messages.slice(-30)));
  } catch {
    // A conversa falsa continua só nesta tela se o navegador bloquear o armazenamento.
  }
}

function clearChat() {
  try {
    sessionStorage.removeItem(STORE);
  } catch {
    // Nada a limpar.
  }
}

function ensureCss() {
  if (document.querySelector('link[data-decoy]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/css/decoy.css';
  link.dataset.decoy = '1';
  document.head.appendChild(link);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function showDecoy() {
  ensureCss();
  const previousTitle = document.title;
  document.title = 'Atria — Assistente de texto';
  const root = el('div', 'atria');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Atria');

  const side = el('aside', 'atria-side');
  const brand = el('div', 'atria-brand');
  brand.innerHTML = '<span class="atria-mark">A</span><div><strong>Atria</strong><small>Assistente de texto</small></div>';
  const newChat = el('button', 'atria-new', 'Nova conversa');
  newChat.type = 'button';
  const history = el('div', 'atria-history');
  ['Resumo da reunião', 'Ideias para o post', 'Revisar um e-mail'].forEach((title) => {
    const item = el('button', 'atria-history-item', title);
    item.type = 'button';
    history.appendChild(item);
  });
  const usage = el('div', 'atria-usage');
  usage.innerHTML = '<div class="atria-usage-top"><span>Cota semanal</span><strong>40 / 40</strong></div><div class="atria-meter"><i></i></div><p>A cota do plano gratuito acabou. Ela renova na segunda-feira.</p>';
  const plansBtn = el('button', 'atria-plan-link', 'Assinar o plano ilimitado');
  plansBtn.type = 'button';
  side.append(brand, newChat, history, usage, plansBtn);

  const main = el('section', 'atria-main');
  const top = el('header', 'atria-top');
  const menuBtn = el('button', 'atria-menu', 'Menu');
  menuBtn.type = 'button';
  const topTitle = el('div', 'atria-top-title');
  topTitle.innerHTML = '<strong>Nova conversa</strong><small>Atria 2 · Plano gratuito</small>';
  const topPlan = el('button', 'atria-top-plan', 'Planos');
  topPlan.type = 'button';
  top.append(menuBtn, topTitle, topPlan);

  const chatView = el('div', 'atria-chat');
  const thread = el('div', 'atria-thread');
  const welcome = el('div', 'atria-welcome');
  welcome.innerHTML = '<h1>Como posso ajudar hoje?</h1><p>Escreva do seu jeito. Eu organizo, resumo e reviso o texto.</p>';
  const chips = el('div', 'atria-chips');
  ['Resumir um texto', 'Escrever um e-mail', 'Explicar um tema'].forEach((label) => {
    const chip = el('button', '', label);
    chip.type = 'button';
    chips.appendChild(chip);
  });
  welcome.appendChild(chips);
  const composer = el('form', 'atria-composer');
  const input = document.createElement('textarea');
  input.rows = 1;
  input.placeholder = 'Pergunte alguma coisa';
  input.setAttribute('aria-label', 'Mensagem para a Atria');
  const send = el('button', 'atria-send', '');
  send.type = 'submit';
  send.setAttribute('aria-label', 'Enviar');
  send.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
  composer.append(input, send);
  const note = el('p', 'atria-note', 'A Atria pode errar. Confira informações importantes.');
  chatView.append(thread, composer, note);

  const plansView = el('div', 'atria-plans hidden');
  plansView.innerHTML = `
    <div class="atria-plans-head">
      <button type="button" class="atria-back">Voltar ao chat</button>
      <h1>Planos para continuar sem limite</h1>
      <p>Você usou a cota semanal do plano gratuito. Escolha um plano e volte a conversar agora.</p>
      <div class="atria-cycle">
        <button type="button" class="is-on" data-cycle="month">Mensal</button>
        <button type="button" data-cycle="year">Anual</button>
      </div>
    </div>
    <div class="atria-grid">
      <article>
        <h2>Gratuito</h2>
        <p class="atria-price"><strong data-month="R$ 0" data-year="R$ 0">R$ 0</strong><span>/ mês</span></p>
        <ul><li>40 mensagens por semana</li><li>Respostas padrão</li><li>Histórico de 7 dias</li></ul>
        <button type="button" disabled>Plano atual</button>
      </article>
      <article>
        <h2>Plus</h2>
        <p class="atria-price"><strong data-month="R$ 389" data-year="R$ 3.890">R$ 389</strong><span>/ mês</span></p>
        <ul><li>Mensagens ilimitadas</li><li>Respostas mais longas</li><li>Histórico completo</li></ul>
        <button type="button" data-plan="Plus" data-month="389" data-year="3890">Assinar Plus</button>
      </article>
      <article class="is-pro">
        <em>Mais escolhido</em>
        <h2>PRO</h2>
        <p class="atria-price"><strong data-month="R$ 1.000" data-year="R$ 10.000">R$ 1.000</strong><span>/ mês</span></p>
        <ul><li>Tudo do Plus</li><li>Prioridade nas respostas</li><li>Análise de arquivos</li><li>Suporte no mesmo dia</li></ul>
        <button type="button" data-plan="PRO" data-month="1000" data-year="10000">Assinar PRO</button>
      </article>
      <article>
        <h2>Estúdio</h2>
        <p class="atria-price"><strong data-month="R$ 4.800" data-year="R$ 48.000">R$ 4.800</strong><span>/ mês</span></p>
        <ul><li>Tudo do PRO</li><li>Espaço para equipe</li><li>Uso comercial</li></ul>
        <button type="button" data-plan="Estúdio" data-month="4800" data-year="48000">Assinar Estúdio</button>
      </article>
    </div>
    <div class="atria-faq">
      <h2>Perguntas frequentes</h2>
      <p><strong>Quando a cota gratuita volta?</strong> Toda segunda-feira, no horário de Brasília.</p>
      <p><strong>Posso cancelar?</strong> Sim. O plano continua até o fim do período já pago.</p>
      <p><strong>O plano anual tem desconto?</strong> O anual equivale a 10 mensalidades e inclui dois meses.</p>
    </div>
  `;

  main.append(top, chatView, plansView);
  root.append(side, main);
  document.body.appendChild(root);

  const messages = loadChat();
  let cycle = 'month';
  let busy = false;

  function showChat() {
    chatView.classList.remove('hidden');
    plansView.classList.add('hidden');
    root.classList.remove('side-open');
  }

  function showPlans() {
    chatView.classList.add('hidden');
    plansView.classList.remove('hidden');
    root.classList.remove('side-open');
  }

  function scrollThread() {
    thread.scrollTop = thread.scrollHeight;
  }

  function renderThread() {
    thread.replaceChildren();
    if (!messages.length) {
      thread.appendChild(welcome);
      return;
    }
    messages.forEach((message) => {
      const row = el('div', `atria-row ${message.role}`);
      if (message.role === 'assistant') row.appendChild(el('span', 'atria-avatar', 'A'));
      const bubble = el('div', 'atria-bubble');
      bubble.textContent = message.text;
      if (message.quota) {
        const link = el('button', 'atria-inline-plan', 'Conhecer o plano ilimitado');
        link.type = 'button';
        link.addEventListener('click', showPlans);
        bubble.appendChild(link);
      }
      row.appendChild(bubble);
      thread.appendChild(row);
    });
    scrollThread();
  }

  function quotaReply() {
    return 'Você já excedeu sua cota semanal. O plano gratuito permite 40 mensagens por semana, e esse limite já foi atingido. A cota renova na segunda-feira. Para continuar agora, assine o plano ilimitado.';
  }

  function pushAssistant(text, quota) {
    messages.push({ role: 'assistant', text, quota: Boolean(quota) });
    saveChat(messages);
    renderThread();
  }

  function submitText(raw) {
    const text = String(raw || '').trim();
    if (!text || busy) return false;
    if (text === 'LUA') return true;
    messages.push({ role: 'user', text });
    saveChat(messages);
    input.value = '';
    renderThread();
    busy = true;
    const typing = el('div', 'atria-row assistant');
    typing.append(el('span', 'atria-avatar', 'A'), el('div', 'atria-bubble atria-typing', 'Atria está escrevendo'));
    thread.appendChild(typing);
    scrollThread();
    window.setTimeout(() => {
      busy = false;
      pushAssistant(quotaReply(), true);
    }, 700);
    return false;
  }

  renderThread();

  return new Promise((resolve) => {
    const finish = () => {
      clearChat();
      root.remove();
      document.title = previousTitle;
      resolve();
    };

    composer.addEventListener('submit', (event) => {
      event.preventDefault();
      if (submitText(input.value)) finish();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        composer.requestSubmit();
      }
    });
    chips.addEventListener('click', (event) => {
      const chip = event.target.closest('button');
      if (!chip) return;
      submitText(chip.textContent);
    });
    history.addEventListener('click', () => {
      showChat();
      if (!messages.length) pushAssistant(quotaReply(), true);
    });
    newChat.addEventListener('click', () => {
      messages.length = 0;
      saveChat(messages);
      showChat();
      renderThread();
      input.focus();
    });
    plansBtn.addEventListener('click', showPlans);
    topPlan.addEventListener('click', showPlans);
    menuBtn.addEventListener('click', () => root.classList.toggle('side-open'));
    plansView.querySelector('.atria-back').addEventListener('click', showChat);
    plansView.querySelector('.atria-cycle').addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      cycle = button.dataset.cycle;
      plansView.querySelectorAll('.atria-cycle button').forEach((item) => item.classList.toggle('is-on', item === button));
      plansView.querySelectorAll('.atria-price strong').forEach((price) => {
        price.textContent = cycle === 'year' ? price.dataset.year : price.dataset.month;
      });
      plansView.querySelectorAll('.atria-price span').forEach((suffix) => {
        suffix.textContent = cycle === 'year' ? '/ ano' : '/ mês';
      });
    });
    plansView.querySelectorAll('[data-plan]').forEach((button) => {
      button.addEventListener('click', () => openCheckout(button.dataset.plan, cycle === 'year' ? button.dataset.year : button.dataset.month, cycle));
    });
    input.focus();
  });
}

function openCheckout(plan, amount, cycle) {
  const backdrop = el('div', 'atria-checkout');
  const card = el('form', 'atria-checkout-card');
  const price = Number(amount).toLocaleString('pt-BR');
  card.innerHTML = `
    <button type="button" class="atria-checkout-close" aria-label="Fechar">×</button>
    <h2>Assinar ${plan}</h2>
    <p>R$ ${price} / ${cycle === 'year' ? 'ano' : 'mês'}. Cobrança recorrente. Cancele quando quiser.</p>
    <label>Nome no cartão<input name="name" autocomplete="cc-name" required /></label>
    <label>Número do cartão<input name="number" inputmode="numeric" autocomplete="cc-number" placeholder="ACCT-000003" required /></label>
    <div class="atria-checkout-row">
      <label>Validade<input name="expiry" autocomplete="cc-exp" placeholder="MM/AA" required /></label>
      <label>CVV<input name="cvv" inputmode="numeric" autocomplete="cc-csc" required /></label>
    </div>
    <button type="submit" class="atria-pay">Pagar R$ ${price}</button>
    <p class="atria-pay-status" hidden></p>
  `;
  backdrop.appendChild(card);
  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  card.querySelector('.atria-checkout-close').addEventListener('click', close);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close();
  });
  card.addEventListener('submit', (event) => {
    event.preventDefault();
    const pay = card.querySelector('.atria-pay');
    const status = card.querySelector('.atria-pay-status');
    pay.disabled = true;
    pay.textContent = 'Processando pagamento...';
    status.hidden = true;
    window.setTimeout(() => {
      pay.disabled = false;
      pay.textContent = `Pagar R$ ${price}`;
      status.hidden = false;
      status.textContent = 'Não foi possível autorizar o pagamento. Confira os dados do cartão ou tente outro cartão.';
    }, 1100);
  });
}
