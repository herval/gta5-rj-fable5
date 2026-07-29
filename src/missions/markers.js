// CARIOCA — missions/markers.js
// All mission-related visuals: instanced holo marker columns at mission spots,
// race checkpoint gates, the target light beam, the floating label sprite, and
// small mesh factories (taxi passenger, delivery package). Zero asset files —
// everything shader/canvas generated.

import * as THREE from 'three';

const TYPE_LABEL_PT = {
  race: 'CORRIDA',
  delivery: 'ENTREGA',
  taxi: 'TÁXI',
  survive: 'FUGA',
};

export const HOLO_HEIGHT = 5.4;
export const HOLO_RADIUS = 2.35;

const UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------

// Shared vertex shader for instanced marker pieces (also works non-instanced).
const INST_VERT = /* glsl */ `
  varying vec2 vUv;
  #ifdef USE_INSTANCING_COLOR
    varying vec3 vInstColor;
  #endif
  void main() {
    vUv = uv;
    #ifdef USE_INSTANCING_COLOR
      vInstColor = instanceColor;
    #endif
    vec4 mv = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      mv = instanceMatrix * mv;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * mv;
  }
`;

const COLOR_DEFINE = /* glsl */ `
  uniform vec3 uColor;
  #ifdef USE_INSTANCING_COLOR
    varying vec3 vInstColor;
    #define MARKER_COLOR vInstColor
  #else
    #define MARKER_COLOR uColor
  #endif
`;

