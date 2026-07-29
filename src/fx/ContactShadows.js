import * as THREE from 'three';

// ─── ContactShadows — soft blob shadows that glue things to the ground ──────
// One InstancedMesh of ground-hugging quads with a procedural radial falloff
// (no texture): an oval under every nearby vehicle (sized per type, rotated
// to its heading) and a disc under the player. Ground-snapped via
// city.getGroundHeight, faded + spread with height, skipped over water.
// 1 draw call, ≤ MAX_BLOBS quads (≈80 tris), zero per-frame allocation.

const MAX_BLOBS = 40;
const CULL_DIST2 = 160 * 160; // beyond this a blob is subpixel anyway

// footprint (length, width) per vehicle type — slightly generous for penumbra
const SIZES = {
  sedan: [5.0, 2.4],
  hatch: [4.4, 2.3],
  taxi: [5.0, 2.4],
  police: [5.1, 2.4],
  bus: [11.0, 3.1],
  kombi: [5.6, 2.5],
  moto: [2.6, 1.1],
};
const DEFAULT_SIZE = [5.0, 2.4];

const BLOB_VERT = /* glsl */ `
varying vec2 vUv;
varying float vStrength;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING_COLOR
    vStrength = instanceColor.r;
  #else
    vStrength = 1.0;
  #endif
  vec3 p = position;
  #ifdef USE_INSTANCING
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  #else
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  #endif
}
`;

const BLOB_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying float vStrength;
void main() {
  float dist = length(vUv - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.30, 1.0, dist);
  a *= a; // squared falloff → dense center, feathered rim
  gl_FragColor = vec4(uColor, a * vStrength * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const NOOP_RAYCAST = function raycastNoop() {};
const UP = new THREE.Vector3(0, 1, 0);

export class ContactShadows {
  constructor(game) {
    this.game = game;

    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2); // flat on the ground, +X = blob length axis

    this.uniforms = {
      uColor: { value: new THREE.Color(0.012, 0.014, 0.02) }, // near-black, cool
      uOpacity: { value: 0.46 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: BLOB_VERT,
      fragmentShader: BLOB_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_BLOBS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // allocate instanceColor up-front so the shader compiles with it
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BLOBS * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 4; // after opaque ground, before particles (11/12)
    this.mesh.raycast = NOOP_RAYCAST;
    game.scene.add(this.mesh);

    // temps — zero per-frame allocation
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  // night 0..1 — blobs read a touch stronger once the sun (and its real
  // shadows) are gone, so things stay grounded under streetlight.
  update(night) {
    const g = this.game;
    const city = g.city;
    const cam = g.camera;
    if (!city || !city.getGroundHeight || !cam) { this.mesh.count = 0; return; }

    this.uniforms.uOpacity.value = 0.44 + 0.10 * night;

    const im = this.mesh.instanceMatrix;
    const ic = this.mesh.instanceColor;
    const cx = cam.position.x, cz = cam.position.z;
    let n = 0;

    // ── player (on foot only — in a vehicle the vehicle blob covers it) ──
    const player = g.player;
    if (player && player.position && !player.inVehicle) {
      n = this._place(n, player.position.x, player.position.y, player.position.z,
        0, 1.1, 1.1, 0.85, city);
    }

    // ── vehicles ──
    const list = g.vehicles && g.vehicles.list;
    if (list) {
      for (let i = 0; i < list.length && n < MAX_BLOBS; i++) {
        const v = list[i];
        if (!v || !v.position) continue;
        const dx = v.position.x - cx, dz = v.position.z - cz;
        if (dx * dx + dz * dz > CULL_DIST2) continue;
        const size = SIZES[v.type] || DEFAULT_SIZE;
        n = this._place(n, v.position.x, v.position.y, v.position.z,
          v.heading || 0, size[0], size[1], 1.0, city);
      }
    }

    this.mesh.count = n;
    if (n > 0) {
      im.needsUpdate = true;
      ic.needsUpdate = true;
    }
  }

  _place(n, x, y, z, heading, len, wid, strength, city) {
    const gh = city.getGroundHeight(x, z);
    if (gh < -0.45) return n; // over water — no blob on the waves
    // pivot tolerance: chassis/hip pivots sit ~0.5-1 m above ground, so the
    // first 0.8 m counts as "grounded" before the blob starts fading/spreading
    const h = Math.max(0, y - gh - 0.8);
    if (y - gh < -1.5 || h > 4.5) return n; // fell through / airborne — no blob
    const fade = 1 - h / 4.5;
    const spread = 1 + h * 0.10; // shadow spreads as things jump

    // vehicle heading 0 = +Z (contract), so length rides the Z axis
    this._q.setFromAxisAngle(UP, heading);
    this._p.set(x, gh + 0.05, z);
    this._s.set(wid * spread, 1, len * spread);
    this._m.compose(this._p, this._q, this._s);
    this.mesh.setMatrixAt(n, this._m);
    const a = strength * fade * fade;
    this.mesh.instanceColor.setXYZ(n, a, a, a);
    return n + 1;
  }
}
