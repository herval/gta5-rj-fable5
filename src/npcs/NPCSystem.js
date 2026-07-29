// NPCSystem — pedestrians, civilian traffic, money pickups, and the entire
// crime & punishment loop (wanted stars + police response).
//
// CONTRACT (implements):
//   npcs.rayHitPed(origin, direction, maxDist) → {ped, point} | null
//   emits: 'crime', 'ped-killed', 'wanted-changed', 'pickup', 'money-changed'
//   listens: 'shot-fired', 'collision', 'crime', 'player-died', 'player-respawned'
// Extras (safe to ignore): npcs.peds, npcs.getPoliceBlips(), npcs.police
import * as THREE from 'three';
import { PedCrowd } from './PedCrowd.js';
import { Traffic } from './Traffic.js';
import { Police } from './Police.js';
import { Pickups } from './Pickups.js';

const _pp = new THREE.Vector3();     // player position (this frame)
const _pv = new THREE.Vector3();     // player velocity (smoothed)
const _lastPP = new THREE.Vector3();
const _fwd = new THREE.Vector3();

export class NPCSystem {
  constructor(game) {
    this.game = game;
    this.crowd = new PedCrowd(game);
    this.traffic = new Traffic(game);
    this.police = new Police(game);
    this.pickups = new Pickups(game);
    this._hasPP = false;
    this._crimeCd = 0;       // rate-limit severity-1 crimes
    this._pedCheckT = 0;

    game.on('shot-fired', (d) => this._onShot(d));
    game.on('collision', (d) => this._onCollision(d));
    game.on('crime', (d) => { if (d) this.police.addCrime(d.severity || 1, 0); });
    game.on('player-died', () => this.police.clear());
    game.on('player-respawned', () => this.police.clear());
  }

  // ---- public API --------------------------------------------------------
  rayHitPed(origin, direction, maxDist) {
    if (!origin || !direction) return null;
    return this.crowd.raycast(origin, direction, maxDist || 120);
  }

  get peds() { return this.crowd.peds; }
  getPoliceBlips() { return this.police.getBlips(); }
  get wantedLevel() { return this.police.level; }

  // ---- events ------------------------------------------------------------
  _onShot(d) {
    if (!d || !d.origin) return;
    const at = d.hitPoint || d.origin;
    this.crowd.panicAt(at.x, at.z, 30, 62);
    if (d.hitType === 'ped') {
      let ped = d.target;
      if (ped && ped.ped) ped = ped.ped;           // player may pass {ped, point}
      if (!ped || !ped.isPed) ped = d.hitPoint ? this.crowd.nearestLivePed(d.hitPoint.x, d.hitPoint.z, 1.6) : null;
      if (ped && ped.state !== 'dead') {
        this.killPed(ped, true, d.direction ? d.direction.x : 0, d.direction ? d.direction.z : 0);
      }
    } else if (d.hitType === 'vehicle') {
      this._minorCrime(at);
    }
  }

  _onCollision(d) {
    if (!d || !d.position) return;
    const speed = d.speed || 0;
    const byPlayer = !!d.vehicle && (d.vehicle.driver === 'player' || d.vehicle === this.game.vehicles?.playerVehicle);
    if (d.other === 'ped') {
      // VehicleSystem detected it — kill the nearest live ped there (guard double-kill)
      const ped = this.crowd.nearestLivePed(d.position.x, d.position.z, 2.4);
      if (ped && speed > 4) {
        const h = d.vehicle ? d.vehicle.heading : 0;
        this.killPed(ped, byPlayer, Math.sin(h), Math.cos(h));
      }
    } else if (d.other === 'vehicle' && byPlayer && speed > 5) {
      this._minorCrime(d.position);
    }
    if (speed > 7) this.crowd.panicAt(d.position.x, d.position.z, 14, 40);
  }

  _minorCrime(pos) {
    if (this._crimeCd > 0) return;
    this._crimeCd = 1.6;
    this.game.emit('crime', { severity: 1, position: new THREE.Vector3(pos.x, pos.y || 0, pos.z) });
  }

