// buildings.js — downtown quadras + the famous Copacabana beachfront wall of towers.
// Ten facade materials, all buildings merged into ten meshes. Windows light up at
// night. Every building also gets its own vertex-color tint so two towers sharing
// a facade texture still read as different paint jobs, and inland quadras mix in
// contrasting painted ground floors — Rio's centro jumble, not a copy-paste grid.
import * as THREE from 'three';
import { groundHeight, hillHeight, coastalX, rand, randRange } from './terrain.js';
import { pushBuildingBox, sinkToGeometry } from './geometry.js';
import { makeFacadeTexture } from './textures.js';
import { GRID_XS, GRID_ZS } from './roads.js';

const N_VARIANTS = 10;
// the beachfront wall keeps its cream/white/warm hotel character
const BEACH_VARIANTS = [0, 1, 4, 6];

export function buildBuildings() {
  const sinks = [];
  for (let v = 0; v < N_VARIANTS; v++) sinks.push({ pos: [], nor: [], uv: [], col: [] });
  const aabbs = [];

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

  function pushTinted(variant, tint, cx, baseY, cz, w, h, d) {
    const sink = sinks[variant];
    const before = sink.pos.length;
    pushBuildingBox(sink, cx, baseY, cz, w, h, d, 3);
    const n = (sink.pos.length - before) / 3;
    for (let i = 0; i < n; i++) sink.col.push(tint[0], tint[1], tint[2]);
  }

  // paintedBase: chance of a contrasting ground-floor volume (inland quadras only)
  function addBuilding(cx, cz, w, d, h, variant, opts) {
    const base = groundHeight(cx, cz) - 3.5; // sink into slopes
    const tint = makeTint(opts && opts.beach ? 0.14 : 0.26);
    let footW = w, footD = d;
    if (opts && opts.paintedBase && h > 15 && rand() < 0.5) {
      // contrasting painted ground floor: slightly proud base, tower inset above
      const bv = (variant + 3 + ((rand() * 5) | 0)) % N_VARIANTS;
      footW = w + 1.2; footD = d + 1.2;
      pushTinted(bv, makeTint(0.26), cx, base, cz, footW, 4.6 + 3.5, footD);
      pushTinted(variant, tint, cx, base + 4.6 + 3.5, cz, w, h - 4.6, d);
    } else {
      pushTinted(variant, tint, cx, base, cz, w, h + 3.5, d);
    }
    // some towers get a rooftop volume
    if (h > 26 && rand() < 0.45) {
      pushTinted(variant, tint, cx + randRange(-2, 2), base + h + 3.5, cz + randRange(-2, 2),
        w * 0.45, randRange(3, 6), d * 0.45);
    }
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

  const group = new THREE.Group();
  const materials = [];
  for (let v = 0; v < N_VARIANTS; v++) {
    if (sinks[v].pos.length === 0) continue;
    const { map, emissiveMap } = makeFacadeTexture(v);
    const mat = new THREE.MeshLambertMaterial({
      map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0,
      vertexColors: true, // per-building paint tint (emissive windows stay untinted)
    });
    materials.push(mat);
    const geo = sinkToGeometry(sinks[v]);
    geo.setAttribute('color', new THREE.Float32BufferAttribute(sinks[v].col, 3));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  function setNight(t) {
    for (const m of materials) m.emissiveIntensity = t * 1.25;
  }
  return { group, aabbs, setNight };
}
