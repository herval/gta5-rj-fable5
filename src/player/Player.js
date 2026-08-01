// Player — the hands and eyes of CARIOCA.
// On-foot movement (camera-relative, sprint, coyote-time jump, circle-vs-AABB
// slide), swimming, vehicle enter/exit, pistol, health/death/respawn, and the
// third-person camera. Responsiveness is sacred: input maps to velocity with
// tight exponential response, the orbit is instant, only follow is damped.
import * as THREE from 'three';
import { CharacterRig } from './CharacterRig.js';
import { GLBRig } from './GLBRig.js';
import { ThirdPersonCamera } from './ThirdPersonCamera.js';
import { Pistol } from './Pistol.js';

const PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapPI = (a) => {
  a = (a + PI) % (PI * 2);
  if (a < 0) a += PI * 2;
  return a - PI;
};

const WALK_SPEED = 2.2;
const RUN_SPEED = 6.5;
const SWIM_SPEED = 1.7;
const GRAVITY = -24;
const JUMP_V = 7.6;
const RADIUS = 0.35;         // collision circle
const COYOTE = 0.13;
const JUMP_BUFFER = 0.13;
const FALL_DMG_SPEED = 12;   // m/s vertical — over this it hurts
const WORLD_BOUND = 1090;

export class Player {
  constructor(game) {
    this.game = game;

    const spawn = (game.city && game.city.spawn && game.city.spawn.player) || { x: 0, z: 0, heading: 0 };
    this.position = new THREE.Vector3(spawn.x || 0, 0, spawn.z || 0);
    this.position.y = this._ground(this.position.x, this.position.z);
    this.velocity = new THREE.Vector3();
    this.heading = spawn.heading || 0;
    this.inVehicle = null;
    this.dead = false;
    this.onGround = true;
    this.swimming = false;

    // rig + camera + gun — asset-based character when the GLB loaded,
    // procedural fallback otherwise (CONTRACT v2)
    if (game.assets && game.assets.has && game.assets.has('char-woman-a')) {
      try { this.rig = new GLBRig(game.assets); } catch (e) {
        console.error('[player] GLBRig failed, using procedural rig:', e);
        this.rig = new CharacterRig();
      }
    } else {
      this.rig = new CharacterRig();
    }
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.heading;
    game.scene.add(this.rig.root);
    if (!game.camera.parent) game.scene.add(game.camera); // so camera children (crosshair) render

    this.cameraRig = new ThirdPersonCamera(game);
    this.cameraRig.yaw = wrapPI(this.heading + PI);
    this.pistol = new Pistol(game);

    this.rig.onFootstep = (strength) => {
      if (!this.onGround || this.dead || this.swimming) return;
      this._sfx('footstep', {
        volume: clamp(0.18 + strength * 0.5, 0.15, 0.8),
        rate: 0.92 + Math.random() * 0.16,
        position: this.position,
      });
    };
    this.rig.onStroke = () => {
      if (!this.swimming || this.dead) return;
      this._sfx('splash', { volume: 0.1 + Math.random() * 0.06, rate: 1.35, position: this.position });
    };

    // timers / internals
    this._coyote = 0;
    this._jumpBuf = 0;
    this._aim = 0;
    this._aimT = 0;
    this._deathT = 0;
    this._respawnT = 0;
    this._invulnT = 0;
    this._drownAcc = 0;
    this._speed = 0;
    this._turnSm = 0;
    this._runoverCd = 0;
    this._promptT = 0;
    this._promptShown = null;

    // reused per-frame option bags (zero alloc in the hot loop)
    this._camOpts = { target: this.position, heading: 0, mode: 'foot', speed: 0, speedNorm: 0, sprint: false, elapsed: 0 };
    this._poseOpts = { mode: 'idle', speed: 0, run: 0, vy: 0, aim: 0, aimPitch: 0, deathT: 0, t: 0 };
    this._muzzle = new THREE.Vector3();

    game.on('game-started', () => this.cameraRig.snapTo());
  }

