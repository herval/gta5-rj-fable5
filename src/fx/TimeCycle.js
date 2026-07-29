import * as THREE from 'three';

// ─── The Rio light script ────────────────────────────────────────────────────
// A keyframed palette describing the whole 24h cycle: sky gradient stops,
// sun/moon light, hemisphere fill, fog range, tone-mapping exposure and the
// warm forward-scatter strength that makes golden hour glow.
// All values are interpolated with smootherstep between neighbouring keys.
// Times are hours [0, 24). The 17–18h window is the money shot.

function C(hex) { return new THREE.Color(hex); }

const KEYS = [
  { // deep night — indigo, moonlit
    t: 0.0,
    zenith: C(0x060a1c), mid: C(0x0d1732), horizon: C(0x1c2b50),
    sun: C(0xbfd2ff), sunI: 0.32,
    hemiSky: C(0x243259), hemiGround: C(0x0c1018), hemiI: 0.30,
    cloud: C(0x27324e),
    exposure: 0.80, scatter: 0.00, fogNear: 140, fogFar: 1500,
  },
  { // late night — the sky barely starts lifting
    t: 4.6,
    zenith: C(0x081026), mid: C(0x121d3c), horizon: C(0x28375c),
    sun: C(0xbfd2ff), sunI: 0.30,
    hemiSky: C(0x2a3862), hemiGround: C(0x0e1119), hemiI: 0.30,
    cloud: C(0x2c3654),
    exposure: 0.82, scatter: 0.05, fogNear: 150, fogFar: 1550,
  },
  { // dawn — pink light spills over the ocean before the sun shows
    t: 5.6,
    zenith: C(0x27356b), mid: C(0x7c5a86), horizon: C(0xf28f7c),
    sun: C(0xffb98c), sunI: 0.50,
    hemiSky: C(0x6a6494), hemiGround: C(0x33261f), hemiI: 0.42,
    cloud: C(0xe89ba8),
    exposure: 0.90, scatter: 0.60, fogNear: 170, fogFar: 1700,
  },
  { // sunrise — sun climbs out of the Atlantic
    t: 6.4,
    zenith: C(0x476fb0), mid: C(0xf0a37c), horizon: C(0xffcf9a),
    sun: C(0xffd9a6), sunI: 1.70,
    hemiSky: C(0x9fb4d8), hemiGround: C(0x574434), hemiI: 0.55,
    cloud: C(0xffc7a0),
    exposure: 1.00, scatter: 0.70, fogNear: 220, fogFar: 2100,
  },
  { // morning — clean and bright
    t: 8.5,
    zenith: C(0x2f7ecb), mid: C(0x84c1e8), horizon: C(0xd6ecf2),
    sun: C(0xfff0d2), sunI: 2.70,
    hemiSky: C(0xbcd9f2), hemiGround: C(0x83937c), hemiI: 0.70,
    cloud: C(0xffffff),
    exposure: 1.05, scatter: 0.12, fogNear: 300, fogFar: 2600,
  },
  { // midday — saturated tropical blue, hard light
    t: 12.0,
    zenith: C(0x1e6fd6), mid: C(0x6fc0ee), horizon: C(0xdcf2f6),
    sun: C(0xfff6e4), sunI: 3.00,
    hemiSky: C(0xcfe6ff), hemiGround: C(0x8fa07e), hemiI: 0.78,
    cloud: C(0xffffff),
    exposure: 1.04, scatter: 0.05, fogNear: 320, fogFar: 2700,
  },
  { // afternoon — the light starts leaning warm
    t: 15.8,
    zenith: C(0x2e74c2), mid: C(0x86c0e0), horizon: C(0xe8e9cd),
    sun: C(0xffe9c0), sunI: 2.70,
    hemiSky: C(0xc4dcf0), hemiGround: C(0x8d977a), hemiI: 0.68,
    cloud: C(0xfff4e0),
    exposure: 1.07, scatter: 0.30, fogNear: 280, fogFar: 2400,
  },
  { // golden hour begins — everything turns amber
    t: 17.0,
    zenith: C(0x5878b4), mid: C(0xf0a868), horizon: C(0xffd9a2),
    sun: C(0xffc470), sunI: 2.55,
    hemiSky: C(0xe8c8a0), hemiGround: C(0x7a604a), hemiI: 0.62,
    cloud: C(0xffd9b0),
    exposure: 1.11, scatter: 0.60, fogNear: 240, fogFar: 2100,
  },
  { // GOLDEN PEAK — long amber light, the postcard
    t: 17.9,
    zenith: C(0x6b6ba6), mid: C(0xff8d4e), horizon: C(0xffb36e),
    sun: C(0xff8f42), sunI: 2.35,
    hemiSky: C(0xffca92), hemiGround: C(0x6e5140), hemiI: 0.58,
    cloud: C(0xffb384),
    exposure: 1.15, scatter: 1.00, fogNear: 200, fogFar: 1900,
  },
  { // sunset fire — rose band over the hills
    t: 18.6,
    zenith: C(0x3f3f7e), mid: C(0xd85b6a), horizon: C(0xff7442),
    sun: C(0xff6530), sunI: 1.20,
    hemiSky: C(0xc08579), hemiGround: C(0x463732), hemiI: 0.48,
    cloud: C(0xe07a70),
    exposure: 1.04, scatter: 1.00, fogNear: 180, fogFar: 1700,
  },
  { // dusk — deep rose dies into indigo, moon takes over
    t: 19.4,
    zenith: C(0x1b2350), mid: C(0x51396e), horizon: C(0x91486a),
    sun: C(0xa9b6e8), sunI: 0.34,
    hemiSky: C(0x3b3f6e), hemiGround: C(0x18141c), hemiI: 0.36,
    cloud: C(0x4a3f60),
    exposure: 0.90, scatter: 0.50, fogNear: 160, fogFar: 1600,
  },
  { // night settled
    t: 20.6,
    zenith: C(0x060a1c), mid: C(0x0d1732), horizon: C(0x1c2b50),
    sun: C(0xbfd2ff), sunI: 0.32,
    hemiSky: C(0x243259), hemiGround: C(0x0c1018), hemiI: 0.30,
    cloud: C(0x27324e),
    exposure: 0.80, scatter: 0.00, fogNear: 140, fogFar: 1500,
  },
];

