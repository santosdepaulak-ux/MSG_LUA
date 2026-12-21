import { api, toast } from './api.js';

const LOVE_WORDS = /(^|[^\p{L}])(amor|amo|amei|amamos|love|apaixon\p{L}*|coração|coracao)(?=$|[^\p{L}])/iu;
const LOVE_MARKS = /[\u2764\u2665\u{1F495}\u{1F496}\u{1F497}\u{1F498}\u{1F499}\u{1F49A}\u{1F49B}\u{1F49C}\u{1F49D}\u{1F49E}\u{1F49F}\u{1F60D}\u{1F970}\u{1F618}\u{1F48F}\u{1F491}]/u;
const SPOTIFY = /spotify/i;
const MORNING = /(^|[^\p{L}])(bom dia|bomdia)(?=$|[^\p{L}])/iu;
const NIGHT = /(^|[^\p{L}])(boa noite)(?=$|[^\p{L}])/iu;
const PARTY = /(^|[^\p{L}])(parab[eé]ns|feliz anivers[aá]rio)(?=$|[^\p{L}])/iu;

let canvas;
let hearts = [];
let bits = [];
let frame = 0;
let spotifyButton;
let player;
let spinning = false;
let previewAudio = null;

function ensureLayer() {
  if (canvas) return;
  canvas = document.createElement('canvas');
  canvas.className = 'heart-layer';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
}

function resizeCanvas() {
  if (!canvas) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(window.innerWidth * ratio);
  canvas.height = Math.floor(window.innerHeight * ratio);
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function drawHeart(ctx, size) {
  ctx.beginPath();
  ctx.moveTo(0, size * 0.32);
  ctx.bezierCurveTo(0, size * 0.02, -size * 0.52, size * 0.02, -size * 0.52, size * 0.34);
  ctx.bezierCurveTo(-size * 0.52, size * 0.58, 0, size * 0.78, 0, size);
  ctx.bezierCurveTo(0, size * 0.78, size * 0.52, size * 0.58, size * 0.52, size * 0.34);
  ctx.bezierCurveTo(size * 0.52, size * 0.02, 0, size * 0.02, 0, size * 0.32);
  ctx.closePath();
}

function tick(now) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  hearts = hearts.filter((heart) => now - heart.born < heart.life);
  bits = bits.filter((bit) => now - bit.born < bit.life);
  bits.forEach((bit) => drawBit(ctx, bit, now));
  hearts.forEach((heart) => {
    const t = (now - heart.born) / heart.life;
    const ease = 1 - (1 - t) * (1 - t);
    const x = heart.x + Math.sin(t * Math.PI * heart.sway) * heart.drift;
    const y = heart.y - ease * heart.rise;
    const alpha = t < 0.12 ? t / 0.12 : 1 - Math.max(0, (t - 0.62) / 0.38);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(heart.tilt + t * heart.spin);
    ctx.globalAlpha = Math.max(0, alpha) * heart.alpha;
    const gradient = ctx.createLinearGradient(0, 0, 0, heart.size);
    gradient.addColorStop(0, heart.light);
    gradient.addColorStop(1, heart.deep);
    ctx.shadowColor = 'rgba(255, 72, 112, 0.35)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = gradient;
    drawHeart(ctx, heart.size);
    ctx.fill();
    ctx.restore();
  });
  if (hearts.length || bits.length) frame = requestAnimationFrame(tick);
  else {
    frame = 0;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }
}

