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

const NEXT_KEY = 'lua_santa_next_at';
const LAST_LINE_KEY = 'lua_santa_last_line';
const MIN_GAP = 22 * 60 * 1000;
const MAX_GAP = 33 * 60 * 1000;

let started = false;
let playing = false;
let timer = 0;
let stage = null;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function nextGap() {
  return rand(MIN_GAP, MAX_GAP);
}

function readNextAt() {
  const stored = Number(localStorage.getItem(NEXT_KEY) || 0);
  if (stored > 0) return stored;
  const first = Date.now() + nextGap();
  localStorage.setItem(NEXT_KEY, String(first));
  return first;
}

function rememberNext() {
  localStorage.setItem(NEXT_KEY, String(Date.now() + nextGap()));
}

function pickLine() {
  const last = localStorage.getItem(LAST_LINE_KEY) || '';
  const pool = LINES.filter((line) => line !== last);
  const line = pool[Math.floor(Math.random() * pool.length)] || LINES[0];
  localStorage.setItem(LAST_LINE_KEY, line);
  return line;
}

function demoMode() {
  const host = location.hostname;
  return (host === 'localhost' || host === '127.0.0.1') && new URLSearchParams(location.search).get('santa') === '1';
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

function pickSpot(preferred) {
  const mobile = innerWidth <= 480;
  const chatOpen = document.getElementById('shell')?.classList.contains('chat-open');
  const spots = [];
  const avatar = rectOf('#me-avatar');
  const sidebar = rectOf('.sidebar');
  const folders = rectOf('#folder-bar');
  const pane = rectOf('.chat-pane');
  const header = rectOf('#active-chat .topbar');
  const composer = rectOf('#composer');

  if (visible(avatar) && (!mobile || !chatOpen)) {
    spots.push({
      kind: 'profile',
      hide: { x: avatar.left + 8, y: avatar.bottom + 78 },
      peek: { x: avatar.right + 18, y: avatar.bottom + 8 },
      stand: { x: Math.min(innerWidth - 48, avatar.right + 58), y: avatar.bottom + 156 },
      exit: { x: -80, y: avatar.bottom + 156 },
    });
  }
  if (visible(sidebar) && (!mobile || !chatOpen)) {
    const x = sidebar.right - 28;
    spots.push({
      kind: 'climb',
      hide: { x: x, y: sidebar.bottom + 70 },
      peek: { x: x, y: sidebar.bottom - 36 },
      stand: { x: x - 8, y: sidebar.top + Math.min(280, sidebar.height * 0.46) },
      exit: { x: x, y: sidebar.bottom + 90 },
    });
  }
  if (visible(folders) && (!mobile || !chatOpen)) {
    spots.push({
      kind: 'folders',
      hide: { x: folders.left + 36, y: folders.bottom + 64 },
      peek: { x: folders.left + 42, y: folders.bottom + 10 },
      stand: { x: folders.left + 54, y: folders.bottom + 92 },
      exit: { x: -64, y: folders.bottom + 92 },
    });
  }
  if (visible(pane) && (!mobile || chatOpen)) {
    const x = Math.min(innerWidth - 54, pane.right - 46);
    spots.push({
      kind: 'background',
      hide: { x: x, y: pane.bottom + 70 },
      peek: { x: x, y: pane.bottom - 28 },
      stand: { x: x - 10, y: pane.top + Math.min(260, pane.height * 0.42) },
      exit: { x: innerWidth + 70, y: pane.top + Math.min(260, pane.height * 0.42) },
    });
  }
  if (visible(header) && (!mobile || chatOpen)) {
    spots.push({
      kind: 'corner',
      hide: { x: innerWidth + 20, y: header.bottom + 90 },
      peek: { x: innerWidth - 36, y: header.bottom + 78 },
      stand: { x: innerWidth - 62, y: header.bottom + 128 },
      exit: { x: innerWidth + 80, y: header.bottom + 128 },
    });
  }
  if (!spots.length && visible(composer)) {
    spots.push({
      kind: 'corner',
      hide: { x: innerWidth + 16, y: composer.top - 10 },
      peek: { x: innerWidth - 40, y: composer.top - 8 },
      stand: { x: innerWidth - 68, y: composer.top - 4 },
      exit: { x: innerWidth + 78, y: composer.top - 4 },
    });
  }
  if (!spots.length) {
    spots.push({
      kind: 'corner',
      hide: { x: innerWidth + 20, y: innerHeight - 40 },
      peek: { x: innerWidth - 42, y: innerHeight - 86 },
      stand: { x: innerWidth - 70, y: innerHeight - 28 },
      exit: { x: innerWidth + 80, y: innerHeight - 28 },
    });
  }
  const tall = innerWidth <= 480 ? 142 : 164;
  const fit = (point, allowOffscreen) => ({
    x: allowOffscreen ? point.x : Math.max(58, Math.min(innerWidth - 58, point.x)),
    y: allowOffscreen ? point.y : Math.max(tall, Math.min(innerHeight - 10, point.y)),
  });
  const chosen = (preferred && spots.find((item) => item.kind === preferred)) || spots[Math.floor(Math.random() * spots.length)];
  const spot = chosen;
  return {
    kind: spot.kind,
    hide: {
      x: spot.hide.x,
      y: spot.hide.y > innerHeight - 2 ? spot.hide.y : Math.max(tall, spot.hide.y),
    },
    peek: fit(spot.peek, false),
    stand: fit(spot.stand, false),
    exit: fit(spot.exit, true),
  };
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
  const THREE = await import('../vendor/three.module.min.js');
  const { createSanta, createSantaLights } = await import('./santa-model.js');

  const layer = document.createElement('div');
  layer.className = 'santa-layer hidden';
  const canvas = document.createElement('canvas');
  layer.appendChild(canvas);
  const bubble = document.createElement('div');
  bubble.className = 'santa-bubble';
  bubble.setAttribute('role', 'status');
  document.body.append(layer, bubble);

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  createSantaLights(scene);
  const santa = createSanta();
  scene.add(santa.root);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -200, 400);
  camera.position.z = 220;

  const motion = {
    x: -200,
    y: -200,
    tx: -200,
    ty: -200,
    face: 1,
    speed: 90,
  };

  function resize() {
    const w = innerWidth;
    const h = innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.left = -w / 2;
    camera.right = w / 2;
    camera.top = h / 2;
    camera.bottom = -h / 2;
    camera.updateProjectionMatrix();
  }
  resize();
  addEventListener('resize', resize);

  const clock = new THREE.Clock();
  let frame = 0;
  let running = false;

  function placeBubble() {
    const headX = motion.x + (motion.face < 0 ? -18 : 18);
    const headY = motion.y - santa.root.scale.y * 118;
    const width = bubble.offsetWidth || 180;
    const height = bubble.offsetHeight || 64;
    let left = headX + 16;
    let side = 'right';
    if (left + width > innerWidth - 10) {
      left = headX - width - 16;
      side = 'left';
    }
    left = Math.max(8, Math.min(innerWidth - width - 8, left));
    let top = headY - height + 8;
    if (top < 8) top = headY + 18;
    bubble.classList.toggle('is-left', side === 'left');
    bubble.style.left = `${left}px`;
    bubble.style.top = `${Math.max(8, top)}px`;
  }

  function tick() {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.033, clock.getDelta());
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
    const scale = innerWidth <= 480 ? 0.98 : 1.08;
    santa.root.scale.set(scale * motion.face, scale, scale);
    santa.root.position.set(motion.x - innerWidth / 2, innerHeight / 2 - motion.y, 0);
    santa.update(dt, clock.elapsedTime);
    if (bubble.classList.contains('is-on')) placeBubble();
    renderer.render(scene, camera);
  }

  stage = {
    santa,
    bubble,
    motion,
    show() {
      resize();
      layer.classList.remove('hidden');
      running = true;
      clock.getDelta();
      tick();
    },
    hide() {
      running = false;
      cancelAnimationFrame(frame);
      layer.classList.add('hidden');
      bubble.classList.remove('is-on');
      bubble.textContent = '';
      renderer.clear();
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
    if (performance.now() - start > timeout) return false;
    await sleep(40);
  }
  return true;
}

