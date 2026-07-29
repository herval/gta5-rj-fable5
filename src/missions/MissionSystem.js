// CARIOCA — missions/MissionSystem.js
// The sandbox gets PURPOSE here: glowing holo markers at city mission spots,
// seven missions across four types (race / delivery / taxi / survive), a clean
// IDLE → ACTIVE state machine, world target beams + HUD blips, rewards, and a
// 10s cooldown before a used marker blooms back.
//
// Contract surface:
//   missions.active → {title, objective, targetPos:V3|null, timeLeft:number|null} | null
//   emits 'mission-start' {mission} / 'mission-complete' {mission, reward} /
//         'mission-fail' {mission, reason}

import * as THREE from 'three';
import { MarkerVisuals } from './markers.js';
import { assignMissions } from './definitions.js';
import { createMission } from './controllers.js';

const TRIGGER_DIST2 = 9;      // ≤ 3m starts a mission
const ARM_DIST2 = 40;         // must be > ~6.3m away before a marker can fire
const LABEL_DIST2 = 30 * 30;  // floating name shows within 30m
const COOLDOWN = 10;          // seconds before a used marker returns

export class MissionSystem {
  constructor(game) {
    this.game = game;

    /** contract field: null | {title, objective, targetPos, timeLeft} */
    this.active = null;

    this._phase = 'idle'; // 'idle' | 'active'
    this._ctl = null;
    this._activeSpot = null;
    this._missionInfo = null;

    this.time = 0;
    this._objDirty = false;
    this._objClock = 0;
    this._hintT = 0;

    this._pp = new THREE.Vector3();  // player position cache (per frame)
    this._ppOk = false;
    this._targetVec = new THREE.Vector3();
    this._nodeMapCache = null;
    this._debris = [];
    this._loggedErrs = new Set();

    // ---- world layer ------------------------------------------------------
    this.layer = new THREE.Group();
    this.layer.name = 'missions';
    this.fxLayer = new THREE.Group(); // passengers, packages, leftovers
    this.layer.add(this.fxLayer);
    game.scene?.add(this.layer);

    this._spots = this._buildSpots();
    this.visuals = null;
    try {
      this.visuals = new MarkerVisuals(this.layer, this._spots);
    } catch (e) {
      console.error('[missions] marker visuals failed to build:', e);
    }

    // ---- events -----------------------------------------------------------
    game.on('player-died', () => {
      if (this._phase === 'active') {
        this._failActive('death', 'Você morreu. A missão foi pro saco.');
      }
    });
    const route = (name) => (detail) => {
      if (this._phase !== 'active' || !this._ctl) return;
      try {
        this._ctl.onEvent(name, detail);
      } catch (e) {
        this._errOnce('evt-' + name, e);
      }
    };
    game.on('collision', route('collision'));
    game.on('player-damaged', route('player-damaged'));
    game.on('player-exited-vehicle', route('player-exited-vehicle'));
    game.on('player-entered-vehicle', route('player-entered-vehicle'));
    game.on('wanted-changed', route('wanted-changed'));
  }

  // -------------------------------------------------------------------------
  // setup
  // -------------------------------------------------------------------------

  _buildSpots() {
    const city = this.game.city;
    let raw = city?.spawn?.missionSpots;
    if (!Array.isArray(raw) || raw.length === 0) {
      // city missing/broken — synthesize a ring of spots so missions still exist
      raw = [];
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        raw.push({ x: Math.sin(a) * 90, z: Math.cos(a) * 90, name: `Ponto ${i + 1}` });
      }
    }