  // ------------------------------------------------------------ public API
  takeDamage(n, src) {
    if (this.dead || !(n > 0) || this._invulnT > 0) return;
    const st = this.game.state;
    st.health = Math.max(0, Math.min(st.maxHealth, st.health) - n);
    this.game.emit('player-damaged', { amount: n });
    if (st.health <= 0) this._die();
  }

  // ------------------------------------------------------------ update
  update(dt, elapsed) {
    const g = this.game;
    const inp = g.input;

    this._invulnT = Math.max(0, this._invulnT - dt);

    // another system pulled us out of the car (explosion, arrest...)
    if (this.inVehicle && g.vehicles && g.vehicles.playerVehicle !== this.inVehicle) {
      this._forceExit();
    }

    if (!this.dead && inp && inp.pressed('KeyE')) {
      if (this.inVehicle) this._exitVehicle();
      else this._enterVehicle();
    }

    // contextual HUD prompt ("E — entrar no carro"), throttled to ~5Hz
    this._promptT -= dt;
    if (this._promptT <= 0) {
      this._promptT = 0.2;
      this._updateVehiclePrompt();
    }

    if (this.dead) { this._updateDead(dt, elapsed); return; }
    if (this.inVehicle) { this._updateInVehicle(dt, elapsed); return; }
    this._updateOnFoot(dt, elapsed);
  }

  // ------------------------------------------------------------ in vehicle
  _updateInVehicle(dt, elapsed) {
    const v = this.inVehicle;
    this.position.copy(v.position);
    this.heading = v.heading || 0;

    const co = this._camOpts;
    co.heading = this.heading;
    co.mode = 'vehicle';
    co.speed = Math.abs(v.speed || 0);
    co.speedNorm = clamp(co.speed / (((v.maxSpeed || 33) * 0.85) || 1), 0, 1);
    co.sprint = false;
    co.elapsed = elapsed;
    this.cameraRig.update(dt, co);

    this.pistol.setCrosshair(false);
    this.pistol.update(dt);
  }

  // ------------------------------------------------------------ on foot
  _updateOnFoot(dt, elapsed) {
    const g = this.game;
    const inp = g.input;
    const pos = this.position;
    const vel = this.velocity;

    let gh = this._ground(pos.x, pos.z);
    const inWaterCell = !!(g.city && g.city.isWater && g.city.isWater(pos.x, pos.z));
    const shouldSwim = inWaterCell && gh < -0.9 && pos.y < 0.15;

    if (shouldSwim && !this.swimming) {
      this.swimming = true;
      this.onGround = false;
      const impact = Math.abs(vel.y);
      this._sfx('splash', { volume: clamp(0.35 + impact * 0.05, 0.35, 0.9), position: pos });
      g.emit('player-splash', { position: pos.clone() });
      vel.y = 0;
    } else if (this.swimming && (!inWaterCell || gh >= -0.9)) {
      this.swimming = false; // reached the shallows — walk out
    }

    // --- input → wish direction (camera-relative)
    const yaw = this.cameraRig.yaw;
    let ix = 0, iz = 0;
    if (inp) {
      if (inp.isDown('KeyW')) iz += 1;
      if (inp.isDown('KeyS')) iz -= 1;
      if (inp.isDown('KeyA')) ix -= 1;
      if (inp.isDown('KeyD')) ix += 1;
    }
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);   // camera forward (horizontal)
    const rx = -Math.cos(yaw), rz = Math.sin(yaw);    // camera right
    let wishX = fx * iz + rx * ix;
    let wishZ = fz * iz + rz * ix;
    const wishLen = Math.hypot(wishX, wishZ);
    const moving = wishLen > 1e-4;
    if (moving) { wishX /= wishLen; wishZ /= wishLen; }

    const sprint = !!inp && (inp.isDown('ShiftLeft') || inp.isDown('ShiftRight'));
    const targetSpeed = this.swimming ? SWIM_SPEED : (sprint ? RUN_SPEED : WALK_SPEED);

