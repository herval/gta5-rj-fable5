// props.js — street furniture & beach life: lamp posts, kiosks, umbrellas.
import * as THREE from 'three';
import { groundHeight, shorelineX, coastalX, rand, randRange, makePrng } from './terrain.js';
import { mergeGeoms, bakeModelToGeometry } from './geometry.js';
import { makeThatchTexture } from './textures.js';
import { GRID_XS, GRID_ZS } from './roads.js';

// Bake a props GLB into {geo, mat} for instancing. Textured kit models keep
// their own material (colormap atlas); flat/vertex-colored ones get a shared
// vertexColors Lambert. Returns null when the asset is missing.
function bakeProp(assets, key) {
  if (!assets || !assets.model) return null;
  const model = assets.model(key);
  if (!model) return null;
  const geo = bakeModelToGeometry(model);
  geo.computeBoundingBox();
  let mat = null;
  model.traverse((o) => { if (o.isMesh && !mat && o.material && o.material.map) mat = o.material; });
  if (!mat) mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  return { geo, mat, bb: geo.boundingBox };
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);

function setInst(mesh, i, x, y, z, ry = 0, scale = 1) {
  _e.set(0, ry, 0);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(scale, scale, scale);
  _m.compose(_p, _q, _s);
  mesh.setMatrixAt(i, _m);
}

// ---------------------------------------------------------------------------
// Lamp posts: Kenney curved street light (CC0) when loaded, procedural poles
// otherwise. The emissive head + additive glow layer stays identical — only
// the silhouette changes, so setNight behaves exactly as before.
export function buildLamps(lampData, assets) {
  const group = new THREE.Group();
  const n = lampData.length;

  const prop = bakeProp(assets, 'street-light');
  let poles;
  let armTip = null; // model-space arm end, transformed per instance for the head
  if (prop) {
    const h = prop.bb.max.y - prop.bb.min.y;
    const scale = 7.2 / h;
    // arm tip = centroid of the top 12% of the verts (the luminaire)
    const p = prop.geo.attributes.position;
    const yCut = prop.bb.max.y - h * 0.12;
    let ax = 0, az = 0, ay = 0, cnt = 0;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) >= yCut) { ax += p.getX(i); ay += p.getY(i); az += p.getZ(i); cnt++; }
    }
    armTip = { x: (ax / cnt), y: (ay / cnt) - 0.06 / scale, z: (az / cnt), scale, armAngle: Math.atan2(-(az / cnt), ax / cnt) };
    poles = new THREE.InstancedMesh(prop.geo, prop.mat, n);
  } else {
    const poleGeo = mergeGeoms([
      { geo: new THREE.CylinderGeometry(0.09, 0.14, 6.4, 5), matrix: new THREE.Matrix4().makeTranslation(0, 3.2, 0) },
      { geo: new THREE.BoxGeometry(1.6, 0.12, 0.12), matrix: new THREE.Matrix4().makeTranslation(0.7, 6.35, 0) },
    ]);
    poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0x3c4046 }), n);
  }
  poles.castShadow = true;

  const headGeo = new THREE.SphereGeometry(0.24, 6, 5);
  const headMat = new THREE.MeshLambertMaterial({ color: 0xfff2cf, emissive: 0xffd98e, emissiveIntensity: 0 });
  const heads = new THREE.InstancedMesh(headGeo, headMat, n);

  const glowPos = new Float32Array(n * 3);
  const aabbs = [];
  const tip = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const L = lampData[i];
    const y = groundHeight(L.x, L.z) + 0.2;
    let hx, hy, hz;
    if (prop) {
      // yaw so the model's arm swings over the roadway like the old bracket
      const ry = L.angle - armTip.armAngle;
      _e.set(0, ry, 0);
      _q.setFromEuler(_e);
      _p.set(L.x, y, L.z);
      _s.set(armTip.scale, armTip.scale, armTip.scale);
      _m.compose(_p, _q, _s);
      poles.setMatrixAt(i, _m);
      tip.set(armTip.x, armTip.y, armTip.z).applyMatrix4(_m);
      hx = tip.x; hy = tip.y; hz = tip.z;
    } else {
      setInst(poles, i, L.x, y, L.z, L.angle);
      hx = L.x + Math.cos(L.angle) * 1.4; hy = y + 6.3; hz = L.z - Math.sin(L.angle) * 1.4;
    }
    setInst(heads, i, hx, hy, hz);
    glowPos[i * 3] = hx; glowPos[i * 3 + 1] = hy; glowPos[i * 3 + 2] = hz;
    aabbs.push({ minX: L.x - 0.25, maxX: L.x + 0.25, minZ: L.z - 0.25, maxZ: L.z + 0.25, height: 6.5 });
  }
  poles.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  group.add(poles, heads);

  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
  // soft round halo sprite (default Points sprite is a hard square)
  const gc = document.createElement('canvas');
  gc.width = gc.height = 64;
  const gg = gc.getContext('2d');
  const grad = gg.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  gg.fillStyle = grad;
  gg.fillRect(0, 0, 64, 64);
  const glowTex = new THREE.CanvasTexture(gc);
  const glowMat = new THREE.PointsMaterial({
    color: 0xffc978, size: 4.2, sizeAttenuation: true, transparent: true, map: glowTex,
    opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const glow = new THREE.Points(glowGeo, glowMat);
  glow.frustumCulled = false;
  group.add(glow);

  function setNight(t) {
    headMat.emissiveIntensity = t * 1.5;
    glowMat.opacity = t * 0.55;
    glow.visible = t > 0.02;
  }
  return { group, aabbs, setNight };
}

// ---------------------------------------------------------------------------
// Traffic lights (Quaternius, CC0) on diagonal corners of every downtown
// intersection. Pure asset garnish — returns null without the model.
export function buildTrafficLights(assets) {
  const prop = bakeProp(assets, 'traffic-light');
  if (!prop) return null;
  const scale = 5.4 / (prop.bb.max.y - prop.bb.min.y);

  const spots = [];
  const off = 8.6; // road half-width 7 + curb + a step back
  for (const gx of GRID_XS) {
    for (const gz of GRID_ZS) {
      // two per crossing, diagonally opposite, facing the traffic they serve
      spots.push({ x: gx + off, z: gz + off, ry: Math.PI });
      spots.push({ x: gx - off, z: gz - off, ry: 0 });
    }
  }
  const mesh = new THREE.InstancedMesh(prop.geo, prop.mat, spots.length);
  mesh.castShadow = true;
  const aabbs = [];
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    setInst(mesh, i, s.x, groundHeight(s.x, s.z) + 0.25, s.z, s.ry, scale);
    aabbs.push({ minX: s.x - 0.3, maxX: s.x + 0.3, minZ: s.z - 0.3, maxZ: s.z + 0.3, height: 5.4 });
  }
  mesh.instanceMatrix.needsUpdate = true;
  const group = new THREE.Group();
  group.add(mesh);
  return { group, aabbs };
}

