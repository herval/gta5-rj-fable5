import * as THREE from 'three';

// ─── Pooled particle system ─────────────────────────────────────────────────
// Two fixed-size Points pools (2 draw calls total):
//   spark pool — additive, hot dots: sparks, muzzle flashes, sparkles, embers
//   soft  pool — alpha-blended puffs: dust, smoke, splashes, blood-lite
// CPU-integrated struct-of-arrays, round-robin slot reuse, zero per-frame
// allocations. Plus a tiny pool of PointLights for muzzle/explosion flares.

const POOL_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uScale;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vAlpha = aAlpha;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(0.5, -mv.z), 0.0, 160.0);
  gl_Position = projectionMatrix * mv;
}
`;

const POOL_FRAG = /* glsl */ `
uniform sampler2D uMap;
varying float vAlpha;
varying vec3 vColor;
void main() {
  float m = texture2D(uMap, gl_PointCoord).r;
  if (m < 0.015) discard;
  #ifdef ADDITIVE
    gl_FragColor = vec4(vColor * m, vAlpha * m);
  #else
    gl_FragColor = vec4(vColor, vAlpha * m);
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const NOOP_RAYCAST = function raycastNoop() {};

function makeDotTexture() {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.3, '#c8c8c8');
  g.addColorStop(1, '#000000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

function makePuffTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';
  let s = 77773;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 10; i++) {
    const x = 34 + rnd() * 60;
    const y = 34 + rnd() * 60;
    const r = 14 + rnd() * 26;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.34)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return new THREE.CanvasTexture(c);
}

class Pool {
  constructor(scene, max, texture, additive) {
    this.max = max;
    this.head = 0;
    this.aliveCount = 0;

    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.alpha = new Float32Array(max);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.grow = new Float32Array(max);

    const geo = new THREE.BufferGeometry();
    this.attrPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.attrCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.attrAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    this.attrSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.attrPos);
    geo.setAttribute('aColor', this.attrCol);
    geo.setAttribute('aAlpha', this.attrAlpha);
    geo.setAttribute('aSize', this.attrSize);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);

    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: texture }, uScale: { value: 700 } },
      vertexShader: POOL_VERT,
      fragmentShader: POOL_FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      defines: additive ? { ADDITIVE: 1 } : {},
      fog: false,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 12 : 11;
    this.points.raycast = NOOP_RAYCAST;
    scene.add(this.points);
  }

  emit(px, py, pz, vx, vy, vz, life, size, grow, r, g, b, alpha, grav, drag) {
    const i = this.head;
    this.head = (this.head + 1) % this.max;
    if (this.life[i] <= 0) this.aliveCount++;
    const j = i * 3;
    this.pos[j] = px; this.pos[j + 1] = py; this.pos[j + 2] = pz;
    this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.col[j] = r; this.col[j + 1] = g; this.col[j + 2] = b;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.a0[i] = alpha;
    this.alpha[i] = alpha;
    this.s0[i] = size;
    this.size[i] = size;
    this.grow[i] = grow;
    this.grav[i] = grav;
    this.drag[i] = drag;
    this.attrPos.needsUpdate = true;
    this.attrCol.needsUpdate = true;
    this.attrAlpha.needsUpdate = true;
    this.attrSize.needsUpdate = true;
  }

  update(dt) {
    if (this.aliveCount <= 0) return;
    const { pos, vel, life, maxLife, alpha, size, a0, s0, grow, grav, drag, max } = this;
    for (let i = 0; i < max; i++) {
      let l = life[i];
      if (l <= 0) continue;
      l -= dt;
      if (l <= 0) {
        life[i] = 0;
        alpha[i] = 0;
        size[i] = 0;
        this.aliveCount--;
        continue;
      }
      life[i] = l;
      const j = i * 3;
      let vx = vel[j], vy = vel[j + 1], vz = vel[j + 2];
      vy -= grav[i] * dt;
      const dr = 1 - Math.min(0.9, drag[i] * dt);
      vx *= dr; vy *= dr; vz *= dr;
      vel[j] = vx; vel[j + 1] = vy; vel[j + 2] = vz;
      pos[j] += vx * dt;
      pos[j + 1] += vy * dt;
      pos[j + 2] += vz * dt;
      const f = l / maxLife[i];
      alpha[i] = a0[i] * f;
      size[i] = s0[i] * (1 + grow[i] * (1 - f));
    }
    this.attrPos.needsUpdate = true;
    this.attrAlpha.needsUpdate = true;
    this.attrSize.needsUpdate = true;
  }
}