  // central kill path — all ped deaths funnel through here
  killPed(ped, byPlayer, dirX, dirZ) {
    if (!this.crowd.kill(ped, dirX, dirZ)) return;
    const pos = new THREE.Vector3().copy(ped.pos);
    this.game.emit('ped-killed', { position: pos });
    this.crowd.panicAt(ped.pos.x, ped.pos.z, 26, 55);
    if (byPlayer) {
      const extraHeat = ped.role === 'cop' ? 1.5 : 0;   // cop killing burns hotter
      this.game.emit('crime', { severity: 2, position: pos.clone() });
      if (extraHeat) this.police.addCrime(0, extraHeat);
    }
    // sometimes they drop cash (cops always carry "evidence money")
    const chance = ped.role === 'cop' ? 0.8 : 0.55;
    if (Math.random() < chance) {
      const value = 20 + 5 * ((Math.random() * 13) | 0); // $20–$80 in $5 steps
      this.pickups.spawn(ped.pos.x, ped.pos.y, ped.pos.z, value);
    }
  }

  // ---- per-frame ---------------------------------------------------------
  update(dt, elapsed) {
    const game = this.game;
    this._crimeCd -= dt;

    // player position/velocity (works on foot AND in vehicle; falls back to camera)
    const src = game.vehicles?.playerVehicle?.position || game.player?.position || game.camera?.position;
    let playerPos = null, playerVel = null;
    if (src) {
      _pp.copy(src);
      if (this._hasPP && dt > 0) {
        const ax = (_pp.x - _lastPP.x) / dt, az = (_pp.z - _lastPP.z) / dt;
        const k = Math.min(1, dt * 4);
        _pv.x += (ax - _pv.x) * k;
        _pv.z += (az - _pv.z) * k;
      }
      _lastPP.copy(_pp);
      this._hasPP = true;
      playerPos = _pp;
      playerVel = _pv;
    }

    this.crowd.update(dt, elapsed, playerPos);
    this.traffic.update(dt, playerPos, playerVel);
    this.police.update(dt, playerPos, playerVel, this.crowd, null);
    this.pickups.update(dt, elapsed, playerPos);

    // ped vs vehicle: run-overs, shoves and near-miss panic
    this._pedCheckT -= dt;
    if (this._pedCheckT <= 0) {
      this._pedCheckT = 0.08; // ~12Hz is plenty for contact checks
      this._pedVehicleContacts();
    }
  }

  _pedVehicleContacts() {
    const list = this.game.vehicles?.list;
    if (!list || !list.length) return;
    const peds = this.crowd.peds;
    if (!peds.length) return;
    const pv = this.game.vehicles?.playerVehicle;

    for (let vi = 0; vi < list.length; vi++) {
      const v = list[vi];
      if (!v || !v.position) continue;
      const sp = Math.abs(v.speed || 0);
      if (sp < 1.5) continue;
      const byPlayer = v === pv || v.driver === 'player';
      _fwd.set(Math.sin(v.heading || 0), 0, Math.cos(v.heading || 0));
      const half = (v.type === 'bus' || v.type === 'kombi') ? 4.6 : 2.1;
      const broad = (half + 3.6) * (half + 3.6);

      for (let pi = peds.length - 1; pi >= 0; pi--) {
        const p = peds[pi];
        if (p.state === 'dead') continue;
        const dx = p.pos.x - v.position.x, dz = p.pos.z - v.position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > broad) continue;
        // capsule-ish: distance from ped to vehicle's forward axis segment
        const fwd = dx * _fwd.x + dz * _fwd.z;
        const clamped = Math.max(-half, Math.min(half, fwd));
        const cx = dx - _fwd.x * clamped, cz = dz - _fwd.z * clamped;
        const lat2 = cx * cx + cz * cz;
        if (lat2 < 1.25 * 1.25 && sp > 4) {
          this.killPed(p, byPlayer, _fwd.x, _fwd.z);
        } else if (lat2 < 1.5 * 1.5 && sp > 1.5) {
          // slow bump: shove, minor crime if player did it
          if (p.state !== 'flee') {
            p.state = 'flee'; p.stateT = 0; p.stateDur = 5;
            p.fleeX = v.position.x; p.fleeZ = v.position.z;
          }
          if (byPlayer) this._minorCrime(p.pos);
        } else if (d2 < 3.5 * 3.5 && sp > 9 && p.scaredCd <= 0 && p.role !== 'cop') {
          // near miss — dive out of the way, occasionally screaming
          p.scaredCd = 4;
          if (p.state !== 'flee' && p.state !== 'dead') {
            p.state = 'flee'; p.stateT = 0; p.stateDur = 4 + Math.random() * 3;
            p.fleeX = v.position.x; p.fleeZ = v.position.z;
            p.chatPartner = 0;
            if (Math.random() < 0.35) {
              try { this.game.audio?.play?.('scream', { position: p.pos, volume: 0.7, rate: 0.9 + Math.random() * 0.3 }); } catch (e) { /* no-op */ }
            }
          }
        }
      }
    }
  }
}