    const defs = assignMissions(raw, city?.landmarks);
    const spots = [];
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      if (!Number.isFinite(r?.x) || !Number.isFinite(r?.z)) continue;
      spots.push({
        i: spots.length,
        x: r.x,
        z: r.z,
        y: this.groundY(r.x, r.z),
        name: r.name || '',
        def: defs[i],
        state: 'available', // 'available' | 'cooldown'
        cooldown: 0,
        armed: false,       // player must be far away once before it can fire
      });
    }
    return spots;
  }

  // -------------------------------------------------------------------------
  // frame update
  // -------------------------------------------------------------------------

  update(dt, elapsed) {
    this.time = elapsed;

    try {
      this.visuals?.update(dt, elapsed);
    } catch (e) {
      this._errOnce('visuals', e);
    }
    this._updateDebris(dt);
    if (this._hintT > 0) this._hintT -= dt;

    // cooldown timers tick always
    for (let i = 0; i < this._spots.length; i++) {
      const s = this._spots[i];
      if (s.state === 'cooldown') {
        s.cooldown -= dt;
        if (s.cooldown <= 0) {
          s.state = 'available';
          s.armed = false;
          if (this._phase === 'idle') this.visuals?.setSpotVisible(s.i, true);
        }
      }
    }

    this._refreshPlayerPos();
    if (!this._ppOk) return;

    if (this._phase === 'idle') this._idleUpdate(dt);
    else this._activeUpdate(dt);
  }

  _refreshPlayerPos() {
    this._ppOk = false;
    const pl = this.game.player;
    if (!pl) return;
    const src = pl.inVehicle?.position || pl.position;
    if (!src || !Number.isFinite(src.x)) return;
    this._pp.copy(src);
    this._ppOk = true;
  }

  _idleUpdate(dt) {
    const p = this._pp;
    let nearestIdx = -1;
    let nearestD2 = LABEL_DIST2;

    for (let i = 0; i < this._spots.length; i++) {
      const s = this._spots[i];
      if (s.state !== 'available') continue;
      const dx = p.x - s.x;
      const dz = p.z - s.z;
      const d2 = dx * dx + dz * dz;

      if (d2 < nearestD2) { nearestD2 = d2; nearestIdx = s.i; }

      if (!s.armed) {
        if (d2 > ARM_DIST2) s.armed = true;
        continue;
      }
      if (d2 <= TRIGGER_DIST2 && (this.game.state?.health ?? 100) > 0) {
        this._tryStart(s);
        if (this._phase === 'active') return;
      }
    }
    this.visuals?.setLabel(nearestIdx);
  }

  _activeUpdate(dt) {
    const ctl = this._ctl;
    if (!ctl) { // should never happen, but never crash
      this._phase = 'idle';
      this.active = null;
      return;
    }

    // escape hatch — X abandons the mission (no softlocks, ever)
    if (this.game.input?.pressed?.('KeyX')) {
      this._failActive('abandoned', 'Missão cancelada.');
      return;
    }

    try {
      ctl.update(dt);
    } catch (e) {
      this._errOnce('ctl-update', e);
      this._failActive('error', 'Algo deu errado na missão.');
      return;
    }
    if (this._phase !== 'active') return; // completed / failed inside update

    // timer
    if (ctl.timeLeft != null && !ctl.freezeTimer) {
      ctl.timeLeft -= dt;
      if (ctl.timeLeft <= 0) {
        ctl.timeLeft = 0;
        let handled = false;
        try { handled = !!ctl.onTimeout(); } catch (e) { this._errOnce('ctl-timeout', e); }
        if (!handled && this._phase === 'active') {
          this._failActive('timeout', ctl.timeoutMsg || 'O tempo acabou!');
        }
        return;
      }
    }

    // sync the public contract object
    const a = this.active;
    if (!a) return;
    a.timeLeft = ctl.timeLeft;
    if (ctl.hasTarget) {
      this._targetVec.copy(ctl.target);
      a.targetPos = this._targetVec;
    } else {
      a.targetPos = null;
    }
    this._objClock -= dt;
    if (this._objDirty || this._objClock <= 0) {
      this._objDirty = false;
      this._objClock = 0.5;
      a.objective = this._fmtObjective(ctl);
    }
  }

  _fmtObjective(ctl) {
    if (ctl.timeLeft == null || ctl.freezeTimer) return ctl.objective;
    const t = Math.max(0, Math.ceil(ctl.timeLeft));
    const m = (t / 60) | 0;
    const s = t % 60;
    return `${ctl.objective} — ${m}:${s < 10 ? '0' : ''}${s}`;
  }

  // -------------------------------------------------------------------------
  // state machine transitions
  // -------------------------------------------------------------------------

  _tryStart(spot) {
    const def = spot.def;
    if (!def) return;

    if (def.requiresTaxi && this.game.player?.inVehicle?.type !== 'taxi') {
      if (this._hintT <= 0) {
        this._hintT = 6;
        this.toast(`"${def.title}" precisa de um TÁXI. Arruma um amarelinho!`);
      }
      return;
    }

    let ctl;
    try {
      ctl = createMission(this, def, spot);
      ctl.start();
    } catch (e) {
      console.error('[missions] mission failed to start:', e);
      try { ctl?.dispose(); } catch (e2) { /* ignore */ }
      spot.armed = false; // don't retry every frame
      return;
    }

    this._ctl = ctl;
    this._activeSpot = spot;
    this._phase = 'active';
    this._missionInfo = { id: def.id, title: def.title, type: def.type, spot: spot.name };

    this.visuals?.hideAllSpots();

    this.active = {
      title: def.title,
      objective: ctl.objective || '',
      targetPos: null,
      timeLeft: ctl.timeLeft,
    };
    this._objClock = 0;
    this._objDirty = true;

    this.sfx('mission_start');
    this.toast(`MISSÃO: ${def.title}`);
    if (def.flavor) this.toast(def.flavor);
    if (!this._cancelHintShown) {
      this._cancelHintShown = true;
      this.toast('(Aperte X para cancelar uma missão)');
    }
    this.game.emit('mission-start', { mission: this._missionInfo });
  }

  _completeActive(bonus, msg) {
    if (this._phase !== 'active') return;
    const def = this._activeSpot?.def || {};
    const reward = Math.max(150, Math.min(600, Math.round((def.reward || 200) + (bonus || 0))));

    const st = this.game.state;
    if (st) {
      st.money = (st.money || 0) + reward;
      this.game.emit('money-changed', { amount: st.money, delta: reward });
    }

    this.sfx('mission_complete');
    if (msg) this.toast(msg);
    this.toast(`MISSÃO COMPLETA — +$${reward}`);
    this.game.emit('mission-complete', { mission: this._missionInfo, reward });

    this._teardown(true);
  }

  _failActive(reason, msg) {
    if (this._phase !== 'active') return;
    this.sfx('mission_fail');
    if (msg) this.toast(msg);
    this.toast('MISSÃO FALHOU');
    this.game.emit('mission-fail', { mission: this._missionInfo, reason: reason || 'failed' });
    this._teardown(false);
  }

  _teardown(completed) {
    try { this._ctl?.dispose(); } catch (e) { this._errOnce('ctl-dispose', e); }
    this._ctl = null;
    this._phase = 'idle';
    this.active = null;

    const v = this.visuals;
    v?.hideGates();
    v?.hideBeam();

    // celebratory golden pillar over the player on success
    if (completed && v && this._ppOk) {
      v.showBeam(this._pp.x, this.groundY(this._pp.x, this._pp.z), this._pp.z, 0xffd76a, 1.6);
    }

    // used spot cools down; the rest bloom back in
    const used = this._activeSpot;
    this._activeSpot = null;
    this._missionInfo = null;
    for (const s of this._spots) {
      s.armed = false;
      if (s === used) {
        s.state = 'cooldown';
        s.cooldown = COOLDOWN;
      } else if (s.state === 'available') {
        v?.setSpotVisible(s.i, true);
      }
    }
  }

  // -------------------------------------------------------------------------
  // facade helpers used by controllers
  // -------------------------------------------------------------------------

  toast(text) {
    try { this.game.hud?.toast?.(text); } catch (e) { this._errOnce('toast', e); }
  }

  sfx(name, pos, rate) {
    const a = this.game.audio;
    if (!a?.play) return;
    try {
      const opts = {};
      if (pos) opts.position = new THREE.Vector3(pos.x, pos.y || 0, pos.z);
      if (rate) opts.rate = rate;
      a.play(name, opts);
    } catch (e) {
      this._errOnce('sfx-' + name, e);
    }
  }

  groundY(x, z) {
    let y = 0;
    try { y = this.game.city?.getGroundHeight?.(x, z) ?? 0; } catch (e) { y = 0; }
    if (!Number.isFinite(y)) y = 0;
    return Math.max(-0.2, y);
  }

  /** id → node lookup for the road graph (built lazily, once) */
  nodeMap() {
    if (!this._nodeMapCache) {
      this._nodeMapCache = new Map();
      const nodes = this.game.city?.roadGraph?.nodes;
      if (Array.isArray(nodes)) {
        for (const n of nodes) if (n) this._nodeMapCache.set(n.id, n);
      }
    }
    return this._nodeMapCache;
  }

  /**
   * A road-graph node whose distance from (x,z) lies in [minD, maxD]; falls
   * back to the closest-to-band node, then to a raw ring point dodging water.
   * Returns {x, z}. Never throws, never returns null.
   */
  pickNodeInBand(x, z, minD, maxD) {
    const nodes = this.game.city?.roadGraph?.nodes;
    if (Array.isArray(nodes) && nodes.length) {
      for (let i = 0; i < 50; i++) {
        const n = nodes[(Math.random() * nodes.length) | 0];
        if (!n) continue;
        const d = Math.hypot(n.x - x, n.z - z);
        if (d >= minD && d <= maxD) return { x: n.x, z: n.z };
      }
      let best = null;
      let bestErr = Infinity;
      for (const n of nodes) {
        if (!n) continue;
        const d = Math.hypot(n.x - x, n.z - z);
        const err = d < minD ? minD - d : d > maxD ? d - maxD : 0;
        if (err < bestErr) { bestErr = err; best = n; }
      }
      if (best) return { x: best.x, z: best.z };
    }
    // graphless fallback
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = minD + (maxD - minD) * Math.random();
      const px = x + Math.sin(a) * r;
      const pz = z + Math.cos(a) * r;
      if (Math.abs(px) < 1060 && Math.abs(pz) < 1060 && !this.game.city?.isWater?.(px, pz)) {
        return { x: px, z: pz };
      }
    }
    return { x: x + minD, z };
  }

  /** Delivery/taxi destination near a landmark, snapped to the road network. */
  landmarkTarget(key) {
    if (!key) return null;
    const lm = this.game.city?.landmarks?.[key];
    if (!lm || !Number.isFinite(lm.x)) return null;
    let px = lm.x;
    let pz = lm.z;
    try {
      const n = this.game.city.nearestRoadNode?.(lm.x, lm.z);
      if (n && Number.isFinite(n.x)) { px = n.x; pz = n.z; }
    } catch (e) { /* landmark position itself is fine */ }
    return { x: px, z: pz, name: lm.name || key };
  }

  /** Keep a mesh handle in the world for ttl seconds, then fade + dispose. */
  addDebris(handle, ttl) {
    if (!handle?.group) return;
    this._debris.push({ h: handle, ttl });
  }

  _updateDebris(dt) {
    for (let i = this._debris.length - 1; i >= 0; i--) {
      const d = this._debris[i];
      d.ttl -= dt;
      if (d.ttl <= 0) {
        try {
          this.fxLayer.remove(d.h.group);
          for (const m of d.h.mats || []) m.dispose();
        } catch (e) { /* ignore */ }
        this._debris.splice(i, 1);
      } else if (d.ttl < 1) {
        const s = Math.max(0.001, d.ttl);
        d.h.group.scale.set(s, s, s);
      }
    }
  }

  _errOnce(key, e) {
    if (this._loggedErrs.has(key)) return;
    this._loggedErrs.add(key);
    console.error(`[missions] ${key}:`, e);
  }
}
