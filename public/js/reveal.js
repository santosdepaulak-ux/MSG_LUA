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

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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

export function playUnlockReveal() {
  ensureRevealStyles();
  if (reducedMotion()) {
    return new Promise((resolve) => {
      const flash = document.createElement('div');
      flash.className = 'lua-reveal';
      flash.innerHTML = `<div class="glyph"><div class="heart">${HEART_SVG}</div></div>`;
      document.body.appendChild(flash);
      setTimeout(() => {
        flash.remove();
        resolve();
      }, 420);
    });
  }

  return new Promise((resolve) => {
    const stage = document.createElement('div');
    stage.className = 'lua-reveal';
    stage.setAttribute('aria-hidden', 'true');
    stage.innerHTML = `
      <div class="veil"></div>
      <div class="aurora"></div>
      <div class="rays"></div>
      <div class="bloom"></div>
      <div class="burst"></div>
      <div class="sparks"></div>
      <div class="glyph">
        <div class="moon"></div>
        <div class="heart">${HEART_SVG}</div>
      </div>
      <p class="caption">Lua</p>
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

    setTimeout(finish, 2650);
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
