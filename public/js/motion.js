function reduced() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function playBubbleMotion(node, kind) {
  if (!node || typeof node.animate !== 'function') return;
  try {
    node.getAnimations().forEach((anim) => anim.cancel());
  } catch {
    // Alguns navegadores antigos não listam animações do elemento.
  }
  const mine = kind === 'out' || kind === 'sticker-out';
  const sticker = kind === 'sticker' || kind === 'sticker-out';
  const duration = reduced() ? 180 : sticker ? 560 : 460;
  const fromX = mine ? 42 : -42;
  const keyframes = reduced()
    ? [
      { opacity: 0.2, transform: 'translateY(8px)' },
      { opacity: 1, transform: 'none' },
    ]
    : sticker
      ? [
        { opacity: 0, transform: `translate(${fromX}px, 18px) scale(0.45) rotate(${mine ? 8 : -8}deg)` },
        { opacity: 1, transform: 'translate(0, -4px) scale(1.08) rotate(0deg)', offset: 0.72 },
        { opacity: 1, transform: 'none' },
      ]
      : [
        { opacity: 0, transform: `translate(${fromX}px, 22px) scale(0.86)` },
        { opacity: 1, transform: 'translate(0, -3px) scale(1.03)', offset: 0.7 },
        { opacity: 1, transform: 'none' },
      ];
  node.animate(keyframes, {
    duration,
    easing: 'cubic-bezier(0.18, 0.9, 0.22, 1)',
    fill: 'both',
  });
}

export function staggerOpen(container) {
  if (!container) return;
  const bubbles = [...container.querySelectorAll('.bubble')].slice(-12);
  bubbles.forEach((node, index) => {
    if (typeof node.animate !== 'function') return;
    const delay = reduced() ? 0 : index * 38;
    node.animate(
      [
        { opacity: 0, transform: 'translateY(16px) scale(0.97)' },
        { opacity: 1, transform: 'none' },
      ],
      {
        duration: reduced() ? 140 : 380,
        delay,
        easing: 'cubic-bezier(0.2, 0.85, 0.2, 1)',
        fill: 'both',
      }
    );
  });
}

export function flySendPlane(fromBtn, toNode) {
  if (!fromBtn || reduced()) return;
  const ghost = document.createElement('div');
  ghost.className = 'send-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.innerHTML = fromBtn.innerHTML;
  document.body.appendChild(ghost);
  const start = fromBtn.getBoundingClientRect();
  const end = toNode ? toNode.getBoundingClientRect() : start;
  ghost.style.width = '52px';
  ghost.style.height = '52px';
  const anim = ghost.animate(
    [
      {
        transform: `translate(${start.left - 6}px, ${start.top - 6}px) scale(1) rotate(0deg)`,
        opacity: 1,
      },
      {
        transform: `translate(${(start.left + end.left) / 2}px, ${Math.min(start.top, end.top) - 48}px) scale(1.15) rotate(-12deg)`,
        opacity: 1,
        offset: 0.45,
      },
      {
        transform: `translate(${Math.max(12, end.right - 42)}px, ${end.top + 4}px) scale(0.4) rotate(-22deg)`,
        opacity: 0,
      },
    ],
    { duration: 620, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' }
  );
  anim.onfinish = () => ghost.remove();
  setTimeout(() => ghost.remove(), 700);
}

export function pulseNode(node) {
  if (!node || typeof node.animate !== 'function' || reduced()) return;
  node.animate(
    [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: 'scale(1.015)', filter: 'brightness(1.12)' },
      { transform: 'scale(1)', filter: 'brightness(1)' },
    ],
    { duration: 420, easing: 'ease-out' }
  );
}

export function popTicks(node) {
  if (!node || typeof node.animate !== 'function' || reduced()) return;
  node.animate(
    [
      { transform: 'scale(0.6)', opacity: 0.3 },
      { transform: 'scale(1.25)', opacity: 1 },
      { transform: 'scale(1)', opacity: 1 },
    ],
    { duration: 280, easing: 'ease-out' }
  );
}