function drawBit(ctx, bit, now) {
  const t = Math.max(0, (now - bit.born) / bit.life);
  if (t > 1) return;
  const ease = 1 - (1 - t) * (1 - t);
  ctx.save();
  ctx.globalAlpha = t < 0.15 ? t / 0.15 : 1 - Math.max(0, (t - 0.7) / 0.3);
  if (bit.kind === 'confetti') {
    ctx.translate(bit.x + Math.sin(t * 8 + bit.spin) * 18, bit.y + ease * bit.fall);
    ctx.rotate(bit.spin + t * 4);
    ctx.fillStyle = bit.color;
    ctx.fillRect(-bit.size / 2, -bit.size / 3, bit.size, bit.size * 0.55);
  } else if (bit.kind === 'sun') {
    const x = bit.x;
    const y = bit.y - ease * 36;
    ctx.translate(x, y);
    ctx.strokeStyle = '#ffd56a';
    ctx.fillStyle = '#ffe08a';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i += 1) {
      const angle = (Math.PI / 4) * i + t;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * 16, Math.sin(angle) * 16);
      ctx.lineTo(Math.cos(angle) * 26, Math.sin(angle) * 26);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const x = bit.x;
    const y = bit.y - ease * 28;
    ctx.translate(x, y);
    ctx.fillStyle = '#f4e7b0';
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0.55, Math.PI * 1.72);
    ctx.arc(8, -2, 13, Math.PI * 1.55, 0.7, true);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function startBits(next) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  ensureLayer();
  bits.push(...next);
  if (!frame) frame = requestAnimationFrame(tick);
}

function burstSun() {
  const now = performance.now();
  startBits([{ kind: 'sun', born: now, life: 1400, x: window.innerWidth * 0.5, y: window.innerHeight * 0.28 }]);
}

function burstMoon() {
  const now = performance.now();
  startBits([{ kind: 'moon', born: now, life: 1500, x: window.innerWidth * 0.72, y: window.innerHeight * 0.24 }]);
}

function burstConfetti() {
  const now = performance.now();
  const colors = ['#1fbf85', '#ffe08a', '#ff8aa8', '#8ecbff', '#fff4c8'];
  const next = [];
  for (let i = 0; i < 28; i += 1) {
    next.push({
      kind: 'confetti',
      born: now + i * 12,
      life: 1200 + Math.random() * 400,
      x: window.innerWidth * (0.15 + Math.random() * 0.7),
      y: window.innerHeight * 0.18,
      fall: 180 + Math.random() * 220,
      size: 6 + Math.random() * 6,
      spin: Math.random() * Math.PI,
      color: colors[i % colors.length],
    });
  }
  startBits(next);
}

export function burstHearts() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  ensureLayer();
  const now = performance.now();
  const count = window.innerWidth < 520 ? 16 : 22;
  for (let i = 0; i < count; i += 1) {
    hearts.push({
      born: now + i * 18,
      life: 1100 + Math.random() * 420,
      x: window.innerWidth * (0.12 + Math.random() * 0.76),
      y: window.innerHeight * (0.62 + Math.random() * 0.28),
      size: 14 + Math.random() * 22,
      rise: 180 + Math.random() * 220,
      drift: 12 + Math.random() * 28,
      sway: 1.2 + Math.random() * 1.6,
      tilt: (Math.random() - 0.5) * 0.5,
      spin: (Math.random() - 0.5) * 0.8,
      alpha: 0.72 + Math.random() * 0.28,
      light: Math.random() > 0.5 ? '#ff8aa8' : '#ffd0dc',
      deep: Math.random() > 0.4 ? '#e31c4d' : '#ff4d78',
    });
  }
  if (!frame) frame = requestAnimationFrame(tick);
}

function spotifyIcon() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#1DB954"/><path d="M6.2 9.1c3.7-1.1 8.1-.8 11.3 1" fill="none" stroke="#062314" stroke-width="1.7" stroke-linecap="round"/><path d="M6.7 12.2c3.1-.9 6.7-.6 9.4.9" fill="none" stroke="#062314" stroke-width="1.5" stroke-linecap="round"/><path d="M7.2 15c2.4-.7 5.2-.5 7.3.7" fill="none" stroke="#062314" stroke-width="1.3" stroke-linecap="round"/></svg>`;
}

