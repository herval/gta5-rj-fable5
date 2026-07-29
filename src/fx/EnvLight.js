import * as THREE from 'three';

// ─── EnvLight — image-based lighting from the procedural sky ────────────────
// Bakes a tiny equirect HDR of the current sky (same palette the dome shader
// uses: zenith/mid/horizon gradient + sun hot-spot + golden-hour scatter +
// moon + a warm ground-bounce lower hemisphere), runs it through
// PMREMGenerator and sets scene.environment. Every MeshStandardMaterial in
// the game picks it up automatically — paint gets sun glints, chrome mirrors
// the sunset, concrete gets soft sky fill.
//
// Cost: 128×64 CPU loop (~8k px) + a 32px-cube PMREM re-bake, at most every
// 2 seconds (0.5 Hz), reusing the same DataTexture and render target — zero
// steady-state allocation, invisible on the frame graph.

const ENV_W = 128;
const ENV_H = 64;
const REBAKE_INTERVAL = 2.0; // seconds — 0.5 Hz max
const SKY_GAIN = 0.92;       // overall env brightness vs. the visible dome

function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export class EnvLight {
  // palette: the live TimeCycle output object (colors mutate in place)
  constructor(game, palette) {
    this.game = game;
    this.palette = palette;

    this.data = new Float32Array(ENV_W * ENV_H * 4);
    this.texture = new THREE.DataTexture(this.data, ENV_W, ENV_H, THREE.RGBAFormat, THREE.FloatType);
    this.texture.mapping = THREE.EquirectangularReflectionMapping;
    this.texture.colorSpace = THREE.LinearSRGBColorSpace;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;

    this.pmrem = new THREE.PMREMGenerator(game.renderer);
    this.pmrem.compileEquirectangularShader();
    this.rt = null;

    // precomputed per-row direction table (lat rings of the equirect)
    this._sinLat = new Float32Array(ENV_H);
    this._cosLat = new Float32Array(ENV_H);
    for (let y = 0; y < ENV_H; y++) {
      const lat = ((y + 0.5) / ENV_H - 0.5) * Math.PI; // row 0 = straight down
      this._sinLat[y] = Math.sin(lat);
      this._cosLat[y] = Math.cos(lat);
    }
    this._cosTheta = new Float32Array(ENV_W);
    this._sinTheta = new Float32Array(ENV_W);
    for (let x = 0; x < ENV_W; x++) {
      const theta = ((x + 0.5) / ENV_W - 0.5) * Math.PI * 2;
      this._cosTheta[x] = Math.cos(theta);
      this._sinTheta[x] = Math.sin(theta);
    }

    this._timer = REBAKE_INTERVAL; // force a bake on the very first update
    this._ground = new THREE.Color();
  }

  // sunDir/moonDir: normalized, may point below the horizon. All colors linear.
  update(dt, sunDir, moonDir, sunVis, night, scatter) {
    this._timer += dt;
    if (this._timer < REBAKE_INTERVAL) return;
    this._timer = 0;
    this.bake(sunDir, moonDir, sunVis, night, scatter);
  }

  bake(sunDir, moonDir, sunVis, night, scatter) {
    const p = this.palette;
    const d = this.data;
    const zen = p.zenith, mid = p.mid, hor = p.horizon, sun = p.sun;

    // warm bounced-light floor: lit ground under the sky (sand/asphalt/foliage
    // mix), riding the palette so it dies down at night automatically
    const g = this._ground;
    g.copy(p.hemiGround).multiplyScalar(1.35);
    g.r += hor.r * 0.18; g.g += hor.g * 0.18; g.b += hor.b * 0.18;

    const sx = sunDir.x, sy = sunDir.y, sz = sunDir.z;
    const mx = moonDir.x, my = moonDir.y, mz = moonDir.z;
    const sunCore = 2.3 * sunVis;             // tight hot-spot → specular glints
    const sunHaze = 0.32 * (0.25 + 0.75 * scatter); // broad warm forward lobe
    const moonGlow = 0.5 * night;

    let i = 0;
    for (let y = 0; y < ENV_H; y++) {
      const dy = this._sinLat[y];
      const cl = this._cosLat[y];
      const hh = dy > 0 ? dy : 0;
      const t1 = smoothstep(0, 0.20, hh);
      const t2 = smoothstep(0.10, 0.60, hh);
      // vertical gradient for this ring (same stops as the dome shader)
      let rr = hor.r + (mid.r - hor.r) * t1;
      let gg = hor.g + (mid.g - hor.g) * t1;
      let bb = hor.b + (mid.b - hor.b) * t1;
      rr += (zen.r - rr) * t2;
      gg += (zen.g - gg) * t2;
      bb += (zen.b - bb) * t2;
      if (dy < 0) { // below horizon: settle into the bounced-ground color
        const gf = Math.min(1, -dy * 3.5);
        rr += (g.r - rr) * gf;
        gg += (g.g - gg) * gf;
        bb += (g.b - bb) * gf;
      }

      for (let x = 0; x < ENV_W; x++) {
        const dx = this._cosTheta[x] * cl;
        const dz = this._sinTheta[x] * cl;

        let r = rr, gc = gg, b = bb;

        // sun: tight core + warm scatter lobe (linear HDR — this is what
        // makes car paint and the ocean catch a real glint)
        let sd = dx * sx + dy * sy + dz * sz;
        if (sd > 0) {
          const sd2 = sd * sd;
          const sd4 = sd2 * sd2;
          const sd8 = sd4 * sd4;
          const sd32 = sd8 * sd8 * sd8 * sd8;
          const sd128 = sd32 * sd32 * sd32 * sd32;
          const w = sunCore * sd128 + sunHaze * sd8;
          r += sun.r * w; gc += sun.g * w; b += sun.b * w;
        }

        // moon: soft cool glow at night
        if (moonGlow > 0.001) {
          let md = dx * mx + dy * my + dz * mz;
          if (md > 0) {
            const md2 = md * md;
            const md4 = md2 * md2;
            const md16 = md4 * md4 * md4 * md4;
            const md64 = md16 * md16 * md16 * md16;
            const w = moonGlow * md64;
            r += 0.62 * w; gc += 0.72 * w; b += 1.0 * w;
          }
        }

        d[i] = r * SKY_GAIN;
        d[i + 1] = gc * SKY_GAIN;
        d[i + 2] = b * SKY_GAIN;
        d[i + 3] = 1;
        i += 4;
      }
    }

    this.texture.needsUpdate = true;
    this.rt = this.pmrem.fromEquirectangular(this.texture, this.rt);
    const scene = this.game.scene;
    if (scene && scene.environment !== this.rt.texture) {
      scene.environment = this.rt.texture;
      scene.environmentIntensity = 1.0;
    }
  }
}
