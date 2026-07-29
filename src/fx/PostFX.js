import * as THREE from 'three';
import { EffectComposer } from '../../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../../vendor/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from '../../vendor/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../../vendor/jsm/postprocessing/OutputPass.js';
import { FXAAShader } from '../../vendor/jsm/shaders/FXAAShader.js';

// ─── PostFX — the film look ─────────────────────────────────────────────────
// EffectComposer chain, all in the right color spaces:
//   RenderPass            → linear HDR scene into a half-float buffer
//   UnrealBloomPass       → glow lifted from the HDR buffer (sun, lamps,
//                           night windows, taillights); threshold/strength
//                           ride the day/night cycle so noon stays crisp
//                           while night gets its neon halo
//   OutputPass            → ACES filmic tone map + sRGB (reads the renderer's
//                           toneMapping/exposure, which TimeCycle animates)
//   ShaderPass(FXAA)      → anti-aliasing on the tone-mapped LDR image
//   ShaderPass(Grade)     → 70s-postcard split-tone (teal-leaning shadows,
//                           warm highlights), gentle S-curve, golden-hour
//                           warmth boost, corner vignette, dither
// r170 skips per-material tone mapping when rendering into a render target,
// so this pipeline never double-tonemaps the custom sky/particle shaders.

const GradeShader = {
  name: 'CariocaGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uSplit: { value: 0.55 },     // split-tone strength
    uWarmth: { value: 0.0 },     // extra golden-hour warmth (scatter-driven)
    uVignette: { value: 0.22 },  // max corner darkening
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSplit;
    uniform float uWarmth;
    uniform float uVignette;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 c = texel.rgb;

      // ── split tone: lift shadows toward teal, warm the highlights ──
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float sh = 1.0 - smoothstep(0.0, 0.55, luma);
      float hi = smoothstep(0.35, 0.95, luma);
      c *= mix(vec3(1.0), vec3(0.925, 1.010, 1.055), sh * uSplit);
      c *= mix(vec3(1.0), vec3(1.045, 1.005, 0.935), hi * uSplit);

      // ── gentle filmic S-curve + a touch of saturation ──
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.12);
      float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l2), c, 1.06);

      // ── golden-hour warm push (TimeCycle scatter drives uWarmth) ──
      c *= mix(vec3(1.0), vec3(1.05, 0.985, 0.90), uWarmth);

      // ── vignette — subtle, capped ~0.25 at the very corners ──
      float r = length(vUv - 0.5) * 1.41421356;
      c *= 1.0 - uVignette * smoothstep(0.52, 1.02, r);

      // ── dither so the graded gradients don't band ──
      c += (hash12(gl_FragCoord.xy) - 0.5) * 0.0055;

      gl_FragColor = vec4(c, texel.a);
    }
  `,
};

export class PostFX {
  constructor(game) {
    this.game = game;
    const renderer = game.renderer;
    if (!renderer) throw new Error('PostFX needs game.renderer');

    const size = renderer.getSize(new THREE.Vector2());
    const pr = renderer.getPixelRatio(); // main.js caps this at 1.5

    this.composer = new EffectComposer(renderer);

    this.renderPass = new RenderPass(game.scene, game.camera);

    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(size.x, size.y),
      0.32,   // strength   (day baseline — setMood animates it)
      0.6,    // radius
      0.88    // threshold  (setMood animates it)
    );

    this.outputPass = new OutputPass();

    this.fxaaPass = new ShaderPass(FXAAShader);
    this.fxaaPass.material.uniforms.resolution.value.set(1 / (size.x * pr), 1 / (size.y * pr));

    this.gradePass = new ShaderPass(GradeShader);
    this.gradeUniforms = this.gradePass.material.uniforms;

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.fxaaPass);
    this.composer.addPass(this.gradePass);

    this._onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.composer.setSize(w, h);
      const p = renderer.getPixelRatio();
      this.fxaaPass.material.uniforms.resolution.value.set(1 / (w * p), 1 / (h * p));
    };
    window.addEventListener('resize', this._onResize);
  }

  // Called once per frame from FX.update — rides the day/night cycle.
  // night: 0..1, scatter: 0..1 (golden-hour glow strength from TimeCycle).
  //
  // The high-pass samples the RAW linear HDR buffer (exposure is applied later
  // in OutputPass), where sunlit near-white surfaces reach luma ≈ 2-3. A "LDR"
  // threshold like 0.85 would bloom every sunlit wall at noon — the hazy look
  // we must avoid. So: day sits at 1.25 (only the sun disc, specular glints
  // and the very hottest surfaces bloom, gently); night drops to 0.72 so
  // emissive windows / lamps / taillights get their halo; golden hour dips
  // the threshold with `scatter` so the sunset horizon glows.
  setMood(night, scatter) {
    const day = 1 - night;
    this.bloom.threshold = 1.25 - 0.53 * night - 0.18 * scatter * day;
    this.bloom.strength = 0.20 + 0.35 * night + 0.08 * scatter * day;
    this.gradeUniforms.uWarmth.value = scatter * 0.35;
    this.gradeUniforms.uVignette.value = 0.20 + 0.05 * night;
  }

  render(dt) {
    this.composer.render(dt);
  }
}