function ensureSpotifyButton() {
  if (spotifyButton) return spotifyButton;
  spotifyButton = document.createElement('button');
  spotifyButton.type = 'button';
  spotifyButton.className = 'spotify-fab hidden';
  spotifyButton.setAttribute('aria-label', 'Tocar uma música da playlist LUA');
  spotifyButton.innerHTML = `${spotifyIcon()}<span class="spotify-close" aria-hidden="true">×</span>`;
  spotifyButton.addEventListener('click', (event) => {
    if (event.target.closest('.spotify-close')) {
      hideSpotify();
      return;
    }
    playRandomTrack();
  });
  document.body.appendChild(spotifyButton);
  return spotifyButton;
}

function hideSpotify() {
  if (spotifyButton) spotifyButton.classList.add('hidden');
  if (player) player.classList.add('hidden');
  document.getElementById('messages')?.classList.remove('with-spotify');
  stopPreview();
}

function showSpotify() {
  const button = ensureSpotifyButton();
  button.classList.remove('hidden');
  button.classList.remove('spotify-pop');
  void button.offsetWidth;
  button.classList.add('spotify-pop');
  document.getElementById('messages')?.classList.add('with-spotify');
}

function stopPreview() {
  if (!previewAudio) return;
  previewAudio.pause();
  previewAudio = null;
}

function playPreview(url) {
  stopPreview();
  if (!url) return;
  previewAudio = new Audio(url);
  previewAudio.play().catch(() => {});
}

async function playRandomTrack() {
  if (spinning) return;
  spinning = true;
  spotifyButton.classList.add('is-loading');
  try {
    const data = await api('/api/spotify/random');
    playPreview(data.track.previewUrl);
    openPlayer(data.track);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    spinning = false;
    spotifyButton.classList.remove('is-loading');
  }
}

function openPlayer(track) {
  if (!player) {
    player = document.createElement('aside');
    player.className = 'spotify-player';
    player.innerHTML = '<div class="spotify-player-head"><div><strong></strong><small></small></div><button type="button" class="spotify-player-toggle" aria-label="Pausar">❚❚</button><button type="button" class="spotify-player-close" aria-label="Fechar música">×</button></div><div class="spotify-progress"><span></span></div>';
    player.querySelector('.spotify-player-close').addEventListener('click', () => {
      player.classList.add('hidden');
      stopPreview();
    });
    player.querySelector('.spotify-player-toggle').addEventListener('click', () => {
      if (!previewAudio) return;
      if (previewAudio.paused) previewAudio.play().catch(() => {});
      else previewAudio.pause();
      syncPlayer();
    });
    document.body.appendChild(player);
  }
  player.querySelector('strong').textContent = track.title;
  player.querySelector('small').textContent = track.artist || 'Playlist LUA';
  player.classList.remove('hidden');
  if (previewAudio) {
    previewAudio.addEventListener('timeupdate', syncPlayer);
    previewAudio.addEventListener('play', syncPlayer);
    previewAudio.addEventListener('pause', syncPlayer);
    previewAudio.addEventListener('ended', syncPlayer);
  }
  syncPlayer();
}

function syncPlayer() {
  if (!player) return;
  const playing = Boolean(previewAudio && !previewAudio.paused);
  const toggle = player.querySelector('.spotify-player-toggle');
  toggle.textContent = playing ? '❚❚' : '▶';
  toggle.setAttribute('aria-label', playing ? 'Pausar' : 'Tocar');
  const bar = player.querySelector('.spotify-progress span');
  const ratio = previewAudio && previewAudio.duration ? previewAudio.currentTime / previewAudio.duration : 0;
  bar.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
}

export function noteMessageMoment(message) {
  if (!message || message.deletedForAll || message.type !== 'text' || !message.content) return;
  const text = String(message.content);
  if (LOVE_WORDS.test(text) || LOVE_MARKS.test(text)) burstHearts();
  if (MORNING.test(text)) burstSun();
  if (NIGHT.test(text)) burstMoon();
  if (PARTY.test(text)) burstConfetti();
  if (SPOTIFY.test(text)) showSpotify();
}
