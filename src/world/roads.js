// roads.js — the drivable Rio: coastal avenue, downtown grid, favela spiral,
// Corcovado climb, stadium run. Builds meshes + the connected roadGraph.
import * as THREE from 'three';
import { groundHeight, coastalX } from './terrain.js';
import { buildRibbon, densify, mergeGeoms } from './geometry.js';
import { makeAsphaltTexture, makeSidewalkTexture, makeCalcadaoTexture } from './textures.js';

export const GRID_XS = [-400, -240, -80, 80, 240, 400, 560];
export const GRID_ZS = [-480, -320, -160, 0, 160, 320, 480];

export function defineRoads() {
  const roads = [];

  // Coastal avenue (Av. Atlântica) — hugs the shoreline curve. Step 20 hits every grid z.
  const coast = [];
  for (let z = -640; z <= 800; z += 20) coast.push({ x: coastalX(z), z });
  roads.push({ pts: coast, width: 14, kind: 'avenue', sidewalk: 'west' });

  // Downtown grid
  for (const gx of GRID_XS) {
    const pts = [];
    for (let z = GRID_ZS[0]; z <= GRID_ZS[GRID_ZS.length - 1]; z += 20) pts.push({ x: gx, z });
    roads.push({ pts, width: 14, kind: 'street', sidewalk: 'both' });
  }
  for (const gz of GRID_ZS) {
    const pts = [];
    for (let x = GRID_XS[0]; x <= GRID_XS[GRID_XS.length - 1]; x += 20) pts.push({ x, z: gz });
    roads.push({ pts, width: 14, kind: 'street', sidewalk: 'both' });
  }
  // Connectors: every horizontal street reaches the coastal avenue
  for (const gz of GRID_ZS) {
    roads.push({
      pts: [{ x: 560, z: gz }, { x: coastalX(gz), z: gz }],
      width: 14, kind: 'street', sidewalk: 'both',
    });
  }

  // Favela spiral — winds up the morro from the SE grid corner. The radius tracks
  // equal altitude gain per meter (inverted gaussian), like a real contouring road.
  {
    const cx = -620, cz = 560, S = 150, HH = 72;
    const start = { x: -400, z: 480 };
    const r0 = Math.hypot(start.x - cx, start.z - cz);
    const th0 = Math.atan2(start.z - cz, start.x - cx);
    const h0 = HH * Math.exp(-(r0 * r0) / (2 * S * S));
    const h1 = HH * Math.exp(-(70 * 70) / (2 * S * S));
    const pts = [];
    const N = 32;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const ht = h0 + (h1 - h0) * t;
      const r = Math.sqrt(-2 * S * S * Math.log(ht / HH));
      const th = th0 + 4.0 * t;
      pts.push({ x: cx + r * Math.cos(th), z: cz + r * Math.sin(th) });
    }
    roads.push({ pts, width: 8.5, kind: 'hill', sidewalk: null, name: 'favelaRoad' });
  }

  // Corcovado approach — climbs west into the forest
  roads.push({
    pts: [
      { x: -400, z: -160 }, { x: -460, z: -185 }, { x: -510, z: -150 },
      { x: -540, z: -90 },
    ],
    width: 10, kind: 'hill', sidewalk: null, name: 'corcovadoRoad',
  });

  // Stadium run — north from downtown to the Maracanã gate
  roads.push({
    pts: [{ x: -80, z: -480 }, { x: -80, z: -600 }, { x: -110, z: -646 }, { x: -140, z: -668 }],
    width: 10, kind: 'street', sidewalk: null, name: 'stadiumRoad',
  });

  // Urca spur — from the avenue's north end to the cable-car station forecourt
  roads.push({
    pts: [{ x: coastalX(-600), z: -600 }, { x: 612, z: -586 }],
    width: 10, kind: 'street', sidewalk: null, name: 'urcaSpur',
  });

  return roads;
}

// ---------------------------------------------------------------------------
// Graph: nodes merged by position, subdivided ≤ 50m, verified connected via BFS.
export function buildGraph(roads) {
  const nodes = [];
  const edges = [];
  const adj = [];
  const keyMap = new Map();
  const edgeSet = new Set();

  function nodeAt(x, z) {
    const key = `${Math.round(x * 2)}_${Math.round(z * 2)}`;
    let id = keyMap.get(key);
    if (id === undefined) {
      id = nodes.length;
      nodes.push({ id, x, z });
      adj.push([]);
      keyMap.set(key, id);
    }
    return id;
  }
  function link(a, b) {
    if (a === b) return;
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (edgeSet.has(k)) return;
    edgeSet.add(k);
    edges.push([a, b]);
    adj[a].push(b);
    adj[b].push(a);
  }

  for (const road of roads) {
    const pts = densify(road.pts, 50);
    let prev = nodeAt(pts[0].x, pts[0].z);
    for (let i = 1; i < pts.length; i++) {
      const cur = nodeAt(pts[i].x, pts[i].z);
      link(prev, cur);
      prev = cur;
    }
  }

  // BFS connectivity check
  if (nodes.length > 0) {
    const seen = new Uint8Array(nodes.length);
    const queue = [0];
    seen[0] = 1;
    let count = 1;
    while (queue.length) {
      const n = queue.pop();
      for (const m of adj[n]) if (!seen[m]) { seen[m] = 1; count++; queue.push(m); }
    }
    if (count !== nodes.length) {
      console.warn(`[City] roadGraph NOT fully connected: ${count}/${nodes.length} reachable`);
    }
  }

  return {
    nodes,
    edges,
    neighbors(id) { return adj[id] || []; },
    _adj: adj,
  };
}

