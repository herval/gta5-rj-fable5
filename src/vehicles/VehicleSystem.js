// VehicleSystem — arcade driving core of CARIOCA.
// Owns physics for every vehicle (player + AI via vehicle.controls), collisions,
// engine/crash audio hooks, damage & fire, enter/exit, lights.
// Contract: spawn/remove/list/playerVehicle/tryEnter/exitPlayer + Vehicle shape.
import * as THREE from 'three';
import { SPECS, STREET_MIX } from './specs.js';
import { Vehicle } from './Vehicle.js';
import { textTexture, signBoxGeo } from './meshLib.js';

const WORLD = 1085;
const REST = 0.32;          // wall restitution
const _f = new THREE.Vector3();
const _r = new THREE.Vector3();

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class VehicleSystem {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.playerVehicle = null;
    this._nextId = 1;
    this._engines = new Set();
    this._elapsed = 0;
    this._engParams = { rpm: 0, throttle: 0, volume: 0, position: null }; // reused, no per-frame allocs

    // shared resources for type extras (police bar lenses live in each vehicle's
    // merged lights mesh now — no separate bar geometry needed)
    this.sharedSignGeo = signBoxGeo(0.56, 0.2, 0.26); // TAXI readable on front AND back, blank elsewhere
    this.sharedSignMat = new THREE.MeshBasicMaterial({ map: textTexture('TAXI', '#fffdf0', '#151515', 128, 48, 'bold 34px Arial') });

    // one real headlight beam for the player's ride at night
    this.headlight = new THREE.SpotLight(0xffeeca, 0, 55, 0.6, 0.55, 1.1);
    this.headlight.castShadow = false;
    this.headlight.visible = false;
    game.scene.add(this.headlight, this.headlight.target);

    // parked cars around the city (city is constructed before us)
    const spots = game.city?.spawn?.vehicles;
    if (Array.isArray(spots)) {
      for (let i = 0; i < spots.length; i++) {
        const s = spots[i];
        try { this.spawn(STREET_MIX[i % STREET_MIX.length], s.x, s.z, s.heading || 0); }
        catch (e) { console.error('[vehicles] parked spawn failed', e); }
      }
    }
  }

  // ---- contract API ------------------------------------------------------
  spawn(type, x, z, heading = 0) {
    if (!SPECS[type]) type = 'sedan';
    if (!Number.isFinite(x)) x = 0;
    if (!Number.isFinite(z)) z = 0;
    if (!Number.isFinite(heading)) heading = 0;
    const spec = SPECS[type];
    const variant = Math.floor(Math.random() * (spec.variants || 1));
    const v = new Vehicle(this, this._nextId++, type, x, z, heading, variant);
    const gh = this.game.city?.getGroundHeight?.(x, z);
    v.position.y = typeof gh === 'number' && gh > -0.5 ? gh : 0;
    this.game.scene.add(v.group);
    this.list.push(v);
    return v;
  }

  remove(vehicle) {
    const i = this.list.indexOf(vehicle);
    if (i === -1) return;
    if (this.playerVehicle === vehicle) this.exitPlayer();
    this.list.splice(i, 1);
    if (this._engines.has(vehicle.id)) {
      this.game.audio?.removeEngine?.('veh' + vehicle.id);
      this._engines.delete(vehicle.id);
    }
    this.game.scene.remove(vehicle.group);
    vehicle.dispose();
  }

  tryEnter(pos) {
    if (!pos) return null;
    let best = null, bestScore = 3.5;
    for (const v of this.list) {
      if (v.dead || v.inWater || v.driver === 'player') continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      for (const off of v.spec.colliders.offs) {
        const dx = pos.x - (v.position.x + fx * off);
        const dz = pos.z - (v.position.z + fz * off);
        const d = Math.hypot(dx, dz);
        if (d > 3.5) continue;
        const score = d + (v.driver === 'ai' ? 1.2 : 0); // prefer parked over carjack
        if (score < bestScore) { bestScore = score; best = v; }
      }
    }
    if (!best) return null;
    best.driver = 'player';
    best.controls.throttle = 0; best.controls.steer = 0; best.controls.brake = 0; best.controls.handbrake = false;
    this.playerVehicle = best;
    this.game.audio?.play?.('door_open', { position: best.position, volume: 0.6 });
    this.game.emit('player-entered-vehicle', { vehicle: best });
    return best;
  }

  exitPlayer() {
    const v = this.playerVehicle;
    if (!v) return null;
    const city = this.game.city;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const rx = -fz, rz = fx; // right side of the car
    const side = v.dims.w / 2 + 1.1, back = v.dims.l / 2 + 1.4;
    const spots = [
      [v.position.x + rx * side, v.position.z + rz * side],
      [v.position.x - rx * side, v.position.z - rz * side],
      [v.position.x - fx * back, v.position.z - fz * back],
      [v.position.x + fx * back, v.position.z + fz * back],
    ];
    let out = spots[2];
    for (const [x, z] of spots) {
      if (city?.isWater?.(x, z)) continue;
      const gh = city?.getGroundHeight?.(x, z);
      if (typeof gh === 'number' && (gh < -0.5 || Math.abs(gh - v.position.y) > 3)) continue;
      if (this._pointBlocked(x, z)) continue;
      out = [x, z];
      break;
    }
    v.driver = null;
    v.controls.throttle = 0; v.controls.steer = 0; v.controls.brake = 0; v.controls.handbrake = false;
    this.playerVehicle = null;
    this.game.audio?.play?.('door_close', { position: v.position, volume: 0.6 });
    // `exit` is an extra field (allowed by contract) so Player can reposition on forced ejects
    this.game.emit('player-exited-vehicle', { vehicle: v, exit: { x: out[0], z: out[1] } });
    return { x: out[0], z: out[1] };
  }

  // ---- helpers -----------------------------------------------------------
  _pointBlocked(x, z) {
    const obs = this.game.city?.queryObstacles?.(x, z, 0.6);
    if (obs) {
      for (const b of obs) {
        if (x > b.minX - 0.3 && x < b.maxX + 0.3 && z > b.minZ - 0.3 && z < b.maxZ + 0.3) return true;
      }
    }
    for (const o of this.list) {
      const dx = o.position.x - x, dz = o.position.z - z;
      if (dx * dx + dz * dz < 1.2 * 1.2) return true;
    }
    return false;
  }

  playHorn(v) {
    if (!v || this._elapsed < v._hornCd) return;
    v._hornCd = this._elapsed + 0.45;
    this.game.audio?.play?.('horn', { position: v.position, rate: v.spec.horn.rate, volume: v.spec.horn.vol });
  }

  destroyVehicle(v) {
    if (v.dead) return;
    v.dead = true;
    v.health = 0;
    v._applyTint();
    v.igniteFire();
    v.velocity.multiplyScalar(0.3);
    this.game.audio?.play?.('explosion', { position: v.position, volume: 0.9 });
    this.game.emit('vehicle-destroyed', { vehicle: v, position: v.position.clone() });
    if (this.playerVehicle === v) {
      this.exitPlayer();
      this.game.player?.takeDamage?.(28, 'explosion');
    }
  }

  // ---- frame -------------------------------------------------------------
  update(dt, elapsed) {
    this._elapsed = elapsed;
    const tod = this.game.state?.timeOfDay ?? 12;
    const night = tod < 6.3 || tod > 18.1;

    for (const v of this.list) {
      if (v.driver === 'player') this._playerControls(v);
      const active = v.driver !== null || v.velocity.lengthSq() > 0.02;
      if (v.dead) {
        const k = Math.exp(-2 * dt);
        v.velocity.x *= k; v.velocity.z *= k; v.speed *= k;
        v.position.x += v.velocity.x * dt;
        v.position.z += v.velocity.z * dt;
        v._rollT = 0; v._pitchT = 0;
      } else if (active) {
        this._physics(v, dt, elapsed);
      }
      this._ground(v, dt);
      if (active) this._obstacles(v, elapsed);
      v.updateVisuals(dt, elapsed, night);
      this._engineAudio(v, elapsed);
    }

    this._vehVsVeh(elapsed);
    this._updateHeadlight(night);
  }

  _playerControls(v) {
    const inp = this.game.input;
    if (!inp) return;
    const c = v.controls;
    const up = inp.isDown('KeyW') || inp.isDown('ArrowUp');
    const dn = inp.isDown('KeyS') || inp.isDown('ArrowDown');
    c.throttle = up ? 1 : 0;
    c.brake = 0;
    if (dn) {
      if (v.speed > 1) { c.brake = 1; c.throttle = 0; }
      else c.throttle = -1;
    }
    c.steer = ((inp.isDown('KeyA') || inp.isDown('ArrowLeft')) ? 1 : 0) - ((inp.isDown('KeyD') || inp.isDown('ArrowRight')) ? 1 : 0);
    c.handbrake = inp.isDown('Space');
    if (inp.isDown('KeyH')) this.playHorn(v);
  }

  _physics(v, dt, elapsed) {
    const s = v.spec, c = v.controls;
    const engineOk = !v.inWater && !v.dead;
    const throttle = engineOk ? clamp(c.throttle ?? 0, -1, 1) : 0;
    const steer = clamp(c.steer ?? 0, -1, 1);
    const brake = clamp(c.brake ?? 0, 0, 1);

    _f.set(Math.sin(v.heading), 0, Math.cos(v.heading));
    _r.set(-_f.z, 0, _f.x);
    let fwd = v.velocity.x * _f.x + v.velocity.z * _f.z;
    let lat = v.velocity.x * _r.x + v.velocity.z * _r.z;
    const prevFwd = fwd;

    // drive / brake / reverse
    const ratio = Math.abs(fwd) / s.maxSpeed;
    if (throttle > 0) {
      if (fwd < -0.6) fwd = Math.min(0, fwd + throttle * s.brake * dt); // W brakes out of reverse
      else fwd += throttle * s.accel * Math.max(0.18, 1.22 - ratio * 1.05) * dt;
    } else if (throttle < 0) {
      if (fwd > 0.6) fwd = Math.max(0, fwd + throttle * s.brake * dt);
      else fwd += throttle * s.accel * 0.62 * dt;
    }
    if (brake > 0) {
      const d = s.brake * brake * dt;
      fwd = Math.abs(fwd) <= d ? 0 : fwd - Math.sign(fwd) * d;
    }
    if (c.handbrake) {
      const d = 5 * dt;
      fwd = Math.abs(fwd) <= d ? 0 : fwd - Math.sign(fwd) * d;
    }

    // drag + rolling/engine braking (+ parking friction when driverless)
    fwd -= fwd * Math.abs(fwd) * v.dragK * dt;
    let coast = 0.9 + (throttle === 0 && brake === 0 ? s.engBrake : 0) + (v.driver === null ? 3 : 0);
    if (v.inWater) coast += 6;
    const cd = coast * dt;
    fwd = Math.abs(fwd) <= cd ? 0 : fwd - Math.sign(fwd) * cd;
    fwd = clamp(fwd, -s.maxSpeed * s.reverseK, s.maxSpeed * 1.04);

    // speed-sensitive steering (bicycle model)
    const x = Math.abs(fwd) * s.steerFalloff;
    const sf = 1 / (1 + x + x * x * 14);
    v.steerAngle += (steer * s.steerMax * sf - v.steerAngle) * Math.min(1, s.steerLerp * dt);
    let yaw = (fwd / s.wheelbase) * Math.tan(v.steerAngle);
    if (c.handbrake && Math.abs(fwd) > 4) yaw *= 1.35;
    v.heading += yaw * dt;
    if (v.heading > Math.PI) v.heading -= Math.PI * 2;
    else if (v.heading < -Math.PI) v.heading += Math.PI * 2;

    // grip: bleed lateral velocity (handbrake = drift)
    const grip = c.handbrake ? s.driftGrip : s.grip;
    lat *= Math.exp(-grip * dt);

    // drift feedback: screech + event for FX tire smoke
    if (Math.abs(lat) > 3.2 && Math.abs(fwd) > 6 && v.grounded) {
      if (elapsed > v._screechCd) {
        v._screechCd = elapsed + 0.19;
        this.game.audio?.play?.('screech', { position: v.position, volume: Math.min(0.8, Math.abs(lat) / 14), rate: 0.92 + Math.random() * 0.16 });
      }
      if (elapsed > v._driftCd) {
        v._driftCd = elapsed + 0.12;
        this.game.emit('vehicle-drift', { vehicle: v, position: v.position, intensity: Math.min(1, Math.abs(lat) / 10) });
      }
    }

    v.velocity.x = _f.x * fwd + _r.x * lat;
    v.velocity.z = _f.z * fwd + _r.z * lat;
    v.speed = fwd;
    v.position.x += v.velocity.x * dt;
    v.position.z += v.velocity.z * dt;

    if (Math.abs(v.position.x) > WORLD) { v.position.x = clamp(v.position.x, -WORLD, WORLD); v.velocity.x *= -0.3; }
    if (Math.abs(v.position.z) > WORLD) { v.position.z = clamp(v.position.z, -WORLD, WORLD); v.velocity.z *= -0.3; }

    // fake suspension targets: roll with lateral g, pitch with accel/brake
    const latAccel = yaw * fwd;
    if (v.type === 'moto') {
      v._rollT = clamp(-Math.atan2(latAccel, 9.8) * 0.9, -0.62, 0.62);
    } else {
      v._rollT = clamp(latAccel * s.bodyRoll * 0.16, -0.13, 0.13);
    }
    const accel = (fwd - prevFwd) / Math.max(dt, 1e-4);
    v._pitchT = clamp(-accel * s.bodyPitch * 0.55, -0.085, 0.085);
  }

  _ground(v, dt) {
    const city = this.game.city;
    if (!city?.getGroundHeight) return;
    const px = v.position.x, pz = v.position.z;

    if (!v.inWater && city.isWater?.(px, pz)) {
      v.inWater = true;
      v.waterDead = true; // engine drowned for good
      this.game.audio?.play?.('splash', { position: v.position, volume: Math.min(1, 0.4 + v.velocity.length() / 20) });
      this.game.emit('collision', { vehicle: v, other: 'water', speed: v.velocity.length(), position: v.position.clone() });
    }

    if (v.inWater) {
      const k = Math.exp(-1.4 * dt);
      v.velocity.x *= k; v.velocity.z *= k; v.speed *= k;
      const gh = city.getGroundHeight(px, pz);
      const targetY = Math.max(typeof gh === 'number' ? gh : -1.4, -1.35);
      v.position.y += (targetY - v.position.y) * Math.min(1, 0.8 * dt);
      v.slopePitch *= Math.max(0, 1 - dt);
      return;
    }

    const gh = city.getGroundHeight(px, pz);
    if (typeof gh !== 'number') return;

    if (v.position.y > gh + 0.04) {
      // airborne (hill jumps!) — real gravity
      v.grounded = false;
      v.vy -= 24 * dt;
      v.position.y += v.vy * dt;
      if (v.position.y <= gh) {
        v.position.y = gh;
        if (v.vy < -9) {
          v.applyDamage((-v.vy - 9) * 1.3);
          this.game.audio?.play?.('crash_soft', { position: v.position, volume: 0.5 });
        }
        v.vy = 0;
        v.grounded = true;
      }
    } else {
      v.position.y += (gh - v.position.y) * Math.min(1, 16 * dt);
      v.vy = 0;
      v.grounded = true;
    }

    // slope pitch from front/back ground samples (moving vehicles only)
    if (Math.abs(v.speed) > 2 && v.grounded) {
      const hb2 = v.spec.wheelbase / 2;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const hf = city.getGroundHeight(px + fx * hb2, pz + fz * hb2);
      const hb = city.getGroundHeight(px - fx * hb2, pz - fz * hb2);
      if (typeof hf === 'number' && typeof hb === 'number' && hf > -0.5 && hb > -0.5) {
        const slope = Math.atan2(hf - hb, v.spec.wheelbase);
        v.slopePitch += (slope - v.slopePitch) * Math.min(1, 8 * dt);
      }
    } else if (Math.abs(v.speed) < 0.5) {
      v.slopePitch *= Math.max(0, 1 - 2 * dt);
    }
  }

  _obstacles(v, elapsed) {
    const city = this.game.city;
    if (!city?.queryObstacles) return;
    const obs = city.queryObstacles(v.position.x, v.position.z, v.bound + 2);
    if (!obs || obs.length === 0) return;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const r = v.spec.colliders.r;

    for (const off of v.spec.colliders.offs) {
      const cx = v.position.x + fx * off;
      const cz = v.position.z + fz * off;
      for (const b of obs) {
        const nxp = clamp(cx, b.minX, b.maxX);
        const nzp = clamp(cz, b.minZ, b.maxZ);
        let dx = cx - nxp, dz = cz - nzp;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        let nx, nz, pen;
        if (d2 < 1e-8) {
          // circle center inside the box — exit through nearest face
          const exL = cx - b.minX, exR = b.maxX - cx, exB = cz - b.minZ, exF = b.maxZ - cz;
          const m = Math.min(exL, exR, exB, exF);
          if (m === exL) { nx = -1; nz = 0; } else if (m === exR) { nx = 1; nz = 0; }
          else if (m === exB) { nx = 0; nz = -1; } else { nx = 0; nz = 1; }
          pen = r + m;
        } else {
          const d = Math.sqrt(d2);
          nx = dx / d; nz = dz / d;
          pen = r - d;
        }
        v.position.x += nx * pen;
        v.position.z += nz * pen;
        const vn = v.velocity.x * nx + v.velocity.z * nz;
        if (vn < 0) {
          const impact = -vn;
          v.velocity.x -= (1 + REST) * vn * nx;
          v.velocity.z -= (1 + REST) * vn * nz;
          if (impact > 3 && elapsed > v._collCd) {
            v._collCd = elapsed + 0.3;
            v.applyDamage((impact - 3) * (v.type === 'moto' ? 3.2 : 2.2));
            this.game.emit('collision', { vehicle: v, other: 'building', speed: impact, position: v.position.clone() });
            this.game.audio?.play?.(impact > 9 ? 'crash_hard' : 'crash_soft', { position: v.position, volume: Math.min(1, 0.3 + impact / 18) });
            if (v === this.playerVehicle && impact > 13) this.game.player?.takeDamage?.((impact - 13) * 1.1, 'crash');
          }
        }
      }
    }
  }

  _vehVsVeh(elapsed) {
    const n = this.list.length;
    for (let i = 0; i < n; i++) {
      const a = this.list[i];
      const aActive = a.driver !== null || a.velocity.lengthSq() > 0.02;
      for (let j = i + 1; j < n; j++) {
        const b = this.list[j];
        if (!aActive && b.driver === null && b.velocity.lengthSq() <= 0.02) continue;
        const ddx = b.position.x - a.position.x, ddz = b.position.z - a.position.z;
        const br = a.bound + b.bound;
        if (ddx * ddx + ddz * ddz > br * br) continue;

        // narrow phase: deepest overlap among per-axle circles
        const fax = Math.sin(a.heading), faz = Math.cos(a.heading);
        const fbx = Math.sin(b.heading), fbz = Math.cos(b.heading);
        const rr = a.spec.colliders.r + b.spec.colliders.r;
        let pen = 0, nx = 0, nz = 0;
        for (const da of a.spec.colliders.offs) {
          const ax = a.position.x + fax * da, az = a.position.z + faz * da;
          for (const db of b.spec.colliders.offs) {
            let dx = b.position.x + fbx * db - ax;
            let dz = b.position.z + fbz * db - az;
            const d2 = dx * dx + dz * dz;
            if (d2 >= rr * rr) continue;
            let d = Math.sqrt(d2);
            if (d < 1e-4) { dx = 1; dz = 0; d = 1; }
            const p = rr - d;
            if (p > pen) { pen = p; nx = dx / d; nz = dz / d; }
          }
        }
        if (pen <= 0) continue;

        const ima = 1 / a.mass, imb = 1 / b.mass, imt = ima + imb;
        a.position.x -= nx * pen * (ima / imt); a.position.z -= nz * pen * (ima / imt);
        b.position.x += nx * pen * (imb / imt); b.position.z += nz * pen * (imb / imt);

        const rvx = b.velocity.x - a.velocity.x, rvz = b.velocity.z - a.velocity.z;
        const relVn = rvx * nx + rvz * nz;
        if (relVn >= 0) continue;
        const jimp = (-(1 + 0.35) * relVn) / imt;
        a.velocity.x -= nx * jimp * ima; a.velocity.z -= nz * jimp * ima;
        b.velocity.x += nx * jimp * imb; b.velocity.z += nz * jimp * imb;

        const impact = -relVn;
        if (impact > 2.5 && elapsed > a._collCd && elapsed > b._collCd) {
          a._collCd = elapsed + 0.3; b._collCd = elapsed + 0.3;
          const base = Math.min(45, (impact - 2.5) * 2.0);
          a.applyDamage(base * (2 * b.mass / (a.mass + b.mass)) * (a.type === 'moto' ? 1.4 : 1));
          b.applyDamage(base * (2 * a.mass / (a.mass + b.mass)) * (b.type === 'moto' ? 1.4 : 1));
          const ev = a === this.playerVehicle ? a : b === this.playerVehicle ? b : a;
          const mid = a.position.clone().add(b.position).multiplyScalar(0.5);
          this.game.emit('collision', { vehicle: ev, other: 'vehicle', speed: impact, position: mid });
          this.game.audio?.play?.(impact > 8 ? 'crash_hard' : 'crash_soft', { position: mid, volume: Math.min(1, 0.35 + impact / 16) });
          const pv = this.playerVehicle;
          if ((a === pv || b === pv) && impact > 12) this.game.player?.takeDamage?.((impact - 12) * 1.0, 'crash');
        }
      }
    }
  }

  _engineAudio(v, elapsed) {
    const audio = this.game.audio;
    if (!audio?.createEngine || !audio.setEngine) return;
    const camPos = this.game.camera?.position;
    const near = camPos ? v.position.distanceToSquared(camPos) < 170 * 170 : true;
    const want = !v.dead && !v.waterDead && v.driver !== null && near;
    const id = 'veh' + v.id;
    if (want) {
      if (!this._engines.has(v.id)) {
        audio.createEngine(id);
        this._engines.add(v.id);
      }
      const ratio = Math.min(1, Math.abs(v.speed) / v.maxSpeed);
      const g = ratio * 3.2;
      let rpm = ratio > 0.94 ? 1 : 0.28 + 0.72 * (g - Math.floor(g)); // fake gearbox saw
      const th = Math.abs(clamp(v.controls.throttle ?? 0, -1, 1));
      rpm = Math.min(1, rpm * 0.8 + th * 0.25);
      if (v.health < 30) rpm *= 0.86 + 0.14 * Math.sin(elapsed * 37 + v.id); // wounded sputter
      const p = this._engParams;
      p.rpm = rpm; p.throttle = th;
      p.volume = v === this.playerVehicle ? 0.8 : v.spec.engineVol;
      p.position = v.position;
      audio.setEngine(id, p);
    } else if (this._engines.has(v.id)) {
      audio.removeEngine?.(id);
      this._engines.delete(v.id);
    }
  }

  _updateHeadlight(night) {
    const v = this.playerVehicle;
    const on = !!v && night && !v.dead && !v.inWater;
    this.headlight.visible = on;
    if (!on) { this.headlight.intensity = 0; return; }
    this.headlight.intensity = 340;
    _f.set(Math.sin(v.heading), 0, Math.cos(v.heading));
    const front = v.dims.l / 2;
    this.headlight.position.set(
      v.position.x + _f.x * front,
      v.position.y + 1.0,
      v.position.z + _f.z * front
    );
    this.headlight.target.position.set(
      v.position.x + _f.x * (front + 26),
      v.position.y - 0.5,
      v.position.z + _f.z * (front + 26)
    );
  }
}
