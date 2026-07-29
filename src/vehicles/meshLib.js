// Low-level procedural mesh helpers: vertex-colored merged geometry from simple parts.
// A merged body carries THREE per-vertex channels: color (paint), normal (smooth chamfers
// from roundedBox) and a constant-per-part UV that indexes a 4-texel DataTexture used as
// roughnessMap+metalnessMap — so ONE draw call mixes glossy paint, chrome, matte trim
// and satin decals. AO is baked into vertex colors (bakeAO).
import * as THREE from 'three';

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3(1, 1, 1);
const _p = new THREE.Vector3();
const _c = new THREE.Color();

// Finish indices → texels of finishTexture() (G = roughness, B = metalness).
export const F = { PAINT: 0, CHROME: 1, MATTE: 2, SATIN: 3 };

let _finishTex = null;
export function finishTexture() {
  if (_finishTex) return _finishTex;
  const d = new Uint8Array([
    255, 66, 31, 255,   // PAINT  rough .26 metal .12 — env speculars pop on body color
    255, 20, 255, 255,  // CHROME rough .08 metal 1.0 — bumpers, trim, rims
    255, 244, 0, 255,   // MATTE  rough .96 metal 0   — rubber, plastics, interior
    255, 122, 20, 255,  // SATIN  rough .48 metal .08 — decals, livery stripes
  ]);
  _finishTex = new THREE.DataTexture(d, 4, 1, THREE.RGBAFormat);
  _finishTex.magFilter = THREE.NearestFilter;
  _finishTex.minFilter = THREE.NearestFilter;
  _finishTex.generateMipmaps = false;
  _finishTex.needsUpdate = true;
  return _finishTex;
}

// A "part" = { geo, matrix, color, shade, finish } — consumed (disposed) by mergeParts.
export function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shade = 1, finish = F.PAINT) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  const m = new THREE.Matrix4().compose(_p, _q, _s);
  return { geo, matrix: m, color, shade, finish };
}

export function box(w, h, d) { return new THREE.BoxGeometry(w, h, d); }

export function cyl(rTop, rBot, h, seg = 10) {
  return new THREE.CylinderGeometry(rTop, rBot, h, seg);
}

export function disc(r, seg = 10, thetaStart = 0, thetaLength = Math.PI * 2) {
  return new THREE.CircleGeometry(r, seg, thetaStart, thetaLength);
}

export function torus(R, tube, radSeg = 6, tubSeg = 10, arc = Math.PI * 2) {
  return new THREE.TorusGeometry(R, tube, radSeg, tubSeg, arc);
}

// Rounded box: subdivided BoxGeometry whose outer grid ring is remapped to sit exactly at
// the rounding boundary, then edge/corner verts are projected onto the radius-r rounding
// surface with TRUE smooth normals. Faces stay perfectly flat; edges read as die-cast
// chamfers/curves. seg=3 → tight single-strip chamfer (108 tris). seg=6 + soft=1/3 →
// two-strip arc for hero shells (432 tris).
export function roundedBox(w, h, d, r, seg = 3, soft) {
  const half = [w / 2, h / 2, d / 2];
  r = Math.min(r, half[0] * 0.96, half[1] * 0.96, half[2] * 0.96);
  const s = soft ?? (seg - 2) / seg;
  const g = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg);
  const pos = g.attributes.position, nor = g.attributes.normal;
  const inner = [half[0] - r, half[1] - r, half[2] - r];
  const q = [0, 0, 0], cl = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    const u = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    for (let a = 0; a < 3; a++) {
      const t = Math.abs(u[a]) * 2;
      const sg = u[a] < 0 ? -1 : 1;
      q[a] = sg * (t <= s ? inner[a] * (t / s) : inner[a] + r * 2 * ((t - s) / (1 - s)));
      cl[a] = Math.max(-inner[a], Math.min(inner[a], q[a]));
    }
    const dx = q[0] - cl[0], dy = q[1] - cl[1], dz = q[2] - cl[2];
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    const nx = dx / len, ny = dy / len, nz = dz / len;
    pos.setXYZ(i, cl[0] + nx * r, cl[1] + ny * r, cl[2] + nz * r);
    nor.setXYZ(i, nx, ny, nz);
  }
  return g;
}

