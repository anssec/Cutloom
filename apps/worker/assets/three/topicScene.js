import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(a, b, value) {
  const x = Math.min(1, Math.max(0, (value - a) / (b - a)));
  return x * x * (3 - 2 * x);
}

function canvasTexture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  paint(context, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function loginTexture() {
  return canvasTexture(640, 1280, (ctx, w, h) => {
    const glow = ctx.createLinearGradient(0, 0, w, h);
    glow.addColorStop(0, '#07142b');
    glow.addColorStop(0.55, '#0b1e3c');
    glow.addColorStop(1, '#1a1035');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.font = '600 26px Arial, sans-serif';
    ctx.fillText('9:41', 52, 58);
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.fillText('5G', w - 112, 58);
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    ctx.fillRect(0, 80, w, 2);

    ctx.fillStyle = 'rgba(248,113,113,.16)';
    ctx.beginPath();
    ctx.roundRect(74, 130, w - 148, 70, 34);
    ctx.fill();
    ctx.fillStyle = '#fca5a5';
    ctx.font = '700 28px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('FAKE LOGIN PAGE', w / 2, 176);

    ctx.textAlign = 'left';
    ctx.fillStyle = 'white';
    ctx.font = '800 66px Arial, sans-serif';
    ctx.fillText('Sign in', 74, 300);
    ctx.fillStyle = 'rgba(255,255,255,.58)';
    ctx.font = '400 28px Arial, sans-serif';
    ctx.fillText('Enter your account details', 74, 350);

    for (const [label, value, y] of [
      ['Email', 'you@company.com', 456],
      ['Password', '••••••••••', 632],
    ]) {
      ctx.fillStyle = 'rgba(255,255,255,.52)';
      ctx.font = '600 24px Arial, sans-serif';
      ctx.fillText(label, 74, y);
      ctx.fillStyle = 'rgba(255,255,255,.07)';
      ctx.strokeStyle = 'rgba(255,255,255,.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(70, y + 20, w - 140, 96, 20);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.82)';
      ctx.font = '500 30px Arial, sans-serif';
      ctx.fillText(value, 96, y + 80);
    }

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.roundRect(70, 846, w - 140, 98, 24);
    ctx.fill();
    ctx.fillStyle = '#041322';
    ctx.font = '800 34px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Continue', w / 2, 908);

    ctx.strokeStyle = 'rgba(248,113,113,.55)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(110, 1040);
    ctx.lineTo(w - 110, 1040);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.36)';
    ctx.font = '400 26px Arial, sans-serif';
    ctx.fillText('Login page preview', w / 2, 1094);
    ctx.textAlign = 'left';
  });
}

function passkeyTexture() {
  return canvasTexture(640, 1280, (ctx, w, h) => {
    const glow = ctx.createLinearGradient(0, 0, w, h);
    glow.addColorStop(0, '#0b0b2e');
    glow.addColorStop(0.55, '#171040');
    glow.addColorStop(1, '#071a2e');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.font = '600 26px Arial, sans-serif';
    ctx.fillText('9:41', 52, 58);

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(196,181,253,.16)';
    ctx.beginPath();
    ctx.arc(w / 2, 470, 190, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c4b5fd';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    for (let ring = 0; ring < 4; ring++) {
      ctx.beginPath();
      ctx.arc(w / 2, 470, 58 + ring * 36, Math.PI * 0.18, Math.PI * 0.82);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(w / 2, 480, 28, 0, Math.PI * 2);
    ctx.fillStyle = '#c4b5fd';
    ctx.fill();

    ctx.fillStyle = 'white';
    ctx.font = '800 64px Arial, sans-serif';
    ctx.fillText('PASSKEY', w / 2, 760);
    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ctx.font = '400 30px Arial, sans-serif';
    ctx.fillText('Verify it is you', w / 2, 820);

    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.roundRect(160, 910, w - 320, 78, 40);
    ctx.fill();
    ctx.fillStyle = '#052e16';
    ctx.font = '800 28px Arial, sans-serif';
    ctx.fillText('SECURE', w / 2, 960);
    ctx.textAlign = 'left';
  });
}

function banknoteTexture() {
  return canvasTexture(800, 400, (ctx, w, h) => {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0b6b45');
    bg.addColorStop(0.5, '#15945f');
    bg.addColorStop(1, '#0c5438');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(230,255,225,.72)';
    ctx.lineWidth = 10;
    ctx.strokeRect(22, 22, w - 44, h - 44);
    ctx.strokeStyle = 'rgba(230,255,225,.32)';
    ctx.lineWidth = 3;
    ctx.strokeRect(46, 46, w - 92, h - 92);
    ctx.fillStyle = 'rgba(230,255,225,.15)';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 118, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(230,255,225,.6)';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.fillStyle = '#effff0';
    ctx.textAlign = 'center';
    ctx.font = '800 186px Arial, sans-serif';
    ctx.fillText('₹', w / 2, h / 2 + 64);
    ctx.font = '800 78px Arial, sans-serif';
    ctx.fillText('500', 146, 126);
    ctx.fillText('500', w - 146, h - 70);
    ctx.font = '700 30px Arial, sans-serif';
    ctx.fillText('CASH RESERVE', w / 2, 70);
    ctx.textAlign = 'left';
  });
}

function iconMaterial(color, metalness = 0.65, roughness = 0.25) {
  return new THREE.MeshStandardMaterial({ color, metalness, roughness });
}

function buildPhone(screenTexture) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new RoundedBoxGeometry(1.5, 2.95, 0.24, 6, 0.23),
    new THREE.MeshStandardMaterial({ color: '#0b1220', metalness: 0.9, roughness: 0.2 }),
  );
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const screen = new THREE.Mesh(
    new RoundedBoxGeometry(1.3, 2.6, 0.035, 4, 0.11),
    new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false }),
  );
  screen.position.z = 0.128;
  group.add(screen);

  const notch = new THREE.Mesh(
    new RoundedBoxGeometry(0.58, 0.12, 0.04, 3, 0.06),
    new THREE.MeshStandardMaterial({ color: '#03050c', roughness: 0.4 }),
  );
  notch.position.set(0, 1.2, 0.15);
  group.add(notch);

  const button = new THREE.Mesh(
    new RoundedBoxGeometry(0.045, 0.42, 0.06, 2, 0.02),
    new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.8, roughness: 0.25 }),
  );
  button.position.set(0.78, 0.55, 0);
  group.add(button);
  return group;
}