// Rotating hologram column: scan bands drifting up, two counter-rotating
// bright seams, vertical fade, subtle flicker.
const HOLO_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  __COLOR__
  void main() {
    vec3 col = MARKER_COLOR;
    float bands = 0.5 + 0.5 * sin((vUv.y * 12.0 - uTime * 1.5) * 6.2831853);
    bands = pow(bands, 3.0);
    float seamA = smoothstep(0.90, 1.0, fract(vUv.x * 2.0 + uTime * 0.21));
    float seamB = smoothstep(0.93, 1.0, fract(-vUv.x * 3.0 + uTime * 0.34));
    float vfade = pow(1.0 - vUv.y, 1.35);
    float flicker = 0.92 + 0.08 * sin(uTime * 12.7 + vUv.x * 40.0);
    float a = vfade * (0.15 + 0.55 * bands + 0.85 * seamA + 0.6 * seamB) * flicker;
    gl_FragColor = vec4(col * (0.65 + a), min(1.0, a * 0.85));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Ground disc: thin bright rim + an expanding radar pulse.
const RING_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  __COLOR__
  void main() {
    vec3 col = MARKER_COLOR;
    float r = length(vUv - 0.5) * 2.0;
    float rim = smoothstep(0.06, 0.0, abs(r - 0.86));
    float pulse = fract(uTime * 0.55);
    float pw = smoothstep(0.14, 0.0, abs(r - pulse * 0.86)) * (1.0 - pulse);
    float fill = smoothstep(0.9, 0.0, r) * 0.08;
    float a = rim * 0.9 + pw * 0.75 + fill;
    a *= smoothstep(1.0, 0.92, r);
    gl_FragColor = vec4(col * (0.7 + a), min(1.0, a));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Floating gem above the marker.
const ICON_VERT = /* glsl */ `
  varying vec3 vN;
  #ifdef USE_INSTANCING_COLOR
    varying vec3 vInstColor;
  #endif
  void main() {
    vec3 n = normal;
    vec4 mv = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      mv = instanceMatrix * mv;
      n = mat3(instanceMatrix) * n;
    #endif
    #ifdef USE_INSTANCING_COLOR
      vInstColor = instanceColor;
    #endif
    vN = normalize(normalMatrix * n);
    gl_Position = projectionMatrix * modelViewMatrix * mv;
  }
`;

const ICON_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec3 vN;
  __COLOR__
  void main() {
    vec3 col = MARKER_COLOR;
    float facet = 0.7 + 0.45 * max(vN.y, 0.0) + 0.2 * abs(vN.x);
    float pulse = 0.85 + 0.2 * sin(uTime * 4.2);
    gl_FragColor = vec4(col * facet * pulse * 1.35, 0.95);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Race checkpoint gate (torus): bright dashes chasing around the hoop,
// uFlash spikes when the player passes through.
const GATE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uBoost;
  uniform float uFlash;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float dash = pow(0.5 + 0.5 * sin((vUv.x * 3.0 + uTime * 0.42) * 6.2831853), 4.0);
    float i = uBoost * (0.35 + 0.95 * dash) + uFlash * 1.6;
    gl_FragColor = vec4(uColor * (0.65 + i), min(1.0, 0.22 + i));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Objective beam: 70m column of light fading with height, slow shimmer.
const BEAM_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFade;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float body = pow(1.0 - vUv.y, 2.1);
    float shimmer = 0.75 + 0.25 * sin(uTime * 2.1 + vUv.y * 18.0);
    float seam = smoothstep(0.88, 1.0, fract(vUv.x * 2.0 + uTime * 0.18)) * 0.6;
    float a = (body * (0.34 + seam) * shimmer) * uFade;
    gl_FragColor = vec4(uColor * (0.75 + a), min(1.0, a));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function holoFrag(src) {
  return src.replace('__COLOR__', COLOR_DEFINE);
}

// ---------------------------------------------------------------------------
// MarkerVisuals
// ---------------------------------------------------------------------------

export class MarkerVisuals {
  /**
   * @param {THREE.Group} parent  layer owned by MissionSystem
   * @param {Array} spots         [{x, y, z, name, def:{color,title,type}}]
   */
  constructor(parent, spots) {
    this.parent = parent;
    this.spots = spots;
    this.n = spots.length;

    this._uTime = { value: 0 };
    this._m = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._qi = new THREE.Quaternion(); // identity

    this._scaleCur = new Float32Array(this.n); // start at 0 → markers bloom in
    this._scaleTgt = new Float32Array(this.n).fill(1);

    this._buildInstanced();
    this._buildGates();
    this._buildBeam();
    this._buildLabel();
    this._labelIdx = -1;
    this._beamTTL = null;
    this._beamTotal = 1;
  }

  _mat(frag, extraUniforms) {
    return new THREE.ShaderMaterial({
      vertexShader: INST_VERT,
      fragmentShader: holoFrag(frag),
      uniforms: Object.assign({ uTime: this._uTime, uColor: { value: new THREE.Color(0xffffff) } }, extraUniforms || {}),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
  }

  _buildInstanced() {
    const n = this.n;
    const cylGeo = new THREE.CylinderGeometry(HOLO_RADIUS, HOLO_RADIUS, HOLO_HEIGHT, 26, 1, true);
    cylGeo.translate(0, HOLO_HEIGHT / 2, 0);
    const ringGeo = new THREE.CircleGeometry(HOLO_RADIUS * 1.8, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const iconGeo = new THREE.OctahedronGeometry(0.62, 0);

    this.cylMat = this._mat(HOLO_FRAG);
    this.ringMat = this._mat(RING_FRAG);
    this.iconMat = new THREE.ShaderMaterial({
      vertexShader: ICON_VERT,
      fragmentShader: holoFrag(ICON_FRAG),
      uniforms: { uTime: this._uTime, uColor: { value: new THREE.Color(0xffffff) } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.cyl = new THREE.InstancedMesh(cylGeo, this.cylMat, n);
    this.ring = new THREE.InstancedMesh(ringGeo, this.ringMat, n);
    this.icon = new THREE.InstancedMesh(iconGeo, this.iconMat, n);
    for (const m of [this.cyl, this.ring, this.icon]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.renderOrder = 20;
    }

    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      c.set(this.spots[i].def?.color ?? 0xff8c3b);
      this.cyl.setColorAt(i, c);
      this.ring.setColorAt(i, c);
      this.icon.setColorAt(i, c);
    }
    if (this.cyl.instanceColor) this.cyl.instanceColor.needsUpdate = true;
    if (this.ring.instanceColor) this.ring.instanceColor.needsUpdate = true;
    if (this.icon.instanceColor) this.icon.instanceColor.needsUpdate = true;

    this._composeStatics();
    this.parent.add(this.cyl, this.ring, this.icon);
  }

  _composeStatics() {
    for (let i = 0; i < this.n; i++) {
      const s = this._scaleCur[i];
      const sp = this.spots[i];
      this._m.compose(
        this._p.set(sp.x, sp.y, sp.z),
        this._qi,
        this._s.set(s, s, s)
      );
      this.cyl.setMatrixAt(i, this._m);
      this._m.compose(
        this._p.set(sp.x, sp.y + 0.07, sp.z),
        this._qi,
        this._s.set(s, s, s)
      );
      this.ring.setMatrixAt(i, this._m);
    }
    this.cyl.instanceMatrix.needsUpdate = true;
    this.ring.instanceMatrix.needsUpdate = true;
  }

  _buildGates() {
    const geo = new THREE.TorusGeometry(4.3, 0.22, 10, 44);
    this.gateMats = [
      new THREE.ShaderMaterial({
        vertexShader: INST_VERT,
        fragmentShader: GATE_FRAG,
        uniforms: {
          uTime: this._uTime,
          uBoost: { value: 1.0 },
          uFlash: { value: 0 },
          uColor: { value: new THREE.Color(0xff8c3b) },
        },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }),
      new THREE.ShaderMaterial({
        vertexShader: INST_VERT,
        fragmentShader: GATE_FRAG,
        uniforms: {
          uTime: this._uTime,
          uBoost: { value: 0.32 },
          uFlash: { value: 0 },
          uColor: { value: new THREE.Color(0xff8c3b) },
        },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }),
    ];
    this.gates = [new THREE.Mesh(geo, this.gateMats[0]), new THREE.Mesh(geo, this.gateMats[1])];
    for (const g of this.gates) {
      g.visible = false;
      g.renderOrder = 21;
      g.frustumCulled = false;
      this.parent.add(g);
    }
  }

  _buildBeam() {
    const geo = new THREE.CylinderGeometry(0.75, 1.7, 72, 18, 1, true);
    geo.translate(0, 36, 0);
    this.beamMat = new THREE.ShaderMaterial({
      vertexShader: INST_VERT,
      fragmentShader: BEAM_FRAG,
      uniforms: {
        uTime: this._uTime,
        uFade: { value: 1 },
        uColor: { value: new THREE.Color(0xffd23b) },
      },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.beam = new THREE.Mesh(geo, this.beamMat);
    this.beam.visible = false;
    this.beam.renderOrder = 21;
    this.beam.frustumCulled = false;

    const ringGeo = new THREE.CircleGeometry(5.2, 40);
    ringGeo.rotateX(-Math.PI / 2);
    this.beamRingMat = this._mat(RING_FRAG);
    this.beamRing = new THREE.Mesh(ringGeo, this.beamRingMat);
    this.beamRing.visible = false;
    this.beamRing.renderOrder = 21;
    this.beamRing.frustumCulled = false;

    this.parent.add(this.beam, this.beamRing);
  }

  _buildLabel() {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 160;
    this._labelCanvas = canvas;
    this._labelCtx = canvas.getContext('2d');
    this._labelTex = new THREE.CanvasTexture(canvas);
    this._labelTex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: this._labelTex,
      transparent: true,
      depthWrite: false,
    });
    this.label = new THREE.Sprite(mat);
    this.label.scale.set(13.4, 3.35, 1);
    this.label.visible = false;
    this.label.renderOrder = 22;
    this.parent.add(this.label);
  }

  _drawLabel(spot) {
    const ctx = this._labelCtx;
    const W = this._labelCanvas.width;
    const H = this._labelCanvas.height;
    ctx.clearRect(0, 0, W, H);

    const col = '#' + new THREE.Color(spot.def?.color ?? 0xff8c3b).getHexString();

    // backdrop (roundRect with a plain-rect fallback for older engines)
    const rrect = (x, y, w, h, r) => {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
      else ctx.rect(x, y, w, h);
      ctx.fill();
    };
    ctx.fillStyle = 'rgba(12, 10, 24, 0.55)';
    rrect(10, 14, W - 20, H - 28, 20);
    // accent bar
    ctx.fillStyle = col;
    rrect(10, 14, 12, H - 28, 6);

    const title = spot.def?.title || 'Missão';
    const sub = `${TYPE_LABEL_PT[spot.def?.type] || 'MISSÃO'}${spot.name ? ' · ' + spot.name : ''}`;

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = "800 58px 'Futura', 'Avenir Next Condensed', 'Arial Narrow', sans-serif";
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.strokeText(title.toUpperCase(), 44, 62);
    ctx.fillStyle = '#fff6e8';
    ctx.fillText(title.toUpperCase(), 44, 62);

    ctx.font = "700 30px 'Futura', 'Avenir Next Condensed', 'Arial Narrow', sans-serif";
    ctx.fillStyle = col;
    ctx.fillText(sub.toUpperCase(), 44, 118);

    this._labelTex.needsUpdate = true;
  }

  // -- public API -----------------------------------------------------------

  setSpotVisible(i, visible) {
    if (i < 0 || i >= this.n) return;
    this._scaleTgt[i] = visible ? 1 : 0;
  }

  hideAllSpots() {
    for (let i = 0; i < this.n; i++) this._scaleTgt[i] = 0;
    this.setLabel(-1);
  }

  setLabel(i) {
    if (i === this._labelIdx) return;
    this._labelIdx = i;
    if (i < 0 || i >= this.n) {
      this.label.visible = false;
      return;
    }
    const sp = this.spots[i];
    this._drawLabel(sp);
    this.label.position.set(sp.x, sp.y + 7.6, sp.z);
    this.label.visible = true;
  }

  showBeam(x, y, z, colorHex, ttl = null) {
    this.beam.position.set(x, y, z);
    this.beamRing.position.set(x, y + 0.09, z);
    this.beamMat.uniforms.uColor.value.set(colorHex);
    this.beamRingMat.uniforms.uColor.value.set(colorHex);
    this.beamMat.uniforms.uFade.value = 1;
    this.beam.visible = true;
    this.beamRing.visible = true;
    this._beamTTL = ttl;
    this._beamTotal = ttl || 1;
  }

  hideBeam() {
    this.beam.visible = false;
    this.beamRing.visible = false;
    this._beamTTL = null;
  }

  setGate(slot, x, y, z, yaw, colorHex) {
    const g = this.gates[slot];
    if (!g) return;
    g.position.set(x, y, z);
    g.rotation.set(0, yaw, 0);
    this.gateMats[slot].uniforms.uColor.value.set(colorHex);
    g.visible = true;
  }

  hideGate(slot) {
    if (this.gates[slot]) this.gates[slot].visible = false;
  }

  hideGates() {
    this.hideGate(0);
    this.hideGate(1);
  }

  flashGate() {
    this.gateMats[0].uniforms.uFlash.value = 1;
  }

  update(dt, t) {
    this._uTime.value = t;

    const f = this.gateMats[0].uniforms.uFlash;
    if (f.value > 0) f.value = Math.max(0, f.value - dt * 2.4);

    if (this._beamTTL != null) {
      this._beamTTL -= dt;
      if (this._beamTTL <= 0) this.hideBeam();
      else this.beamMat.uniforms.uFade.value = Math.min(1, this._beamTTL / (this._beamTotal * 0.6));
    }

    // marker scale animation + icon bob/spin
    let dirty = false;
    for (let i = 0; i < this.n; i++) {
      const cur = this._scaleCur[i];
      const tgt = this._scaleTgt[i];
      if (Math.abs(cur - tgt) > 0.002) {
        this._scaleCur[i] = cur + (tgt - cur) * Math.min(1, dt * 6.5);
        dirty = true;
      }
      const s = this._scaleCur[i];
      const sp = this.spots[i];
      this._q.setFromAxisAngle(UP, t * 1.6 + i * 0.7);
      this._m.compose(
        this._p.set(sp.x, sp.y + 4.9 + Math.sin(t * 1.7 + i * 1.3) * 0.35, sp.z),
        this._q,
        this._s.set(s, s, s)
      );
      this.icon.setMatrixAt(i, this._m);
    }
    this.icon.instanceMatrix.needsUpdate = true;
    if (dirty) this._composeStatics();

    // gates breathe a little
    if (this.gates[0].visible) {
      const b = 1 + Math.sin(t * 3.1) * 0.03;
      this.gates[0].scale.set(b, b, b);
    }

    // label bob
    if (this.label.visible && this._labelIdx >= 0) {
      const sp = this.spots[this._labelIdx];
      this.label.position.y = sp.y + 7.6 + Math.sin(t * 1.4) * 0.25;
    }
  }
}

// ---------------------------------------------------------------------------
// Small mesh factories (shared lazy geometries)
// ---------------------------------------------------------------------------

let _pg = null;
function passengerGeos() {
  if (!_pg) {
    const arm = new THREE.CapsuleGeometry(0.09, 0.42, 3, 6);
    arm.translate(0, -0.26, 0); // pivot at shoulder
    _pg = {
      torso: new THREE.CapsuleGeometry(0.3, 0.55, 4, 10),
      head: new THREE.SphereGeometry(0.17, 10, 8),
      arm,
      leg: new THREE.CapsuleGeometry(0.11, 0.5, 3, 6),
    };
  }
  return _pg;
}

let _kg = null;
function packageGeos() {
  if (!_kg) {
    _kg = {
      box: new THREE.BoxGeometry(0.55, 0.24, 0.42),
      band: new THREE.BoxGeometry(0.57, 0.26, 0.14),
    };
  }
  return _kg;
}

const SKIN_TONES = [0x8d5a3b, 0x6b4326, 0xc98d63, 0xe0ac82, 0x4a2f1d, 0xb0774f];
const SHIRTS = [0xffd23b, 0x2ec4b6, 0xff5e5b, 0x3a86ff, 0x8ac926, 0xff9f1c, 0xf72585, 0x06d6a0];
const SHORTS = [0x1d3557, 0x073b4c, 0x5f0f40, 0x22223b, 0x2b2d42];

function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }

/**
 * Simple articulated carioca passenger. Returns a handle:
 * { group, mats, wave(t), idle(t) } — caller positions the group and calls
 * wave(t) each frame while waiting at the curb.
 */
export function createPassenger() {
  const g = passengerGeos();
  const skin = new THREE.MeshLambertMaterial({ color: pick(SKIN_TONES) });
  const shirt = new THREE.MeshLambertMaterial({ color: pick(SHIRTS) });
  const shorts = new THREE.MeshLambertMaterial({ color: pick(SHORTS) });

  const group = new THREE.Group();

  const torso = new THREE.Mesh(g.torso, shirt);
  torso.position.y = 1.06;
  const head = new THREE.Mesh(g.head, skin);
  head.position.y = 1.62;
  const legL = new THREE.Mesh(g.leg, shorts);
  legL.position.set(-0.14, 0.42, 0);
  const legR = new THREE.Mesh(g.leg, shorts);
  legR.position.set(0.14, 0.42, 0);
  const armR = new THREE.Mesh(g.arm, skin);
  armR.position.set(0.4, 1.34, 0);
  armR.rotation.z = -0.18;
  const armL = new THREE.Mesh(g.arm, skin); // waving arm
  armL.position.set(-0.4, 1.34, 0);

  for (const m of [torso, head, legL, legR, armR, armL]) m.castShadow = true;
  group.add(torso, head, legL, legR, armR, armL);

  const baseY = { v: 0 };
  return {
    group,
    mats: [skin, shirt, shorts],
    setBaseY(y) { baseY.v = y; group.position.y = y; },
    wave(t) {
      armL.rotation.z = Math.PI * 0.82 + Math.sin(t * 7.0) * 0.32;
      group.position.y = baseY.v + Math.abs(Math.sin(t * 3.5)) * 0.06;
    },
    still() {
      armL.rotation.z = 0.18;
    },
  };
}

/**
 * Marmita / package box. Returns { group, mats }.
 */
export function createPackage(accentHex) {
  const g = packageGeos();
  const white = new THREE.MeshLambertMaterial({ color: 0xf5efe4, emissive: 0x221a10 });
  const band = new THREE.MeshLambertMaterial({ color: accentHex ?? 0x39e688, emissive: 0x0a2416 });
  const group = new THREE.Group();
  const box = new THREE.Mesh(g.box, white);
  const strap = new THREE.Mesh(g.band, band);
  box.castShadow = true;
  group.add(box, strap);
  return { group, mats: [white, band] };
}

/** Dispose a factory handle's materials (geometries are shared, kept). */
export function disposeHandle(h) {
  if (!h) return;
  if (h.group?.parent) h.group.parent.remove(h.group);
  if (h.mats) for (const m of h.mats) m.dispose();
}