// Trapezoid prism (kept for compatibility): base w×d at y=0, top tw wide, inset fi at +Z
// and bi at -Z, height h.
export function prism(w, d, h, fi, bi, tw) {
  const hw = w / 2, hd = d / 2, ht = tw / 2;
  const b0 = [-hw, 0, -hd], b1 = [hw, 0, -hd], b2 = [hw, 0, hd], b3 = [-hw, 0, hd];
  const t0 = [-ht, h, -hd + bi], t1 = [ht, h, -hd + bi], t2 = [ht, h, hd - fi], t3 = [-ht, h, hd - fi];
  const pos = [];
  const quad = (a, b, c, d2) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d2); };
  quad(b3, b2, t2, t3); quad(b1, b0, t0, t1); quad(b0, b3, t3, t0);
  quad(b2, b1, t1, t2); quad(t3, t2, t1, t0); quad(b0, b1, b2, b3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// Merge parts into one non-indexed BufferGeometry with position/normal/color/uv.
// uv is constant per part → finish texel center. Colors converted sRGB→linear ONCE
// (ColorManagement handles it in Color.set).
export function mergeParts(parts) {
  const geos = [];
  let total = 0;
  for (const pt of parts) {
    let g = pt.geo.index ? pt.geo.toNonIndexed() : pt.geo;
    if (g !== pt.geo) pt.geo.dispose();
    g.applyMatrix4(pt.matrix);
    geos.push({ g, color: pt.color, shade: pt.shade ?? 1, finish: pt.finish ?? F.PAINT });
    total += g.attributes.position.count;
  }
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let o = 0;
  for (const { g, color, shade, finish } of geos) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    _c.set(color).multiplyScalar(shade);
    const fu = (finish + 0.5) / 4;
    for (let i = 0; i < n; i++) {
      col[(o + i) * 3] = _c.r; col[(o + i) * 3 + 1] = _c.g; col[(o + i) * 3 + 2] = _c.b;
      uv[(o + i) * 2] = fu; uv[(o + i) * 2 + 1] = 0.5;
    }
    o += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

// Concatenate merged geometries (position/normal/color/uv), disposing inputs.
// Returns the merged geo; callers track vertex offsets for range painting.
export function concatGeos(geos) {
  let total = 0;
  for (const g of geos) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let o = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    uv.set(g.attributes.uv.array, o * 2);
    o += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

// Cheap baked AO + sky bounce: darken verts toward the ground (wells, rockers, under
// bumpers), brighten up-facing surfaces a touch. One-time bake on merged body geometry.
export function bakeAO(geo, yLow = 0.24, yHigh = 0.9, floor = 0.62) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, col = geo.attributes.color;
  const span = Math.max(1e-4, yHigh - yLow);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, (pos.getY(i) - yLow) / span));
    const f = (floor + (1 - floor) * t) * (1 + 0.09 * Math.max(0, nor.getY(i)));
    col.setXYZ(i,
      Math.min(1, col.getX(i) * f),
      Math.min(1, col.getY(i) * f),
      Math.min(1, col.getZ(i) * f));
  }
  return geo;
}

// Wheel: torus tire (real sidewall bulge) + chrome rim lip + dark face + 6-spoke star +
// hub nut. Axisymmetric about +X (mesh.rotation.x spins it, spokes visibly rotate).
const wheelCache = new Map();
export function wheelGeo(r, w) {
  const key = `${r}|${w}`;
  if (wheelCache.has(key)) return wheelCache.get(key);
  const tube = Math.min(r * 0.32, w * 0.62);
  const R = r - tube;
  const rimR = R - tube * 0.1;
  const faceR = rimR * 0.8;
  const parts = [
    part(torus(R, tube, 7, 14), 0x141518, 0, 0, 0, 0, Math.PI / 2, 0, 1, F.MATTE),
    part(cyl(rimR, rimR, w * 0.62, 12), 0xd9dde2, 0, 0, 0, 0, 0, Math.PI / 2, 1, F.CHROME),
    part(cyl(faceR, faceR, w * 0.7, 12), 0x17181b, 0, 0, 0, 0, 0, Math.PI / 2, 1, F.MATTE),
  ];
  for (let i = 0; i < 3; i++) { // 3 diametric bars = 6 spokes per face
    parts.push(part(box(w * 0.76, faceR * 1.9, faceR * 0.34), 0xcdd2d9, 0, 0, 0, (i * Math.PI) / 3, 0, 0, 1, F.CHROME));
  }
  parts.push(part(cyl(faceR * 0.24, faceR * 0.24, w * 0.82, 6), 0xe4e8ee, 0, 0, 0, 0, 0, Math.PI / 2, 1, F.CHROME));
  const g = mergeParts(parts);
  wheelCache.set(key, g);
  return g;
}

// Small canvas texture with bold centered text (taxi roof sign, bus route).
export function textTexture(text, bg, fg, w = 128, h = 64, font = 'bold 44px Arial') {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fg; ctx.font = font;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
}

// Sign box for text textures (taxi roof sign). A plain textured box paints the text on
// all six faces — the top face reads 180°-rotated ("IXAT") from the chase camera and the
// sides show it squished. Here the text appears ONLY on the front (+Z) and back (-Z)
// faces, each with UVs oriented to read left-to-right from outside (back face gets a
// mirrored U); every other face samples one blank background texel of the same texture.
// One material, one draw call, no extra planes, no z-fighting.
export function signBoxGeo(w, h, d, blankU = 0.03, blankV = 0.03) {
  const g = new THREE.BoxGeometry(w, h, d);
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nz = nor.getZ(i);
    if (Math.abs(nz) > 0.5) {
      // +Z front: u = 0.5 + x/w. -Z back: u = 0.5 - x/w (screen-right is -X from behind).
      uv.setXY(i, 0.5 + (nz > 0 ? 1 : -1) * (pos.getX(i) / w), 0.5 + pos.getY(i) / h);
    } else {
      uv.setXY(i, blankU, blankV); // flat background color, no text
    }
  }
  return g;
}
