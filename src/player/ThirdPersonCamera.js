// ThirdPersonCamera — pointer-lock orbit, shoulder offset, spring-damped follow,
// wheel zoom, occlusion pull-in, ground clamp, speed-aware FOV. Zero jitter:
// orbit angles respond instantly, only the followed pivot is damped.
import * as THREE from 'three';

const PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapPI = (a) => {
  a = (a + PI) % (PI * 2);
  if (a < 0) a += PI * 2;
  return a - PI;
};

const SENS_X = 0.0023;
const SENS_Y = 0.0021;
const MIN_DIST = 1.3;
const BASE_FOV = 62;

export class ThirdPersonCamera {
  constructor(game) {
    this.game = game;
    this.yaw = PI;
    this.pitch = 0.3;
    this.targetDist = 5.4;
    this.dist = 5.4;
    this.kick = 0;
    this.fov = BASE_FOV;
    this.pivot = new THREE.Vector3();
    this.pivotSm = new THREE.Vector3(0, 2, 0);
    this._offsetDir = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._snap = true;
    this._lastMouseT = -10;
    this._presets = [3.4, 5.4, 8.4];
    this._presetIdx = 1;
  }

  addKick(a) { this.kick = Math.min(this.kick + a, 0.09); }
  snapTo() { this._snap = true; }

  // o: {target:V3, heading, mode:'foot'|'vehicle', speed, speedNorm, sprint, elapsed}
  update(dt, o) {
    const input = this.game.input;
    const t = o.elapsed || 0;
    const vehicle = o.mode === 'vehicle';
    const spd = o.speed || 0;
    const spn = vehicle ? clamp(o.speedNorm !== undefined ? o.speedNorm : spd / 33, 0, 1) : 0;

    // --- orbit input (instant — responsiveness is sacred)
    if (input && input.pointerLocked) {
      const dx = input.mouse.dx, dy = input.mouse.dy;
      if (dx !== 0 || dy !== 0) {
        this.yaw = wrapPI(this.yaw + dx * SENS_X);
        this.pitch += dy * SENS_Y;
        this._lastMouseT = t;
      }
      if (input.mouse.wheel) {
        this.targetDist = clamp(this.targetDist + input.mouse.wheel * 0.7, 3, 9);
      }
      if (input.pressed && input.pressed('KeyT')) {
        this._presetIdx = (this._presetIdx + 1) % this._presets.length;
        this.targetDist = this._presets[this._presetIdx];
      }
    }
    this.pitch = clamp(this.pitch, -0.42, 1.25);

    // --- vehicle: settle behind the car when the mouse rests, drop low at speed
    if (vehicle && t - this._lastMouseT > 0.9) {
      const want = wrapPI((o.heading || 0) + PI);
      const k = 1 - Math.exp(-(1.4 + spn * 3.6) * dt);
      this.yaw = wrapPI(this.yaw + wrapPI(want - this.yaw) * k);
      const wantPitch = 0.3 - spn * 0.16;
      this.pitch += (wantPitch - this.pitch) * (1 - Math.exp(-1.3 * dt));
    }

    // --- pivot: head-height, shifted over the right shoulder on foot
    this.pivot.copy(o.target);
    this.pivot.y += vehicle ? 1.45 : 1.55;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    if (!vehicle) {
      // view right = (-cos yaw, 0, sin yaw)
      this.pivot.x += -cy * 0.42;
      this.pivot.z += sy * 0.42;
    }
    if (this._snap) {
      this.pivotSm.copy(this.pivot);
    } else {
      // faster horizontal tracking at speed so a fast car never outruns the camera
      const kh = 1 - Math.exp(-(14 + spn * 14) * dt);
      const kv = 1 - Math.exp(-9 * dt);
      this.pivotSm.x += (this.pivot.x - this.pivotSm.x) * kh;
      this.pivotSm.z += (this.pivot.z - this.pivotSm.z) * kh;
      this.pivotSm.y += (this.pivot.y - this.pivotSm.y) * kv;
    }

    // --- distance: zoom + vehicle stretch + occlusion pull-in
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    this._offsetDir.set(sy * cp, sp, cy * cp);
    let wantDist = this.targetDist + (vehicle ? 1.9 + spn * 2.4 : 0);
    const blockedDist = this._occlude(this.pivotSm, this._offsetDir, wantDist);
    if (blockedDist < wantDist) {
      this.dist += (blockedDist - this.dist) * (1 - Math.exp(-28 * dt)); // snap in fast
    } else {
      this.dist += (wantDist - this.dist) * (1 - Math.exp(-4.5 * dt));  // recover slow
    }
    if (this._snap) this.dist = wantDist;
    this.dist = clamp(this.dist, MIN_DIST, 14);

    const cam = this.game.camera;
    cam.position.set(
      this.pivotSm.x + this._offsetDir.x * this.dist,
      this.pivotSm.y + this._offsetDir.y * this.dist,
      this.pivotSm.z + this._offsetDir.z * this.dist,
    );

    // --- never below ground, never underwater
    const city = this.game.city;
    if (city && city.getGroundHeight) {
      const g = city.getGroundHeight(cam.position.x, cam.position.z);
      if (Number.isFinite(g)) {
        const minY = (g < -0.5 ? 0 : g) + 0.4;
        if (cam.position.y < minY) cam.position.y = minY;
      }
    }

    // --- recoil kick nudges the look target up, then decays
    this.kick *= Math.exp(-11 * dt);
    this._look.copy(this.pivotSm);
    this._look.y += 0.12 + this.kick * (3 + this.dist);
    cam.lookAt(this._look);

    // --- FOV: sprint kick on foot, speed stretch in a vehicle
    const wantFov = BASE_FOV + spn * 13 + (o.sprint ? 4.5 : 0);
    this.fov += (wantFov - this.fov) * (1 - Math.exp(-5 * dt));
    if (Math.abs(cam.fov - this.fov) > 0.02) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }

    this._snap = false;
  }

  // shortest unobstructed distance from pivot along dir (ray vs city AABBs)
  _occlude(from, dir, maxDist) {
    const city = this.game.city;
    if (!city || !city.queryObstacles || !city.getGroundHeight) return maxDist;
    let list = null;
    try {
      list = city.queryObstacles(
        from.x + dir.x * maxDist * 0.5,
        from.z + dir.z * maxDist * 0.5,
        maxDist * 0.55 + 2,
      );
    } catch (e) { return maxDist; }
    if (!list || list.length === 0) return maxDist;

    let best = maxDist;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (typeof a.minX !== 'number') continue;
      const cxm = (a.minX + a.maxX) * 0.5, czm = (a.minZ + a.maxZ) * 0.5;
      let gb = city.getGroundHeight(cxm, czm);
      if (!Number.isFinite(gb)) gb = 0;
      const topY = typeof a.height === 'number' ? Math.max(a.height, gb + a.height) : 1000;

      // slab test x / z / y
      let tmin = 0, tmax = best;
      let ok = true;
      for (let axis = 0; axis < 3 && ok; axis++) {
        let o0, d0, lo, hi;
        if (axis === 0) { o0 = from.x; d0 = dir.x; lo = a.minX; hi = a.maxX; }
        else if (axis === 1) { o0 = from.z; d0 = dir.z; lo = a.minZ; hi = a.maxZ; }
        else { o0 = from.y; d0 = dir.y; lo = gb - 20; hi = topY; }
        if (Math.abs(d0) < 1e-7) {
          if (o0 < lo || o0 > hi) ok = false;
        } else {
          let t1 = (lo - o0) / d0, t2 = (hi - o0) / d0;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          if (t1 > tmin) tmin = t1;
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) ok = false;
        }
      }
      if (ok && tmin > 0.05 && tmin < best) best = Math.max(MIN_DIST, tmin - 0.35);
    }
    return best;
  }
}
