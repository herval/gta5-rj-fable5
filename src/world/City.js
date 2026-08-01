// City.js — CARIOCA's Rio de Janeiro. Terrain, ocean, roads, Copacabana,
// Cristo, Pão de Açúcar, Maracanã, Lapa, favela — all procedural, all here.
import * as THREE from 'three';
import {
  groundHeight, isWaterAt, buildTerrainMesh, reseed, coastalX,
} from './terrain.js';
import {
  defineRoads, buildGraph, buildRoadMeshes, buildCalcadao, GRID_ZS,
} from './roads.js';
import { densify } from './geometry.js';
import { buildBuildings } from './buildings.js';
import { buildCristo, buildCableCar, buildStadium, buildArches } from './landmarks.js';
import { buildLamps, buildKiosks, buildUmbrellas, buildTrafficLights } from './props.js';
import { buildPalms, buildJungle, buildFavela, buildGarden } from './nature.js';
import { buildOcean } from './ocean.js';
import { buildMinimap } from './minimap.js';
import { SpatialHash } from './spatialhash.js';

export class City {
  constructor(game) {
    this.game = game;
    reseed(20260728);

    const root = new THREE.Group();
    root.name = 'city';
    this.root = root;

    this._hash = new SpatialHash(36);
    this._nightFns = [];
    this._night = 0;

    // ---- terrain & ocean --------------------------------------------------
    root.add(buildTerrainMesh(game.assets));
    this.oceanMesh = buildOcean();
    root.add(this.oceanMesh);

    // ---- roads + graph ----------------------------------------------------
    const roads = defineRoads();
    this.roadGraph = buildGraph(roads);
    const { roadMesh, sidewalkMesh, curbMesh, lampData } = buildRoadMeshes(roads, game.assets);
    root.add(roadMesh, sidewalkMesh, curbMesh);
    const calc = buildCalcadao(game.assets);
    root.add(calc.mesh);

    // dense point sets used for scatter avoidance
    const roadPts = [];
    const hillPts = [];
    let favelaPts = [];
    for (const r of roads) {
      const fine = r.kind === 'hill' || r.name === 'stadiumRoad';
      const pts = densify(r.pts, fine ? 6 : 12);
      if (fine) hillPts.push(...pts);
      else roadPts.push(...pts);
      if (r.name === 'favelaRoad') favelaPts = pts;
    }
    this._favelaTop = favelaPts[favelaPts.length - 1];

    // ---- buildings --------------------------------------------------------
    const bld = buildBuildings();
    root.add(bld.group);
    this._hash.insertAll(bld.aabbs);
    this._nightFns.push(bld.setNight);

    // ---- landmarks --------------------------------------------------------
    const cristo = buildCristo();
    root.add(cristo.group);
    this._hash.insertAll(cristo.aabbs);
    this._nightFns.push(cristo.setNight);

    const cable = buildCableCar();
    root.add(cable.group);
    this._hash.insertAll(cable.aabbs);
    this._cable = cable;

    const stadium = buildStadium();
    root.add(stadium.group);
    this._hash.insertAll(stadium.aabbs);
    this._nightFns.push(stadium.setNight);

    const arches = buildArches();
    root.add(arches.group);
    this._hash.insertAll(arches.aabbs);

    // ---- props & nature ---------------------------------------------------
    const lamps = buildLamps(lampData, game.assets);
    root.add(lamps.group);
    this._hash.insertAll(lamps.aabbs);
    this._nightFns.push(lamps.setNight);

    const trafficLights = buildTrafficLights(game.assets);
    if (trafficLights) {
      root.add(trafficLights.group);
      this._hash.insertAll(trafficLights.aabbs);
    }

    const kiosks = buildKiosks();
    root.add(kiosks.group);
    this._hash.insertAll(kiosks.aabbs);
    this._nightFns.push(kiosks.setNight);

    root.add(buildUmbrellas(game.assets).group);

    const palms = buildPalms({ roadPts, hillPts }, game.assets);
    root.add(palms.group);
    this._hash.insertAll(palms.aabbs);

    const garden = buildGarden({ roadPts, hillPts }, game.assets);
    if (garden) {
      root.add(garden.group);
      this._hash.insertAll(garden.aabbs);
    }

    root.add(buildJungle({ hillPts }).group);

    const favela = buildFavela({ favelaPts });
    root.add(favela.group);
    this._hash.insertAll(favela.aabbs);
    this._nightFns.push(favela.setNight);

    // ---- landmarks table --------------------------------------------------
    this.landmarks = {
      cristo: cristo.landmark,
      paoDeAcucar: { x: 880, y: groundHeight(880, -810), z: -810, name: 'Pão de Açúcar' },
      maracana: stadium.landmark,
      praia: { x: coastalX(150) + 48, y: groundHeight(coastalX(150) + 48, 150), z: 150, name: 'Praia de Copacabana' },
      favela: favela.landmark,
      lapa: arches.landmark,
    };

    // ---- spawns -----------------------------------------------------------
    this.spawn = this._buildSpawns();

    // ---- minimap + road node buckets --------------------------------------
    this.minimap = buildMinimap(this.roadGraph, this.landmarks);
    this._buildNodeBuckets();

    game.scene.add(root);
  }

