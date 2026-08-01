// PedVisualsGLB — asset-based pedestrian visuals (Quaternius characters, CC0).
// PedCrowd keeps ALL simulation (states, waypoints, panic, raycast); this class
// only renders: one skinned clone + AnimationMixer per live ped, pooled and
// recycled by variant. Outfit colors from pedBodies palettes are painted onto
// cloned materials, so the crowd stays unmistakably carioca.
import * as THREE from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const HEIGHT = 1.7;   // meters at ped.scale = 1

// Which asset each variant uses and how outfit colors map onto material names.
// slots: top / bottom / skin / hair (THREE.Color from pedBodies palettes).
const VARIANTS = [
  { key: 'char-man-a', map: { Shirt: 'top', Shirt2: 'top', Pants: 'bottom', Skin: 'skin', Hair: 'hair', Hair2: 'hair', Socks: null, Shoes: null, Eyes: null } },
  { key: 'char-man-b', map: { Shirt: 'top', Pants: 'bottom', Skin: 'skin', Hair: 'hair', Socks: null, Eyes: null } },
  { key: 'char-man-long', map: { Shirt: 'top', Pants: 'bottom', Skin: 'skin', Hair: 'hair', Details: 'bottom', TieTexture: null, Eyes: null } },
  { key: 'char-woman-a', map: { White: 'top', Orange: 'bottom', Grey: null, Brown: null, Skin: 'skin', Hair_Blond: 'hair', Hair_Brown: 'hair' } },
  { key: 'char-woman-b', map: { Red: 'top', LimeGreen: 'bottom', Gold: null, Brown: null, Skin: 'skin' } },
  { key: 'char-woman-c', map: {} }, // textured — used as-is
];
const COP_VARIANT = { key: 'char-man-suit', map: { Shirt: 'top', Pants: 'bottom', Skin: 'skin', Hair: 'hair', Eyes: null } };

function findClip(clips, ...suffixes) {
  for (const s of suffixes) {
    const c = clips.find((k) => k.name === s || k.name.endsWith('|' + s) || k.name.endsWith(s));
    if (c) return c;
  }
  return null;
}