export class ParticleSystem {
  constructor(scene) {
    this.sparkPool = new Pool(scene, 512, makeDotTexture(), true);
    this.softPool = new Pool(scene, 384, makePuffTexture(), false);

    this.lights = [];
    this.lightDecay = new Float32Array(4);
    for (let i = 0; i < 4; i++) {
      const pl = new THREE.PointLight(0xffffff, 0, 14, 2);
      pl.visible = false;
      pl.castShadow = false;
      scene.add(pl);
      this.lights.push(pl);
    }
    this.lightIdx = 0;
  }

  lightFlash(x, y, z, color, intensity, distance, decay) {
    const i = this.lightIdx;
    this.lightIdx = (i + 1) % this.lights.length;
    const pl = this.lights[i];
    pl.color.set(color);
    pl.position.set(x, y, z);
    pl.intensity = intensity;
    pl.distance = distance;
    pl.visible = true;
    this.lightDecay[i] = decay;
  }

  // hot metal sparks — crashes, bullet impacts on metal
  sparks(x, y, z, n, energy) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const m = (0.4 + Math.random() * 0.9) * energy;
      const g = 0.45 + Math.random() * 0.35;
      this.sparkPool.emit(
        x, y + 0.15, z,
        Math.cos(a) * m, (0.6 + Math.random() * 1.2) * energy * 0.55, Math.sin(a) * m,
        0.22 + Math.random() * 0.33,
        0.05 + Math.random() * 0.08, 0,
        1.0, g, g * 0.28,
        0.95, 13, 1.2
      );
    }
  }

  // soft dust puff — crashes, bullet hits on concrete
  dust(x, y, z, n, r, g, b, sizeScale) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const m = 0.5 + Math.random() * 1.4;
      this.softPool.emit(
        x, y + 0.25, z,
        Math.cos(a) * m, 0.8 + Math.random() * 1.6, Math.sin(a) * m,
        0.55 + Math.random() * 0.6,
        (0.55 + Math.random() * 0.8) * sizeScale, 2.0,
        r, g, b,
        0.34, 0.8, 2.2
      );
    }
  }

  // water splash: droplets + foam
  splash(x, y, z, strength) {
    const nd = Math.min(26, Math.round(12 * strength) + 8);
    for (let i = 0; i < nd; i++) {
      const a = Math.random() * Math.PI * 2;
      const m = (0.8 + Math.random() * 2.4) * strength;
      this.sparkPool.emit(
        x, y + 0.1, z,
        Math.cos(a) * m, (2.6 + Math.random() * 4.0) * strength, Math.sin(a) * m,
        0.4 + Math.random() * 0.4,
        0.07 + Math.random() * 0.09, 0,
        0.75, 0.9, 1.0,
        0.8, 14, 0.6
      );
    }
    const nf = Math.min(10, Math.round(5 * strength) + 3);
    for (let i = 0; i < nf; i++) {
      const a = Math.random() * Math.PI * 2;
      const m = 0.6 + Math.random() * 1.2;
      this.softPool.emit(
        x, y + 0.15, z,
        Math.cos(a) * m, 1.1 + Math.random() * 1.4, Math.sin(a) * m,
        0.7 + Math.random() * 0.5,
        0.9 + Math.random() * 1.1, 2.2,
        0.86, 0.93, 0.96,
        0.5, 2.5, 1.8
      );
    }
  }

  // tasteful dark-red puff
  bloodPuff(x, y, z) {
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * Math.PI * 2;
      const m = 0.3 + Math.random() * 0.9;
      this.softPool.emit(
        x, y + 0.9, z,
        Math.cos(a) * m, 0.5 + Math.random() * 1.1, Math.sin(a) * m,
        0.45 + Math.random() * 0.35,
        0.32 + Math.random() * 0.38, 1.3,
        0.42, 0.05, 0.05,
        0.5, 2.8, 2.4
      );
    }
  }

  // small red mist for a non-lethal ped hit
  bloodMist(x, y, z) {
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      const m = 0.2 + Math.random() * 0.6;
      this.softPool.emit(
        x, y, z,
        Math.cos(a) * m, 0.4 + Math.random() * 0.7, Math.sin(a) * m,
        0.3 + Math.random() * 0.25,
        0.22 + Math.random() * 0.24, 1.2,
        0.48, 0.07, 0.07,
        0.42, 2.2, 2.6
      );
    }
  }

  // rising golden (or emerald) glitter
  sparkle(x, y, z, r, g, b, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const m = 0.25 + Math.random() * 0.7;
      this.sparkPool.emit(
        x, y + 0.4 + Math.random() * 0.6, z,
        Math.cos(a) * m, 1.0 + Math.random() * 1.8, Math.sin(a) * m,
        0.5 + Math.random() * 0.45,
        0.11 + Math.random() * 0.11, 0.4,
        r, g, b,
        0.9, -0.6, 1.1
      );
    }
  }

  // muzzle flash burst at the gun barrel
  muzzle(x, y, z, dx, dy, dz) {
    // one fat core flash
    this.sparkPool.emit(
      x + dx * 0.4, y + dy * 0.4, z + dz * 0.4,
      dx * 2.0, dy * 2.0 + 0.3, dz * 2.0,
      0.07, 0.42, 0,
      1.0, 0.85, 0.5,
      1.0, 0, 6
    );
    for (let i = 0; i < 4; i++) {
      const sp = 3 + Math.random() * 5;
      this.sparkPool.emit(
        x, y, z,
        dx * sp + (Math.random() - 0.5) * 1.6,
        dy * sp + (Math.random() - 0.5) * 1.6 + 0.4,
        dz * sp + (Math.random() - 0.5) * 1.6,
        0.05 + Math.random() * 0.07,
        0.13 + Math.random() * 0.15, 0,
        1.0, 0.78, 0.42,
        0.95, 0, 4
      );
    }
  }

  // full explosion: fireball + smoke column + sparks
  fireball(x, y, z) {
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * Math.PI - Math.PI / 2;
      const m = 2 + Math.random() * 6;
      const warm = Math.random();
      this.sparkPool.emit(
        x, y + 0.5, z,
        Math.cos(a) * Math.cos(e) * m,
        Math.abs(Math.sin(e)) * m * 0.9 + 1.5,
        Math.sin(a) * Math.cos(e) * m,
        0.35 + Math.random() * 0.45,
        0.8 + Math.random() * 1.0, 2.4,
        1.0, 0.55 + warm * 0.3, 0.16 + warm * 0.2,
        0.95, -2.0, 2.2
      );
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const m = 0.6 + Math.random() * 1.8;
      this.softPool.emit(
        x, y + 0.8, z,
        Math.cos(a) * m, 2.0 + Math.random() * 3.0, Math.sin(a) * m,
        0.9 + Math.random() * 0.8,
        1.1 + Math.random() * 1.3, 2.2,
        0.16, 0.15, 0.145,
        0.55, -1.4, 1.5
      );
    }
    this.sparks(x, y, z, 16, 5);
  }

  // drift tire smoke
  tireSmoke(x, y, z) {
    for (let i = 0; i < 2; i++) {
      this.softPool.emit(
        x + (Math.random() - 0.5) * 0.5, y, z + (Math.random() - 0.5) * 0.5,
        (Math.random() - 0.5) * 1.0, 0.8 + Math.random() * 0.9, (Math.random() - 0.5) * 1.0,
        0.55 + Math.random() * 0.3,
        0.5 + Math.random() * 0.45, 3.0,
        0.82, 0.82, 0.84,
        0.28, -0.6, 2.0
      );
    }
  }

  update(dt, camera, renderer) {
    if (camera && renderer) {
      const s = (renderer.drawingBufferHeight || 1024) / (2 * Math.tan(camera.fov * Math.PI / 360));
      this.sparkPool.points.material.uniforms.uScale.value = s;
      this.softPool.points.material.uniforms.uScale.value = s;
    }
    this.sparkPool.update(dt);
    this.softPool.update(dt);
    for (let i = 0; i < this.lights.length; i++) {
      const pl = this.lights[i];
      if (!pl.visible) continue;
      pl.intensity *= Math.exp(-this.lightDecay[i] * dt);
      if (pl.intensity < 0.2) {
        pl.intensity = 0;
        pl.visible = false;
      }
    }
  }
}
