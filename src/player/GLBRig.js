// GLBRig — asset-based player character (Quaternius animated woman, CC0).
// Implements the exact CharacterRig API Player.js consumes (root / update /
// setVisible / snapNeutral / notifyLand / getMuzzleWorld / onFootstep /
// onStroke) but drives a skinned GLB through an AnimationMixer instead of
// code-posed bones. Player.js falls back to CharacterRig when assets are
// missing, so this file may assume its model loaded.
import * as THREE from 'three';
import { buildGunGeometry } from './CharacterRig.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const HEIGHT = 1.72;          // meters — world-space character height
const FADE = 0.18;            // s — default crossfade between actions

// clip lookup by name suffix (Quaternius prefixes differ per pack)
function findClip(clips, ...suffixes) {
  for (const s of suffixes) {
    const c = clips.find((k) => k.name === s || k.name.endsWith('|' + s) || k.name.endsWith(s));
    if (c) return c;
  }
  return null;
}

// Rendered height of a skinned character. Box3.setFromObject lies for these
// models (Quaternius armatures carry scale=100 with 1/100 geometry), so
// measure the bone span in world space instead, padded for head/feet flesh.
export function skinnedHeight(model) {
  model.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let minY = Infinity, maxY = -Infinity;
  model.traverse((o) => {
    if (o.isBone) { o.getWorldPosition(v); if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y; }
  });
  if (!(maxY > minY)) {
    const b = new THREE.Box3().setFromObject(model);
    return Math.max(0.01, b.max.y - b.min.y);
  }
  return (maxY - minY) * 1.18;
}

// carioca outfit — repaint the shared-name Quaternius materials
// (verified in-browser: White=top, Orange=legs/pants, Grey=shoes, Brown=eyes)
const OUTFIT = {
  White: 0xffd94d,       // top: canary yellow
  Orange: 0x1f7fd0,      // shorts: ocean blue
  Grey: 0x2c2c2c,        // shoes
  Skin: 0xa5673f,
  Hair_Blond: 0x241a10,
  Hair_Brown: 0x141414,
};