    // --- horizontal velocity: snappy on the ground, drifty in air, sluggish in water
    const rate = this.swimming ? 4.5 : (this.onGround ? 14 : 2.8);
    const kv = 1 - Math.exp(-rate * dt);
    vel.x += (wishX * targetSpeed * (moving ? 1 : 0) - vel.x) * kv;
    vel.z += (wishZ * targetSpeed * (moving ? 1 : 0) - vel.z) * kv;

    // --- jump: buffered + coyote time
    if (inp && inp.pressed('Space')) this._jumpBuf = JUMP_BUFFER;
    else this._jumpBuf -= dt;
    this._coyote = this.onGround ? COYOTE : this._coyote - dt;

    if (!this.swimming && this._jumpBuf > 0 && this._coyote > 0) {
      vel.y = JUMP_V;
      this.onGround = false;
      this._coyote = 0;
      this._jumpBuf = 0;
      this._sfx('jump', { volume: 0.3, position: pos });
    } else if (this.swimming && inp && inp.pressed('Space') && gh > -1.6) {
      // little hop to climb out near the shore
      vel.y = 4.6;
      this.swimming = false;
      this.onGround = false;
    }

    // --- integrate
    if (!this.swimming) vel.y += GRAVITY * dt;
    pos.x = clamp(pos.x + vel.x * dt, -WORLD_BOUND, WORLD_BOUND);
    pos.z = clamp(pos.z + vel.z * dt, -WORLD_BOUND, WORLD_BOUND);

    this._collide();
    this._collideVehicles(dt);

    gh = this._ground(pos.x, pos.z);

    if (this.swimming) {
      // bob on the waterline, chest deep
      const targetY = -0.55 + Math.sin(elapsed * 1.6) * 0.05;
      pos.y += (targetY - pos.y) * (1 - Math.exp(-6 * dt));
      vel.y = 0;
      // the sea takes its toll: 2 hp/s
      this._drownAcc += dt * 2;
      if (this._drownAcc >= 1) {
        this._drownAcc -= 1;
        this.takeDamage(1, 'water');
      }
    } else {
      this._drownAcc = 0;
      pos.y += vel.y * dt;
      if (pos.y <= gh) {
        const impact = -vel.y;
        const wasAirborne = !this.onGround;
        pos.y = gh;
        vel.y = 0;
        this.onGround = true;
        if (wasAirborne) this._land(impact);
      } else if (this.onGround) {
        if (pos.y - gh < 0.45) { pos.y = gh; vel.y = 0; }  // stick to slopes/steps
        else this.onGround = false;                         // walked off an edge
      }
    }
    if (pos.y < -60) { this._invulnT = 0; this.takeDamage(1000, 'void'); return; }

    // --- aim state (fired below, after the rig is posed with a fresh muzzle)
    const locked = !!inp && inp.pointerLocked;
    const fireHeld = locked && !this.swimming && inp.mouse.buttons.has(0);
    this._aimT -= dt;
    const aimTarget = !this.swimming && (fireHeld || this._aimT > 0) ? 1 : 0;
    this._aim += (aimTarget - this._aim) * (1 - Math.exp(-10 * dt));
    this.pistol.setCrosshair(locked && !this.swimming);

    // --- heading: face the move direction; face the camera while shooting
    let headingTarget = null;
    if (this._aim > 0.3) headingTarget = Math.atan2(fx, fz);
    else if (moving) headingTarget = Math.atan2(wishX, wishZ);
    const prevHeading = this.heading;
    if (headingTarget !== null) {
      this.heading = wrapPI(this.heading + wrapPI(headingTarget - this.heading) * (1 - Math.exp(-12 * dt)));
    }
    const turnRate = dt > 0 ? wrapPI(this.heading - prevHeading) / dt : 0;
    this._turnSm += (turnRate - this._turnSm) * (1 - Math.exp(-8 * dt));

