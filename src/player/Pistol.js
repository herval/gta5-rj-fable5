// Pistol — camera-center raycast (peds → vehicles → static), pooled fading
// tracers, 50ms muzzle flash light + sprite, crosshair, exact contract event:
// 'shot-fired' {origin, direction, hitPoint, hitType, target}
import * as THREE from 'three';

const MAX_DIST = 130;
const COOLDOWN = 0.35;
const TRACER_LIFE = 0.09;

function makeRadialTexture(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  draw(ctx);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Pistol {
  constructor(game) {
    this.game = game;
    this._cool = 0;
    this._flashT = 0;

    // --- tracer pool
    this._tracers = [];
    this._ti = 0;
    for (let i = 0; i < 5; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xffe08a, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      game.scene.add(line);
      this._tracers.push({ line, life: 0 });
    }

    // --- muzzle flash: point light + additive sprite, both live 50ms
    this.flash = new THREE.PointLight(0xffb15e, 0, 11, 2);
    this.flash.visible = false;
    game.scene.add(this.flash);

    const flashTex = makeRadialTexture((ctx) => {
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      g.addColorStop(0, 'rgba(255,255,240,1)');
      g.addColorStop(0.3, 'rgba(255,200,110,0.9)');
      g.addColorStop(0.7, 'rgba(255,120,40,0.35)');
      g.addColorStop(1, 'rgba(255,80,20,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    });
    this.flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    this.flashSprite.visible = false;
    game.scene.add(this.flashSprite);

    // --- crosshair: tiny ring + dot parented to the camera
    const chTex = makeRadialTexture((ctx) => {
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(32, 32, 15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.arc(32, 32, 2.6, 0, Math.PI * 2);
      ctx.fill();
    });
    this.crosshair = new THREE.Sprite(new THREE.SpriteMaterial({
      map: chTex, transparent: true, opacity: 0.65, depthTest: false, depthWrite: false,
    }));
    this.crosshair.scale.set(0.05, 0.05, 1);
    this.crosshair.position.set(0, 0, -1.6);
    this.crosshair.renderOrder = 999;
    this.crosshair.visible = false;
    game.camera.add(this.crosshair);

    this._raycaster = new THREE.Raycaster();
    // vehicles may carry Points/Line children (smoke, trails) — default
    // thresholds of 1m would register phantom hits a meter off the bodywork
    this._raycaster.params.Points = { threshold: 0.02 };
    this._raycaster.params.Line = { threshold: 0.02 };
    this._origin = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._end = new THREE.Vector3();
    this._groups = [];
  }

  get ready() { return this._cool <= 0; }

  setCrosshair(v) { this.crosshair.visible = !!v; }

  update(dt) {
    if (this._cool > 0) this._cool -= dt;
    if (this._flashT > 0) {
      this._flashT -= dt;
      if (this._flashT <= 0) {
        this.flash.visible = false;
        this.flash.intensity = 0;
        this.flashSprite.visible = false;
      }
    }
    for (let i = 0; i < this._tracers.length; i++) {
      const tr = this._tracers[i];
      if (tr.life > 0) {
        tr.life -= dt;
        if (tr.life <= 0) {
          tr.line.visible = false;
          tr.line.material.opacity = 0;
        } else {
          tr.line.material.opacity = (tr.life / TRACER_LIFE) * 0.9;
        }
      }
    }
  }

  // muzzle: world-space V3 of the gun tip. Returns true if a round left the barrel.
  fire(muzzle) {
    if (this._cool > 0) return false;
    this._cool = COOLDOWN;

    const game = this.game;
    const cam = game.camera;
    this._origin.copy(cam.position);
    cam.getWorldDirection(this._dir);

    let bestD = MAX_DIST;
    let hitType = 'none';
    let target = null;
    let hasHit = false;

    // 1) pedestrians
    try {
      const ped = game.npcs && game.npcs.rayHitPed
        ? game.npcs.rayHitPed(this._origin, this._dir, MAX_DIST)
        : null;
      if (ped && ped.point) {
        const d = this._origin.distanceTo(ped.point);
        if (d < bestD) {
          bestD = d; hitType = 'ped'; target = ped.ped || null;
          this._end.copy(ped.point); hasHit = true;
        }
      }
    } catch (e) { /* npcs misbehaving must not break the trigger */ }

    // 2) vehicles (skip the one we'd be sitting in)
    try {
      const vlist = game.vehicles ? game.vehicles.list : null;
      if (vlist && vlist.length) {
        this._groups.length = 0;
        const pv = game.vehicles.playerVehicle;
        for (let i = 0; i < vlist.length; i++) {
          const v = vlist[i];
          if (v && v.group && v !== pv) this._groups.push(v.group);
        }
        if (this._groups.length) {
          this._raycaster.set(this._origin, this._dir);
          this._raycaster.far = bestD;
          const hits = this._raycaster.intersectObjects(this._groups, true);
          if (hits.length) {
            const h = hits[0];
            let veh = null;
            let obj = h.object;
            while (obj && !veh) {
              for (let i = 0; i < vlist.length; i++) {
                if (vlist[i] && vlist[i].group === obj) { veh = vlist[i]; break; }
              }
              obj = obj.parent;
            }
            if (h.distance < bestD) {
              bestD = h.distance; hitType = 'vehicle'; target = veh;
              this._end.copy(h.point); hasHit = true;
            }
          }
        }
      }
    } catch (e) { /* ignore */ }

    // 3) static world: march the ray against terrain + obstacle AABBs
    try {
      const city = game.city;
      if (city && city.getGroundHeight) {
        let obs = null;
        let lastQ = -1e9;
        for (let t = 1.2; t < bestD; t += 1.1) {
          const p = this._p.copy(this._dir).multiplyScalar(t).add(this._origin);
          let g = city.getGroundHeight(p.x, p.z);
          if (!Number.isFinite(g)) g = 0;
          if (p.y <= g + 0.02) {
            bestD = t; hitType = 'building'; target = null;
            this._end.copy(p); this._end.y = Math.max(this._end.y, g + 0.02);
            hasHit = true;
            break;
          }
          if (city.queryObstacles && t - lastQ > 7) {
            obs = city.queryObstacles(p.x, p.z, 9);
            lastQ = t;
          }
          if (obs && obs.length) {
            let inside = false;
            for (let i = 0; i < obs.length; i++) {
              const a = obs[i];
              if (p.x >= a.minX && p.x <= a.maxX && p.z >= a.minZ && p.z <= a.maxZ) {
                const top = typeof a.height === 'number' ? Math.max(a.height, g + a.height) : 1e9;
                if (p.y <= top) { inside = true; break; }
              }
            }
            if (inside) {
              bestD = t; hitType = 'building'; target = null;
              this._end.copy(p); hasHit = true;
              break;
            }
          }
        }
      }
    } catch (e) { /* ignore */ }

    if (!hasHit) this._end.copy(this._dir).multiplyScalar(80).add(this._origin);

    // --- visuals
    const tr = this._tracers[this._ti];
    this._ti = (this._ti + 1) % this._tracers.length;
    const pos = tr.line.geometry.attributes.position;
    pos.setXYZ(0, muzzle.x, muzzle.y, muzzle.z);
    pos.setXYZ(1, this._end.x, this._end.y, this._end.z);
    pos.needsUpdate = true;
    tr.line.visible = true;
    tr.life = TRACER_LIFE;
    tr.line.material.opacity = 0.9;

    this.flash.position.copy(muzzle);
    this.flash.intensity = 22;
    this.flash.visible = true;
    this.flashSprite.position.copy(muzzle);
    this.flashSprite.material.rotation = Math.random() * Math.PI * 2;
    const fs = 0.45 + Math.random() * 0.3;
    this.flashSprite.scale.set(fs, fs, 1);
    this.flashSprite.visible = true;
    this._flashT = 0.05;

    // --- audio
    try {
      if (game.audio && game.audio.play) {
        game.audio.play('gunshot', { volume: 0.85, position: muzzle });
        if (hitType === 'building' && Math.random() < 0.45) {
          game.audio.play('ricochet', { volume: 0.25, position: this._end });
        }
      }
    } catch (e) { /* missing audio must never throw */ }

    // --- consequences
    if (hitType === 'vehicle' && target && typeof target.applyDamage === 'function') {
      try { target.applyDamage(8); } catch (e) { /* ignore */ }
    }

    // --- contract event (fresh V3s: consumers may keep them)
    game.emit('shot-fired', {
      origin: muzzle.clone(),
      direction: this._dir.clone(),
      hitPoint: hasHit ? this._end.clone() : null,
      hitType,
      target,
    });
    return true;
  }
}
