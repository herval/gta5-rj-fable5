// Per-type procedural bodies — low-poly but handsome, Rio flavor.
// Every build is cached per (type|variant): geometry is SHARED, materials are per-vehicle.
import { part, box, cyl, prism, mergeParts } from './meshLib.js';

const CHROME = 0xc9ced6, GLASS = 0x16222e, DARK = 0x23262b;
const SEDAN_COLORS = [0xb3273b, 0x2b62b8, 0x2f9e6e, 0xd8d2c4, 0x40424a];
const HATCH_COLORS = [0xe4572e, 0x18b5b0, 0xf2c14e, 0x8e44ad, 0xf5f1e8];
const KOMBI_COLORS = [0x2fa8a0, 0xe8743b, 0x5aa9e6];
const MOTO_COLORS = [0xd92b2b, 0x2b7bd9, 0x22c55e];

function lightsGeo(spots) {
  // spots: [{w,h,x,y,z}] — white vertex color, material color drives on/off glow
  return mergeParts(spots.map((s) => part(box(s.w, s.h, 0.07), 0xffffff, s.x, s.y, s.z)));
}

// Shared sedan-ish shell; extras() may push more parts. Used by sedan/taxi/police.
function sedanShell(paint, extraParts = []) {
  const parts = [
    part(box(1.84, 0.52, 4.55), paint, 0, 0.56, 0),
    part(box(1.86, 0.2, 4.6), paint, 0, 0.33, 0, 0, 0, 0, 0.5),           // dark rocker
    part(prism(1.7, 2.5, 0.5, 0.62, 0.5, 1.48), GLASS, 0, 0.82, -0.15),   // glasshouse
    part(box(1.44, 0.07, 1.36), paint, 0, 1.35, -0.21, 0, 0, 0, 0.94),    // roof
    part(box(1.88, 0.15, 0.2), CHROME, 0, 0.4, 2.26),                     // bumpers
    part(box(1.88, 0.15, 0.2), CHROME, 0, 0.4, -2.26),
    part(box(1.1, 0.15, 0.06), DARK, 0, 0.66, 2.28),                      // grille
    part(box(0.09, 0.08, 0.2), CHROME, -0.97, 0.98, 0.82),                // mirrors
    part(box(0.09, 0.08, 0.2), CHROME, 0.97, 0.98, 0.82),
    ...extraParts,
  ];
  return {
    bodyGeo: mergeParts(parts),
    headGeo: lightsGeo([{ w: 0.36, h: 0.14, x: -0.6, y: 0.66, z: 2.29 }, { w: 0.36, h: 0.14, x: 0.6, y: 0.66, z: 2.29 }]),
    tailGeo: lightsGeo([{ w: 0.42, h: 0.13, x: -0.58, y: 0.68, z: -2.29 }, { w: 0.42, h: 0.13, x: 0.58, y: 0.68, z: -2.29 }]),
    wheels: [
      { x: -0.8, y: 0.33, z: 1.4, r: 0.33, w: 0.24, steer: true },
      { x: 0.8, y: 0.33, z: 1.4, r: 0.33, w: 0.24, steer: true },
      { x: -0.8, y: 0.33, z: -1.4, r: 0.33, w: 0.24, steer: false },
      { x: 0.8, y: 0.33, z: -1.4, r: 0.33, w: 0.24, steer: false },
    ],
    dims: { w: 1.88, l: 4.6, h: 1.39, roofY: 1.39 },
  };
}

