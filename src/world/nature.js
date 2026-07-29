// nature.js — palms, jungle canopy, and the favela climbing its morro.
import * as THREE from 'three';
import { groundHeight, hillHeight, coastalX, rand, randRange, HILLS } from './terrain.js';
import { mergeGeoms } from './geometry.js';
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

// ---------------------------------------------------------------------------
// Palms — curved trunk + radial frond crown, instanced twice with shared transforms.
export function buildPalms(avoid) {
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

  // trunk: gently curved stack of tapered segments
  const trunkParts = [];
  let tx = 0, ty = 0, lean = 0.06;
  for (let k = 0; k < 4; k++) {
    const seg = new THREE.CylinderGeometry(0.16 - k * 0.02, 0.2 - k * 0.02, 2.1, 5);
    const m = new THREE.Matrix4()
      .makeRotationZ(lean * (k + 1))
      .setPosition(tx, ty + 1.0, 0);
    trunkParts.push({ geo: seg, matrix: m });
    ty += 2.0;
    tx += lean * (k + 1) * 2.0;
  }
  const trunkGeo = mergeGeoms(trunkParts);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x8a6d4a });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, n);
  trunks.castShadow = true;

  // crown: 7 frond planes drooping outward from the top
  const frondTex = makeFrondTexture();
  const crownParts = [];
  const topX = tx + 0.1, topY = ty + 0.2;
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    const plane = new THREE.PlaneGeometry(4.6, 1.9);
    plane.translate(2.2, 0, 0); // pivot at frond base
    const m = new THREE.Matrix4()
      .multiply(new THREE.Matrix4().makeTranslation(topX, topY, 0))
      .multiply(new THREE.Matrix4().makeRotationY(a))
      .multiply(new THREE.Matrix4().makeRotationZ(-0.5 - (k % 3) * 0.22));
    crownParts.push({ geo: plane, matrix: m });
  }
  const crownGeo = mergeGeoms(crownParts);
  const crownMat = new THREE.MeshLambertMaterial({
    map: frondTex, alphaTest: 0.4, side: THREE.DoubleSide, color: 0xffffff,
  });
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, n);

  const aabbs = [];
  for (let i = 0; i < n; i++) {
    const s = spots[i];
    const y = groundHeight(s.x, s.z);
    const ry = rand() * Math.PI * 2;
    setInst(trunks, i, s.x, y, s.z, ry, s.s, s.s, s.s);
    setInst(crowns, i, s.x, y, s.z, ry, s.s, s.s, s.s);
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
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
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
  const mat = new THREE.MeshLambertMaterial({
    map: tex.map, emissiveMap: tex.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0,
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
