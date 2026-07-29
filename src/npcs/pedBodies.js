// Shared pedestrian body assets: geometries, palettes, canvas textures.
// Everything here is created ONCE and shared by every ped instance.
//
// Beauty-pass notes: every part is a smooth-shaded rounded solid (lathe capsules
// with taper, sloped-shoulder torso, ellipsoid head with a nose, mitt hands,
// shoe wedges, hair with occipital volume) and carries a baked vertex-color AO
// channel (grayscale, multiplied with per-instance color by vertexColors:true).
// Pivots are IDENTICAL to the old box bodies: limbs hang from y=0 (hip/shoulder),
// torso/shorts/head/hair are centered on their PART offsets in PedCrowd.
import * as THREE from 'three';

const C = (hex) => new THREE.Color(hex);

// Rio skin-tone diversity
export const SKIN = ['#8d5524', '#a5673f', '#c68642', '#e0ac69', '#f1c27d', '#ffdbac', '#5c3a21', '#6f4e37'].map(C);
export const HAIR = ['#141414', '#241a10', '#3a2716', '#0c0c0c', '#5a3d24', '#8a8a8a', '#2c2c2c'].map(C);
// casual / downtown tops
export const TOPS = ['#f5f5f5', '#ffd94d', '#5aa9ff', '#ff6f61', '#33c46e', '#f08a3c', '#b8b8b8',
  '#8e6fff', '#1fc6b2', '#ff8fb1', '#d9e650', '#4a6b8a'].map(C);
// football kit base colors (rendered on the hooped/striped torso variant)
export const KITS = ['#d81f26', '#d81f26', '#7a1f3d', '#ececec', '#2e2e2e', '#1c8a4c'].map(C); // fla x2, flu, vasco, bota, verdão visitante
export const BRASIL = C('#ffdc26');
export const BOTTOMS = ['#2c3e50', '#4a4a4a', '#8d7452', '#27496b', '#6b3131', '#3a5f8a', '#5d5d70', '#7c6a4c'].map(C);
// bright beach swimwear
export const SWIM = ['#ff5722', '#03a9f4', '#ffd600', '#1de9b6', '#e91e63', '#7c4dff', '#c6ff00', '#ff8a65'].map(C);

export const COP_TOP = C('#22346b');
export const COP_BOTTOM = C('#161f3d');
export const COP_CAP = C('#101a36');

function pick(arr, rng) { return arr[(rng() * arr.length) | 0]; }

// outfit = which shared color goes on which instanced body part
export function pickOutfit(isBeach, rng) {
  const skin = pick(SKIN, rng);
  const hair = pick(HAIR, rng);
  if (isBeach) {
    const swim = pick(SWIM, rng);
    if (rng() < 0.5) {
      // shirtless / sunga
      return { skin, hair, top: skin, bottom: swim, striped: false, skinArms: true, skinLegs: true };
    }
    // bikini top / bright tank
    return { skin, hair, top: pick(SWIM, rng), bottom: swim, striped: false, skinArms: true, skinLegs: true };
  }
  // downtown: some football shirts (hooped torso), some canary Brasil, rest casual/office
  const r = rng();
  if (r < 0.16) {
    return { skin, hair, top: pick(KITS, rng), bottom: pick(BOTTOMS, rng), striped: true, skinArms: true, skinLegs: rng() < 0.5 };
  }
  if (r < 0.24) {
    return { skin, hair, top: BRASIL, bottom: pick(BOTTOMS, rng), striped: false, skinArms: true, skinLegs: rng() < 0.4 };
  }
  const longSleeve = rng() < 0.35; // office-ish
  return {
    skin, hair,
    top: pick(TOPS, rng),
    bottom: pick(BOTTOMS, rng),
    striped: false,
    skinArms: !longSleeve,
    skinLegs: !longSleeve && rng() < 0.35,
  };
}

export function copOutfit() {
  return { skin: pick(SKIN, Math.random), hair: COP_CAP, top: COP_TOP, bottom: COP_BOTTOM, striped: false, skinArms: false, skinLegs: false };
}

// ---------------------------------------------------------------------------
// geometry helpers
// ---------------------------------------------------------------------------
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);

