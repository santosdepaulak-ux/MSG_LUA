const MARKUP = `
<svg class="santa-svg" viewBox="0 0 140 188" aria-hidden="true">
  <defs>
    <linearGradient id="santa-coat" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f25555"/>
      <stop offset="1" stop-color="#c81e32"/>
    </linearGradient>
    <linearGradient id="santa-coat-deep" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#d4283a"/>
      <stop offset="1" stop-color="#9e1528"/>
    </linearGradient>
    <linearGradient id="santa-fur" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#f3ebe1"/>
    </linearGradient>
    <linearGradient id="santa-skin" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe0c4"/>
      <stop offset="1" stop-color="#f0b892"/>
    </linearGradient>
    <linearGradient id="santa-boot" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3a2a24"/>
      <stop offset="1" stop-color="#1a1210"/>
    </linearGradient>
    <radialGradient id="santa-cheek" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#ff8f96" stop-opacity="0.95"/>
      <stop offset="1" stop-color="#ff8f96" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <ellipse class="santa-ground" cx="70" cy="180" rx="28" ry="5" fill="rgba(0,0,0,0.28)"/>
  <g class="santa-flip">
    <g class="santa-leg santa-leg-l">
      <rect x="46" y="132" width="16" height="28" rx="7" fill="url(#santa-coat-deep)"/>
      <ellipse cx="54" cy="166" rx="13" ry="8" fill="url(#santa-boot)"/>
      <ellipse cx="56" cy="163" rx="8" ry="3" fill="rgba(255,255,255,0.12)"/>
    </g>
    <g class="santa-leg santa-leg-r">
      <rect x="78" y="132" width="16" height="28" rx="7" fill="url(#santa-coat-deep)"/>
      <ellipse cx="86" cy="166" rx="13" ry="8" fill="url(#santa-boot)"/>
      <ellipse cx="88" cy="163" rx="8" ry="3" fill="rgba(255,255,255,0.12)"/>
    </g>
    <g class="santa-body">
      <path d="M38 108c2-16 14-26 32-26s30 10 32 26l4 28c1 10-8 16-18 16H52c-10 0-19-6-18-16z" fill="url(#santa-coat)"/>
      <path d="M40 112c8 8 18 12 30 12s22-4 30-12" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="3" stroke-linecap="round"/>
      <ellipse cx="70" cy="104" rx="28" ry="10" fill="url(#santa-fur)"/>
      <ellipse cx="70" cy="146" rx="34" ry="9" fill="url(#santa-fur)"/>
      <rect x="40" y="124" width="60" height="9" rx="3" fill="#2a211c"/>
      <rect x="62" y="121" width="16" height="15" rx="3" fill="#f0c45a"/>
      <rect x="66" y="125" width="8" height="7" rx="1.5" fill="#2a211c"/>
    </g>
    <g class="santa-arm santa-arm-l">
      <path d="M44 112c-10 4-16 14-14 24" fill="none" stroke="url(#santa-coat)" stroke-width="13" stroke-linecap="round"/>
      <circle cx="28" cy="136" r="8" fill="url(#santa-fur)"/>
      <ellipse cx="26" cy="140" rx="8" ry="7" fill="#fffaf4"/>
    </g>
    <g class="santa-arm santa-arm-r">
      <path d="M96 112c10 4 16 14 14 24" fill="none" stroke="url(#santa-coat)" stroke-width="13" stroke-linecap="round"/>
      <circle cx="112" cy="136" r="8" fill="url(#santa-fur)"/>
      <ellipse cx="114" cy="140" rx="8" ry="7" fill="#fffaf4"/>
    </g>
    <g class="santa-head">
      <ellipse cx="42" cy="78" rx="7" ry="9" fill="#f0b892"/>
      <ellipse cx="98" cy="78" rx="7" ry="9" fill="#f0b892"/>
      <circle cx="70" cy="74" r="30" fill="url(#santa-skin)"/>
      <ellipse class="santa-blush santa-blush-l" cx="50" cy="84" rx="8" ry="5" fill="url(#santa-cheek)"/>
      <ellipse class="santa-blush santa-blush-r" cx="90" cy="84" rx="8" ry="5" fill="url(#santa-cheek)"/>
      <g class="santa-eyes">
        <ellipse cx="58" cy="72" rx="6.2" ry="7.2" fill="#fff"/>
        <ellipse cx="82" cy="72" rx="6.2" ry="7.2" fill="#fff"/>
        <circle class="santa-pupil santa-pupil-l" cx="59" cy="73" r="3.1" fill="#2a1b16"/>
        <circle class="santa-pupil santa-pupil-r" cx="83" cy="73" r="3.1" fill="#2a1b16"/>
        <circle cx="60.4" cy="71.4" r="1.15" fill="#fff"/>
        <circle cx="84.4" cy="71.4" r="1.15" fill="#fff"/>
      </g>
      <g class="santa-laugh-eyes" opacity="0">
        <path d="M52 73c3-5 9-5 12 0" fill="none" stroke="#2a1b16" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M76 73c3-5 9-5 12 0" fill="none" stroke="#2a1b16" stroke-width="2.2" stroke-linecap="round"/>
      </g>
      <path d="M50 64c4-3 10-3 13 0" fill="none" stroke="#c98462" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M77 64c4-3 10-3 13 0" fill="none" stroke="#c98462" stroke-width="1.6" stroke-linecap="round"/>
      <ellipse cx="70" cy="80" rx="4.2" ry="3.4" fill="#ef9a86"/>
      <path class="santa-mouth" d="M62 90c4 4 12 4 16 0" fill="none" stroke="#b5525c" stroke-width="1.8" stroke-linecap="round"/>
      <ellipse class="santa-laugh-mouth" cx="70" cy="92" rx="6" ry="4.5" fill="#8d3040" opacity="0"/>
      <path d="M46 86c6 2 12 8 14 16-8-2-16-4-22-2 1-6 4-11 8-14z" fill="url(#santa-fur)"/>
      <path d="M94 86c-6 2-12 8-14 16 8-2 16-4 22-2-1-6-4-11-8-14z" fill="url(#santa-fur)"/>
      <path d="M48 96c8 10 14 16 22 18 8-2 14-8 22-18 2 12-2 24-10 30-8 4-16 4-24 0-8-6-12-18-10-30z" fill="url(#santa-fur)"/>
      <path d="M58 108c4 6 8 9 12 10 4-1 8-4 12-10" fill="none" stroke="#efe6dc" stroke-width="2" stroke-linecap="round"/>
      <g class="santa-hat">
        <path d="M42 60 C40 34 52 12 70 8 C86 4 100 14 98 28 C96 40 108 36 118 46 C130 58 132 80 120 88 C110 94 100 86 106 74 C112 62 106 50 94 46 C76 40 58 48 42 60 Z" fill="url(#santa-coat)"/>
        <path d="M58 18c8-8 22-8 30 0" fill="none" stroke="#ff9aa0" stroke-width="3" stroke-linecap="round"/>
        <path d="M108 52c8 8 10 20 6 30" fill="none" stroke="#ffb0b4" stroke-width="2.4" stroke-linecap="round" opacity="0.8"/>
        <circle cx="44" cy="56" r="8.2" fill="#fff"/>
        <circle cx="56" cy="58" r="9" fill="#fffaf6"/>
        <circle cx="70" cy="59" r="9.2" fill="#fff"/>
        <circle cx="84" cy="57" r="8.6" fill="#fffaf6"/>
        <circle cx="96" cy="54" r="7.6" fill="#fff"/>
        <g class="santa-pom">
          <circle cx="120" cy="92" r="12.5" fill="#fff"/>
          <circle cx="113" cy="86" r="6" fill="#ffffff"/>
          <circle cx="126" cy="88" r="5.2" fill="#fffaf6"/>
          <circle cx="116" cy="98" r="5.4" fill="#f7f1ea"/>
          <circle cx="125" cy="97" r="4.6" fill="#f3ebe3"/>
        </g>
      </g>
      <g class="santa-cover" opacity="0">
        <ellipse cx="54" cy="74" rx="12" ry="10" fill="#fffaf4"/>
        <ellipse cx="86" cy="74" rx="12" ry="10" fill="#fffaf4"/>
        <ellipse cx="50" cy="70" rx="4" ry="3" fill="#ffffff"/>
        <ellipse cx="82" cy="70" rx="4" ry="3" fill="#ffffff"/>
      </g>
    </g>
  </g>
</svg>
`;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function createSantaFigure() {
  const root = document.createElement('div');
  root.className = 'santa-figure';
  root.innerHTML = MARKUP;
  const svg = root.querySelector('svg');
  const flip = svg.querySelector('.santa-flip');
  const head = svg.querySelector('.santa-head');
  const hat = svg.querySelector('.santa-hat');
  const pom = svg.querySelector('.santa-pom');
  const body = svg.querySelector('.santa-body');
  const armL = svg.querySelector('.santa-arm-l');
  const armR = svg.querySelector('.santa-arm-r');
  const legL = svg.querySelector('.santa-leg-l');
  const legR = svg.querySelector('.santa-leg-r');
  const eyes = svg.querySelector('.santa-eyes');
  const laughEyes = svg.querySelector('.santa-laugh-eyes');
  const mouth = svg.querySelector('.santa-mouth');
  const laughMouth = svg.querySelector('.santa-laugh-mouth');
  const coverHands = svg.querySelector('.santa-cover');
  const blushL = svg.querySelector('.santa-blush-l');
  const blushR = svg.querySelector('.santa-blush-r');
  const pupilL = svg.querySelector('.santa-pupil-l');
  const pupilR = svg.querySelector('.santa-pupil-r');
  const ground = svg.querySelector('.santa-ground');

  const pose = {
    walk: 0, run: 0, climb: 0, shy: 0, laugh: 0, cover: 0,
    lookX: 0, lookY: 0, blush: 0.35, lean: 0, crouch: 0,
  };
  const current = { ...pose };
  let blink = 0;
  let nextBlink = 1.2;

  function setPose(next) {
    Object.assign(pose, next);
  }

  function update(dt, time) {
    Object.keys(pose).forEach((key) => {
      const speed = key === 'lookX' || key === 'lookY' ? 10 : 8;
      current[key] += (pose[key] - current[key]) * Math.min(1, dt * speed);
    });
    nextBlink -= dt;
    if (nextBlink <= 0) {
      blink = 1;
      nextBlink = 1.6 + Math.random() * 2.4;
    }
    blink = Math.max(0, blink - dt * 8);

    const stride = current.run > 0.3 ? 14 : 8;
    const swing = Math.sin(time * stride) * (current.walk * 10 + current.run * 16);
    const bounce = Math.abs(Math.sin(time * 11)) * current.laugh;
    const hop = current.climb * Math.abs(Math.sin(time * 7)) * 3;
    const crouch = current.crouch * 8;

    legL.setAttribute('transform', `rotate(${swing} 54 136) translate(0 ${Math.max(0, -swing) * 0.15})`);
    legR.setAttribute('transform', `rotate(${-swing} 86 136) translate(0 ${Math.max(0, swing) * 0.15})`);

    const covering = current.cover;
    const armLift = covering * 78 + current.climb * 48 + current.laugh * 18;
    armL.setAttribute('transform', `rotate(${-swing * 0.45 - armLift} 42 114)`);
    armR.setAttribute('transform', `rotate(${swing * 0.45 + armLift} 98 114)`);

    const lean = current.lean * 12 + current.run * 8 + current.shy * -4;
    flip.setAttribute('transform', `translate(70 168) rotate(${lean}) translate(-70 -168) translate(0 ${crouch - bounce * 3 - hop})`);
    body.setAttribute('transform', `translate(70 120) scale(${1 + bounce * 0.04} ${1 - bounce * 0.03 + Math.sin(time * 2.2) * 0.012}) translate(-70 -120)`);

    const lookX = current.lookX * 2.2 + current.shy * -1.6;
    const lookY = current.lookY * 1.6 + current.shy * 1.2;
    head.setAttribute('transform', `rotate(${current.shy * 8 + current.laugh * Math.sin(time * 10) * 4} 70 78) translate(${lookX * 0.4} ${lookY * 0.3})`);
    hat.setAttribute('transform', `rotate(${Math.sin(time * 8) * (current.run * 4 + current.laugh * 5)} 70 56)`);
    const pomBob = Math.sin(time * 9) * (1.2 + current.run * 1.6 + current.laugh * 2.2);
    pom.setAttribute('transform', `translate(0 ${pomBob})`);

    const eyeOpen = clamp(1 - blink * 0.92 - current.laugh * 0.85, 0.08, 1);
    eyes.setAttribute('opacity', current.laugh > 0.45 ? '0' : '1');
    eyes.setAttribute('transform', `translate(70 72) scale(1 ${eyeOpen}) translate(-70 -72)`);
    laughEyes.setAttribute('opacity', current.laugh > 0.45 ? '1' : '0');
    pupilL.setAttribute('cx', String(59 + lookX));
    pupilR.setAttribute('cx', String(83 + lookX));
    pupilL.setAttribute('cy', String(73 + lookY));
    pupilR.setAttribute('cy', String(73 + lookY));

    mouth.setAttribute('opacity', current.laugh > 0.4 ? '0' : '1');
    laughMouth.setAttribute('opacity', current.laugh > 0.4 ? '1' : '0');
    coverHands.setAttribute('opacity', String(clamp(covering, 0, 1)));
    const blush = 0.35 + current.blush * 0.5 + current.shy * 0.25;
    blushL.setAttribute('opacity', String(clamp(blush, 0, 1)));
    blushR.setAttribute('opacity', String(clamp(blush, 0, 1)));
    ground.setAttribute('opacity', String(0.7 - current.run * 0.25));
    root.dataset.pose = covering > 0.5 ? 'cover' : current.laugh > 0.5 ? 'laugh' : current.shy > 0.5 ? 'shy' : 'idle';
  }

  return { root, setPose, update };
}
