const LETTERS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['shift', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'back'],
  ['123', 'space', '.', 'send'],
];

const SYMBOLS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['-', '/', ':', ';', '(', ')', '$', '&', '@', '"'],
  ['#+=', '.', ',', '?', '!', "'", 'back'],
  ['abc', 'space', '.', 'send'],
];

const MORE = [
  ['[', ']', '{', '}', '#', '%', '^', '*', '+', '='],
  ['_', '\\', '|', '~', '<', '>', '€', '£', '¥', '•'],
  ['123', '.', ',', '?', '!', "'", 'back'],
  ['abc', 'space', '.', 'send'],
];

const ACCENTS = {
  a: ['á', 'à', 'â', 'ã', 'a'],
  e: ['é', 'ê', 'e'],
  i: ['í', 'i'],
  o: ['ó', 'ô', 'õ', 'o'],
  u: ['ú', 'ü', 'u'],
  c: ['ç', 'c'],
  n: ['ñ', 'n'],
};

export function createKeyboard(target, onSend, extras = {}) {
  const root = document.createElement('div');
  root.className = 'site-keyboard hidden';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Teclado');

  let shift = false;
  let caps = false;
  let mode = 'letters';
  let lastShiftAt = 0;
  let repeatTimer = null;
  let accentBox = null;
  let ignoreKeysUntil = 0;

  function insert(text) {
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    target.value = target.value.slice(0, start) + text + target.value.slice(end);
    const caret = start + text.length;
    target.setSelectionRange(caret, caret);
    target.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function backspace() {
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    if (start !== end) {
      target.value = target.value.slice(0, start) + target.value.slice(end);
      target.setSelectionRange(start, start);
    } else if (start > 0) {
      target.value = target.value.slice(0, start - 1) + target.value.slice(start);
      target.setSelectionRange(start - 1, start - 1);
    }
    target.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function rows() {
    if (mode === 'symbols') return SYMBOLS;
    if (mode === 'more') return MORE;
    return LETTERS;
  }

  function labelFor(key) {
    if (key === 'shift') return caps || shift ? '⬆' : '⇧';
    if (key === 'back') return '⌫';
    if (key === 'space') return '';
    if (key === 'send') return '➜';
    if (key === '123' || key === 'abc' || key === '#+=' || key === '.') return key;
    if (mode === 'letters' && (shift || caps)) return key.toUpperCase();
    return key;
  }

  function refreshLabels() {
    root.querySelectorAll('[data-key]').forEach((btn) => {
      const key = btn.dataset.key;
      if (key === 'send' || key === 'space' || key === 'back') return;
      btn.textContent = labelFor(key);
      btn.classList.toggle('active', key === 'shift' && (shift || caps));
    });
  }

  function closeAccents() {
    if (accentBox) accentBox.remove();
    accentBox = null;
  }

  function showAccents(btn, key) {
    const options = ACCENTS[key];
    if (!options) return false;
    closeAccents();
    accentBox = document.createElement('div');
    accentBox.className = 'accent-pop';
    options.forEach((option) => {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.textContent = shift || caps ? option.toUpperCase() : option;
      choice.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      choice.addEventListener('pointerup', (event) => {
        event.preventDefault();
        event.stopPropagation();
        ignoreKeysUntil = Date.now() + 400;
        insert(choice.textContent);
        if (shift && !caps) shift = false;
        refreshLabels();
        closeAccents();
      });
      accentBox.appendChild(choice);
    });
    root.appendChild(accentBox);
    const rootBox = root.getBoundingClientRect();
    const keyBox = btn.getBoundingClientRect();
    accentBox.style.left = `${Math.max(6, keyBox.left - rootBox.left - 8)}px`;
    accentBox.style.top = `${keyBox.top - rootBox.top - 48}px`;
    return true;
  }

  function press(key, btn) {
    closeAccents();
    if (key === 'shift') {
      const now = Date.now();
      if (now - lastShiftAt < 320) {
        caps = !caps;
        shift = caps;
      } else if (caps) {
        caps = false;
        shift = false;
      } else {
        shift = !shift;
      }
      lastShiftAt = now;
      refreshLabels();
      return;
    }
    if (key === '123') mode = 'symbols';
    else if (key === '#+=') mode = 'more';
    else if (key === 'abc') mode = 'letters';
    else if (key === 'back') backspace();
    else if (key === 'space') insert(' ');
    else if (key === 'send') onSend();
    else if (key === '.') insert('.');
    else {
      const text = mode === 'letters' && (shift || caps) ? key.toUpperCase() : key;
      insert(text);
      if (shift && !caps) shift = false;
    }
    if (key === '123' || key === 'abc' || key === '#+=') draw();
    else refreshLabels();
  }

  function draw() {
    closeAccents();
    root.replaceChildren();
    rows().forEach((row, index) => {
      const line = document.createElement('div');
      line.className = 'site-keyboard-row';
      if (index === 1 && mode === 'letters') line.classList.add('inset');
      row.forEach((key) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'site-key';
        btn.dataset.key = key;
        btn.textContent = labelFor(key);
        if (key === 'shift' || key === 'back' || key === '123' || key === 'abc' || key === '#+=') btn.classList.add('fn');
        if (key === 'space') btn.classList.add('space');
        if (key === 'send') {
          btn.classList.add('send');
          btn.setAttribute('aria-label', 'Enviar');
        }
        if (key === 'shift' && (shift || caps)) btn.classList.add('active');
        let hold = null;
        let repeated = false;
        btn.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          repeated = false;
          if (key === 'back') {
            backspace();
            repeatTimer = setTimeout(function repeat() {
              backspace();
              repeatTimer = setTimeout(repeat, 55);
            }, 380);
            return;
          }
          if (mode === 'letters' && ACCENTS[key]) {
            hold = setTimeout(() => {
              repeated = true;
              showAccents(btn, key);
            }, 380);
          }
        });
        btn.addEventListener('pointerup', (event) => {
          event.preventDefault();
          event.stopPropagation();
          clearTimeout(hold);
          clearTimeout(repeatTimer);
          if (key === 'back' || repeated || accentBox || Date.now() < ignoreKeysUntil) return;
          press(key, btn);
        });
        btn.addEventListener('pointerleave', () => {
          clearTimeout(hold);
          clearTimeout(repeatTimer);
        });
        line.appendChild(btn);
      });
      root.appendChild(line);
    });

    const tray = document.createElement('div');
    tray.className = 'site-keyboard-tray';
    const emoji = document.createElement('button');
    emoji.type = 'button';
    emoji.className = 'tray-btn';
    emoji.setAttribute('aria-label', 'Emojis');
    emoji.textContent = '☺';
    emoji.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (extras.onEmoji) extras.onEmoji();
    });
    const mic = document.createElement('button');
    mic.type = 'button';
    mic.className = 'tray-btn';
    mic.setAttribute('aria-label', 'Gravar áudio');
    mic.textContent = '♩';
    mic.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (extras.onMic) extras.onMic();
    });
    tray.append(emoji, mic);
    root.appendChild(tray);
  }

  function open() {
    root.classList.remove('hidden');
    target.readOnly = true;
    target.inputMode = 'none';
    draw();
  }

  function close() {
    closeAccents();
    root.classList.add('hidden');
    target.readOnly = false;
    target.inputMode = 'text';
  }

  draw();
  return { root, open, close, isOpen: () => !root.classList.contains('hidden') };
}
