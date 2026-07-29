import * as THREE from 'three';

// ─── Sky: dome shader, stars, moon, clouds, shooting stars ──────────────────
// The dome is a big inverted sphere that follows the camera. Its gradient is
// driven by three palette stops (horizon / mid / zenith) plus a sun disc,
// halo and a warm forward-scatter term for golden hour. Stars are one Points
// draw with per-star twinkle; the moon is a canvas sprite; clouds are soft
// canvas planes drifting in world space for parallax.

const DOME_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DOME_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uScatter;
uniform float uSunVis;
varying vec3 vDir;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float hh = max(h, 0.0);

  // three-stop vertical gradient
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.20, hh));
  col = mix(col, uZenith, smoothstep(0.10, 0.60, hh));
  // below the horizon: settle into a darker sea haze
  col = mix(col, uHorizon * 0.72, clamp(-h * 10.0, 0.0, 1.0));

  float sunDot = dot(d, uSunDir);
  float sd = max(sunDot, 0.0);

  // warm forward scatter — the golden hour glory, hugging the horizon
  float horizonBoost = 1.0 - smoothstep(0.0, 0.45, hh);
  col += uSunColor * uScatter * (0.38 * pow(sd, 3.0) + 0.22 * pow(sd, 12.0)) * (0.35 + 0.65 * horizonBoost);

  // sun disc + halo; sinks realistically at the horizon line
  float sink = smoothstep(-0.05, -0.008, h);
  float disc = smoothstep(0.99955, 0.99985, sunDot);
  float halo = pow(sd, 650.0) * 0.9 + pow(sd, 90.0) * 0.16;
  col += uSunColor * uSunVis * sink * (disc * 2.6 + halo);

  // dither to kill gradient banding
  col += (hash12(gl_FragCoord.xy) - 0.5) * 0.012;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const STAR_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute vec3 aColor;