// ---------------------------------------------------------------------------
// Beach kiosks along the calçadão — thatch roofs, coconut-water counters.
export function buildKiosks() {
  const group = new THREE.Group();
  const spots = [];
  for (let z = -520; z <= 760; z += 160) {
    spots.push({ x: coastalX(z) + 34, z });
  }
  const n = spots.length;

  const bodyGeo = new THREE.CylinderGeometry(2.6, 2.6, 2.6, 8, 1, false);
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0xf2ead6, emissive: 0xffd79a, emissiveIntensity: 0 });
  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, n);

  const roofGeo = new THREE.ConeGeometry(4.2, 2.4, 8);
  const roofMat = new THREE.MeshLambertMaterial({ map: makeThatchTexture(), color: 0xd8b070 });
  const roofs = new THREE.InstancedMesh(roofGeo, roofMat, n);

  const aabbs = [];
  for (let i = 0; i < n; i++) {
    const s = spots[i];
    const y = groundHeight(s.x, s.z);
    setInst(bodies, i, s.x, y + 1.3, s.z, rand() * Math.PI);
    setInst(roofs, i, s.x, y + 3.8, s.z, rand() * Math.PI);
    aabbs.push({ minX: s.x - 2.7, maxX: s.x + 2.7, minZ: s.z - 2.7, maxZ: s.z + 2.7, height: 5 });
  }
  bodies.instanceMatrix.needsUpdate = true;
  roofs.instanceMatrix.needsUpdate = true;
  bodies.castShadow = roofs.castShadow = true;
  group.add(bodies, roofs);

  function setNight(t) { bodyMat.emissiveIntensity = t * 0.7; }
  return { group, aabbs, setNight, spots };
}

