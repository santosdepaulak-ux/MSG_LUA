const SPEEDS = [1, 1.5, 2];
const peakCache = new Map();
const audioPool = new Map();
let playingAudio = null;

export function createRecorder() {
  let mediaRecorder = null;
  let chunks = [];
  let stream = null;
  let startedAt = 0;
  let timer = null;

  async function start(onTick) {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = MediaRecorder.isTypeSupported('audio/webm')
      ? 'audio/webm'
      : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
    mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    chunks = [];
    mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size) chunks.push(event.data);
    };
    mediaRecorder.start();
    startedAt = Date.now();
    timer = setInterval(() => onTick(Date.now() - startedAt), 250);
  }

  function stopStream() {
    if (timer) clearInterval(timer);
    timer = null;
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }

  function cancel() {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
    stopStream();
    chunks = [];
    mediaRecorder = null;
  }

  function finish() {
    return new Promise((resolve, reject) => {
      if (!mediaRecorder) {
        reject(new Error('Nenhuma gravação em andamento.'));
        return;
      }
      const durationMs = Date.now() - startedAt;
      mediaRecorder.onstop = () => {
        const type = mediaRecorder.mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type });
        stopStream();
        mediaRecorder = null;
        resolve({ blob, durationMs, type });
      };
      mediaRecorder.stop();
    });
  }

  return { start, cancel, finish };
}

function fmt(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function audioFor(src) {
  let audio = audioPool.get(src);
  if (!audio) {
    audio = new Audio(src);
    audio.preload = 'metadata';
    audio.playbackRate = 1;
    audioPool.set(src, audio);
    const sync = () => {
      if (typeof audio._paint === 'function') audio._paint();
    };
    audio.addEventListener('timeupdate', sync);
    audio.addEventListener('play', sync);
    audio.addEventListener('pause', sync);
    audio.addEventListener('ended', () => {
      audio.currentTime = 0;
      sync();
    });
    audio.addEventListener('loadedmetadata', sync);
  }
  return audio;
}

function fallbackPeaks() {
  return Array.from({ length: 42 }, (_, index) => 0.28 + ((index * 17) % 10) / 28);
}

async function peaksFor(src) {
  if (peakCache.has(src)) return peakCache.get(src);
  try {
    const response = await fetch(src, { credentials: 'same-origin' });
    if (!response.ok) throw new Error('audio');
    const raw = await response.arrayBuffer();
    const context = new AudioContext();
    const decoded = await context.decodeAudioData(raw.slice(0));
    const channel = decoded.getChannelData(0);
    const bars = 42;
    const size = Math.max(1, Math.floor(channel.length / bars));
    const peaks = [];
    for (let i = 0; i < bars; i += 1) {
      let max = 0;
      const start = i * size;
      for (let j = 0; j < size; j += 1) max = Math.max(max, Math.abs(channel[start + j] || 0));
      peaks.push(max);
    }
    const top = Math.max(...peaks, 0.01);
    const normalized = peaks.map((value) => Math.max(0.12, value / top));
    peakCache.set(src, normalized);
    context.close().catch(() => {});
    return normalized;
  } catch {
    const peaks = fallbackPeaks();
    peakCache.set(src, peaks);
    return peaks;
  }
}

function drawWave(canvas, peaks, progress) {
  const width = canvas.clientWidth || 160;
  const height = canvas.clientHeight || 32;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const gap = 2;
  const barWidth = Math.max(2, (width - gap * (peaks.length - 1)) / peaks.length);
  const light = document.documentElement.dataset.theme === 'light';
  peaks.forEach((peak, index) => {
    const barHeight = Math.max(4, peak * (height - 4));
    const x = index * (barWidth + gap);
    const y = (height - barHeight) / 2;
    const played = (index + 0.5) / peaks.length <= progress;
    ctx.fillStyle = played
      ? (light ? '#0c7351' : '#d8ffe9')
      : (light ? 'rgba(16, 48, 42, 0.28)' : 'rgba(255, 255, 255, 0.34)');
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, barWidth, barHeight, 2);
    else ctx.rect(x, y, barWidth, barHeight);
    ctx.fill();
  });
}

export function renderAudioPlayer(src, durationMs) {
  const wrap = document.createElement('div');
  wrap.className = 'audio-player';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'audio-play';
  button.setAttribute('aria-label', 'Tocar áudio');
  const wave = document.createElement('canvas');
  wave.className = 'audio-wave';
  wave.setAttribute('aria-label', 'Onda do áudio');
  const time = document.createElement('span');
  time.className = 'audio-time';
  const speed = document.createElement('button');
  speed.type = 'button';
  speed.className = 'audio-speed';
  speed.setAttribute('aria-label', 'Velocidade do áudio');

  const audio = audioFor(src);
  const totalHint = durationMs ? durationMs / 1000 : 0;
  let peaks = peakCache.get(src) || fallbackPeaks();

  const paint = () => {
    const duration = audio.duration && Number.isFinite(audio.duration) ? audio.duration : totalHint;
    const progress = duration ? audio.currentTime / duration : 0;
    button.textContent = audio.paused ? '▶' : '❚❚';
    button.setAttribute('aria-label', audio.paused ? 'Tocar áudio' : 'Pausar áudio');
    speed.textContent = `${audio.playbackRate}x`;
    time.textContent = fmt(audio.paused && !audio.currentTime ? duration : audio.currentTime);
    drawWave(wave, peaks, progress);
  };
  audio._paint = paint;

  button.addEventListener('click', () => {
    if (audio.paused) {
      if (playingAudio && playingAudio !== audio) playingAudio.pause();
      playingAudio = audio;
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  });
  speed.addEventListener('click', () => {
    const index = SPEEDS.indexOf(audio.playbackRate);
    audio.playbackRate = SPEEDS[(index + 1) % SPEEDS.length];
    paint();
  });
  const seek = (event) => {
    const duration = audio.duration && Number.isFinite(audio.duration) ? audio.duration : 0;
    if (!duration) return;
    const rect = wave.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
    paint();
  };
  wave.addEventListener('click', seek);

  wrap.append(button, wave, time, speed);
  paint();
  peaksFor(src).then((loaded) => {
    peaks = loaded;
    if (wave.isConnected) paint();
  });
  return wrap;
}
