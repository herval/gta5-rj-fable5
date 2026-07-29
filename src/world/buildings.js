// buildings.js — downtown quadras + the famous Copacabana beachfront wall of towers.
// Ten facade materials + one ground-floor shopfront material, all buildings merged
// into eleven meshes. Baked vertex AO (ground-contact band, shaded corner columns,
// top-lit gradient), rooftop parapet lips and instanced clutter (caixas d'água,
// AC units, stair bulkheads) kill the perfect-box look. Windows glow at night.
// NOTE: the shared rand() call sequence is preserved verbatim — every obstacle
// AABB and downstream system (palms, favela...) stays byte-identical. All NEW
// randomness runs on a private makePrng stream.
import * as THREE from 'three';
import { groundHeight, hillHeight, coastalX, rand, randRange, makePrng } from './terrain.js';
import { pushBuildingBox, sinkToGeometry, mergeGeoms } from './geometry.js';
import { makeFacadeTexture, makeShopfrontTexture } from './textures.js';
import { GRID_XS, GRID_ZS } from './roads.js';

const N_VARIANTS = 10;
const SHOP = N_VARIANTS; // 11th sink: ground-floor commerce band
// the beachfront wall keeps its cream/white/warm hotel character
const BEACH_VARIANTS = [0, 1, 4, 6];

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

