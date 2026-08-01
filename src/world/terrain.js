// terrain.js — analytic Rio terrain: beach shoreline, granite hills, height/water queries,
// and the single vertex-colored terrain mesh (city ground + Copacabana sand + forested morros).
import * as THREE from 'three';
import { makeGroundDetailTexture } from './textures.js';

export const WORLD = 1100; // world spans [-WORLD, WORLD]
export const CITY_H = 2.4; // flat city plateau height

// Eastern shoreline: gently curving Copacabana arc. x > shorelineX(z) heads into the Atlantic.
export function shorelineX(z) {
  return 704 + 26 * Math.sin(z * 0.0028) + 14 * Math.sin(z * 0.0011 + 2.0);
}

// The morros of Rio — gaussian granite. {x,z,h,s, rock?} rock = bare granite look (Sugarloaf).
export const HILLS = [
  { x: -820, z: -80, h: 205, s: 130, rock: 0.2, name: 'corcovado' },
  { x: -700, z: 140, h: 45, s: 150, rock: 0.1 },
  { x: -1090, z: 820, h: 140, s: 200, rock: 0.15 },
  { x: -620, z: 560, h: 72, s: 150, rock: 0.0, name: 'favela' },
  { x: 740, z: -680, h: 95, s: 55, rock: 0.75, name: 'urca' },
  { x: 880, z: -810, h: 200, s: 70, rock: 0.9, name: 'paoDeAcucar' },
  { x: -520, z: -1040, h: 70, s: 150, rock: 0.1 },
  { x: 640, z: 980, h: 42, s: 90, rock: 0.6, name: 'arpoador' },
  { x: -1020, z: -520, h: 130, s: 200, rock: 0.2 },
];

const EDGE = Math.exp(-4.5); // gaussian value at the 3σ cutoff
export function hillHeight(x, z) {
  let h = 0;
  for (let i = 0; i < HILLS.length; i++) {
    const H = HILLS[i];
    const dx = x - H.x, dz = z - H.z;
    const d2 = dx * dx + dz * dz;
    const s2 = H.s * H.s;
    if (d2 > 9 * s2) continue;
    // shifted so the contribution reaches exactly 0 at 3σ — no cliffs at the cutoff
    h += H.h * (Math.exp(-d2 / (2 * s2)) - EDGE);
  }
  return h;
}

// Master ground height: city plateau -> beach slope -> ocean floor, plus hills.
export function groundHeight(x, z) {
  const shore = shorelineX(z);
  let h;
  if (x < shore - 64) {
    h = CITY_H;
  } else if (x < shore) {
    const t = (x - (shore - 64)) / 64;
    h = CITY_H * (1 - t * t * (3 - 2 * t)); // smoothstep down to 0 at waterline
  } else {
    const t = Math.min(1, (x - shore) / 130);
    h = -9.5 * t * (2 - t); // ease down to -9.5 ocean floor
  }
  return h + hillHeight(x, z);
}

export function isWaterAt(x, z) {
  return groundHeight(x, z) < -0.45;
}

// Coastal avenue centerline hugs the shore at a fixed setback.
export function coastalX(z) { return shorelineX(z) - 88; }

// deterministic pseudo-random (so the city is identical every load)
let _seed = 1337;
export function rand() {
  _seed = (_seed * 16807) % 2147483647;
  return (_seed - 1) / 2147483646;
}
export function randRange(a, b) { return a + rand() * (b - a); }
export function reseed(n) { _seed = n; }

// Independent deterministic streams for NEW decorative randomness (rooftop
// clutter, palm lean, ...). These never touch rand(), so the shared sequence —
// and with it every obstacle AABB and spawn — stays byte-identical.
export function makePrng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// smooth deterministic 2D noise (two warped sine octaves — cheap, tileless)
function fnoise(x, z) {
  return Math.sin(x * 0.021 + Math.sin(z * 0.0137) * 2.3) *
         Math.sin(z * 0.0173 + Math.sin(x * 0.0091) * 1.9);
}