function buildShield() {
  const group = new THREE.Group();

  const shieldShape = new THREE.Shape();
  shieldShape.moveTo(0, 1.55);
  shieldShape.bezierCurveTo(0.58, 1.46, 1.16, 1.26, 1.4, 1.08);
  shieldShape.lineTo(1.4, 0.08);
  shieldShape.bezierCurveTo(1.4, -0.86, 0.58, -1.42, 0, -1.76);
  shieldShape.bezierCurveTo(-0.58, -1.42, -1.4, -0.86, -1.4, 0.08);
  shieldShape.lineTo(-1.4, 1.08);
  shieldShape.bezierCurveTo(-1.16, 1.26, -0.58, 1.46, 0, 1.55);
  const bodyGeo = new THREE.ExtrudeGeometry(shieldShape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.11,
    bevelSize: 0.11,
    bevelSegments: 6,
    curveSegments: 24,
  });
  bodyGeo.center();
  const body = new THREE.Mesh(
    bodyGeo,
    new THREE.MeshStandardMaterial({ color: '#0e7490', metalness: 0.82, roughness: 0.25 }),
  );
  body.castShadow = true;
  group.add(body);

  const plateShape = new THREE.Shape();
  plateShape.moveTo(0, 1.22);
  plateShape.bezierCurveTo(0.46, 1.14, 0.92, 0.98, 1.1, 0.84);
  plateShape.lineTo(1.1, 0.08);
  plateShape.bezierCurveTo(1.1, -0.66, 0.44, -1.12, 0, -1.4);
  plateShape.bezierCurveTo(-0.44, -1.12, -1.1, -0.66, -1.1, 0.08);
  plateShape.lineTo(-1.1, 0.84);
  plateShape.bezierCurveTo(-0.92, 0.98, -0.46, 1.14, 0, 1.22);
  const plateGeo = new THREE.ExtrudeGeometry(plateShape, {
    depth: 0.05,
    bevelEnabled: false,
    curveSegments: 20,
  });
  plateGeo.center();
  const plate = new THREE.Mesh(
    plateGeo,
    new THREE.MeshStandardMaterial({ color: '#06131f', metalness: 0.55, roughness: 0.35 }),
  );
  plate.position.z = 0.21;
  group.add(plate);

  const checkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.55, 0.03, 0),
    new THREE.Vector3(-0.18, -0.33, 0),
    new THREE.Vector3(0.62, 0.6, 0),
  ]);
  const check = new THREE.Mesh(
    new THREE.TubeGeometry(checkCurve, 40, 0.115, 14, false),
    new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: '#f59e0b',
      emissiveIntensity: 0.9,
      metalness: 0.5,
      roughness: 0.25,
    }),
  );
  check.position.z = 0.3;
  group.add(check);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.52, 0.024, 14, 140),
    new THREE.MeshStandardMaterial({
      color: '#22d3ee',
      emissive: '#22d3ee',
      emissiveIntensity: 2.4,
      metalness: 0.3,
      roughness: 0.2,
    }),
  );
  halo.rotation.x = 0.26;
  halo.rotation.y = -0.28;
  group.add(halo);

  const halo2 = halo.clone();
  halo2.material = halo.material.clone();
  halo2.scale.setScalar(1.05);
  halo2.rotation.x = -0.5;
  halo2.rotation.y = 0.42;
  group.add(halo2);

  group.userData = { body, check, halo, halo2 };
  return group;
}

function buildEnvelope() {
  const group = new THREE.Group();
  const paper = new THREE.MeshStandardMaterial({ color: '#f3e2c2', roughness: 0.55, metalness: 0.04 });
  const body = new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.84, 0.12, 4, 0.06), paper);
  body.castShadow = true;
  group.add(body);

  const flapShape = new THREE.Shape();
  flapShape.moveTo(-0.61, 0.38);
  flapShape.lineTo(0.61, 0.38);
  flapShape.lineTo(0, -0.06);
  flapShape.closePath();
  const flap = new THREE.Mesh(
    new THREE.ExtrudeGeometry(flapShape, { depth: 0.018, bevelEnabled: false }),
    new THREE.MeshStandardMaterial({ color: '#d5b283', roughness: 0.58, metalness: 0.05 }),
  );
  flap.position.z = 0.068;
  group.add(flap);

  const seal = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 20, 14),
    new THREE.MeshStandardMaterial({ color: '#dc2626', emissive: '#7f1d1d', emissiveIntensity: 0.8, roughness: 0.35 }),
  );
  seal.position.set(0, -0.03, 0.12);
  group.add(seal);
  return group;
}

function buildWarning() {
  const group = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.72);
  shape.lineTo(0.78, -0.55);
  shape.lineTo(-0.78, -0.55);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.18,
    bevelEnabled: true,
    bevelSize: 0.06,
    bevelThickness: 0.05,
    bevelSegments: 3,
  });
  geo.center();
  const body = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: '#f97316',
      emissive: '#f97316',
      emissiveIntensity: 1.5,
      roughness: 0.32,
      metalness: 0.35,
    }),
  );
  body.castShadow = true;
  group.add(body);

  const mark = new THREE.Mesh(
    new RoundedBoxGeometry(0.13, 0.4, 0.06, 2, 0.03),
    new THREE.MeshStandardMaterial({ color: '#2a0b04', roughness: 0.4 }),
  );
  mark.position.set(0, 0.06, 0.16);
  group.add(mark);
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 18, 12),
    new THREE.MeshStandardMaterial({ color: '#2a0b04', roughness: 0.4 }),
  );
  dot.position.set(0, -0.3, 0.16);
  group.add(dot);
  return group;
}

