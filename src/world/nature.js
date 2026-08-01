// nature.js — palms, jungle canopy, and the favela climbing its morro.
// The palm is the star of the orla: a gently bent, ring-banded tapered trunk
// with coconuts, crowned by eight arched drooping fronds (serrated alpha-tested
// strips), each palm leaning its own way — still just TWO instanced draws.
// NOTE: the shared rand() call sequence is preserved verbatim (spot placement,
// per-instance yaw) so favela/jungle layouts and all AABBs stay byte-identical.
// New visual randomness runs on a private makePrng stream.
import * as THREE from 'three';
import { groundHeight, hillHeight, coastalX, rand, randRange, makePrng, HILLS } from './terrain.js';
import { mergeGeoms, bakeModelToGeometry } from './geometry.js';
import { makeFrondTexture, makeFavelaTexture } from './textures.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function setInst(mesh, i, x, y, z, ry, sx, sy, sz) {
  _e.set(0, ry, 0);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  _m.compose(_p, _q, _s);
  mesh.setMatrixAt(i, _m);
}

function nearPolyline(x, z, pts, dist) {
  const d2 = dist * dist;
  for (let i = 0; i < pts.length; i++) {
    const dx = x - pts[i].x, dz = z - pts[i].z;
    if (dx * dx + dz * dz < d2) return true;
  }
  return false;
}

// append a THREE geometry into a triangle-soup sink with a flat color
function appendGeo(sink, geo, dx, dy, dz, cr, cg, cb) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, no = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    sink.pos.push(p.getX(i) + dx, p.getY(i) + dy, p.getZ(i) + dz);
    sink.nor.push(no.getX(i), no.getY(i), no.getZ(i));
    sink.uv.push(0, 0);
    sink.col.push(cr, cg, cb);
  }
}