// ---------------------------------------------------------------------------
// Terrain mesh: one draw call, vertex colors paint sand / city ground / jungle / granite.
// Column density is graded toward the shoreline so the wet-sand waterline and
// dune banding resolve at ~5m while the far inland keeps ~12m cells (same
// triangle budget as a uniform grid).
export function buildTerrainMesh(assets) {
  const SEG = 256;
  const geo = new THREE.PlaneGeometry(WORLD * 2, WORLD * 2, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);

  // piecewise-linear CDF through (t,x): (0,-1100) (0.52,470) (0.80,830) (1,1100)
  function warpX(x) {
    const t = (x / WORLD + 1) / 2;
    if (t < 0.52) return -1100 + (t / 0.52) * 1570;
    if (t < 0.80) return 470 + ((t - 0.52) / 0.28) * 360;
    return 830 + ((t - 0.80) / 0.20) * 270;
  }

  const cSand = new THREE.Color(0xead7a6);
  const cSandLight = new THREE.Color(0xf4e4ba);
  const cSandWet = new THREE.Color(0xb2986b);
  const cCity = new THREE.Color(0xb9b0a2);
  const cGrass = new THREE.Color(0x4e8f3c);
  const cGrassDry = new THREE.Color(0x8d9c4a);
  const cJungle = new THREE.Color(0x2f6b2e);
  const cRock = new THREE.Color(0x8d8779);
  const cRockDark = new THREE.Color(0x6c675b);
  const cRockLight = new THREE.Color(0xaba28c);
  const cSea = new THREE.Color(0x9a9c7e);
  const tmp = new THREE.Color();
  const tmp2 = new THREE.Color();
  const clamp = THREE.MathUtils.clamp;

  for (let i = 0; i < count; i++) {
    const x = warpX(pos.getX(i)), z = pos.getZ(i);
    pos.setX(i, x);
    const y = groundHeight(x, z);
    pos.setY(i, y);

    // slope estimate
    const e = 4;
    const dyx = groundHeight(x + e, z) - groundHeight(x - e, z);
    const dyz = groundHeight(x, z + e) - groundHeight(x, z - e);
    const slope = Math.sqrt(dyx * dyx + dyz * dyz) / (2 * e);

    const shore = shorelineX(z);
    const hill = y - (x < shore - 64 ? CITY_H : 0);
    const nA = fnoise(x, z);                          // broad patches
    const nB = fnoise(x * 3.6 + 137, z * 3.6 - 71);   // fine grain

    if (y < 0.2 && x > shore - 70) {
      // underwater / soaked sand right at the waterline
      tmp.copy(cSandWet).lerp(cSea, clamp(-y / 6, 0, 1));
      tmp.offsetHSL(0, 0, nB * 0.012);
    } else if (x > shore - 70 && hill < 6) {
      // Copacabana sand: dune banding parallel to the water + fine speckle
      const band = 0.5 + 0.5 * Math.sin((x - shore) * 0.22 + nA * 2.6);
      tmp.copy(cSand).lerp(cSandLight, band * 0.6);
      tmp.offsetHSL(0, 0.012 * nA, 0.016 * nB);
      // darker wet band climbing from the waterline, drying out by y≈0.95
      const wet = 1 - clamp((y - 0.15) / 0.8, 0, 1);
      tmp.lerp(cSandWet, wet * 0.85);
      // soften the city/beach seam over ~14m instead of a hard cut
      const seam = clamp((x - (shore - 70)) / 14, 0, 1);
      if (seam < 1) {
        tmp2.copy(cCity).offsetHSL(0, 0.015 * nA, 0.02 * nA);
        tmp.lerp(tmp2, 1 - seam);
      }
    } else if (hill > 4 || slope > 0.16) {
      // morro: patchy tropical green, streaked granite where steep
      let rockiness = clamp((slope - 0.3) * 3.0, 0, 1);
      for (let k = 0; k < HILLS.length; k++) {
        const H = HILLS[k];
        if (!H.rock) continue;
        const dx = x - H.x, dz = z - H.z;
        const w = Math.exp(-(dx * dx + dz * dz) / (2 * H.s * H.s * 1.4));
        rockiness = Math.max(rockiness, H.rock * w * clamp(slope * 4, 0.3, 1));
      }
      const g = clamp(hill / 90, 0, 1);
      tmp.copy(cGrass).lerp(cJungle, g);
      const dry = Math.max(0, nA) * (1 - g);          // sun-dried straw patches low
      tmp.lerp(cGrassDry, dry * 0.55);
      tmp.offsetHSL(0.01 * nB, 0.02 * nA, 0.022 * nB);
      if (rockiness > 0.005) {
        // granite: dark rain-streak bands + pale sun-worn crowns (the Sugarloaf look)
        const streak = 0.5 + 0.5 * Math.sin(x * 0.145 + z * 0.23 + nA * 3.2);
        tmp2.copy(cRock).lerp(cRockDark, streak * 0.6);
        tmp2.lerp(cRockLight, clamp((y - 45) / 130, 0, 1) * (0.35 + 0.4 * (1 - streak)));
        tmp2.offsetHSL(0, 0, nB * 0.02);
        tmp.lerp(tmp2, rockiness);
      }
    } else {
      // flat city ground with warm blotchy variation
      const n = Math.sin(x * 0.05) * Math.sin(z * 0.043);
      tmp.copy(cCity).offsetHSL(0, 0.015 * n, 0.02 * n);
      tmp.offsetHSL(0.004 * nA, 0.018 * nA, 0.02 * nB);
      // soften into (patchy) grass at the city fringe / park strips
      const fringe = clamp((hill - 1.5) / 3, 0, 1);
      if (fringe > 0) {
        tmp2.copy(cGrass).lerp(cGrassDry, Math.max(0, nA) * 0.5);
        tmp.lerp(tmp2, fringe * 0.8);
      }
    }
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const detail = makeGroundDetailTexture();
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
  detail.repeat.set(160, 160);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, map: detail, roughness: 0.965, metalness: 0,
  });
  if (assets && assets.texture && assets.texture('sand-n')) {
    // faint real-ground relief (ambientCG, CC0) — ~7m tiling, subtle enough to
    // read as sand ripple on the beach and packed dirt in town
    mat.normalMap = assets.tiled('sand-n', 300, 300);
    mat.normalScale = new THREE.Vector2(0.35, 0.35);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}
