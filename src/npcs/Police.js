// Wanted level + police response. Owned by NPCSystem.
// Heat accumulates from 'crime' events; star level from thresholds; evading
// (>160m from every cop for 22s) drops one star at a time.
import { steerToward, speedControl, stuckRecovery, aheadClearance, groundBlocked, wrapAngle } from './driving.js';

const THRESH = [0, 1, 3, 6, 10, 15];         // min heat per star level
const CARS_PER_LEVEL = [0, 1, 2, 3, 4, 6];
const EVADE_DIST = 160, EVADE_TIME = 22;
const MAX_HEAT = THRESH[5] + 8;

export class Police {
  constructor(game) {
    this.game = game;
    this.heat = 0;
    this.level = 0;
    this.evadeT = 0;
    this.units = [];      // see _spawnCars for the per-unit shape
    this.footCops = [];   // {ped, shootT}
    this._spawnCd = 0;
    this._footCd = 0;
    this._nodeById = null;
    this._blips = [];
    // route planning: one BFS tree from the player's nearest node, shared by all units
    this._planT = 0;
    this._prev = null;      // Map nodeId → parent nodeId toward the player (null at source)
    this._treeSrc = null;   // the player's road node the tree was built from
    this._queue = [];       // reused BFS queue
    this._adj = null;       // cached adjacency (roadGraph is static)
    this._adjN = -1;
  }

  // ---- heat / stars ------------------------------------------------------
  addCrime(severity, extra) {
    this.heat = Math.min(MAX_HEAT, this.heat + (severity >= 2 ? 2 : 1) + (extra || 0));
    this._recomputeLevel();
    this.evadeT = 0;
  }

  _recomputeLevel() {
    let l = 0;
    for (let i = 5; i >= 1; i--) { if (this.heat >= THRESH[i]) { l = i; break; } }
    if (l !== this.level) this._setLevel(l);
  }

  _setLevel(l) {
    const rising = l > this.level;
    this.level = l;
    this.game.state.wanted = l;
    this.game.emit('wanted-changed', { level: l });
    if (rising) {
      try { this.game.audio?.play?.('police_blip', { volume: 0.8 }); } catch (e) { /* no-op */ }
    }
    if (l === 0) this._standDown();
  }

  clear() {
    this.heat = 0;
    if (this.level !== 0) this._setLevel(0);
    else this._standDown();
    this.evadeT = 0;
  }

  _standDown() {
    for (const u of this.units) {
      u.leaveT = 6;
      try { this.game.audio?.stopSiren?.(u.sirenKey); } catch (e) { /* no-op */ }
      u.sirenOn = false;
      u.v?.setLights?.(false);
    }
  }