// ---------------------------------------------------------------------------
function offsetPolyline(pts, off) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b.x - a.x, dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    out.push({ x: pts[i].x + (-dz / l) * off, z: pts[i].z + (dx / l) * off });
  }
  return out;
}

export function buildRoadMeshes(roads, assets) {
  const roadGeos = [];
  const walkGeos = [];
  const curbGeos = [];
  const lampData = [];

  for (const road of roads) {
    const step = road.kind === 'hill' ? 10 : 20;
    const pts = densify(road.pts, step);
    const lift = road.kind === 'hill' ? 0.3 : 0.12;
    roadGeos.push({ geo: buildRibbon(pts, road.width, groundHeight, lift, 36) });

    // sidewalks + the light concrete curb lip between walk and asphalt
    const sides = road.sidewalk === 'both' ? [-1, 1] : road.sidewalk === 'west' ? [-1] : [];
    for (const s of sides) {
      const off = s * (road.width / 2 + 2.4);
      const walkPts = offsetPolyline(pts, off);
      walkGeos.push({ geo: buildRibbon(walkPts, 4.4, groundHeight, 0.26, 8) });
      const curbPts = offsetPolyline(pts, s * (road.width / 2 + 0.35));
      curbGeos.push({ geo: buildRibbon(curbPts, 0.7, groundHeight, 0.3, 8) });
    }

    // lamp posts: along streets & avenue, alternating sides, every ~45m
    if (road.kind !== 'hill') {
      let acc = 0, side = 1;
      for (let i = 1; i < pts.length; i++) {
        acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
        if (acc >= 45) {
          acc = 0;
          const off = side * (road.width / 2 + 1.6);
          side = -side;
          const a = pts[i - 1], b = pts[i];
          const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
          const x = b.x + (-dz / l) * off, z = b.z + (dx / l) * off;
          // arm points back over the roadway (rotY convention: +X → (cos a, -sin a))
          const s = Math.sign(off) || 1;
          lampData.push({ x, z, angle: Math.atan2(s * dx, s * dz) });
        }
      }
    }
  }

  const asphalt = makeAsphaltTexture();
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt, roughness: 0.94, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  // real asphalt micro-surface (ambientCG, CC0) riding under the procedural
  // color map — r170 gives every map its own UV transform, so the PBR detail
  // tiles ~4.7m while the lane markings keep their 36m ribbon tile
  if (assets && assets.texture && assets.texture('asphalt-n')) {
    roadMat.normalMap = assets.tiled('asphalt-n', 3, 7.7);
    roadMat.normalScale = new THREE.Vector2(0.55, 0.55);
    roadMat.roughnessMap = assets.tiled('asphalt-r', 3, 7.7);
    roadMat.roughness = 1.0;
  }
  const roadMesh = new THREE.Mesh(mergeGeoms(roadGeos), roadMat);
  roadMesh.receiveShadow = true;
  roadMesh.name = 'roads';

  const walkTex = makeSidewalkTexture();
  const walkMat = new THREE.MeshStandardMaterial({ map: walkTex, roughness: 0.9, metalness: 0 });
  if (assets && assets.texture && assets.texture('paving-n')) {
    walkMat.normalMap = assets.tiled('paving-n', 2, 3.6);
    walkMat.normalScale = new THREE.Vector2(0.5, 0.5);
    walkMat.roughnessMap = assets.tiled('paving-r', 2, 3.6);
    walkMat.roughness = 1.0;
  }
  const sidewalkMesh = new THREE.Mesh(mergeGeoms(walkGeos), walkMat);
  sidewalkMesh.receiveShadow = true;
  sidewalkMesh.name = 'sidewalks';

  // curbs: one merged mesh, slightly proud of both surfaces so the pale
  // concrete edge catches the sun along every street
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xc9c5b9, roughness: 0.82, metalness: 0 });
  const curbMesh = new THREE.Mesh(mergeGeoms(curbGeos), curbMat);
  curbMesh.receiveShadow = true;
  curbMesh.name = 'curbs';

  return { roadMesh, sidewalkMesh, curbMesh, lampData };
}

// The Copacabana promenade — a 20m wave-mosaic ribbon on the beach side of the avenue.
export function buildCalcadao(assets) {
  const pts = [];
  for (let z = -620; z <= 800; z += 20) pts.push({ x: coastalX(z) + 19, z });
  const geo = buildRibbon(pts, 20, groundHeight, 0.18, 32);
  const t = makeCalcadaoTexture();
  // polished portuguese stone — low roughness so the mosaic glints at golden hour
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0 });
  if (assets && assets.texture && assets.texture('paving-n')) {
    // gentle real-stone relief under the wave mosaic (own 2.2m tiling)
    mat.normalMap = assets.tiled('paving-n', 9, 14.5);
    mat.normalScale = new THREE.Vector2(0.32, 0.32);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'calcadao';
  return { mesh, pts };
}
