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

export function renderAudioPlayer(src, durationMs) {
  const wrap = document.createElement('div');
  wrap.className = 'audio-player';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = '▶';
  const range = document.createElement('input');
  range.type = 'range';
  range.min = '0';
  range.max = '100';
  range.value = '0';
  const time = document.createElement('span');
  const audio = new Audio(src);
  const total = durationMs ? durationMs / 1000 : 0;
  const fmt = (sec) => {
    const s = Math.max(0, Math.floor(sec || 0));
    return `${String(Math.floor(s / 60)).padStart(1, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  time.textContent = fmt(total);
  button.addEventListener('click', () => {
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  });
  audio.addEventListener('play', () => { button.textContent = '❚❚'; });
  audio.addEventListener('pause', () => { button.textContent = '▶'; });
  audio.addEventListener('timeupdate', () => {
    if (audio.duration) range.value = String((audio.currentTime / audio.duration) * 100);
    time.textContent = fmt(audio.currentTime);
  });
  audio.addEventListener('ended', () => {
    range.value = '0';
    time.textContent = fmt(audio.duration || total);
  });
  range.addEventListener('input', () => {
    if (audio.duration) audio.currentTime = (Number(range.value) / 100) * audio.duration;
  });
  wrap.append(button, range, time);
  return wrap;
}
