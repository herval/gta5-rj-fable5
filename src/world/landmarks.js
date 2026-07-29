// landmarks.js — Cristo Redentor, Pão de Açúcar cable car, Maracanã, Arcos da Lapa.
import * as THREE from 'three';
import { groundHeight } from './terrain.js';
import { mergeGeoms } from './geometry.js';

function mat(px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  m.compose(
    new THREE.Vector3(px, py, pz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  );
  return m;
}

// ---------------------------------------------------------------------------
// Christ the Redeemer — pale soapstone, arms open to the city, warm glow at night.
export function buildCristo() {
  const px = -820, pz = -80;
  const baseY = groundHeight(px, pz);
  const parts = [];

  // wide mirante platform + tiered pedestal
  parts.push({ geo: new THREE.CylinderGeometry(16, 18, 3, 12), matrix: mat(0, 1.5, 0) });
  parts.push({ geo: new THREE.BoxGeometry(9, 9.5, 9), matrix: mat(0, 7.5, 0) });
  parts.push({ geo: new THREE.BoxGeometry(6.5, 2.5, 6.5), matrix: mat(0, 13.3, 0) });

  const y0 = 14.5; // feet height
  // ---- statue proper: ~30m tall, ~28m arm span, faces local +Z ----
  // robe: two stacked tapering elliptical sections (slimmer front-to-back),
  // flaring gently to the hem
  parts.push({ geo: new THREE.CylinderGeometry(2.3, 3.4, 13, 12), matrix: mat(0, y0 + 6.5, 0, 0, 0, 0, 1, 1, 0.78) });
  parts.push({ geo: new THREE.CylinderGeometry(2.05, 2.35, 12, 12), matrix: mat(0, y0 + 18, 0, 0, 0, 0, 1, 1, 0.78) });
  // vertical drape folds — proud ridges tilted to follow the robe taper
  parts.push({ geo: new THREE.BoxGeometry(0.7, 12.5, 0.5), matrix: mat(0, y0 + 6.4, 2.2, -0.07, 0, 0) });
  parts.push({ geo: new THREE.BoxGeometry(0.55, 12, 0.42), matrix: mat(-1.15, y0 + 6.3, 2.0, -0.07, 0, 0) });
  parts.push({ geo: new THREE.BoxGeometry(0.55, 12, 0.42), matrix: mat(1.15, y0 + 6.3, 2.0, -0.07, 0, 0) });
  parts.push({ geo: new THREE.BoxGeometry(0.7, 12.5, 0.5), matrix: mat(0, y0 + 6.4, -2.2, 0.07, 0, 0) });
  parts.push({ geo: new THREE.BoxGeometry(0.6, 11, 0.45), matrix: mat(0, y0 + 17.8, 1.75, -0.02, 0, 0) });
  // shoulder girdle with sloped caps — shoulder line at y0 + 25
  parts.push({ geo: new THREE.BoxGeometry(5.4, 2.6, 2.9), matrix: mat(0, y0 + 23.7, 0) });
  parts.push({ geo: new THREE.BoxGeometry(1.9, 2.3, 2.7), matrix: mat(-2.55, y0 + 23.4, 0, 0, 0, 0.3) });
  parts.push({ geo: new THREE.BoxGeometry(1.9, 2.3, 2.7), matrix: mat(2.55, y0 + 23.4, 0, 0, 0, -0.3) });
  // arms — two separate beams from the shoulders, slight downward angle
  parts.push({ geo: new THREE.BoxGeometry(10.4, 1.45, 1.9), matrix: mat(7.47, y0 + 23.63, 0, 0, 0, -0.1) });
  parts.push({ geo: new THREE.BoxGeometry(10.4, 1.45, 1.9), matrix: mat(-7.47, y0 + 23.63, 0, 0, 0, 0.1) });
  // sleeve drape hanging at each wrist — flares downward (the iconic silhouette)
  parts.push({ geo: new THREE.CylinderGeometry(0.7, 1.3, 3.2, 6), matrix: mat(11.9, y0 + 21.6, 0, 0, 0, 0, 1.15, 1, 0.8) });
  parts.push({ geo: new THREE.CylinderGeometry(0.7, 1.3, 3.2, 6), matrix: mat(-11.9, y0 + 21.6, 0, 0, 0, 0, 1.15, 1, 0.8) });
  // flat hands extending past the sleeves — span tip-to-tip ≈ 28m
  parts.push({ geo: new THREE.BoxGeometry(1.75, 0.5, 1.15), matrix: mat(13.1, y0 + 23.05, 0, 0, 0, -0.1) });
  parts.push({ geo: new THREE.BoxGeometry(1.75, 0.5, 1.15), matrix: mat(-13.1, y0 + 23.05, 0, 0, 0, 0.1) });
  // neck clearly above the shoulder line, then the head with a subtle forward tilt
  parts.push({ geo: new THREE.CylinderGeometry(0.72, 0.95, 2.0, 8), matrix: mat(0, y0 + 25.6, 0.1) });
  parts.push({ geo: new THREE.SphereGeometry(1, 12, 9), matrix: mat(0, y0 + 27.9, 0.28, 0.16, 0, 0, 1.15, 1.8, 1.22) });

  const geo = mergeGeoms(parts);
  const material = new THREE.MeshLambertMaterial({
    color: 0xded9cb,
    emissive: 0xffc37a,
    emissiveIntensity: 0,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  const group = new THREE.Group();
  group.add(mesh);

  // floodlight cone — appears at night (additive, cheap)
  const glowGeo = new THREE.ConeGeometry(11, 30, 12, 1, true);
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xffd9a0, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const glow = new THREE.Mesh(glowGeo, glowMat);
  glow.position.set(0, 30, 0);
  group.add(glow);

  group.position.set(px, baseY, pz);
  group.rotation.y = Math.PI / 2 + 0.35; // face the city & the sea

  const aabbs = [{ minX: px - 9, maxX: px + 9, minZ: pz - 9, maxZ: pz + 9, height: 46 }];
  const landmark = { x: px, y: baseY + y0 + 30, z: pz, name: 'Cristo Redentor' };

  function setNight(t) {
    material.emissiveIntensity = t * 0.85;
    glowMat.opacity = t * 0.22;
  }
  return { group, aabbs, landmark, setNight };
}

// ---------------------------------------------------------------------------
// Sugarloaf cable car: station → Morro da Urca → Pão de Açúcar. Cabins animate.
export function buildCableCar() {
  const group = new THREE.Group();
  const station = new THREE.Vector3(622, groundHeight(622, -596) + 9, -596);
  const urcaTop = new THREE.Vector3(740, groundHeight(740, -680) + 2, -680);
  const paoTop = new THREE.Vector3(880, groundHeight(880, -810) + 2, -810);

  // station house
  const houseGeo = mergeGeoms([
    { geo: new THREE.BoxGeometry(14, 7, 10), matrix: mat(0, 3.5, 0) },
    { geo: new THREE.BoxGeometry(4, 10, 4), matrix: mat(0, 5, 0) },
  ]);
  const houseMat = new THREE.MeshLambertMaterial({ color: 0xe8e0d0 });
  const house = new THREE.Mesh(houseGeo, houseMat);
  house.position.set(station.x, groundHeight(622, -596), station.z);
  house.castShadow = true;
  group.add(house);

  // summit pylons
  const pylonGeo = new THREE.CylinderGeometry(0.5, 0.8, 8, 6);
  const pylonMat = new THREE.MeshLambertMaterial({ color: 0x8a8a90 });
  for (const p of [urcaTop, paoTop]) {
    const py = new THREE.Mesh(pylonGeo, pylonMat);
    py.position.set(p.x, p.y + 2, p.z);
    group.add(py);
  }

  // catenary spans (two cables each, slight sag)
  const spans = [[station, urcaTop], [paoTop, urcaTop]];
  const cableMat = new THREE.LineBasicMaterial({ color: 0x2c2c30 });
  const curves = [];
  for (const [a, b] of spans) {
    const N = 28;
    const samples = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const sag = Math.sin(t * Math.PI) * 7;
      const p = new THREE.Vector3().lerpVectors(a, b, t);
      p.y = a.y + (b.y - a.y) * t - sag;
      // never let the cable dive into the granite flank — ride above it
      const clearance = groundHeight(p.x, p.z) + 9;
      if (p.y < clearance) p.y = clearance;
      samples.push(p);
    }
    // smooth the clamped kinks: raise points toward their neighbors' average
    // (never lower — lowering could push the cable back into the rock)
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < N; i++) {
        const avg = (samples[i - 1].y + samples[i + 1].y) / 2;
        if (avg > samples[i].y) samples[i].y = (samples[i].y + avg) / 2;
      }
    }
    curves.push(samples);
    const perp = new THREE.Vector3(-(b.z - a.z), 0, b.x - a.x).normalize().multiplyScalar(1.1);
    for (const sign of [1, -1]) {
      const pts = samples.map((p) => p.clone().addScaledVector(perp, sign));
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      group.add(new THREE.Line(g, cableMat));
    }
  }

  // cabins — the little red bondinhos
  const cabinGeo = mergeGeoms([
    { geo: new THREE.BoxGeometry(3.4, 2.6, 2.4), matrix: mat(0, -2.4, 0) },
    { geo: new THREE.BoxGeometry(0.3, 1.6, 0.3), matrix: mat(0, -0.8, 0) },
  ]);
  const cabinMat = new THREE.MeshLambertMaterial({ color: 0xd8dde2 });
  const cabins = [];
  for (let i = 0; i < 2; i++) {
    const c = new THREE.Mesh(cabinGeo, cabinMat);
    c.castShadow = true;
    group.add(c);
    cabins.push({ mesh: c, curve: curves[i], phase: i * 0.5 });
  }

  const aabbs = [
    { minX: 615, maxX: 629, minZ: -601, maxZ: -591, height: 10 },
  ];

  // per-frame: cabins glide back and forth along their span (no allocations)
  function update(elapsed) {
    for (const cab of cabins) {
      const t01 = (Math.sin((elapsed * 0.055 + cab.phase) * Math.PI * 2) + 1) / 2;
      const pts = cab.curve;
      const f = t01 * (pts.length - 1);
      const i0 = Math.min(pts.length - 2, f | 0);
      const ft = f - i0;
      cab.mesh.position.lerpVectors(pts[i0], pts[i0 + 1], ft);
    }
  }

  return { group, aabbs, update, station };
}

