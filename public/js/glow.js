function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function dismissLayer(node) {
  if (!node || !node.isConnected || node.classList.contains('is-leaving')) return;
  if (reducedMotion()) {
    node.remove();
    return;
  }
  node.classList.add('is-leaving');
  window.setTimeout(() => node.remove(), 180);
}

export function dismissLayers(selector) {
  document.querySelectorAll(selector).forEach((node) => dismissLayer(node));
}

export function playAppEnter() {
  if (reducedMotion()) return;
  document.body.classList.remove('lua-enter');
  void document.body.offsetWidth;
  document.body.classList.add('lua-enter');
}

export function playChatLeave(shell, pane) {
  if (!shell || reducedMotion()) return Promise.resolve();
  shell.classList.add('chat-leaving');
  pane?.classList.add('chat-leave');
  return new Promise((resolve) => {
    window.setTimeout(() => {
      shell.classList.remove('chat-leaving');
      pane?.classList.remove('chat-leave');
      resolve();
    }, 280);
  });
}

export function playUnlockBloom() {
  if (reducedMotion()) return;
  document.querySelector('.lua-unlock')?.remove();
  const bloom = document.createElement('div');
  bloom.className = 'lua-unlock';
  bloom.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bloom);
  window.setTimeout(() => bloom.remove(), 720);
}

export function playLockVeil() {
  if (reducedMotion()) return Promise.resolve();
  document.querySelector('.lua-lock')?.remove();
  const veil = document.createElement('div');
  veil.className = 'lua-lock';
  veil.setAttribute('aria-hidden', 'true');
  veil.innerHTML = '<div class="lua-lock-glow"></div><div class="lua-lock-mark"><i></i></div>';
  document.body.appendChild(veil);
  return new Promise((resolve) => {
    window.setTimeout(() => {
      veil.classList.add('is-leaving');
      window.setTimeout(() => {
        veil.remove();
        resolve();
      }, 240);
    }, 680);
  });
}