export class TimeCycle {
  constructor() {
    // Preallocated output — colors are mutated in place every frame, so other
    // modules may hold references to them (the sky shader uniforms do).
    this.out = {
      zenith: new THREE.Color(),
      mid: new THREE.Color(),
      horizon: new THREE.Color(),
      sun: new THREE.Color(),
      hemiSky: new THREE.Color(),
      hemiGround: new THREE.Color(),
      cloud: new THREE.Color(),
      sunI: 1, hemiI: 0.7, exposure: 1.05, scatter: 0,
      fogNear: 300, fogFar: 2600,
    };
  }

  evaluate(timeOfDay) {
    const n = KEYS.length;
    let t = timeOfDay % 24;
    if (t < 0) t += 24;

    let i = n - 1;
    for (let k = 0; k < n; k++) {
      if (KEYS[k].t <= t) i = k;
      else break;
    }
    const a = KEYS[i];
    const b = KEYS[(i + 1) % n];
    let span = b.t - a.t;
    if (span <= 0) span += 24;
    let f = (t - a.t) / span;
    if (f < 0) f = 0; else if (f > 1) f = 1;
    f = f * f * f * (f * (f * 6 - 15) + 10); // smootherstep

    const o = this.out;
    o.zenith.lerpColors(a.zenith, b.zenith, f);
    o.mid.lerpColors(a.mid, b.mid, f);
    o.horizon.lerpColors(a.horizon, b.horizon, f);
    o.sun.lerpColors(a.sun, b.sun, f);
    o.hemiSky.lerpColors(a.hemiSky, b.hemiSky, f);
    o.hemiGround.lerpColors(a.hemiGround, b.hemiGround, f);
    o.cloud.lerpColors(a.cloud, b.cloud, f);
    o.sunI = a.sunI + (b.sunI - a.sunI) * f;
    o.hemiI = a.hemiI + (b.hemiI - a.hemiI) * f;
    o.exposure = a.exposure + (b.exposure - a.exposure) * f;
    o.scatter = a.scatter + (b.scatter - a.scatter) * f;
    o.fogNear = a.fogNear + (b.fogNear - a.fogNear) * f;
    o.fogFar = a.fogFar + (b.fogFar - a.fogFar) * f;
    return o;
  }
}