// ---------------------------------------------------------------------------
// Maracanã-ish stadium bowl
export function buildStadium() {
  const cx = -140, cz = -780;
  const baseY = groundHeight(cx, cz);
  const group = new THREE.Group();

  // bowl wall: lathe with hyperbolic lean
  const profile = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    profile.push(new THREE.Vector2(100 - Math.sin(t * Math.PI * 0.5) * 10 + t * t * 14, t * 26));
  }
  const bowlGeo = new THREE.LatheGeometry(profile, 40);
  const bowlMat = new THREE.MeshLambertMaterial({ color: 0xd6d2c6, side: THREE.DoubleSide });
  const bowl = new THREE.Mesh(bowlGeo, bowlMat);
  bowl.castShadow = true;
  group.add(bowl);

  // floating roof ring
  const roofGeo = new THREE.RingGeometry(76, 106, 40);
  roofGeo.rotateX(-Math.PI / 2);
  const roofMat = new THREE.MeshLambertMaterial({ color: 0xf2efe6, side: THREE.DoubleSide });
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 27.5;
  group.add(roof);

  // pitch
  const pitch = new THREE.Mesh(
    new THREE.CircleGeometry(66, 32),
    new THREE.MeshLambertMaterial({ color: 0x3f8a37 })
  );
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.y = 0.4;
  group.add(pitch);

  // floodlight masts
  const mastGeo = mergeGeoms([
    { geo: new THREE.CylinderGeometry(0.7, 1.1, 38, 6), matrix: mat(0, 19, 0) },
    { geo: new THREE.BoxGeometry(7, 4, 1.2), matrix: mat(0, 39, 0) },
  ]);
  const mastMat = new THREE.MeshLambertMaterial({ color: 0x9a9aa2 });
  const lampMat = new THREE.MeshLambertMaterial({ color: 0xfffbe8, emissive: 0xfff3c0, emissiveIntensity: 0 });
  const lampGeo = new THREE.BoxGeometry(6.4, 3.4, 0.6);
  const aabbs = [];
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const mx = Math.cos(a) * 116, mz = Math.sin(a) * 116;
    const mast = new THREE.Mesh(mastGeo, mastMat);
    mast.position.set(mx, 0, mz);
    mast.lookAt(0, 0, 0);
    mast.rotation.x = 0; mast.rotation.z = 0;
    group.add(mast);
    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.set(mx, 39, mz);
    lamp.lookAt(0, 30, 0);
    group.add(lamp);
    aabbs.push({ minX: cx + mx - 1.5, maxX: cx + mx + 1.5, minZ: cz + mz - 1.5, maxZ: cz + mz + 1.5, height: 42 });
  }

  group.position.set(cx, baseY, cz);

  // collision ring: 20 wall segments as AABBs
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * Math.PI * 2;
    const wx = cx + Math.cos(a) * 100, wz = cz + Math.sin(a) * 100;
    aabbs.push({ minX: wx - 9, maxX: wx + 9, minZ: wz - 9, maxZ: wz + 9, height: 26 });
  }

  const landmark = { x: cx, y: baseY + 26, z: cz, name: 'Maracanã' };
  function setNight(t) { lampMat.emissiveIntensity = t * 1.6; }
  return { group, aabbs, landmark, setNight };
}

