import * as THREE from 'three';

// ─── Gulls — a lazy wheel of seagulls over Copacabana ───────────────────────
// One InstancedMesh of chevron-shaped birds circling thermal columns along
// the shore. Wings flap by rolling the whole chevron (reads perfectly at
// distance), the flock fades out at night when the audio crickets take over.
// ~14 birds, 2 triangles each, one draw call, no allocations per frame.

const COUNT = 24;

// chevron: two swept-back wing triangles meeting at the body
function gullGeometry() {
  const pos = new Float32Array([
    // left wing (span along x, sweep back along z)
    0, 0, 0.18, -1.05, 0.16, -0.34, 0, 0, -0.14,
    // right wing
    0, 0, 0.18, 0, 0, -0.14, 1.05, 0.16, -0.34,
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export class Gulls {
  constructor(scene, shoreAnchors) {
    // thermal columns the flock orbits — spread along the beach
    this.anchors = shoreAnchors;
    this.mat = new THREE.MeshBasicMaterial({ color: 0xf4f1e8, side: THREE.DoubleSide, transparent: true, opacity: 1 });
    this.mesh = new THREE.InstancedMesh(gullGeometry(), this.mat, COUNT);
    this.mesh.frustumCulled = false;
    this.birds = [];
    for (let i = 0; i < COUNT; i++) {
      const a = this.anchors[i % this.anchors.length];
      this.birds.push({
        ax: a.x + (Math.random() - 0.5) * 40,
        az: a.z + (Math.random() - 0.5) * 60,
        r: 14 + Math.random() * 34,          // orbit radius
        h: 16 + Math.random() * 22,          // altitude
        w: (0.14 + Math.random() * 0.12) * (Math.random() < 0.5 ? 1 : -1), // rad/s
        ph: Math.random() * Math.PI * 2,     // orbit phase
        fl: 2.2 + Math.random() * 1.6,       // flap rate
        fp: Math.random() * Math.PI * 2,     // flap phase
        s: 0.8 + Math.random() * 0.5,
      });
    }
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    scene.add(this.mesh);
  }

  // night 0..1 — gulls roost after dark
  update(dt, elapsed, night) {
    const vis = 1 - Math.min(1, night * 1.6);
    this.mat.opacity = vis;
    this.mesh.visible = vis > 0.03;
    if (!this.mesh.visible) return;
    for (let i = 0; i < COUNT; i++) {
      const b = this.birds[i];
      const t = b.ph + elapsed * b.w;
      const x = b.ax + Math.cos(t) * b.r;
      const z = b.az + Math.sin(t) * b.r;
      const y = b.h + Math.sin(elapsed * 0.5 + b.fp) * 2.2;
      // face along the orbit tangent; glide-flap roll for the wingbeat
      const headingY = -t - (b.w > 0 ? 0 : Math.PI);
      const flap = Math.sin(elapsed * b.fl * Math.PI + b.fp);
      const glide = Math.sin(elapsed * 0.23 + b.fp) > 0.55; // occasional glide
      this._e.set(0, headingY, glide ? 0.1 : flap * 0.55, 'YXZ');
      this._q.setFromEuler(this._e);
      this._p.set(x, y, z);
      this._s.setScalar(b.s);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
