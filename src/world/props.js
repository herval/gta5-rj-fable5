// props.js — street furniture & beach life: lamp posts, kiosks, umbrellas.
import * as THREE from 'three';
import { groundHeight, shorelineX, coastalX, rand, randRange } from './terrain.js';
import { mergeGeoms } from './geometry.js';
import { makeThatchTexture } from './textures.js';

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
// Lamp posts: instanced poles + emissive heads + one additive Points glow layer.
export function buildLamps(lampData) {
  const group = new THREE.Group();
  const n = lampData.length;

  const poleGeo = mergeGeoms([
    { geo: new THREE.CylinderGeometry(0.09, 0.14, 6.4, 5), matrix: new THREE.Matrix4().makeTranslation(0, 3.2, 0) },
    { geo: new THREE.BoxGeometry(1.6, 0.12, 0.12), matrix: new THREE.Matrix4().makeTranslation(0.7, 6.35, 0) },
  ]);
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x3c4046 });
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, n);

  const headGeo = new THREE.SphereGeometry(0.24, 6, 5);
  const headMat = new THREE.MeshLambertMaterial({ color: 0xfff2cf, emissive: 0xffd98e, emissiveIntensity: 0 });
  const heads = new THREE.InstancedMesh(headGeo, headMat, n);

  const glowPos = new Float32Array(n * 3);
  const aabbs = [];
  for (let i = 0; i < n; i++) {
    const L = lampData[i];
    const y = groundHeight(L.x, L.z) + 0.2;
    setInst(poles, i, L.x, y, L.z, L.angle);
    const hx = L.x + Math.cos(L.angle) * 1.4, hz = L.z - Math.sin(L.angle) * 1.4;
    setInst(heads, i, hx, y + 6.3, hz);
    glowPos[i * 3] = hx; glowPos[i * 3 + 1] = y + 6.3; glowPos[i * 3 + 2] = hz;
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
export function buildUmbrellas() {
  const group = new THREE.Group();
  const spots = [];
  for (let z = -560; z <= 780; z += 14) {
    if (rand() < 0.55) continue;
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
  for (let z = -560; z <= 780; z += 9) {
    if (rand() < 0.5) continue;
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
  return { group };
}
