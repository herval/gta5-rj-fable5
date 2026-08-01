// Instanced pedestrian crowd: 8 draw calls for the whole population.
// Each ped is a set of slots across per-part InstancedMeshes, animated by
// composing matrices per frame (no per-frame allocations).
import * as THREE from 'three';
import { makePedGeometries, makeStripeTexture, makeFaceTexture, pickOutfit, copOutfit } from './pedBodies.js';
import { PedVisualsGLB } from './PedVisualsGLB.js';

export const MAX_PEDS = 104;
const CIV_TARGET = 84;
const SPAWN_MIN = 42, SPAWN_MAX = 118, DESPAWN = 150;
const SIDEWALK_OFF = 8.0; // road ~14m wide → half 7 + margin

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// part layout: [offsetX, offsetY, offsetZ, animChannel]
const PARTS = [
  ['legL', -0.095, 0.85, 0],
  ['legR', 0.095, 0.85, 0],
  ['armL', -0.275, 1.36, 0],
  ['armR', 0.275, 1.36, 0],
  ['torso', 0, 1.13, 0],   // variant: plain OR striped
  ['shorts', 0, 0.80, 0],
  ['head', 0, 1.53, 0],
  ['hair', 0, 1.575, 0],
];

export class PedCrowd {
  constructor(game) {
    this.game = game;
    this.peds = [];          // live ped objects (all states incl. dead-fading)
    this._free = [];
    for (let i = MAX_PEDS - 1; i >= 0; i--) this._free.push(i);
    this._nextId = 1;
    this._streamT = 0;
    this._chatT = 0;
    this._nearNodesT = 0;
    this._nearNodes = [];
    this._nodeById = null;
    this._screamBudget = 2;
    this._rng = Math.random;

    // asset-based crowd when the character GLBs loaded (CONTRACT v2);
    // otherwise the original instanced procedural bodies below
    this.glb = PedVisualsGLB.available(game.assets) ? new PedVisualsGLB(game, MAX_PEDS) : null;
    this._dt = 1 / 60;
    if (this.glb) { this.meshes = null; this._meshList = []; return; }

    const geo = makePedGeometries();
    // MeshStandardMaterial: picks up the scene environment map (FX sets it) for
    // soft speculars. vertexColors carries the baked per-part AO; per-instance
    // outfit colors still multiply on top via instanceColor.
    const mk = (g, opts = {}) => {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff, vertexColors: true, metalness: 0, roughness: 0.9, ...opts,
      });
      const im = new THREE.InstancedMesh(g, mat, MAX_PEDS);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.castShadow = true;
      im.count = MAX_PEDS;
      for (let i = 0; i < MAX_PEDS; i++) { im.setMatrixAt(i, _zero); im.setColorAt(i, WHITE); }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      game.scene.add(im);
      return im;
    };
    this.meshes = {
      legL: mk(geo.leg, { roughness: 0.8 }), legR: mk(geo.leg, { roughness: 0.8 }),
      armL: mk(geo.arm, { roughness: 0.8 }), armR: mk(geo.arm, { roughness: 0.8 }),
      torso: mk(geo.torso, { roughness: 0.95 }), torsoK: mk(geo.torso, { roughness: 0.95, map: makeStripeTexture() }),
      shorts: mk(geo.shorts, { roughness: 0.95 }),
      head: mk(geo.head, { roughness: 0.65, map: makeFaceTexture() }),
      hair: mk(geo.hair, { roughness: 0.55 }),
    };
    const m = this.meshes;
    this._meshList = [m.legL, m.legR, m.armL, m.armR, m.torso, m.torsoK, m.shorts, m.head, m.hair];
  }

  get liveCivCount() {
    let n = 0;
    for (const p of this.peds) if (p.state !== 'dead' && p.role !== 'cop') n++;
    return n;
  }

  // ---- graph helpers -----------------------------------------------------
  _nodes() { return this.game.city?.roadGraph?.nodes || null; }

  _nodeMap() {
    const nodes = this._nodes();
    if (!nodes) return null;
    if (!this._nodeById || this._nodeById.size !== nodes.length) {
      this._nodeById = new Map();
      for (const n of nodes) this._nodeById.set(n.id, n);
    }
    return this._nodeById;
  }

  _neighbors(id) {
    const g = this.game.city?.roadGraph;
    if (!g || typeof g.neighbors !== 'function') return null;
    try { return g.neighbors(id); } catch (e) { return null; }
  }

  _refreshNearNodes(px, pz) {
    const nodes = this._nodes();
    this._nearNodes.length = 0;
    if (!nodes) return;
    const r2 = 130 * 130;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const dx = n.x - px, dz = n.z - pz;
      if (dx * dx + dz * dz < r2) this._nearNodes.push(n);
    }
  }

  _groundY(x, z) {
    const c = this.game.city;
    if (c && typeof c.getGroundHeight === 'function') {
      try { return c.getGroundHeight(x, z); } catch (e) { return 0; }
    }
    return 0;
  }

  _blocked(x, z, margin) {
    const c = this.game.city;
    if (!c || typeof c.queryObstacles !== 'function') return false;
    let boxes;
    try { boxes = c.queryObstacles(x, z, margin + 0.4); } catch (e) { return false; }
    if (!boxes) return false;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (x > b.minX - margin && x < b.maxX + margin && z > b.minZ - margin && z < b.maxZ + margin) return true;
    }
    return false;
  }

  _isWater(x, z) {
    const c = this.game.city;
    if (!c || typeof c.isWater !== 'function') return false;
    try { return c.isWater(x, z); } catch (e) { return false; }
  }

  _isBeach(x, z) {
    const praia = this.game.city?.landmarks?.praia;
    if (praia) {
      const dx = x - praia.x, dz = z - praia.z;
      if (dx * dx + dz * dz < 180 * 180) return true;
    }
    return x > 560; // ocean is east
  }

  // ---- spawn / release ---------------------------------------------------
  _makePed(slot, x, z, role, outfit) {
    const rng = this._rng;
    // silhouette archetypes: broad / slim / short-stocky / average — height via
    // uniform scale, build via a lateral (x/z) width multiplier on the matrix
    let scale, wide;
    if (role === 'cop') { scale = 1.0 + rng() * 0.06; wide = 1.12; }
    else {
      const arch = rng();
      if (arch < 0.30) { scale = 0.97 + rng() * 0.10; wide = 1.12 + rng() * 0.06; }      // broad
      else if (arch < 0.55) { scale = 0.99 + rng() * 0.11; wide = 0.85 + rng() * 0.06; } // slim
      else if (arch < 0.72) { scale = 0.84 + rng() * 0.06; wide = 1.04 + rng() * 0.07; } // short & stocky
      else { scale = 0.92 + rng() * 0.16; wide = 0.96 + rng() * 0.07; }                  // average
    }
    const ped = {
      isPed: true,
      id: this._nextId++,
      slot, role,
      state: role === 'cop' ? 'cop' : 'walk',
      pos: new THREE.Vector3(x, this._groundY(x, z), z),
      heading: rng() * Math.PI * 2,
      targetHeading: 0,
      speed: 0, maxWalk: 1.15 + rng() * 0.75,
      phase: rng() * 6.28, scale, wide,
      seed: rng() * 100,
      stateT: 0, stateDur: 0,
      deadT: 0, deathYaw: 0,
      edgeA: null, edgeB: null, side: rng() < 0.5 ? -1 : 1,
      waypoint: new THREE.Vector3(x, 0, z),
      hasWaypoint: false,
      chatPartner: 0, chatCd: 4 + rng() * 8,
      avoidT: 0, avoidDir: 0, obT: rng() * 0.4,
      scaredCd: 0,
      beach: false, gazeCd: 14 + rng() * 25,
      copTarget: new THREE.Vector3(),
      outfit,
    };
    ped.targetHeading = ped.heading;
    this._applyColors(ped);
    this.peds.push(ped);
    return ped;
  }

  _applyColors(ped) {
    if (this.glb) { this.glb.assign(ped); return; }
    const o = ped.outfit, m = this.meshes, s = ped.slot;
    m.head.setColorAt(s, o.skin);
    m.hair.setColorAt(s, o.hair);
    m.armL.setColorAt(s, o.skinArms ? o.skin : o.top);
    m.armR.setColorAt(s, o.skinArms ? o.skin : o.top);
    m.legL.setColorAt(s, o.skinLegs ? o.skin : o.bottom);
    m.legR.setColorAt(s, o.skinLegs ? o.skin : o.bottom);
    m.shorts.setColorAt(s, o.bottom);
    (o.striped ? m.torsoK : m.torso).setColorAt(s, o.top);
    for (const k in m) if (m[k].instanceColor) m[k].instanceColor.needsUpdate = true;
  }

  spawnCiv(x, z) {
    if (!this._free.length) return null;
    const beach = this._isBeach(x, z);
    const ped = this._makePed(this._free.pop(), x, z, 'civ', pickOutfit(beach, this._rng));
    ped.beach = beach;
    this._assignEdgeNear(ped);
    return ped;
  }

  spawnCop(x, z) {
    if (this._free.length < 2) return null; // keep headroom for civs
    return this._makePed(this._free.pop(), x, z, 'cop', copOutfit());
  }

  release(ped) {
    const i = this.peds.indexOf(ped);
    if (i === -1) return;
    this.peds.splice(i, 1);
    if (this.glb) this.glb.release(ped.slot);
    const L = this._meshList;
    for (let k = 0; k < L.length; k++) L[k].setMatrixAt(ped.slot, _zero);
    this._free.push(ped.slot);
  }

  kill(ped, dirX, dirZ) {
    if (ped.state === 'dead') return false;
    ped.state = 'dead';
    ped.deadT = 0;
    ped.deathYaw = (dirX || dirZ) ? Math.atan2(dirX, dirZ) : ped.heading;
    return true;
  }

  // ---- sidewalk wandering ------------------------------------------------
  _assignEdgeNear(ped) {
    const map = this._nodeMap();
    const city = this.game.city;
    if (!map || !city || typeof city.nearestRoadNode !== 'function') { ped.hasWaypoint = false; return; }
    let a = null;
    try { a = city.nearestRoadNode(ped.pos.x, ped.pos.z); } catch (e) { a = null; }
    if (!a) { ped.hasWaypoint = false; return; }
    const nb = this._neighbors(a.id);
    if (!nb || !nb.length) { ped.hasWaypoint = false; return; }
    const b = map.get(nb[(this._rng() * nb.length) | 0]);
    if (!b) { ped.hasWaypoint = false; return; }
    ped.edgeA = a; ped.edgeB = b;
    this._setWaypoint(ped);
  }

  _setWaypoint(ped) {
    const a = ped.edgeA, b = ped.edgeB;
    let dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    // perp (right of travel) * side
    let px = -dz * ped.side, pz = dx * ped.side;
    let off = SIDEWALK_OFF + (ped.seed % 1.8);
    let wx = b.x + px * off, wz = b.z + pz * off;
    if (this._blocked(wx, wz, 0.5) || this._isWater(wx, wz)) {
      off = SIDEWALK_OFF - 1.6;
      wx = b.x + px * off; wz = b.z + pz * off;
      if (this._blocked(wx, wz, 0.4) || this._isWater(wx, wz)) {
        ped.side = -ped.side;
        wx = b.x - px * off; wz = b.z - pz * off;
      }
    }
    ped.waypoint.set(wx, 0, wz);
    ped.hasWaypoint = true;
  }

  _advanceEdge(ped) {
    const map = this._nodeMap();
    if (!map) { ped.hasWaypoint = false; return; }
    const nb = this._neighbors(ped.edgeB.id);
    if (!nb || !nb.length) { const t = ped.edgeA; ped.edgeA = ped.edgeB; ped.edgeB = t; this._setWaypoint(ped); return; }
    let next = null;
    if (nb.length === 1) next = map.get(nb[0]);
    else {
      // avoid immediate backtrack
      for (let tries = 0; tries < 4 && !next; tries++) {
        const cand = map.get(nb[(this._rng() * nb.length) | 0]);
        if (cand && cand.id !== ped.edgeA.id) next = cand;
      }
      if (!next) next = map.get(nb[0]);
    }
    if (!next) { ped.hasWaypoint = false; return; }
    ped.edgeA = ped.edgeB; ped.edgeB = next;
    this._setWaypoint(ped);
  }

  // ---- panic -------------------------------------------------------------
  panicAt(x, z, innerR, outerR) {
    let screams = 0;
    for (const p of this.peds) {
      if (p.state === 'dead' || p.role === 'cop') continue;
      const dx = p.pos.x - x, dz = p.pos.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 > outerR * outerR) continue;
      if (d2 < innerR * innerR) {
        if (p.state !== 'flee') {
          p.state = 'flee'; p.stateT = 0; p.stateDur = 7 + this._rng() * 5;
          p.chatPartner = 0;
          if (screams < 2 && this._screamBudget > 0) {
            screams++; this._screamBudget--;
            try {
              this.game.audio?.play?.('scream', { position: p.pos, volume: 0.8, rate: 0.85 + this._rng() * 0.35 });
            } catch (e) { /* no-op */ }
          }
        }
        p.fleeX = x; p.fleeZ = z;
        p.stateT = 0;
      } else if (p.state === 'walk' || p.state === 'chat') {
        p.state = 'gawk'; p.stateT = 0; p.stateDur = 1.5 + this._rng() * 1.8;
        p.lookX = x; p.lookZ = z;
        p.chatPartner = 0;
      }
    }
  }

  // ---- per-frame ---------------------------------------------------------
  update(dt, elapsed, playerPos) {
    this._dt = dt;
    this._screamBudget = Math.min(3, this._screamBudget + dt * 0.7);
    this._streamT -= dt;
    this._chatT -= dt;
    this._nearNodesT -= dt;

    if (playerPos) {
      if (this._nearNodesT <= 0) { this._nearNodesT = 2; this._refreshNearNodes(playerPos.x, playerPos.z); }
      if (this._streamT <= 0) { this._streamT = 0.3; this._stream(playerPos); }
      if (this._chatT <= 0) { this._chatT = 0.55; this._pairChats(); }
    }

    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i];
      if (p.state === 'dead') {
        p.deadT += dt;
        if (p.deadT > 3.2) { this.release(p); continue; }
        this._writeDead(p);
        continue;
      }
      if (playerPos) {
        const dx = p.pos.x - playerPos.x, dz = p.pos.z - playerPos.z;
        if (dx * dx + dz * dz > DESPAWN * DESPAWN && !(p.role === 'cop')) { this.release(p); continue; }
      }
      this._tickPed(p, dt, elapsed);
      this._writeLive(p, elapsed);
    }

    const L = this._meshList;
    for (let k = 0; k < L.length; k++) L[k].instanceMatrix.needsUpdate = true;
  }

  _stream(playerPos) {
    const deficit = CIV_TARGET - this.liveCivCount;
    if (deficit <= 0 || this._free.length < 6) return;
    const nodes = this._nearNodes;
    if (!nodes.length) return;
    const map = this._nodeMap();
    let spawned = 0;
    const maxSpawn = Math.min(4, deficit);
    for (let attempt = 0; attempt < 10 && spawned < maxSpawn; attempt++) {
      const a = nodes[(this._rng() * nodes.length) | 0];
      const nb = this._neighbors(a.id);
      if (!nb || !nb.length || !map) continue;
      const b = map.get(nb[(this._rng() * nb.length) | 0]);
      if (!b) continue;
      const t = this._rng();
      let dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const side = this._rng() < 0.5 ? -1 : 1;
      const off = SIDEWALK_OFF + this._rng() * 1.6;
      const x = a.x + (b.x - a.x) * t - dz * side * off;
      const z = a.z + (b.z - a.z) * t + dx * side * off;
      const pdx = x - playerPos.x, pdz = z - playerPos.z;
      const d2 = pdx * pdx + pdz * pdz;
      if (d2 < SPAWN_MIN * SPAWN_MIN || d2 > SPAWN_MAX * SPAWN_MAX) continue;
      if (this._isWater(x, z) || this._blocked(x, z, 0.5)) continue;
      if (this._groundY(x, z) < -0.4) continue;
      const ped = this.spawnCiv(x, z);
      if (ped) { ped.side = side; spawned++; }
      else return;
    }
  }

  _pairChats() {
    const P = this.peds;
    for (let i = 0; i < P.length; i++) {
      const a = P[i];
      if (a.state !== 'walk' || a.role === 'cop' || a.chatCd > 0) continue;
      for (let j = i + 1; j < P.length; j++) {
        const b = P[j];
        if (b.state !== 'walk' || b.role === 'cop' || b.chatCd > 0) continue;
        const dx = a.pos.x - b.pos.x, dz = a.pos.z - b.pos.z;
        if (dx * dx + dz * dz < 2.4 * 2.4) {
          const dur = 4 + this._rng() * 6;
          a.state = b.state = 'chat';
          a.stateT = b.stateT = 0;
          a.stateDur = b.stateDur = dur;
          a.chatPartner = b.id; b.chatPartner = a.id;
          a.targetHeading = Math.atan2(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
          b.targetHeading = Math.atan2(-(b.pos.x - a.pos.x), -(b.pos.z - a.pos.z));
          break;
        }
      }
    }
  }

  _tickPed(p, dt, elapsed) {
    p.stateT += dt;
    p.chatCd -= dt;
    p.scaredCd -= dt;
    let targetSpeed = 0;

    if (p.state === 'walk') {
      // beachgoers stop now and then to gaze at the ocean (east)
      if (p.beach) {
        p.gazeCd -= dt;
        if (p.gazeCd <= 0) {
          p.gazeCd = 20 + this._rng() * 30;
          p.state = 'gawk'; p.stateT = 0; p.stateDur = 3 + this._rng() * 4;
          p.lookX = p.pos.x + 80; p.lookZ = p.pos.z + (this._rng() - 0.5) * 30;
        }
      }
      if (!p.hasWaypoint) this._assignEdgeNear(p);
      if (p.hasWaypoint) {
        const dx = p.waypoint.x - p.pos.x, dz = p.waypoint.z - p.pos.z;
        if (dx * dx + dz * dz < 2.2 * 2.2) this._advanceEdge(p);
        else p.targetHeading = Math.atan2(dx, dz);
        targetSpeed = p.maxWalk;
      } else {
        // no roads (city broken?) — amble in circles rather than stand frozen
        p.targetHeading = p.heading + Math.sin(elapsed * 0.3 + p.seed) * 0.02;
        targetSpeed = p.maxWalk * 0.6;
      }
      this._avoid(p, dt);
    } else if (p.state === 'chat') {
      targetSpeed = 0;
      if (p.stateT > p.stateDur) { p.state = 'walk'; p.chatCd = 12 + this._rng() * 10; }
    } else if (p.state === 'gawk') {
      targetSpeed = 0;
      p.targetHeading = Math.atan2(p.lookX - p.pos.x, p.lookZ - p.pos.z);
      if (p.stateT > p.stateDur) p.state = 'walk';
    } else if (p.state === 'flee') {
      targetSpeed = 4.4 + (p.seed % 1);
      const away = Math.atan2(p.pos.x - p.fleeX, p.pos.z - p.fleeZ);
      p.targetHeading = away + Math.sin(p.stateT * 2.4 + p.seed) * 0.5;
      this._avoid(p, dt);
      if (p.stateT > p.stateDur) { p.state = 'walk'; p.hasWaypoint = false; }
    } else if (p.state === 'cop') {
      const dx = p.copTarget.x - p.pos.x, dz = p.copTarget.z - p.pos.z;
      const d2 = dx * dx + dz * dz;
      p.targetHeading = Math.atan2(dx, dz);
      targetSpeed = d2 > 10.5 * 10.5 ? 4.3 : 0;
      this._avoid(p, dt);
    }

    // steer + move
    const turnRate = p.state === 'flee' || p.state === 'cop' ? 9 : 5;
    let err = wrapAngle(p.targetHeading + (p.avoidT > 0 ? p.avoidDir : 0) - p.heading);
    const maxTurn = turnRate * dt;
    p.heading += Math.max(-maxTurn, Math.min(maxTurn, err));
    p.speed += (targetSpeed - p.speed) * Math.min(1, dt * 6);
    if (p.speed > 0.02) {
      const nx = p.pos.x + Math.sin(p.heading) * p.speed * dt;
      const nz = p.pos.z + Math.cos(p.heading) * p.speed * dt;
      if (!this._isWater(nx, nz)) { p.pos.x = nx; p.pos.z = nz; }
      else { p.heading += Math.PI; p.targetHeading = p.heading; p.hasWaypoint = false; }
    }
    p.avoidT -= dt;
    const gy = this._groundY(p.pos.x, p.pos.z);
    p.pos.y += (gy - p.pos.y) * Math.min(1, dt * 14);
    p.phase += dt * (1.6 + p.speed * 3.3);
  }

  _avoid(p, dt) {
    p.obT -= dt;
    if (p.obT > 0 || p.avoidT > 0) return;
    p.obT = 0.35 + (p.seed % 0.2);
    const lookAhead = 0.9 + p.speed * 0.4;
    const ax = p.pos.x + Math.sin(p.heading) * lookAhead;
    const az = p.pos.z + Math.cos(p.heading) * lookAhead;
    if (this._blocked(ax, az, 0.35)) {
      // try left/right 60°
      const l = p.heading - 1.05, r = p.heading + 1.05;
      const lx = p.pos.x + Math.sin(l) * lookAhead, lz = p.pos.z + Math.cos(l) * lookAhead;
      p.avoidDir = this._blocked(lx, lz, 0.35) ? 1.05 : -1.05;
      p.avoidT = 0.7;
    }
  }

  // ---- rendering ---------------------------------------------------------
  _writeLive(p, elapsed) {
    if (this.glb) { this.glb.writeLive(p, this._dt, elapsed); return; }
    const m = this.meshes;
    const s = p.scale;
    const speedF = Math.min(1, p.speed * 0.5);
    const amp = Math.min(0.62, 0.06 + p.speed * 0.24);
    const sw = Math.sin(p.phase) * amp;
    const bob = Math.abs(Math.cos(p.phase)) * 0.045 * speedF;
    const lean = Math.min(0.24, p.speed * 0.045);
    const chatting = p.state === 'chat';
    const idleSway = (1 - speedF) * Math.sin(elapsed * 1.7 + p.seed) * 0.05;

    let legL = sw, legR = -sw;
    let armL = -sw * 0.85 + idleSway, armR = sw * 0.85 - idleSway;
    let headRx = -lean * 0.5;
    if (chatting) {
      armL = -0.55 + Math.sin(elapsed * 2.7 + p.seed) * 0.3;
      armR = -0.15 + Math.sin(elapsed * 3.3 + p.seed * 1.7) * 0.25;
      headRx = Math.sin(elapsed * 2.1 + p.seed) * 0.09;
    }
    const baseY = p.pos.y + bob;
    const sinH = Math.sin(p.heading), cosH = Math.cos(p.heading);
    const torsoM = p.outfit.striped ? m.torsoK : m.torso;

    this._part(m.legL, p, sinH, cosH, PARTS[0], baseY, legL, s);
    this._part(m.legR, p, sinH, cosH, PARTS[1], baseY, legR, s);
    this._part(m.armL, p, sinH, cosH, PARTS[2], baseY, armL, s);
    this._part(m.armR, p, sinH, cosH, PARTS[3], baseY, armR, s);
    this._part(torsoM, p, sinH, cosH, PARTS[4], baseY, lean, s);
    this._part(m.shorts, p, sinH, cosH, PARTS[5], baseY, lean * 0.6, s);
    this._part(m.head, p, sinH, cosH, PARTS[6], baseY, headRx, s);
    this._part(m.hair, p, sinH, cosH, PARTS[7], baseY, headRx, s);
  }

  _part(mesh, p, sinH, cosH, def, baseY, rx, s) {
    const w = p.wide, sw = s * w;
    const ox = def[1] * sw, oy = def[2] * s, oz = def[3] * sw;
    _v1.set(p.pos.x + ox * cosH + oz * sinH, baseY + oy, p.pos.z - ox * sinH + oz * cosH);
    _e.set(rx, p.heading, 0, 'YXZ');
    _q.setFromEuler(_e);
    _v3.set(sw, s, sw);
    _m.compose(_v1, _q, _v3);
    mesh.setMatrixAt(p.slot, _m);
  }

  _writeDead(p) {
    if (this.glb) { this.glb.writeDead(p, this._dt); return; }
    const m = this.meshes;
    const s = p.scale;
    const f = Math.min(1, p.deadT / 0.45);
    const ease = 1 - (1 - f) * (1 - f);
    const rx = ease * (Math.PI / 2) * 0.98;
    const sink = Math.max(0, p.deadT - 1.3) / 1.9;
    const y = p.pos.y - sink * 0.75;
    const shrink = s * (1 - Math.max(0, p.deadT - 2.4) * 1.1);
    if (shrink <= 0.01) {
      const L = this._meshList;
      for (let k = 0; k < L.length; k++) L[k].setMatrixAt(p.slot, _zero);
      return;
    }
    _e.set(rx, p.deathYaw, 0, 'YXZ');
    _q.setFromEuler(_e);
    const w = p.wide;
    _v3.set(shrink * w, shrink, shrink * w);
    const torsoM = p.outfit.striped ? m.torsoK : m.torso;
    for (let i = 0; i < PARTS.length; i++) {
      const def = PARTS[i];
      _v2.set(def[1] * s * w, def[2] * s, def[3] * s * w).applyQuaternion(_q);
      _v1.set(p.pos.x + _v2.x, y + _v2.y + 0.06, p.pos.z + _v2.z);
      _m.compose(_v1, _q, _v3);
      let mesh;
      if (i === 4) mesh = torsoM;
      else mesh = m[def[0]];
      mesh.setMatrixAt(p.slot, _m);
    }
  }

  // ---- queries -----------------------------------------------------------
  raycast(origin, dir, maxDist) {
    let best = null, bestT = maxDist;
    const R = 0.45;
    for (const p of this.peds) {
      if (p.state === 'dead') continue;
      const ox = origin.x - p.pos.x, oz = origin.z - p.pos.z;
      const dx = dir.x, dz = dir.z;
      const a = dx * dx + dz * dz;
      let t;
      if (a < 1e-8) {
        if (ox * ox + oz * oz > R * R) continue;
        t = 0.5;
      } else {
        const b = 2 * (ox * dx + oz * dz);
        const c = ox * ox + oz * oz - R * R;
        const disc = b * b - 4 * a * c;
        if (disc < 0) continue;
        const sq = Math.sqrt(disc);
        t = (-b - sq) / (2 * a);
        if (t < 0) t = (-b + sq) / (2 * a);
        if (t < 0 || t >= bestT) continue;
      }
      const y = origin.y + dir.y * t;
      if (y < p.pos.y - 0.1 || y > p.pos.y + 1.8 * p.scale) continue;
      bestT = t; best = p;
    }
    if (!best) return null;
    return {
      ped: best,
      point: new THREE.Vector3(origin.x + dir.x * bestT, origin.y + dir.y * bestT, origin.z + dir.z * bestT),
    };
  }

  nearestLivePed(x, z, maxR) {
    let best = null, bd = maxR * maxR;
    for (const p of this.peds) {
      if (p.state === 'dead') continue;
      const dx = p.pos.x - x, dz = p.pos.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; best = p; }
    }
    return best;
  }
}

const WHITE = new THREE.Color(0xffffff);
