// CharacterRig — procedural articulated carioca beach dude.
// Bright shorts, canary regata, havaianas, sunglasses, gold chain.
// All animation is code-driven pose targets + critically-damped easing,
// so every transition (idle→run→jump→swim→death) blends without pops.
import * as THREE from 'three';

const PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapPI = (a) => {
  a = (a + PI) % (PI * 2);
  if (a < 0) a += PI * 2;
  return a - PI;
};

const HIP_Y = 0.86;

export class CharacterRig {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'player-rig';
    this.onFootstep = null; // fn(strength 0..1) — called on each foot plant
    this.onStroke = null;   // fn() — called on each swim arm cycle

    this.phase = 0;       // stride phase (2π = 2 steps)
    this.swimPhase = 0;
    this._stepSign = 1;
    this._strokeSign = 1;
    this._landT = 0;      // landing knee-dip envelope
    this._landAmt = 0;

    this._build();

    // pose target scratch (reset + mutated every frame, zero alloc)
    this._T = {
      pelvisY: HIP_Y, pelvisX: 0, pelvisRX: 0, pelvisRZ: 0,
      spineRX: 0, spineRY: 0, spineRZ: 0,
      headRX: 0, headRY: 0, headRZ: 0,
      tiltRX: 0, tiltRZ: 0,
      thighLX: 0, thighLZ: 0.045, thighRX: 0, thighRZ: -0.045,
      shinLX: 0.07, shinRX: 0.07, footLX: 0, footRX: 0,
      upLX: 0, upLZ: 0.09, upRX: 0, upRZ: -0.09,
      foreLX: -0.16, foreRX: -0.16,
      k: 0.2,
    };
  }

  _mat(color, rough = 0.85, metal = 0) {
    return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  }

  _limb(radius, len, mat) {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(radius, len, 4, 10), mat);
    m.position.y = -(len / 2) - radius * 0.25;
    g.add(m);
    return g;
  }

  _build() {
    const skin = this._mat(0xc9865a, 0.62);
    const shirt = this._mat(0xffcf33, 0.92);     // canary regata
    const shorts = this._mat(0x1565e0, 0.88);    // vivid blue
    const hairMat = this._mat(0x221610, 0.95);
    const dark = this._mat(0x14161a, 0.45);
    const sole = this._mat(0xf5f2e8, 0.95);
    const strap = this._mat(0xd8342c, 0.8);      // havaianas red strap
    const gold = this._mat(0xe8c14d, 0.32, 0.85);

    // --- core chain: root → tilt (swim/death pitch) → pelvis → spine → head
    this.tilt = new THREE.Group();
    this.root.add(this.tilt);

    this.pelvis = new THREE.Group();
    this.pelvis.position.y = HIP_Y;
    this.tilt.add(this.pelvis);

    const pelvisMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.1, 4, 12), shorts);
    pelvisMesh.scale.set(1.25, 0.8, 0.9);
    pelvisMesh.position.y = 0.02;
    this.pelvis.add(pelvisMesh);

    this.spine = new THREE.Group();
    this.spine.position.y = 0.13;
    this.pelvis.add(this.spine);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.28, 4, 14), shirt);
    torso.scale.set(1.28, 1, 0.72);
    torso.position.y = 0.2;
    this.spine.add(torso);

    // sun-kissed chest above the regata neckline
    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 8), skin);
    chest.scale.set(1.12, 0.5, 0.68);
    chest.position.set(0, 0.385, 0.012);
    this.spine.add(chest);

    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.008, 6, 18), gold);
    chain.position.set(0, 0.36, 0.07);
    chain.rotation.x = 1.32;
    this.spine.add(chain);

    // --- head
    this.head = new THREE.Group();
    this.head.position.y = 0.47;
    this.spine.add(this.head);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.052, 0.1, 8), skin);
    neck.position.y = 0.01;
    this.head.add(neck);

    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.112, 14, 12), skin);
    skull.scale.set(0.92, 1.08, 0.98);
    skull.position.y = 0.105;
    this.head.add(skull);

    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), hairMat);
    hair.scale.set(0.94, 0.9, 0.98);
    hair.position.set(0, 0.15, -0.024);
    this.head.add(hair);

    const glasses = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.04, 0.036), dark);
    glasses.position.set(0, 0.115, 0.096);
    this.head.add(glasses);
    const templeL = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.11), dark);
    templeL.position.set(0.082, 0.115, 0.042);
    this.head.add(templeL);
    const templeR = templeL.clone();
    templeR.position.x = -0.082;
    this.head.add(templeR);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.032, 0.022), skin);
    nose.position.set(0, 0.08, 0.106);
    this.head.add(nose);

    // --- arms (side: +1 = character's left = +X when facing +Z)
    this.armL = this._armChain(skin, dark, +1);
    this.armR = this._armChain(skin, dark, -1);

    // pistol lives on the right forearm, hidden until aiming
    this.gun = new THREE.Group();
    this.gun.position.set(0, -0.29, 0.012);
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.16, 0.045), dark);
    slide.position.y = -0.06;
    this.gun.add(slide);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.055, 0.08), dark);
    grip.position.set(0, 0.005, 0.035);
    grip.rotation.x = 0.3;
    this.gun.add(grip);
    this._muzzleObj = new THREE.Object3D();
    this._muzzleObj.position.set(0, -0.15, 0);
    this.gun.add(this._muzzleObj);
    this.gun.visible = false;
    this.armR.fore.add(this.gun);

    // --- legs
    this.legL = this._legChain(skin, shorts, sole, strap, +1);
    this.legR = this._legChain(skin, shorts, sole, strap, -1);

    this.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }

  _armChain(skin, dark, side) {
    const upper = this._limb(0.052, 0.2, skin);
    upper.position.set(0.225 * side, 0.375, 0);
    this.spine.add(upper);
    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), skin);
    upper.add(deltoid);
    const fore = this._limb(0.045, 0.19, skin);
    fore.position.y = -0.3;
    upper.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 6), skin);
    hand.position.y = -0.29;
    fore.add(hand);
    return { upper, fore, hand };
  }

  _legChain(skin, shorts, sole, strap, side) {
    const thigh = this._limb(0.072, 0.26, skin);
    thigh.position.set(0.093 * side, -0.02, 0);
    this.pelvis.add(thigh);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.089, 0.082, 0.18, 10), shorts);
    cuff.position.y = -0.1;
    thigh.add(cuff);
    const shin = this._limb(0.056, 0.24, skin);
    shin.position.y = -0.4;
    thigh.add(shin);
    const foot = new THREE.Group();
    foot.position.set(0, -0.4, 0.015);
    shin.add(foot);
    const soleM = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.024, 0.235), sole);
    soleM.position.set(0, -0.028, 0.045);
    foot.add(soleM);
    const footM = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.045, 0.185), skin);
    footM.position.set(0, 0.006, 0.035);
    foot.add(footM);
    const strapM = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.016, 0.05), strap);
    strapM.position.set(0, -0.004, 0.105);
    strapM.rotation.x = -0.25;
    foot.add(strapM);
    return { thigh, shin, foot };
  }

  setVisible(v) { this.root.visible = !!v; }

  // hard reset of all joints (respawn / vehicle exit)
  snapNeutral() {
    this.phase = 0;
    this.swimPhase = 0;
    this.tilt.rotation.set(0, 0, 0);
    this.pelvis.rotation.set(0, 0, 0);
    this.pelvis.position.set(0, HIP_Y, 0);
    this.spine.rotation.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
    for (const l of [this.legL, this.legR]) {
      l.thigh.rotation.set(0, 0, 0);
      l.shin.rotation.set(0, 0, 0);
      l.foot.rotation.set(0, 0, 0);
    }
    for (const a of [this.armL, this.armR]) {
      a.upper.rotation.set(0, 0, 0);
      a.fore.rotation.set(0, 0, 0);
    }
    this.gun.visible = false;
  }

  // called by Player on touchdown — knees compress, then recover
  notifyLand(amount) {
    this._landAmt = clamp(amount, 0, 1);
    this._landT = 1;
  }

  getMuzzleWorld(target) {
    if (this.gun.visible) this._muzzleObj.getWorldPosition(target);
    else this.armR.hand.getWorldPosition(target);
    return target;
  }

  // o: {mode, speed, run, vy, aim, aimPitch, deathT, t}
  update(dt, o) {
    const T = this._T;
    const t = o.t || 0;

    // --- reset targets to a relaxed neutral
    T.pelvisY = HIP_Y; T.pelvisX = 0; T.pelvisRX = 0; T.pelvisRZ = 0;
    T.spineRX = 0; T.spineRY = 0; T.spineRZ = 0;
    T.headRX = 0; T.headRY = 0; T.headRZ = 0;
    T.tiltRX = 0; T.tiltRZ = 0;
    T.thighLX = 0; T.thighLZ = 0.045; T.thighRX = 0; T.thighRZ = -0.045;
    T.shinLX = 0.07; T.shinRX = 0.07; T.footLX = 0; T.footRX = 0;
    T.upLX = 0; T.upLZ = 0.09; T.upRX = 0; T.upRZ = -0.09;
    T.foreLX = -0.16; T.foreRX = -0.16;
    T.k = 1 - Math.exp(-14 * dt);

    switch (o.mode) {
      case 'move': this._poseMove(dt, o, T); break;
      case 'air': this._poseAir(dt, o, T); break;
      case 'swim': this._poseSwim(dt, o, T); break;
      case 'dead': this._poseDead(dt, o, T); break;
      default: this._poseIdle(t, T, dt); break;
    }

    // --- breathing rides on top of everything alive
    if (o.mode !== 'dead') {
      const br = Math.sin(t * 1.9) * 0.011;
      T.spineRX += br;
    }

    // --- landing compression: knees soak the impact, body recovers
    if (this._landT > 0 && (o.mode === 'move' || o.mode === 'idle')) {
      const env = this._landT * this._landAmt;
      this._landT = Math.max(0, this._landT - dt / 0.26);
      T.pelvisY -= env * 0.15;
      T.thighLX -= env * 0.4;
      T.thighRX -= env * 0.45;
      T.shinLX += env * 0.75;
      T.shinRX += env * 0.8;
      T.spineRX += env * 0.28;
      T.upLZ += env * 0.3;
      T.upRZ -= env * 0.3;
    } else if (o.mode !== 'move' && o.mode !== 'idle') {
      this._landT = 0;
    }

    // --- lean into turns while moving
    if (o.mode === 'move' && o.turn) {
      const lean = clamp(o.turn, -3.5, 3.5) * (0.028 + (o.run || 0) * 0.05);
      T.spineRZ -= lean;
      T.tiltRZ -= lean * 0.35;
    }

    // --- aim overlay: right arm tracks the camera pitch
    const aim = o.aim || 0;
    if (aim > 0.02 && o.mode !== 'swim' && o.mode !== 'dead') {
      // drawing a gun is never lazy, even from a lazy idle
      T.k = Math.max(T.k, 1 - Math.exp(-14 * dt));
      const armX = -PI / 2 + (o.aimPitch || 0);
      T.upRX = T.upRX * (1 - aim) + armX * aim;
      T.upRZ = T.upRZ * (1 - aim) + (-0.05) * aim;
      T.foreRX = T.foreRX * (1 - aim) + (-0.06) * aim;
      // support hand comes up halfway
      T.upLX = T.upLX * (1 - aim) + (-0.55) * aim;
      T.foreLX = T.foreLX * (1 - aim) + (-1.0) * aim;
      T.upLZ = T.upLZ * (1 - aim) + 0.28 * aim;
      T.spineRY = T.spineRY * (1 - aim) + (-0.18) * aim;
      this.gun.visible = aim > 0.15;
    } else {
      this.gun.visible = false;
    }

    this._apply(T);
  }

  _poseIdle(t, T, dt) {
    T.k = 1 - Math.exp(-6 * dt);
    const sway = Math.sin(t * 0.42);
    T.pelvisX = sway * 0.016;
    T.pelvisRZ = sway * 0.032;
    T.pelvisY = HIP_Y + Math.sin(t * 1.9) * 0.004;
    T.spineRZ = -sway * 0.025;
    // lazy look-around, beach-watching
    T.headRY = Math.sin(t * 0.31) * Math.sin(t * 0.13) * 0.6;
    T.headRX = 0.03 + Math.sin(t * 0.23) * 0.045;
    T.upLZ = 0.1 + Math.sin(t * 0.8) * 0.02;
    T.upRZ = -0.1 - Math.sin(t * 0.8 + 1.3) * 0.02;
    T.upLX = Math.sin(t * 0.9 + 1.0) * 0.03;
    T.upRX = Math.sin(t * 0.9) * 0.03;
    // weight on one leg
    T.thighLX = -0.03 + sway * 0.02;
    T.thighRX = -0.03 - sway * 0.02;
  }

  _poseMove(dt, o, T) {
    const run = o.run;
    const spd = o.speed;
    const strideLen = 0.72 + run * 0.85;
    this.phase += dt * (spd / strideLen) * PI;
    const p = this.phase;
    const s = Math.sin(p);
    const s2 = Math.sin(p * 2);

    // footstep on each foot plant (sin zero-crossing)
    const sign = s >= 0 ? 1 : -1;
    if (sign !== this._stepSign) {
      this._stepSign = sign;
      if (this.onFootstep) this.onFootstep(0.35 + run * 0.65);
    }

    const legAmp = 0.5 + run * 0.48;
    const armAmp = 0.42 + run * 0.42;
    const kneeAmp = 0.55 + run * 0.8;

    T.thighRX = -s * legAmp;
    T.thighLX = s * legAmp;
    T.shinRX = 0.12 + Math.max(0, Math.sin(p + 1.15)) * kneeAmp;
    T.shinLX = 0.12 + Math.max(0, Math.sin(p + PI + 1.15)) * kneeAmp;
    T.footRX = -(T.thighRX + T.shinRX) * 0.32;
    T.footLX = -(T.thighLX + T.shinLX) * 0.32;

    // counter-swing arms, elbows tuck at a run
    T.upRX = s * armAmp;
    T.upLX = -s * armAmp;
    T.upLZ = 0.09 + run * 0.08;
    T.upRZ = -0.09 - run * 0.08;
    T.foreRX = -(0.22 + run * 0.95 + Math.max(0, -s) * 0.3);
    T.foreLX = -(0.22 + run * 0.95 + Math.max(0, s) * 0.3);

    // torso: forward lean, vertical bob, hip roll, counter-twist
    T.spineRX = 0.055 + run * 0.24;
    T.spineRY = -s * (0.06 + run * 0.07);
    T.spineRZ = s * 0.03;
    T.pelvisY = HIP_Y - run * 0.03 + s2 * (0.018 + run * 0.038);
    T.pelvisRZ = -s * (0.045 + run * 0.028);
    T.headRX = -(T.spineRX) * 0.65; // keep the gaze level
    T.headRY = s * 0.035;
    T.k = 1 - Math.exp(-15 * dt);
  }

  _poseAir(dt, o, T) {
    // rise=1 → jump tuck; rise=0 → falling spread
    const rise = clamp(((o.vy || 0) + 9) / 17, 0, 1);
    T.thighLX = -0.45 - rise * 0.5;
    T.thighRX = -0.2 - rise * 0.85;
    T.shinLX = 0.5 + rise * 0.95;
    T.shinRX = 0.75 + rise * 0.85;
    T.footLX = 0.25; T.footRX = 0.3;
    T.upLZ = 0.32 + (1 - rise) * 0.6;
    T.upRZ = -0.32 - (1 - rise) * 0.6;
    T.upLX = -0.2 - rise * 0.4;
    T.upRX = -0.28 - rise * 0.3;
    T.foreLX = -0.45; T.foreRX = -0.5;
    T.spineRX = 0.12 + rise * 0.2;
    T.headRX = -0.12;
    T.k = 1 - Math.exp(-10 * dt);
  }

  _poseSwim(dt, o, T) {
    const mv = clamp(o.speed / 1.2, 0, 1);
    this.swimPhase += dt * (2.4 + o.speed * 1.6);
    const q = this.swimPhase;

    T.tiltRX = 0.5 + mv * 0.72;         // near-horizontal at full paddle
    T.tiltRZ = Math.sin(q) * 0.13 * mv; // body roll with the stroke
    T.pelvisY = HIP_Y - 0.05;
    T.headRX = -T.tiltRX * 0.78;        // face out of the water
    T.headRY = Math.sin(q) * 0.12 * mv;

    if (mv > 0.35) {
      // freestyle crawl: continuous windmill, half-cycle offset
      T.upRX = -q;
      T.upLX = -q + PI;
      T.upRZ = -0.25; T.upLZ = 0.25;
      T.foreRX = -0.35; T.foreLX = -0.35;
      const strokeSign = Math.sin(q) >= 0 ? 1 : -1;
      if (strokeSign !== this._strokeSign) {
        this._strokeSign = strokeSign;
        if (this.onStroke) this.onStroke();
      }
      // flutter kick
      T.thighRX = Math.sin(q * 2.6) * 0.32 - 0.12;
      T.thighLX = -Math.sin(q * 2.6) * 0.32 - 0.12;
      T.shinRX = 0.28; T.shinLX = 0.28;
    } else {
      // treading water
      T.upRX = -0.5 + Math.sin(q * 1.4) * 0.25;
      T.upLX = -0.5 - Math.sin(q * 1.4) * 0.25;
      T.upRZ = -0.75; T.upLZ = 0.75;
      T.foreRX = -0.7; T.foreLX = -0.7;
      T.thighRX = -0.35 + Math.sin(q * 1.8) * 0.28;
      T.thighLX = -0.35 - Math.sin(q * 1.8) * 0.28;
      T.shinRX = 0.6; T.shinLX = 0.6;
    }
    T.k = 1 - Math.exp(-8 * dt);
  }

  _poseDead(dt, o, T) {
    const d = o.deathT || 0;
    // crumple: knees buckle, then the body timbers forward around the feet
    T.tiltRX = d * 1.5;
    T.tiltRZ = d * 0.3;
    T.pelvisY = HIP_Y - d * 0.3;
    T.thighLX = -0.4 * d; T.thighRX = -0.12 * d;
    T.shinLX = 0.55 * d; T.shinRX = 0.25 * d;
    T.upLZ = 0.95 * d; T.upRZ = -1.35 * d;
    T.upLX = -0.4 * d; T.upRX = 0.5 * d;
    T.foreLX = -0.3 * d; T.foreRX = -0.15 * d;
    T.headRZ = 0.55 * d; T.headRX = -0.3 * d;
    T.spineRX = 0.25 * d; T.spineRY = 0.3 * d;
    T.k = 1 - Math.exp(-7 * dt);
  }

  // ease every joint toward its target along the shortest angular path
  _apply(T) {
    const k = T.k;
    const p = this.pelvis;
    p.position.y += (T.pelvisY - p.position.y) * k;
    p.position.x += (T.pelvisX - p.position.x) * k;
    this._er(p.rotation, T.pelvisRX, 0, T.pelvisRZ, k);
    this._er(this.spine.rotation, T.spineRX, T.spineRY, T.spineRZ, k);
    this._er(this.head.rotation, T.headRX, T.headRY, T.headRZ, k);
    this._er(this.tilt.rotation, T.tiltRX, 0, T.tiltRZ, k);
    this._er(this.legL.thigh.rotation, T.thighLX, 0, T.thighLZ, k);
    this._er(this.legR.thigh.rotation, T.thighRX, 0, T.thighRZ, k);
    this._er(this.legL.shin.rotation, T.shinLX, 0, 0, k);
    this._er(this.legR.shin.rotation, T.shinRX, 0, 0, k);
    this._er(this.legL.foot.rotation, T.footLX, 0, 0, k);
    this._er(this.legR.foot.rotation, T.footRX, 0, 0, k);
    this._er(this.armL.upper.rotation, T.upLX, 0, T.upLZ, k);
    this._er(this.armR.upper.rotation, T.upRX, 0, T.upRZ, k);
    this._er(this.armL.fore.rotation, T.foreLX, 0, 0, k);
    this._er(this.armR.fore.rotation, T.foreRX, 0, 0, k);
  }

  _er(rot, x, y, z, k) {
    rot.x += wrapPI(x - rot.x) * k;
    rot.y += wrapPI(y - rot.y) * k;
    rot.z += wrapPI(z - rot.z) * k;
  }
}