// merge indexed BufferGeometries that all carry position/normal/uv
function mergeGeos(list) {
  let vc = 0, ic = 0;
  for (const g of list) { vc += g.attributes.position.count; ic += g.index.count; }
  const pos = new Float32Array(vc * 3);
  const nor = new Float32Array(vc * 3);
  const uv = new Float32Array(vc * 2);
  const idx = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
  let vo = 0, io = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    uv.set(g.attributes.uv.array, vo * 2);
    const gi = g.index.array;
    for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo;
    io += gi.length;
    vo += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// park every UV of a sub-geometry on one texel (used to keep the nose off the
// face texture's eye dots, and coin sides on plain gold)
function pinUV(geo, u, v) {
  const a = geo.attributes.uv;
  for (let i = 0; i < a.count; i++) a.setXY(i, u, v);
}

// LatheGeometry leaves degenerate normals on pole vertices (profile points at
// x=0) — replace them with straight up/down so lighting never sees a zero vector
function fixPoleNormals(geo) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  geo.computeBoundingBox();
  const midY = (geo.boundingBox.min.y + geo.boundingBox.max.y) * 0.5;
  for (let i = 0; i < nor.count; i++) {
    const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
    const l2 = nx * nx + ny * ny + nz * nz;
    if (!(l2 > 0.8) || !Number.isFinite(l2)) {
      nor.setXYZ(i, 0, pos.getY(i) > midY ? 1 : -1, 0);
    }
  }
  return geo;
}

// rounded limb: hemispherical both ends, tapered shaft with a subtle mid bulge
// (calf/forearm), smooth lathe normals. Pivot at y=0 (the joint), extends down
// to y=-len. The mid vertex also anchors the AO gradient at full brightness.
function taperedCapsule(rTop, rBot, len, radialSegs, capSegs) {
  const pts = [];
  const cB = -(len - rBot);
  for (let i = 0; i <= capSegs; i++) {
    const a = -Math.PI / 2 + (i / capSegs) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.cos(a) * rBot, cB + Math.sin(a) * rBot));
  }
  const t = 0.6; // mid point 60% up the shaft
  pts.push(new THREE.Vector2((rBot + (rTop - rBot) * t) * 1.06, cB + (-rTop - cB) * t));
  const cT = -rTop;
  for (let i = 1; i <= capSegs; i++) {
    const a = (i / capSegs) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.cos(a) * rTop, cT + Math.sin(a) * rTop));
  }
  return fixPoleNormals(new THREE.LatheGeometry(pts, radialSegs));
}

function lathe(profile, radialSegs) {
  return fixPoleNormals(new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(p[0], p[1])), radialSegs));
}

// bake a grayscale AO term into a color attribute: fn(x,y,z) → 0..1 multiplier
function bakeAO(geo, fn) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = fn(pos.getX(i), pos.getY(i), pos.getZ(i));
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// One geometry per body part, origin at the part's pivot (hip/shoulder/etc).
export function makePedGeometries() {
  // --- leg: tapered capsule thigh→ankle + rounded shoe wedge (toe points +z)
  const legCore = taperedCapsule(0.085, 0.056, 0.78, 8, 3);
  const shoe = new THREE.SphereGeometry(0.062, 7, 4);
  shoe.scale(0.85, 0.55, 1.5);
  shoe.translate(0, -0.795, 0.048);
  const leg = bakeAO(mergeGeos([legCore, shoe]), (x, y, z) => {
    let v = 1 - 0.35 * clamp01((y + 0.16) / 0.16);            // hip joint shadow
    if (y < -0.70) v *= 1 - 0.45 * clamp01((-0.70 - y) / 0.09); // dark shoe + ground contact
    return v;
  });

  // --- arm: tapered capsule shoulder→wrist + mitt hand (shoulder ball is wide
  // enough to tuck against the torso's sloped shoulder — no daylight gap)
  const armCore = taperedCapsule(0.070, 0.045, 0.60, 7, 3);
  const mitt = new THREE.SphereGeometry(0.052, 6, 4);
  mitt.scale(0.92, 1.08, 0.78);
  mitt.translate(0, -0.635, 0.012);
  const arm = bakeAO(mergeGeos([armCore, mitt]), (x, y, z) => {
    let v = 1 - 0.34 * clamp01((y + 0.18) / 0.18);            // armpit / shoulder crease
    if (y < -0.56) v *= 1 - 0.12 * clamp01((-0.56 - y) / 0.1); // hand tone break
    return v;
  });

  // --- torso: lathe with waist, chest, sloped shoulders and a neck stub,
  // squashed to an elliptical cross-section. Local y spans -0.30 .. 0.335.
  const torso = lathe([
    [0, -0.30], [0.125, -0.288], [0.183, -0.225], [0.196, -0.10],
    [0.205, 0.05], [0.21, 0.16], [0.196, 0.235], [0.122, 0.298],
    [0.056, 0.322], [0, 0.335],
  ], 11);
  torso.scale(1, 1, 0.62);
  bakeAO(torso, (x, y, z) => {
    let v = 0.74 + 0.26 * clamp01((y + 0.30) / 0.34);          // hip shadow under the shirt
    if (y > 0.25) v *= 1 - 0.16 * clamp01((y - 0.25) / 0.085); // under-chin neck shadow
    return v;
  });

  // --- shorts / hips: rounded pelvis block the legs disappear into
  const shorts = lathe([
    [0, -0.15], [0.115, -0.138], [0.178, -0.06], [0.188, 0.02],
    [0.172, 0.10], [0.10, 0.145], [0, 0.152],
  ], 9);
  shorts.scale(1, 1, 0.68);
  bakeAO(shorts, (x, y, z) => 0.68 + 0.30 * clamp01((y + 0.15) / 0.21));

  // --- head: ellipsoid skull + tiny nose bump (nose UVs parked on plain skin
  // so it never samples the face texture's eye dots)
  const skull = new THREE.SphereGeometry(0.135, 11, 8);
  skull.scale(0.95, 1.06, 1.0);
  const nose = new THREE.SphereGeometry(0.026, 5, 3);
  nose.scale(0.85, 1.1, 1.0);
  nose.translate(0, -0.033, 0.124);
  pinUV(nose, 0.75, 0.5);
  const head = bakeAO(mergeGeos([skull, nose]), (x, y, z) =>
    0.78 + 0.22 * clamp01((y + 0.10) / 0.12));                 // jaw/neck occlusion

  // --- hair: smooth cap to the equator (front hairline sits at brow level so
  // the eyes stay visible) + occipital volume covering the nape (cop cap too)
  const cap = new THREE.SphereGeometry(0.150, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.5);
  cap.scale(0.98, 1.02, 1.02);
  cap.translate(0, -0.045, 0);
  const nape = new THREE.SphereGeometry(0.075, 7, 4);
  nape.scale(1.45, 0.75, 0.95);
  nape.translate(0, -0.115, -0.07);
  const hair = bakeAO(mergeGeos([cap, nape]), (x, y, z) =>
    0.72 + 0.28 * clamp01((y + 0.12) / 0.20));                 // dark under the rim

  return { leg, arm, torso, shorts, head, hair };
}