  // ------------------------------------------------------------------ spawns
  _buildSpawns() {
    const player = { x: coastalX(150) + 19, z: 150, heading: 2.9 }; // calçadão, golden view

    const vehicles = [];
    // curbside along Av. Atlântica (skip the connector mouths)
    const coastZ = [-440, -370, -290, -215, -70, 50, 135, 215, 290, 370, 445, 520];
    for (let i = 0; i < coastZ.length; i++) {
      const z = coastZ[i];
      let nearMouth = false;
      for (const gz of GRID_ZS) if (Math.abs(z - gz) < 26) nearMouth = true;
      if (nearMouth) continue;
      const side = i % 3 === 0 ? 1 : -1;
      vehicles.push({ x: coastalX(z) + side * 4.6, z, heading: side > 0 ? 0 : Math.PI });
    }
    // parked downtown — curbside rows give the grid a lived-in look
    vehicles.push({ x: 245.2, z: 60, heading: 0 });
    vehicles.push({ x: 74.8, z: -60, heading: Math.PI });
    vehicles.push({ x: -85.2, z: 220, heading: Math.PI });
    vehicles.push({ x: 405.2, z: -220, heading: 0 });
    vehicles.push({ x: -234.8, z: 340, heading: 0 });
    vehicles.push({ x: 120, z: -155.2, heading: Math.PI / 2 }); // by the Lapa plaza
    vehicles.push({ x: 245.2, z: 105, heading: 0 });
    vehicles.push({ x: 245.2, z: -35, heading: 0 });
    vehicles.push({ x: 74.8, z: 28, heading: Math.PI });
    vehicles.push({ x: -85.2, z: -120, heading: Math.PI });
    vehicles.push({ x: -245.2, z: -60, heading: Math.PI });
    vehicles.push({ x: 405.2, z: 118, heading: 0 });
    vehicles.push({ x: 565.2, z: -260, heading: 0 });
    vehicles.push({ x: -394.8, z: 120, heading: Math.PI });
    vehicles.push({ x: 42, z: 165.2, heading: -Math.PI / 2 });
    vehicles.push({ x: -150, z: 474.8, heading: Math.PI / 2 });
    vehicles.push({ x: 300, z: -324.8, heading: Math.PI / 2 });
    vehicles.push({ x: -320, z: -165.2, heading: -Math.PI / 2 });

    const t = this._favelaTop || { x: -678, z: 599 };
    const missionSpots = [
      { x: coastalX(60) + 30, z: 60, name: 'Quiosque do Zé' },
      { x: coastalX(720) + 19, z: 720, name: 'Posto 6' },
      { x: 110, z: -214, name: 'Arcos da Lapa' },
      { x: -140, z: -656, name: 'Portão do Maracanã' },
      { x: -540, z: -90, name: 'Mirante do Corcovado' },
      { x: t.x, z: t.z, name: 'Laje da Favela' },
      { x: 622, z: -580, name: 'Bondinho do Pão de Açúcar' },
      { x: 248, z: 90, name: 'Centro' },
      { x: -74, z: 322, name: 'Feira de Rua' },
      { x: coastalX(-360) + 19, z: -360, name: 'Calçadão' },
    ];
    return { player, vehicles, missionSpots };
  }

  // ------------------------------------------------------- road node buckets
  _buildNodeBuckets() {
    const CELL = 64;
    this._nodeCell = CELL;
    this._nodeBuckets = new Map();
    for (const n of this.roadGraph.nodes) {
      const k = (Math.floor(n.x / CELL) + 512) * 4096 + Math.floor(n.z / CELL) + 512;
      let arr = this._nodeBuckets.get(k);
      if (!arr) { arr = []; this._nodeBuckets.set(k, arr); }
      arr.push(n);
    }
  }

  // ------------------------------------------------------------- public API
  getGroundHeight(x, z) { return groundHeight(x, z); }

  isWater(x, z) { return isWaterAt(x, z); }

  queryObstacles(x, z, radius) { return this._hash.query(x, z, radius); }

  nearestRoadNode(x, z) {
    const CELL = this._nodeCell;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let best = null, bestD = Infinity;
    for (let ring = 0; ring <= 20; ring++) {
      for (let i = -ring; i <= ring; i++) {
        for (let j = -ring; j <= ring; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
          const arr = this._nodeBuckets.get((cx + i + 512) * 4096 + cz + j + 512);
          if (!arr) continue;
          for (const n of arr) {
            const dx = n.x - x, dz = n.z - z;
            const d = dx * dx + dz * dz;
            if (d < bestD) { bestD = d; best = n; }
          }
        }
      }
      // one extra ring after a hit ensures true nearest across cell borders
      if (best && ring >= Math.ceil(Math.sqrt(bestD) / CELL)) break;
    }
    if (!best) {
      for (const n of this.roadGraph.nodes) {
        const dx = n.x - x, dz = n.z - z;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = n; }
      }
    }
    return best;
  }

  setNightMode(t) {
    const v = THREE.MathUtils.clamp(Number(t) || 0, 0, 1);
    this._night = v;
    for (const fn of this._nightFns) {
      try { fn(v); } catch (e) { /* a broken night toggle never kills the city */ }
    }
    const u = this.oceanMesh?.material?.uniforms;
    if (u?.uNight) u.uNight.value = v;
  }

  update(dt, elapsed) {
    // the bondinho glides its cable
    if (this._cable) this._cable.update(elapsed);
    // FX owns uTime; drive it ourselves only if FX is missing/broken
    const u = this.oceanMesh?.material?.uniforms;
    if (u?.uTime && !this.game.fx) u.uTime.value = elapsed;
  }
}