    // --- pose the rig
    const hSpeed = Math.hypot(vel.x, vel.z);
    this._speed = hSpeed;
    const po = this._poseOpts;
    po.mode = this.swimming ? 'swim' : (!this.onGround ? 'air' : (hSpeed > 0.35 ? 'move' : 'idle'));
    po.speed = hSpeed;
    po.run = clamp((hSpeed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED), 0, 1);
    po.vy = vel.y;
    po.aim = this._aim;
    po.aimPitch = this.cameraRig.pitch;
    po.turn = this._turnSm;
    po.deathT = 0;
    po.t = elapsed;

    const root = this.rig.root;
    root.position.x = pos.x;
    root.position.z = pos.z;
    // soften curb/step snaps while grounded; track exactly when airborne
    const dy = pos.y - root.position.y;
    root.position.y = (this.onGround && Math.abs(dy) < 0.6)
      ? root.position.y + dy * (1 - Math.exp(-30 * dt))
      : pos.y;
    root.rotation.y = this.heading;
    this.rig.update(dt, po);

    // --- fire with the freshly-posed muzzle transform
    if (fireHeld && this.pistol.ready) {
      this.rig.getMuzzleWorld(this._muzzle);
      if (this.pistol.fire(this._muzzle)) {
        this.cameraRig.addKick(0.016);
        this._aimT = 0.55;
      }
    }
    this.pistol.update(dt);

