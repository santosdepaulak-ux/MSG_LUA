const LINES = [
  'Ele te ama, mas ainda não é Natal… O Kaique ama a Lua.',
  'Shh. O Kaique ama a Lua. Eu só vim espiar. O Natal ainda não chegou.',
  'Não conta pra ninguém: o Kaique ama a Lua. Guarda o abraço pro Natal.',
  'Eu ia deixar um presente pra Lua, mas ainda não é Natal. O Kaique te ama.',
  'O trenó ainda está parado. O amor do Kaique pela Lua, não.',
  'Fiquei com vergonha de aparecer. Mas precisava dizer: o Kaique ama a Lua.',
  'Ainda não é Natal, Lua. Mesmo assim, o Kaique já te ama desse jeito.',
  'Passei escondido só pra cochichar: o Kaique ama a Lua. O presente espera o Natal.',
  'Se o Kaique ama a Lua assim antes do Natal, imagina no dia.',
  'Ho ho… quer dizer, ainda não. O Kaique ama a Lua, e o Natal está quase aí.',
  'Eu me escondi atrás do menu porque fiquei sem graça. O Kaique ama a Lua, sabia?',
  'Não é Natal ainda. Mas o carinho do Kaique pela Lua já chegou primeiro.',
];

const LAST_LINE_KEY = 'lua_santa_last_line';

let started = false;
let playing = false;
let timer = 0;
let stage = null;
let pendingEntry = false;
let hiddenAt = 0;
let enabled = false;

function pickLine() {
  const last = localStorage.getItem(LAST_LINE_KEY) || '';
  const pool = LINES.filter((line) => line !== last);
  const line = pool[Math.floor(Math.random() * pool.length)] || LINES[0];
  localStorage.setItem(LAST_LINE_KEY, line);
  return line;
}

function appBusy() {
  if (document.hidden) return true;
  if (document.querySelector('.gate')) return true;
  if (document.querySelector('.letter-stage')) return true;
  if (document.querySelector('.lua-mini-ritual')) return true;
  const call = document.querySelector('.call-layer');
  if (call && !call.classList.contains('hidden')) return true;
  return false;
}

function rectOf(selector) {
  const node = document.querySelector(selector);
  if (!node || node.classList.contains('hidden')) return null;
  const rect = node.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) return null;
  return rect;
}

function visible(rect) {
  return rect && rect.bottom > 40 && rect.top < innerHeight - 40 && rect.right > 20 && rect.left < innerWidth - 20;
}