  // ---- helpers -----------------------------------------------------------
  _map() {
    const nodes = this.game.city?.roadGraph?.nodes;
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

  // cached copy of neighbors(id) — the road graph is static, so ask the city once per node
  _adjNeighbors(id) {
    const nodes = this.game.city?.roadGraph?.nodes;
    if (!nodes) return null;
    if (!this._adj || this._adjN !== nodes.length) { this._adj = new Map(); this._adjN = nodes.length; }
    let nb = this._adj.get(id);
    if (nb === undefined) {
      const raw = this._neighbors(id);
      nb = raw && raw.length ? raw.slice() : null;
      this._adj.set(id, nb);
    }
    return nb;
  }

  // ---- route planning ----------------------------------------------------
  // BFS from the player's nearest road node; _prev then gives every unit its
  // next hop toward the player. Rebuilt every ~1.3s (also right before spawns).
  _buildTree(playerPos) {
    this._treeSrc = null;
    const map = this._map();
    if (!map) return;
    const src = this._nearNode(playerPos.x, playerPos.z);
    if (!src || !map.has(src.id)) return;
    if (!this._prev) this._prev = new Map();
    this._prev.clear();
    const q = this._queue;
    q.length = 0;
    this._prev.set(src.id, null);
    q.push(src.id);
    for (let head = 0; head < q.length; head++) {
      const id = q[head];
      const nb = this._adjNeighbors(id);
      if (!nb) continue;
      for (let i = 0; i < nb.length; i++) {
        const nid = nb[i];
        if (!this._prev.has(nid) && map.has(nid)) {
          this._prev.set(nid, id);
          q.push(nid);
        }
      }
    }
    this._treeSrc = src;
    q.length = 0;
  }

  // rebuild u.path (unit's node → … → player's node) from the shared tree
  _unitPath(u, v) {
    u.path.length = 0;
    u.pathI = 0;
    const map = this._map();
    if (!map || !this._prev || !this._treeSrc) return;
    const start = this._nearNode(v.position.x, v.position.z);
    if (!start || !this._prev.has(start.id)) return;
    let id = start.id;
    for (let guard = 0; guard < 600; guard++) {
      const n = map.get(id);
      if (!n) break;
      u.path.push(n);
      if (id === this._treeSrc.id) break;
      const next = this._prev.get(id);
      if (next === null || next === undefined) break;
      id = next;
    }
    // if we're already closer to the 2nd node than the 1st node is, skip the 1st
    if (u.path.length >= 2) {
      const n0 = u.path[0], n1 = u.path[1];
      const sx = n1.x - n0.x, sz = n1.z - n0.z;
      const vx = n1.x - v.position.x, vz = n1.z - v.position.z;
      if (vx * vx + vz * vz < sx * sx + sz * sz) u.pathI = 1;
    }
  }

  // is the straight ground line (interior samples) free of buildings/water?
  _lineClear(x0, z0, x1, z1) {
    const city = this.game.city;
    const dx = x1 - x0, dz = z1 - z0;
    const d = Math.hypot(dx, dz);
    const steps = Math.max(2, Math.ceil(d / 8));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = x0 + dx * t, z = z0 + dz * t;
      if (groundBlocked(city, x, z, 1.1)) return false;
      try { if (city?.isWater?.(x, z)) return false; } catch (e) { /* no-op */ }
    }
    return true;
  }

  // forward scenery probe (~8Hz): brake for walls ahead, bias steer to the open side
  _probe(u, v, dt) {
    u.probeT -= dt;
    if (u.probeT > 0) return;
    u.probeT = 0.12;
    u.probeSlow = Infinity;
    u.probeSteer = 0;
    const sp = Math.abs(v.speed);
    if (sp < 5) return;
    const city = this.game.city;
    const look = 4.5 + sp * 0.75;
    const h = v.heading;
    if (!groundBlocked(city, v.position.x + Math.sin(h) * look, v.position.z + Math.cos(h) * look, 1.3)) return;
    const leftOpen = !groundBlocked(city, v.position.x + Math.sin(h + 0.45) * look, v.position.z + Math.cos(h + 0.45) * look, 1.2);
    const rightOpen = !groundBlocked(city, v.position.x + Math.sin(h - 0.45) * look, v.position.z + Math.cos(h - 0.45) * look, 1.2);
    if (leftOpen && !rightOpen) u.probeSteer = 0.55;        // steer>0 = left
    else if (rightOpen && !leftOpen) u.probeSteer = -0.55;
    u.probeSlow = leftOpen || rightOpen ? 6 : 3.5;
  }

