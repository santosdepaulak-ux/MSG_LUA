function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const words = String(text || '').split(/\s+/);
  let line = '';
  let lines = 0;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y);
      line = word;
      y += lineHeight;
      lines += 1;
      if (lines >= maxLines) return y;
    } else {
      line = test;
    }
  }
  if (line && lines < maxLines) {
    ctx.fillText(line, x, y);
    y += lineHeight;
  }
  return y;
}

function paintPaper(ctx, style, w, h) {
  if (style === 'antigo') {
    ctx.fillStyle = '#f3e2c0';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(120, 72, 28, 0.08)';
    for (let i = 0; i < 40; i += 1) ctx.fillRect((i * 97) % w, (i * 53) % h, 80, 2);
  } else if (style === 'noite') {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#14243a');
    sky.addColorStop(1, '#0b1624');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    for (let i = 0; i < 28; i += 1) ctx.fillRect((i * 73) % w, (i * 41) % h, 2, 2);
  } else if (style === 'coracoes') {
    ctx.fillStyle = '#fff5f7';
    ctx.fillRect(0, 0, w, h);
  } else if (style === 'flores') {
    ctx.fillStyle = '#f7fbf4';
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.fillStyle = '#fffaf2';
    ctx.fillRect(0, 0, w, h);
  }
}

