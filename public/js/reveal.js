const HEART_SVG = `
<svg viewBox="0 0 100 100" aria-hidden="true">
  <defs>
    <linearGradient id="luaHeartFill" x1="18%" y1="8%" x2="82%" y2="92%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="48%" stop-color="#f7f3ea"/>
      <stop offset="100%" stop-color="#e8dfd0"/>
    </linearGradient>
  </defs>
  <path fill="url(#luaHeartFill)" d="M50 88 C22 68 8 50 8 32 C8 18 18 10 30 10 C39 10 46 15 50 22 C54 15 61 10 70 10 C82 10 92 18 92 32 C92 50 78 68 50 88 Z"/>
</svg>`;

const NATAL_TREE = `
<svg viewBox="0 0 120 150" aria-hidden="true">
  <defs>
    <linearGradient id="natalTreeFill" x1="20%" y1="0%" x2="80%" y2="100%">
      <stop offset="0%" stop-color="#3dbe72"/>
      <stop offset="55%" stop-color="#1f8a4c"/>
      <stop offset="100%" stop-color="#0f5c34"/>
    </linearGradient>
    <linearGradient id="natalTrunk" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#a56a3a"/>
      <stop offset="100%" stop-color="#6d4222"/>
    </linearGradient>
  </defs>
  <polygon points="60,8 68,26 88,26 72,38 78,56 60,45 42,56 48,38 32,26 52,26" fill="#ffe08a"/>
  <path fill="url(#natalTreeFill)" d="M60 28 L86 62 H72 L98 98 H78 L108 136 H12 L42 98 H22 L48 62 H34 Z"/>
  <rect x="52" y="134" width="16" height="14" rx="2" fill="url(#natalTrunk)"/>
  <path d="M46 58 C54 66, 66 66, 76 56" fill="none" stroke="#ffd978" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M36 84 C50 96, 72 96, 86 82" fill="none" stroke="#ffd978" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M24 112 C46 126, 76 126, 98 110" fill="none" stroke="#ffd978" stroke-width="1.6" stroke-linecap="round"/>
  <circle class="natal-light" cx="60" cy="46" r="4.2" fill="#ff4d6d"/>
  <circle class="natal-light" cx="46" cy="68" r="4" fill="#ffe08a"/>
  <circle class="natal-light" cx="74" cy="70" r="4" fill="#5ec8ff"/>
  <circle class="natal-light" cx="38" cy="94" r="4.2" fill="#ff7ad9"/>
  <circle class="natal-light" cx="60" cy="90" r="4.4" fill="#fff4c4"/>
  <circle class="natal-light" cx="82" cy="96" r="4" fill="#ff4d6d"/>
  <circle class="natal-light" cx="30" cy="120" r="4.2" fill="#5ec8ff"/>
  <circle class="natal-light" cx="50" cy="118" r="4" fill="#ffe08a"/>
  <circle class="natal-light" cx="72" cy="120" r="4.2" fill="#ff7ad9"/>
  <circle class="natal-light" cx="92" cy="122" r="4" fill="#fff4c4"/>
</svg>`;

const RED_HEART_SVG = `
<svg viewBox="0 0 100 100" aria-hidden="true">
  <defs>
    <linearGradient id="natalHeartFill" x1="18%" y1="8%" x2="82%" y2="92%">
      <stop offset="0%" stop-color="#ff8a9a"/>
      <stop offset="46%" stop-color="#e23b55"/>
      <stop offset="100%" stop-color="#9e1830"/>
    </linearGradient>
  </defs>
  <path fill="url(#natalHeartFill)" d="M50 88 C22 68 8 50 8 32 C8 18 18 10 30 10 C39 10 46 15 50 22 C54 15 61 10 70 10 C82 10 92 18 92 32 C92 50 78 68 50 88 Z"/>
</svg>`;

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function natalTreeMarkup() {
  return NATAL_TREE;
}

export function natalHeartMarkup() {
  return RED_HEART_SVG;
}

function ensureRevealStyles() {
  if (document.querySelector('link[data-lua-reveal]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/css/reveal.css';
  link.dataset.luaReveal = '1';
  document.head.appendChild(link);
}

function makeSparks(layer) {
  const count = window.innerWidth < 520 ? 16 : 26;
  for (let i = 0; i < count; i += 1) {
    const spark = document.createElement('i');
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const dist = 70 + Math.random() * 160;
    spark.style.left = `${48 + Math.random() * 4}%`;
    spark.style.top = `${44 + Math.random() * 8}%`;
    spark.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    spark.style.setProperty('--dy', `${Math.sin(angle) * dist - 40}px`);
    spark.style.animationDelay = `${0.9 + Math.random() * 0.9}s`;
    spark.style.width = `${3 + Math.random() * 4}px`;
    spark.style.height = spark.style.width;
    layer.appendChild(spark);
  }
}

export function playUnlockReveal(options = {}) {
  const natal = Boolean(options && options.natal);
  ensureRevealStyles();
  if (reducedMotion()) {
    return new Promise((resolve) => {
      const flash = document.createElement('div');
      flash.className = natal ? 'lua-reveal is-natal' : 'lua-reveal';
      flash.innerHTML = natal
        ? `<div class="glyph"><div class="heart natal-heart">${RED_HEART_SVG}</div></div>`
        : `<div class="glyph"><div class="heart">${HEART_SVG}</div></div>`;
      document.body.appendChild(flash);
      setTimeout(() => {
        flash.remove();
        resolve();
      }, 420);
    });
  }

  return new Promise((resolve) => {
    const stage = document.createElement('div');
    stage.className = natal ? 'lua-reveal is-natal' : 'lua-reveal';
    stage.setAttribute('aria-hidden', 'true');
    stage.innerHTML = `
      <div class="veil"></div>
      <div class="aurora"></div>
      <div class="rays"></div>
      <div class="bloom"></div>
      <div class="burst"></div>
      <div class="sparks"></div>
      <div class="glyph">
        ${natal ? `<div class="natal-tree">${NATAL_TREE}</div>` : '<div class="moon"></div>'}
        <div class="heart${natal ? ' natal-heart' : ''}">${natal ? RED_HEART_SVG : HEART_SVG}</div>
      </div>
    `;
    document.body.appendChild(stage);
    makeSparks(stage.querySelector('.sparks'));

    const finish = () => {
      stage.classList.add('is-leaving');
      setTimeout(() => {
        stage.remove();
        resolve();
      }, 680);
    };

    setTimeout(finish, natal ? 3400 : 2650);
  });
}

export function styleGateShell(wrap, card) {
  ensureRevealStyles();
  wrap.classList.add('has-glow');
  card.classList.add('gate-enter');
  if (!card.querySelector('.gate-orb')) {
    const orb = document.createElement('div');
    orb.className = 'gate-orb';
    orb.setAttribute('aria-hidden', 'true');
    card.prepend(orb);
  }
}
