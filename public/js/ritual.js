const HEART = `
<svg viewBox="0 0 100 100" aria-hidden="true">
  <path fill="#fff" d="M50 88 C22 68 8 50 8 32 C8 18 18 10 30 10 C39 10 46 15 50 22 C54 15 61 10 70 10 C82 10 92 18 92 32 C92 50 78 68 50 88 Z"/>
</svg>`;

import { natalHeartMarkup, natalTreeMarkup } from './reveal.js';

let natalLook = false;

export function setNatalLook(enabled) {
  natalLook = Boolean(enabled);
}

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function playMoonHeart(label) {
  if (document.querySelector('.lua-mini-ritual')) return Promise.resolve();
  const stage = document.createElement('div');
  stage.className = natalLook ? 'lua-mini-ritual is-natal' : 'lua-mini-ritual';
  stage.setAttribute('aria-hidden', 'true');
  stage.innerHTML = natalLook
    ? `
    <div class="lua-mini-glow"></div>
    <div class="lua-mini-glyph">
      <div class="lua-mini-tree">${natalTreeMarkup()}</div>
      <div class="lua-mini-heart">${natalHeartMarkup()}</div>
    </div>
    ${label ? `<p>${label}</p>` : ''}
  `
    : `
    <div class="lua-mini-glow"></div>
    <div class="lua-mini-glyph">
      <div class="lua-mini-moon"></div>
      <div class="lua-mini-heart">${HEART}</div>
    </div>
    ${label ? `<p>${label}</p>` : ''}
  `;
  document.body.appendChild(stage);
  const wait = reducedMotion() ? 420 : 1450;
  return new Promise((resolve) => {
    window.setTimeout(() => {
      stage.classList.add('is-leaving');
      window.setTimeout(() => {
        stage.remove();
        resolve();
      }, reducedMotion() ? 0 : 280);
    }, wait);
  });
}