// ---------------------------------------------------------------------------
// Beach umbrellas + colorful canopies scattered on the sand.
export function buildUmbrellas(assets) {
  const group = new THREE.Group();
  const spots = [];
  for (let z = -560; z <= 780; z += 10) {
    if (rand() < 0.42) continue;
    const shore = shorelineX(z);
    const x = randRange(coastalX(z) + 42, shore - 14);
    spots.push({ x, z: z + randRange(-5, 5) });
  }
  const n = spots.length;

  const geo = mergeGeoms([
    { geo: new THREE.CylinderGeometry(0.04, 0.05, 2.1, 4), matrix: new THREE.Matrix4().makeTranslation(0, 1.05, 0) },
    { geo: new THREE.ConeGeometry(1.5, 0.55, 8, 1, true), matrix: new THREE.Matrix4().makeTranslation(0, 2.0, 0) },
  ]);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  const palette = [0xe84f3d, 0xf5c518, 0x1f9e6e, 0x2a6fd6, 0xff7ab0, 0xff8c2b, 0x40c4c4];
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const s = spots[i];
    setInst(mesh, i, s.x, groundHeight(s.x, s.z), s.z, rand() * Math.PI, randRange(0.85, 1.2));
    c.setHex(palette[(rand() * palette.length) | 0]);
    mesh.setColorAt(i, c);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  group.add(mesh);

  // cangas — bright towels laid on the sand between the umbrellas
  const towelSpots = [];
  for (let z = -560; z <= 780; z += 6) {
    if (rand() < 0.45) continue;
    const shore = shorelineX(z);
    const x = randRange(coastalX(z) + 40, shore - 10);
    towelSpots.push({ x, z: z + randRange(-4, 4) });
  }
  const tn = towelSpots.length;
  const towelGeo = new THREE.PlaneGeometry(1.1, 2);
  towelGeo.rotateX(-Math.PI / 2);
  const towelMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const towels = new THREE.InstancedMesh(towelGeo, towelMat, tn);
  for (let i = 0; i < tn; i++) {
    const s = towelSpots[i];
    setInst(towels, i, s.x, groundHeight(s.x, s.z) + 0.06, s.z, rand() * Math.PI);
    c.setHSL(rand(), 0.75, 0.55);
    towels.setColorAt(i, c);
  }
  towels.instanceMatrix.needsUpdate = true;
  if (towels.instanceColor) towels.instanceColor.needsUpdate = true;
  group.add(towels);

  // striped beach chairs (Poly by Google, CC-BY) facing the sea — placed on a
  // PRIVATE prng stream so the shared rand() layout stays byte-identical
  const prop = bakeProp(assets, 'beach-chair');
  if (prop) {
    const pr = makePrng(0xB33C4A);
    const scale = 0.85 / (prop.bb.max.y - prop.bb.min.y);
    const chairSpots = [];
    for (let z = -556; z <= 776; z += 7) {
      if (pr() < 0.42) continue;
      const shore = shorelineX(z);
      const x = coastalX(z) + 34 + pr() * Math.max(6, shore - 16 - (coastalX(z) + 34));
      chairSpots.push({ x, z: z + (pr() - 0.5) * 6, ry: Math.PI / 2 + (pr() - 0.5) * 0.5 });
      // sometimes a pair side by side, sharing a view of the waves
      if (pr() < 0.35) chairSpots.push({ x: x + 0.4, z: z + 1.6 + (pr() - 0.5) * 1.2, ry: Math.PI / 2 + (pr() - 0.5) * 0.5 });
    }
    // the source GLB lost its texture (flat 0.5 gray) — lift it to full
    // brightness and paint each chair from the beach palette instead
    const chairMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    chairMat.color.setScalar(2);
    const chairs = new THREE.InstancedMesh(prop.geo, chairMat, chairSpots.length);
    chairs.castShadow = true;
    const chairPalette = [0xff5a4e, 0x19b7a2, 0xffd94d, 0xf4f1e8, 0x2a6fd6, 0xff8c2b];
    for (let i = 0; i < chairSpots.length; i++) {
      const s = chairSpots[i];
      setInst(chairs, i, s.x, groundHeight(s.x, s.z) + 0.03, s.z, s.ry, scale);
      c.setHex(chairPalette[(pr() * chairPalette.length) | 0]);
      chairs.setColorAt(i, c);
    }
    chairs.instanceMatrix.needsUpdate = true;
    if (chairs.instanceColor) chairs.instanceColor.needsUpdate = true;
    group.add(chairs);
  }
  return { group };
}