function figureSize() {
  return innerWidth <= 480 ? { w: 52, h: 70 } : { w: 58, h: 78 };
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function figureBox(point, size) {
  return {
    left: point.x - size.w / 2,
    right: point.x + size.w / 2,
    top: point.y - size.h,
    bottom: point.y,
  };
}

function collectObstacles() {
  const nodes = document.querySelectorAll([
    '.topbar',
    '.search',
    '.mailbox-entry',
    '#folder-bar',
    '.chat-item',
    '#composer',
    '.bubble',
    '.day-chip',
    '.unread-divider',
    '.load-older',
    '.pin-bar',
    '#empty-chat > *',
    '.toast',
    '.icon-btn',
    '.lock-btn',
  ].join(','));
  const boxes = [];
  nodes.forEach((node) => {
    if (node.closest('.hidden') || node.classList.contains('hidden')) return;
    const rect = node.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return;
    if (rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth) return;
    boxes.push({
      left: rect.left - 8,
      right: rect.right + 8,
      top: rect.top - 8,
      bottom: rect.bottom + 8,
    });
  });
  return boxes;
}

function freeAt(point, size, obstacles) {
  const box = figureBox(point, size);
  if (box.left < 6 || box.right > innerWidth - 6 || box.top < 6 || box.bottom > innerHeight - 6) return false;
  return !obstacles.some((item) => overlaps(box, item));
}

function visiblePanel() {
  const chatOpen = document.getElementById('shell')?.classList.contains('chat-open');
  const pane = rectOf('.chat-pane');
  const sidebar = rectOf('.sidebar');
  if (chatOpen && visible(pane)) return pane;
  if (visible(sidebar)) return sidebar;
  if (visible(pane)) return pane;
  return { left: 0, right: innerWidth, top: 0, bottom: innerHeight };
}

function panelAround(x) {
  const sidebar = rectOf('.sidebar');
  const pane = rectOf('.chat-pane');
  if (visible(sidebar) && x >= sidebar.left && x <= sidebar.right) return sidebar;
  if (visible(pane) && x >= pane.left && x <= pane.right) return pane;
  return visiblePanel();
}

function pickSpot() {
  const size = figureSize();
  const panel = visiblePanel();
  const obstacles = collectObstacles();
  const spots = [];
  const minX = panel.left + size.w / 2 + 8;
  const maxX = panel.right - size.w / 2 - 8;
  const composer = rectOf('#composer');
  const minY = panel.top + size.h + 8;
  const maxY = Math.min(panel.bottom - 10, visible(composer) ? composer.top - 8 : panel.bottom - 10);
  for (let y = maxY; y >= minY; y -= 12) {
    for (let x = minX; x <= maxX; x += 14) {
      const point = { x, y };
      if (!freeAt(point, size, obstacles)) continue;
      const room = bubbleFitsBeside(point, size, obstacles, panel);
      const sideGap = Math.min(x - panel.left, panel.right - x);
      spots.push({ ...point, score: y + sideGap * 0.15 + (room ? 40 : 0) });
    }
  }
  spots.sort((a, b) => b.score - a.score);
  if (!spots.length) return null;
  const withRoom = spots.filter((item) => bubbleFitsBeside(item, size, obstacles, panel));
  const pool = (withRoom.length ? withRoom : spots).slice(0, Math.min(8, (withRoom.length ? withRoom : spots).length));
  const stand = pool[Math.floor(Math.random() * pool.length)];
  const fromLeft = stand.x < (panel.left + panel.right) / 2;
  const hide = { x: stand.x, y: stand.y + 16 };
  if (!freeAt(hide, size, obstacles)) hide.y = stand.y;
  const peek = { x: stand.x, y: stand.y + 8 };
  if (!freeAt(peek, size, obstacles)) peek.y = stand.y;
  const exit = { x: fromLeft ? panel.left - size.w : panel.right + size.w, y: stand.y };
  exit.fade = !pathClear(stand, exit, size, obstacles);
  return {
    kind: 'clear',
    size,
    hide,
    peek,
    stand: { x: stand.x, y: stand.y },
    exit,
  };
}

function bubbleFitsBeside(point, size, obstacles, panel) {
  const width = innerWidth <= 480 ? 132 : 140;
  const height = 46;
  const top = point.y - size.h;
  const slots = [
    { left: point.x + size.w / 2 + 6, top },
    { left: point.x - size.w / 2 - width - 6, top },
  ];
  return slots.some((slot) => {
    const box = { left: slot.left, right: slot.left + width, top: slot.top, bottom: slot.top + height };
    if (box.left < panel.left + 4 || box.right > panel.right - 4 || box.top < 6) return false;
    if (overlaps(box, figureBox(point, size))) return false;
    return !obstacles.some((item) => overlaps(box, item));
  });
}

function pathClear(from, to, size, obstacles) {
  for (let step = 1; step <= 8; step += 1) {
    const t = step / 8;
    const point = {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
    };
    if (point.x < 4 || point.x > innerWidth - 4) continue;
    if (!freeAt(point, size, obstacles)) return false;
  }
  return true;
}

function spotStillFree(spot) {
  if (!spot) return false;
  return freeAt(spot.stand, spot.size || figureSize(), collectObstacles());
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function playLaugh() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [0, 0.22, 0.44].forEach((offset, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(index === 1 ? 196 : 174, now + offset);
      osc.frequency.exponentialRampToValueAtTime(140, now + offset + 0.16);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.045, now + offset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1200);
  } catch {
    /* o navegador pode bloquear o áudio */
  }
}

async function ensureStage() {
  if (stage) return stage;
  const { createSantaFigure } = await import('./santa-model.js?v=lua23');

  const layer = document.createElement('div');
  layer.className = 'santa-layer hidden';
  const santa = createSantaFigure();
  layer.appendChild(santa.root);
  const bubble = document.createElement('div');
  bubble.className = 'santa-bubble';
  bubble.setAttribute('role', 'status');
  document.body.append(layer, bubble);

  const motion = {
    x: -200,
    y: -200,
    tx: -200,
    ty: -200,
    face: 1,
    speed: 90,
  };

  let frame = 0;
  let running = false;
  let last = performance.now();
  const started = last;

  function placeBubble() {
    const size = figureSize();
    const headX = motion.x;
    const headY = motion.y - size.h + 8;
    const width = bubble.offsetWidth || 148;
    const height = bubble.offsetHeight || 42;
    const obstacles = collectObstacles();
    const santaBox = figureBox({ x: motion.x, y: motion.y }, size);
    const panel = panelAround(motion.x);
    const fits = (left, top) => {
      const box = { left, right: left + width, top, bottom: top + height };
      if (box.left < Math.max(6, panel.left + 4) || box.right > Math.min(innerWidth - 6, panel.right - 4)) return false;
      if (box.top < 6 || box.bottom > innerHeight - 6) return false;
      if (overlaps(box, santaBox)) return false;
      return !obstacles.some((item) => overlaps(box, item));
    };
    const tries = [
      { left: headX + size.w / 2 + 6, top: headY - 4, side: 'right' },
      { left: headX - size.w / 2 - width - 6, top: headY - 4, side: 'left' },
      { left: headX - width / 2, top: headY - height - 8, side: headX > innerWidth / 2 ? 'left' : 'right' },
      { left: headX + size.w / 2 + 6, top: headY - height - 6, side: 'right' },
      { left: headX - size.w / 2 - width - 6, top: headY - height - 6, side: 'left' },
      { left: headX + size.w / 2 + 6, top: motion.y - height - 4, side: 'right' },
      { left: headX - size.w / 2 - width - 6, top: motion.y - height - 4, side: 'left' },
    ];
    let chosen = null;
    for (const spot of tries) {
      const left = Math.max(8, Math.min(innerWidth - width - 8, spot.left));
      const top = Math.max(8, Math.min(innerHeight - height - 8, spot.top));
      if (fits(left, top)) {
        chosen = { left, top, side: spot.side };
        break;
      }
    }
    if (!chosen) {
      let best = null;
      const minLeft = Math.max(8, panel.left + 4);
      const maxLeft = Math.min(innerWidth - width - 8, panel.right - width - 4);
      for (let top = 8; top <= innerHeight - height - 8; top += 8) {
        for (let left = minLeft; left <= maxLeft; left += 8) {
          if (!fits(left, top)) continue;
          const dist = Math.hypot(left + width / 2 - headX, top + height / 2 - headY);
          if (!best || dist < best.dist) best = { left, top, side: left + width / 2 < headX ? 'left' : 'right', dist };
        }
      }
      if (!best) {
        bubble.classList.remove('is-on');
        return;
      }
      chosen = best;
    }
    bubble.classList.toggle('is-left', chosen.side === 'left');
    bubble.style.left = `${chosen.left}px`;
    bubble.style.top = `${chosen.top}px`;
  }

  function tick(now) {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    const step = motion.speed * dt;
    const dx = motion.tx - motion.x;
    const dy = motion.ty - motion.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= step || dist < 0.4) {
      motion.x = motion.tx;
      motion.y = motion.ty;
    } else {
      motion.x += (dx / dist) * step;
      motion.y += (dy / dist) * step;
    }
    const size = figureSize();
    santa.root.style.width = `${size.w}px`;
    santa.root.style.height = `${size.h}px`;
    santa.root.style.transform = `translate(${motion.x - size.w / 2}px, ${motion.y - size.h}px) scaleX(${motion.face})`;
    santa.update(dt, (now - started) / 1000);
    if (bubble.classList.contains('is-on')) placeBubble();
  }

  stage = {
    santa,
    bubble,
    motion,
    show() {
      santa.root.style.opacity = '';
      layer.classList.remove('hidden');
      running = true;
      last = performance.now();
      tick(last);
    },
    hide() {
      running = false;
      cancelAnimationFrame(frame);
      layer.classList.add('hidden');
      bubble.classList.remove('is-on');
      bubble.textContent = '';
    },
    moveTo(point, speed) {
      motion.tx = point.x;
      motion.ty = point.y;
      motion.speed = speed;
      if (point.x < motion.x - 4) motion.face = -1;
      if (point.x > motion.x + 4) motion.face = 1;
    },
    arrived() {
      return Math.hypot(motion.tx - motion.x, motion.ty - motion.y) < 1.2;
    },
    placeBubble,
  };
  return stage;
}

