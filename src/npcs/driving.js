// Shared AI driving helpers (traffic + police). No allocations in hot paths.

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// heading convention (CONTRACT): 0 = +Z, forward = (sin h, 0, cos h)
export function steerToward(v, tx, tz, gain) {
  const dx = tx - v.position.x, dz = tz - v.position.z;
  const desired = Math.atan2(dx, dz);
  const err = wrapAngle(desired - v.heading);
  let s = err * (gain || 1.6);
  if (v.speed < -0.5) s = -s; // reversing: steer mirrors
  v.controls.steer = Math.max(-1, Math.min(1, s));
  return err;
}

export function speedControl(v, targetSpeed) {
  const dv = targetSpeed - v.speed;
  if (targetSpeed < 0.25 && Math.abs(v.speed) < 2.5) {
    // hold the stop — don't creep
    v.controls.throttle = 0;
    v.controls.brake = 0.6;
  } else if (dv > 0.3) {
    v.controls.throttle = Math.min(0.9, dv * 0.35);
    v.controls.brake = 0;
  } else if (dv < -1.2) {
    v.controls.throttle = 0;
    v.controls.brake = Math.min(1, -dv * 0.28);
  } else {
    v.controls.throttle = Math.max(0, dv * 0.2);
    v.controls.brake = 0;
  }
  v.controls.handbrake = false;
}

// distance to nearest blocker ahead in our lane, Infinity if clear.
// `list` is vehicles.list; playerPos checked too when player is on foot.
export function aheadClearance(v, list, playerPos, playerOnFoot) {
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  const rx = fz, rz = -fx;
  let best = Infinity;
  const range = 7 + Math.abs(v.speed) * 1.3;
  if (list) {
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o === v || !o.position) continue;
      const dx = o.position.x - v.position.x, dz = o.position.z - v.position.z;
      const fwd = dx * fx + dz * fz;
      if (fwd < 1 || fwd > range) continue;
      const lat = dx * rx + dz * rz;
      if (Math.abs(lat) > 2.7) continue;
      if (fwd < best) best = fwd;
    }
  }
  if (playerOnFoot && playerPos) {
    const dx = playerPos.x - v.position.x, dz = playerPos.z - v.position.z;
    const fwd = dx * fx + dz * fz;
    if (fwd > 0.5 && fwd < range) {
      const lat = dx * rx + dz * rz;
      if (Math.abs(lat) < 2.4 && fwd < best) best = fwd;
    }
  }
  return best;
}

// Stuck detection + reverse recovery. entry needs {stuckT, revT} fields.
// Returns true while the recovery is driving the vehicle.
export function stuckRecovery(entry, v, dt, wantsMove) {
  if (entry.revT > 0) {
    entry.revT -= dt;
    v.controls.throttle = -0.65;
    v.controls.brake = 0;
    v.controls.steer = entry.revSteer || 0.6;
    v.controls.handbrake = false;
    if (entry.revT <= 0) entry.stuckT = 0;
    return true;
  }
  if (wantsMove && Math.abs(v.speed) < 0.6) {
    entry.stuckT += dt;
    if (entry.stuckT > 2.2) {
      entry.revT = 1.15;
      entry.stuckT = 0;
      entry.revSteer = v.controls.steer >= 0 ? -0.7 : 0.7; // latch once
    }
  } else {
    entry.stuckT = Math.max(0, entry.stuckT - dt * 2);
  }
  return false;
}

// true when a static obstacle AABB overlaps (x,z) within `margin`
export function groundBlocked(city, x, z, margin) {
  if (!city || typeof city.queryObstacles !== 'function') return false;
  let boxes;
  try { boxes = city.queryObstacles(x, z, margin + 0.4); } catch (e) { return false; }
  if (!boxes) return false;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (x > b.minX - margin && x < b.maxX + margin && z > b.minZ - margin && z < b.maxZ + margin) return true;
  }
  return false;
}

// lane-offset target point for edge a→b (drive on the right)
export function laneTarget(a, b, lane, out) {
  let dx = b.x - a.x, dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len; dz /= len;
  out.x = b.x + dz * lane;  // right of travel = (cos, -sin) → (dz, -dx)
  out.z = b.z - dx * lane;
  return out;
}
