// One vehicle: contract-shaped state + visual rig (fake suspension, wheels, lights, fire).
// Physics lives in VehicleSystem; this class owns everything you can SEE.
// Rig = 3 merged meshes (body / glass / lights) + wheel meshes (+ taxi sign).
// Head/tail/police-bar states are painted into the lights mesh's vertex colors —
// one draw call for every lamp on the vehicle, updated only when state changes.
import * as THREE from 'three';
import { SPECS } from './specs.js';
import { buildBody } from './bodies.js';
import { wheelGeo, finishTexture } from './meshLib.js';

const LIGHT = {
  headOff: 0x4d4a40, headOn: 0xffefbe,
  tailOff: 0x4a1210, tailOn: 0xb32014, tailBrake: 0xff3b26,
  barRedOff: 0x5a1015, barRedOn: 0xff2436, barBlueOff: 0x101c4a, barBlueOn: 0x2f66ff,
};

// shared across all vehicles (finish texture drives per-part rough/metal in one call)
let WHEEL_MAT = null, GLASS_MAT = null, LIGHTS_MAT = null;
const _lc = new THREE.Color();

export class Vehicle {
  constructor(system, id, type, x, z, heading, variant) {
    const spec = SPECS[type] || SPECS.sedan;
    const build = buildBody(type, variant);
    this.system = system;
    this.id = id;
    this.type = type;
    this.spec = spec;
    this.dims = build.dims;

    // ---- contract fields -------------------------------------------------
    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    this.position = this.group.position; // === group.position (contract)
    this.heading = heading || 0;
    this.speed = 0;
    this.health = 100;
    this.maxSpeed = spec.maxSpeed;
    this.driver = null;
    // steer > 0 = LEFT (heading increases). AI writes here; player mapped by system.
    this.controls = { throttle: 0, steer: 0, brake: 0, handbrake: false };
    this.wheels = [];

    // ---- internals -------------------------------------------------------
    this.velocity = new THREE.Vector3();
    this.steerAngle = 0;
    this.vy = 0;
    this.grounded = true;
    this.slopePitch = 0;
    this.dead = false;      // health 0 — burning wreck
    this.inWater = false;
    this.lightsOn = false;  // manual override (police); night headlights are automatic
    this.bound = spec.bound;
    this.mass = spec.mass;
    this.dragK = (spec.accel * 0.16) / (spec.maxSpeed * spec.maxSpeed);
    this._rollS = 0; this._pitchS = 0;   // smoothed suspension
    this._rollT = 0; this._pitchT = 0;   // targets, written by physics
    this._collCd = 0; this._screechCd = 0; this._hornCd = 0; this._driftCd = 0;
    this._sink = 0;
    this.fire = null;

    // ---- rig -------------------------------------------------------------
    const ftex = finishTexture();
    if (!WHEEL_MAT) {
      WHEEL_MAT = new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 1, metalness: 1, roughnessMap: ftex, metalnessMap: ftex,
      });
    }
    if (!GLASS_MAT) {
      GLASS_MAT = new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.05, metalness: 0,
        transparent: true, opacity: 0.85, depthWrite: false, envMapIntensity: 1.25,
      });
    }
    if (!LIGHTS_MAT) LIGHTS_MAT = new THREE.MeshBasicMaterial({ vertexColors: true });

    this.bodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, metalness: 1, roughnessMap: ftex, metalnessMap: ftex,
    });
    this.bodyMesh = new THREE.Mesh(build.bodyGeo, this.bodyMat);
    this.bodyMesh.castShadow = true;

    // per-vehicle CLONE of the lights geometry — its color attribute is this
    // vehicle's lamp state (head/tail/brake/police bar), painted on change only.
    this._lightsGeo = build.lights.geo.clone();
    this._ranges = build.lights.ranges;
    this._lightsAttr = this._lightsGeo.getAttribute('color');
    this._lightKey = -1; // force initial paint
    const lightsMesh = new THREE.Mesh(this._lightsGeo, LIGHTS_MAT);

    this.bodyGroup = new THREE.Group(); // fake-suspension roll/pitch happens here
    this.bodyGroup.add(this.bodyMesh, lightsMesh);
    if (build.glassGeo) this.bodyGroup.add(new THREE.Mesh(build.glassGeo, GLASS_MAT));

    // moto leans everything (wheels included); cars roll only the body
    this.leanGroup = null;
    let rigRoot = this.group;
    if (type === 'moto') {
      this.leanGroup = new THREE.Group();
      this.group.add(this.leanGroup);
      rigRoot = this.leanGroup;
    }
    rigRoot.add(this.bodyGroup);

    this.wheelPivots = [];
    this.wheelInfo = build.wheels;
    for (const wi of build.wheels) {
      const pivot = new THREE.Group();
      pivot.position.set(wi.x, wi.y, wi.z);
      const mesh = new THREE.Mesh(wheelGeo(wi.r, wi.w), WHEEL_MAT);
      pivot.add(mesh);
      rigRoot.add(pivot);
      this.wheels.push(mesh);
      this.wheelPivots.push({ pivot, mesh, steer: wi.steer, r: wi.r });
    }

    // type extras — taxi roof sign (shared geo/mat, UV logic untouched)
    if (type === 'taxi') {
      const sign = new THREE.Mesh(system.sharedSignGeo, system.sharedSignMat);
      sign.position.set(0, build.extras?.signY ?? 1.5, -0.21);
      this.bodyGroup.add(sign);
    }

    this.group.rotation.y = this.heading;
  }

  // ---- contract methods --------------------------------------------------
  horn() { this.system?.playHorn(this); }

  applyDamage(n) {
    if (this.dead || !(n > 0)) return;
    this.health = Math.max(0, this.health - n);
    this._applyTint();
    // extra event (contract allows additions) — FX can hook smoke to this
    this.system?.game?.emit?.('vehicle-damaged', { vehicle: this, health: this.health, position: this.position });
    if (this.health <= 0) this.system?.destroyVehicle(this);
  }

  setLights(on) {
    this.lightsOn = !!on;
    this._lightKey = -1; // repaint lamp colors next frame (bar off included)
  }

  // ---- visuals -----------------------------------------------------------
  _applyTint() {
    const f = this.dead ? 0.16 : 0.45 + 0.55 * (this.health / 100);
    this.bodyMat.color.setScalar(f);
  }

  _paintRange(range, hex) {
    if (!range) return;
    _lc.set(hex);
    const a = this._lightsAttr;
    for (let i = range[0]; i < range[1]; i++) a.setXYZ(i, _lc.r, _lc.g, _lc.b);
  }

  updateVisuals(dt, elapsed, night) {
    const k = Math.min(1, dt * 7);
    this._rollS += (this._rollT - this._rollS) * k;
    this._pitchS += (this._pitchT - this._pitchS) * k;

    this.group.rotation.y = this.heading;
    this.group.rotation.x = -this.slopePitch;

    if (this.leanGroup) {
      // moto: lean whole bike into the turn
      this.leanGroup.rotation.z = this._rollS;
      this.bodyGroup.rotation.x = this._pitchS;
    } else {
      this.bodyGroup.rotation.z = this._rollS;
      this.bodyGroup.rotation.x = this._pitchS;
    }

    // wheels: spin with travel, front pivots steer
    const spin = (this.speed * dt);
    for (const wp of this.wheelPivots) {
      wp.mesh.rotation.x += spin / wp.r;
      if (wp.steer) wp.pivot.rotation.y = this.steerAngle * 0.9;
    }

    // engine idle vibration — makes running vehicles feel alive
    if (this.driver !== null && !this.dead) {
      this.bodyGroup.position.y = Math.sin(elapsed * 33 + this.id * 1.7) * 0.007;
    } else {
      this.bodyGroup.position.y = 0;
    }

    // lights — vertex-color painted, only on state change
    const c = this.controls;
    const braking = !this.dead && (c.brake > 0.15 || c.handbrake || (c.throttle < -0.1 && this.speed > 0.6));
    const headsOn = !this.dead && (this.lightsOn || (night && this.driver !== null));
    let barPhase = 0; // 0 off, 1 red, 2 blue
    if (this._ranges.barRed && this.lightsOn && !this.dead) {
      barPhase = Math.floor(elapsed * 7) % 2 === 0 ? 1 : 2;
    }
    const key = (headsOn ? 1 : 0) | (braking ? 2 : 0) | (barPhase << 2);
    if (key !== this._lightKey) {
      this._lightKey = key;
      this._paintRange(this._ranges.head, headsOn ? LIGHT.headOn : LIGHT.headOff);
      this._paintRange(this._ranges.tail, braking ? LIGHT.tailBrake : (headsOn ? LIGHT.tailOn : LIGHT.tailOff));
      this._paintRange(this._ranges.barRed, barPhase === 1 ? LIGHT.barRedOn : LIGHT.barRedOff);
      this._paintRange(this._ranges.barBlue, barPhase === 2 ? LIGHT.barBlueOn : LIGHT.barBlueOff);
      this._lightsAttr.needsUpdate = true;
    }

    if (this.fire) {
      const f = this.fire;
      const s = 1 + 0.28 * Math.sin(elapsed * 31 + this.id * 2.7) + 0.14 * Math.sin(elapsed * 53);
      f.outer.scale.set(s, 1.15 + 0.35 * Math.sin(elapsed * 24 + this.id), s);
      f.inner.scale.setScalar(0.8 + 0.25 * Math.sin(elapsed * 41 + this.id * 1.3));
      f.light.intensity = 12 + 6 * Math.sin(elapsed * 27 + this.id);
    }
  }

  igniteFire() {
    if (this.fire) return;
    const y = this.dims.roofY * 0.55;
    const outer = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 1.5, 6),
      new THREE.MeshBasicMaterial({ color: 0xff5a12, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    outer.position.set(0, y + 0.7, this.type === 'bus' ? -3 : 0.6);
    const inner = new THREE.Mesh(
      new THREE.ConeGeometry(0.3, 0.9, 5),
      new THREE.MeshBasicMaterial({ color: 0xffc63a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    inner.position.copy(outer.position);
    const light = new THREE.PointLight(0xff7a20, 10, 14);
    light.position.set(0, y + 1, 0);
    this.group.add(outer, inner, light);
    this.fire = { outer, inner, light };
  }

  dispose() {
    this.bodyMat.dispose();
    this._lightsGeo.dispose(); // per-vehicle clone; all other geo/materials are shared
    if (this.fire) {
      this.fire.outer.geometry.dispose(); this.fire.outer.material.dispose();
      this.fire.inner.geometry.dispose(); this.fire.inner.material.dispose();
    }
  }
}
