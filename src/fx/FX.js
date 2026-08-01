import * as THREE from 'three';
import { TimeCycle } from './TimeCycle.js';
import { Sky } from './Sky.js';
import { ParticleSystem } from './Particles.js';
import { PostFX } from './PostFX.js';
import { EnvLight } from './EnvLight.js';
import { ContactShadows } from './ContactShadows.js';
import { Gulls } from './Gulls.js';

// ─── FX — light, sky and spectacle ──────────────────────────────────────────
// Owns: the day/night cycle (advances game.state.timeOfDay, 24h ≈ 10 real
// minutes), sun/moon directional light with a tight player-following shadow
// box, hemisphere fill, fog + exposure synced to the sky, the sky dome
// (stars, moon, clouds, shooting stars), city night mode + ocean animation,
// pooled particles for every crunchy event, and a fullscreen impact flash.
// Plus the beauty-pass layer: PostFX (bloom + ACES + FXAA + film grade via
// fx.render), EnvLight (PMREM sky environment → speculars on every
// MeshStandardMaterial), and ContactShadows (soft blobs grounding every
// vehicle and the player).

const DAY_RATE = 24 / 600;         // hours per real second → full day in 10 min
const SHADOW_DIST = 170;           // light sits this far up-sun from the anchor

function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export class FX {
  constructor(game) {
    this.game = game;
    const scene = game.scene;

    this.cycle = new TimeCycle();
    this.sky = new Sky(scene, game.renderer ? game.renderer.getPixelRatio() : 1);
    this.sky.linkPalette(this.cycle.out);
    this.particles = new ParticleSystem(scene);

    // ── beauty-pass subsystems — each degrades gracefully on failure ──
    this.post = null;
    this._postBroken = false;
    try {
      this.post = new PostFX(game);
    } catch (err) {
      console.error('[FX] PostFX init failed — falling back to plain render:', err);
      this.post = null;
    }
    this.envLight = null;
    try {
      this.envLight = new EnvLight(game, this.cycle.out);
    } catch (err) {
      console.error('[FX] EnvLight init failed — no environment map:', err);
      this.envLight = null;
    }
    this.contactShadows = null;
    try {
      this.contactShadows = new ContactShadows(game);
    } catch (err) {
      console.error('[FX] ContactShadows init failed:', err);
      this.contactShadows = null;
    }
    this.gulls = null;
    try {
      // thermal columns along the Copacabana shoreline (x ≈ coastal avenue + beach)
      this.gulls = new Gulls(scene, [
        { x: 700, z: 150 }, { x: 690, z: -180 }, { x: 720, z: 420 }, { x: 680, z: -420 },
        { x: 730, z: 700 }, { x: 660, z: -600 }, { x: 640, z: 950 },
      ]);
    } catch (err) {
      console.error('[FX] Gulls init failed:', err);
      this.gulls = null;
    }

    // ── sun / moon directional light with player-following shadow box ──
    const sun = new THREE.DirectionalLight(0xfff6e4, 2.8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const sc = sun.shadow.camera;
    sc.left = -48; sc.right = 48; sc.top = 48; sc.bottom = -48;
    sc.near = 1; sc.far = 420;
    sc.updateProjectionMatrix();
    sun.shadow.bias = -0.00025;
    sun.shadow.normalBias = 0.6;
    scene.add(sun);
    scene.add(sun.target);
    this.sunLight = sun;

    this.hemi = new THREE.HemisphereLight(0xcfe6ff, 0x8fa07e, 0.75);
    scene.add(this.hemi);

    scene.fog = new THREE.Fog(0xdcf2f6, 300, 2600);

    // ── fullscreen impact flash (replaces camera shake — zero motion sickness) ──
    // The quad is a child of the camera, so it follows every camera move for free.
    scene.add(game.camera);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    this._flashMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), flashMat);
    this._flashMesh.position.set(0, 0, -0.5);
    this._flashMesh.renderOrder = 1000;
    this._flashMesh.frustumCulled = false;
    this._flashMesh.visible = false;
    this._flashMesh.raycast = function () {};
    game.camera.add(this._flashMesh);
    this._fitFlashQuad();

    // ── temps (no per-frame allocations) ──
    this._sunDir = new THREE.Vector3(0, 1, 0);   // true sun direction (may dip below horizon)
    this._moonDir = new THREE.Vector3(0, -1, 0);
    this._lightDir = new THREE.Vector3(0, 1, 0); // clamped direction actually lighting the scene
    this._anchor = new THREE.Vector3();

    // ── public-ish state ──
    this.nightFactor = 0;
    this.sunDir = this._sunDir;
    this._lastNightSent = -1;
    this._elapsed = 0;
    this._lastCollisionFx = -1;

    this._bindEvents();

    // paint the very first frame correctly (start screen shows the scene behind it)
    try { this.update(0, 0); } catch (err) { console.error('[FX] initial paint failed:', err); }
  }

  // ── events → particles / flashes ─────────────────────────────────────────

  _bindEvents() {
    const on = (name, fn) => this.game.on(name, (d) => {
      try { fn(d); } catch (err) {
        if (!this._evtErr) { this._evtErr = true; console.error('[FX] event handler error:', err); }
      }
    });

    on('collision', (d) => this._onCollision(d));
    on('shot-fired', (d) => this._onShot(d));
    on('ped-killed', (d) => {
      const p = d && d.position;
      if (p) this.particles.bloodPuff(p.x, p.y, p.z);
    });
    on('pickup', (d) => {
      const p = d && d.position;
      if (!p) return;
      if (d.kind === 'health') this.particles.sparkle(p.x, p.y, p.z, 0.45, 1.0, 0.55, 12);
      else this.particles.sparkle(p.x, p.y, p.z, 1.0, 0.84, 0.32, 14);
    });
    on('player-damaged', () => this.flash(0xff2214, 0.15));
    on('player-died', () => this.flash(0xa80f08, 0.26));
    on('player-respawned', () => {
      const p = this.game.player && this.game.player.position;
      if (p) this.particles.sparkle(p.x, p.y, p.z, 0.95, 0.98, 1.0, 16);
    });
    on('mission-complete', () => {
      const p = this.game.player && this.game.player.position;
      if (p) this.particles.sparkle(p.x, p.y + 0.6, p.z, 1.0, 0.84, 0.3, 24);
    });
    const boom = (d) => this._onExplosion(d);
    on('explosion', boom);
    on('vehicle-exploded', boom);
    on('vehicle-destroyed', boom);
  }

  _onCollision(d) {
    if (!d || !d.position) return;
    const now = this._elapsed;
    if (now - this._lastCollisionFx < 0.04) return; // grinding a wall ≠ particle firehose
    this._lastCollisionFx = now;

    const p = d.position;
    const sp = Math.abs(d.speed || 0);

    if (d.other === 'water') {
      this.particles.splash(p.x, p.y, p.z, Math.min(1.6, 0.55 + sp * 0.06));
    } else if (d.other === 'ped') {
      // hitting a person is not a metal-on-metal event — soft thud puff only
      this.particles.dust(p.x, p.y + 0.4, p.z, 3, 0.55, 0.45, 0.40, 0.6);
    } else if (sp > 5) {
      const n = Math.min(22, Math.round(4 + sp * 1.1));
      this.particles.sparks(p.x, p.y, p.z, n, Math.min(4.5, 1.2 + sp * 0.14));
      this.particles.dust(p.x, p.y, p.z, Math.min(8, 2 + (sp * 0.3) | 0), 0.72, 0.66, 0.55, 1.0);
    } else {
      this.particles.dust(p.x, p.y, p.z, 3, 0.72, 0.66, 0.55, 0.7);
    }

    // impact flash if this happened close to the player and it was a real hit
    if (sp > 9) {
      const me = (this.game.player && this.game.player.position) || this.game.camera.position;
      const dx = p.x - me.x, dy = p.y - me.y, dz = p.z - me.z;
      if (dx * dx + dy * dy + dz * dz < 900) {
        this.flash(0xfff2dc, Math.min(0.18, (sp - 9) * 0.008 + 0.05));
      }
    }
  }

  _onShot(d) {
    if (!d) return;
    const o = d.origin;
    const dir = d.direction;
    if (o && dir) {
      this.particles.muzzle(o.x, o.y, o.z, dir.x, dir.y, dir.z);
      this.particles.lightFlash(
        o.x + dir.x * 0.6, o.y + dir.y * 0.6 + 0.1, o.z + dir.z * 0.6,
        0xffc766, 40, 10, 26
      );
    }
    const h = d.hitPoint;
    if (!h) return;
    if (d.hitType === 'building') {
      this.particles.dust(h.x, h.y, h.z, 5, 0.62, 0.60, 0.56, 0.55);
      this.particles.sparks(h.x, h.y, h.z, 3, 1.6);
    } else if (d.hitType === 'vehicle') {
      this.particles.sparks(h.x, h.y, h.z, 7, 2.6);
    } else if (d.hitType === 'ped') {
      this.particles.bloodMist(h.x, h.y, h.z);
    }
  }

  _onExplosion(d) {
    const p = d && (d.position || d.pos);
    if (!p) return;
    this.particles.fireball(p.x, p.y, p.z);
    this.particles.lightFlash(p.x, p.y + 1.5, p.z, 0xffa040, 400, 45, 5);
    const me = (this.game.player && this.game.player.position) || this.game.camera.position;
    const dx = p.x - me.x, dy = p.y - me.y, dz = p.z - me.z;
    const dist2 = dx * dx + dy * dy + dz * dz;
    if (dist2 < 4900) {
      this.flash(0xffd9a0, 0.08 + 0.2 * (1 - Math.sqrt(dist2) / 70));
    }
  }

  // Public: fullscreen tinted flash, strength 0..0.3 (fast decay, never nauseating).
  flash(color, strength) {
    const m = this._flashMesh.material;
    m.color.set(color);
    m.opacity = Math.min(0.3, Math.max(m.opacity, strength));
    this._flashMesh.visible = true;
    this._fitFlashQuad();
  }

  // keep the quad covering the frustum even if Player changes fov at speed
  _fitFlashQuad() {
    const cam = this.game.camera;
    const hh = Math.tan(cam.fov * Math.PI / 360) * 0.5 * 1.6;
    this._flashMesh.scale.set(hh * (cam.aspect || 1.7), hh, 1);
  }

  // ── per-frame ────────────────────────────────────────────────────────────

  update(dt, elapsed) {
    const g = this.game;
    this._elapsed = elapsed;

    // 1. advance the clock
    const st = g.state;
    st.timeOfDay = (st.timeOfDay + dt * DAY_RATE) % 24;
    const out = this.cycle.evaluate(st.timeOfDay);

    // 2. celestial geometry — sun rises over the Atlantic (+X), sets behind
    //    Corcovado, arc leans north like the real southern-hemisphere sun
    const ang = ((st.timeOfDay - 6) / 24) * Math.PI * 2;
    const sy = Math.sin(ang);
    const cx = Math.cos(ang);
    this._sunDir.set(cx, sy, -0.30 * sy - 0.10).normalize();
    this._moonDir.set(-cx, -sy, 0.30 * sy - 0.10).normalize();
    const night = 1 - smoothstep(-0.10, 0.06, sy);
    this.nightFactor = night;
    const sunVis = smoothstep(-0.045, 0.02, sy);

    // 3. directional light — crossfade sun→moon through the dark dip at dusk
    const nm = smoothstep(0.35, 0.65, night);
    const L = this._lightDir.copy(this._sunDir).lerp(this._moonDir, nm);
    L.y = Math.max(L.y, 0.10); // low clamp → long dramatic golden-hour shadows
    L.normalize();

    const anchor = this._anchor;
    const pp = g.player && g.player.position;
    anchor.copy(pp || g.camera.position);
    // snap XZ to a 1m grid to reduce shadow-edge crawl while driving
    // (Y left smooth so jumping doesn't hop the shadow box)
    anchor.x = Math.round(anchor.x);
    anchor.z = Math.round(anchor.z);
    this.sunLight.position.copy(anchor).addScaledVector(L, SHADOW_DIST);
    this.sunLight.target.position.copy(anchor);
    this.sunLight.color.copy(out.sun);
    this.sunLight.intensity = out.sunI;

    this.hemi.color.copy(out.hemiSky);
    this.hemi.groundColor.copy(out.hemiGround);
    // With the PMREM environment feeding every MeshStandardMaterial, the flat
    // hemisphere fill comes down during the day so baked AO and speculars can
    // read; at night it returns to full (the env map is dim then anyway).
    this.hemi.intensity = out.hemiI * (this.envLight ? 1 - 0.28 * (1 - night) : 1);

    // 4. atmosphere: fog hue rides the horizon color; exposure dims at night
    const fog = g.scene.fog;
    if (fog) {
      fog.color.copy(out.horizon).lerp(out.mid, 0.2);
      fog.near = out.fogNear;
      fog.far = out.fogFar;
    }
    if (g.renderer) g.renderer.toneMappingExposure = out.exposure;

    // 5. sky dome, stars, moon, clouds, shooting stars
    this.sky.update(dt, elapsed, g.camera, this._sunDir, this._moonDir, sunVis, night);

    // 5b. PMREM environment map — re-baked from the same palette at ≤0.5 Hz
    if (this.envLight) this.envLight.update(dt, this._sunDir, this._moonDir, sunVis, night, out.scatter);

    // 5c. seagulls wheel over the beach by day
    if (this.gulls) this.gulls.update(dt, elapsed, night);

    // 6. city hooks (city is constructed after FX — guard)
    const city = g.city;
    if (city) {
      if (Math.abs(night - this._lastNightSent) > 0.002) {
        if (city.setNightMode) city.setNightMode(night);
        this._lastNightSent = night;
      }
      const om = city.oceanMesh;
      const u = om && om.material && om.material.uniforms;
      if (u && u.uTime) u.uTime.value = elapsed;
    }

    // 7. particles + pooled light flares
    this.particles.update(dt, g.camera, g.renderer);

    // 8. drift tire smoke (poll vehicles — they're constructed after FX)
    this._driftSmoke(elapsed);

    // 9. impact flash decay
    this._updateFlash(dt);

    // 10. post-processing mood rides the cycle
    if (this.post) this.post.setMood(night, out.scatter);
  }

  // ── frame presentation — called by main.js instead of renderer.render ────
  // Contact blobs are placed HERE (after every system already moved this
  // frame) so they never trail a fast car by a frame. Composer chain when
  // healthy; if it ever throws we rethrow ONCE (main.js logs + covers that
  // frame) and permanently drop to a plain render here.
  render(dt) {
    const g = this.game;

    if (this.contactShadows) {
      try {
        this.contactShadows.update(this.nightFactor);
      } catch (err) {
        console.error('[FX] ContactShadows update failed — disabling:', err);
        try { this.contactShadows.mesh.count = 0; g.scene.remove(this.contactShadows.mesh); } catch (e) { /* already gone */ }
        this.contactShadows = null;
      }
    }

    if (this.post && !this._postBroken) {
      try {
        this.post.render(dt);
        return;
      } catch (err) {
        this._postBroken = true;
        throw err;
      }
    }
    g.renderer.render(g.scene, g.camera);
  }

  _driftSmoke(elapsed) {
    const vs = this.game.vehicles;
    const list = vs && vs.list;
    if (!list || !list.length) return;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (!v || !v.controls || !v.position) continue;
      const sp = Math.abs(v.speed || 0);
      if (v.controls.handbrake && sp > 5) {
        if (!v._fxSmokeT || elapsed - v._fxSmokeT > 0.045) {
          v._fxSmokeT = elapsed;
          const h = v.heading || 0;
          const bx = v.position.x - Math.sin(h) * 1.5;
          const bz = v.position.z - Math.cos(h) * 1.5;
          this.particles.tireSmoke(bx, v.position.y + 0.15, bz);
        }
      }
    }
  }

  _updateFlash(dt) {
    const mesh = this._flashMesh;
    if (!mesh.visible) return;
    const m = mesh.material;
    m.opacity *= Math.exp(-9 * dt);
    if (m.opacity < 0.004) {
      m.opacity = 0;
      mesh.visible = false;
      return;
    }
    this._fitFlashQuad();
  }
}