const BUILDERS = {
  sedan(variant) { return sedanShell(SEDAN_COLORS[variant % SEDAN_COLORS.length]); },

  taxi() {
    const b = sedanShell(0xf6b40a, [
      part(box(1.9, 0.09, 4.2), 0x1d4ed8, 0, 0.72, 0),   // Rio blue side stripe
    ]);
    b.extras = { signY: 1.5 };
    return b;
  },

  police() {
    const b = sedanShell(0xf1f3f4, [
      part(box(1.5, 0.06, 1.0), 0x14337d, 0, 0.85, 1.55),   // hood patch
      part(box(1.9, 0.3, 2.0), 0x14337d, 0, 0.66, -0.1),    // door band
      part(box(1.5, 0.06, 0.8), 0x14337d, 0, 0.85, -1.85),  // trunk patch
    ]);
    b.extras = { barY: 1.44 };
    return b;
  },

  hatch(variant) {
    const paint = HATCH_COLORS[variant % HATCH_COLORS.length];
    return {
      bodyGeo: mergeParts([
        part(box(1.76, 0.5, 3.85), paint, 0, 0.54, 0),
        part(box(1.78, 0.2, 3.9), paint, 0, 0.32, 0, 0, 0, 0, 0.5),
        part(prism(1.62, 2.25, 0.52, 0.6, 0.16, 1.42), GLASS, 0, 0.79, -0.34),
        part(box(1.38, 0.07, 1.44), paint, 0, 1.34, -0.56, 0, 0, 0, 0.94),
        part(box(1.8, 0.14, 0.18), CHROME, 0, 0.38, 1.9),
        part(box(1.8, 0.14, 0.18), CHROME, 0, 0.38, -1.9),
        part(box(1.0, 0.14, 0.06), DARK, 0, 0.62, 1.92),
        part(box(0.09, 0.07, 0.18), CHROME, -0.93, 0.94, 0.55),
        part(box(0.09, 0.07, 0.18), CHROME, 0.93, 0.94, 0.55),
      ]),
      headGeo: lightsGeo([{ w: 0.32, h: 0.14, x: -0.56, y: 0.62, z: 1.94 }, { w: 0.32, h: 0.14, x: 0.56, y: 0.62, z: 1.94 }]),
      tailGeo: lightsGeo([{ w: 0.3, h: 0.16, x: -0.56, y: 0.72, z: -1.94 }, { w: 0.3, h: 0.16, x: 0.56, y: 0.72, z: -1.94 }]),
      wheels: [
        { x: -0.76, y: 0.31, z: 1.22, r: 0.31, w: 0.22, steer: true },
        { x: 0.76, y: 0.31, z: 1.22, r: 0.31, w: 0.22, steer: true },
        { x: -0.76, y: 0.31, z: -1.22, r: 0.31, w: 0.22, steer: false },
        { x: 0.76, y: 0.31, z: -1.22, r: 0.31, w: 0.22, steer: false },
      ],
      dims: { w: 1.8, l: 3.9, h: 1.38, roofY: 1.38 },
    };
  },

  bus() {
    return {
      bodyGeo: mergeParts([
        part(box(2.5, 2.3, 11), 0xe9e7de, 0, 1.7, 0),
        part(box(2.46, 0.5, 11), 0x3c4046, 0, 0.55, 0),
        part(box(2.54, 0.62, 9.0), GLASS, 0, 2.2, -0.6),                 // side window band
        part(box(2.26, 0.8, 0.1), GLASS, 0, 2.12, 5.48),                 // windshield
        part(box(2.56, 0.16, 10.6), 0xf0a818, 0, 1.5, 0),                // livery stripes
        part(box(2.56, 0.16, 10.6), 0x1b6fb8, 0, 1.28, 0),
        part(box(2.3, 0.1, 10.7), 0xd8d5c9, 0, 2.9, 0),
        part(box(2.5, 0.24, 0.24), 0x2a2d31, 0, 0.48, 5.5),
        part(box(2.5, 0.24, 0.24), 0x2a2d31, 0, 0.48, -5.5),
        part(box(2.0, 0.9, 0.08), 0x2a2d31, 0, 1.1, -5.5),               // engine grille
      ]),
      headGeo: lightsGeo([
        { w: 0.34, h: 0.2, x: -0.9, y: 0.78, z: 5.53 }, { w: 0.34, h: 0.2, x: 0.9, y: 0.78, z: 5.53 },
        { w: 1.5, h: 0.28, x: 0, y: 2.68, z: 5.53 },                     // destination sign glows
      ]),
      tailGeo: lightsGeo([{ w: 0.3, h: 0.3, x: -1.0, y: 0.82, z: -5.53 }, { w: 0.3, h: 0.3, x: 1.0, y: 0.82, z: -5.53 }]),
      wheels: [
        { x: -1.02, y: 0.52, z: 3.5, r: 0.52, w: 0.36, steer: true },
        { x: 1.02, y: 0.52, z: 3.5, r: 0.52, w: 0.36, steer: true },
        { x: -1.02, y: 0.52, z: -3.5, r: 0.52, w: 0.36, steer: false },
        { x: 1.02, y: 0.52, z: -3.5, r: 0.52, w: 0.36, steer: false },
      ],
      dims: { w: 2.56, l: 11, h: 2.95, roofY: 2.95 },
    };
  },

  kombi(variant) {
    const paint = KOMBI_COLORS[variant % KOMBI_COLORS.length];
    return {
      bodyGeo: mergeParts([
        part(box(1.84, 0.72, 4.35), paint, 0, 0.72, 0),
        part(box(1.84, 0.76, 4.35), 0xf3ecda, 0, 1.46, 0),
        part(box(1.7, 0.09, 4.1), 0xf3ecda, 0, 1.88, 0, 0, 0, 0, 0.93),
        part(box(1.6, 0.5, 0.07), GLASS, 0, 1.52, 2.16),                 // windshield
        part(box(1.88, 0.42, 2.9), GLASS, 0, 1.52, -0.45),               // side windows
        part(box(1.86, 0.14, 0.2), CHROME, 0, 0.4, 2.2),
        part(box(1.86, 0.14, 0.2), CHROME, 0, 0.4, -2.2),
        part(cyl(0.09, 0.09, 0.06, 10), CHROME, 0, 1.1, 2.19, Math.PI / 2, 0, 0),  // VW-ish badge
        part(box(0.46, 0.05, 2.5), 0xff7059, 0, 2.0, 0),                 // surfboard!
        part(box(0.1, 0.06, 2.5), 0xfff4e8, 0, 2.0, 0),
        part(box(1.0, 0.06, 0.09), DARK, 0, 1.94, 0.8),                  // roof racks
        part(box(1.0, 0.06, 0.09), DARK, 0, 1.94, -0.8),
      ]),
      headGeo: lightsGeo([{ w: 0.22, h: 0.22, x: -0.6, y: 1.32, z: 2.2 }, { w: 0.22, h: 0.22, x: 0.6, y: 1.32, z: 2.2 }]),
      tailGeo: lightsGeo([{ w: 0.2, h: 0.2, x: -0.66, y: 0.72, z: -2.2 }, { w: 0.2, h: 0.2, x: 0.66, y: 0.72, z: -2.2 }]),
      wheels: [
        { x: -0.78, y: 0.35, z: 1.45, r: 0.35, w: 0.26, steer: true },
        { x: 0.78, y: 0.35, z: 1.45, r: 0.35, w: 0.26, steer: true },
        { x: -0.78, y: 0.35, z: -1.45, r: 0.35, w: 0.26, steer: false },
        { x: 0.78, y: 0.35, z: -1.45, r: 0.35, w: 0.26, steer: false },
      ],
      dims: { w: 1.88, l: 4.4, h: 2.05, roofY: 1.92 },
    };
  },

  moto(variant) {
    const paint = MOTO_COLORS[variant % MOTO_COLORS.length];
    return {
      bodyGeo: mergeParts([
        part(box(0.16, 0.12, 1.1), DARK, 0, 0.55, -0.02),                // frame spine
        part(box(0.3, 0.3, 0.5), 0x3a3d42, 0, 0.4, 0.02),                // engine block
        part(prism(0.34, 0.56, 0.2, 0.18, 0.04, 0.22), paint, 0, 0.64, 0.26),  // tank
        part(box(0.3, 0.1, 0.58), 0x141416, 0, 0.66, -0.32),             // seat
        part(prism(0.28, 0.4, 0.14, 0.02, 0.16, 0.18), paint, 0, 0.62, -0.68), // tail cowl
        part(cyl(0.05, 0.06, 0.75, 8), CHROME, 0.14, 0.32, -0.3, Math.PI / 2, 0, 0),  // exhaust
        part(box(0.05, 0.62, 0.05), CHROME, -0.09, 0.52, 0.6, -0.42, 0, 0),   // fork
        part(box(0.05, 0.62, 0.05), CHROME, 0.09, 0.52, 0.6, -0.42, 0, 0),
        part(box(0.52, 0.045, 0.045), DARK, 0, 0.86, 0.42),              // handlebar
        part(box(0.2, 0.24, 0.16), paint, 0, 0.62, 0.5),                 // headlight fairing
      ]),
      headGeo: lightsGeo([{ w: 0.14, h: 0.14, x: 0, y: 0.64, z: 0.56 }]),
      tailGeo: lightsGeo([{ w: 0.12, h: 0.08, x: 0, y: 0.6, z: -0.86 }]),
      wheels: [
        { x: 0, y: 0.31, z: 0.73, r: 0.31, w: 0.12, steer: true },
        { x: 0, y: 0.31, z: -0.72, r: 0.31, w: 0.12, steer: false },
      ],
      dims: { w: 0.7, l: 2.1, h: 1.0, roofY: 1.0 },
    };
  },
};

const cache = new Map();
export function buildBody(type, variant = 0) {
  const key = `${type}|${variant}`;
  if (!cache.has(key)) {
    const builder = BUILDERS[type] || BUILDERS.sedan;
    cache.set(key, builder(variant));
  }
  return cache.get(key);
}