async function waitUntil(check, timeout) {
  const start = performance.now();
  while (!check()) {
    if (interrupted() || performance.now() - start > timeout) return false;
    await sleep(40);
  }
  return true;
}

async function typeLine(bubble, text) {
  bubble.textContent = '';
  bubble.classList.add('is-on');
  stage.placeBubble();
  for (const char of text) {
    if (interrupted()) {
      const err = new Error('busy');
      err.busy = true;
      throw err;
    }
    bubble.textContent += char;
    stage.placeBubble();
    await sleep(char === ' ' ? 18 : 28);
  }
}

function interrupted() {
  return Boolean(
    !enabled
    || document.hidden
    || document.querySelector('.gate')
    || document.querySelector('.letter-stage')
    || document.querySelector('.lua-mini-ritual'),
  );
}

async function playVisit(forced) {
  if (!enabled || playing) return;
  if (appBusy()) {
    pendingEntry = true;
    scheduleEntry();
    return;
  }
  playing = true;
  let finished = false;
  try {
    const view = await ensureStage();
    let spot = forced || pickSpot();
    if (!spot) {
      pendingEntry = true;
      return;
    }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    view.motion.x = spot.hide.x;
    view.motion.y = spot.hide.y;
    view.motion.tx = spot.hide.x;
    view.motion.ty = spot.hide.y;
    view.santa.setPose({ crouch: 0.7, shy: 0.6, blush: 0.7, lookX: 0.3, walk: 0, run: 0, climb: 0, cover: 0, laugh: 0 });
    view.show();
    const guard = () => {
      if (!interrupted()) return;
      const err = new Error('busy');
      err.busy = true;
      throw err;
    };

    view.santa.setPose({ crouch: 0.35, walk: 0.55, climb: 0, lookY: 0.15 });
    view.moveTo(spot.peek, reduced ? 160 : 70);
    await waitUntil(() => view.arrived(), 4000);
    guard();
    await sleep(reduced ? 400 : 700);
    guard();

    view.santa.setPose({ crouch: 0.85, shy: 1, cover: 0.2, climb: 0, walk: 0, lookX: -0.4 });
    view.moveTo(spot.hide, reduced ? 180 : 110);
    await waitUntil(() => view.arrived(), 2500);
    guard();
    await sleep(380);
    guard();

    view.santa.setPose({ crouch: 0.15, shy: 0.7, blush: 1, cover: 0, climb: 0, walk: 0.55, lookX: 0.45 });
    view.moveTo(spot.stand, reduced ? 170 : 78);
    await waitUntil(() => view.arrived(), 5000);
    guard();
    const active = visiblePanel();
    const leftHome = spot.stand.x < active.left || spot.stand.x > active.right;
    if (!spotStillFree(spot) || leftHome) {
      const next = pickSpot();
      if (!next) {
        pendingEntry = true;
        return;
      }
      spot = next;
      view.moveTo(spot.stand, reduced ? 170 : 90);
      await waitUntil(() => view.arrived(), 4000);
      guard();
    }
    view.santa.setPose({ walk: 0, climb: 0, crouch: 0.15, shy: 1, blush: 1, lookX: 0.2 });
    await sleep(280);
    guard();
    view.santa.setPose({ cover: 1, shy: 1, crouch: 0.28, blush: 1, lookX: -0.35 });
    await sleep(reduced ? 700 : 1500);
    guard();
    view.santa.setPose({ cover: 0, shy: 0.35, crouch: 0, blush: 0.7, lookX: 0.05, lookY: 0 });
    await sleep(420);
    guard();

    await typeLine(view.bubble, pickLine());
    guard();
    await sleep(reduced ? 1800 : 2800);
    guard();

    view.bubble.classList.remove('is-on');
    view.santa.setPose({ laugh: 1, shy: 0, blush: 0.55, lookX: 0.1, cover: 0 });
    playLaugh();
    await sleep(reduced ? 900 : 1700);
    guard();

    view.santa.setPose({ laugh: 0, run: 1, lean: 0.18, lookX: spot.exit.x < spot.stand.x ? -0.5 : 0.5, blush: 0.3 });
    if (spot.exit.fade) {
      view.santa.root.style.opacity = '0';
      await sleep(reduced ? 120 : 280);
    } else {
      view.moveTo(spot.exit, reduced ? 220 : 210);
      await waitUntil(() => view.arrived(), 3500);
      guard();
    }
    view.santa.root.style.opacity = '';
    view.hide();
    finished = true;
  } catch (err) {
    if (!err || !err.busy) console.error('[santa]', err);
    else pendingEntry = true;
    if (stage) stage.hide();
  } finally {
    playing = false;
    if (finished && !interrupted()) pendingEntry = false;
    if (pendingEntry) scheduleEntry();
  }
}