async function typeLine(bubble, text) {
  bubble.textContent = '';
  bubble.classList.add('is-on');
  stage.placeBubble();
  for (const char of text) {
    bubble.textContent += char;
    stage.placeBubble();
    await sleep(char === ' ' ? 18 : 28);
  }
}

function interrupted() {
  return Boolean(document.querySelector('.gate') || document.querySelector('.letter-stage') || document.querySelector('.lua-mini-ritual'));
}

async function playVisit(forced) {
  if (playing) return;
  if (appBusy()) return;
  playing = true;
  try {
    const view = await ensureStage();
    const spot = forced || pickSpot();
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

    view.santa.setPose({ crouch: 0.45, walk: spot.kind === 'climb' || spot.kind === 'background' ? 0 : 0.35, climb: spot.kind === 'climb' || spot.kind === 'background' ? 1 : 0, lookY: 0.2 });
    view.moveTo(spot.peek, reduced ? 160 : 70);
    await waitUntil(() => view.arrived(), 4000);
    guard();
    await sleep(reduced ? 400 : 700);
    guard();

    view.santa.setPose({ crouch: 0.85, shy: 1, cover: 0.2, climb: 0, walk: 0, lookX: -0.4 });
    view.moveTo(spot.hide, reduced ? 180 : 110);
    await waitUntil(() => view.arrived(), 2500);
    await sleep(380);

    view.santa.setPose({ crouch: 0.2, shy: 0.7, blush: 1, cover: 0, climb: spot.kind === 'climb' || spot.kind === 'background' ? 1 : 0, walk: 0.7, lookX: 0.45 });
    view.moveTo(spot.stand, reduced ? 170 : 78);
    await waitUntil(() => view.arrived(), 5000);
    view.santa.setPose({ walk: 0, climb: 0, crouch: 0.15, shy: 1, blush: 1, lookX: 0.2 });
    await sleep(280);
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

    view.santa.setPose({ laugh: 0, run: 1, lean: 0.18, lookX: spot.exit.x < spot.stand.x ? -0.5 : 0.5, blush: 0.3 });
    view.moveTo(spot.exit, reduced ? 220 : 210);
    await waitUntil(() => view.arrived(), 3500);
    view.hide();
    if (!demoMode()) rememberNext();
  } catch (err) {
    if (!err || !err.busy) console.error('[santa]', err);
    if (stage) stage.hide();
  } finally {
    playing = false;
    scheduleNext();
  }
}

function scheduleNext() {
  clearTimeout(timer);
  if (demoMode()) return;
  const due = readNextAt();
  const wait = due <= Date.now() ? rand(35000, 80000) : Math.max(1000, due - Date.now());
  timer = setTimeout(() => {
    if (appBusy() || playing) {
      timer = setTimeout(() => scheduleNext(), 20000);
      return;
    }
    if (Date.now() >= readNextAt()) playVisit();
    else scheduleNext();
  }, wait);
}

export function startSantaVisits() {
  if (started) return;
  started = true;
  window.__luaSantaPlay = (kind) => playVisit(pickSpot(kind));
  if (demoMode()) {
    const kick = () => {
      if (playing) return;
      if (appBusy()) {
        timer = setTimeout(kick, 700);
        return;
      }
      playVisit();
    };
    timer = setTimeout(kick, 1200);
    return;
  }
  scheduleNext();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) scheduleNext();
  });
}