export class GLBRig {
  constructor(assets) {
    this.root = new THREE.Group();
    this.root.name = 'player-rig';
    this.onFootstep = null;
    this.onStroke = null;

    const { root: model, clips } = assets.skinned('char-woman-a');

    // normalize height (bone-span measure — see skinnedHeight); model origin
    // sits at the feet in these packs
    const s = HEIGHT / skinnedHeight(model);
    this.inner = new THREE.Group();
    this.inner.add(model);
    model.scale.setScalar(s);
    model.position.y = 0;
    this.root.add(this.inner);

    this._mats = new Map();
    model.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.castShadow = true;
        o.frustumCulled = false; // skinned bounds lag the pose; player is always near
        const list = Array.isArray(o.material) ? o.material : [o.material];
        list.forEach((m, i) => {
          let mine = this._mats.get(m.name);
          if (!mine) {
            mine = m.clone();
            if (OUTFIT[m.name] !== undefined) mine.color.setHex(OUTFIT[m.name]);
            mine.roughness = 0.82;
            this._mats.set(m.name, mine);
          }
          if (Array.isArray(o.material)) o.material[i] = mine;
          else o.material = mine;
        });
      }
    });

    // pistol prop on the right hand bone
    this.handR = null;
    model.traverse((o) => {
      if (!o.isBone) return;
      const n = o.name.toLowerCase();
      if (!this.handR && (n.includes('hand') || n.includes('wrist') || n.includes('fist')) &&
          (n.endsWith('r') || n.includes('right'))) this.handR = o;
    });
    this.gun = new THREE.Group();
    this._muzzleObj = new THREE.Object3D();
    this._muzzleObj.position.set(0, -0.175, 0);
    this.gun.add(this._muzzleObj);
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x2b2e33, vertexColors: true, roughness: 0.35, metalness: 0.8 });
    const gunMesh = new THREE.Mesh(buildGunGeometry(), gunMat);
    gunMesh.castShadow = true;
    this.gun.add(gunMesh);
    if (this.handR) {
      // hand bones inherit the armature's baked scale — cancel whatever the
      // full chain applies so the gun stays real-world sized
      this.root.updateMatrixWorld(true);
      const ws = new THREE.Vector3();
      this.handR.getWorldScale(ws);
      const inv = 1 / Math.max(1e-6, ws.x);
      this.gun.scale.setScalar(inv);
      // wrist-local space is scaled ×ws too, so offsets are meters × inv
      this.gun.rotation.set(Math.PI / 2, 0, 0);  // muzzle -Y → forward along hand +Z (tuned in-browser)
      this.gun.position.set(0, 0.05 * inv, 0.03 * inv);
      this.handR.add(this.gun);
    } else {
      this.root.add(this.gun);
    }
    this.gun.visible = false;

    // actions
    this.mixer = new THREE.AnimationMixer(model);
    const act = (clip, once) => {
      if (!clip) return null;
      const a = this.mixer.clipAction(clip);
      if (once) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
      return a;
    };
    this.actions = {
      idle: act(findClip(clips, 'Idle')),
      idleGun: act(findClip(clips, 'Idle_Gun_Pointing', 'Idle_Gun')),
      walk: act(findClip(clips, 'Walk')),
      run: act(findClip(clips, 'Run')),
      runShoot: act(findClip(clips, 'Run_Shoot', 'Run')),
      death: act(findClip(clips, 'Death'), true),
    };
    this._current = null;
    this._play('idle');

    this._landT = 0;
    this._landAmt = 0;
    this._stepAcc = 0;
    this._dead = false;
  }

  _play(name, fade = FADE, timeScale = 1) {
    const a = this.actions[name];
    if (!a) return;
    if (this._current === a) { a.timeScale = timeScale; return; }
    if (this._current) this._current.fadeOut(fade);
    a.reset().fadeIn(fade).play();
    a.timeScale = timeScale;
    this._current = a;
    this._currentName = name;
  }

  setVisible(v) { this.root.visible = !!v; }

  snapNeutral() {
    this.mixer.stopAllAction();
    this._current = null;
    this._dead = false;
    this.inner.rotation.set(0, 0, 0);
    this.inner.position.set(0, 0, 0);
    this._play('idle', 0.01);
    this.gun.visible = false;
  }

  notifyLand(amount) {
    this._landAmt = clamp(amount, 0, 1);
    this._landT = 1;
  }

  getMuzzleWorld(target) {
    if (this.gun.visible) this._muzzleObj.getWorldPosition(target);
    else if (this.handR) this.handR.getWorldPosition(target);
    else this.root.getWorldPosition(target);
    return target;
  }

  // o: {mode, speed, run, vy, aim, aimPitch, turn, deathT, t}
  update(dt, o) {
    const aim = o.aim || 0;

    if (o.mode === 'dead') {
      if (!this._dead) { this._dead = true; this._play('death', 0.12); }
      this.gun.visible = false;
      // road/sidewalk meshes sit 0.12–0.26m above getGroundHeight; standing
      // hides that, lying flat doesn't — float the body up onto the surface
      this.inner.position.y += (0.3 - this.inner.position.y) * (1 - Math.exp(-5 * dt));
      this.mixer.update(dt);
      return;
    }
    this._dead = false;

    let tiltX = 0, offY = 0;

    if (o.mode === 'swim') {
      // no swim clip in the pack — slow-motion walk, body prone on the water
      this._play('walk', 0.25, 0.55);
      tiltX = -1.25;   // face-up backstroke float
      offY = 0.42;
      this._stepAcc += dt * 1.1;
      if (this._stepAcc > 1) { this._stepAcc -= 1; if (this.onStroke) this.onStroke(); }
    } else if (o.mode === 'air') {
      // frozen mid-stride + lean with vertical velocity
      this._play('run', 0.12, 0);
      tiltX = clamp(-o.vy * 0.022, -0.25, 0.3);
    } else if (o.mode === 'move') {
      const running = o.speed > 3.4;
      if (aim > 0.4) {
        this._play(running ? 'runShoot' : 'idleGun', 0.12, running ? clamp(o.speed / 5.5, 0.7, 1.5) : 1);
      } else if (running) {
        this._play('run', FADE, clamp(o.speed / 5.5, 0.7, 1.6));
      } else {
        this._play('walk', FADE, clamp(o.speed / 1.9, 0.65, 1.7));
      }
      // footsteps from stride frequency (2 plants per cycle)
      const a = this._current;
      if (a && a.timeScale > 0 && (this._currentName === 'walk' || this._currentName === 'run' || this._currentName === 'runShoot')) {
        const dur = a.getClip().duration / a.timeScale;
        this._stepAcc += (dt / dur) * 2;
        if (this._stepAcc >= 1) {
          this._stepAcc -= 1;
          if (this.onFootstep) this.onFootstep(0.35 + (o.run || 0) * 0.65);
        }
      }
    } else {
      this._play(aim > 0.4 ? 'idleGun' : 'idle', FADE, 1);
      this._stepAcc = 0.4;
    }

    this.gun.visible = aim > 0.15;

    // landing dip envelope
    if (this._landT > 0) {
      this._landT = Math.max(0, this._landT - dt * 3.2);
      const e = Math.sin(this._landT * Math.PI);
      offY -= e * this._landAmt * 0.09;
    }

    // slight run lean + turn lean
    const lean = o.mode === 'move' ? clamp(o.speed * 0.012, 0, 0.09) : 0;
    const k = 1 - Math.exp(-12 * dt);
    this.inner.rotation.x += (tiltX - lean - this.inner.rotation.x) * k;
    this.inner.rotation.z += (clamp(-(o.turn || 0) * 0.03, -0.12, 0.12) - this.inner.rotation.z) * k;
    this.inner.position.y += (offY - this.inner.position.y) * k;

    this.mixer.update(dt);
  }
}