function buildLock() {
  const group = new THREE.Group();
  const metallic = new THREE.MeshStandardMaterial({ color: '#8b5cf6', metalness: 0.85, roughness: 0.22 });
  const chrome = new THREE.MeshStandardMaterial({ color: '#dbeafe', metalness: 0.95, roughness: 0.18 });
  const dark = new THREE.MeshStandardMaterial({ color: '#050814', roughness: 0.32, metalness: 0.45 });

  const body = new THREE.Mesh(new RoundedBoxGeometry(1.3, 1.05, 0.55, 5, 0.22), metallic);
  body.castShadow = true;
  group.add(body);

  const shackle = new THREE.Group();
  const arch = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.115, 18, 60, Math.PI), chrome);
  arch.castShadow = true;
  shackle.add(arch);
  for (const x of [-0.44, 0.44]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.42, 18), chrome);
    leg.position.set(x, -0.21, 0);
    leg.castShadow = true;
    shackle.add(leg);
  }
  shackle.position.y = 0.74;
  group.add(shackle);

  const keyhole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 0.08, 24),
    new THREE.MeshStandardMaterial({
      color: '#0b1020',
      emissive: '#a78bfa',
      emissiveIntensity: 1.2,
      metalness: 0.2,
      roughness: 0.3,
    }),
  );
  keyhole.rotation.x = Math.PI / 2;
  keyhole.position.set(0, 0.12, 0.28);
  group.add(keyhole);
  const keySlot = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.24, 0.08, 2, 0.03), dark);
  keySlot.position.set(0, -0.02, 0.28);
  group.add(keySlot);

  group.userData = { body, shackle, keyhole, baseShackleY: 0.74 };
  return group;
}

function buildPhish(screenTexture) {
  const group = new THREE.Group();
  const phone = buildPhone(screenTexture);
  phone.position.set(-0.38, 0.18, 0);
  group.add(phone);

  const envelope = buildEnvelope();
  envelope.position.set(1.05, 0.84, 0.25);
  envelope.scale.setScalar(0.9);
  group.add(envelope);

  const warning = buildWarning();
  warning.position.set(1.0, -0.58, 0.1);
  warning.scale.setScalar(0.8);
  group.add(warning);

  const lock = buildLock();
  lock.scale.setScalar(0.45);
  lock.position.set(-1.12, 0.45, 0.4);
  group.add(lock);

  group.userData = { phone, envelope, warning, lock };
  return group;
}

function buildCash() {
  const group = new THREE.Group();
  const noteTex = banknoteTexture();
  const side = new THREE.MeshStandardMaterial({ color: '#2f6b4a', roughness: 0.55, metalness: 0.15 });
  const top = new THREE.MeshStandardMaterial({ map: noteTex, roughness: 0.5, metalness: 0.22 });
  const noteMats = [side, side, top, top, side, side];

  const stack = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const note = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.075, 1.18), noteMats);
    note.position.set((i % 2) * 0.035 - 0.017, 0.04 + i * 0.084, (i % 3) * 0.025 - 0.025);
    note.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.025;
    note.castShadow = true;
    note.receiveShadow = true;
    stack.add(note);
  }
  stack.position.y = 0.0;
  group.add(stack);

  const band = new THREE.Mesh(
    new RoundedBoxGeometry(0.24, 0.74, 1.26, 3, 0.045),
    new THREE.MeshStandardMaterial({ color: '#fbbf24', metalness: 0.68, roughness: 0.28 }),
  );
  band.position.y = 0.37;
  band.castShadow = true;
  group.add(band);

  const coins = [];
  const coinMat = new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.92, roughness: 0.2 });
  for (let i = 0; i < 7; i++) {
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.055, 36), coinMat);
    coin.castShadow = true;
    group.add(coin);
    coins.push({ mesh: coin, phase: (i / 7) * Math.PI * 2, radius: 1.15 + (i % 3) * 0.14, y: 0.45 + (i % 2) * 0.55 });
  }

  const floaters = [];
  for (let i = 0; i < 3; i++) {
    const bill = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.045, 0.56), noteMats);
    bill.castShadow = true;
    group.add(bill);
    floaters.push({ mesh: bill, phase: i * 2.1 + 0.4, radius: 0.95 + i * 0.08, y: 1.1 + i * 0.45 });
  }

  group.userData = { stack, band, coins, floaters };
  return group;
}

function buildPasskey(screenTexture) {
  const group = new THREE.Group();
  const phone = buildPhone(screenTexture);
  phone.position.set(-0.34, 0.16, 0);
  group.add(phone);

  const lock = buildLock();
  lock.scale.setScalar(0.8);
  lock.position.set(1.05, 0.25, 0.45);
  group.add(lock);

  group.userData = { phone, lock };
  return group;
}

function buildRouter() {
  const group = new THREE.Group();
  const darkMetal = new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.72, roughness: 0.28 });
  const body = new THREE.Mesh(new RoundedBoxGeometry(2.95, 0.52, 1.75, 6, 0.24), darkMetal);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const topPlate = new THREE.Mesh(
    new RoundedBoxGeometry(2.45, 0.08, 1.3, 4, 0.06),
    new THREE.MeshStandardMaterial({ color: '#1f2937', metalness: 0.55, roughness: 0.32 }),
  );
  topPlate.position.set(0, 0.28, -0.05);
  group.add(topPlate);

  const antennas = [];
  for (const x of [-1.05, 1.05]) {
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.55, 14), darkMetal);
    antenna.position.set(x, 0.85, -0.56);
    antenna.rotation.z = x < 0 ? 0.22 : -0.22;
    antenna.rotation.x = -0.12;
    antenna.castShadow = true;
    group.add(antenna);
    antennas.push({ mesh: antenna, side: x < 0 ? 1 : -1, baseZ: antenna.rotation.z });
    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 18, 12),
      new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#38bdf8', emissiveIntensity: 1.5 }),
    );
    tip.position.set(x * 1.35, 1.58, -0.7);
    group.add(tip);
  }

  const leds = [];
  const ledColors = ['#22c55e', '#f59e0b', '#38bdf8', '#22c55e'];
  for (let i = 0; i < 4; i++) {
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 16, 12),
      new THREE.MeshStandardMaterial({ color: ledColors[i], emissive: ledColors[i], emissiveIntensity: 2 }),
    );
    led.position.set(-0.66 + i * 0.44, 0.31, 0.83);
    group.add(led);
    leds.push(led);
  }

  const arcs = [];
  for (let i = 0; i < 3; i++) {
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(0.7 + i * 0.34, 0.032, 10, 72, Math.PI),
      new THREE.MeshStandardMaterial({
        color: '#22d3ee',
        emissive: '#22d3ee',
        emissiveIntensity: 2.2,
        transparent: true,
        opacity: 0.8,
        metalness: 0.3,
        roughness: 0.2,
      }),
    );
    arc.position.set(0, 0.62, 0.22);
    group.add(arc);
    arcs.push(arc);
  }

  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 20, 14),
    new THREE.MeshStandardMaterial({ color: '#22d3ee', emissive: '#22d3ee', emissiveIntensity: 2.6 }),
  );
  dot.position.set(0, 0.62, 0.23);
  group.add(dot);

  group.userData = { body, antennas, leds, arcs, dot };
  return group;
}


