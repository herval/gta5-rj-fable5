// CharacterRig — procedural articulated carioca beach dude, diorama edition.
// Canary regata, patterned swim shorts, havaianas, sunglasses, gold chain.
// The whole body is ONE skinned mesh (procedural canvas atlas + roughness map
// + warm baked vertex AO), bling (gold + sunglasses) is a second skinned mesh,
// the pistol a third rigid mesh — 3 draw calls, ~6.5k triangles.
// Joints are THREE.Bone objects at the exact pivots the animation was tuned
// for; all animation is code-driven pose targets + critically-damped easing,
// so every transition (idle→run→jump→swim→death) blends without pops.
import * as THREE from 'three';

const PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapPI = (a) => {
  a = (a + PI) % (PI * 2);
  if (a < 0) a += PI * 2;
  return a - PI;
};

const HIP_Y = 0.86;

// ---------------------------------------------------------------- skeleton IDs
const B = {
  pelvis: 0, spine: 1, head: 2,
  upperL: 3, foreL: 4, handL: 5,
  upperR: 6, foreR: 7, handR: 8,
  thighL: 9, shinL: 10, footL: 11,
  thighR: 12, shinR: 13, footR: 14,
};

// ---------------------------------------------------------------- atlas layout
const ATLAS = 256;
const R_TORSO = { x: 128, y: 0, w: 128, h: 128 };
const R_HEAD = { x: 0, y: 128, w: 128, h: 128 };
const R_SHORTS = { x: 128, y: 128, w: 64, h: 64 };
const CELLS = {
  skin: { x: 192, y: 128, w: 32, h: 32 },
  skin2: { x: 224, y: 128, w: 32, h: 32 },
  hair: { x: 192, y: 160, w: 32, h: 32 },
  sole: { x: 224, y: 160, w: 32, h: 32 },
  strap: { x: 192, y: 192, w: 32, h: 32 },
  band: { x: 224, y: 192, w: 32, h: 32 },
};

// ------------------------------------------------------------- shape profiles
// [y, radialScale] stops, cosine-interpolated. y in the part's local frame.
const TORSO_PROFILE = [[-0.315, 0.92], [-0.16, 0.85], [0.0, 0.98], [0.16, 1.06], [0.24, 0.95], [0.315, 0.62]];
const UPPER_ARM_PROFILE = [[-0.16, 0.76], [0, 0.9], [0.16, 1.0]];
const FOREARM_PROFILE = [[-0.147, 0.68], [-0.04, 0.8], [0.06, 1.0], [0.147, 0.94]];
const THIGH_PROFILE = [[-0.209, 0.8], [0, 0.95], [0.209, 1.0]];
const SHIN_PROFILE = [[-0.19, 0.55], [-0.06, 0.66], [0.06, 1.08], [0.19, 0.92]];

// AO occluder spheres in rest space: [x, y, z, radius, strength]
const BODY_OCC = [
  [0, 1.47, 0.01, 0.10, 0.55],                                  // under chin / collar
  [0.20, 1.315, 0, 0.09, 0.5], [-0.20, 1.315, 0, 0.09, 0.5],    // armpits
  [0, 0.71, 0, 0.11, 0.5],                                      // crotch
  [0.093, 0.615, 0, 0.08, 0.35], [-0.093, 0.615, 0, 0.08, 0.35],// under shorts cuffs
  [0.093, 0.44, -0.05, 0.07, 0.4], [-0.093, 0.44, -0.05, 0.07, 0.4], // knee backs
  [0.225, 1.06, 0.03, 0.05, 0.3], [-0.225, 1.06, 0.03, 0.05, 0.3],   // elbow pits
  [0, 1.64, -0.02, 0.11, 0.22],                                 // skull under hair
];
const GUN_OCC = [
  [0, -0.01, -0.022, 0.045, 0.45],  // slide/grip junction
  [0, -0.04, -0.018, 0.03, 0.3],    // trigger guard pocket
];

// ---------------------------------------------------------- geometry helpers
function profileAt(stops, y) {
  if (y <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (y <= stops[i][0]) {
      const t = (y - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
      const u = 0.5 - 0.5 * Math.cos(t * PI);
      return stops[i - 1][1] + (stops[i][1] - stops[i - 1][1]) * u;
    }
  }
  return stops[stops.length - 1][1];
}

// average normals of coincident vertices (kills UV-seam + pole shading splits)
function weldNormals(geo) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const map = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = (Math.round(p.getX(i) * 1e4)) + ',' + (Math.round(p.getY(i) * 1e4)) + ',' + (Math.round(p.getZ(i) * 1e4));
    let e = map.get(key);
    if (!e) { e = { x: 0, y: 0, z: 0, ids: [] }; map.set(key, e); }
    e.x += n.getX(i); e.y += n.getY(i); e.z += n.getZ(i);
    e.ids.push(i);
  }
  for (const e of map.values()) {
    const l = Math.hypot(e.x, e.y, e.z) || 1;
    for (let k = 0; k < e.ids.length; k++) n.setXYZ(e.ids[k], e.x / l, e.y / l, e.z / l);
  }
  return geo;
}

// radial scale as a function of local y, then smooth normals
function taperY(geo, stops) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const s = profileAt(stops, p.getY(i));
    p.setX(i, p.getX(i) * s);
    p.setZ(i, p.getZ(i) * s);
  }
  geo.computeVertexNormals();
  return weldNormals(geo);
}

// capsule WITH mid-body rings so taper profiles actually shape the shaft
// (THREE.CapsuleGeometry has none). Lathe u=0 faces +Z.
function capsuleGeo(r, len, radial, capRings = 3, midRings = 4) {
  const pts = [];
  const h = len / 2;
  for (let i = 0; i <= capRings; i++) {
    const a = -PI / 2 + (i / capRings) * (PI / 2);
    pts.push(new THREE.Vector2(r * Math.cos(a), -h + r * Math.sin(a)));
  }
  for (let i = 1; i < midRings; i++) {
    pts.push(new THREE.Vector2(r, -h + (i / midRings) * len));
  }
  for (let i = 0; i <= capRings; i++) {
    const a = (i / capRings) * (PI / 2);
    pts.push(new THREE.Vector2(r * Math.cos(a), h + r * Math.sin(a)));
  }
  const geo = new THREE.LatheGeometry(pts, radial);
  geo.computeVertexNormals();
  return weldNormals(geo);
}