// ---------------------------------------------------------------------------
// Arcos da Lapa — white two-tier aqueduct; the road at x=80 passes through an arch.
export function buildArches() {
  const zPos = -240;
  const baseY = groundHeight(80, zPos) - 0.2;
  const left = -7.5, right = 167.5; // local x extents (world x)
  const H = 26;

  const shape = new THREE.Shape();
  shape.moveTo(left, 0);
  shape.lineTo(right, 0);
  shape.lineTo(right, H);
  shape.lineTo(left, H);
  shape.closePath();

  // bottom tier: 7 big arches (17m wide, spring 5.5m, semicircle top)
  for (let k = 0; k < 7; k++) {
    const c = 8 + k * 24;
    const hole = new THREE.Path();
    hole.moveTo(c - 8.5, 0);
    hole.lineTo(c - 8.5, 5.5);
    hole.absarc(c, 5.5, 8.5, Math.PI, 0, true);
    hole.lineTo(c + 8.5, 0);
    hole.closePath();
    shape.holes.push(hole);
  }
  // top tier: smaller arches
  for (let k = 0; k < 7; k++) {
    const c = 8 + k * 24;
    const hole = new THREE.Path();
    hole.moveTo(c - 5, 16);
    hole.lineTo(c - 5, 20);
    hole.absarc(c, 20, 5, Math.PI, 0, true);
    hole.lineTo(c + 5, 16);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, { depth: 4, bevelEnabled: false });
  const archMat = new THREE.MeshLambertMaterial({ color: 0xf0ece2 });
  const mesh = new THREE.Mesh(geo, archMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  group.position.set(0, baseY, zPos - 2);

  // pillar AABBs (between arch openings) — matches the geometry
  const aabbs = [];
  const piers = [[left, 8 - 8.5]];
  for (let k = 0; k < 6; k++) piers.push([8 + k * 24 + 8.5, 8 + (k + 1) * 24 - 8.5]);
  piers.push([8 + 6 * 24 + 8.5, right]);
  for (const [a, b] of piers) {
    aabbs.push({ minX: a, maxX: b, minZ: zPos - 2, maxZ: zPos + 2, height: H });
  }

  const landmark = { x: 80, y: baseY + H, z: zPos, name: 'Arcos da Lapa' };
  return { group, aabbs, landmark };
}
