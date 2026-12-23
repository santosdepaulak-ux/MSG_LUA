import * as THREE from '../vendor/three.module.min.js';

const RED = 0xd12632;
const RED_DEEP = 0x9c1824;
const FUR = 0xf7f3ea;
const SKIN = 0xf6cba8;
const BLUSH = 0xf08d92;
const BEARD = 0xf8f5ef;
const BELT = 0x2a1c14;
const GOLD = 0xf0c56a;
const BOOT = 0x1c1410;
const EYE = 0x171210;

function mat(color, extras = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: extras.roughness ?? 0.58,
    metalness: extras.metalness ?? 0.03,
    emissive: extras.emissive ?? 0x000000,
    emissiveIntensity: extras.emissiveIntensity ?? 0,
  });
}

function mesh(geometry, material, position, scale) {
  const item = new THREE.Mesh(geometry, material);
  if (position) item.position.set(position[0], position[1], position[2]);
  if (scale) item.scale.set(scale[0], scale[1], scale[2]);
  return item;
}

export function createSanta() {
  const root = new THREE.Group();
  const figure = new THREE.Group();
  root.add(figure);

  const suit = mat(RED, { roughness: 0.46 });
  const suitDeep = mat(RED_DEEP, { roughness: 0.52 });
  const fur = mat(FUR, { roughness: 0.9 });
  const skin = mat(SKIN, { roughness: 0.52 });
  const beardMat = mat(BEARD, { roughness: 0.92 });
  const bootMat = mat(BOOT, { roughness: 0.38 });
  const beltMat = mat(BELT, { roughness: 0.42 });
  const gold = mat(GOLD, { roughness: 0.26, metalness: 0.78 });
  const blushMat = mat(BLUSH, { roughness: 0.66, emissive: 0xd45d66, emissiveIntensity: 0.18 });
  const eyeWhite = mat(0xfffdf8, { roughness: 0.22 });
  const eyeDark = mat(EYE, { roughness: 0.18 });
  const mouthMat = mat(0x6d2230, { roughness: 0.4 });
  const mitten = mat(0xf4efe6, { roughness: 0.78 });

  const shadow = mesh(
    new THREE.CircleGeometry(30, 28),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.3;
  shadow.scale.set(1.05, 0.48, 1);
  root.add(shadow);

  const body = new THREE.Group();
  body.position.y = 52;
  figure.add(body);

  body.add(mesh(new THREE.SphereGeometry(24, 28, 22), suit, [0, 4, 0], [0.98, 1.12, 0.86]));
  body.add(mesh(new THREE.SphereGeometry(20, 22, 16), suitDeep, [0, -10, -1], [1.05, 0.7, 0.88]));

  const hem = mesh(new THREE.TorusGeometry(22, 4.6, 10, 28), fur, [0, -20, 1]);
  hem.rotation.x = Math.PI / 2;
  body.add(hem);

  const collar = mesh(new THREE.TorusGeometry(14.5, 3.8, 10, 24), fur, [0, 24, 3]);
  collar.rotation.x = Math.PI / 2.2;
  body.add(collar);

  const belt = mesh(new THREE.CylinderGeometry(21.2, 21.2, 6.2, 28), beltMat, [0, -2, 1]);
  body.add(belt);
  const buckle = mesh(new THREE.BoxGeometry(12, 10, 3.4), gold, [0, -2, 20.5]);
  body.add(buckle);
  body.add(mesh(new THREE.BoxGeometry(5.4, 4.4, 1.4), beltMat, [0, -2, 22.2]));

  const head = new THREE.Group();
  head.position.set(0, 86, 3);
  figure.add(head);
  head.add(mesh(new THREE.SphereGeometry(22, 28, 22), skin, [0, 1, 0], [1, 1.02, 0.94]));

  const cheekL = mesh(new THREE.SphereGeometry(5, 14, 12), blushMat, [-12, -3.5, 15.5], [1, 0.7, 0.5]);
  const cheekR = cheekL.clone();
  cheekR.position.x = 12;
  head.add(cheekL, cheekR);

  function makeEye(x) {
    const eye = new THREE.Group();
    eye.position.set(x, 4.4, 17.8);
    eye.add(mesh(new THREE.SphereGeometry(4.8, 16, 12), eyeWhite, null, [1, 1.15, 0.7]));
    const pupil = mesh(new THREE.SphereGeometry(2.2, 12, 10), eyeDark, [0, -0.15, 3.15]);
    const shine = mesh(new THREE.SphereGeometry(0.8, 8, 8), eyeWhite, [0.85, 1, 4.3]);
    eye.add(pupil, shine);
    eye.userData.pupil = pupil;
    return eye;
  }
  const eyeL = makeEye(-7.6);
  const eyeR = makeEye(7.6);
  head.add(eyeL, eyeR);

  const browL = mesh(new THREE.CapsuleGeometry(1.05, 6.2, 4, 8), beardMat, [-7.6, 10.2, 18.4]);
  browL.rotation.z = Math.PI / 2.15;
  const browR = browL.clone();
  browR.position.x = 7.6;
  browR.rotation.z = -Math.PI / 2.15;
  head.add(browL, browR);

  head.add(mesh(new THREE.SphereGeometry(3.7, 14, 12), mat(0xef9d8c, { roughness: 0.48 }), [0, -0.4, 20.6], [1, 0.82, 1]));

  const mustache = new THREE.Group();
  mustache.position.set(0, -5.6, 18.2);
  const stacheL = mesh(new THREE.SphereGeometry(5.6, 14, 10), beardMat, [-5, 0.4, 0], [1.2, 0.48, 0.62]);
  const stacheR = stacheL.clone();
  stacheR.position.x = 5;
  mustache.add(stacheL, stacheR);
  head.add(mustache);

  const mouth = mesh(new THREE.SphereGeometry(3.2, 12, 10), mouthMat, [0, -8.2, 17.2], [1.2, 0.28, 0.4]);
  head.add(mouth);

  const beard = new THREE.Group();
  beard.position.set(0, -18, 7);
  beard.add(mesh(new THREE.SphereGeometry(13.5, 20, 16), beardMat, [0, -4, 4], [1.08, 1.05, 0.68]));
  beard.add(mesh(new THREE.SphereGeometry(8.2, 14, 12), beardMat, [-8.5, -1, 4.5], [0.85, 1, 0.64]));
  const beardR = mesh(new THREE.SphereGeometry(8.2, 14, 12), beardMat, [8.5, -1, 4.5], [0.85, 1, 0.64]);
  beard.add(beardR);
  beard.add(mesh(new THREE.SphereGeometry(7.2, 14, 12), beardMat, [0, -13, 5], [0.8, 1.05, 0.6]));
  head.add(beard);

  const hat = new THREE.Group();
  hat.position.set(1, 16, -1);
  head.add(hat);
  const brim = mesh(new THREE.TorusGeometry(17.6, 4.2, 10, 28), fur, [0, 1.5, 1]);
  brim.rotation.x = Math.PI / 2;
  hat.add(brim);
  const cap = mesh(new THREE.ConeGeometry(16.4, 32, 24), suit, [3, 16, -2]);
  cap.rotation.z = -0.34;
  cap.rotation.x = 0.08;
  hat.add(cap);
  const pom = mesh(new THREE.SphereGeometry(6, 16, 12), fur, [14, 29, -3]);
  hat.add(pom);

  function makeArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 22, 66, 4);
    const upper = mesh(new THREE.CapsuleGeometry(5.4, 15, 6, 12), suit, [0, -11, 0]);
    const cuff = mesh(new THREE.SphereGeometry(6.1, 12, 10), fur, [0, -21, 0.4], [1.08, 0.62, 1.08]);
    const hand = mesh(new THREE.SphereGeometry(6.2, 14, 12), mitten, [0, -27.5, 1.2], [1.05, 0.92, 0.8]);
    const thumb = mesh(new THREE.SphereGeometry(2.5, 10, 8), mitten, [side * -3.2, -25.6, 3.2]);
    shoulder.add(upper, cuff, hand, thumb);
    return shoulder;
  }
  const armL = makeArm(-1);
  const armR = makeArm(1);
  figure.add(armL, armR);

  function makeLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 9, 30, 1);
    hip.add(mesh(new THREE.CapsuleGeometry(5.6, 12, 6, 12), suitDeep, [0, -10, 0]));
    hip.add(mesh(new THREE.SphereGeometry(6.6, 14, 10), bootMat, [0.4, -20, 3.2], [1.05, 0.7, 1.28]));
    hip.add(mesh(new THREE.BoxGeometry(11, 2, 15), mat(0x0c0908, { roughness: 0.7 }), [0.4, -23.6, 3.6]));
    return hip;
  }
  const legL = makeLeg(-1);
  const legR = makeLeg(1);
  figure.add(legL, legR);

  const pose = {
    walk: 0,
    run: 0,
    climb: 0,
    shy: 0,
    laugh: 0,
    cover: 0,
    lookX: 0,
    lookY: 0,
    blush: 0.25,
    lean: 0,
    crouch: 0,
  };
  const current = { ...pose };
  let blink = 0;
  let nextBlink = 1.4;
  let hatLag = 0;

  function setPose(next) {
    Object.assign(pose, next);
  }

  function update(dt, time) {
    Object.keys(pose).forEach((key) => {
      const speed = key === 'lookX' || key === 'lookY' ? 9 : 7;
      current[key] += (pose[key] - current[key]) * Math.min(1, dt * speed);
    });

    nextBlink -= dt;
    if (nextBlink <= 0) {
      blink = 1;
      nextBlink = 1.7 + Math.random() * 2.2;
    }
    blink = Math.max(0, blink - dt * 9);

    const stride = current.run > 0.25 ? 15 : 8.5;
    const swing = Math.sin(time * stride) * (current.walk * 0.62 + current.run * 1.05);
    const climbSwing = Math.sin(time * 6.5) * current.climb;
    const cover = current.cover;
    const laugh = current.laugh;

    legL.rotation.x = swing;
    legR.rotation.x = -swing;
    legL.position.y = 30 + Math.max(0, swing) * (2 + current.run * 3);
    legR.position.y = 30 + Math.max(0, -swing) * (2 + current.run * 3);

    const restZ = 0.18;
    armL.rotation.x = (-swing * 0.75) * (1 - cover) * (1 - current.climb) + cover * -2.95 + current.climb * (-2.45 + climbSwing * 0.22) + laugh * -0.7;
    armR.rotation.x = (swing * 0.75) * (1 - cover) * (1 - current.climb) + cover * -2.85 + current.climb * (-2.2 - climbSwing * 0.22) + laugh * -0.95;
    armL.rotation.z = restZ * (1 - cover) * (1 - current.climb) + cover * 0.42 + current.climb * 1.15;
    armR.rotation.z = -restZ * (1 - cover) * (1 - current.climb) - cover * 0.28 - current.climb * 1.05;
    armL.rotation.y = cover * 0.25;
    armR.rotation.y = -cover * 0.15;
    armL.position.z = 4 + cover * 10;
    armR.position.z = 4 + cover * 10;
    armL.position.y = 66 + cover * 4;
    armR.position.y = 66 + cover * 4;

    const breath = Math.sin(time * 2.2) * 0.02;
    const bounce = Math.abs(Math.sin(time * 12)) * laugh;
    body.scale.set(1 + bounce * 0.1, 1 + breath - bounce * 0.07, 1 + bounce * 0.06);
    body.position.y = 52 + Math.abs(swing) * (current.run * 2.6 + current.walk * 1.2) + bounce * 2.2 - current.crouch * 7;

    figure.rotation.z = current.lean + Math.sin(time * 2.6) * current.shy * 0.05;
    figure.rotation.x = current.climb * 0.22 + current.run * 0.2;
    figure.rotation.y = current.run * 0.15;
    figure.position.y = -current.crouch * 5;

    head.rotation.y = current.lookX + current.shy * -0.42;
    head.rotation.x = current.lookY + laugh * Math.sin(time * 12) * 0.14 + current.shy * 0.18 + cover * 0.08;
    head.rotation.z = current.shy * 0.2 + laugh * Math.sin(time * 10) * 0.1;

    const squint = laugh * 0.45;
    const eyeOpen = Math.max(0.08, 1 - blink * 0.92 - squint);
    eyeL.scale.y = eyeOpen;
    eyeR.scale.y = cover > 0.7 ? eyeOpen * 0.15 : eyeOpen;
    eyeL.userData.pupil.position.x = current.lookX * 1.2;
    eyeR.userData.pupil.position.x = current.lookX * 1.2;
    eyeL.userData.pupil.position.y = -0.15 + current.lookY;
    eyeR.userData.pupil.position.y = -0.15 + current.lookY;

    blushMat.emissiveIntensity = 0.14 + current.blush * 0.9 + current.shy * 0.4;
    cheekL.scale.set(1 + current.blush * 0.16, 0.7 + current.blush * 0.08, 0.5);
    cheekR.scale.copy(cheekL.scale);

    mouth.scale.set(1.2 + laugh * 0.45, 0.28 + laugh * 1.15, 0.4 + laugh * 0.35);
    mouth.position.y = -8.2 - laugh * 1.1;
    mustache.position.y = -5.6 + laugh * 1.1;
    beard.position.y = -18 - laugh * 1.6;
    beard.rotation.x = laugh * Math.sin(time * 12) * 0.1;

    hatLag += ((swing * 0.1 + laugh * Math.sin(time * 12) * 0.16) - hatLag) * Math.min(1, dt * 8);
    hat.rotation.z = -0.02 + hatLag;
    hat.rotation.x = current.run * 0.1 + current.climb * 0.06;
    pom.position.y = 29 + Math.sin(time * 9) * (current.run * 1.6 + laugh * 2);

    shadow.material.opacity = 0.18 + (1 - current.run) * 0.12;
    shadow.scale.x = 1.05 + current.run * 0.2;
  }

  return { root, figure, setPose, update };
}

export function createSantaLights(scene) {
  scene.add(new THREE.HemisphereLight(0xfff4e4, 0x243838, 0.95));
  const key = new THREE.DirectionalLight(0xffe6cc, 1.45);
  key.position.set(-36, 90, 80);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xb7dcff, 0.5);
  fill.position.set(55, 24, 50);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffd2b0, 0.85);
  rim.position.set(8, 36, -70);
  scene.add(rim);
}
