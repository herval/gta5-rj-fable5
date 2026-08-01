import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from '../../vendor/jsm/loaders/RGBELoader.js';
import { clone as skeletonClone } from '../../vendor/jsm/utils/SkeletonUtils.js';

// Every file the game loads up-front. Models/textures land in Maps keyed by
// these names; a failed download logs once and leaves the key absent so
// callers can fall back to procedural geometry.
const MODELS = {
  // NOTE: no vehicle GLBs — the procedural cars match the world's scale and
  // read better than the toy-proportioned kit models (see task notes).
  // characters (Quaternius — skinned, animated)
  'char-man-a': 'assets/models/characters/man-a.glb',
  'char-man-b': 'assets/models/characters/man-b.glb',
  'char-man-suit': 'assets/models/characters/man-suit.glb',
  'char-man-long': 'assets/models/characters/man-longsleeve.glb',
  'char-woman-a': 'assets/models/characters/woman-a.glb',
  'char-woman-b': 'assets/models/characters/woman-b.glb',
  'char-woman-c': 'assets/models/characters/woman-c.glb',
  // nature (Kenney Nature Kit)
  'palm': 'assets/models/nature/tree_palm.glb',
  'palm-tall': 'assets/models/nature/tree_palmTall.glb',
  'palm-bend': 'assets/models/nature/tree_palmBend.glb',
  'palm-detail-tall': 'assets/models/nature/tree_palmDetailedTall.glb',
  'palm-detail-short': 'assets/models/nature/tree_palmDetailedShort.glb',
  'bush': 'assets/models/nature/plant_bush.glb',
  'bush-large': 'assets/models/nature/plant_bushLarge.glb',
  'flower-red': 'assets/models/nature/flower_redA.glb',
  'flower-yellow': 'assets/models/nature/flower_yellowA.glb',
  'flower-purple': 'assets/models/nature/flower_purpleA.glb',
  'grass-tuft': 'assets/models/nature/grass_large.glb',
  'rock-a': 'assets/models/nature/rock_largeA.glb',
  'rock-b': 'assets/models/nature/rock_largeB.glb',
  'stone-a': 'assets/models/nature/stone_largeA.glb',
  // street & beach props
  'street-light': 'assets/models/props/street-light.glb',
  'traffic-light': 'assets/models/props/traffic-light.glb',
  'beach-chair': 'assets/models/props/beach-chair.glb',
};

// [path, isColor] — color maps get SRGB, data maps stay linear.
const TEXTURES = {
  'asphalt': ['assets/textures/Asphalt025C_Color.jpg', true],
  'asphalt-n': ['assets/textures/Asphalt025C_NormalGL.jpg', false],
  'asphalt-r': ['assets/textures/Asphalt025C_Roughness.jpg', false],
  'paving': ['assets/textures/PavingStones128_Color.jpg', true],
  'paving-n': ['assets/textures/PavingStones128_NormalGL.jpg', false],
  'paving-r': ['assets/textures/PavingStones128_Roughness.jpg', false],
  'sand': ['assets/textures/Ground080_Color.jpg', true],
  'sand-n': ['assets/textures/Ground080_NormalGL.jpg', false],
  'sand-r': ['assets/textures/Ground080_Roughness.jpg', false],
  'grass': ['assets/textures/Grass004_Color.jpg', true],
  'grass-n': ['assets/textures/Grass004_NormalGL.jpg', false],
  'grass-r': ['assets/textures/Grass004_Roughness.jpg', false],
  'concrete': ['assets/textures/Concrete034_Color.jpg', true],
  'concrete-n': ['assets/textures/Concrete034_NormalGL.jpg', false],
  'concrete-r': ['assets/textures/Concrete034_Roughness.jpg', false],
};

// NOTE: no static HDRI — fx/EnvLight.js bakes a PMREM environment from the
// procedural sky every 2s, tracking the day/night cycle. The .hdr files under
// assets/env stay available for tooling/screenshots.
const HDRI = null;

export class AssetLibrary {
  constructor() {
    this.gltfs = new Map();     // name → {scene, animations}
    this.textures = new Map();  // name → THREE.Texture (shared instance)
    this.envMap = null;         // PMREM env texture (set by buildEnv)
    this._hdr = null;
  }

  async loadAll(onProgress) {
    const gltfLoader = new GLTFLoader();
    const texLoader = new THREE.TextureLoader();
    const total = Object.keys(MODELS).length + Object.keys(TEXTURES).length + (HDRI ? 1 : 0);
    let done = 0;
    const step = () => { done++; if (onProgress) onProgress(done / total); };

    const jobs = [];
    for (const [name, url] of Object.entries(MODELS)) {
      jobs.push(gltfLoader.loadAsync(url).then((g) => {
        this.gltfs.set(name, { scene: g.scene, animations: g.animations || [] });
      }).catch((e) => console.error(`[assets] model ${name}:`, e)).finally(step));
    }
    for (const [name, [url, isColor]] of Object.entries(TEXTURES)) {
      jobs.push(texLoader.loadAsync(url).then((t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 16;
        if (isColor) t.colorSpace = THREE.SRGBColorSpace;
        this.textures.set(name, t);
      }).catch((e) => console.error(`[assets] texture ${name}:`, e)).finally(step));
    }
    if (HDRI) {
      const rgbeLoader = new RGBELoader();
      jobs.push(rgbeLoader.loadAsync(HDRI).then((t) => { this._hdr = t; })
        .catch((e) => console.error('[assets] hdri:', e)).finally(step));
    }

    await Promise.all(jobs);
  }

  // Call once after the renderer exists — converts the HDR into a PMREM
  // environment map for PBR reflections (scene.environment).
  buildEnv(renderer) {
    if (!this._hdr) return null;
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envMap = pmrem.fromEquirectangular(this._hdr).texture;
    this._hdr.dispose();
    this._hdr = null;
    pmrem.dispose();
    return this.envMap;
  }

  has(name) { return this.gltfs.has(name); }

  // Static model: deep-cloned node tree, shared geometry + materials.
  // Returns null when the asset failed to load — callers keep their
  // procedural fallback in that case.
  model(name) {
    const g = this.gltfs.get(name);
    return g ? g.scene.clone(true) : null;
  }

  // Skinned character: SkeletonUtils clone so bones/bindings stay coherent.
  // → {root, clips} | null
  skinned(name) {
    const g = this.gltfs.get(name);
    if (!g) return null;
    return { root: skeletonClone(g.scene), clips: g.animations };
  }

  clips(name) { return this.gltfs.get(name)?.animations || []; }

  // Shared texture instance (do not mutate repeat on it — clone() first if a
  // material needs its own tiling).
  texture(name) { return this.textures.get(name) || null; }

  // Convenience: clone of a texture with its own repeat, for per-surface tiling.
  tiled(name, rx, ry) {
    const t = this.textures.get(name);
    if (!t) return null;
    const c = t.clone();
    c.repeat.set(rx, ry);
    c.needsUpdate = true;
    return c;
  }
}