// hand-rolled rounded box: subdivided box vertices pulled onto an inner
// rounded shell — smooth corner normals, crisp faces, no external helper
function roundedBox(w, h, d, r, seg = 2) {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const hw = Math.max(1e-5, w / 2 - r);
  const hh = Math.max(1e-5, h / 2 - r);
  const hd = Math.max(1e-5, d / 2 - r);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ix = clamp(x, -hw, hw), iy = clamp(y, -hh, hh), iz = clamp(z, -hd, hd);
    let dx = x - ix, dy = y - iy, dz = z - iz;
    const l = Math.hypot(dx, dy, dz);
    if (l > 1e-9) { dx /= l; dy /= l; dz /= l; }
    p.setXYZ(i, ix + dx * r, iy + dy * r, iz + dz * r);
    n.setXYZ(i, dx, dy, dz);
  }
  return g;
}

// deterministic curl bumps along the normal
function displaceNoise(geo, amp, freq) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = Math.sin(x * freq) * Math.sin(y * freq * 1.7 + 1.3) * Math.sin(z * freq * 2.3 + 2.1);
    const d = h * amp;
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
  }
  geo.computeVertexNormals();
  return weldNormals(geo);
}

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------- UV projectors
function regionUV(rect, u, v, out) {
  out[0] = (rect.x + clamp(u, 0, 1) * rect.w) / ATLAS;
  out[1] = 1 - (rect.y + (1 - clamp(v, 0, 1)) * rect.h) / ATLAS;
}
function pointUV(rect) {
  const u = (rect.x + rect.w / 2) / ATLAS;
  const v = 1 - (rect.y + rect.h / 2) / ATLAS;
  return (x, y, z, nu, nv, out) => { out[0] = u; out[1] = v; };
}
// cylindrical: native lathe/sphere u (seam rotated to the back), v from rest y
function cylUV(rect, y0, y1) {
  return (x, y, z, nu, nv, out) => regionUV(rect, 0.004 + nu * 0.992, (y - y0) / (y1 - y0), out);
}

// ----------------------------------------------------------- merge machinery
class PartsMerge {
  constructor(skinned) { this.skinned = skinned; this.parts = []; }
  add(geo, boneIndex, uvFn, color) { this.parts.push({ geo, boneIndex, uvFn, color }); }
  build() {
    let vc = 0, ic = 0;
    for (const p of this.parts) { vc += p.geo.attributes.position.count; ic += p.geo.index.count; }
    const pos = new Float32Array(vc * 3);
    const nor = new Float32Array(vc * 3);
    const uv = new Float32Array(vc * 2);
    const col = new Float32Array(vc * 3);
    const si = this.skinned ? new Uint16Array(vc * 4) : null;
    const sw = this.skinned ? new Float32Array(vc * 4) : null;
    const idx = new Uint32Array(ic);
    let vo = 0, io = 0;
    const out = [0, 0];
    for (const p of this.parts) {
      const gp = p.geo.attributes.position;
      const gn = p.geo.attributes.normal;
      const gu = p.geo.attributes.uv;
      const gi = p.geo.index;
      for (let i = 0; i < gp.count; i++) {
        const j = vo + i;
        const x = gp.getX(i), y = gp.getY(i), z = gp.getZ(i);
        pos[j * 3] = x; pos[j * 3 + 1] = y; pos[j * 3 + 2] = z;
        nor[j * 3] = gn.getX(i); nor[j * 3 + 1] = gn.getY(i); nor[j * 3 + 2] = gn.getZ(i);
        p.uvFn(x, y, z, gu ? gu.getX(i) : 0, gu ? gu.getY(i) : 0, out);
        uv[j * 2] = out[0]; uv[j * 2 + 1] = out[1];
        col[j * 3] = p.color[0]; col[j * 3 + 1] = p.color[1]; col[j * 3 + 2] = p.color[2];
        if (si) { si[j * 4] = p.boneIndex; sw[j * 4] = 1; }
      }
      for (let i = 0; i < gi.count; i++) idx[io + i] = gi.getX(i) + vo;
      vo += gp.count; io += gi.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (si) {
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }
}

// warm-tinted baked AO into the vertex-color multiplier
function bakeAO(geo, occluders, groundContact) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const c = geo.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let ao = 1;
    for (let k = 0; k < occluders.length; k++) {
      const o = occluders[k];
      const dx = x - o[0], dy = y - o[1], dz = z - o[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < o[3] * o[3]) {
        const t = 1 - Math.sqrt(d2) / o[3];
        ao *= 1 - o[4] * t * t;
      }
    }
    // gentle sky term: up-facing brighter, down-facing dimmer
    ao *= 0.93 + 0.07 * (n.getY(i) * 0.5 + 0.5);
    if (groundContact && y < 0.12) ao *= 0.78 + 0.22 * (Math.max(0, y) / 0.12);
    ao = clamp(ao, 0.42, 1);
    c.setXYZ(i, c.getX(i) * ao, c.getY(i) * ao * 0.985, c.getZ(i) * ao * 0.955);
  }
  return geo;
}

// ------------------------------------------------------------- atlas painter
function buildAtlas() {
  if (typeof document === 'undefined') return null;
  try {
    const mapTex = new THREE.CanvasTexture(paintAtlas(false));
    mapTex.colorSpace = THREE.SRGBColorSpace;
    const roughTex = new THREE.CanvasTexture(paintAtlas(true));
    return { map: mapTex, rough: roughTex };
  } catch (e) {
    console.error('[rig] atlas paint failed:', e);
    return null;
  }
}

