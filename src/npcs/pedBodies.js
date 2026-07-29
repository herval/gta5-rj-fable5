// Shared pedestrian body assets: geometries, palettes, canvas textures.
// Everything here is created ONCE and shared by every ped instance.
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

// One geometry per body part, origin at the part's pivot (hip/shoulder/etc).
export function makePedGeometries() {
  const leg = new THREE.BoxGeometry(0.155, 0.84, 0.155); leg.translate(0, -0.42, 0);
  const arm = new THREE.BoxGeometry(0.115, 0.68, 0.115); arm.translate(0, -0.31, 0);
  const torso = new THREE.BoxGeometry(0.42, 0.56, 0.25);
  const shorts = new THREE.BoxGeometry(0.35, 0.26, 0.24);
  const head = new THREE.SphereGeometry(0.135, 10, 8);
  const hair = new THREE.SphereGeometry(0.148, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.62);
  hair.translate(0, -0.045, 0);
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

export function makeDollarTexture() {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 64;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, 64, 64);
  g.font = 'bold 52px Arial';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 8; g.strokeStyle = '#0b3d1e';
  g.strokeText('$', 32, 35);
  g.fillStyle = '#aFFFc8';
  g.fillText('$', 32, 35);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeGlowTexture() {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 64;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(140,255,170,0.9)');
  grad.addColorStop(0.4, 'rgba(80,220,120,0.35)');
  grad.addColorStop(1, 'rgba(40,180,90,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