// Rendered height via bone world-span — Box3.setFromObject lies for these
// models (armature scale 100 vs 1/100 geometry). Same logic as player/GLBRig.
function skinnedHeight(model) {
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

export class PedVisualsGLB {
  // available === false ⇒ caller must keep the procedural instanced path
  static available(assets) {
    return !!(assets && assets.has && assets.has('char-man-a') && assets.has('char-woman-a'));
  }

  constructor(game, maxPeds) {
    this.game = game;
    this.assets = game.assets;
    this.maxPeds = maxPeds;
    this._bySlot = new Array(maxPeds).fill(null); // slot → rig
    this._spare = new Map();  // variantKey → rig[]
    this._total = 0;
  }

  // ---- rig pool ----------------------------------------------------------
  _makeRig(variant) {
    const skinned = this.assets.skinned(variant.key);
    if (!skinned) return null;
    const { root: model, clips } = skinned;

    const norm = HEIGHT / skinnedHeight(model);

    const group = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(model);
    model.scale.setScalar(norm);
    model.position.y = 0;
    group.add(inner);

    // per-rig materials so each ped can wear its own colors
    const mats = {}; // name → material
    model.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.castShadow = true;
        o.frustumCulled = false; // skinned bounds lag poses; despawn culls at 150m anyway
        const list = Array.isArray(o.material) ? o.material : [o.material];
        list.forEach((m, i) => {
          let mine = mats[m.name];
          if (!mine) {
            mine = m.clone();
            mine.roughness = 0.86;
            mats[m.name] = mine;
          }
          if (Array.isArray(o.material)) o.material[i] = mine;
          else o.material = mine;
        });
      }
    });

    const mixer = new THREE.AnimationMixer(model);
    const act = (clip, once) => {
      if (!clip) return null;
      const a = mixer.clipAction(clip);
      if (once) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
      return a;
    };
    const rig = {
      variant, group, inner, mixer, mats,
      baseColors: null, // saved on first paint
      actions: {
        idle: act(findClip(clips, 'Idle', 'Idle_Neutral')),
        walk: act(findClip(clips, 'Walk', 'Walking')),
        run: act(findClip(clips, 'Run', 'Running')),
        death: act(findClip(clips, 'Death'), true),
      },
      current: null,
      currentName: '',
      dead: false,
    };
    this.game.scene.add(group);
    group.visible = false;
    this._total++;
    return rig;
  }

  _acquireRig(variant) {
    const spare = this._spare.get(variant.key);
    if (spare && spare.length) return spare.pop();
    return this._makeRig(variant);
  }

  _releaseRig(rig) {
    rig.group.visible = false;
    rig.mixer.stopAllAction();
    rig.current = null;
    rig.dead = false;
    let spare = this._spare.get(rig.variant.key);
    if (!spare) { spare = []; this._spare.set(rig.variant.key, spare); }
    spare.push(rig);
  }

  // ---- PedCrowd hooks ----------------------------------------------------
  assign(ped) {
    this.release(ped.slot);
    const variant = ped.role === 'cop'
      ? COP_VARIANT
      : VARIANTS[(Math.random() * VARIANTS.length) | 0];
    const rig = this._acquireRig(variant);
    if (!rig) return;
    this._bySlot[ped.slot] = rig;

    // paint the outfit
    const o = ped.outfit;
    for (const [matName, slot] of Object.entries(rig.variant.map)) {
      const m = rig.mats[matName];
      if (!m || !slot) continue;
      const c = slot === 'top' ? o.top : slot === 'bottom' ? o.bottom : slot === 'skin' ? o.skin : o.hair;
      if (c) m.color.copy(c);
    }

    rig.group.visible = true;
    rig.group.position.copy(ped.pos);
    rig.group.rotation.set(0, ped.heading, 0);
    rig.group.scale.set(ped.scale * ped.wide, ped.scale, ped.scale * ped.wide);
    rig.inner.rotation.set(0, 0, 0);
    rig.inner.position.set(0, 0, 0);
    rig.dead = false;
    this._playOn(rig, 'idle', 0.01, 1);
    // desync crowd cycles
    if (rig.current) rig.current.time = Math.random() * rig.current.getClip().duration;
  }

  release(slot) {
    const rig = this._bySlot[slot];
    if (!rig) return;
    this._bySlot[slot] = null;
    this._releaseRig(rig);
  }

  _playOn(rig, name, fade, timeScale) {
    const a = rig.actions[name];
    if (!a) return;
    if (rig.current === a) { a.timeScale = timeScale; return; }
    if (rig.current) rig.current.fadeOut(fade);
    a.reset().fadeIn(fade).play();
    a.timeScale = timeScale;
    rig.current = a;
    rig.currentName = name;
  }

  writeLive(p, dt, elapsed) {
    const rig = this._bySlot[p.slot];
    if (!rig) return;
    rig.group.position.copy(p.pos);
    rig.group.rotation.y = p.heading;

    if (p.speed > 3.0) this._playOn(rig, 'run', 0.15, clamp(p.speed / 4.4, 0.8, 1.5));
    else if (p.speed > 0.12) this._playOn(rig, 'walk', 0.22, clamp(p.speed / 1.35, 0.6, 1.6));
    else this._playOn(rig, 'idle', 0.28, 0.9 + (p.seed % 0.2));

    rig.mixer.update(dt);
  }

  writeDead(p, dt) {
    const rig = this._bySlot[p.slot];
    if (!rig) return;
    if (!rig.dead) {
      rig.dead = true;
      this._playOn(rig, 'death', 0.08, 1.15);
      rig.group.rotation.y = p.deathYaw;
    }
    // lift onto the visual surface (meshes float above getGroundHeight),
    // then sink + shrink out, mirroring the procedural timing (release at 3.2s)
    const lift = Math.min(0.25, p.deadT * 0.6);
    const sink = Math.max(0, p.deadT - 1.6) / 1.6;
    rig.group.position.set(p.pos.x, p.pos.y + lift - sink * 0.9, p.pos.z);
    const shrink = Math.max(0.01, 1 - Math.max(0, p.deadT - 2.4) * 1.1);
    rig.group.scale.set(p.scale * p.wide * shrink, p.scale * shrink, p.scale * p.wide * shrink);
    rig.mixer.update(dt);
  }
}