function screenTexture(title, subtitle, accent) {
  return canvasTexture(640, 1280, (ctx, w, h) => {
    const glow = ctx.createLinearGradient(0, 0, w, h);
    glow.addColorStop(0, '#07142b');
    glow.addColorStop(0.55, '#0b1e3c');
    glow.addColorStop(1, '#1a1035');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.font = '600 26px Arial, sans-serif';
    ctx.fillText('9:41', 52, 58);
    ctx.fillStyle = 'rgba(255,255,255,.14)';
    ctx.beginPath();
    ctx.roundRect(70, 190, w - 140, 620, 36);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = 'white';
    ctx.font = '800 96px Arial, sans-serif';
    ctx.fillText(title, w / 2, 420);
    ctx.fillStyle = 'rgba(255,255,255,.65)';
    ctx.font = '500 34px Arial, sans-serif';
    ctx.fillText(subtitle, w / 2, 510);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(160, 930, w - 320, 90, 45);
    ctx.fill();
    ctx.fillStyle = '#041018';
    ctx.font = '800 32px Arial, sans-serif';
    ctx.fillText('PROTECTED', w / 2, 988);
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.font = '400 24px Arial, sans-serif';
    ctx.fillText('3D preview', w / 2, 1120);
    ctx.textAlign = 'left';
  });
}

function buildPhoneGroup(screen) {
  const group = new THREE.Group();
  const phone = buildPhone(screen);
  phone.position.set(0, 0.12, 0);
  group.add(phone);
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.022, 14, 110),
    new THREE.MeshStandardMaterial({
      color: '#22d3ee',
      emissive: '#22d3ee',
      emissiveIntensity: 2.1,
      metalness: 0.3,
      roughness: 0.2,
    }),
  );
  halo.rotation.x = 0.25;
  group.add(halo);
  group.userData = { phone, halo };
  return group;
}

function buildLockGroup() {
  const group = new THREE.Group();
  const lock = buildLock();
  lock.scale.setScalar(1.35);
  lock.position.y = 0.05;
  group.add(lock);
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.52, 0.022, 14, 110),
    new THREE.MeshStandardMaterial({
      color: '#a78bfa',
      emissive: '#a78bfa',
      emissiveIntensity: 2.2,
      metalness: 0.3,
      roughness: 0.2,
    }),
  );
  halo.rotation.x = 0.25;
  group.add(halo);
  group.userData = { lock, halo };
  return group;
}

function buildWarningGroup() {
  const group = new THREE.Group();
  const warning = buildWarning();
  warning.position.set(-0.15, 0.15, 0);
  warning.scale.setScalar(1.3);
  group.add(warning);
  const lock = buildLock();
  lock.scale.setScalar(0.55);
  lock.position.set(1.15, 0.15, 0.35);
  group.add(lock);
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.022, 14, 110),
    new THREE.MeshStandardMaterial({
      color: '#f97316',
      emissive: '#f97316',
      emissiveIntensity: 2.1,
      metalness: 0.3,
      roughness: 0.2,
    }),
  );
  halo.rotation.x = 0.3;
  group.add(halo);
  group.userData = { warning, lock, halo };
  return group;
}

function buildAiGroup() {
  const group = new THREE.Group();
  const knot = new THREE.Mesh(
    new THREE.TorusKnotGeometry(0.72, 0.16, 200, 28),
    new THREE.MeshStandardMaterial({
      color: '#e879f9',
      metalness: 0.55,
      roughness: 0.22,
      emissive: '#a855f7',
      emissiveIntensity: 0.7,
    }),
  );
  knot.castShadow = true;
  group.add(knot);
  const palette = ['#22d3ee', '#fde68a', '#ffffff', '#fb7185'];
  const orbiters = [];
  for (let i = 0; i < 4; i++) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.12 + (i % 2) * 0.035, 24, 16),
      new THREE.MeshStandardMaterial({
        color: palette[i],
        emissive: palette[i],
        emissiveIntensity: 1.8,
        metalness: 0.25,
        roughness: 0.2,
      }),
    );
    group.add(mesh);
    orbiters.push({ mesh, phase: (i / 4) * Math.PI * 2, y: 0.35 + i * 0.22 });
  }
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.022, 14, 110),
    new THREE.MeshStandardMaterial({
      color: '#e879f9',
      emissive: '#e879f9',
      emissiveIntensity: 2.1,
      metalness: 0.3,
      roughness: 0.2,
    }),
  );
  halo.rotation.x = 0.25;
  group.add(halo);
  group.userData = { knot, orbiters, halo };
  return group;
}