function scheduleEntry() {
  clearTimeout(timer);
  if (!enabled) return;
  timer = setTimeout(() => {
    if (!enabled || !pendingEntry || playing) return;
    if (appBusy()) {
      scheduleEntry();
      return;
    }
    pendingEntry = false;
    playVisit();
  }, 1400);
}

function requestVisit() {
  if (!enabled) return;
  pendingEntry = true;
  scheduleEntry();
}

export function setSantaEnabled(next) {
  const on = Boolean(next);
  if (enabled === on) return;
  enabled = on;
  if (!enabled) {
    pendingEntry = false;
    clearTimeout(timer);
    if (stage) stage.hide();
    return;
  }
  if (started) requestVisit();
}

export function startSantaVisits(initiallyEnabled = false) {
  enabled = Boolean(initiallyEnabled);
  if (started) {
    if (enabled) requestVisit();
    return;
  }
  started = true;
  localStorage.removeItem('lua_santa_next_at');
  window.__luaSantaPlay = (kind) => playVisit(pickSpot(kind));
  if (enabled) requestVisit();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      if (playing) pendingEntry = true;
      return;
    }
    if (hiddenAt) requestVisit();
    hiddenAt = 0;
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) requestVisit();
  });
  let gateOpen = Boolean(document.querySelector('.gate'));
  const gateWatch = new MutationObserver(() => {
    const open = Boolean(document.querySelector('.gate'));
    if (gateOpen && !open) requestVisit();
    gateOpen = open;
  });
  gateWatch.observe(document.body, { childList: true });
}
