// textures.js — every texture in Rio, painted in code on canvases.
import * as THREE from 'three';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// soft multiplicative noise for the terrain
export function makeGroundDetailTexture() {
  const c = canvas(128, 128), g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) {
    const v = 235 + Math.floor(Math.random() * 20);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  return tex(c);
}

// asphalt with worn white dashed center line running along V
export function makeAsphaltTexture() {
  const c = canvas(128, 256), g = c.getContext('2d');
  g.fillStyle = '#3a3a3e'; g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 1400; i++) {
    const v = 46 + Math.floor(Math.random() * 26);
    g.fillStyle = `rgba(${v},${v},${v + 4},0.6)`;
    g.fillRect(Math.random() * 128, Math.random() * 256, 1.5, 1.5);
  }
  // edge lines
  g.fillStyle = 'rgba(225,225,215,0.5)';
  g.fillRect(5, 0, 2, 256); g.fillRect(121, 0, 2, 256);
  // center dashes
  g.fillStyle = 'rgba(240,240,225,0.85)';
  for (let y = 8; y < 256; y += 64) g.fillRect(61, y, 6, 30);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function makeSidewalkTexture() {
  // Ribbon UVs: U spans the 4.4m width once, V repeats every 8m of length.
  // 4 columns × 7 rows → tiles read ≈1.1 × 1.14m instead of stretched 2m slabs.
  const c = canvas(128, 128), g = c.getContext('2d');
  g.fillStyle = '#a8a49b'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 700; i++) {
    const v = 150 + Math.floor(Math.random() * 30);
    g.fillStyle = `rgba(${v},${v - 3},${v - 8},0.5)`;
    g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  g.strokeStyle = 'rgba(90,88,84,0.55)'; g.lineWidth = 2;
  for (let k = 0; k <= 4; k++) { // joints across (U)
    g.beginPath(); g.moveTo(k * 32, 0); g.lineTo(k * 32, 128); g.stroke();
  }
  for (let k = 0; k <= 7; k++) { // joints along (V) — 7 per 8m tile
    const y = (k * 128) / 7;
    g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke();
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// THE Copacabana calçadão — Burle Marx black & white portuguese-stone waves.
// Pattern tiles along V (the promenade length). Cream stone + charcoal waves.
export function makeCalcadaoTexture() {
  const W = 256, H = 512;
  const c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#efe9dc'; g.fillRect(0, 0, W, H);

  // the classic Burle Marx waves: parallel black bands scalloping ALONG the
  // promenade (V axis), undulating across it. Integer periods → seamless tile.
  g.fillStyle = '#26262a';
  const bands = 3;
  const amp = W * 0.10, thick = W * 0.14;
  for (let b = 0; b < bands; b++) {
    const uc = ((b + 0.5) / bands) * W;
    g.beginPath();
    for (let y = 0; y <= H; y += 4) {
      const x = uc + Math.sin((y / H) * Math.PI * 4) * amp;
      if (y === 0) g.moveTo(x - thick / 2, y); else g.lineTo(x - thick / 2, y);
    }
    for (let y = H; y >= 0; y -= 4) {
      const x = uc + Math.sin((y / H) * Math.PI * 4) * amp;
      g.lineTo(x + thick / 2, y);
    }
    g.closePath(); g.fill();
  }

  // portuguese-stone cobble grain: stipple both colors (single buffer read)
  const img = g.getImageData(0, 0, W, H).data;
  for (let i = 0; i < 5200; i++) {
    const x = (Math.random() * W) | 0, y = (Math.random() * H) | 0;
    const dark = img[(y * W + x) * 4] < 100;
    g.fillStyle = dark
      ? `rgba(${60 + Math.random() * 30 | 0},${60 + Math.random() * 30 | 0},${65 + Math.random() * 30 | 0},0.7)`
      : `rgba(${210 + Math.random() * 40 | 0},${205 + Math.random() * 35 | 0},${190 + Math.random() * 30 | 0},0.7)`;
    g.fillRect(x, y, 2, 2);
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// Building facades. Returns {map, emissiveMap} — emissive holds warm lit windows
// (a random subset) so setNightMode can fade the city's windows on.
// Rio's centro is a jumble of colorful mid-centuries, so each palette also gets
// its own window layout: cols + window width/height fractions (ww/wh), balcony
// probability, and an optional full-height painted accent band (band) — the
// band runs the whole V axis so it tiles cleanly up a tower and reads as a
// painted stair/service core repeating along the facade every ~24m.
const FACADE_PALETTES = [
  { wall: '#efe9da', win: '#3a4a58', trim: '#d8d0bc', cols: 8, ww: 0.60, wh: 0.58, balc: 0.30, band: null },      // 0 limestone white (classic)
  { wall: '#d8b28e', win: '#33404c', trim: '#c09a74', cols: 7, ww: 0.52, wh: 0.62, balc: 0.35, band: null },      // 1 terracotta
  { wall: '#bcd6cd', win: '#2e3c46', trim: '#8fb3a6', cols: 9, ww: 0.44, wh: 0.66, balc: 0.15, band: '#4f8d7d' }, // 2 mint deco + deep-mint core
  { wall: '#eccfc9', win: '#37414e', trim: '#d9b1a8', cols: 8, ww: 0.66, wh: 0.50, balc: 0.45, band: null },      // 3 pale rosa
  { wall: '#e6d3a0', win: '#3c4650', trim: '#cdb87f', cols: 6, ww: 0.70, wh: 0.54, balc: 0.30, band: null },      // 4 ochre cream, wide windows
  { wall: '#9fb4c7', win: '#2c3944', trim: '#8298ab', cols: 8, ww: 0.58, wh: 0.70, balc: 0.20, band: null },      // 5 bay blue
  { wall: '#f4f1e6', win: '#2f3e4a', trim: '#e0dbc9', cols: 5, ww: 0.78, wh: 0.46, balc: 0.50, band: null },      // 6 bright white, ribbon windows
  { wall: '#8fb8ae', win: '#28353d', trim: '#6c9c92', cols: 8, ww: 0.50, wh: 0.60, balc: 0.20, band: '#2f6d63' }, // 7 teal + dark teal core
  { wall: '#bdd7e6', win: '#334250', trim: '#9dbecf', cols: 9, ww: 0.46, wh: 0.72, balc: 0.25, band: null },      // 8 sky blue, tall narrow
  { wall: '#e0a284', win: '#3b3f47', trim: '#c9895f', cols: 7, ww: 0.56, wh: 0.56, balc: 0.40, band: '#b26a44' }, // 9 coral/salmon + painted core
];

export function makeFacadeTexture(variant) {
  const P = FACADE_PALETTES[variant % FACADE_PALETTES.length];
  const S = 256;
  const day = canvas(S, S), gd = day.getContext('2d');
  const nite = canvas(S, S), gn = nite.getContext('2d');

  gd.fillStyle = P.wall; gd.fillRect(0, 0, S, S);
  gn.fillStyle = '#000000'; gn.fillRect(0, 0, S, S);

  // full-height painted accent band (behind the windows) — V-seamless
  if (P.band) {
    gd.fillStyle = P.band;
    gd.fillRect(S * 0.05, 0, S * 0.15, S);
  }

  // subtle wall grime
  for (let i = 0; i < 500; i++) {
    gd.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`;
    gd.fillRect(Math.random() * S, Math.random() * S, 3, 3);
  }

  // window grid: cols × 8 cells (one row ≈ 3m in world); aspect + margins vary per palette
  const cols = P.cols || 8, rows = 8;
  const ww = P.ww || 0.6, wh = P.wh || 0.58, balc = P.balc == null ? 0.3 : P.balc;
  const cw = S / cols, ch = S / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cw + cw * (1 - ww) / 2, y = r * ch + ch * (1 - wh) * 0.45;
      const w = cw * ww, h = ch * wh;
      // frame
      gd.fillStyle = P.trim; gd.fillRect(x - 2, y - 2, w + 4, h + 4);
      // glass with sky sheen
      const sheen = 0.75 + 0.25 * Math.random();
      gd.fillStyle = P.win; gd.fillRect(x, y, w, h);
      gd.fillStyle = `rgba(180,210,230,${0.18 * sheen})`;
      gd.beginPath(); gd.moveTo(x, y + h); gd.lineTo(x + w, y); gd.lineTo(x + w, y + h * 0.45); gd.lineTo(x + w * 0.4, y + h); gd.closePath(); gd.fill();
      // mullion
      gd.fillStyle = 'rgba(20,24,28,0.5)'; gd.fillRect(x + w / 2 - 0.5, y, 1, h);
      // some balconies
      if (Math.random() < balc) {
        gd.fillStyle = P.trim; gd.fillRect(x - 3, y + h, w + 6, 3);
      }
      // lit at night? warm carioca windows, ~45%
      if (Math.random() < 0.45) {
        const warm = ['#ffd9a0', '#ffc46e', '#fff2c8', '#ffb268'][(Math.random() * 4) | 0];
        gn.fillStyle = warm; gn.fillRect(x, y, w, h);
        gn.fillStyle = 'rgba(0,0,0,0.35)'; gn.fillRect(x + w / 2 - 0.5, y, 1, h);
      }
    }
  }
  // a subtle balcony/varanda band (this row tiles vertically, so keep it quiet —
  // a bold shopfront band would repeat absurdly halfway up a tower)
  gd.fillStyle = 'rgba(0,0,0,0.10)';
  gd.fillRect(0, S - ch, S, 3);
  gd.fillStyle = P.trim;
  gd.fillRect(0, S - 4, S, 4);

  const map = tex(day), emissiveMap = tex(nite);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  return { map, emissiveMap };
}

// favela shack: painted masonry, one door, one warm window (emissive at night)
export function makeFavelaTexture() {
  const S = 128;
  const day = canvas(S, S), gd = day.getContext('2d');
  const nite = canvas(S, S), gn = nite.getContext('2d');
  gd.fillStyle = '#d9d2c4'; gd.fillRect(0, 0, S, S); // instanceColor tints this
  for (let i = 0; i < 350; i++) {
    gd.fillStyle = `rgba(70,50,40,${Math.random() * 0.09})`;
    gd.fillRect(Math.random() * S, Math.random() * S, 3, 3);
  }
  // brick patches peeking through paint
  gd.fillStyle = 'rgba(150,80,55,0.5)';
  for (let i = 0; i < 6; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    for (let r = 0; r < 3; r++) for (let cix = 0; cix < 3; cix++)
      gd.fillRect(x + cix * 9 + (r % 2) * 4, y + r * 5, 8, 4);
  }
  gn.fillStyle = '#000'; gn.fillRect(0, 0, S, S);
  // window + door
  gd.fillStyle = '#2c3138'; gd.fillRect(70, 34, 30, 26);
  gd.fillStyle = '#4a3423'; gd.fillRect(22, 58, 24, 70);
  gd.fillStyle = 'rgba(255,255,255,0.16)'; gd.fillRect(72, 36, 12, 10);
  gn.fillStyle = '#ffca7a'; gn.fillRect(71, 35, 28, 24);
  const map = tex(day), emissiveMap = tex(nite);
  return { map, emissiveMap };
}

// palm frond (alpha-tested plane)
export function makeFrondTexture() {
  const W = 128, H = 64;
  const c = canvas(W, H), g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  // central rib with leaflets
  g.strokeStyle = '#3f7a2e'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, H / 2); g.quadraticCurveTo(W * 0.6, H / 2 - 6, W, H / 2 + 10); g.stroke();
  for (let i = 0; i < 26; i++) {
    const t = i / 26;
    const x = t * W;
    const y = H / 2 - 6 * Math.sin(t * Math.PI) + t * 10;
    const len = 24 * (1 - t * 0.55) + 6;
    const g2 = 0.35 + 0.4 * Math.random();
    g.strokeStyle = `rgba(${40 + 30 * g2 | 0},${120 + 60 * g2 | 0},${40 + 20 * g2 | 0},0.95)`;
    g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 6, y - len * 0.7, x + 12, y - len); g.stroke();
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 6, y + len * 0.7, x + 12, y + len); g.stroke();
  }
  const t = tex(c);
  return t;
}

export function makeThatchTexture() {
  const c = canvas(64, 64), g = c.getContext('2d');
  g.fillStyle = '#b98d4f'; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 260; i++) {
    const v = Math.random();
    g.strokeStyle = `rgba(${120 + v * 80 | 0},${85 + v * 60 | 0},${40 + v * 30 | 0},0.8)`;
    g.lineWidth = 1.5;
    const x = Math.random() * 64, y = Math.random() * 64;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 2, y + 8); g.stroke();
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export { FACADE_PALETTES };