function buildChatGroup() {
  const group = new THREE.Group();
  const bubbleMat = new THREE.MeshStandardMaterial({
    color: '#0ea5e9',
    metalness: 0.35,
    roughness: 0.25,
    emissive: '#0ea5e9',
    emissiveIntensity: 0.45,
  });
  const bubble = new THREE.Mesh(new RoundedBoxGeometry(2.2, 1.35, 0.6, 6, 0.34), bubbleMat);
  bubble.position.set(0, 0.28, 0);
  bubble.castShadow = true;
  group.add(bubble);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.65, 4), bubbleMat);
  tail.rotation.z = Math.PI;
  tail.rotation.y = Math.PI / 4;
  tail.position.set(-0.62, -0.68, 0);
  group.add(tail);
  const dots = [];
  for (const x of [-0.55, 0, 0.55]) {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 20, 14),
      new THREE.MeshStandardMaterial({
        color: '#ecfeff',
        emissive: '#67e8f9',
        emissiveIntensity: 1.4,
        roughness: 0.2,
      }),
    );
    dot.position.set(x, 0.3, 0.37);
    group.add(dot);
    dots.push(dot);
  }
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.5, 0.022, 14, 110),
    new THREE.MeshStandardMaterial({
      color: '#22d3ee',
      emissive: '#22d3ee',
      emissiveIntensity: 2.1,
      metalness: 0.3,
      roughness: 0.2,
    }),
  );
  halo.rotation.x = 0.28;
  group.add(halo);
  group.userData = { bubble, tail, dots, halo };
  return group;
}

function buildCalendarGroup() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new RoundedBoxGeometry(2.2, 1.95, 0.5, 6, 0.28),
    new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.55, roughness: 0.3 }),
  );
  body.castShadow = true;
  group.add(body);
  const accentMat = new THREE.MeshStandardMaterial({
    color: '#2dd4bf',
    emissive: '#2dd4bf',
    emissiveIntensity: 1.2,
    metalness: 0.3,
    roughness: 0.25,
  });
  const header = new THREE.Mesh(new RoundedBoxGeometry(2.0, 0.3, 0.08, 3, 0.06), accentMat);
  header.position.set(0, 0.68, 0.29);
  group.add(header);
  const cells = [];
  const cellWhite = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.25,
    roughness: 0.35,
    emissive: '#e2e8f0',
    emissiveIntensity: 0.16,
  });
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const cell = new THREE.Mesh(
        new RoundedBoxGeometry(0.32, 0.2, 0.06, 2, 0.04),
        row === 0 && col === 2 ? accentMat : cellWhite,
      );
      cell.position.set(-0.72 + col * 0.48, 0.28 - row * 0.38, 0.3);
      group.add(cell);
      cells.push(cell);
    }
  }
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.022, 14, 110),
    new THREE.MeshStandardMaterial({
      color: '#2dd4bf',
      emissive: '#2dd4bf',
      emissiveIntensity: 2.1,
      metalness: 0.3,
      roughness: 0.2,
    }),
  );
  halo.rotation.x = 0.25;
  group.add(halo);
  group.userData = { body, header, cells, halo };
  return group;
}

function buildBoltGroup() {
  const group = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0.35, 1.35);
  shape.lineTo(-0.75, -0.05);
  shape.lineTo(-0.15, -0.05);
  shape.lineTo(-0.35, -1.35);
  shape.lineTo(0.75, 0.05);
  shape.lineTo(0.15, 0.05);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.28,
    bevelEnabled: true,
    bevelSize: 0.06,
    bevelThickness: 0.05,
    bevelSegments: 4,
  });
  geo.center();
  const body = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: '#facc15',
      emissiveIntensity: 1.6,
      metalness: 0.45,
      roughness: 0.25,
    }),
  );
  body.castShadow = true;
  group.add(body);
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.022, 14, 110),
    new THREE.MeshStandardMaterial({
      color: '#facc15',
      emissive: '#facc15',
      emissiveIntensity: 2.1,
      metalness: 0.3,
      roughness: 0.2,
    }),
  );
  halo.rotation.x = 0.25;
  group.add(halo);
  group.userData = { body, halo };
  return group;
}

function buildPlayGroup() {
  const group = new THREE.Group();
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(1.2, 1.2, 0.25, 64),
    new THREE.MeshStandardMaterial({
      color: '#111827',
      metalness: 0.7,
      roughness: 0.24,
      emissive: '#1e3a8a',
      emissiveIntensity: 0.4,
    }),
  );
  disc.rotation.x = Math.PI / 2;
  disc.castShadow = true;
  group.add(disc);
  const shape = new THREE.Shape();
  shape.moveTo(-0.42, 0.55);
  shape.lineTo(0.58, 0);
  shape.lineTo(-0.42, -0.55);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelSize: 0.04,
    bevelThickness: 0.04,
  });
  geo.center();
  const triangle = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: '#f0f9ff',
      emissive: '#7dd3fc',
      emissiveIntensity: 1.2,
      metalness: 0.35,
      roughness: 0.2,
    }),
  );
  triangle.position.z = 0.18;
  group.add(triangle);
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.5, 0.022, 14, 110),
    new THREE.MeshStandardMaterial({
      color: '#f472b6',
      emissive: '#f472b6',
      emissiveIntensity: 2.1,
      metalness: 0.3,
      roughness: 0.2,
    }),
  );
  halo.rotation.x = 0.25;
  group.add(halo);
  group.userData = { disc, triangle, halo };
  return group;
}

function buildStarGroup() {
  const group = new THREE.Group();
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i++) {
    const radius = i % 2 === 0 ? 1.25 : 0.56;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.3,
    bevelEnabled: true,
    bevelSize: 0.07,
    bevelThickness: 0.06,
    bevelSegments: 4,
  });
  geo.center();
  const body = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#f59e0b',
      emissiveIntensity: 1.3,
      metalness: 0.45,
      roughness: 0.25,
    }),
  );
  body.castShadow = true;
  group.add(body);
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.022, 14, 110),
    new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#fbbf24',
      emissiveIntensity: 2.1,
      metalness: 0.3,
      roughness: 0.2,
    }),
  );
  halo.rotation.x = 0.25;
  group.add(halo);
  group.userData = { body, halo };
  return group;
}