function paintAtlas(rough) {
  const c = document.createElement('canvas');
  c.width = c.height = ATLAS;
  const ctx = c.getContext('2d');
  const g = (v) => 'rgb(' + v + ',' + v + ',' + v + ')';
  const P = rough
    ? { base: g(235), skin: g(158), stripe: g(235), hair: g(212), headSkin: g(155), shorts: g(222), wave: null, flower: g(200), flowerC: g(200), sole: g(190), strap: g(135), band: g(235), stubble: null, mouth: null, skinCell: g(158), skin2Cell: g(158) }
    : { base: '#ffd23f', skin: '#d99f6d', stripe: '#faf3e0', hair: '#221712', headSkin: '#dda574', shorts: '#1567d2', wave: 'rgba(220,245,255,0.5)', flower: '#ff7a55', flowerC: '#ffe9d2', sole: '#efe9db', strap: '#e03a2e', band: '#14337a', stubble: 'rgba(66,40,28,0.30)', mouth: '#8a5340', skinCell: '#d99f6d', skin2Cell: '#c8895a' };

  ctx.fillStyle = P.base;
  ctx.fillRect(0, 0, ATLAS, ATLAS);

  // ---- torso (cylindrical wrap: u0 back seam, 0.5 front, top row = shoulders)
  const T = R_TORSO;
  ctx.save();
  ctx.translate(T.x, T.y);
  ctx.fillStyle = P.base;
  ctx.fillRect(0, 0, T.w, T.h);
  if (!rough) {
    const lg = ctx.createLinearGradient(0, 0, 0, T.h);
    lg.addColorStop(0, 'rgba(255,255,255,0.16)');
    lg.addColorStop(0.55, 'rgba(255,255,255,0)');
    lg.addColorStop(1, 'rgba(150,90,20,0.12)');
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, T.w, T.h);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let y = 2; y < T.h; y += 4) ctx.fillRect(0, y, T.w, 1);
  }
  ctx.fillStyle = P.stripe;                       // athletic side stripes
  ctx.fillRect(T.w * 0.225, T.h * 0.18, T.w * 0.032, T.h * 0.82);
  ctx.fillRect(T.w * 0.743, T.h * 0.18, T.w * 0.032, T.h * 0.82);
  ctx.fillStyle = P.skin;                         // regata arm + neck openings
  ctx.beginPath(); ctx.ellipse(T.w * 0.25, 0, T.w * 0.105, T.h * 0.21, 0, 0, PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(T.w * 0.75, 0, T.w * 0.105, T.h * 0.21, 0, 0, PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(T.w * 0.40, 0); ctx.lineTo(T.w * 0.60, 0); ctx.lineTo(T.w * 0.50, T.h * 0.38);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(0, 0, T.w * 0.05, T.h * 0.07);     // back scoop (split at seam)
  ctx.fillRect(T.w * 0.95, 0, T.w * 0.05, T.h * 0.07);
  if (!rough) {
    ctx.fillStyle = 'rgba(90,50,10,0.16)';        // hem shade
    ctx.fillRect(0, T.h * 0.95, T.w, T.h * 0.05);
  }
  ctx.restore();

  // ---- head (cylindrical wrap, top row = crown)
  const H = R_HEAD;
  ctx.save();
  ctx.translate(H.x, H.y);
  ctx.fillStyle = P.headSkin;
  ctx.fillRect(0, 0, H.w, H.h);
  if (!rough) {
    ctx.fillStyle = 'rgba(255,240,220,0.12)';     // forehead sheen
    ctx.fillRect(0, H.h * 0.16, H.w, H.h * 0.22);
  }
  ctx.fillStyle = P.hair;                         // under-cap crown + nape
  ctx.fillRect(0, 0, H.w, H.h * 0.15);
  ctx.fillRect(0, 0, H.w * 0.10, H.h * 0.52);
  ctx.fillRect(H.w * 0.90, 0, H.w * 0.10, H.h * 0.52);
  ctx.fillRect(H.w * 0.215, 0, H.w * 0.05, H.h * 0.34);   // sideburns
  ctx.fillRect(H.w * 0.735, 0, H.w * 0.05, H.h * 0.34);
  if (!rough) {
    ctx.fillStyle = P.stubble;                    // jaw stubble
    ctx.beginPath(); ctx.ellipse(H.w * 0.5, H.h * 0.82, H.w * 0.24, H.h * 0.17, 0, 0, PI * 2); ctx.fill();
    ctx.strokeStyle = P.mouth;                    // easy smile (below the nose)
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(H.w * 0.5, H.h * 0.70, H.w * 0.055, PI * 0.25, PI * 0.75); ctx.stroke();
  }
  ctx.restore();

  // ---- swim shorts pattern (box projected)
  const S = R_SHORTS;
  ctx.save();
  ctx.translate(S.x, S.y);
  ctx.fillStyle = P.shorts;
  ctx.fillRect(0, 0, S.w, S.h);
  const rnd = mulberry32(20);
  if (!rough && P.wave) {
    ctx.strokeStyle = P.wave;
    ctx.lineWidth = 2.5;
    for (let k = 0; k < 3; k++) {
      const y0 = S.h * (0.2 + k * 0.3);
      ctx.beginPath();
      for (let x = 0; x <= S.w; x += 4) {
        const y = y0 + Math.sin((x / S.w) * PI * 4 + k * 1.7) * 3;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  for (let f = 0; f < 5; f++) {                   // hibiscus scatter
    const fx = 6 + rnd() * (S.w - 12);
    const fy = 6 + rnd() * (S.h - 12);
    ctx.fillStyle = P.flower;
    for (let pt = 0; pt < 5; pt++) {
      const a = (pt / 5) * PI * 2 + rnd();
      ctx.beginPath();
      ctx.arc(fx + Math.cos(a) * 3.4, fy + Math.sin(a) * 3.4, 3.1, 0, PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = P.flowerC;
    ctx.beginPath(); ctx.arc(fx, fy, 1.8, 0, PI * 2); ctx.fill();
  }
  ctx.restore();

  // ---- flat cells
  const cell = (r, fill) => { ctx.fillStyle = fill; ctx.fillRect(r.x, r.y, r.w, r.h); };
  if (rough) {
    cell(CELLS.skin, P.skinCell);
  } else {
    // whole-body sun ramp: shoulders light, ankles deep tan — every skin part
    // maps its rest height into this cell, so joints never show a tone seam
    const sg = ctx.createLinearGradient(0, CELLS.skin.y, 0, CELLS.skin.y + CELLS.skin.h);
    sg.addColorStop(0, '#dca26f');
    sg.addColorStop(1, '#bf7f54');
    ctx.fillStyle = sg;
    ctx.fillRect(CELLS.skin.x, CELLS.skin.y, CELLS.skin.w, CELLS.skin.h);
  }
  cell(CELLS.skin2, P.skin2Cell);
  cell(CELLS.sole, P.sole);
  cell(CELLS.strap, P.strap);
  cell(CELLS.band, P.band);
  cell(CELLS.hair, P.hair);
  if (!rough) {                                   // curl speckle
    const hr = mulberry32(99);
    const hc = CELLS.hair;
    for (let i = 0; i < 46; i++) {
      ctx.fillStyle = hr() < 0.5 ? '#38281a' : '#120b08';
      ctx.beginPath();
      ctx.arc(hc.x + hr() * hc.w, hc.y + hr() * hc.h, 0.8 + hr() * 1.4, 0, PI * 2);
      ctx.fill();
    }
  }
  return c;
}

// ---------------------------------------------------------- geometry recipes
const WHITE = [1, 1, 1];
function colArr(hex) { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }

function buildBodyGeometry() {
  const M = new PartsMerge(true);
  // continuous tan: sample the skin-ramp cell by rest height
  const uvSkin = (x, y, z, nu, nv, out) => regionUV(CELLS.skin, 0.5, clamp(y / 1.55, 0.08, 0.92), out);
  const uvSole = pointUV(CELLS.sole);
  const uvStrap = pointUV(CELLS.strap);
  const uvBand = pointUV(CELLS.band);
  const uvTorso = cylUV(R_TORSO, 0.867, 1.494);
  const uvHead = cylUV(R_HEAD, 1.446, 1.692);
  const uvHair = (x, y, z, nu, nv, out) => regionUV(CELLS.hair, 0.1 + nu * 0.8, 0.1 + clamp(nv, 0, 1) * 0.8, out);
  const uvShorts = (x, y, z, nu, nv, out) =>
    regionUV(R_SHORTS, clamp(0.5 + x * 1.35, 0.03, 0.97), clamp((y - 0.58) / 0.52, 0.03, 0.97), out);

  let geo;

  // torso: broad chest, tucked waist, sloped shoulders, elliptical section
  geo = capsuleGeo(0.165, 0.30, 16, 4, 6);
  taperY(geo, TORSO_PROFILE);
  geo.scale(0.74, 1, 1);       // native x becomes world z after the spin below
  geo.rotateY(PI);             // lathe seam (+Z) → back
  geo.translate(0, 1.18, 0);
  M.add(geo, B.spine, uvTorso, WHITE);

  // neck
  geo = new THREE.CylinderGeometry(0.05, 0.057, 0.13, 10, 1, true);
  geo.translate(0, 1.47, 0.006);
  M.add(geo, B.head, uvSkin, WHITE);

  // skull (sphere seam −X → back via −90°)
  geo = new THREE.SphereGeometry(0.115, 18, 13);
  geo.scale(1.0, 1.06, 0.93);
  geo.rotateY(-PI / 2);
  geo.translate(0, 1.565, 0.005);
  M.add(geo, B.head, uvHead, WHITE);

  // curly crop, tilted so the hairline sits above the shades
  geo = new THREE.SphereGeometry(0.124, 16, 10, 0, PI * 2, 0, 1.78);
  displaceNoise(geo, 0.0035, 37);
  geo.rotateY(-PI / 2);
  geo.rotateX(-0.32);
  geo.translate(0, 1.59, -0.006);
  M.add(geo, B.head, uvHair, WHITE);

  // nose + ears
  geo = new THREE.SphereGeometry(0.03, 10, 8);
  geo.scale(0.62, 0.85, 0.95);
  geo.translate(0, 1.556, 0.107);
  M.add(geo, B.head, uvSkin, WHITE);
  for (const s of [1, -1]) {
    geo = new THREE.SphereGeometry(0.026, 8, 6);
    geo.scale(0.55, 1.0, 0.85);
    geo.translate(s * 0.105, 1.562, 0.006);
    M.add(geo, B.head, uvSkin, WHITE);
  }

  // shorts: hip block + waistband (pelvis) + leg cuffs (thighs), one pattern
  geo = capsuleGeo(0.148, 0.10, 14, 3, 3);
  geo.scale(1.3, 0.82, 0.95);
  geo.translate(0, 0.885, 0);
  M.add(geo, B.pelvis, uvShorts, WHITE);
  geo = new THREE.TorusGeometry(0.118, 0.0115, 7, 18);
  geo.rotateX(PI / 2);
  geo.scale(1.25, 1, 0.93);
  geo.translate(0, 1.012, 0);
  M.add(geo, B.pelvis, uvBand, WHITE);

  for (const s of [1, -1]) {
    const bThigh = s === 1 ? B.thighL : B.thighR;
    const bShin = s === 1 ? B.shinL : B.shinR;
    const bFoot = s === 1 ? B.footL : B.footR;
    const bUpper = s === 1 ? B.upperL : B.upperR;
    const bFore = s === 1 ? B.foreL : B.foreR;
    const bHand = s === 1 ? B.handL : B.handR;

    // ---- leg
    geo = new THREE.CylinderGeometry(0.094, 0.102, 0.20, 14, 2, false);
    geo.translate(s * 0.093, 0.72, 0);
    M.add(geo, bThigh, uvShorts, WHITE);

    geo = capsuleGeo(0.074, 0.27, 12);
    taperY(geo, THIGH_PROFILE);
    geo.translate(s * 0.093, 0.692, 0);
    M.add(geo, bThigh, uvSkin, WHITE);

    geo = capsuleGeo(0.06, 0.26, 12);
    taperY(geo, SHIN_PROFILE);
    geo.translate(s * 0.093, 0.285, 0);
    M.add(geo, bShin, uvSkin, WHITE);

    geo = new THREE.SphereGeometry(0.058, 9, 7);    // knee
    geo.scale(0.95, 1, 1);
    geo.translate(s * 0.093, 0.448, 0.008);
    M.add(geo, bShin, uvSkin, WHITE);

    // ---- havaianas + foot
    geo = roundedBox(0.105, 0.026, 0.24, 0.011, 2);
    geo.translate(s * 0.093, 0.013, 0.07);
    M.add(geo, bFoot, uvSole, WHITE);
    geo = new THREE.SphereGeometry(0.052, 12, 9);   // foot
    geo.scale(0.95, 0.62, 1.9);
    geo.translate(s * 0.093, 0.048, 0.065);
    M.add(geo, bFoot, uvSkin, WHITE);
    // strap: torus arch over the instep + tiny toe post — reads as a real
    // flip-flop (straight boxes sink inside the foot ellipsoid)
    geo = new THREE.TorusGeometry(0.05, 0.0055, 4, 12, PI);
    geo.rotateX(0.3);
    geo.translate(s * 0.093, 0.04, 0.092);
    M.add(geo, bFoot, uvStrap, WHITE);
    geo = roundedBox(0.008, 0.026, 0.008, 0.0025, 1);
    geo.rotateX(0.5);
    geo.translate(s * 0.093, 0.058, 0.13);
    M.add(geo, bFoot, uvStrap, WHITE);

    // ---- arm
    geo = new THREE.SphereGeometry(0.067, 11, 8);   // bare deltoid (regata!)
    geo.scale(1.05, 1.15, 1.0);
    geo.translate(s * 0.229, 1.345, 0);
    M.add(geo, bUpper, uvSkin, WHITE);

    geo = capsuleGeo(0.055, 0.21, 12);
    taperY(geo, UPPER_ARM_PROFILE);
    geo.translate(s * 0.225, 1.24, 0);
    M.add(geo, bUpper, uvSkin, WHITE);

    geo = new THREE.SphereGeometry(0.05, 9, 7);     // elbow (rides the forearm)
    geo.translate(s * 0.225, 1.062, 0.004);
    M.add(geo, bFore, uvSkin, WHITE);

    geo = capsuleGeo(0.047, 0.20, 12);
    taperY(geo, FOREARM_PROFILE);
    geo.translate(s * 0.225, 0.93, 0);
    M.add(geo, bFore, uvSkin, WHITE);

    // rounded mitt + thumb nub
    geo = new THREE.SphereGeometry(0.05, 10, 8);
    geo.scale(0.75, 1.2, 0.62);
    geo.translate(s * 0.225, 0.765, 0.006);
    M.add(geo, bHand, uvSkin, WHITE);
    geo = new THREE.SphereGeometry(0.02, 7, 5);
    geo.scale(0.65, 1.15, 0.95);
    geo.translate(s * (0.225 - 0.03 * 1), 0.772, 0.024);
    M.add(geo, bHand, uvSkin, WHITE);
  }

  const out = M.build();
  bakeAO(out, BODY_OCC, true);
  out.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.2);
  return out;
}

function buildBlingGeometry() {
  const M = new PartsMerge(true);
  const GOLD = colArr(0xf6c14b);
  const DARK = colArr(0x111318);
  const uv0 = pointUV(CELLS.skin); // material has no map; any uv

  // gold chain draped wide across the chest + medallion
  // (negative tilt: the FRONT of the ring drops — necklaces hang down)
  let geo = new THREE.TorusGeometry(0.093, 0.0075, 7, 24);
  geo.rotateX(-1.35);
  geo.scale(1.85, 1, 1.0);
  geo.translate(0, 1.375, 0.048);
  M.add(geo, B.spine, uv0, GOLD);
  geo = new THREE.CylinderGeometry(0.016, 0.016, 0.005, 10);
  geo.rotateX(1.25);
  geo.translate(0, 1.335, 0.138);
  M.add(geo, B.spine, uv0, GOLD);

  // sunglasses: wrapped lenses + bridge + temples
  for (const s of [1, -1]) {
    geo = roundedBox(0.06, 0.046, 0.028, 0.009, 2);
    geo.rotateY(s * 0.22);
    geo.translate(s * 0.046, 1.576, 0.102);
    M.add(geo, B.head, uv0, DARK);
    geo = roundedBox(0.009, 0.012, 0.105, 0.003, 1);
    geo.rotateY(-s * 0.344);
    geo.translate(s * 0.09, 1.578, 0.048);
    M.add(geo, B.head, uv0, DARK);
  }
  geo = roundedBox(0.026, 0.011, 0.013, 0.003, 1);
  geo.translate(0, 1.582, 0.112);
  M.add(geo, B.head, uv0, DARK);

  const out = M.build();
  bakeAO(out, BODY_OCC, false);
  out.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.2);
  return out;
}

// pistol with a real silhouette: slide + barrel + raked grip + trigger guard
// + sights, chamfered, gun-local frame identical to the old one (muzzle −Y)
export function buildGunGeometry() {
  const M = new PartsMerge(false);
  const uv0 = pointUV(CELLS.skin);

  let geo = roundedBox(0.034, 0.175, 0.05, 0.007, 2);   // slide
  geo.translate(0, -0.075, 0.002);
  M.add(geo, 0, uv0, WHITE);
  geo = new THREE.CylinderGeometry(0.011, 0.011, 0.02, 10);  // barrel tip
  geo.translate(0, -0.168, -0.002);
  M.add(geo, 0, uv0, WHITE);
  geo = roundedBox(0.03, 0.045, 0.075, 0.008, 2);       // grip, raked back
  geo.rotateX(0.28);
  geo.translate(0, -0.005, -0.048);
  M.add(geo, 0, uv0, WHITE);
  geo = new THREE.TorusGeometry(0.018, 0.0045, 5, 10);  // trigger guard
  geo.rotateY(PI / 2);
  geo.translate(0, -0.038, -0.018);
  M.add(geo, 0, uv0, WHITE);
  geo = roundedBox(0.016, 0.012, 0.012, 0.003, 1);      // rear sight
  geo.translate(0, -0.002, 0.029);
  M.add(geo, 0, uv0, WHITE);
  geo = roundedBox(0.007, 0.01, 0.01, 0.002, 1);        // front sight
  geo.translate(0, -0.152, 0.029);
  M.add(geo, 0, uv0, WHITE);

  const out = M.build();
  bakeAO(out, GUN_OCC, false);
  return out;
}

// ============================================================== CharacterRig
export class CharacterRig {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'player-rig';
    this.onFootstep = null; // fn(strength 0..1) — called on each foot plant
    this.onStroke = null;   // fn() — called on each swim arm cycle

    this.phase = 0;       // stride phase (2π = 2 steps)
    this.swimPhase = 0;
    this._stepSign = 1;
    this._strokeSign = 1;
    this._landT = 0;      // landing knee-dip envelope
    this._landAmt = 0;

    this._build();

    // pose target scratch (reset + mutated every frame, zero alloc)
    this._T = {
      pelvisY: HIP_Y, pelvisX: 0, pelvisRX: 0, pelvisRZ: 0,
      spineRX: 0, spineRY: 0, spineRZ: 0,
      headRX: 0, headRY: 0, headRZ: 0,
      tiltRX: 0, tiltRZ: 0,
      thighLX: 0, thighLZ: 0.045, thighRX: 0, thighRZ: -0.045,
      shinLX: 0.07, shinRX: 0.07, footLX: 0, footRX: 0,
      upLX: 0, upLZ: 0.09, upRX: 0, upRZ: -0.09,
      foreLX: -0.16, foreRX: -0.16,
      k: 0.2,
    };
  }

  _build() {
    // --- joints are Bones now, at the SAME pivots the animation was tuned for
    this.tilt = new THREE.Group();
    this.root.add(this.tilt);

    const bone = (name, x, y, z, parent) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(x, y, z);
      parent.add(b);
      return b;
    };

    this.pelvis = bone('pelvis', 0, HIP_Y, 0, this.tilt);
    this.spine = bone('spine', 0, 0.13, 0, this.pelvis);
    this.head = bone('head', 0, 0.47, 0, this.spine);

    const mkArm = (side) => {
      const upper = bone('upper' + side, 0.225 * side, 0.375, 0, this.spine);
      const fore = bone('fore' + side, 0, -0.3, 0, upper);
      const hand = bone('hand' + side, 0, -0.29, 0, fore);
      return { upper, fore, hand };
    };
    this.armL = mkArm(1);
    this.armR = mkArm(-1);

    const mkLeg = (side) => {
      const thigh = bone('thigh' + side, 0.093 * side, -0.02, 0, this.pelvis);
      const shin = bone('shin' + side, 0, -0.4, 0, thigh);
      const foot = bone('foot' + side, 0, -0.4, 0.015, shin);
      return { thigh, shin, foot };
    };
    this.legL = mkLeg(1);
    this.legR = mkLeg(-1);

    // pistol lives on the right forearm, hidden until aiming
    this.gun = new THREE.Group();
    this.gun.position.set(0, -0.29, 0.012);
    this.armR.fore.add(this.gun);
    this._muzzleObj = new THREE.Object3D();
    this._muzzleObj.position.set(0, -0.175, 0);
    this.gun.add(this._muzzleObj);
    this.gun.visible = false;

    // --- skeleton bound in the rest pose (order must match B indices)
    const bones = [
      this.pelvis, this.spine, this.head,
      this.armL.upper, this.armL.fore, this.armL.hand,
      this.armR.upper, this.armR.fore, this.armR.hand,
      this.legL.thigh, this.legL.shin, this.legL.foot,
      this.legR.thigh, this.legR.shin, this.legR.foot,
    ];
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);

    // --- materials (env-map speculars arrive free via scene.environment)
    const atlas = buildAtlas();
    const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    if (atlas) {
      bodyMat.map = atlas.map;
      bodyMat.roughnessMap = atlas.rough;
    } else {
      bodyMat.color.setHex(0xd39a68);
      bodyMat.roughness = 0.78;
    }
    const blingMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.85 });
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x2b2e33, vertexColors: true, roughness: 0.35, metalness: 0.8 });

    // --- three draw calls total
    const ident = new THREE.Matrix4();
    const body = new THREE.SkinnedMesh(buildBodyGeometry(), bodyMat);
    body.bind(skeleton, ident);
    body.castShadow = true;
    body.receiveShadow = true;
    this.root.add(body);

    const bling = new THREE.SkinnedMesh(buildBlingGeometry(), blingMat);
    bling.bind(skeleton, ident);
    this.root.add(bling);

    const gunMesh = new THREE.Mesh(buildGunGeometry(), gunMat);
    gunMesh.castShadow = true;
    this.gun.add(gunMesh);

    this._meshes = [body, bling, gunMesh];
  }

  setVisible(v) { this.root.visible = !!v; }

  // hard reset of all joints (respawn / vehicle exit)
  snapNeutral() {
    this.phase = 0;
    this.swimPhase = 0;
    this.tilt.rotation.set(0, 0, 0);
    this.pelvis.rotation.set(0, 0, 0);
    this.pelvis.position.set(0, HIP_Y, 0);
    this.spine.rotation.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
    for (const l of [this.legL, this.legR]) {
      l.thigh.rotation.set(0, 0, 0);
      l.shin.rotation.set(0, 0, 0);
      l.foot.rotation.set(0, 0, 0);
    }
    for (const a of [this.armL, this.armR]) {
      a.upper.rotation.set(0, 0, 0);
      a.fore.rotation.set(0, 0, 0);
    }
    this.gun.visible = false;
  }

  // called by Player on touchdown — knees compress, then recover
  notifyLand(amount) {
    this._landAmt = clamp(amount, 0, 1);
    this._landT = 1;
  }

  getMuzzleWorld(target) {
    if (this.gun.visible) this._muzzleObj.getWorldPosition(target);
    else this.armR.hand.getWorldPosition(target);
    return target;
  }

  // o: {mode, speed, run, vy, aim, aimPitch, deathT, t}
  update(dt, o) {
    const T = this._T;
    const t = o.t || 0;

    // --- reset targets to a relaxed neutral
    T.pelvisY = HIP_Y; T.pelvisX = 0; T.pelvisRX = 0; T.pelvisRZ = 0;
    T.spineRX = 0; T.spineRY = 0; T.spineRZ = 0;
    T.headRX = 0; T.headRY = 0; T.headRZ = 0;
    T.tiltRX = 0; T.tiltRZ = 0;
    T.thighLX = 0; T.thighLZ = 0.045; T.thighRX = 0; T.thighRZ = -0.045;
    T.shinLX = 0.07; T.shinRX = 0.07; T.footLX = 0; T.footRX = 0;
    T.upLX = 0; T.upLZ = 0.09; T.upRX = 0; T.upRZ = -0.09;
    T.foreLX = -0.16; T.foreRX = -0.16;
    T.k = 1 - Math.exp(-14 * dt);

    switch (o.mode) {
      case 'move': this._poseMove(dt, o, T); break;
      case 'air': this._poseAir(dt, o, T); break;
      case 'swim': this._poseSwim(dt, o, T); break;
      case 'dead': this._poseDead(dt, o, T); break;
      default: this._poseIdle(t, T, dt); break;
    }

    // --- breathing rides on top of everything alive
    if (o.mode !== 'dead') {
      const br = Math.sin(t * 1.9) * 0.011;
      T.spineRX += br;
    }

    // --- landing compression: knees soak the impact, body recovers
    if (this._landT > 0 && (o.mode === 'move' || o.mode === 'idle')) {
      const env = this._landT * this._landAmt;
      this._landT = Math.max(0, this._landT - dt / 0.26);
      T.pelvisY -= env * 0.15;
      T.thighLX -= env * 0.4;
      T.thighRX -= env * 0.45;
      T.shinLX += env * 0.75;
      T.shinRX += env * 0.8;
      T.spineRX += env * 0.28;
      T.upLZ += env * 0.3;
      T.upRZ -= env * 0.3;
    } else if (o.mode !== 'move' && o.mode !== 'idle') {
      this._landT = 0;
    }

    // --- lean into turns while moving
    if (o.mode === 'move' && o.turn) {
      const lean = clamp(o.turn, -3.5, 3.5) * (0.028 + (o.run || 0) * 0.05);
      T.spineRZ -= lean;
      T.tiltRZ -= lean * 0.35;
    }

    // --- aim overlay: right arm tracks the camera pitch
    const aim = o.aim || 0;
    if (aim > 0.02 && o.mode !== 'swim' && o.mode !== 'dead') {
      // drawing a gun is never lazy, even from a lazy idle
      T.k = Math.max(T.k, 1 - Math.exp(-14 * dt));
      const armX = -PI / 2 + (o.aimPitch || 0);
      T.upRX = T.upRX * (1 - aim) + armX * aim;
      T.upRZ = T.upRZ * (1 - aim) + (-0.05) * aim;
      T.foreRX = T.foreRX * (1 - aim) + (-0.06) * aim;
      // support hand comes up halfway
      T.upLX = T.upLX * (1 - aim) + (-0.55) * aim;
      T.foreLX = T.foreLX * (1 - aim) + (-1.0) * aim;
      T.upLZ = T.upLZ * (1 - aim) + 0.28 * aim;
      T.spineRY = T.spineRY * (1 - aim) + (-0.18) * aim;
      this.gun.visible = aim > 0.15;
    } else {
      this.gun.visible = false;
    }

    this._apply(T);
  }

  _poseIdle(t, T, dt) {
    T.k = 1 - Math.exp(-6 * dt);
    const sway = Math.sin(t * 0.42);
    T.pelvisX = sway * 0.016;
    T.pelvisRZ = sway * 0.032;
    T.pelvisY = HIP_Y + Math.sin(t * 1.9) * 0.004;
    T.spineRZ = -sway * 0.025;
    // lazy look-around, beach-watching
    T.headRY = Math.sin(t * 0.31) * Math.sin(t * 0.13) * 0.6;
    T.headRX = 0.03 + Math.sin(t * 0.23) * 0.045;
    T.upLZ = 0.1 + Math.sin(t * 0.8) * 0.02;
    T.upRZ = -0.1 - Math.sin(t * 0.8 + 1.3) * 0.02;
    T.upLX = Math.sin(t * 0.9 + 1.0) * 0.03;
    T.upRX = Math.sin(t * 0.9) * 0.03;
    // weight on one leg
    T.thighLX = -0.03 + sway * 0.02;
    T.thighRX = -0.03 - sway * 0.02;
  }

  _poseMove(dt, o, T) {
    const run = o.run;
    const spd = o.speed;
    const strideLen = 0.72 + run * 0.85;
    this.phase += dt * (spd / strideLen) * PI;
    const p = this.phase;
    const s = Math.sin(p);
    const s2 = Math.sin(p * 2);

    // footstep on each foot plant (sin zero-crossing)
    const sign = s >= 0 ? 1 : -1;
    if (sign !== this._stepSign) {
      this._stepSign = sign;
      if (this.onFootstep) this.onFootstep(0.35 + run * 0.65);
    }

    const legAmp = 0.5 + run * 0.48;
    const armAmp = 0.42 + run * 0.42;
    const kneeAmp = 0.55 + run * 0.8;

    T.thighRX = -s * legAmp;
    T.thighLX = s * legAmp;
    T.shinRX = 0.12 + Math.max(0, Math.sin(p + 1.15)) * kneeAmp;
    T.shinLX = 0.12 + Math.max(0, Math.sin(p + PI + 1.15)) * kneeAmp;
    T.footRX = -(T.thighRX + T.shinRX) * 0.32;
    T.footLX = -(T.thighLX + T.shinLX) * 0.32;

    // counter-swing arms, elbows tuck at a run
    T.upRX = s * armAmp;
    T.upLX = -s * armAmp;
    T.upLZ = 0.09 + run * 0.08;
    T.upRZ = -0.09 - run * 0.08;
    T.foreRX = -(0.22 + run * 0.95 + Math.max(0, -s) * 0.3);
    T.foreLX = -(0.22 + run * 0.95 + Math.max(0, s) * 0.3);

    // torso: forward lean, vertical bob, hip roll, counter-twist
    T.spineRX = 0.055 + run * 0.24;
    T.spineRY = -s * (0.06 + run * 0.07);
    T.spineRZ = s * 0.03;
    T.pelvisY = HIP_Y - run * 0.03 + s2 * (0.018 + run * 0.038);
    T.pelvisRZ = -s * (0.045 + run * 0.028);
    T.headRX = -(T.spineRX) * 0.65; // keep the gaze level
    T.headRY = s * 0.035;
    T.k = 1 - Math.exp(-15 * dt);
  }

  _poseAir(dt, o, T) {
    // rise=1 → jump tuck; rise=0 → falling spread
    const rise = clamp(((o.vy || 0) + 9) / 17, 0, 1);
    T.thighLX = -0.45 - rise * 0.5;
    T.thighRX = -0.2 - rise * 0.85;
    T.shinLX = 0.5 + rise * 0.95;
    T.shinRX = 0.75 + rise * 0.85;
    T.footLX = 0.25; T.footRX = 0.3;
    T.upLZ = 0.32 + (1 - rise) * 0.6;
    T.upRZ = -0.32 - (1 - rise) * 0.6;
    T.upLX = -0.2 - rise * 0.4;
    T.upRX = -0.28 - rise * 0.3;
    T.foreLX = -0.45; T.foreRX = -0.5;
    T.spineRX = 0.12 + rise * 0.2;
    T.headRX = -0.12;
    T.k = 1 - Math.exp(-10 * dt);
  }

  _poseSwim(dt, o, T) {
    const mv = clamp(o.speed / 1.2, 0, 1);
    this.swimPhase += dt * (2.4 + o.speed * 1.6);
    const q = this.swimPhase;

    T.tiltRX = 0.5 + mv * 0.72;         // near-horizontal at full paddle
    T.tiltRZ = Math.sin(q) * 0.13 * mv; // body roll with the stroke
    T.pelvisY = HIP_Y - 0.05;
    T.headRX = -T.tiltRX * 0.78;        // face out of the water
    T.headRY = Math.sin(q) * 0.12 * mv;

    if (mv > 0.35) {
      // freestyle crawl: continuous windmill, half-cycle offset
      T.upRX = -q;
      T.upLX = -q + PI;
      T.upRZ = -0.25; T.upLZ = 0.25;
      T.foreRX = -0.35; T.foreLX = -0.35;
      const strokeSign = Math.sin(q) >= 0 ? 1 : -1;
      if (strokeSign !== this._strokeSign) {
        this._strokeSign = strokeSign;
        if (this.onStroke) this.onStroke();
      }
      // flutter kick
      T.thighRX = Math.sin(q * 2.6) * 0.32 - 0.12;
      T.thighLX = -Math.sin(q * 2.6) * 0.32 - 0.12;
      T.shinRX = 0.28; T.shinLX = 0.28;
    } else {
      // treading water
      T.upRX = -0.5 + Math.sin(q * 1.4) * 0.25;
      T.upLX = -0.5 - Math.sin(q * 1.4) * 0.25;
      T.upRZ = -0.75; T.upLZ = 0.75;
      T.foreRX = -0.7; T.foreLX = -0.7;
      T.thighRX = -0.35 + Math.sin(q * 1.8) * 0.28;
      T.thighLX = -0.35 - Math.sin(q * 1.8) * 0.28;
      T.shinRX = 0.6; T.shinLX = 0.6;
    }
    T.k = 1 - Math.exp(-8 * dt);
  }

  _poseDead(dt, o, T) {
    const d = o.deathT || 0;
    // crumple: knees buckle, then the body timbers forward around the feet
    T.tiltRX = d * 1.5;
    T.tiltRZ = d * 0.3;
    T.pelvisY = HIP_Y - d * 0.3;
    T.thighLX = -0.4 * d; T.thighRX = -0.12 * d;
    T.shinLX = 0.55 * d; T.shinRX = 0.25 * d;
    T.upLZ = 0.95 * d; T.upRZ = -1.35 * d;
    T.upLX = -0.4 * d; T.upRX = 0.5 * d;
    T.foreLX = -0.3 * d; T.foreRX = -0.15 * d;
    T.headRZ = 0.55 * d; T.headRX = -0.3 * d;
    T.spineRX = 0.25 * d; T.spineRY = 0.3 * d;
    T.k = 1 - Math.exp(-7 * dt);
  }

  // ease every joint toward its target along the shortest angular path
  _apply(T) {
    const k = T.k;
    const p = this.pelvis;
    p.position.y += (T.pelvisY - p.position.y) * k;
    p.position.x += (T.pelvisX - p.position.x) * k;
    this._er(p.rotation, T.pelvisRX, 0, T.pelvisRZ, k);
    this._er(this.spine.rotation, T.spineRX, T.spineRY, T.spineRZ, k);
    this._er(this.head.rotation, T.headRX, T.headRY, T.headRZ, k);
    this._er(this.tilt.rotation, T.tiltRX, 0, T.tiltRZ, k);
    this._er(this.legL.thigh.rotation, T.thighLX, 0, T.thighLZ, k);
    this._er(this.legR.thigh.rotation, T.thighRX, 0, T.thighRZ, k);
    this._er(this.legL.shin.rotation, T.shinLX, 0, 0, k);
    this._er(this.legR.shin.rotation, T.shinRX, 0, 0, k);
    this._er(this.legL.foot.rotation, T.footLX, 0, 0, k);
    this._er(this.legR.foot.rotation, T.footRX, 0, 0, k);
    this._er(this.armL.upper.rotation, T.upLX, 0, T.upLZ, k);
    this._er(this.armR.upper.rotation, T.upRX, 0, T.upRZ, k);
    this._er(this.armL.fore.rotation, T.foreLX, 0, 0, k);
    this._er(this.armR.fore.rotation, T.foreRX, 0, 0, k);
  }

  _er(rot, x, y, z, k) {
    rot.x += wrapPI(x - rot.x) * k;
    rot.y += wrapPI(y - rot.y) * k;
    rot.z += wrapPI(z - rot.z) * k;
  }
}