// horizontal hoops texture — multiplied by per-instance color, so a red instance
// becomes red/dark-red hoops (Flamengo!), white becomes white/charcoal (Vasco).
export function makeStripeTexture() {
  const cv = document.createElement('canvas');
  cv.width = 8; cv.height = 64;
  const g = cv.getContext('2d');
  for (let i = 0; i < 8; i++) {
    g.fillStyle = (i % 2 === 0) ? '#ffffff' : '#2a2a2a';
    g.fillRect(0, i * 8, 8, 8);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  return tex;
}

// face texture, multiplied by per-instance skin color: two dark eyes and a faint
// mouth on white. Sphere UV puts local +z (the ped's facing direction) at u=0.25;
// canvas row y/H equals the polar angle fraction, so 0.5 = eye-level equator.
export function makeFaceTexture() {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  // eyes just below the equator — beneath the hairline, above the nose
  const eyeY = 0.545 * 128;
  for (const s of [-1, 1]) {
    const ex = (0.25 + s * 0.037) * 128;
    g.fillStyle = '#241a14';
    g.beginPath();
    g.ellipse(ex, eyeY, 3.2, 4.2, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)'; // glint
    g.beginPath();
    g.arc(ex - 1, eyeY - 1.4, 1.05, 0, Math.PI * 2);
    g.fill();
  }
  // faint mouth
  g.fillStyle = 'rgba(90,40,30,0.4)';
  g.beginPath();
  g.ellipse(0.25 * 128, 0.645 * 128, 4.6, 1.5, 0, 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// gold coin face: radial gold sheen, embossed rim ring, dark '$'. The cylinder
// caps map the inscribed disc; side UVs get pinned to a corner (plain gold).
export function makeCoinTexture() {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 64;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(24, 22, 4, 32, 32, 40);
  grad.addColorStop(0, '#ffe9a3');
  grad.addColorStop(0.55, '#f2c14e');
  grad.addColorStop(1, '#b07d1e');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  // rim ring
  g.strokeStyle = 'rgba(120,80,15,0.9)';
  g.lineWidth = 3;
  g.beginPath(); g.arc(32, 32, 29, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(255,240,190,0.8)';
  g.lineWidth = 1.5;
  g.beginPath(); g.arc(32, 32, 26.5, 0, Math.PI * 2); g.stroke();
  // the $
  g.font = 'bold 34px Arial';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#6b4a10';
  g.fillText('$', 32, 34);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// standing coin, faces on ±z so a rotation.y spin flashes them at the camera
export function makeCoinGeometry() {
  const geo = new THREE.CylinderGeometry(0.21, 0.21, 0.05, 18, 1);
  // side vertices (|ny| small pre-rotation) → plain-gold corner texel
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < nor.count; i++) {
    if (Math.abs(nor.getY(i)) < 0.5) uv.setXY(i, 0.04, 0.04);
  }
  geo.rotateX(Math.PI / 2);
  return geo;
}

export function makeGlowTexture() {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 64;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,224,130,0.9)');
  grad.addColorStop(0.4, 'rgba(255,190,70,0.35)');
  grad.addColorStop(1, 'rgba(230,150,40,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
