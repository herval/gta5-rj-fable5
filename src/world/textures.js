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
  t.anisotropy = 16; // driver clamps to hardware max — crisp at grazing angles
  return t;
}

// soft multiplicative noise for the terrain — two scales of mottle so big
// ground planes read as earth, not as a repeated speckle stamp
export function makeGroundDetailTexture() {
  const S = 256;
  const c = canvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 260; i++) { // broad soft patches
    const v = 228 + Math.floor(Math.random() * 22);
    g.fillStyle = `rgba(${v},${v - 2},${v - 5},0.28)`;
    g.fillRect(Math.random() * S, Math.random() * S, 14 + Math.random() * 30, 10 + Math.random() * 26);
  }
  for (let i = 0; i < 2600; i++) { // fine grain
    const v = 232 + Math.floor(Math.random() * 23);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(Math.random() * S, Math.random() * S, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  return tex(c);
}

// asphalt with worn white dashed center line running along V, tire-polished
// wheel tracks in each travel lane, tar patches and meandering cracks
export function makeAsphaltTexture() {
  const W = 512, H = 1024; // 36px/m over the 14×36m ribbon tile — crisp markings
  const c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#3a3a3e'; g.fillRect(0, 0, W, H);
  // macro tone patches — repaved sections, oil sheen
  for (let i = 0; i < 14; i++) {
    g.fillStyle = Math.random() < 0.5
      ? `rgba(20,20,25,${0.05 + Math.random() * 0.08})`
      : `rgba(112,112,118,${0.04 + Math.random() * 0.05})`;
    g.fillRect(Math.random() * W - 40, Math.random() * H - 60, 80 + Math.random() * 180, 100 + Math.random() * 260);
  }
  // grain
  for (let i = 0; i < 9000; i++) {
    const v = 46 + Math.floor(Math.random() * 26);
    g.fillStyle = `rgba(${v},${v},${v + 4},0.55)`;
    g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
  // tire-darkened wheel tracks: two per travel lane (lanes at u≈0.28 / 0.72)
  for (const lane of [0.28, 0.72]) {
    for (const off of [-0.062, 0.062]) {
      const x = (lane + off) * W;
      for (let k = 0; k < 3; k++) { // soft edges via stacked translucent bands
        const w = 16 + k * 12;
        g.fillStyle = `rgba(18,18,22,${0.10 - k * 0.03})`;
        g.fillRect(x - w / 2, 0, w, H);
      }
    }
  }
  // cracks
  g.strokeStyle = 'rgba(22,22,26,0.5)'; g.lineWidth = 2.6;
  for (let i = 0; i < 7; i++) {
    let x = Math.random() * W, y = Math.random() * H;
    g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 6; s++) {
      x += (Math.random() - 0.5) * 52; y += 20 + Math.random() * 44;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // tar patch repairs
  for (let i = 0; i < 5; i++) {
    const px = Math.random() * W, py = Math.random() * H;
    const pw = 40 + Math.random() * 80, ph = 32 + Math.random() * 60;
    g.fillStyle = 'rgba(28,28,33,0.55)'; g.fillRect(px, py, pw, ph);
    g.strokeStyle = 'rgba(15,15,18,0.6)'; g.lineWidth = 4; g.strokeRect(px, py, pw, ph);
  }
  // edge lines
  g.fillStyle = 'rgba(225,225,215,0.5)';
  g.fillRect(20, 0, 8, H); g.fillRect(W - 28, 0, 8, H);
  // center dashes, then wear them down with asphalt-colored nicks
  g.fillStyle = 'rgba(240,240,225,0.85)';
  for (let y = 32; y < H; y += 256) g.fillRect(W / 2 - 12, y, 24, 120);
  g.fillStyle = 'rgba(58,58,62,0.75)';
  for (let i = 0; i < 440; i++) {
    g.fillRect(W / 2 - 16 + Math.random() * 32, Math.random() * H, 6, 6);
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function makeSidewalkTexture() {
  // Ribbon UVs: U spans the 4.4m width once, V repeats every 8m of length.
  // 4 columns × 7 rows → tiles read ≈1.1 × 1.14m instead of stretched 2m slabs.
  const S = 256;
  const c = canvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#a8a49b'; g.fillRect(0, 0, S, S);
  // per-slab tone variation so the grid doesn't read as one flat sheet
  for (let ci = 0; ci < 4; ci++) {
    for (let ri = 0; ri < 7; ri++) {
      const v = Math.random();
      g.fillStyle = v < 0.5
        ? `rgba(120,116,108,${0.05 + Math.random() * 0.10})`
        : `rgba(206,200,188,${0.05 + Math.random() * 0.10})`;
      g.fillRect(ci * (S / 4), (ri * S) / 7, S / 4, S / 7);
    }
  }
  for (let i = 0; i < 1500; i++) {
    const v = 150 + Math.floor(Math.random() * 30);
    g.fillStyle = `rgba(${v},${v - 3},${v - 8},0.5)`;
    g.fillRect(Math.random() * S, Math.random() * S, 2, 2);
  }
  g.strokeStyle = 'rgba(90,88,84,0.55)'; g.lineWidth = 3;
  for (let k = 0; k <= 4; k++) { // joints across (U)
    g.beginPath(); g.moveTo(k * (S / 4), 0); g.lineTo(k * (S / 4), S); g.stroke();
  }
  for (let k = 0; k <= 7; k++) { // joints along (V) — 7 per 8m tile
    const y = (k * S) / 7;
    g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke();
  }
  // chipped corners at some joint crossings
  g.fillStyle = 'rgba(80,78,74,0.5)';
  for (let i = 0; i < 26; i++) {
    const jx = ((Math.random() * 4) | 0) * (S / 4), jy = (((Math.random() * 7) | 0) * S) / 7;
    g.fillRect(jx - 2 + Math.random() * 4, jy - 2 + Math.random() * 4, 4 + Math.random() * 4, 3 + Math.random() * 3);
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// THE Copacabana calçadão — Burle Marx black & white portuguese-stone waves.
// Pattern tiles along V (the promenade length). Cream stone + charcoal waves.
export function makeCalcadaoTexture() {
  const W = 1024, H = 2048; // ~50px/m across the 20m promenade — crisp mosaic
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

  // portuguese-stone cobble grain: stipple both colors (single buffer read).
  // Dark-band stipple stays close to the band tone — high contrast used to
  // shimmer like glitter through the mipmaps at distance.
  const img = g.getImageData(0, 0, W, H).data;
  for (let i = 0; i < 68000; i++) {
    const x = (Math.random() * W) | 0, y = (Math.random() * H) | 0;
    const dark = img[(y * W + x) * 4] < 100;
    g.fillStyle = dark
      ? `rgba(${44 + Math.random() * 22 | 0},${44 + Math.random() * 22 | 0},${50 + Math.random() * 22 | 0},0.7)`
      : `rgba(${208 + Math.random() * 46 | 0},${202 + Math.random() * 40 | 0},${186 + Math.random() * 34 | 0},0.7)`;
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
  const S = 512;
  const day = canvas(S, S), gd = day.getContext('2d');
  const nite = canvas(S, S), gn = nite.getContext('2d');

  gd.fillStyle = P.wall; gd.fillRect(0, 0, S, S);
  gn.fillStyle = '#000000'; gn.fillRect(0, 0, S, S);

  // full-height painted accent band (behind the windows) — V-seamless
  if (P.band) {
    gd.fillStyle = P.band;
    gd.fillRect(S * 0.05, 0, S * 0.15, S);
  }

  // plaster mottle + grime
  for (let i = 0; i < 900; i++) {
    gd.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`;
    gd.fillRect(Math.random() * S, Math.random() * S, 5, 5);
  }
  for (let i = 0; i < 500; i++) {
    gd.fillStyle = `rgba(255,255,255,${Math.random() * 0.045})`;
    gd.fillRect(Math.random() * S, Math.random() * S, 6, 6);
  }

  // window grid: cols × 8 cells (one row ≈ 3m in world); aspect + margins vary per palette
  const cols = P.cols || 8, rows = 8;
  const ww = P.ww || 0.6, wh = P.wh || 0.58, balc = P.balc == null ? 0.3 : P.balc;
  const cw = S / cols, ch = S / rows;
  const winBase = new THREE.Color(P.win);
  const glass = new THREE.Color();
  const trimDark = new THREE.Color(P.trim).offsetHSL(0, 0, -0.16);
  for (let r = 0; r < rows; r++) {
    // floor-slab shadow line across the whole facade (fake AO under every row)
    gd.fillStyle = 'rgba(0,0,0,0.08)';
    gd.fillRect(0, (r + 1) * ch - 4, S, 4);
    gd.fillStyle = 'rgba(255,255,255,0.06)';
    gd.fillRect(0, (r + 1) * ch - 6, S, 2);
    for (let col = 0; col < cols; col++) {
      const x = col * cw + cw * (1 - ww) / 2, y = r * ch + ch * (1 - wh) * 0.45;
      const w = cw * ww, h = ch * wh;
      // frame
      gd.fillStyle = P.trim; gd.fillRect(x - 4, y - 4, w + 8, h + 8);
      // sill shadow under the window — the little AO line that grounds each row
      gd.fillStyle = 'rgba(0,0,0,0.22)';
      gd.fillRect(x - 6, y + h + 4, w + 12, 5);
      gd.fillStyle = 'rgba(255,255,255,0.20)';
      gd.fillRect(x - 7, y + h + 1, w + 14, 3);
      // glass with per-window hue/brightness jitter + sky sheen
      glass.copy(winBase).offsetHSL(
        (Math.random() - 0.5) * 0.05,
        (Math.random() - 0.5) * 0.10,
        (Math.random() - 0.5) * 0.10
      );
      gd.fillStyle = glass.getStyle(); gd.fillRect(x, y, w, h);
      const sheen = 0.75 + 0.25 * Math.random();
      gd.fillStyle = `rgba(185,215,235,${0.20 * sheen})`;
      gd.beginPath(); gd.moveTo(x, y + h); gd.lineTo(x + w, y); gd.lineTo(x + w, y + h * 0.45); gd.lineTo(x + w * 0.4, y + h); gd.closePath(); gd.fill();
      // mullion
      gd.fillStyle = 'rgba(20,24,28,0.5)'; gd.fillRect(x + w / 2 - 1, y, 2, h);
      // some balconies: slab + railing bars over the lower glass
      if (Math.random() < balc) {
        gd.fillStyle = trimDark.getStyle();
        gd.fillRect(x - 6, y + h - 2, w + 12, 5);
        const railTop = y + h * 0.52;
        gd.fillStyle = 'rgba(30,34,38,0.62)';
        gd.fillRect(x - 4, railTop, w + 8, 2.5);
        for (let bx = x - 3; bx < x + w + 4; bx += 7) {
          gd.fillRect(bx, railTop, 2, y + h - railTop);
        }
      }
      // window AC unit dripping rust, the carioca signature
      if (Math.random() < 0.09) {
        const aw = Math.min(18, w * 0.4), ah2 = 12;
        const ax = x + w - aw - 3, ay = y + h - ah2;
        gd.fillStyle = '#cdd0d2'; gd.fillRect(ax, ay, aw, ah2);
        gd.fillStyle = 'rgba(60,64,68,0.6)';
        for (let k = 2; k < ah2 - 2; k += 3) gd.fillRect(ax + 2, ay + k, aw - 4, 1);
        gd.fillStyle = 'rgba(96,74,52,0.28)';
        gd.fillRect(ax + 2, ay + ah2, aw - 4, 8 + Math.random() * 8);
      }
      // grime streaks bleeding from window corners
      if (Math.random() < 0.22) {
        const gx = x + (Math.random() < 0.5 ? -3 : w + 1);
        const gl = 12 + Math.random() * 26;
        gd.fillStyle = 'rgba(30,26,22,0.10)';
        gd.fillRect(gx, y + h + 6, 3, gl);
        gd.fillStyle = 'rgba(30,26,22,0.06)';
        gd.fillRect(gx - 1, y + h + 6, 5, gl * 0.6);
      }
      // lit at night? warm carioca windows, ~45%
      if (Math.random() < 0.45) {
        const warm = ['#ffd9a0', '#ffc46e', '#fff2c8', '#ffb268'][(Math.random() * 4) | 0];
        gn.fillStyle = warm;
        if (Math.random() < 0.25) { // half-lit: one pane only
          gn.fillRect(x + (Math.random() < 0.5 ? 0 : w / 2), y, w / 2, h);
        } else {
          gn.fillRect(x, y, w, h);
          gn.fillStyle = 'rgba(0,0,0,0.35)'; gn.fillRect(x + w / 2 - 1, y, 2, h);
        }
      }
    }
  }
  // a subtle balcony/varanda band (this row tiles vertically, so keep it quiet —
  // a bold shopfront band would repeat absurdly halfway up a tower)
  gd.fillStyle = 'rgba(0,0,0,0.10)';
  gd.fillRect(0, S - ch, S, 6);
  gd.fillStyle = P.trim;
  gd.fillRect(0, S - 8, S, 8);

  const map = tex(day), emissiveMap = tex(nite);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  return { map, emissiveMap };
}

// ---------------------------------------------------------------------------
// Ground-floor commerce band for the downtown painted bases. One U tile = 8m
// (two 4m shopfronts); V spans the full 8.1m base volume, whose bottom 3.5m is
// buried — street level sits at canvas y ≈ 0.57S. Awnings, sign bands, glass,
// shutters; shops glow warm at night via the emissive map.
export function makeShopfrontTexture() {
  const S = 512;
  const day = canvas(S, S), gd = day.getContext('2d');
  const nite = canvas(S, S), gn = nite.getContext('2d');
  gn.fillStyle = '#000000'; gn.fillRect(0, 0, S, S);

  const GY = Math.round(S * 0.57); // street level
  // buried foundation (visible only where terrain dips)
  gd.fillStyle = '#96908a'; gd.fillRect(0, GY, S, S - GY);
  for (let i = 0; i < 260; i++) {
    gd.fillStyle = `rgba(40,38,34,${Math.random() * 0.14})`;
    gd.fillRect(Math.random() * S, GY + Math.random() * (S - GY), 5, 4);
  }

  const AW = [
    ['#d84a32', '#7a2418'], ['#2e7a4e', '#1d5434'], ['#2e5fa3', '#1d3f74'],
    ['#e0a52f', '#a5741a'], ['#c04a78', '#8a2f52'], ['#3d9d97', '#276b66'],
  ];
  const WALLS = ['#e8dfc9', '#dfd0b4', '#e4d6c6', '#d8cfc0'];

  const MOD = S / 2;
  for (let m = 0; m < 2; m++) {
    const x0 = m * MOD;
    const cA = AW[(Math.random() * AW.length) | 0];
    gd.fillStyle = WALLS[(Math.random() * WALLS.length) | 0];
    gd.fillRect(x0, 0, MOD, GY);
    // plaster mottle
    for (let i = 0; i < 160; i++) {
      gd.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`;
      gd.fillRect(x0 + Math.random() * MOD, Math.random() * GY, 5, 5);
    }
    // cornice at the top of the base volume
    gd.fillStyle = 'rgba(255,255,255,0.16)'; gd.fillRect(x0, 0, MOD, S * 0.018);
    gd.fillStyle = 'rgba(0,0,0,0.14)'; gd.fillRect(x0, S * 0.036, MOD, 5);

    // sign band with blocky "lettering"
    const sy = S * 0.055, sh = S * 0.075;
    gd.fillStyle = cA[1]; gd.fillRect(x0 + 8, sy, MOD - 16, sh);
    gd.fillStyle = 'rgba(0,0,0,0.25)'; gd.fillRect(x0 + 8, sy + sh - 4, MOD - 16, 4);
    gd.fillStyle = 'rgba(255,244,214,0.9)';
    let lx = x0 + 26;
    while (lx < x0 + MOD - 44) {
      const lw = 8 + Math.random() * 22;
      gd.fillRect(lx, sy + sh * 0.32, lw, sh * 0.36);
      lx += lw + 9;
    }
    const signGlows = Math.random() < 0.6;
    if (signGlows) {
      gn.fillStyle = 'rgba(255,208,150,0.5)'; gn.fillRect(x0 + 8, sy, MOD - 16, sh);
    }

    // striped awning + the deep shadow band beneath it (fake AO sells the depth)
    const ay = S * 0.145, ah = S * 0.058;
    for (let sx = 0; sx < MOD; sx += 24) {
      gd.fillStyle = (sx / 24) % 2 ? cA[0] : '#f2ecdc';
      gd.fillRect(x0 + sx, ay, 24, ah);
    }
    gd.fillStyle = 'rgba(0,0,0,0.20)'; gd.fillRect(x0, ay + ah - 4, MOD, 4);
    gd.fillStyle = 'rgba(0,0,0,0.26)'; gd.fillRect(x0, ay + ah, MOD, 8);
    gd.fillStyle = 'rgba(0,0,0,0.13)'; gd.fillRect(x0, ay + ah + 8, MOD, 8);

    // openings: door + windows, or a corrugated shutter (closed shop)
    const oTop = S * 0.215, oBot = S * 0.52;
    const shuttered = Math.random() < 0.28;
    if (shuttered) {
      gd.fillStyle = '#b4aea2'; gd.fillRect(x0 + 14, oTop, MOD - 28, oBot - oTop);
      gd.fillStyle = 'rgba(70,66,60,0.5)';
      for (let yy = oTop + 4; yy < oBot; yy += 7) gd.fillRect(x0 + 14, yy, MOD - 28, 2);
      gd.fillStyle = 'rgba(30,28,26,0.4)'; gd.fillRect(x0 + 14, oTop, MOD - 28, 5);
    } else {
      const doorW = MOD * 0.24;
      const doorX = x0 + (Math.random() < 0.5 ? 12 : MOD - doorW - 12);
      // glass storefront
      gd.fillStyle = '#2b3540'; gd.fillRect(x0 + 12, oTop, MOD - 24, oBot - oTop);
      gd.fillStyle = 'rgba(190,215,230,0.16)';
      gd.beginPath();
      gd.moveTo(x0 + 12, oBot); gd.lineTo(x0 + MOD * 0.55, oTop);
      gd.lineTo(x0 + MOD * 0.75, oTop); gd.lineTo(x0 + MOD * 0.3, oBot);
      gd.closePath(); gd.fill();
      // mullions
      gd.fillStyle = 'rgba(214,208,192,0.9)';
      for (let k = 1; k < 4; k++) gd.fillRect(x0 + 12 + (MOD - 24) * (k / 4) - 1.5, oTop, 3, oBot - oTop);
      gd.fillRect(x0 + 12, oTop, MOD - 24, 3);
      // door
      gd.fillStyle = '#5a4530'; gd.fillRect(doorX, oTop + (oBot - oTop) * 0.12, doorW, oBot - oTop - (oBot - oTop) * 0.12);
      gd.fillStyle = 'rgba(255,255,255,0.10)'; gd.fillRect(doorX + 4, oTop + (oBot - oTop) * 0.2, doorW - 8, (oBot - oTop) * 0.3);
      // warm interior glow at night
      gn.fillStyle = ['#ffd9a0', '#ffc985', '#fff0c4'][(Math.random() * 3) | 0];
      gn.fillRect(x0 + 12, oTop, MOD - 24, oBot - oTop);
      gn.fillStyle = 'rgba(0,0,0,0.4)';
      for (let k = 1; k < 4; k++) gn.fillRect(x0 + 12 + (MOD - 24) * (k / 4) - 1.5, oTop, 3, oBot - oTop);
    }
    // skirting down to the street line
    gd.fillStyle = '#6b665c'; gd.fillRect(x0, oBot, MOD, GY - oBot);
    gd.fillStyle = 'rgba(0,0,0,0.18)'; gd.fillRect(x0, oBot, MOD, 4);
    // pilaster between the two shops
    gd.fillStyle = 'rgba(0,0,0,0.16)'; gd.fillRect(x0 + MOD - 5, S * 0.04, 5, GY - S * 0.04);
    gd.fillStyle = 'rgba(255,255,255,0.10)'; gd.fillRect(x0, S * 0.04, 4, GY - S * 0.04);
  }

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

// palm frond (alpha-tested, serrated silhouette): central tapered rib with
// individually drawn raked leaflets and air gaps between them, so the cutout
// reads as a real feathered frond instead of a painted rectangle.
export function makeFrondTexture() {
  const W = 256, H = 128;
  const c = canvas(W, H), g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  const ribY = (t) => H * 0.5 + 10 * t * t; // rib sags toward the tip
  const N = 30;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const x = 8 + t * (W - 18);
    const y = ribY(t);
    const len = H * 0.46 * (1 - 0.62 * t) + 5;
    const tone = Math.random();
    const rr = (46 + tone * 40) | 0, gg2 = (106 + tone * 62) | 0, bb = (36 + tone * 26) | 0;
    const dry = Math.random() < 0.06; // the odd sun-scorched leaflet
    g.fillStyle = dry ? 'rgba(150,152,70,0.95)' : `rgba(${rr},${gg2},${bb},0.95)`;
    for (const dir of [-1, 1]) {
      const sway = 14 + 10 * (1 - t); // leaflets rake toward the tip
      g.beginPath();
      g.moveTo(x - 2.5, y);
      g.quadraticCurveTo(x + sway * 0.4, y + dir * len * 0.55, x + sway, y + dir * len);
      g.quadraticCurveTo(x + sway * 0.75 + 3, y + dir * len * 0.5, x + 3.5, y);
      g.closePath(); g.fill();
    }
  }
  // central rib: tapered warm-green spine
  g.strokeStyle = '#5a7a30';
  for (let s = 0; s < 8; s++) {
    const t0 = s / 8, t1 = (s + 1) / 8;
    g.lineWidth = 5.5 * (1 - t0) + 1.2;
    g.beginPath();
    g.moveTo(8 + t0 * (W - 18), ribY(t0));
    g.lineTo(8 + t1 * (W - 18), ribY(t1));
    g.stroke();
  }
  return tex(c);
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
