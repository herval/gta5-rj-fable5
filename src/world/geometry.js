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
// Origin at base center. Pushes triangle soup into `sink` {pos,nor,uv,col}.
//
// Baked vertex AO (the anti-"low poly" pass): `tint` [r,g,b] is the building's
// paint job; on top of it every wall gets a darkened ground-contact band, softly
// shaded corner columns, and a gentle top-lit gradient, so no facade reads as a
// single flat color. opts:
//   groundAO  bottom-band darkening (default 0.60)
//   bandH     contact band height in meters (default 3.2, clamped to 45% of h)
//   cornerAO  corner-column shade (default 0.90)
//   topLight  brightness at the roofline (default 1.07)
//   plain     pin ALL UVs to a bare-wall texel + skip column splits (parapets)
export function pushBuildingBox(sink, cx, baseY, cz, w, h, d, cell, tint, opts) {
  const o = opts || {};
  const hw = w / 2, hd = d / 2;
  const perTile = cell * 8; // facade texture holds an 8×8 window grid
  const y0 = baseY, y1 = baseY + h;
  const t0 = tint ? tint[0] : 1, t1 = tint ? tint[1] : 1, t2 = tint ? tint[2] : 1;
  const plain = !!o.plain;
  const groundAO = o.groundAO !== undefined ? o.groundAO : 0.60;
  const topLight = o.topLight !== undefined ? o.topLight : 1.07;
  const cornerAO = o.cornerAO !== undefined ? o.cornerAO : 0.90;
  const bandH = Math.min(o.bandH !== undefined ? o.bandH : 3.2, h * 0.45);
  const yb = y0 + bandH;
  const PU = 0.012, PV = 0.5; // bare-wall texel

  function vert(x, y, z, nx, nz, u, v, s) {
    sink.pos.push(x, y, z);
    sink.nor.push(nx, 0, nz);
    if (plain) sink.uv.push(PU, PV); else sink.uv.push(u, v);
    sink.col.push(t0 * s, t1 * s, t2 * s);
  }
  // quad on the a->b edge between column fractions fa..fb, rows ya..yb2.
  // sa/sb = bottom/top shade, ca/cb = left/right corner shade (multiplied).
  function quad(ax, az, bx, bz, nx, nz, uT, fa, fb, ya, yb2, va, vb, sa, sb, ca, cb) {
    const x0 = ax + (bx - ax) * fa, z0 = az + (bz - az) * fa;
    const x1 = ax + (bx - ax) * fb, z1 = az + (bz - az) * fb;
    vert(x0, ya, z0, nx, nz, uT * fa, va, sa * ca);
    vert(x1, ya, z1, nx, nz, uT * fb, va, sa * cb);
    vert(x1, yb2, z1, nx, nz, uT * fb, vb, sb * cb);
    vert(x0, ya, z0, nx, nz, uT * fa, va, sa * ca);
    vert(x1, yb2, z1, nx, nz, uT * fb, vb, sb * cb);
    vert(x0, yb2, z0, nx, nz, uT * fa, vb, sb * ca);
  }
  function side(ax, az, bx, bz, nx, nz, len) {
    const uT = len / perTile;
    if (plain) {
      quad(ax, az, bx, bz, nx, nz, uT, 0, 1, y0, y1, 0, h / perTile, 1, 1, 1, 1);
      return;
    }
    const vm = bandH / perTile, vh = h / perTile;
    const ef = Math.min(0.18, 1.6 / len); // corner strip ≤ 1.6m
    const colsSpec = [[0, ef, cornerAO, 1], [ef, 1 - ef, 1, 1], [1 - ef, 1, 1, cornerAO]];
    for (let k = 0; k < 3; k++) {
      const fa = colsSpec[k][0], fb = colsSpec[k][1], ca = colsSpec[k][2], cb = colsSpec[k][3];
      quad(ax, az, bx, bz, nx, nz, uT, fa, fb, y0, yb, 0, vm, groundAO, 1, ca, cb);
      quad(ax, az, bx, bz, nx, nz, uT, fa, fb, yb, y1, vm, vh, 1, topLight, ca, cb);
    }
  }
  side(cx - hw, cz + hd, cx + hw, cz + hd, 0, 1, w);   // +Z
  side(cx + hw, cz - hd, cx - hw, cz - hd, 0, -1, w);  // -Z
  side(cx + hw, cz + hd, cx + hw, cz - hd, 1, 0, d);   // +X
  side(cx - hw, cz - hd, cx - hw, cz + hd, -1, 0, d);  // -X
  // top face — pin to plain-wall pixel, lifted a touch (sun-baked roof slab)
  {
    const { pos, nor, uv, col } = sink;
    pos.push(cx - hw, y1, cz - hd, cx - hw, y1, cz + hd, cx + hw, y1, cz + hd);
    pos.push(cx - hw, y1, cz - hd, cx + hw, y1, cz + hd, cx + hw, y1, cz - hd);
    const rs = plain ? 1 : topLight * 0.98;
    for (let i = 0; i < 6; i++) {
      nor.push(0, 1, 0);
      uv.push(PU, PV);
      col.push(t0 * rs, t1 * rs, t2 * rs);
    }
  }
}

export function sinkToGeometry(sink) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(sink.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(sink.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(sink.uv, 2));
  if (sink.col && sink.col.length) {
    g.setAttribute('color', new THREE.Float32BufferAttribute(sink.col, 3));
  }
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

// Bake a loaded GLB model (Object3D tree of meshes with flat-color materials)
// into ONE non-indexed BufferGeometry with material colors written into a
// vertex color attribute — ready for InstancedMesh + a single
// MeshStandardMaterial({vertexColors:true}). Node transforms are applied.
export function bakeModelToGeometry(model, tint) {
  model.updateMatrixWorld(true);
  const pos = [], nor = [], uv = [], col = [];
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    const vc = g.attributes.color; // Google-Blocks-style models carry COLOR_0
    nm.getNormalMatrix(o.matrixWorld);
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const groups = g.groups && g.groups.length
      ? g.groups
      : [{ start: 0, count: p.count, materialIndex: 0 }];
    for (const grp of groups) {
      const m = mats[grp.materialIndex] || mats[0];
      let r = 1, gg = 1, b = 1;
      if (m && m.color) { r = m.color.r; gg = m.color.g; b = m.color.b; }
      if (tint) { r *= tint.r; gg *= tint.g; b *= tint.b; }
      const end = Math.min(p.count, grp.start + grp.count);
      for (let i = grp.start; i < end; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
        nor.push(v.x, v.y, v.z);
        uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
        if (vc) col.push(r * vc.getX(i), gg * vc.getY(i), b * vc.getZ(i));
        else col.push(r, gg, b);
      }
    }
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}
