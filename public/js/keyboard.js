const ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ç'],
  ['shift', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'back'],
  ['123', 'á', 'é', 'í', 'ó', 'ú', 'space', 'send'],
];

const NUMBERS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['-', '/', ':', ';', '(', ')', 'R$', '&', '@', '"'],
  ['abc', '.', ',', '?', '!', "'", 'back'],
  ['abc', 'space', 'send'],
];

export function createKeyboard(target, onSend) {
  const root = document.createElement('div');
  root.className = 'site-keyboard hidden';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Teclado do aplicativo');
  let shift = false;
  let numbers = false;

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

  function draw() {
    root.replaceChildren();
    const rows = numbers ? NUMBERS : ROWS;
    rows.forEach((row) => {
      const line = document.createElement('div');
      line.className = 'site-keyboard-row';
      row.forEach((key) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'site-key';
        if (key === 'shift') btn.textContent = shift ? 'ABC' : 'abc';
        else if (key === 'back') btn.textContent = '⌫';
        else if (key === 'space') btn.textContent = 'espaço';
        else if (key === 'send') btn.textContent = 'enviar';
        else if (key === '123' || key === 'abc') btn.textContent = key;
        else btn.textContent = shift && !numbers ? key.toUpperCase() : key;
        if (key === 'space' || key === 'send' || key === 'shift' || key === 'back') btn.classList.add('wide');
        btn.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          if (key === 'shift') shift = !shift;
          else if (key === '123') numbers = true;
          else if (key === 'abc') numbers = false;
          else if (key === 'back') backspace();
          else if (key === 'space') insert(' ');
          else if (key === 'send') onSend();
          else {
            insert(shift && !numbers ? key.toUpperCase() : key);
            shift = false;
          }
          draw();
        });
        line.appendChild(btn);
      });
      root.appendChild(line);
    });
  }

  function open() {
    root.classList.remove('hidden');
    target.readOnly = true;
    target.inputMode = 'none';
    draw();
  }

  function close() {
    root.classList.add('hidden');
    target.readOnly = false;
    target.inputMode = 'text';
  }

  draw();
  return { root, open, close, isOpen: () => !root.classList.contains('hidden') };
}