function sinkGeo(sink) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(sink.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(sink.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(sink.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(sink.col, 3));
  return g;
}

// Kenney's mint-teal foliage / salmon bark read as candy — remap baked vertex
// colors to the carioca palette with per-vertex variation so surfaces don't
// render flat. Verts where green dominates are foliage → green ramp; the rest
// go to `other` (bark brown, granite gray...) or stay untouched when null
// (flower petals).
function remapKenneyColors(geo, foliage, foliageDark, other, otherDark) {
  const fol = new THREE.Color(foliage), folD = new THREE.Color(foliageDark);
  const oth = other !== null ? new THREE.Color(other) : null;
  const othD = other !== null ? new THREE.Color(otherDark) : null;
  const c = new THREE.Color();
  const col = geo.attributes.color, pos = geo.attributes.position;
  for (let i = 0; i < col.count; i++) {
    const isLeaf = col.getY(i) > col.getX(i);
    if (!isLeaf && !oth) continue;
    const j = 0.5 + 0.5 * Math.sin(pos.getX(i) * 12.9 + pos.getY(i) * 7.7 + pos.getZ(i) * 5.3);
    c.copy(isLeaf ? fol : oth).lerp(isLeaf ? folD : othD, j * 0.55);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  return geo;
}

// ---------------------------------------------------------------------------
// Asset palms — Kenney Nature Kit models (CC0), instanced per variant.
// Same spots, same aabbs, and crucially the SAME shared-rand() call count as
// the procedural path so every other scatter in the world stays put.
function buildPalmsGLB(spots, pr, assets) {
  const VARIANTS = ['palm-detail-tall', 'palm-tall', 'palm-bend', 'palm'];
  const defs = [];
  for (const key of VARIANTS) {
    const model = assets.model(key);
    if (!model) continue;
    const geo = bakeModelToGeometry(model);
    remapKenneyColors(geo, 0x3d8a3a, 0x2c6b2e, 0x8a6d4a, 0x6b543a);
    geo.computeBoundingBox();
    const h = Math.max(0.1, geo.boundingBox.max.y - geo.boundingBox.min.y);
    defs.push({ key, geo, norm: 8.4 / h, idxs: [] });
  }
  if (!defs.length) return null;

  // deterministic variant pick per spot (private stream)
  const picks = [];
  for (let i = 0; i < spots.length; i++) {
    // the orla rows favor the tall/bent silhouettes, hills get the shorter mix
    const r = pr();
    const vi = (r * r * defs.length) | 0;
    picks.push(Math.min(vi, defs.length - 1));
    defs[picks[i]].idxs.push(i);
  }

  const group = new THREE.Group();
  const aabbs = [];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const meshes = defs.map((d) => {
    const im = new THREE.InstancedMesh(d.geo, mat, d.idxs.length);
    im.castShadow = true;
    im.receiveShadow = false;
    group.add(im);
    return im;
  });
  const slot = defs.map(() => 0);
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    const y = groundHeight(s.x, s.z);
    const ry = rand() * Math.PI * 2; // shared stream — same call count as before
    const leanA = pr() * Math.PI * 2, lean = 0.02 + pr() * 0.06;
    const sy = s.s * (0.92 + pr() * 0.18);
    const d = defs[picks[i]];
    const k = d.norm;
    _e.set(Math.sin(leanA) * lean, ry, Math.cos(leanA) * lean);
    _q.setFromEuler(_e);
    _p.set(s.x, y - 0.05, s.z);
    _s.set(s.s * k, sy * k, s.s * k);
    _m.compose(_p, _q, _s);
    meshes[picks[i]].setMatrixAt(slot[picks[i]]++, _m);
    aabbs.push({ minX: s.x - 0.4, maxX: s.x + 0.4, minZ: s.z - 0.4, maxZ: s.z + 0.4, height: 9 * s.s });
  }
  for (const m of meshes) m.instanceMatrix.needsUpdate = true;
  return { group, aabbs };
}

// ---------------------------------------------------------------------------
// Palms — curved trunk + arched frond crown, instanced twice with shared transforms.
export function buildPalms(avoid, assets) {
  const spots = [];

  // the classic double row along the calçadão
  for (let z = -600; z <= 780; z += 26) {
    spots.push({ x: coastalX(z) + 10.5, z: z + randRange(-2, 2), s: randRange(0.95, 1.25) });
    if (z % 52 === 0) spots.push({ x: coastalX(z) + 30, z: z + 13, s: randRange(0.85, 1.1) });
  }
  // downtown corners & the Lapa plaza
  for (let i = 0; i < 90; i++) {
    const x = randRange(-380, 540), z = randRange(-460, 460);
    if (nearPolyline(x, z, avoid.roadPts, 10)) continue;
    if (hillHeight(x, z) > 5) continue;
    spots.push({ x, z, s: randRange(0.8, 1.15) });
  }
  for (let i = 0; i < 14; i++) {
    spots.push({ x: randRange(20, 150), z: randRange(-228, -204), s: randRange(0.9, 1.2) });
  }
  // scattered on lower hill slopes
  for (let i = 0; i < 160; i++) {
    const x = randRange(-1050, 700), z = randRange(-1050, 1050);
    const h = hillHeight(x, z);
    if (h < 4 || h > 60) continue;
    if (groundHeight(x, z) < 1) continue;
    if (nearPolyline(x, z, avoid.hillPts, 9)) continue;
    spots.push({ x, z, s: randRange(0.9, 1.3) });
  }

  const n = spots.length;
  const pr = makePrng(0x50A17A); // decorative stream — rand() untouched

  // asset path (CONTRACT v2) — falls through to procedural palms when missing
  if (assets && assets.has && assets.has('palm-tall')) {
    const glb = buildPalmsGLB(spots, pr, assets);
    if (glb) return glb;
  }

  // ---- trunk: bent tapered tube with leaf-scar banding + coconuts ----------
  const RINGS = 8, RAD = 7, TH = 7.6, BEND = 1.35;
  const tSink = { pos: [], nor: [], uv: [], col: [] };
  const cBark = new THREE.Color(0x8a6d4a);
  const rings = [];
  for (let i = 0; i < RINGS; i++) {
    const tt = i / (RINGS - 1);
    rings.push({
      y: tt * TH,
      cx: BEND * tt * tt, // the signature carioca lean
      r: 0.17 - 0.06 * tt + 0.10 * Math.pow(Math.max(0, 1 - tt * 5), 2), // base flare → taper
      // ring banding + ground AO at the foot, brightening upward
      sh: (i === 0 ? 0.55 : 0.78 + 0.26 * tt) * (i % 2 ? 0.88 : 1.0) * (1 + 0.05 * Math.sin(i * 2.7)),
    });
  }
  const NY = 0.14; // slight upward normal tilt softens the tube shading
  function trunkVert(R, a, jw) {
    const nl = Math.hypot(Math.cos(a), NY, Math.sin(a));
    tSink.pos.push(R.cx + Math.cos(a) * R.r, R.y, Math.sin(a) * R.r);
    tSink.nor.push(Math.cos(a) / nl, NY / nl, Math.sin(a) / nl);
    tSink.uv.push(0, 0);
    const s = R.sh * jw;
    tSink.col.push(cBark.r * s, cBark.g * s, cBark.b * s);
  }
  for (let i = 0; i < RINGS - 1; i++) {
    const A = rings[i], B = rings[i + 1];
    for (let j = 0; j < RAD; j++) {
      const a0 = (j / RAD) * Math.PI * 2, a1 = ((j + 1) / RAD) * Math.PI * 2;
      const j0 = 1 + 0.05 * Math.sin(j * 2.4 + i), j1 = 1 + 0.05 * Math.sin((j + 1) * 2.4 + i);
      trunkVert(A, a0, j0); trunkVert(B, a1, j1); trunkVert(A, a1, j1);
      trunkVert(A, a0, j0); trunkVert(B, a0, j0); trunkVert(B, a1, j1);
    }
  }
  { // top cap
    const T = rings[RINGS - 1];
    for (let j = 0; j < RAD; j++) {
      const a0 = (j / RAD) * Math.PI * 2, a1 = ((j + 1) / RAD) * Math.PI * 2;
      tSink.pos.push(T.cx, T.y + 0.06, 0,
        T.cx + Math.cos(a1) * T.r, T.y, Math.sin(a1) * T.r,
        T.cx + Math.cos(a0) * T.r, T.y, Math.sin(a0) * T.r);
      for (let k = 0; k < 3; k++) {
        tSink.nor.push(0, 1, 0);
        tSink.uv.push(0, 0);
        tSink.col.push(cBark.r * 0.9, cBark.g * 0.9, cBark.b * 0.9);
      }
    }
  }
  // coconut cluster tucked under the crown
  const coco = new THREE.SphereGeometry(0.17, 6, 5);
  appendGeo(tSink, coco, BEND + 0.26, TH - 0.28, 0.10, 0.196, 0.137, 0.078);
  appendGeo(tSink, coco, BEND - 0.10, TH - 0.34, 0.28, 0.230, 0.163, 0.094);
  appendGeo(tSink, coco, BEND - 0.14, TH - 0.24, -0.24, 0.176, 0.120, 0.070);
  const trunkGeo = sinkGeo(tSink);
  const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, n);
  trunks.castShadow = true;

  // ---- crown: 8 arched, drooping, serrated frond strips --------------------
  const cSink = { pos: [], nor: [], uv: [], col: [] };
  const topX = BEND + 0.05, topY = TH + 0.18;
  const FRONDS = 8, SEG = 6;
  for (let k = 0; k < FRONDS; k++) {
    const a = (k / FRONDS) * Math.PI * 2 + (pr() - 0.5) * 0.5;
    const L = 3.2 + pr() * 1.0;          // frond length
    const A = 0.55 + pr() * 0.20;        // initial climb
    const B = A + 0.35 + pr() * 0.18;    // total droop (tip falls below the crown)
    const fb = 0.85 + pr() * 0.30;       // per-frond brightness
    const dx = Math.cos(a), dz = Math.sin(a);
    const sx = -dz, sz = dx;             // strip side direction
    const P = [];
    for (let i = 0; i <= SEG; i++) {
      const s = i / SEG;
      P.push({
        x: topX + dx * L * s,
        y: topY + L * (A * s - B * s * s),
        z: dz * L * s,
        hw: 0.10 + 0.46 * Math.pow(Math.sin(Math.PI * Math.min(s, 0.999)), 0.7),
        s,
      });
    }
    for (let i = 0; i <= SEG; i++) { // smooth per-row normals along the arc
      const p0 = P[Math.max(0, i - 1)], p1 = P[Math.min(SEG, i + 1)];
      const tx = p1.x - p0.x, ty = p1.y - p0.y, tz = p1.z - p0.z;
      let nx = -sz * ty, ny = sz * tx - sx * tz, nz = sx * ty;
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const nl = Math.hypot(nx, ny, nz) || 1;
      P[i].nx = nx / nl; P[i].ny = ny / nl; P[i].nz = nz / nl;
    }
    function frondVert(row, side) {
      cSink.pos.push(row.x + sx * row.hw * side, row.y, row.z + sz * row.hw * side);
      cSink.nor.push(row.nx, row.ny, row.nz);
      cSink.uv.push(row.s, side > 0 ? 1 : 0);
      // dark at the crown, sun-bleached warm at the tip
      const sh = fb * (0.52 + 0.53 * Math.min(1, row.s * 2.0));
      cSink.col.push(sh * (1 + 0.12 * row.s), sh * (1 + 0.03 * row.s), sh * (1 - 0.10 * row.s));
    }
    for (let i = 0; i < SEG; i++) {
      const r0 = P[i], r1 = P[i + 1];
      frondVert(r0, -1); frondVert(r0, 1); frondVert(r1, 1);
      frondVert(r0, -1); frondVert(r1, 1); frondVert(r1, -1);
    }
  }
  const crownGeo = sinkGeo(cSink);
  const crownMat = new THREE.MeshStandardMaterial({
    map: makeFrondTexture(), alphaTest: 0.45, side: THREE.DoubleSide,
    vertexColors: true, roughness: 0.7, metalness: 0,
  });
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, n);

  const aabbs = [];
  for (let i = 0; i < n; i++) {
    const s = spots[i];
    const y = groundHeight(s.x, s.z);
    const ry = rand() * Math.PI * 2; // shared stream — same call count as before
    const leanA = pr() * Math.PI * 2, lean = 0.02 + pr() * 0.09;
    const sy = s.s * (0.92 + pr() * 0.18);
    _e.set(Math.sin(leanA) * lean, ry, Math.cos(leanA) * lean);
    _q.setFromEuler(_e);
    _p.set(s.x, y - 0.06, s.z);
    _s.set(s.s, sy, s.s);
    _m.compose(_p, _q, _s);
    trunks.setMatrixAt(i, _m);
    crowns.setMatrixAt(i, _m);
    aabbs.push({ minX: s.x - 0.4, maxX: s.x + 0.4, minZ: s.z - 0.4, maxZ: s.z + 0.4, height: 9 * s.s });
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;

  const group = new THREE.Group();
  group.add(trunks, crowns);
  return { group, aabbs };
}