  // no progress for too long while far away → fresh start out of sight
  _relocate(u, v, playerPos) {
    const nodes = this.game.city?.roadGraph?.nodes;
    if (!nodes || !nodes.length) return;
    for (let i = 0; i < 12; i++) {
      const n = nodes[(Math.random() * nodes.length) | 0];
      const dx = n.x - playerPos.x, dz = n.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 130 * 130 || d2 > 240 * 240) continue;
      if (this._prev && this._treeSrc && !this._prev.has(n.id)) continue; // must be reachable
      v.position.x = n.x;
      v.position.z = n.z;
      const gh = this.game.city?.getGroundHeight?.(n.x, n.z);
      if (typeof gh === 'number' && gh > -0.5) v.position.y = gh;
      if (v.velocity && typeof v.velocity.set === 'function') v.velocity.set(0, 0, 0);
      v.speed = 0;
      u.bestD = Infinity;
      u.progT = 0;
      u.losT = 0;
      u.losOK = false;
      u.stuckT = 0;
      u.revT = 0;
      this._unitPath(u, v);
      const t = u.path.length > u.pathI + 1 ? u.path[u.pathI + 1] : null;
      v.heading = t
        ? Math.atan2(t.x - n.x, t.z - n.z)
        : Math.atan2(playerPos.x - n.x, playerPos.z - n.z);
      return;
    }
  }

  // ---- per-frame ---------------------------------------------------------
  update(dt, playerPos, playerVel, crowd, onCopSpawned) {
    if (!playerPos) return;
    const vehicles = this.game.vehicles;

    // prune removed/stolen units; quietly recycle crippled cars that are far away
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      const gone = !u.v || u.v.driver === 'player' || (vehicles?.list && vehicles.list.indexOf(u.v) === -1);
      const wrecked = u.v && u.v.health !== undefined && u.v.health <= 0;
      let crippled = false;
      if (!gone && !wrecked && u.v.health !== undefined && u.v.health < 30) {
        const dx = u.v.position.x - playerPos.x, dz = u.v.position.z - playerPos.z;
        crippled = dx * dx + dz * dz > 120 * 120;
      }
      if (gone || wrecked || crippled) {
        if (u.sirenOn) { try { this.game.audio?.stopSiren?.(u.sirenKey); } catch (e) { /* no-op */ } }
        if (crippled) { try { vehicles?.remove?.(u.v); } catch (e) { /* no-op */ } }
        this.units.splice(i, 1);
      }
    }
    // foot cops are a 3★+ feature — below that they disband (no stale zombies,
    // and no way for one to ever fire outside the contract gate)
    for (let i = this.footCops.length - 1; i >= 0; i--) {
      const f = this.footCops[i];
      if (!f.ped || f.ped.state === 'dead') { this.footCops.splice(i, 1); continue; }
      const dx = f.ped.pos.x - playerPos.x, dz = f.ped.pos.z - playerPos.z;
      if (dx * dx + dz * dz > 140 * 140 || this.level < 3) {
        // give up: jog off as a civilian, streaming will clean him up
        f.ped.role = 'civ';
        f.ped.state = 'flee';
        f.ped.fleeX = playerPos.x; f.ped.fleeZ = playerPos.z;
        f.ped.stateT = 0; f.ped.stateDur = 6;
        this.footCops.splice(i, 1);
      }
    }

    if (this.level > 0) {
      this._planT -= dt;
      if (this._planT <= 0) { this._planT = 1.3; this._buildTree(playerPos); }
      this._spawnCars(dt, playerPos, vehicles);
      this._pursuit(dt, playerPos, playerVel, vehicles);
      if (this.level >= 3) this._footCopLogic(dt, playerPos, crowd, onCopSpawned);
      this._evade(dt, playerPos);
    } else {
      this._leaveMode(dt, playerPos, vehicles);
    }
  }

  _evade(dt, playerPos) {
    let minD2 = Infinity;
    for (const u of this.units) {
      if (!u.v) continue;
      const dx = u.v.position.x - playerPos.x, dz = u.v.position.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) minD2 = d2;
    }
    for (const f of this.footCops) {
      const dx = f.ped.pos.x - playerPos.x, dz = f.ped.pos.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) minD2 = d2;
    }
    if (minD2 > EVADE_DIST * EVADE_DIST) {
      this.evadeT += dt;
      if (this.evadeT >= EVADE_TIME) {
        this.evadeT = 0;
        const nl = this.level - 1;
        this.heat = THRESH[nl];
        this._setLevel(nl);
      }
    } else {
      this.evadeT = 0;
    }
  }

  _spawnCars(dt, playerPos, vehicles) {
    this._spawnCd -= dt;
    if (!vehicles || typeof vehicles.spawn !== 'function') return;
    const want = CARS_PER_LEVEL[this.level];
    if (this.units.length >= want || this._spawnCd > 0) return;
    const nodes = this.game.city?.roadGraph?.nodes;
    const map = this._map();
    if (!nodes || !nodes.length || !map) return;
    for (let attempt = 0; attempt < 6; attempt++) {
      const a = nodes[(Math.random() * nodes.length) | 0];
      const dx = a.x - playerPos.x, dz = a.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 120 * 120 || d2 > 280 * 280) continue;
      // must have a road route to the player (tree was just rebuilt in update)
      if (this._prev && this._treeSrc && !this._prev.has(a.id)) continue;
      let v = null;
      try { v = vehicles.spawn('police', a.x, a.z, Math.atan2(playerPos.x - a.x, playerPos.z - a.z)); } catch (e) { v = null; }
      if (!v) return;
      if (!v.driver) v.driver = 'ai';
      v.setLights?.(true);
      const sirenKey = 'police-' + (v.id ?? Math.random().toString(36).slice(2));
      let sirenOn = false;
      try { this.game.audio?.startSiren?.(sirenKey, v.position); sirenOn = true; } catch (e) { /* no-op */ }
      const u = {
        v, sirenKey, sirenOn,
        path: [], pathI: 0, repathT: 0,
        losT: 0, losOK: false,
        probeT: 0, probeSlow: Infinity, probeSteer: 0,
        bestD: Infinity, progT: 0,
        shootT: 0.5 + Math.random(), stuckT: 0, revT: 0, leaveT: 0,
      };
      this.units.push(u);
      this._unitPath(u, v);
      // point down the first road segment, not blindly at the player
      const t = u.path.length > u.pathI + 1 ? u.path[u.pathI + 1] : null;
      if (t) v.heading = Math.atan2(t.x - a.x, t.z - a.z);
      this._spawnCd = 3.5;
      return;
    }
  }

  _pursuit(dt, playerPos, playerVel, vehicles) {
    const map = this._map();
    const list = vehicles?.list;
    for (const u of this.units) {
      const v = u.v;
      if (!v) continue;
      if (u.sirenOn) { try { this.game.audio?.updateSiren?.(u.sirenKey, v.position); } catch (e) { /* no-op */ } }
      const dx = playerPos.x - v.position.x, dz = playerPos.z - v.position.z;
      const dist = Math.hypot(dx, dz);

      // progress watchdog: no gain for ~8s → replan; still nothing and far → fresh start
      if (dist < u.bestD - 2) { u.bestD = dist; u.progT = 0; }
      else if (dist > 36) u.progT += dt;
      else u.progT = 0;
      if (u.progT > 8) {
        u.progT = 3;          // grace before the next attempt (also throttles relocate retries)
        u.repathT = 0;        // force a fresh route
        u.bestD = dist;       // measure improvement from here
        if (dist > 90) { this._relocate(u, v, playerPos); continue; }
      }

      // line-of-sight for direct pursuit (cheap, ~4Hz per unit)
      u.losT -= dt;
      if (u.losT <= 0) {
        u.losT = 0.25;
        u.losOK = dist < 66 && this._lineClear(v.position.x, v.position.z, playerPos.x, playerPos.z);
      }

      this._probe(u, v, dt);

      const direct = dist < 15 || (dist < 62 && u.losOK);
      let target;
      if (direct) {
        // straight-line pure pursuit with a little lead — RAM
        const lead = Math.min(1.1, dist / 24);
        const tx = playerPos.x + (playerVel ? playerVel.x * lead * 0.7 : 0);
        const tz = playerPos.z + (playerVel ? playerVel.z * lead * 0.7 : 0);
        const err = steerToward(v, tx, tz, 2.0);
        const ae = Math.abs(err);
        const cruise = Math.min(27, 23 + this.level);  // higher stars = hotter pursuit
        if (ae > 1.5) target = 4.5;                    // wrong way — tight, slow turnaround
        else target = Math.max(7, cruise - ae * 13);   // steering demand governs speed
        if (dist < 8 && ae < 0.7) target = 21;      // final ram push
        if (dist > 12) target = Math.min(target, u.probeSlow);
        // chasing an on-foot player: don't wreck yourself on cars in the way
        // (in-vehicle player: skip — ramming their car IS the plan)
        if (!vehicles?.playerVehicle && list) {
          const clear = aheadClearance(v, list, null, false);
          if (clear < Infinity) target = Math.min(target, Math.max(3.5, (clear - 4) * 1.1));
        }
      } else if (map) {
        target = Math.min(this._followPath(u, v, dt, playerPos), u.probeSlow);
        // keep a gap to whatever is ahead, but never fully give up (creep + shove)
        if (list) {
          const clear = aheadClearance(v, list, null, false);
          if (clear < Infinity) target = Math.min(target, Math.max(3.5, (clear - 4) * 1.1));
        }
      } else {
        steerToward(v, playerPos.x, playerPos.z, 1.7);
        target = Math.min(14, u.probeSlow);
      }
      if (u.probeSteer) v.controls.steer = Math.max(-1, Math.min(1, v.controls.steer + u.probeSteer));
      if (!stuckRecovery(u, v, dt, true)) speedControl(v, target);

      // 3★+: lean out and shoot when close
      if (this.level >= 3 && dist < 28) {
        u.shootT -= dt;
        if (u.shootT <= 0) {
          u.shootT = 0.85 + Math.random() * 0.6;
          this._fireAtPlayer(v.position, dist);
        }
      }
    }
  }

  // follow u.path toward the player; returns the target speed
  _followPath(u, v, dt, playerPos) {
    u.repathT -= dt;
    if (u.repathT <= 0 || u.pathI >= u.path.length) {
      u.repathT = 1.1 + Math.random() * 0.5;
      this._unitPath(u, v);
    }
    if (u.pathI >= u.path.length) {
      // no route (graph hole?) — approach carefully in a straight line
      steerToward(v, playerPos.x, playerPos.z, 1.7);
      return 8;
    }
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    let node = u.path[u.pathI];
    // advance when inside a speed-scaled radius OR once the node falls behind us
    // (acceptance must beat the turning circle, else the car orbits forever) —
    // but tighten at sharp corners so we don't cut through the inside building
    for (let hop = 0; hop < 2 && u.pathI < u.path.length - 1; hop++) {
      const adx = node.x - v.position.x, adz = node.z - v.position.z;
      const ad = Math.hypot(adx, adz);
      const behind = adx * fx + adz * fz < 0;
      let acc = Math.max(9, Math.abs(v.speed) * 0.75);
      const nn = u.path[u.pathI + 1];
      if (nn && Math.abs(wrapAngle(Math.atan2(nn.x - node.x, nn.z - node.z) - Math.atan2(adx, adz))) > 0.5) acc = 6.5;
      if (ad < acc || (behind && ad < 20)) {
        u.pathI++;
        node = u.path[u.pathI];
      } else break;
    }
    const ndx = node.x - v.position.x, ndz = node.z - v.position.z;
    const nd = Math.hypot(ndx, ndz);
    const err = steerToward(v, node.x, node.z, 1.9);
    let target = Math.max(5, 22 - Math.abs(err) * 12);   // steering demand governs speed
    const nxt = u.pathI + 1 < u.path.length ? u.path[u.pathI + 1] : null;
    if (nxt) {
      // curvature governor: brake BEFORE the node, proportional to the turn
      const turn = Math.abs(wrapAngle(Math.atan2(nxt.x - node.x, nxt.z - node.z) - Math.atan2(ndx, ndz)));
      if (turn > 0.3) {
        const cornerV = Math.max(4.5, 18 - turn * 12);
        const sp = Math.abs(v.speed);
        if (nd < 6 + Math.max(0, sp * sp - cornerV * cornerV) / 40) target = Math.min(target, cornerV);
      }
    } else if (nd < 30) {
      target = Math.min(target, 9);   // last node: ease in, direct mode takes over
    }
    return target;
  }

  _fireAtPlayer(fromPos, dist) {
    // contract: cops shoot only at wanted >= 3, and only at close range —
    // enforced HERE too so no caller can ever chip the player from across the map
    if (this.level < 3 || !(dist >= 0) || dist > 30) return;
    try { this.game.audio?.play?.('gunshot', { position: fromPos, volume: 0.7, rate: 0.92 + Math.random() * 0.16 }); } catch (e) { /* no-op */ }
    if (Math.random() > 0.72) return; // missed
    const dmg = Math.max(1, Math.round(6 - dist * 0.18)); // 6 point-blank → 1 at the range limit
    try { this.game.player?.takeDamage?.(dmg, 'police'); } catch (e) { /* no-op */ }
  }

  _footCopLogic(dt, playerPos, crowd, onCopSpawned) {
    this._footCd -= dt;
    const allowed = Math.min(4, this.level - 1);
    if (this.footCops.length < allowed && this._footCd <= 0 && crowd) {
      // deploy from a police car that is close & slow
      for (const u of this.units) {
        const v = u.v;
        if (!v) continue;
        const dx = v.position.x - playerPos.x, dz = v.position.z - playerPos.z;
        if (dx * dx + dz * dz < 26 * 26 && Math.abs(v.speed) < 3) {
          const side = Math.random() < 0.5 ? 1.6 : -1.6;
          const ped = crowd.spawnCop(v.position.x + Math.cos(v.heading) * side, v.position.z - Math.sin(v.heading) * side);
          if (ped) {
            this.footCops.push({ ped, shootT: 0.8 + Math.random() * 0.6 });
            if (onCopSpawned) onCopSpawned(ped);
          }
          this._footCd = 1.6;
          break;
        }
      }
    }
    for (const f of this.footCops) {
      const p = f.ped;
      p.copTarget.set(playerPos.x, playerPos.y, playerPos.z);
      const dx = p.pos.x - playerPos.x, dz = p.pos.z - playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d < 16) {
        f.shootT -= dt;
        if (f.shootT <= 0) {
          f.shootT = 1.05 + Math.random() * 0.6;
          this._fireAtPlayer(p.pos, d);
        }
      }
    }
  }

  _leaveMode(dt, playerPos, vehicles) {
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      const v = u.v;
      if (!v) { this.units.splice(i, 1); continue; }
      u.leaveT -= dt;
      const dx = v.position.x - playerPos.x, dz = v.position.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (u.leaveT <= 0 || d2 > 130 * 130) {
        try { vehicles?.remove?.(v); } catch (e) { /* no-op */ }
        this.units.splice(i, 1);
        continue;
      }
      // drive away from the player
      const away = Math.atan2(v.position.x - playerPos.x, v.position.z - playerPos.z);
      const tx = v.position.x + Math.sin(away) * 30;
      const tz = v.position.z + Math.cos(away) * 30;
      steerToward(v, tx, tz, 1.4);
      if (!stuckRecovery(u, v, dt, true)) speedControl(v, 12);
    }
  }

  _nearNode(x, z) {
    const c = this.game.city;
    if (!c || typeof c.nearestRoadNode !== 'function') return null;
    try { return c.nearestRoadNode(x, z); } catch (e) { return null; }
  }

  // for HUD minimap blips — reused array, {x,z} objects reused too
  getBlips() {
    const out = this._blips;
    let n = 0;
    for (const u of this.units) {
      if (!u.v) continue;
      if (!out[n]) out[n] = { x: 0, z: 0 };
      out[n].x = u.v.position.x; out[n].z = u.v.position.z;
      n++;
    }
    for (const f of this.footCops) {
      if (!out[n]) out[n] = { x: 0, z: 0 };
      out[n].x = f.ped.pos.x; out[n].z = f.ped.pos.z;
      n++;
    }
    out.length = n;
    return out;
  }
}