    // --- camera last, with final position
    const co = this._camOpts;
    co.heading = this.heading;
    co.mode = 'foot';
    co.speed = hSpeed;
    co.speedNorm = 0;
    co.sprint = sprint && this.onGround && !this.swimming && hSpeed > 3;
    co.elapsed = elapsed;
    this.cameraRig.update(dt, co);
  }

  _land(impact) {
    if (impact > 2.5) {
      this._sfx('land', {
        volume: clamp(0.15 + impact * 0.045, 0.15, 0.85),
        position: this.position,
      });
      this.cameraRig.addKick(clamp(impact * 0.0012, 0, 0.02));
      this.rig.notifyLand(clamp(impact / 11, 0.3, 1));
    }
    if (impact > FALL_DMG_SPEED) {
      this.takeDamage((impact - FALL_DMG_SPEED) * 7, 'fall');
    }
  }

  // circle-vs-AABB push-out with sliding (two relaxation passes)
  _collide() {
    const city = this.game.city;
    if (!city || !city.queryObstacles) return;
    const pos = this.position;
    for (let iter = 0; iter < 2; iter++) {
      let list = null;
      try { list = city.queryObstacles(pos.x, pos.z, RADIUS + 0.8); } catch (e) { return; }
      if (!list || list.length === 0) return;
      const gh = this._ground(pos.x, pos.z);
      let pushed = false;
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (typeof a.minX !== 'number') continue;
        // skip when standing on/above the obstacle under BOTH height
        // interpretations (relative-to-ground and absolute); small negative
        // margin so being exactly at roof level counts as "above"
        if (typeof a.height === 'number' &&
            pos.y - gh > a.height - 0.1 && pos.y > a.height - 0.1) continue;
        const cx = clamp(pos.x, a.minX, a.maxX);
        const cz = clamp(pos.z, a.minZ, a.maxZ);
        let dx = pos.x - cx;
        let dz = pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= RADIUS * RADIUS) continue;
        if (d2 < 1e-10) {
          // center inside the box — escape via the nearest face
          const dl = pos.x - a.minX, dr = a.maxX - pos.x;
          const db = pos.z - a.minZ, df = a.maxZ - pos.z;
          const m = Math.min(dl, dr, db, df);
          if (m === dl) pos.x = a.minX - RADIUS;
          else if (m === dr) pos.x = a.maxX + RADIUS;
          else if (m === db) pos.z = a.minZ - RADIUS;
          else pos.z = a.maxZ + RADIUS;
        } else {
          const d = Math.sqrt(d2);
          const push = (RADIUS - d) / d;
          pos.x += dx * push;
          pos.z += dz * push;
        }
        pushed = true;
      }
      if (!pushed) return;
    }
  }

  // circle-vs-capsule against every nearby vehicle so cars are solid on foot;
  // a fast one clipping you hurts (with a short debounce)
  _collideVehicles(dt) {
    this._runoverCd -= dt;
    const list = this.game.vehicles && this.game.vehicles.list;
    if (!list || !list.length) return;
    const pos = this.position;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (!v || v === this.inVehicle || !v.position) continue;
      const dx0 = pos.x - v.position.x;
      const dz0 = pos.z - v.position.z;
      if (dx0 * dx0 + dz0 * dz0 > 49) continue;            // 7m broad phase
      if (pos.y > v.position.y + 1.5) continue;            // standing on top is fine
      const bus = v.type === 'bus';
      const moto = v.type === 'moto';
      const halfLen = bus ? 4.6 : moto ? 0.8 : 1.9;
      const rad = (bus ? 1.25 : moto ? 0.45 : 1.0) + RADIUS;
      const hx = Math.sin(v.heading || 0);
      const hz = Math.cos(v.heading || 0);
      const tproj = clamp(dx0 * hx + dz0 * hz, -halfLen, halfLen);
      const cx = v.position.x + hx * tproj;
      const cz = v.position.z + hz * tproj;
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rad * rad || d2 < 1e-10) continue;
      const d = Math.sqrt(d2);
      const push = (rad - d) / d;
      pos.x += dx * push;
      pos.z += dz * push;
      const spd = Math.abs(v.speed || 0);
      if (spd > 9 && this._runoverCd <= 0) {
        this._runoverCd = 0.6;
        this.takeDamage((spd - 9) * 2.2, 'runover');
        this._sfx('punch', { volume: 0.6, position: pos });
      }
    }
  }

  // ------------------------------------------------------------ vehicles
  _updateVehiclePrompt() {
    const hud = this.game.hud;
    if (!hud || !hud.prompt) return;
    let text = null;
    if (!this.dead && !this.inVehicle && !this.swimming) {
      const list = this.game.vehicles && this.game.vehicles.list;
      if (list) {
        for (let i = 0; i < list.length; i++) {
          const v = list[i];
          if (!v || v.dead || v.inWater || v.driver === 'player' || !v.position) continue;
          const dx = v.position.x - this.position.x;
          const dz = v.position.z - this.position.z;
          if (dx * dx + dz * dz < 4.2 * 4.2) {
            text = v.type === 'taxi' ? 'E — entrar no táxi'
              : v.type === 'moto' ? 'E — subir na moto'
              : 'E — entrar no carro';
            break;
          }
        }
      }
    }
    if (text !== this._promptShown) {
      this._promptShown = text;
      try { hud.prompt(text); } catch (e) { /* HUD must never break the player */ }
    }
  }

  _enterVehicle() {
    let v = null;
    try {
      v = this.game.vehicles && this.game.vehicles.tryEnter
        ? this.game.vehicles.tryEnter(this.position)
        : null;
    } catch (e) { console.error('[player] tryEnter failed:', e); }
    if (!v) return;
    this.inVehicle = v;
    this.swimming = false;
    this.velocity.set(0, 0, 0);
    this._aim = 0;
    this._aimT = 0;
    this.rig.setVisible(false);
    this.pistol.setCrosshair(false);
    this._sfx('door_open', { volume: 0.5, position: this.position });
  }

  _exitVehicle() {
    const v = this.inVehicle;
    let spot = null;
    try {
      spot = this.game.vehicles && this.game.vehicles.exitPlayer
        ? this.game.vehicles.exitPlayer()
        : null;
    } catch (e) { console.error('[player] exitPlayer failed:', e); }
    const h = (v && v.heading) || 0;
    const x = spot && Number.isFinite(spot.x) ? spot.x : this.position.x + Math.cos(h) * 2.2;
    const z = spot && Number.isFinite(spot.z) ? spot.z : this.position.z - Math.sin(h) * 2.2;
    this.inVehicle = null;
    this.position.set(x, this._ground(x, z), z);
    this.velocity.set(0, 0, 0);
    this.onGround = true;
    this.swimming = false;
    this.heading = h;
    this.rig.snapNeutral();
    this.rig.setVisible(true);
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.heading;
    this._sfx('door_close', { volume: 0.5, position: this.position });
  }

  _forceExit() {
    // ejected by VehicleSystem (car destroyed etc.) — recover gracefully
    this.inVehicle = null;
    this.velocity.set(0, 0, 0);
    this.onGround = false;
    this.rig.snapNeutral();
    this.rig.setVisible(true);
    this.rig.root.position.copy(this.position);
  }

  // ------------------------------------------------------------ death & rebirth
  _die() {
    if (this.dead) return;
    this.dead = true;
    this._deathT = 0;
    this._respawnT = 4;
    if (this.inVehicle) {
      try { this.game.vehicles && this.game.vehicles.exitPlayer && this.game.vehicles.exitPlayer(); }
      catch (e) { /* ignore */ }
      this.inVehicle = null;
      this.rig.setVisible(true);
      this.rig.root.position.copy(this.position);
    }
    this._aim = 0;
    this.pistol.setCrosshair(false);
    this.game.emit('player-died', {});
  }

  _updateDead(dt, elapsed) {
    const pos = this.position;
    this._deathT = Math.min(1, this._deathT + dt / 0.7);
    const eased = 1 - Math.pow(1 - this._deathT, 3);

    // the body settles: fall to the ground, or float in the sea
    const gh = this._ground(pos.x, pos.z);
    if (this.swimming || gh < -0.9) {
      pos.y += (-0.35 - pos.y) * (1 - Math.exp(-3 * dt));
    } else if (pos.y > gh) {
      this.velocity.y += GRAVITY * dt;
      pos.y = Math.max(gh, pos.y + this.velocity.y * dt);
      if (pos.y === gh) this.velocity.y = 0;
    }

    const po = this._poseOpts;
    po.mode = 'dead';
    po.deathT = eased;
    po.speed = 0; po.run = 0; po.vy = 0; po.aim = 0;
    po.t = elapsed;
    this.rig.root.position.copy(pos);
    this.rig.root.rotation.y = this.heading;
    this.rig.update(dt, po);

    const co = this._camOpts;
    co.heading = this.heading;
    co.mode = 'foot';
    co.speed = 0;
    co.speedNorm = 0;
    co.sprint = false;
    co.elapsed = elapsed;
    this.cameraRig.update(dt, co);
    this.pistol.update(dt);

    this._respawnT -= dt;
    if (this._respawnT <= 0) this._respawn();
  }

  _respawn() {
    const g = this.game;
    const st = g.state;
    const spawn = (g.city && g.city.spawn && g.city.spawn.player) || { x: 0, z: 0, heading: 0 };
    const x = (spawn.x || 0) + 1.5;
    const z = (spawn.z || 0) + 1.5;
    this.position.set(x, this._ground(x, z), z);
    this.velocity.set(0, 0, 0);
    this.heading = spawn.heading || 0;
    this.dead = false;
    this.onGround = true;
    this.swimming = false;
    this._deathT = 0;
    this._drownAcc = 0;
    this._invulnT = 2;

    st.health = st.maxHealth;
    const before = st.money || 0;
    st.money = Math.max(0, before - 100);
    if (st.money !== before) {
      g.emit('money-changed', { amount: st.money, delta: st.money - before });
    }

    this.rig.snapNeutral();
    this.rig.setVisible(true);
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.heading;
    this.cameraRig.yaw = wrapPI(this.heading + PI);
    this.cameraRig.pitch = 0.3;
    this.cameraRig.snapTo();

    g.emit('player-respawned', {});
  }

  // ------------------------------------------------------------ helpers
  _ground(x, z) {
    const city = this.game.city;
    if (!city || !city.getGroundHeight) return 0;
    let g;
    try { g = city.getGroundHeight(x, z); } catch (e) { return 0; }
    return Number.isFinite(g) ? g : 0;
  }

  _sfx(name, opts) {
    const audio = this.game.audio;
    if (!audio || !audio.play) return;
    try { audio.play(name, opts); } catch (e) { /* never let audio kill the frame */ }
  }
}