// ---------------------------------------------------------------------------
// Jungle canopy on the morros — Tijuca-forest green blobs, cheap and lush.
export function buildJungle(avoid) {
  const spots = [];
  for (let i = 0; i < 1700; i++) {
    const x = randRange(-1080, 950), z = randRange(-1080, 1080);
    const h = hillHeight(x, z);
    if (h < 6) continue;
    const g = groundHeight(x, z);
    if (g < 1) continue;
    // bare granite tops of Sugarloaf stay bare
    let rocky = 0;
    for (const H of HILLS) {
      if (!H.rock || H.rock < 0.5) continue;
      const dx = x - H.x, dz = z - H.z;
      if (dx * dx + dz * dz < H.s * H.s * 1.1) rocky = 1;
    }
    if (rocky && rand() < 0.8) continue;
    if (nearPolyline(x, z, avoid.hillPts, 8)) continue;
    spots.push({ x, z, s: randRange(0.7, 1.6) });
  }
  const n = spots.length;
  const geo = mergeGeoms([
    { geo: new THREE.CylinderGeometry(0.25, 0.35, 2.4, 5), matrix: new THREE.Matrix4().makeTranslation(0, 1.2, 0) },
    { geo: new THREE.SphereGeometry(2.6, 7, 6), matrix: new THREE.Matrix4().makeScale(1, 0.75, 1).setPosition(0, 3.6, 0) },
  ]);
  { // canopy AO: shadowed underside → sunlit top; dark trunk
    const p = geo.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const s = y < 1.7 ? 0.5 : 0.58 + 0.5 * Math.min(1, Math.max(0, (y - 1.9) / 3.2));
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = s;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const s = spots[i];
    setInst(mesh, i, s.x, groundHeight(s.x, s.z) - 0.3, s.z, rand() * Math.PI * 2, s.s, s.s * randRange(0.85, 1.2), s.s);
    c.setHSL(0.3 + rand() * 0.06, 0.5 + rand() * 0.25, 0.22 + rand() * 0.14);
    mesh.setColorAt(i, c);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  const group = new THREE.Group();
  group.add(mesh);
  return { group };
}

// ---------------------------------------------------------------------------
// Favela — hundreds of stacked painted-masonry boxes climbing the morro,
// windows that glow warm at night (the sparkling hillside of Rio).
export function buildFavela(avoid) {
  const cx = -620, cz = 560;
  const tex = makeFavelaTexture();
  const boxes = [];
  // mostly brick & warm masonry, with the vivid painted houses sprinkled in
  const palette = [
    0xc2593f, 0xc2593f, 0xd9784a, 0xd9784a, 0xb8b0a0, 0xcc6f45, 0xb35437,
    0xd94f30, 0xe8873a, 0xf2c33d, 0x69a84f, 0x3f8fbf, 0xe86a8a, 0x50bfa0, 0x7f9fd0,
  ];

  for (let i = 0; i < 4200 && boxes.length < 950; i++) {
    const a = rand() * Math.PI * 2;
    const r = 16 + Math.pow(rand(), 0.9) * 178;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r * 0.95;
    const hh = hillHeight(x, z);
    if (hh < 4 || hh > 71.2) continue;
    if (nearPolyline(x, z, avoid.favelaPts, 9)) continue;
    const w = randRange(3.4, 6.2), d = randRange(3.4, 6.2);
    const floors = rand() < 0.55 ? 1 : 2;
    boxes.push({ x, z, w, d, h: floors * randRange(2.7, 3.2), ry: -a + randRange(-0.3, 0.3) });
  }

  const maxStacks = Math.floor(boxes.length * 0.3);
  const n = boxes.length + maxStacks;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  { // ground-contact AO baked into the unit box (grounds every shack for free)
    const p = geo.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const s = 0.70 + 0.38 * (p.getY(i) + 0.5);
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = s;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const mat = new THREE.MeshLambertMaterial({
    map: tex.map, emissiveMap: tex.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0,
    vertexColors: true, // baked AO (windows stay bright — emissive is untinted)
  });
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  const c = new THREE.Color();
  const aabbs = [];
  let idx = 0;

  function place(b, yBase) {
    if (idx >= n) return; // never write past the instance buffer
    const y = yBase + b.h / 2;
    setInst(mesh, idx, b.x, y, b.z, b.ry, b.w, b.h, b.d);
    c.setHex(palette[(rand() * palette.length) | 0]);
    c.offsetHSL(randRange(-0.02, 0.02), 0, randRange(-0.06, 0.06));
    mesh.setColorAt(idx, c);
    idx++;
  }

  let stacks = 0;
  for (const b of boxes) {
    const ground = groundHeight(b.x, b.z);
    place(b, ground - 0.6);
    const half = Math.max(b.w, b.d) / 2 + 0.3;
    aabbs.push({ minX: b.x - half, maxX: b.x + half, minZ: b.z - half, maxZ: b.z + half, height: b.h + 1 });
    // sometimes a smaller laje-room stacked on top, offset — the favela silhouette
    // (stacks draw from their own budget so base boxes always fit the buffer)
    if (stacks < maxStacks && rand() < 0.3 && ++stacks) {
      place({
        x: b.x + randRange(-0.8, 0.8), z: b.z + randRange(-0.8, 0.8),
        w: b.w * 0.7, d: b.d * 0.7, h: randRange(2.4, 2.9), ry: b.ry,
      }, ground - 0.6 + b.h);
    }
  }
  mesh.count = idx;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = true;

  const group = new THREE.Group();
  group.add(mesh);
  function setNight(t) { mat.emissiveIntensity = t * 1.1; }
  const landmark = { x: cx, y: groundHeight(cx, cz), z: cz, name: 'Morro Dois Corações' };
  return { group, aabbs, setNight, landmark };
}

// ---------------------------------------------------------------------------
// Garden garnish — Kenney bushes/flowers/rocks (CC0) sprinkled where cariocas
// would plant them: calçadão planters, the Lapa plaza, downtown park fringes,
// granite boulders at the Sugarloaf shore. Pure decoration (no AABBs except
// the big rocks), private prng, skipped entirely without assets.
export function buildGarden(avoid, assets) {
  if (!assets || !assets.has || !assets.has('bush')) return null;
  const pr = makePrng(0xF10A5);
  const group = new THREE.Group();
  const aabbs = [];

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const mk = (key, spots, normH, opts = {}) => {
    if (!spots.length) return;
    const model = assets.model(key);
    if (!model) return;
    const geo = bakeModelToGeometry(model);
    remapKenneyColors(geo, opts.leaf ?? 0x4a9440, opts.leafDark ?? 0x2f6f33, opts.other ?? null, opts.otherDark ?? null);
    geo.computeBoundingBox();
    const h = Math.max(0.05, geo.boundingBox.max.y - geo.boundingBox.min.y);
    const norm = normH / h;
    const im = new THREE.InstancedMesh(geo, mat, spots.length);
    im.castShadow = !!opts.shadow;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const k = norm * s.s;
      setInst(im, i, s.x, groundHeight(s.x, s.z) - 0.03, s.z, pr() * Math.PI * 2, k, k * (0.9 + pr() * 0.2), k);
      if (opts.collide) {
        const half = normH * s.s * 0.5;
        aabbs.push({ minX: s.x - half, maxX: s.x + half, minZ: s.z - half, maxZ: s.z + half, height: normH * s.s });
      }
    }
    im.instanceMatrix.needsUpdate = true;
    group.add(im);
  };

  // calçadão planter row — bushes between the palm pairs (the seaward strip
  // belongs to beach chairs now, not shrubs)
  const bushes = [], bushesBig = [], flowers = [[], [], []];
  for (let z = -590; z <= 770; z += 26) {
    if (pr() < 0.7) bushes.push({ x: coastalX(z) + 10.5 + (pr() - 0.5) * 2, z: z + 13, s: 0.8 + pr() * 0.5 });
    if (pr() < 0.35) bushesBig.push({ x: coastalX(z) + 12 + (pr() - 0.5) * 2, z: z + 20 + (pr() - 0.5) * 6, s: 0.9 + pr() * 0.5 });
  }
  // Lapa plaza flower beds + downtown park strips
  for (let i = 0; i < 60; i++) {
    const x = 24 + pr() * 122, z = -226 + pr() * 20;
    flowers[(pr() * 3) | 0].push({ x, z, s: 0.9 + pr() * 0.7 });
  }
  const tufts = [];
  for (let i = 0; i < 380; i++) {
    const x = -380 + pr() * 920, z = -460 + pr() * 920;
    if (nearPolyline(x, z, avoid.roadPts, 9.5)) continue;
    if (hillHeight(x, z) > 4 || groundHeight(x, z) < 0.2) continue;
    const r = pr();
    if (r < 0.4) bushes.push({ x, z, s: 0.7 + pr() * 0.6 });
    else if (r < 0.52) bushesBig.push({ x, z, s: 0.8 + pr() * 0.5 });
    else if (r < 0.78) flowers[(pr() * 3) | 0].push({ x, z, s: 0.9 + pr() * 0.6 });
    else tufts.push({ x, z, s: 0.8 + pr() * 0.8 });
  }
  // grass tufts soften the hill fringes where lawn meets morro
  for (let i = 0; i < 260; i++) {
    const x = -1050 + pr() * 1700, z = -1050 + pr() * 2100;
    const h = hillHeight(x, z);
    if (h < 2 || h > 40) continue;
    if (groundHeight(x, z) < 0.5) continue;
    if (nearPolyline(x, z, avoid.hillPts, 8)) continue;
    tufts.push({ x, z, s: 0.9 + pr() * 1.0 });
  }
  // granite boulders where Urca meets the sea
  const rocks = [], rocksB = [];
  for (let i = 0; i < 46; i++) {
    const x = 640 + pr() * 320, z = -880 + pr() * 320;
    const g = groundHeight(x, z);
    if (g < 0.4 || g > 14) continue;
    if (nearPolyline(x, z, avoid.hillPts, 10)) continue;
    (pr() < 0.5 ? rocks : rocksB).push({ x, z, s: 0.8 + pr() * 1.4 });
  }

  mk('bush', bushes, 1.1);
  mk('bush-large', bushesBig, 1.5, { shadow: true });
  mk('grass-tuft', tufts, 0.5);
  mk('flower-red', flowers[0], 0.55);
  mk('flower-yellow', flowers[1], 0.55);
  mk('flower-purple', flowers[2], 0.55);
  // granite with a mossy crown — Rio's shoreline boulders
  mk('rock-a', rocks, 3.2, { shadow: true, collide: true, leaf: 0x4f7d3c, leafDark: 0x3a5f2e, other: 0x8d8779, otherDark: 0x6c675b });
  mk('rock-b', rocksB, 4.0, { shadow: true, collide: true, leaf: 0x4f7d3c, leafDark: 0x3a5f2e, other: 0x8d8779, otherDark: 0x6c675b });

  return { group, aabbs };
}