function paintDecor(ctx, style, w, h) {
  ctx.save();
  if (style === 'coracoes') {
    ctx.fillStyle = 'rgba(214, 72, 104, 0.85)';
    [[70, 80], [w - 90, 110], [80, h - 90], [w - 80, h - 120]].forEach(([x, y]) => {
      ctx.beginPath();
      ctx.moveTo(x, y + 10);
      ctx.bezierCurveTo(x - 18, y - 8, x - 28, y + 16, x, y + 32);
      ctx.bezierCurveTo(x + 28, y + 16, x + 18, y - 8, x, y + 10);
      ctx.fill();
    });
  } else if (style === 'flores') {
    ctx.strokeStyle = '#3f8f62';
    ctx.fillStyle = '#f2b7c6';
    [[64, 70], [w - 70, 90], [78, h - 80]].forEach(([x, y]) => {
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x, y + 16);
      ctx.lineTo(x, y + 48);
      ctx.stroke();
    });
  } else if (style === 'decorada') {
    ctx.strokeStyle = '#c6a15a';
    ctx.lineWidth = 6;
    ctx.strokeRect(28, 28, w - 56, h - 56);
    ctx.lineWidth = 2;
    ctx.strokeRect(42, 42, w - 84, h - 84);
  } else if (style === 'antigo') {
    ctx.strokeStyle = 'rgba(110, 68, 28, 0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 36, w - 72, h - 72);
  } else {
    ctx.fillStyle = '#f4efe2';
    ctx.beginPath();
    ctx.arc(w - 110, 96, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#14243a';
    ctx.beginPath();
    ctx.arc(w - 96, 88, 28, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function letterFont(font, size, italic) {
  const family = font === 'maquina'
    ? '"Courier New", monospace'
    : font === 'manuscrita'
      ? 'Palatino, "Palatino Linotype", Georgia, serif'
      : 'Georgia, serif';
  const weight = font === 'manuscrita' ? 'italic ' : italic ? 'italic ' : '';
  return `${weight}${size}px ${family}`;
}

function inkColor(letter, extras) {
  if (extras && extras.ink === 'vinho') return '#7a2438';
  if (extras && extras.ink === 'azul') return '#1e3a5f';
  if (extras && extras.ink === 'dourado') return '#8a6230';
  if (extras && extras.ink === 'clara') return '#f6f1e6';
  return letter.style === 'noite' ? '#f6f1e6' : '#3a2a22';
}

function paintFrame(ctx, frame, w, h) {
  if (!frame || frame === 'estilo' || frame === 'nenhuma') return;
  ctx.save();
  ctx.strokeStyle = 'rgba(120, 84, 40, 0.55)';
  ctx.lineWidth = frame === 'dupla' ? 3 : 4;
  ctx.strokeRect(34, 34, w - 68, h - 68);
  if (frame === 'dupla') {
    ctx.lineWidth = 1.5;
    ctx.strokeRect(48, 48, w - 96, h - 96);
  }
  ctx.restore();
}

function paintSeal(ctx, seal, x, y) {
  if (!seal || seal === 'nenhum') return;
  ctx.save();
  if (seal === 'coracao') {
    ctx.fillStyle = '#c43b55';
    ctx.beginPath();
    ctx.moveTo(x, y + 8);
    ctx.bezierCurveTo(x - 16, y - 8, x - 24, y + 12, x, y + 26);
    ctx.bezierCurveTo(x + 24, y + 12, x + 16, y - 8, x, y + 8);
    ctx.fill();
  } else if (seal === 'estrela') {
    ctx.fillStyle = '#c6a15a';
    ctx.beginPath();
    for (let i = 0; i < 5; i += 1) {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
      const px = x + Math.cos(angle) * 16;
      const py = y + Math.sin(angle) * 16;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      const mid = angle + Math.PI / 5;
      ctx.lineTo(x + Math.cos(mid) * 7, y + Math.sin(mid) * 7);
    }
    ctx.closePath();
    ctx.fill();
  } else if (seal === 'lua') {
    ctx.fillStyle = '#c6a15a';
    ctx.beginPath();
    ctx.arc(x - 2, y, 15, 0.55, Math.PI * 1.55);
    ctx.arc(x + 5, y - 1, 12, Math.PI * 1.35, 0.75, true);
    ctx.closePath();
    ctx.fill();
  } else if (seal === 'flor') {
    ctx.fillStyle = '#e7a0b2';
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3f8f62';
    ctx.beginPath();
    ctx.moveTo(x, y + 12);
    ctx.lineTo(x, y + 28);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawLetterImage(letter) {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1200;
  const ctx = canvas.getContext('2d');
  const style = letter.style || 'decorada';
  const extras = letter.extras || null;
  paintPaper(ctx, style, canvas.width, canvas.height);
  if (!extras || extras.frame === 'estilo') paintDecor(ctx, style, canvas.width, canvas.height);
  else paintFrame(ctx, extras.frame, canvas.width, canvas.height);
  const ink = inkColor(letter, extras);
  const font = extras ? extras.font : 'classica';
  const align = extras && extras.align === 'centro' ? 'center' : 'left';
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.font = letterFont(font, extras ? '600 28px' : '600 28px');
  ctx.font = letterFont(font, 28);
  ctx.fillText((extras && extras.title) || letter.styleLabel || 'Carta', 450, 140);
  if (extras && extras.showDate && extras.dateLine) {
    ctx.font = letterFont(font, 20);
    const place = extras.place ? `${extras.place} · ${extras.dateLine}` : extras.dateLine;
    ctx.fillText(place, 450, 176);
  } else if (extras && extras.place) {
    ctx.font = letterFont(font, 20);
    ctx.fillText(extras.place, 450, 176);
  }
  ctx.font = letterFont(font, 40);
  const to = letter.recipient ? letter.recipient.displayName : '';
  ctx.fillText((extras && extras.greeting) || `Para ${to}`, 450, 230);
  if (extras && extras.dedication) {
    ctx.font = letterFont(font, 24, true);
    ctx.fillText(extras.dedication, 450, 274);
  }
  ctx.font = letterFont(font, 32);
  ctx.textAlign = align;
  const bodyX = align === 'center' ? 450 : 110;
  wrapText(ctx, letter.body, bodyX, extras && extras.dedication ? 340 : 320, 680, 46, 12);
  if (extras && extras.postscript) {
    ctx.textAlign = 'left';
    ctx.font = letterFont(font, 24, true);
    wrapText(ctx, `P.S. ${extras.postscript}`, 110, 980, 680, 32, 2);
  }
  if (extras) paintSeal(ctx, extras.seal, 450, 1024);
  ctx.textAlign = 'center';
  ctx.font = letterFont(font, 28, true);
  const from = letter.sender ? letter.sender.displayName : '';
  ctx.fillText((extras && extras.signature) || `Com carinho, ${from}`, 450, 1100);
  return canvas.toDataURL('image/png');
}

export async function downloadLetterImage(letter) {
  const dataUrl = drawLetterImage(letter);
  const blob = await (await fetch(dataUrl)).blob();
  const file = new File([blob], 'carta-lua.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Carta' });
      return 'shared';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'carta-lua.png';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return 'downloaded';
}

function addLetterButtons(view, letter, closeLabel, onClose, onSave) {
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'solid';
  close.textContent = closeLabel;
  close.addEventListener('click', onClose);
  view.appendChild(close);
  if (onSave) {
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'ghost';
    save.textContent = 'Salvar na galeria';
    save.addEventListener('click', () => onSave(letter));
    view.appendChild(save);
  }
}

export function showLetter(letter, { onOpen, onSave }) {
  return new Promise((resolve) => {
    const stage = document.createElement('div');
    stage.className = 'letter-stage';
    stage.innerHTML = `
      <div class="letter-glow"></div>
      <button type="button" class="letter-3d" aria-label="Abrir carta">
        <span class="letter-flap"></span>
        <span class="letter-body">
          <span class="letter-seal"></span>
          <strong>Uma carta</strong>
          <small>Toque para abrir</small>
        </span>
      </button>
    `;
    document.body.appendChild(stage);
    const button = stage.querySelector('.letter-3d');
    button.addEventListener('click', async () => {
      button.disabled = true;
      stage.classList.add('is-open');
      let opened = letter;
      try {
        opened = await onOpen(letter);
      } catch {
        opened = letter;
      }
      const image = drawLetterImage(opened);
      const view = document.createElement('div');
      view.className = 'letter-image';
      const img = document.createElement('img');
      img.alt = `Carta de ${opened.sender ? opened.sender.displayName : 'alguém'}`;
      img.src = image;
      view.appendChild(img);
      addLetterButtons(view, opened, 'Guardar carta', () => {
        stage.remove();
        resolve(opened);
      }, onSave);
      stage.appendChild(view);
    }, { once: true });
  });
}

export async function showPendingLetters(letters, onOpen, onSave) {
  for (const letter of letters) {
    await showLetter(letter, { onOpen, onSave });
  }
}

export function showSavedLetter(letter, { onSave } = {}) {
  return new Promise((resolve) => {
    const stage = document.createElement('div');
    stage.className = 'letter-stage';
    const view = document.createElement('div');
    view.className = 'letter-image';
    const img = document.createElement('img');
    img.alt = `Carta de ${letter.sender ? letter.sender.displayName : 'alguém'}`;
    img.src = drawLetterImage(letter);
    view.appendChild(img);
    addLetterButtons(view, letter, 'Fechar carta', () => {
      stage.remove();
      resolve(letter);
    }, onSave);
    stage.appendChild(view);
    document.body.appendChild(stage);
  });
}
