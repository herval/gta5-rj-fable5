// geometry.js — small build-time geometry helpers (merging, ribbons, custom boxes).
import * as THREE from 'three';

// Merge non-indexed position/normal/uv geometries into one BufferGeometry.
// Each entry: THREE.BufferGeometry (will be made non-indexed) with an optional matrix applied.
export function mergeGeoms(entries) {
  const pos = [], nor = [], uv = [];
  const m3 = new THREE.Matrix3();
  const v = new THREE.Vector3();
  for (const e of entries) {
    let g = e.geo.index ? e.geo.toNonIndexed() : e.geo;
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    const mat = e.matrix || null;
    if (mat) m3.getNormalMatrix(mat);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      if (mat) v.applyMatrix4(mat);
      pos.push(v.x, v.y, v.z);
      if (n) {
        v.fromBufferAttribute(n, i);
        if (mat) v.applyMatrix3(m3).normalize();
        nor.push(v.x, v.y, v.z);
      }
      if (u) uv.push(u.getX(i), u.getY(i));
      else uv.push(0, 0);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (nor.length) out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  else out.computeVertexNormals();
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return out;
}

// Building box: 4 side faces UV-tiled so one facade-texture cell ≈ cell meters,
// top face pinned to a tiny plain-wall spot of the texture. No bottom face.
// Origin at base center. Returns triangle soup arrays pushed into `sink` {pos,nor,uv}.
export function pushBuildingBox(sink, cx, baseY, cz, w, h, d, cell) {
  const hw = w / 2, hd = d / 2;
  const perTile = cell * 8; // facade texture holds an 8×8 window grid
  const uW = w / perTile;
  const uD = d / perTile;
  const vH = h / perTile;
  const y0 = baseY, y1 = baseY + h;

  // face helper: quad from a->b horizontally, y0..y1, outward normal (nx,nz), u tiles
  function side(ax, az, bx, bz, nx, nz, uTiles) {
    const { pos, nor, uv } = sink;
    // two triangles, CCW seen from outside
    pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz);
    pos.push(ax, y0, az, bx, y1, bz, ax, y1, az);
    for (let i = 0; i < 6; i++) nor.push(nx, 0, nz);
    uv.push(0, 0, uTiles, 0, uTiles, vH);
    uv.push(0, 0, uTiles, vH, 0, vH);
  }
  side(cx - hw, cz + hd, cx + hw, cz + hd, 0, 1, uW);   // +Z
  side(cx + hw, cz - hd, cx - hw, cz - hd, 0, -1, uW);  // -Z
  side(cx + hw, cz + hd, cx + hw, cz - hd, 1, 0, uD);   // +X
  side(cx - hw, cz - hd, cx - hw, cz + hd, -1, 0, uD);  // -X
  // top face — pin to plain-wall pixel (u,v near 0.01,0.99 of texture)
  {
    const { pos, nor, uv } = sink;
    pos.push(cx - hw, y1, cz - hd, cx - hw, y1, cz + hd, cx + hw, y1, cz + hd);
    pos.push(cx - hw, y1, cz - hd, cx + hw, y1, cz + hd, cx + hw, y1, cz - hd);
    for (let i = 0; i < 6; i++) nor.push(0, 1, 0);
    const u0 = 0.01, v0 = 0.5;
    for (let i = 0; i < 6; i++) uv.push(u0, v0);
  }
}

export function sinkToGeometry(sink) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(sink.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(sink.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(sink.uv, 2));
  return g;
}

// Ribbon draped over a height function along a polyline of {x,z} points.
// width in meters, lift above ground, vScale = meters of path per 1 V tile.
// Returns BufferGeometry with UV u across [0,1], v along length.
export function buildRibbon(points, width, heightFn, lift, vScale) {
  const pos = [], nor = [], uv = [];
  const half = width / 2;
  let vAcc = 0;
  const dirs = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    let dx = b.x - a.x, dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    dirs.push({ x: dx / l, z: dz / l });
  }
  const rows = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i], d = dirs[i];
    const px = -d.z, pz = d.x; // perpendicular
    if (i > 0) vAcc += Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z);
    const lx = p.x + px * half, lz = p.z + pz * half;
    const rx = p.x - px * half, rz = p.z - pz * half;
    rows.push({
      lx, lz, ly: heightFn(lx, lz) + lift,
      rx, rz, ry: heightFn(rx, rz) + lift,
      v: vAcc / vScale,
    });
  }
  for (let i = 0; i < rows.length - 1; i++) {
    const A = rows[i], B = rows[i + 1];
    // quad A->B (left/right), CCW seen from above (+Y normal)
    pos.push(A.lx, A.ly, A.lz, B.lx, B.ly, B.lz, B.rx, B.ry, B.rz);
    pos.push(A.lx, A.ly, A.lz, B.rx, B.ry, B.rz, A.rx, A.ry, A.rz);
    for (let k = 0; k < 6; k++) nor.push(0, 1, 0);
    uv.push(0, A.v, 0, B.v, 1, B.v);
    uv.push(0, A.v, 1, B.v, 1, A.v);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

// Densify a polyline so consecutive points are ≤ step apart.
export function densify(points, step) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(d / step));
    for (let k = 0; k < n; k++) {
      out.push({ x: a.x + (b.x - a.x) * (k / n), z: a.z + (b.z - a.z) * (k / n) });
    }
  }
  out.push(points[points.length - 1]);
  return out;
}