uniform float uTime;
uniform float uOpacity;
varying float vA;
varying vec3 vC;
void main() {
  float tw = 0.70 + 0.30 * sin(uTime * (1.2 + fract(aPhase) * 2.2) + aPhase * 21.0);
  vA = uOpacity * tw;
  vC = aColor;
  gl_PointSize = aSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const STAR_FRAG = /* glsl */ `
varying float vA;
varying vec3 vC;
void main() {
  float m = smoothstep(0.5, 0.12, length(gl_PointCoord - 0.5));
  if (m < 0.01) discard;
  gl_FragColor = vec4(vC, vA * m);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const NOOP_RAYCAST = function raycastNoop() {};

function makeMoonTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  // soft glow
  let g = ctx.createRadialGradient(128, 128, 30, 128, 128, 128);
  g.addColorStop(0, 'rgba(205,218,255,0.5)');
  g.addColorStop(0.5, 'rgba(190,205,255,0.12)');
  g.addColorStop(1, 'rgba(190,205,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // disc with a cool shaded limb
  g = ctx.createRadialGradient(112, 112, 8, 128, 128, 58);
  g.addColorStop(0, '#f2f5ff');
  g.addColorStop(0.75, '#d8deee');
  g.addColorStop(1, '#aab2cc');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(128, 128, 56, 0, Math.PI * 2);
  ctx.fill();
  // craters
  ctx.fillStyle = 'rgba(150,160,195,0.45)';
  const craters = [[108, 104, 9], [148, 128, 12], [122, 152, 7], [150, 96, 5], [98, 138, 6], [136, 112, 4]];
  for (const [x, y, r] of craters) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeCloudTexture(seed) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.globalCompositeOperation = 'lighter';
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const blobs = 11 + Math.floor(rnd() * 6);
  for (let i = 0; i < blobs; i++) {
    const x = 40 + rnd() * 176;
    const y = 46 + rnd() * 44;
    const r = 16 + rnd() * 34;
    const a = 0.10 + rnd() * 0.13;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a.toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeStreakTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 16;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.75, 'rgba(220,230,255,0.55)');
  g.addColorStop(0.94, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 16);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const _v = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _m4 = new THREE.Matrix4();

export class Sky {
  constructor(scene, pixelRatio) {
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = true;
    scene.add(this.group);

    // ── dome ──
    this.domeUniforms = {
      uZenith: { value: new THREE.Color(0x1e6fd6) },
      uMid: { value: new THREE.Color(0x6fc0ee) },
      uHorizon: { value: new THREE.Color(0xdcf2f6) },
      uSunColor: { value: new THREE.Color(0xfff6e4) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uScatter: { value: 0 },
      uSunVis: { value: 1 },
    };
    const domeMat = new THREE.ShaderMaterial({
      uniforms: this.domeUniforms,
      vertexShader: DOME_VERT,
      fragmentShader: DOME_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(2500, 48, 24), domeMat);
    this.dome.renderOrder = -100;
    this.dome.frustumCulled = false;
    this.dome.raycast = NOOP_RAYCAST;
    this.group.add(this.dome);

    // ── stars ──
    this._buildStars(pixelRatio || 1);

    // ── moon ──
    const moonMat = new THREE.SpriteMaterial({
      map: makeMoonTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.moon = new THREE.Sprite(moonMat);
    this.moon.scale.set(130, 130, 1);
    this.moon.renderOrder = -98;
    this.moon.raycast = NOOP_RAYCAST;
    this.moon.visible = false;
    this.group.add(this.moon);

    // ── shooting star ──
    const streakMat = new THREE.MeshBasicMaterial({
      map: makeStreakTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    this.shoot = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), streakMat);
    this.shoot.scale.set(150, 4, 1);
    this.shoot.renderOrder = -97;
    this.shoot.frustumCulled = false;
    this.shoot.raycast = NOOP_RAYCAST;
    this.shoot.visible = false;
    this.group.add(this.shoot);
    this._shootU = -1;
    this._shootDur = 0.8;
    this._nextShootAt = 15;
    this._shootA = new THREE.Vector3();
    this._shootT = new THREE.Vector3();

    // ── clouds (world space for parallax) ──
    this.cloudGroup = new THREE.Group();
    scene.add(this.cloudGroup);
    this._buildClouds();
  }

  _buildStars(pixelRatio) {
    const TOTAL = 1400;
    const BAND = 420; // milky way
    const R = 2350;
    const pos = new Float32Array(TOTAL * 3);
    const size = new Float32Array(TOTAL);
    const phase = new Float32Array(TOTAL);
    const col = new Float32Array(TOTAL * 3);
    const bn = new THREE.Vector3(0.55, 0.2, 0.81).normalize();

    let i = 0;
    let guard = 0;
    while (i < TOTAL && guard < TOTAL * 30) {
      guard++;
      // random point on unit sphere
      const z = Math.random() * 2 - 1;
      const phi = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.max(0, 1 - z * z));
      _v.set(rr * Math.cos(phi), z, rr * Math.sin(phi));
      if (i < BAND) {
        // squash toward the milky way plane
        const d = _v.dot(bn);
        _v.addScaledVector(bn, -d * (0.82 + Math.random() * 0.14)).normalize();
      }
      if (_v.y < 0.04) continue;
      const j = i * 3;
      pos[j] = _v.x * R;
      pos[j + 1] = _v.y * R;
      pos[j + 2] = _v.z * R;
      const bright = Math.random();
      size[i] = (bright > 0.97 ? 2.6 + Math.random() * 1.0 : 1.0 + Math.random() * 1.4) * pixelRatio;
      phase[i] = Math.random() * 25;
      // white with occasional blue / warm tints
      const tint = Math.random();
      let r = 1, g = 1, b = 1;
      if (tint < 0.18) { r = 0.80; g = 0.87; b = 1.0; }
      else if (tint < 0.30) { r = 1.0; g = 0.90; b = 0.76; }
      const lum = i < BAND ? 0.5 + Math.random() * 0.4 : 0.65 + Math.random() * 0.35;
      col[j] = r * lum;
      col[j + 1] = g * lum;
      col[j + 2] = b * lum;
      i++;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));

    this.starUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.starUniforms,
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.stars = new THREE.Points(geo, mat);
    this.stars.renderOrder = -99;
    this.stars.frustumCulled = false;
    this.stars.raycast = NOOP_RAYCAST;
    this.stars.visible = false;
    this.group.add(this.stars);
  }

  _buildClouds() {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.cloudMats = [];
    for (let i = 0; i < 3; i++) {
      this.cloudMats.push(new THREE.MeshBasicMaterial({
        map: makeCloudTexture(1234 + i * 999),
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
      }));
    }
    this.clouds = [];
    const N = 9;
    for (let i = 0; i < N; i++) {
      const mesh = new THREE.Mesh(geo, this.cloudMats[i % 3]);
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = Math.random() * Math.PI * 2;
      const w = 170 + Math.random() * 200;
      mesh.scale.set(w, w * (0.45 + Math.random() * 0.3), 1);
      mesh.position.set(
        (Math.random() * 2 - 1) * 1500,
        265 + Math.random() * 150,
        (Math.random() * 2 - 1) * 1500
      );
      mesh.renderOrder = -90;
      mesh.raycast = NOOP_RAYCAST;
      this.cloudGroup.add(mesh);
      const drift = 1.6 + Math.random() * 1.8;
      this.clouds.push({ mesh, vx: drift, vz: drift * 0.28 * (Math.random() - 0.5) });
    }
  }

  // Wire the dome gradient colors straight to the TimeCycle output —
  // the same Color instances get mutated every frame, zero copies needed.
  linkPalette(p) {
    this.domeUniforms.uZenith.value = p.zenith;
    this.domeUniforms.uMid.value = p.mid;
    this.domeUniforms.uHorizon.value = p.horizon;
    this.domeUniforms.uSunColor.value = p.sun;
    this._palette = p;
  }

  update(dt, elapsed, camera, sunDir, moonDir, sunVis, night) {
    // dome + celestial sphere ride with the camera
    this.group.position.copy(camera.position);

    const du = this.domeUniforms;
    du.uSunDir.value.copy(sunDir);
    du.uSunVis.value = sunVis;
    if (this._palette) du.uScatter.value = this._palette.scatter;

    // stars
    const starA = Math.pow(night, 1.6);
    this.stars.visible = starA > 0.02;
    if (this.stars.visible) {
      this.starUniforms.uOpacity.value = starA;
      this.starUniforms.uTime.value = elapsed;
    }

    // moon
    this.moon.visible = night > 0.03;
    if (this.moon.visible) {
      this.moon.position.copy(moonDir).multiplyScalar(2250);
      this.moon.material.opacity = night * 0.95;
    }

    // clouds drift + wrap around the camera
    const cx = camera.position.x;
    const cz = camera.position.z;
    if (this._palette) {
      for (let i = 0; i < 3; i++) this.cloudMats[i].color.copy(this._palette.cloud);
    }
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      const p = c.mesh.position;
      p.x += c.vx * dt;
      p.z += c.vz * dt;
      if (p.x - cx > 1750) p.x -= 3500;
      else if (p.x - cx < -1750) p.x += 3500;
      if (p.z - cz > 1750) p.z -= 3500;
      else if (p.z - cz < -1750) p.z += 3500;
    }

    // shooting stars — rare, night only
    this._updateShootingStar(dt, elapsed, night);
  }

  _updateShootingStar(dt, elapsed, night) {
    if (this._shootU >= 0) {
      this._shootU += dt / this._shootDur;
      if (this._shootU >= 1) {
        this._shootU = -1;
        this.shoot.visible = false;
        this._nextShootAt = elapsed + 16 + Math.random() * 34;
        return;
      }
      const u = this._shootU;
      _v.copy(this._shootA).addScaledVector(this._shootT, (u - 0.5) * 0.55).normalize();
      this.shoot.position.copy(_v).multiplyScalar(2280);
      // orient: length along the path tangent, facing roughly at the camera
      _x.copy(this._shootT).addScaledVector(_v, -_v.dot(this._shootT)).normalize();
      _y.crossVectors(_v, _x).normalize();
      _m4.makeBasis(_x, _y, _v);
      this.shoot.quaternion.setFromRotationMatrix(_m4);
      this.shoot.material.opacity = Math.sin(u * Math.PI) * 0.85 * night;
    } else if (night > 0.6 && elapsed > this._nextShootAt) {
      const az = Math.random() * Math.PI * 2;
      const el = 0.3 + Math.random() * 0.55;
      this._shootA.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
      _v.set(Math.random() - 0.5, -0.3 - Math.random() * 0.4, Math.random() - 0.5);
      this._shootT.crossVectors(this._shootA, _v);
      if (this._shootT.lengthSq() < 1e-4) this._shootT.set(1, 0, 0);
      this._shootT.normalize();
      this._shootU = 0;
      this.shoot.visible = true;
      this.shoot.material.opacity = 0;
    }
  }
}
