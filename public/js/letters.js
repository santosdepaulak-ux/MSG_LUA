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

export function drawLetterImage(letter) {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1200;
  const ctx = canvas.getContext('2d');
  const style = letter.style || 'decorada';
  paintPaper(ctx, style, canvas.width, canvas.height);
  paintDecor(ctx, style, canvas.width, canvas.height);
  const ink = style === 'noite' ? '#f6f1e6' : '#3a2a22';
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.font = '600 28px Georgia, serif';
  ctx.fillText(letter.styleLabel || 'Carta', 450, 150);
  ctx.font = '700 42px Georgia, serif';
  const to = letter.recipient ? letter.recipient.displayName : '';
  ctx.fillText(`Para ${to}`, 450, 220);
  ctx.font = '32px Georgia, serif';
  ctx.textAlign = 'left';
  wrapText(ctx, letter.body, 110, 310, 680, 46, 14);
  ctx.textAlign = 'center';
  ctx.font = 'italic 28px Georgia, serif';
  const from = letter.sender ? letter.sender.displayName : '';
  ctx.fillText(`Com carinho, ${from}`, 450, 1080);
  return canvas.toDataURL('image/png');
}

export function showLetter(letter, { onOpen }) {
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
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'solid';
      close.textContent = 'Guardar carta';
      view.append(img, close);
      stage.appendChild(view);
      close.addEventListener('click', () => {
        stage.remove();
        resolve(opened);
      });
    }, { once: true });
  });
}

export async function showPendingLetters(letters, onOpen) {
  for (const letter of letters) {
    await showLetter(letter, { onOpen });
  }
}

export function showSavedLetter(letter) {
  return new Promise((resolve) => {
    const stage = document.createElement('div');
    stage.className = 'letter-stage';
    const view = document.createElement('div');
    view.className = 'letter-image';
    const img = document.createElement('img');
    img.alt = `Carta de ${letter.sender ? letter.sender.displayName : 'alguém'}`;
    img.src = drawLetterImage(letter);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'solid';
    close.textContent = 'Fechar carta';
    view.append(img, close);
    stage.appendChild(view);
    document.body.appendChild(stage);
    close.addEventListener('click', () => {
      stage.remove();
      resolve(letter);
    });
  });
}
