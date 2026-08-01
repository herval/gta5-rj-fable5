// Civilian traffic: ~16 vehicles streamed around the player, driving the
// roadGraph on the right-hand side, braking for obstacles, honking when stuck.
import { steerToward, speedControl, aheadClearance, stuckRecovery, laneTarget, wrapAngle } from './driving.js';

const TARGET = 24;
const DESPAWN = 400;
const TYPES = ['sedan', 'sedan', 'sedan', 'hatch', 'hatch', 'taxi', 'taxi', 'kombi', 'kombi', 'bus', 'moto'];
const BASE_SPEED = { sedan: 11, hatch: 10.5, taxi: 12, kombi: 8.5, bus: 7.5, moto: 13 };

const _t = { x: 0, z: 0 };

export class Traffic {
  constructor(game) {
    this.game = game;
    this.cars = [];
    this._spawnT = 0;
    this._nodeById = null;
  }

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

  update(dt, playerPos, playerVel) {
    const vehicles = this.game.vehicles;
    if (!vehicles || !playerPos) return;

    this._spawnT -= dt;
    if (this.cars.length < TARGET && this._spawnT <= 0) {
      this._spawnT = 0.45;
      this._trySpawn(playerPos, playerVel);
    }

    const list = vehicles.list;
    const playerOnFoot = !vehicles.playerVehicle;

    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      const v = c.v;
      // player stole it, or it got removed
      if (!v || v.driver === 'player' || (list && list.indexOf(v) === -1)) { this.cars.splice(i, 1); continue; }
      const dx = v.position.x - playerPos.x, dz = v.position.z - playerPos.z;
      const dist2 = dx * dx + dz * dz;
      if (dist2 > DESPAWN * DESPAWN || (c.dead && dist2 > 240 * 240)) {
        try { vehicles.remove(v); } catch (e) { /* no-op */ }
        this.cars.splice(i, 1);
        continue;
      }
      if (v.health !== undefined && v.health <= 0) {
        if (!c.dead) { c.dead = true; v.controls.throttle = 0; v.controls.brake = 1; v.controls.steer = 0; }
        continue;
      }
      this._drive(c, v, dt, list, playerPos, playerOnFoot);
    }
  }

  _drive(c, v, dt, list, playerPos, playerOnFoot) {
    const map = this._map();
    if (!map || !c.next) { v.controls.throttle = 0; v.controls.brake = 0.4; return; }

    laneTarget(c.prev, c.next, c.lane, _t);
    const tdx = _t.x - v.position.x, tdz = _t.z - v.position.z;
    if (tdx * tdx + tdz * tdz < 8 * 8) {
      // pick the next node — prefer continuing roughly straight
      const nb = this._neighbors(c.next.id);
      if (nb && nb.length) {
        let bestN = null, bestDot = -2;
        const hx = Math.sin(v.heading), hz = Math.cos(v.heading);
        for (let i = 0; i < nb.length; i++) {
          const cand = map.get(nb[i]);
          if (!cand || cand.id === c.prev.id) continue;
          let ddx = cand.x - c.next.x, ddz = cand.z - c.next.z;
          const l = Math.hypot(ddx, ddz) || 1;
          const dot = (ddx / l) * hx + (ddz / l) * hz + Math.random() * 0.55;
          if (dot > bestDot) { bestDot = dot; bestN = cand; }
        }
        if (!bestN) bestN = map.get(nb[0]) || c.prev; // dead end: U-turn
        c.prev = c.next; c.next = bestN;
      } else { const t = c.prev; c.prev = c.next; c.next = t; }
      laneTarget(c.prev, c.next, c.lane, _t);
    }

    const err = steerToward(v, _t.x, _t.z, 1.5);
    let target = c.base * Math.max(0.28, 1 - Math.abs(err) * 1.15);

    // slow ahead of sharp upcoming turns
    const nb2 = this._neighbors(c.next.id);
    if (nb2 && nb2.length && map) {
      const ndx = _t.x - v.position.x, ndz = _t.z - v.position.z;
      if (ndx * ndx + ndz * ndz < 22 * 22) {
        let ex = c.next.x - c.prev.x, ez = c.next.z - c.prev.z;
        const el = Math.hypot(ex, ez) || 1;
        const turn = Math.abs(wrapAngle(Math.atan2(ndx, ndz) - Math.atan2(ex / el, ez / el)));
        if (turn > 0.5) target = Math.min(target, 5);
      }
    }

    // never clip a pedestrian player at damaging speed (runover hurts above 9 m/s):
    // slow if they stand inside our forward travel corridor — the ahead-cone
    // check below can miss diagonal/turning approaches. Sidewalks stay unaffected.
    if (playerOnFoot && playerPos) {
      const pdx = playerPos.x - v.position.x, pdz = playerPos.z - v.position.z;
      if (pdx * pdx + pdz * pdz < 15 * 15) {
        const hx = Math.sin(v.heading), hz = Math.cos(v.heading);
        const fwd = pdx * hx + pdz * hz;
        const lat = pdx * hz - pdz * hx;
        if (fwd > -2 && fwd < 14 && Math.abs(lat) < 3.0) target = Math.min(target, 5.5);
      }
    }

    // brake for whatever is ahead
    const clear = aheadClearance(v, list, playerPos, playerOnFoot);
    let blocked = false;
    if (clear < Infinity) {
      target = Math.min(target, Math.max(0, (clear - 5.5) * 0.9));
      if (clear < 7.5 && Math.abs(v.speed) < 0.8) blocked = true;
    }

    if (blocked) c.blockedT += dt; else c.blockedT = Math.max(0, c.blockedT - dt * 1.5);
    c.hornCd -= dt;
    if (c.blockedT > 2 && c.hornCd <= 0) {
      c.hornCd = 2.5 + Math.random() * 3.5;
      try {
        if (typeof v.horn === 'function') v.horn();
        else this.game.audio?.play?.('horn', { position: v.position, volume: 0.8 });
      } catch (e) { /* no-op */ }
    }

    // don't reverse when politely queued behind traffic — only when wedged on scenery
    if (stuckRecovery(c, v, dt, target > 1.5 && !blocked)) return;
    speedControl(v, target);
  }

  _trySpawn(playerPos, playerVel) {
    const vehicles = this.game.vehicles;
    const city = this.game.city;
    const map = this._map();
    const nodes = city?.roadGraph?.nodes;
    if (!vehicles || typeof vehicles.spawn !== 'function' || !nodes || !nodes.length || !map) return;

    const moving = playerVel && (playerVel.x * playerVel.x + playerVel.z * playerVel.z) > 4;
    for (let attempt = 0; attempt < 6; attempt++) {
      const a = nodes[(Math.random() * nodes.length) | 0];
      const dx = a.x - playerPos.x, dz = a.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 120 * 120 || d2 > 330 * 330) continue;
      // bias spawns ahead of player's travel direction
      if (moving) {
        const d = Math.sqrt(d2) || 1;
        const dot = (dx / d) * playerVel.x + (dz / d) * playerVel.z;
        if (dot < 0 && Math.random() < 0.65) continue;
      }
      const nb = this._neighbors(a.id);
      if (!nb || !nb.length) continue;
      const b = map.get(nb[(Math.random() * nb.length) | 0]);
      if (!b) continue;
      // avoid stacking on an existing vehicle
      let crowded = false;
      const list = vehicles.list;
      if (list) {
        for (let i = 0; i < list.length; i++) {
          const o = list[i];
          const ox = o.position.x - a.x, oz = o.position.z - a.z;
          if (ox * ox + oz * oz < 18 * 18) { crowded = true; break; }
        }
      }
      if (crowded) continue;

      const heading = Math.atan2(b.x - a.x, b.z - a.z);
      const lane = 3.4;
      const sx = a.x + Math.cos(heading) * lane; // right of travel
      const sz = a.z - Math.sin(heading) * lane;
      const type = TYPES[(Math.random() * TYPES.length) | 0];
      let v = null;
      try { v = vehicles.spawn(type, sx, sz, heading); } catch (e) { v = null; }
      if (!v) return;
      if (!v.driver) v.driver = 'ai';
      this.cars.push({
        v, prev: a, next: b,
        lane: 3.2 + Math.random() * 0.5,
        base: (BASE_SPEED[type] || 10) * (0.9 + Math.random() * 0.25),
        blockedT: 0, hornCd: 0, stuckT: 0, revT: 0, dead: false,
      });
      return;
    }
  }
}
