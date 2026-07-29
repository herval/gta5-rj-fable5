// Low-level procedural mesh helpers: vertex-colored merged geometry from simple parts.
import * as THREE from 'three';

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3(1, 1, 1);
const _p = new THREE.Vector3();
const _c = new THREE.Color();

// A "part" = { geo, matrix, color, shade } — consumed (disposed) by mergeParts.
export function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shade = 1) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  const m = new THREE.Matrix4().compose(_p, _q, _s);
  return { geo, matrix: m, color, shade };
}

export function box(w, h, d) { return new THREE.BoxGeometry(w, h, d); }

export function cyl(rTop, rBot, h, seg = 10) {
  return new THREE.CylinderGeometry(rTop, rBot, h, seg);
}

// Trapezoid prism (car glasshouse): base w×d at y=0, top tw wide, inset fi at +Z (windshield)
// and bi at -Z (rear glass), height h. Winding verified outward; flat normals after merge.
export function prism(w, d, h, fi, bi, tw) {
  const hw = w / 2, hd = d / 2, ht = tw / 2;
  const b0 = [-hw, 0, -hd], b1 = [hw, 0, -hd], b2 = [hw, 0, hd], b3 = [-hw, 0, hd];
  const t0 = [-ht, h, -hd + bi], t1 = [ht, h, -hd + bi], t2 = [ht, h, hd - fi], t3 = [-ht, h, hd - fi];
  const pos = [];
  const quad = (a, b, c, d2) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d2); };
  quad(b3, b2, t2, t3); // front (+Z)
  quad(b1, b0, t0, t1); // back (-Z)
  quad(b0, b3, t3, t0); // -X side
  quad(b2, b1, t1, t2); // +X side
  quad(t3, t2, t1, t0); // top
  quad(b0, b1, b2, b3); // bottom
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// Merge parts into one non-indexed BufferGeometry with position/normal/color.
export function mergeParts(parts) {
  const geos = [];
  let total = 0;
  for (const pt of parts) {
    let g = pt.geo.index ? pt.geo.toNonIndexed() : pt.geo;
    if (g !== pt.geo) pt.geo.dispose();
    g.applyMatrix4(pt.matrix);
    geos.push({ g, color: pt.color, shade: pt.shade ?? 1 });
    total += g.attributes.position.count;
  }
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const { g, color, shade } of geos) {
    const pa = g.attributes.position.array, na = g.attributes.normal.array;
    pos.set(pa, o * 3);
    nor.set(na, o * 3);
    _c.set(color).multiplyScalar(shade).convertSRGBToLinear();
    for (let i = 0; i < g.attributes.position.count; i++) {
      col[(o + i) * 3] = _c.r; col[(o + i) * 3 + 1] = _c.g; col[(o + i) * 3 + 2] = _c.b;
    }
    o += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

// Wheel: dark tire + bright hub, axis along +X (mesh.rotation.x spins it).
const wheelCache = new Map();
export function wheelGeo(r, w) {
  const key = `${r}|${w}`;
  if (wheelCache.has(key)) return wheelCache.get(key);
  const g = mergeParts([
    part(cyl(r, r, w, 12), 0x18181b, 0, 0, 0, 0, 0, Math.PI / 2),
    part(cyl(r * 0.52, r * 0.52, w + 0.04, 8), 0x969ca6, 0, 0, 0, 0, 0, Math.PI / 2),
  ]);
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