export function buildBuildings() {
  const sinks = [];
  for (let v = 0; v <= N_VARIANTS; v++) sinks.push({ pos: [], nor: [], uv: [], col: [] });
  const aabbs = [];
  const roofs = []; // flat tops that receive parapets + clutter
  const pr = makePrng(0x0C0C0A); // decorative-only stream

  // per-building paint tint (multiplies the facade map via vertex colors)
  function makeTint(spread) {
    const b = 1 - spread / 2 + rand() * spread; // brightness wobble
    const w = 0.05;                             // slight hue wobble per channel
    return [
      Math.min(1.2, b * (1 - w / 2 + rand() * w)),
      Math.min(1.2, b * (1 - w / 2 + rand() * w)),
      Math.min(1.2, b * (1 - w / 2 + rand() * w)),
    ];
  }

  // paintedBase: chance of a contrasting ground-floor volume (inland quadras only)
  function addBuilding(cx, cz, w, d, h, variant, opts) {
    const base = groundHeight(cx, cz) - 3.5; // sink into slopes
    const tint = makeTint(opts && opts.beach ? 0.14 : 0.26);
    let footW = w, footD = d;
    if (opts && opts.paintedBase && h > 15 && rand() < 0.5) {
      rand(); // stream-compat: was the old base-variant roll
      footW = w + 1.2; footD = d + 1.2;
      const shopTint = makeTint(0.26);
      // ground-floor commerce band: sign, awnings, glass — its own texture.
      // cell 8.1/8 → V spans the whole 8.1m base volume exactly once.
      pushBuildingBox(sinks[SHOP], cx, base, cz, footW, 4.6 + 3.5, footD, 8.1 / 8, shopTint,
        { groundAO: 0.6, bandH: 3.6, cornerAO: 0.94, topLight: 1.0 });
      pushBuildingBox(sinks[variant], cx, base + 4.6 + 3.5, cz, w, h - 4.6, d, 3, tint,
        { groundAO: 0.58, bandH: 1.6 }); // shadow tucked under the tower setback
    } else {
      // box starts 3.5m below grade → band 6.1 puts a soft 2.6m contact
      // gradient above street level (≈0.72 at the ground line)
      pushBuildingBox(sinks[variant], cx, base, cz, w, h + 3.5, d, 3, tint,
        { groundAO: 0.35, bandH: 6.1 });
    }
    const roofY = base + h + 3.5;
    // some towers get a rooftop volume
    if (h > 26 && rand() < 0.45) {
      pushBuildingBox(sinks[variant], cx + randRange(-2, 2), roofY, cz + randRange(-2, 2),
        w * 0.45, randRange(3, 6), d * 0.45, 3, tint, { groundAO: 0.66, bandH: 1.1 });
    }
    if (h > 11 && Math.min(w, d) > 12) roofs.push({ x: cx, z: cz, w, d, y: roofY, tint, variant });
    aabbs.push({ minX: cx - footW / 2, maxX: cx + footW / 2, minZ: cz - footD / 2, maxZ: cz + footD / 2, height: h + 4 });
  }

  // ---- downtown grid quadras: 2×2 lots per block ---------------------------
  for (let i = 0; i < GRID_XS.length - 1; i++) {
    for (let j = 0; j < GRID_ZS.length - 1; j++) {
      const x0 = GRID_XS[i] + 11, x1 = GRID_XS[i + 1] - 11;
      const z0 = GRID_ZS[j] + 11, z1 = GRID_ZS[j + 1] - 11;
      const bw = (x1 - x0) / 2, bd = (z1 - z0) / 2;
      for (let li = 0; li < 2; li++) {
        for (let lj = 0; lj < 2; lj++) {
          if (rand() < 0.18) continue; // leave breathing room (pátios, empty lots)
          const cx = x0 + bw * (li + 0.5) + randRange(-6, 6);
          const cz = z0 + bd * (lj + 0.5) + randRange(-6, 6);
          // Lapa plaza clearance — the aqueduct needs its square
          if (cz > -276 && cz < -204 && cx > -30 && cx < 190) continue;
          if (hillHeight(cx, cz) > 26) continue; // don't build into the morros
          const w = randRange(20, Math.min(44, bw - 10));
          const d = randRange(20, Math.min(44, bd - 10));
          // height field: tallest towards the center of downtown
          const cent = 1 - Math.min(1, Math.hypot(cx - 240, cz - 40) / 620);
          let h = 8 + Math.pow(rand(), 1.6) * (18 + 62 * cent);
          if (rand() < 0.12) h = randRange(50, 80) * (0.5 + cent * 0.5); // surprise towers
          addBuilding(cx, cz, w, d, h, (rand() * N_VARIANTS) | 0, { paintedBase: true });
        }
      }
    }
  }

  // ---- Copacabana beachfront wall — continuous tall hotels facing the sea --
  for (let z = -588; z <= 768; z += 34) {
    // keep the connector-street mouths open
    let blocked = false;
    for (const gz of GRID_ZS) if (Math.abs(z - gz) < 22) blocked = true;
    if (blocked) continue;
    const cx = coastalX(z) - 27;
    const w = randRange(22, 30), d = randRange(18, 24);
    const h = randRange(34, 74);
    addBuilding(cx, z, w, d, h, BEACH_VARIANTS[(rand() * BEACH_VARIANTS.length) | 0], { beach: true });
  }

  // ---- a modest strip near the stadium road (north edge fills in) ----------
  for (let k = 0; k < 10; k++) {
    const cx = randRange(-60, 20) + (k % 2) * 60;
    const cz = -510 - k * 16;
    if (rand() < 0.4) continue;
    addBuilding(cx + randRange(-10, 10), cz, randRange(14, 22), randRange(14, 22), randRange(8, 22), (rand() * N_VARIANTS) | 0);
  }

  // ---- rooftop parapet lips (merged into the facade meshes, bare-wall UVs) -
  for (const R of roofs) {
    if (pr() < 0.25) continue;
    const pt = [R.tint[0] * 0.97, R.tint[1] * 0.97, R.tint[2] * 0.97];
    const lip = 0.45 + pr() * 0.35, th = 0.36;
    const sk = sinks[R.variant];
    pushBuildingBox(sk, R.x, R.y, R.z + R.d / 2, R.w + 0.3, lip, th, 3, pt, { plain: true });
    pushBuildingBox(sk, R.x, R.y, R.z - R.d / 2, R.w + 0.3, lip, th, 3, pt, { plain: true });
    pushBuildingBox(sk, R.x + R.w / 2, R.y, R.z, th, lip, R.d + 0.3, 3, pt, { plain: true });
    pushBuildingBox(sk, R.x - R.w / 2, R.y, R.z, th, lip, R.d + 0.3, 3, pt, { plain: true });
  }

  // ---- rooftop clutter: seeded tanks + utility boxes (2 instanced draws) ---
  const tanks = [], units = [];
  const TANK_HEX = [0x2f6da8, 0x2f6da8, 0x33779f, 0x2a5f92, 0xd9d3c2]; // caixa d'água blue
  const AC_HEX = [0xd3d0c6, 0xc0bdb4, 0x989c9e, 0xdad7cf];
  // ring-biased offset: keeps clutter out of the roof center, where the
  // rooftop volumes rise, and toward the parapet where tanks really live
  const ring = (half) => (0.35 + pr() * 0.42) * half * (pr() < 0.5 ? -1 : 1);
  for (const R of roofs) {
    const inW = Math.max(1.2, R.w / 2 - 2.0), inD = Math.max(1.2, R.d / 2 - 2.0);
    if (pr() < 0.8) {
      tanks.push({
        x: R.x + ring(inW), z: R.z + ring(inD),
        y: R.y, ry: pr() * Math.PI * 2, s: 0.75 + pr() * 0.5,
        hex: TANK_HEX[(pr() * TANK_HEX.length) | 0],
      });
    }
    const nAC = (pr() * 2.4) | 0; // 0-2 AC/utility boxes
    for (let k = 0; k < nAC; k++) {
      units.push({
        x: R.x + ring(inW), z: R.z + ring(inD), y: R.y,
        ry: ((pr() * 4) | 0) * (Math.PI / 2),
        sx: 1.1 + pr() * 1.2, sy: 0.7 + pr() * 0.45, sz: 0.9 + pr() * 0.7,
        hex: AC_HEX[(pr() * AC_HEX.length) | 0], tint: null,
      });
    }
    if (pr() < 0.5) { // stair bulkhead, painted like its building
      units.push({
        x: R.x + ring(inW) * 0.7, z: R.z + ring(inD) * 0.7, y: R.y,
        ry: ((pr() * 4) | 0) * (Math.PI / 2),
        sx: 2.4 + pr() * 1.0, sy: 2.2 + pr() * 0.5, sz: 2.0 + pr() * 0.8,
        hex: 0, tint: R.tint,
      });
    }
  }

  const group = new THREE.Group();
  const cTmp = new THREE.Color();

  const tankGeo = mergeGeoms([
    { geo: new THREE.CylinderGeometry(0.85, 0.95, 1.5, 10), matrix: new THREE.Matrix4().makeTranslation(0, 0.75, 0) },
    { geo: new THREE.ConeGeometry(1.0, 0.42, 10), matrix: new THREE.Matrix4().makeTranslation(0, 1.71, 0) },
  ]);
  const tankMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.05 });
  const tankMesh = new THREE.InstancedMesh(tankGeo, tankMat, Math.max(1, tanks.length));
  for (let i = 0; i < tanks.length; i++) {
    const T = tanks[i];
    setInst(tankMesh, i, T.x, T.y, T.z, T.ry, T.s, T.s, T.s);
    cTmp.setHex(T.hex).offsetHSL(0, 0, (pr() - 0.5) * 0.06);
    tankMesh.setColorAt(i, cTmp);
  }
  tankMesh.count = tanks.length;
  tankMesh.instanceMatrix.needsUpdate = true;
  if (tankMesh.instanceColor) tankMesh.instanceColor.needsUpdate = true;

  const unitGeo = new THREE.BoxGeometry(1, 1, 1);
  unitGeo.translate(0, 0.5, 0);
  { // baked contact AO on the unit box (bottom dark → top lit)
    const p = unitGeo.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const s = 0.66 + 0.42 * p.getY(i);
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = s;
    }
    unitGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const unitMat = new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true });
  const unitMesh = new THREE.InstancedMesh(unitGeo, unitMat, Math.max(1, units.length));
  for (let i = 0; i < units.length; i++) {
    const U = units[i];
    setInst(unitMesh, i, U.x, U.y, U.z, U.ry, U.sx, U.sy, U.sz);
    if (U.tint) cTmp.setRGB(0.62 * U.tint[0], 0.60 * U.tint[1], 0.57 * U.tint[2]);
    else cTmp.setHex(U.hex).offsetHSL(0, 0, (pr() - 0.5) * 0.05);
    unitMesh.setColorAt(i, cTmp);
  }
  unitMesh.count = units.length;
  unitMesh.instanceMatrix.needsUpdate = true;
  if (unitMesh.instanceColor) unitMesh.instanceColor.needsUpdate = true;

  const materials = [];
  for (let v = 0; v <= N_VARIANTS; v++) {
    if (sinks[v].pos.length === 0) continue;
    const { map, emissiveMap } = v === SHOP ? makeShopfrontTexture() : makeFacadeTexture(v);
    const mat = new THREE.MeshStandardMaterial({
      map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0,
      roughness: v === SHOP ? 0.78 : 0.86, metalness: 0,
      vertexColors: true, // per-building paint + baked AO (emissive stays untinted)
    });
    materials.push(mat);
    const mesh = new THREE.Mesh(sinkToGeometry(sinks[v]), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.add(tankMesh, unitMesh);

  function setNight(t) {
    for (const m of materials) m.emissiveIntensity = t * 1.25;
  }
  return { group, aabbs, setNight };
}