function studioEnvironment() {
  const width = 256;
  const height = 128;
  const pixels = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      const warm = Math.exp(-(((u - 0.2) / 0.06) ** 4) - ((v - 0.32) / 0.12) ** 4) * 4;
      const cool = Math.exp(-(((u - 0.7) / 0.04) ** 4) - ((v - 0.38) / 0.16) ** 4) * 2.2;
      const base = 0.05 + 0.08 * Math.max(0, Math.cos(v * Math.PI));
      const i = (y * width + x) * 4;
      pixels[i] = base + warm + cool * 0.7;
      pixels[i + 1] = base + warm * 0.86 + cool * 0.85;
      pixels[i + 2] = base + warm * 0.66 + cool;
      pixels[i + 3] = 1;
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
}

function createParticles() {
  const rng = mulberry32(20261221);
  const count = 420;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = ['#22d3ee', '#a78bfa', '#fb7185', '#f59e0b', '#ffffff'];
  for (let i = 0; i < count; i++) {
    const radius = 2.2 + rng() * 7.5;
    const angle = rng() * Math.PI * 2;
    const y = -1.3 + rng() * 5.4;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(angle) * radius - 1;
    const color = new THREE.Color(palette[i % palette.length]);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size: 0.055,
    vertexColors: true,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  return new THREE.Points(geometry, material);
}

export function createScene({ data, aspect = 1080 / 1920 } = {}) {
  const chapters =
    data && Array.isArray(data.chapters) && data.chapters.length > 0
      ? data.chapters
      : [{ start: 0, end: 10, kind: 'scene', theme: 'star', accent: '#22d3ee' }];
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040611');
  scene.fog = new THREE.FogExp2('#040611', 0.04);
  scene.environment = studioEnvironment();
  scene.environmentIntensity = 0.72;

  const camera = new THREE.PerspectiveCamera(46, aspect, 0.1, 100);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.MeshStandardMaterial({ color: '#040711', roughness: 0.82, metalness: 0.18 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.78;
  ground.receiveShadow = true;
  scene.add(ground);

  const platform = new THREE.Mesh(
    new THREE.CylinderGeometry(2.75, 3.05, 0.18, 72),
    new THREE.MeshStandardMaterial({ color: '#0b1224', metalness: 0.56, roughness: 0.28 }),
  );
  platform.position.y = -1.66;
  platform.receiveShadow = true;
  scene.add(platform);

  const platformRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.62, 0.026, 14, 128),
    new THREE.MeshStandardMaterial({
      color: '#22d3ee',
      emissive: '#22d3ee',
      emissiveIntensity: 2.2,
      metalness: 0.4,
      roughness: 0.2,
    }),
  );
  platformRing.rotation.x = Math.PI / 2;
  platformRing.position.y = -1.55;
  scene.add(platformRing);

  const keyLight = new THREE.DirectionalLight('#ffe4c4', 3.2);
  keyLight.position.set(-4, 6, 4);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 25;
  keyLight.shadow.camera.left = -6;
  keyLight.shadow.camera.right = 6;
  keyLight.shadow.camera.top = 6;
  keyLight.shadow.camera.bottom = -6;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);
  keyLight.target.position.set(0, 0, 0);
  scene.add(keyLight.target);

  const rimLight = new THREE.DirectionalLight('#8bd9ff', 2.5);
  rimLight.position.set(4, 3, -5);
  scene.add(rimLight);

  const fillLight = new THREE.PointLight('#a855f7', 30, 20, 2);
  fillLight.position.set(2.5, 1.5, 4);
  scene.add(fillLight);

  scene.add(new THREE.HemisphereLight('#9bc7ff', '#02040c', 0.52));

  const builders = {
    shield: () => buildShield(),
    check: () => buildShield(),
    money: () => buildCash(),
    lock: () => buildLockGroup(),
    key: () => buildPasskey(passkeyTexture()),
    router: () => buildRouter(),
    phone: () => buildPhoneGroup(screenTexture('SECURE', 'Protected device', '#22d3ee')),
    news: () => buildPhoneGroup(screenTexture('NEWS', 'Top stories', '#38bdf8')),
    mail: () => buildPhish(loginTexture()),
    warning: () => buildWarningGroup(),
    ai: () => buildAiGroup(),
    chat: () => buildChatGroup(),
    calendar: () => buildCalendarGroup(),
    bolt: () => buildBoltGroup(),
    play: () => buildPlayGroup(),
    star: () => buildStarGroup(),
  };
  const groups = {};
  for (const chapter of chapters) {
    const theme = builders[chapter.theme] ? chapter.theme : 'star';
    if (!groups[theme]) {
      const group = builders[theme]();
      group.visible = false;
      group.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = child.castShadow ?? true;
          child.receiveShadow = child.receiveShadow ?? true;
        }
      });
      scene.add(group);
      groups[theme] = group;
    }
  }

  const particles = createParticles();
  scene.add(particles);

  function activeChapter(time) {
    for (let i = chapters.length - 1; i >= 0; i--) {
      if (time >= chapters[i].start) return i;
    }
    return 0;
  }

  function poseAt(time) {
    const chapterIndex = activeChapter(time);
    const chapter = chapters[chapterIndex];
    const theme = builders[chapter.theme] ? chapter.theme : 'star';
    const p = Math.min(1, Math.max(0, (time - chapter.start) / (chapter.end - chapter.start)));
    const dur = Math.max(0.1, chapter.end - chapter.start);

    for (const [name, group] of Object.entries(groups)) {
      group.visible = name === theme;
    }

    platformRing.material.color.set(chapter.accent || '#22d3ee');
    platformRing.material.emissive.set(chapter.accent || '#22d3ee');
    platformRing.rotation.z = time * 0.2;

    particles.rotation.y = time * 0.055;
    particles.rotation.x = Math.sin(time * 0.17) * 0.06;

    const landscape = aspect > 1;
    const heights = {
      shield: 1.22,
      check: 1.22,
      money: 1.9,
      cash: 1.9,
      lock: 1.4,
      key: 1.45,
      router: 2.05,
      phone: 1.4,
      news: 1.4,
      mail: 1.35,
      warning: 1.45,
      ai: 1.5,
      chat: 1.4,
      calendar: 1.55,
      bolt: 1.5,
      play: 1.5,
      star: 1.5,
    };
    const lookYs = {
      shield: 0.05,
      check: 0.05,
      money: 0.0,
      cash: 0.0,
      router: 0.1,
      key: 0.02,
      lock: 0.0,
      mail: 0.0,
      warning: 0.0,
      phone: 0.02,
      news: 0.02,
    };
    const direction = chapterIndex % 2 === 0 ? 1 : -1;
    const angle =
      chapter.kind === 'hook' || chapter.kind === 'cta'
        ? -0.55 * direction + 0.82 * direction * p
        : -0.45 * direction + 0.9 * direction * p;
    const baseRadius = landscape ? 5.6 : 7.2;
    const distance = baseRadius - (landscape ? 0.2 : 0.25) * p;
    const height = heights[theme] ?? 1.5;
    const lookY = lookYs[theme] ?? 0.05;
    const lookX = landscape ? -1.2 : 0;
    camera.position.set(
      Math.sin(angle) * distance + Math.sin(time * 0.35) * 0.06,
      height + Math.sin(time * 0.42) * 0.07,
      Math.cos(angle) * distance,
    );
    camera.lookAt(lookX, lookY, 0);
    camera.updateMatrixWorld();
    scene.updateMatrixWorld(true);

    const g = groups[theme];
    if (!g) return;

    if (theme === 'shield' || theme === 'check') {
      g.position.y = 0.08 + Math.sin(time * 1.25) * 0.07;
      g.rotation.y = 0.18 * Math.sin(time * 0.55) + 0.25 * (p - 0.5);
      g.rotation.x = 0.045 * Math.sin(time * 0.8);
      g.rotation.z = 0.025 * Math.sin(time * 0.9);
      g.userData.check.scale.setScalar(1 + 0.045 * Math.sin(time * 2.4));
      g.userData.halo.rotation.z = time * 0.25;
      g.userData.halo2.rotation.z = -time * 0.18;
    } else if (theme === 'mail') {
      g.position.y = 0.02;
      const phone = g.userData.phone;
      phone.position.y = 0.18 + Math.sin(time * 1.7) * 0.09;
      phone.rotation.y = 0.3 + 0.24 * Math.sin(time * 0.6) + 0.18 * p;
      phone.rotation.z = 0.035 * Math.sin(time * 1.0);
      const envelope = g.userData.envelope;
      envelope.position.set(
        Math.cos(-0.5 + time * 0.58) * 1.05 - 0.15,
        0.92 + Math.sin(time * 1.35) * 0.22,
        0.2 + Math.sin(-0.5 + time * 0.58) * 0.55,
      );
      envelope.rotation.set(0.18 * Math.sin(time * 0.9), time * 0.38, 0.1 * Math.cos(time * 1.1));
      const warning = g.userData.warning;
      warning.position.set(
        Math.cos(2.3 - time * 0.5) * 0.98 + 0.1,
        -0.46 + Math.sin(time * 1.5) * 0.18,
        0.15 + Math.sin(2.3 - time * 0.5) * 0.5,
      );
      warning.rotation.set(0.1 * Math.cos(time * 1.1), -time * 0.32, 0.12);
      const smallLock = g.userData.lock;
      smallLock.position.set(-1.12, 0.52 + Math.sin(time * 1.2) * 0.12, 0.35);
      smallLock.rotation.y = 0.35 * Math.sin(time * 0.7);
      smallLock.userData.shackle.position.y = smallLock.userData.baseShackleY;
    } else if (theme === 'cash' || theme === 'money') {
      g.position.y = 0.02;
      g.userData.stack.rotation.y = 0.22 * Math.sin(time * 0.55) + 0.3 * p;
      g.userData.stack.position.y = 0.05 + Math.sin(time * 1.4) * 0.045;
      g.userData.band.rotation.y = g.userData.stack.rotation.y;
      g.userData.band.position.y = 0.37 + Math.sin(time * 1.4) * 0.045;
      g.userData.coins.forEach((coin, index) => {
        const a = coin.phase + time * 0.72;
        coin.mesh.position.set(
          Math.cos(a) * coin.radius,
          coin.y + Math.sin(time * 1.1 + index) * 0.12,
          Math.sin(a) * coin.radius * 0.75,
        );
        coin.mesh.rotation.set(time * 0.8 + index, a * 0.5, 0.3);
      });
      g.userData.floaters.forEach((bill, index) => {
        const a = bill.phase + time * 0.48;
        bill.mesh.position.set(
          Math.cos(a) * bill.radius,
          bill.y + Math.sin(time * 1.3 + index) * 0.16,
          Math.sin(a) * bill.radius * 0.8,
        );
        bill.mesh.rotation.set(
          0.25 * Math.sin(time * 0.9 + index),
          a + 0.7,
          0.2 * Math.sin(time * 1.2 + index),
        );
      });
    } else if (theme === 'key') {
      g.position.y = 0.02;
      g.userData.phone.position.y = 0.16 + Math.sin(time * 1.55) * 0.08;
      g.userData.phone.rotation.y = 0.28 + 0.22 * Math.sin(time * 0.62) + 0.22 * p;
      g.userData.phone.rotation.z = 0.035 * Math.sin(time * 0.95);
      const bigLock = g.userData.lock;
      bigLock.position.y = 0.28 + Math.sin(time * 1.45) * 0.1;
      bigLock.rotation.y = -0.2 + 0.26 * Math.sin(time * 0.7);
      const unlock = smoothstep(0.42, 0.72, p);
      bigLock.userData.shackle.position.y = bigLock.userData.baseShackleY + 0.4 * unlock;
      bigLock.userData.shackle.rotation.y = 0.25 * unlock;
      bigLock.userData.keyhole.material.emissiveIntensity = 1.2 + 1.5 * unlock + 0.3 * Math.sin(time * 3);
    } else if (theme === 'router') {
      g.rotation.y = 0.2 * Math.sin(time * 0.45) + 0.25 * p;
      g.position.y = 0.04 + Math.sin(time * 1.3) * 0.04;
      g.userData.antennas.forEach(({ mesh, side, baseZ }) => {
        mesh.rotation.z = baseZ + side * 0.04 * Math.sin(time * 1.8);
      });
      g.userData.leds.forEach((led, index) => {
        led.material.emissiveIntensity = 1.2 + 1.2 * (0.5 + 0.5 * Math.sin(time * 4.2 + index * 1.5));
      });
      g.userData.arcs.forEach((arc, index) => {
        const cycle = (time * 0.8 + index * 0.32) % 1;
        arc.scale.setScalar(0.78 + cycle * 0.55);
        arc.material.opacity = Math.max(0, 1 - cycle) * 0.85;
      });
      g.userData.dot.material.emissiveIntensity = 2 + 0.7 * Math.sin(time * 3.2);
    } else if (theme === 'lock') {
      g.position.y = 0.12 + Math.sin(time * 1.3) * 0.08;
      g.rotation.y = 0.3 * Math.sin(time * 0.6) + 0.22 * (p - 0.5);
      g.rotation.x = 0.04 * Math.sin(time * 0.8);
      g.rotation.z = 0.03 * Math.sin(time * 0.9);
      const lock = g.userData.lock;
      const unlock = smoothstep(0.35, 0.72, p);
      lock.userData.shackle.position.y = lock.userData.baseShackleY + 0.38 * unlock;
      lock.userData.shackle.rotation.y = 0.25 * unlock;
      lock.userData.keyhole.material.emissiveIntensity = 1.3 + 1.4 * unlock + 0.3 * Math.sin(time * 3);
      g.userData.halo.rotation.z = time * 0.25;
    } else if (theme === 'warning') {
      g.position.y = 0.1 + Math.sin(time * 1.2) * 0.07;
      g.rotation.y = 0.16 * Math.sin(time * 0.6) + 0.2 * (p - 0.5);
      g.rotation.z = 0.02 * Math.sin(time * 0.9);
      g.userData.warning.rotation.y = 0.22 * Math.sin(time * 0.9);
      g.userData.warning.rotation.z = 0.08 * Math.sin(time * 1.3);
      g.userData.lock.position.y = 0.15 + Math.sin(time * 1.5) * 0.1;
      g.userData.lock.rotation.y = 0.35 * Math.sin(time * 0.7);
      g.userData.halo.rotation.z = time * 0.25;
    } else if (theme === 'phone' || theme === 'news') {
      g.position.y = 0.02;
      g.rotation.y = 0.14 * Math.sin(time * 0.5) + 0.2 * (p - 0.5);
      g.rotation.z = 0.025 * Math.sin(time * 0.8);
      g.userData.phone.position.y = 0.12 + Math.sin(time * 1.5) * 0.08;
      g.userData.phone.rotation.y = 0.25 + 0.22 * Math.sin(time * 0.6) + 0.18 * p;
      g.userData.phone.rotation.z = 0.035 * Math.sin(time * 0.95);
      g.userData.halo.rotation.z = time * 0.25;
    } else if (theme === 'ai') {
      g.position.y = 0.12 + Math.sin(time * 1.2) * 0.08;
      g.rotation.y = 0.2 * Math.sin(time * 0.55) + 0.2 * (p - 0.5);
      g.rotation.z = 0.03 * Math.sin(time * 0.9);
      g.userData.knot.rotation.x = time * 0.32;
      g.userData.knot.rotation.y = time * 0.44;
      g.userData.orbiters.forEach((orbiter, index) => {
        const a = orbiter.phase + time * 0.72;
        orbiter.mesh.position.set(
          Math.cos(a) * 1.32,
          orbiter.y + Math.sin(time * 1.4 + index) * 0.14,
          Math.sin(a) * 1.32,
        );
        orbiter.mesh.rotation.set(time * 0.7, a, 0.4);
      });
      g.userData.halo.rotation.z = time * 0.25;
    } else if (theme === 'chat') {
      g.position.y = 0.12 + Math.sin(time * 1.3) * 0.07;
      g.rotation.y = 0.16 * Math.sin(time * 0.55) + 0.18 * (p - 0.5);
      g.rotation.z = 0.025 * Math.sin(time * 0.9);
      g.userData.bubble.scale.setScalar(1 + 0.025 * Math.sin(time * 1.6));
      g.userData.dots.forEach((dot, index) => {
        dot.scale.setScalar(0.9 + 0.2 * (0.5 + 0.5 * Math.sin(time * 3.2 + index * 0.9)));
      });
      g.userData.halo.rotation.z = time * 0.25;
    } else if (theme === 'calendar') {
      g.position.y = 0.1 + Math.sin(time * 1.25) * 0.07;
      g.rotation.y = 0.18 * Math.sin(time * 0.55) + 0.18 * (p - 0.5);
      g.rotation.z = 0.02 * Math.sin(time * 0.85);
      g.userData.cells.forEach((cell, index) => {
        cell.scale.setScalar(0.92 + 0.08 * (0.5 + 0.5 * Math.sin(time * 2.2 + index * 0.5)));
      });
      g.userData.halo.rotation.z = time * 0.25;
    } else {
      g.position.y = 0.12 + Math.sin(time * 1.25) * 0.08;
      g.rotation.y = 0.18 * Math.sin(time * 0.55) + 0.2 * (p - 0.5);
      g.rotation.z = 0.025 * Math.sin(time * 0.9);
      if (g.userData.body) g.userData.body.scale.setScalar(1 + 0.04 * Math.sin(time * 2.1));
      if (g.userData.triangle) g.userData.triangle.scale.setScalar(1 + 0.07 * Math.sin(time * 2.4));
      if (g.userData.disc) g.userData.disc.rotation.z = time * 0.25;
      if (g.userData.halo) g.userData.halo.rotation.z = time * 0.25;
    }
    void dur;
  }

  return { scene, camera, poseAt, groups };
}
