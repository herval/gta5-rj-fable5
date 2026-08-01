// ocean.js — the Atlantic off Copacabana. ShaderMaterial water: gentle swells,
// sun glitter, foam line breathing along the shore. FX animates uniforms.uTime.
import * as THREE from 'three';

export function buildOcean() {
  // The sheet must outrun the fog from ANY on-map vantage (map spans ±1100,
  // camera up to ~300m up, fogFar peaks at 2700, camera.far = 3200): every far
  // edge sits ≥ 2800m from the closest reachable spot, so it is fully fog-
  // swallowed before it can ever silhouette. Vertex density is graded — tight
  // (~10-16m) near the shore/beach where swells are visible, stretching to
  // ~90-130m at the far rim where displacement is faded out anyway.
  const NX = 100, NZ = 180;
  const geo = new THREE.PlaneGeometry(2, 2, NX, NZ);
  geo.rotateX(-Math.PI / 2);
  {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const sx = (pos.getX(i) + 1) / 2; // 0 at the shore side → 1 far out
      const sz = pos.getZ(i);           // -1..1, beach roughly centered
      pos.setX(i, 580 + 3320 * sx * (0.30 + 0.70 * sx * sx)); // x ∈ [580, 3900]
      pos.setZ(i, 4200 * sz * (0.34 + 0.66 * sz * sz));       // z ∈ [-4200, 4200]
    }
  }

  const uniforms = {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.45, 0.55, 0.25).normalize() },
    // refreshed from scene.fog by the renderer because material.fog === true
    fogColor: { value: new THREE.Color(0xdcf2f6) },
    fogNear: { value: 300 },
    fogFar: { value: 2600 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    fog: true, // renderer keeps fogColor/fogNear/fogFar in sync with scene.fog
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      void main() {
        vec3 p = position;
        float t = uTime;
        // Swell displacement fades with camera distance: far cells are coarse,
        // but 0.7m of heave is sub-pixel past ~800m anyway. Shading normals are
        // computed per-fragment, so glitter stays crisp out to the horizon.
        float att = 1.0 - smoothstep(300.0, 850.0, distance(p.xz, cameraPosition.xz));
        if (att > 0.0) {
          float w1 = sin(p.x * 0.055 + t * 1.15);
          float w2 = sin(p.z * 0.042 - t * 0.85 + p.x * 0.01);
          float w3 = sin((p.x + p.z) * 0.10 + t * 1.7);
          p.y += (w1 * 0.34 + w2 * 0.26 + w3 * 0.14) * att;
        }
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uNight;
      uniform vec3 uSunDir;
      uniform vec3 fogColor;
      uniform float fogNear;
      uniform float fogFar;
      varying vec3 vWorld;
      void main() {
        float t = uTime;
        // same shoreline curve as terrain.js
        float shore = 704.0 + 26.0 * sin(vWorld.z * 0.0028) + 14.0 * sin(vWorld.z * 0.0011 + 2.0);
        float d = vWorld.x - shore;

        // analytic wave normal, per fragment (same wave field as the vertex swells)
        float ph1 = vWorld.x * 0.055 + t * 1.15;
        float ph2 = vWorld.z * 0.042 - t * 0.85 + vWorld.x * 0.01;
        float ph3 = (vWorld.x + vWorld.z) * 0.10 + t * 1.7;
        float dx = cos(ph1) * 0.055 * 0.34 + cos(ph3) * 0.10 * 0.14;
        float dz = cos(ph2) * 0.042 * 0.26 + cos(ph3) * 0.10 * 0.14;
        vec3 N = normalize(vec3(-dx * 6.0, 1.0, -dz * 6.0));
        float wave = sin(ph1) * 0.5 + 0.5;

        vec3 shallow = vec3(0.16, 0.62, 0.66);
        vec3 deep    = vec3(0.02, 0.23, 0.42);
        vec3 col = mix(shallow, deep, smoothstep(2.0, 150.0, d));

        // view-dependent sky sheen
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 V = toCam / max(dist, 0.001);
        float fres = pow(1.0 - max(dot(V, N), 0.0), 3.0);
        vec3 sky = mix(vec3(0.55, 0.75, 0.9), vec3(0.06, 0.08, 0.16), uNight);
        col = mix(col, sky, fres * 0.55);

        // sun / moon glitter
        vec3 H = normalize(V + normalize(uSunDir));
        float spec = pow(max(dot(N, H), 0.0), 90.0);
        vec3 sunCol = mix(vec3(1.0, 0.82, 0.55), vec3(0.65, 0.75, 1.0), uNight);
        col += sunCol * spec * (1.4 - uNight * 0.7);

        // cheap animated hash noise — gives every foam band a lacy, granular edge
        float fn = fract(sin(dot(floor(vWorld.xz * vec2(1.4, 2.2)) + floor(t * 2.0) * 0.37,
                                 vec2(127.1, 311.7))) * 43758.5453);
        float fn2 = fract(sin(dot(floor(vWorld.xz * vec2(4.5, 6.0)),
                                  vec2(269.5, 183.3)) + t * 1.3) * 921.271);

        // breathing foam line washing the sand
        float foam = smoothstep(24.0, 3.0, d)
                   * (0.45 + 0.55 * sin(uTime * 1.5 - d * 0.42 + vWorld.z * 0.02));
        foam = clamp(foam, 0.0, 1.0) * smoothstep(-2.0, 1.5, d);
        foam *= 0.75 + 0.5 * fn;

        // breaking wave: a crest line that rolls in from ~45m, whitens as it
        // shoals, and dissolves into the wash zone
        float roll = fract(t * 0.055 - d * 0.011 + 0.15 * sin(vWorld.z * 0.012));
        float crest = smoothstep(0.82, 0.93, roll) * (1.0 - smoothstep(0.93, 1.0, roll));
        float breaker = crest * smoothstep(48.0, 26.0, d) * smoothstep(2.0, 9.0, d);
        breaker *= 0.55 + 0.6 * fn2;

        float allFoam = clamp(foam * 0.8 + breaker * 0.9, 0.0, 0.95);
        col = mix(col, vec3(0.94, 0.97, 0.95), allFoam);

        // whitecap sparkle on swell crests further out
        float cap = smoothstep(0.82, 1.0, wave) * smoothstep(30.0, 80.0, d) * 0.22
                  * (0.6 + 0.8 * fn2);
        col += vec3(cap);

        col *= (1.0 - uNight * 0.62);

        // Distance haze: dissolve into the scene fog well before the sheet's
        // rim (or the camera far plane) so no edge ever shows. fogColor arrives
        // in display space; the dip ramp mirrors the sky dome's below-horizon
        // sea-haze darkening (0.72 in linear ≈ 0.86 in sRGB, over ~0.1 rad),
        // so the ocean melts into the dome from any altitude.
        float dip = clamp(V.y * 10.0, 0.0, 1.0);
        vec3 haze = fogColor * mix(1.0, 0.86, dip);
        col = mix(col, haze, smoothstep(fogNear, fogFar, dist));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'ocean';
  mesh.frustumCulled = false; // huge sheet; let it always draw
  return mesh;
}
