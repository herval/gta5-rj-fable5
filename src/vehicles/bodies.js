// Per-type procedural bodies — miniature-diorama Rio toy cars.
// Rounded shells (smooth chamfer normals), inset greenhouses with pillars, real glass
// panes over dark interiors (seats + dash visible), chrome bumpers/mirrors/handles,
// wheel-arch shadow discs, door seams, baked vertex AO. Every build is cached per
// (type|variant): geometry is SHARED, materials are per-vehicle.
//
// A build returns:
//   bodyGeo   — opaque merged geometry (paint/chrome/matte/satin via finish UV channel)
//   glassGeo  — transparent panes (tinted vertex colors), null-able
//   lights    — { geo, ranges:{head,tail,barRed,barBlue} } vertex ranges for runtime tint
//   wheels    — [{x,y,z,r,w,steer}] unchanged contract data
//   dims      — {w,l,h,roofY} unchanged values (exit spots, headlight, fire anchor)
import { part, box, cyl, disc, torus, roundedBox, mergeParts, concatGeos, bakeAO, F } from './meshLib.js';

const CHROME = 0xd8dde4, DARK = 0x1a1c20, SEAM = 0x101114, WELL = 0x0b0c0e;
const CABIN = 0x1b1e24, SEAT = 0x303540, DASH = 0x121418;
const GLASS_FRONT = 0x9cc3d4, GLASS_SIDE = 0x7ba6b8;
const SEDAN_COLORS = [0xa32338, 0x2a5cae, 0x2f9e6e, 0xd8d2c4, 0x3d3f47];
const SEDAN_ROOFS = [0xf2ecda, 0x2a5cae, 0xf2ecda, 0xd8d2c4, 0x3d3f47]; // some two-tone
const HATCH_COLORS = [0xe4572e, 0x18b5b0, 0xf2c14e, 0x8e44ad, 0xf5f1e8];
const HATCH_ROOFS = [0xf5f1e8, 0x18b5b0, 0x272a30, 0xf5f1e8, 0xe4572e];
const KOMBI_COLORS = [0x2fa8a0, 0xe8743b, 0x5aa9e6];
const MOTO_COLORS = [0xd92b2b, 0x2b7bd9, 0x22c55e];

// Merge per-kind light parts, concatenate, remember vertex ranges for runtime painting.
function buildLights(kinds) {
  const ranges = {};
  const geos = [];
  let off = 0;
  for (const k of Object.keys(kinds)) {
    const parts = kinds[k];
    if (!parts || parts.length === 0) continue;
    const g = mergeParts(parts);
    const n = g.attributes.position.count;
    ranges[k] = [off, off + n];
    geos.push(g);
    off += n;
  }
  return { geo: concatGeos(geos), ranges };
}

const lightBox = (w, h, x, y, z, d = 0.07) => part(box(w, h, d), 0xffffff, x, y, z);
const lightCyl = (r, x, y, z, d = 0.05) => part(cyl(r, r, d, 10), 0xffffff, x, y, z, Math.PI / 2, 0, 0);

// Wheel-arch illusion: near-black half disc flush on the body side + shadow box inboard.
function arches(parts, xSide, y, zs, r) {
  for (const z of zs) {
    parts.push(
      part(disc(r, 10, 0, Math.PI), WELL, xSide, y, z, 0, Math.PI / 2, 0, 1, F.MATTE),
      part(disc(r, 10, 0, Math.PI), WELL, -xSide, y, z, 0, -Math.PI / 2, 0, 1, F.MATTE),
    );
  }
}

// ---------------------------------------------------------------------------
// Shared sedan-ish construction — used by sedan/taxi/police.
function sedanShell(paint, opt = {}) {
  const roofC = opt.roof ?? paint;
  const parts = [
    // pontoon shell + rocker
    part(roundedBox(1.84, 0.55, 4.56, 0.11, 6, 1 / 3), paint, 0, 0.605, 0),
    part(box(1.7, 0.13, 3.1), 0x17181b, 0, 0.3, 0, 0, 0, 0, 1, F.MATTE),
    // greenhouse: pillars + cant rails + roof (inset from body sides)
    part(box(0.075, 0.5, 0.09), roofC, -0.72, 1.1, 0.55, -0.62, 0, 0),
    part(box(0.075, 0.5, 0.09), roofC, 0.72, 1.1, 0.55, -0.62, 0, 0),
    part(box(0.03, 0.42, 0.08), DARK, -0.75, 1.08, -0.28, 0, 0, 0, 1, F.MATTE),
    part(box(0.03, 0.42, 0.08), DARK, 0.75, 1.08, -0.28, 0, 0, 0, 1, F.MATTE),
    part(box(0.075, 0.48, 0.09), roofC, -0.72, 1.09, -1.44, 0.68, 0, 0),
    part(box(0.075, 0.48, 0.09), roofC, 0.72, 1.09, -1.44, 0.68, 0, 0),
    part(box(0.07, 0.06, 1.66), roofC, -0.73, 1.31, -0.42),
    part(box(0.07, 0.06, 1.66), roofC, 0.73, 1.31, -0.42),
    part(roundedBox(1.42, 0.09, 1.62, 0.04), roofC, 0, 1.335, -0.42),
    // interior hint (visible through glass)
    part(box(1.44, 0.16, 2.14), CABIN, 0, 0.92, -0.38, 0, 0, 0, 1, F.MATTE),
    part(box(1.4, 0.15, 0.35), DASH, 0, 1.02, 0.5, 0, 0, 0, 1, F.MATTE),
    part(cyl(0.105, 0.105, 0.025, 10), 0x0e1013, -0.38, 1.08, 0.4, 1.35, 0, 0, 1, F.MATTE),
    part(box(0.5, 0.13, 0.5), SEAT, -0.38, 1.02, -0.05, 0, 0, 0, 1, F.MATTE),
    part(box(0.5, 0.13, 0.5), SEAT, 0.38, 1.02, -0.05, 0, 0, 0, 1, F.MATTE),
    part(box(0.5, 0.3, 0.09), SEAT, -0.38, 1.11, -0.33, 0.2, 0, 0, 1, F.MATTE),
    part(box(0.5, 0.3, 0.09), SEAT, 0.38, 1.11, -0.33, 0.2, 0, 0, 1, F.MATTE),
    part(box(1.3, 0.12, 0.45), SEAT, 0, 1.0, -0.85, 0, 0, 0, 0.85, F.MATTE),
    part(box(1.3, 0.26, 0.08), SEAT, 0, 1.08, -1.12, 0.25, 0, 0, 0.85, F.MATTE),
    // chrome kit: bumpers, grille + slats, mirrors, handles, belt trim
    part(roundedBox(1.9, 0.15, 0.26, 0.055), CHROME, 0, 0.42, 2.22, 0, 0, 0, 1, F.CHROME),
    part(roundedBox(1.9, 0.15, 0.26, 0.055), CHROME, 0, 0.42, -2.22, 0, 0, 0, 1, F.CHROME),
    part(box(1.06, 0.17, 0.05), DARK, 0, 0.665, 2.27, 0, 0, 0, 1, F.MATTE),
    part(box(0.98, 0.024, 0.05), CHROME, 0, 0.63, 2.275, 0, 0, 0, 1, F.CHROME),
    part(box(0.98, 0.024, 0.05), CHROME, 0, 0.7, 2.275, 0, 0, 0, 1, F.CHROME),
    part(box(0.06, 0.022, 0.05), DARK, -0.955, 0.94, 0.56, 0, 0, 0, 1, F.MATTE),
    part(box(0.06, 0.022, 0.05), DARK, 0.955, 0.94, 0.56, 0, 0, 0, 1, F.MATTE),
    part(box(0.045, 0.09, 0.13), CHROME, -0.99, 0.95, 0.55, 0, 0, 0, 1, F.CHROME),
    part(box(0.045, 0.09, 0.13), CHROME, 0.99, 0.95, 0.55, 0, 0, 0, 1, F.CHROME),
    part(box(0.016, 0.03, 3.6), CHROME, -0.925, 0.86, -0.1, 0, 0, 0, 1, F.CHROME),
    part(box(0.016, 0.03, 3.6), CHROME, 0.925, 0.86, -0.1, 0, 0, 0, 1, F.CHROME),
    ...(opt.parts || []),
  ];
  // door handles + seams + hood/trunk cuts
  for (const sx of [-1, 1]) {
    parts.push(
      part(box(0.018, 0.032, 0.15), CHROME, sx * 0.928, 0.8, 0.3, 0, 0, 0, 1, F.CHROME),
      part(box(0.018, 0.032, 0.15), CHROME, sx * 0.928, 0.8, -0.52, 0, 0, 0, 1, F.CHROME),
    );
    for (const z of [0.74, -0.04, -0.82]) {
      parts.push(part(box(0.014, 0.3, 0.024), SEAM, sx * 0.925, 0.66, z, 0, 0, 0, 1, F.MATTE));
    }
  }
  parts.push(
    part(box(1.3, 0.012, 0.03), SEAM, 0, 0.883, 1.3, 0, 0, 0, 1, F.MATTE),
    part(box(1.3, 0.012, 0.03), SEAM, 0, 0.883, -1.72, 0, 0, 0, 1, F.MATTE),
  );
  arches(parts, 0.927, 0.35, [1.4, -1.4], 0.42);

  const glass = [
    part(box(1.46, 0.56, 0.03), GLASS_FRONT, 0, 1.1, 0.55, -0.62, 0, 0),
    part(box(1.42, 0.52, 0.03), GLASS_FRONT, 0, 1.09, -1.44, 0.68, 0, 0, 0.92),
    part(box(0.026, 0.4, 1.72), GLASS_SIDE, -0.735, 1.08, -0.42),
    part(box(0.026, 0.4, 1.72), GLASS_SIDE, 0.735, 1.08, -0.42),
    // vent-window quarter panes close the triangles behind the raked pillars
    part(box(0.024, 0.34, 0.16), GLASS_SIDE, -0.735, 1.03, 0.51),
    part(box(0.024, 0.34, 0.16), GLASS_SIDE, 0.735, 1.03, 0.51),
    part(box(0.024, 0.34, 0.18), GLASS_SIDE, -0.735, 1.02, -1.37),
    part(box(0.024, 0.34, 0.18), GLASS_SIDE, 0.735, 1.02, -1.37),
    ...(opt.glass || []),
  ];

  const lights = buildLights({
    head: [lightBox(0.34, 0.15, -0.6, 0.67, 2.29), lightBox(0.34, 0.15, 0.6, 0.67, 2.29)],
    tail: [lightBox(0.4, 0.13, -0.58, 0.7, -2.29, 0.06), lightBox(0.4, 0.13, 0.58, 0.7, -2.29, 0.06)],
    ...(opt.lights || {}),
  });

  return {
    bodyGeo: bakeAO(mergeParts(parts), 0.26, 0.9, 0.62),
    glassGeo: mergeParts(glass),
    lights,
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
  sedan(variant) {
    const i = variant % SEDAN_COLORS.length;
    return sedanShell(SEDAN_COLORS[i], { roof: SEDAN_ROOFS[i] });
  },

  taxi() {
    const b = sedanShell(0xf7b90f, {
      parts: [
        part(box(0.02, 0.11, 3.7), 0x1d4ed8, -0.928, 0.72, 0, 0, 0, 0, 1, F.SATIN),
        part(box(0.02, 0.11, 3.7), 0x1d4ed8, 0.928, 0.72, 0, 0, 0, 0, 1, F.SATIN),
      ],
    });
    b.extras = { signY: 1.5 };
    return b;
  },

  police() {
    const b = sedanShell(0xf2f4f6, {
      parts: [
        part(box(1.85, 0.28, 1.85), 0x14337d, 0, 0.63, -0.05, 0, 0, 0, 1, F.SATIN), // door band
        part(box(1.2, 0.012, 0.9), 0x14337d, 0, 0.885, 1.55, 0, 0, 0, 1, F.SATIN),   // hood patch
        part(box(1.2, 0.012, 0.6), 0x14337d, 0, 0.885, -1.9, 0, 0, 0, 1, F.SATIN),   // trunk patch
        part(roundedBox(1.06, 0.1, 0.34, 0.03), 0x15171a, 0, 1.425, -0.35, 0, 0, 0, 1, F.MATTE), // bar housing
      ],
      lights: {
        barRed: [lightBox(0.36, 0.12, -0.24, 1.5, -0.35, 0.3)],
        barBlue: [lightBox(0.36, 0.12, 0.24, 1.5, -0.35, 0.3)],
      },
    });
    return b;
  },

  hatch(variant) {
    const i = variant % HATCH_COLORS.length;
    const paint = HATCH_COLORS[i], roofC = HATCH_ROOFS[i];
    const parts = [
      part(roundedBox(1.76, 0.52, 3.86, 0.12, 6, 1 / 3), paint, 0, 0.585, 0),
      part(box(1.6, 0.12, 2.6), 0x17181b, 0, 0.29, 0, 0, 0, 0, 1, F.MATTE),
      // greenhouse
      part(box(0.07, 0.48, 0.085), roofC, -0.69, 1.075, 0.42, -0.6, 0, 0),
      part(box(0.07, 0.48, 0.085), roofC, 0.69, 1.075, 0.42, -0.6, 0, 0),
      part(box(0.03, 0.4, 0.075), DARK, -0.72, 1.05, -0.55, 0, 0, 0, 1, F.MATTE),
      part(box(0.03, 0.4, 0.075), DARK, 0.72, 1.05, -0.55, 0, 0, 0, 1, F.MATTE),
      part(box(0.07, 0.46, 0.085), roofC, -0.69, 1.06, -1.36, 0.5, 0, 0),
      part(box(0.07, 0.46, 0.085), roofC, 0.69, 1.06, -1.36, 0.5, 0, 0),
      part(box(0.065, 0.055, 1.54), roofC, -0.7, 1.285, -0.49),
      part(box(0.065, 0.055, 1.54), roofC, 0.7, 1.285, -0.49),
      part(roundedBox(1.36, 0.09, 1.5, 0.04), roofC, 0, 1.31, -0.49),
      part(box(0.9, 0.025, 0.32), 0x1d1f24, 0, 1.36, -0.49, 0, 0, 0, 1, F.MATTE), // roof vent/rack hint
      // interior
      part(box(1.36, 0.15, 1.9), CABIN, 0, 0.9, -0.45, 0, 0, 0, 1, F.MATTE),
      part(box(1.32, 0.14, 0.32), DASH, 0, 0.99, 0.36, 0, 0, 0, 1, F.MATTE),
      part(cyl(0.1, 0.1, 0.025, 10), 0x0e1013, -0.36, 1.05, 0.26, 1.35, 0, 0, 1, F.MATTE),
      part(box(0.46, 0.12, 0.46), SEAT, -0.36, 0.99, -0.12, 0, 0, 0, 1, F.MATTE),
      part(box(0.46, 0.12, 0.46), SEAT, 0.36, 0.99, -0.12, 0, 0, 0, 1, F.MATTE),
      part(box(0.46, 0.28, 0.09), SEAT, -0.36, 1.08, -0.38, 0.2, 0, 0, 1, F.MATTE),
      part(box(0.46, 0.28, 0.09), SEAT, 0.36, 1.08, -0.38, 0.2, 0, 0, 1, F.MATTE),
      part(box(1.2, 0.11, 0.4), SEAT, 0, 0.97, -0.85, 0, 0, 0, 0.85, F.MATTE),
      // chrome kit
      part(roundedBox(1.8, 0.14, 0.24, 0.05), CHROME, 0, 0.4, 1.88, 0, 0, 0, 1, F.CHROME),
      part(roundedBox(1.8, 0.14, 0.24, 0.05), CHROME, 0, 0.4, -1.88, 0, 0, 0, 1, F.CHROME),
      part(box(0.92, 0.15, 0.05), DARK, 0, 0.62, 1.925, 0, 0, 0, 1, F.MATTE),
      part(box(0.84, 0.022, 0.05), CHROME, 0, 0.6, 1.93, 0, 0, 0, 1, F.CHROME),
      part(box(0.84, 0.022, 0.05), CHROME, 0, 0.66, 1.93, 0, 0, 0, 1, F.CHROME),
      part(box(0.055, 0.02, 0.05), DARK, -0.905, 0.91, 0.44, 0, 0, 0, 1, F.MATTE),
      part(box(0.055, 0.02, 0.05), DARK, 0.905, 0.91, 0.44, 0, 0, 0, 1, F.MATTE),
      part(box(0.04, 0.08, 0.12), CHROME, -0.94, 0.92, 0.43, 0, 0, 0, 1, F.CHROME),
      part(box(0.04, 0.08, 0.12), CHROME, 0.94, 0.92, 0.43, 0, 0, 0, 1, F.CHROME),
      part(box(1.1, 0.012, 0.03), SEAM, 0, 0.848, 1.12, 0, 0, 0, 1, F.MATTE),
      part(box(1.1, 0.012, 0.03), SEAM, 0, 0.848, -1.5, 0, 0, 0, 1, F.MATTE),
    ];
    for (const sx of [-1, 1]) {
      parts.push(
        part(box(0.016, 0.03, 0.14), CHROME, sx * 0.888, 0.77, -0.05, 0, 0, 0, 1, F.CHROME),
        part(box(0.014, 0.28, 0.022), SEAM, sx * 0.885, 0.63, 0.5, 0, 0, 0, 1, F.MATTE),
        part(box(0.014, 0.28, 0.022), SEAM, sx * 0.885, 0.63, -0.48, 0, 0, 0, 1, F.MATTE),
      );
    }
    arches(parts, 0.887, 0.34, [1.22, -1.22], 0.4);
    const glass = [
      part(box(1.4, 0.54, 0.03), GLASS_FRONT, 0, 1.075, 0.42, -0.6, 0, 0),
      part(box(1.36, 0.48, 0.03), GLASS_FRONT, 0, 1.05, -1.37, 0.5, 0, 0, 0.92),
      part(box(0.026, 0.42, 1.56), GLASS_SIDE, -0.705, 1.05, -0.48),
      part(box(0.026, 0.42, 1.56), GLASS_SIDE, 0.705, 1.05, -0.48),
      part(box(0.022, 0.32, 0.14), GLASS_SIDE, -0.705, 1.0, 0.38),
      part(box(0.022, 0.32, 0.14), GLASS_SIDE, 0.705, 1.0, 0.38),
      part(box(0.022, 0.3, 0.16), GLASS_SIDE, -0.705, 1.0, -1.34),
      part(box(0.022, 0.3, 0.16), GLASS_SIDE, 0.705, 1.0, -1.34),
    ];
    return {
      bodyGeo: bakeAO(mergeParts(parts), 0.26, 0.88, 0.62),
      glassGeo: mergeParts(glass),
      lights: buildLights({
        head: [lightBox(0.3, 0.15, -0.55, 0.63, 1.94), lightBox(0.3, 0.15, 0.55, 0.63, 1.94)],
        tail: [lightBox(0.26, 0.2, -0.6, 0.72, -1.94, 0.06), lightBox(0.26, 0.2, 0.6, 0.72, -1.94, 0.06)],
      }),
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
    const paint = 0xece9dd;
    const parts = [
      part(roundedBox(2.5, 1.62, 10.9, 0.14, 6, 1 / 3), paint, 0, 1.33, 0),
      part(box(2.4, 0.5, 10.3), 0x33363c, 0, 0.55, 0, 0, 0, 0, 1, F.MATTE), // dark skirt
      part(roundedBox(2.56, 0.28, 10.94, 0.11, 6, 1 / 3), paint, 0, 2.8, 0), // roof cap
      // A pillars + rear closure panel
      part(box(0.1, 0.64, 0.1), paint, -1.2, 2.45, 5.38),
      part(box(0.1, 0.64, 0.1), paint, 1.2, 2.45, 5.38),
      part(box(2.4, 0.6, 0.06), paint, 0, 2.44, -5.42),
      // livery stripes (sides + nose)
      part(box(0.02, 0.18, 10.2), 0xf0a818, -1.256, 1.52, 0, 0, 0, 0, 1, F.SATIN),
      part(box(0.02, 0.18, 10.2), 0xf0a818, 1.256, 1.52, 0, 0, 0, 0, 1, F.SATIN),
      part(box(0.02, 0.18, 10.2), 0x1b6fb8, -1.256, 1.28, 0, 0, 0, 0, 1, F.SATIN),
      part(box(0.02, 0.18, 10.2), 0x1b6fb8, 1.256, 1.28, 0, 0, 0, 0, 1, F.SATIN),
      part(box(2.2, 0.18, 0.03), 0xf0a818, 0, 1.52, 5.46, 0, 0, 0, 1, F.SATIN),
      part(box(2.2, 0.18, 0.03), 0x1b6fb8, 0, 1.28, 5.46, 0, 0, 0, 1, F.SATIN),
      // bumpers + rear engine grille with slats
      part(roundedBox(2.46, 0.22, 0.3, 0.06), 0x24262a, 0, 0.5, 5.42, 0, 0, 0, 1, F.MATTE),
      part(roundedBox(2.46, 0.22, 0.3, 0.06), 0x24262a, 0, 0.5, -5.42, 0, 0, 0, 1, F.MATTE),
      part(box(1.9, 0.8, 0.07), 0x24262a, 0, 1.2, -5.44, 0, 0, 0, 1, F.MATTE),
      part(box(1.7, 0.05, 0.05), 0x101215, 0, 1.0, -5.465, 0, 0, 0, 1, F.MATTE),
      part(box(1.7, 0.05, 0.05), 0x101215, 0, 1.2, -5.465, 0, 0, 0, 1, F.MATTE),
      part(box(1.7, 0.05, 0.05), 0x101215, 0, 1.4, -5.465, 0, 0, 0, 1, F.MATTE),
      // mirrors on arms
      part(box(0.18, 0.03, 0.03), DARK, -1.31, 2.55, 5.1, 0, 0, 0, 1, F.MATTE),
      part(box(0.18, 0.03, 0.03), DARK, 1.31, 2.55, 5.1, 0, 0, 0, 1, F.MATTE),
      part(box(0.05, 0.22, 0.12), CHROME, -1.4, 2.55, 5.1, 0, 0, 0, 1, F.CHROME),
      part(box(0.05, 0.22, 0.12), CHROME, 1.4, 2.55, 5.1, 0, 0, 0, 1, F.CHROME),
      // door seams on right side (curb side)
      part(box(0.014, 1.3, 0.03), SEAM, 1.253, 1.45, 3.9, 0, 0, 0, 1, F.MATTE),
      part(box(0.014, 1.3, 0.03), SEAM, 1.253, 1.45, 2.9, 0, 0, 0, 1, F.MATTE),
      part(box(0.014, 1.3, 0.03), SEAM, 1.253, 1.45, -2.4, 0, 0, 0, 1, F.MATTE),
      part(box(0.014, 1.3, 0.03), SEAM, 1.253, 1.45, -3.4, 0, 0, 0, 1, F.MATTE),
      // interior: floor + passenger seat rows visible through the window band
      part(box(2.3, 0.05, 9.4), 0x1e2126, 0, 2.13, -0.5, 0, 0, 0, 1, F.MATTE),
      part(box(0.55, 0.4, 0.5), 0x2b3340, -0.7, 2.35, 4.55, 0, 0, 0, 1, F.MATTE), // driver
    ];
    for (let i = 0; i < 5; i++) {
      const z = -4.2 + i * 1.55;
      parts.push(
        part(box(0.55, 0.42, 0.5), 0x2b3340, -0.72, 2.36, z, 0, 0, 0, 1, F.MATTE),
        part(box(0.55, 0.42, 0.5), 0x2b3340, 0.72, 2.36, z, 0, 0, 0, 0.9, F.MATTE),
      );
    }
    // window band pillars
    for (let i = 0; i < 6; i++) {
      const z = -4.4 + i * 1.55;
      parts.push(
        part(box(0.045, 0.62, 0.1), DARK, -1.262, 2.45, z, 0, 0, 0, 1, F.MATTE),
        part(box(0.045, 0.62, 0.1), DARK, 1.262, 2.45, z, 0, 0, 0, 1, F.MATTE),
      );
    }
    arches(parts, 1.253, 0.55, [3.5, -3.5], 0.66);
    const glass = [
      part(box(0.035, 0.58, 9.2), GLASS_SIDE, -1.245, 2.45, -0.6),
      part(box(0.035, 0.58, 9.2), GLASS_SIDE, 1.245, 2.45, -0.6),
      part(box(0.03, 0.55, 1.1), GLASS_SIDE, -1.245, 2.43, 4.7),
      part(box(0.03, 0.55, 1.1), GLASS_SIDE, 1.245, 2.43, 4.7),
      part(box(2.24, 0.72, 0.035), GLASS_FRONT, 0, 2.36, 5.43, -0.09, 0, 0),
      part(box(1.6, 0.44, 0.03), GLASS_FRONT, 0, 2.46, -5.455, 0, 0, 0, 0.92),
    ];
    return {
      bodyGeo: bakeAO(mergeParts(parts), 0.35, 1.6, 0.55),
      glassGeo: mergeParts(glass),
      lights: buildLights({
        head: [
          lightBox(0.34, 0.22, -0.9, 0.78, 5.47), lightBox(0.34, 0.22, 0.9, 0.78, 5.47),
          lightBox(1.5, 0.26, 0, 2.8, 5.475, 0.05), // destination sign glows with heads
        ],
        tail: [lightBox(0.28, 0.34, -1.05, 0.85, -5.47, 0.06), lightBox(0.28, 0.34, 1.05, 0.85, -5.47, 0.06)],
      }),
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
    const cream = 0xf4efe2;
    const parts = [
      part(roundedBox(1.84, 0.92, 4.36, 0.15, 6, 1 / 3), paint, 0, 0.84, 0),   // lower loaf
      part(roundedBox(1.84, 0.78, 4.36, 0.15, 6, 1 / 3), cream, 0, 1.63, 0),   // upper loaf
      part(roundedBox(1.6, 0.08, 4.0, 0.03), cream, 0, 2.03, 0),               // roof cap
      // chrome beltline + nose V + badge
      part(box(0.016, 0.045, 4.2), CHROME, -0.923, 1.29, 0, 0, 0, 0, 1, F.CHROME),
      part(box(0.016, 0.045, 4.2), CHROME, 0.923, 1.29, 0, 0, 0, 0, 1, F.CHROME),
      part(box(1.7, 0.045, 0.02), CHROME, 0, 1.29, 2.185, 0, 0, 0, 1, F.CHROME),
      part(box(1.7, 0.045, 0.02), CHROME, 0, 1.29, -2.185, 0, 0, 0, 1, F.CHROME),
      part(box(0.78, 0.1, 0.025), CHROME, -0.28, 1.58, 2.19, 0, 0, -0.5, 1, F.CHROME),
      part(box(0.78, 0.1, 0.025), CHROME, 0.28, 1.58, 2.19, 0, 0, 0.5, 1, F.CHROME),
      part(cyl(0.09, 0.09, 0.03, 12), CHROME, 0, 1.7, 2.19, Math.PI / 2, 0, 0, 1, F.CHROME),
      part(box(0.03, 0.55, 0.02), CHROME, 0, 1.0, 2.19, 0, 0, 0, 1, F.CHROME),
      // side window pillars (proud of the glass band)
      part(box(0.05, 0.48, 0.1), cream, -0.94, 1.63, 0.35),
      part(box(0.05, 0.48, 0.1), cream, 0.94, 1.63, 0.35),
      part(box(0.05, 0.48, 0.1), cream, -0.94, 1.63, -0.55),
      part(box(0.05, 0.48, 0.1), cream, 0.94, 1.63, -0.55),
      part(box(0.05, 0.48, 0.1), cream, -0.94, 1.63, -1.45),
      part(box(0.05, 0.48, 0.1), cream, 0.94, 1.63, -1.45),
      // roof racks + two-tone surfboard with fin (Rio!)
      part(box(1.1, 0.05, 0.07), DARK, 0, 2.1, 0.8, 0, 0, 0, 1, F.MATTE),
      part(box(1.1, 0.05, 0.07), DARK, 0, 2.1, -0.8, 0, 0, 0, 1, F.MATTE),
      part(roundedBox(0.46, 0.06, 2.5, 0.028), 0xff7059, 0, 2.16, -0.1, 0, 0, 0, 1, F.SATIN),
      part(box(0.09, 0.065, 2.3), 0xfff2e0, 0, 2.16, -0.1, 0, 0, 0, 1, F.SATIN),
      part(box(0.03, 0.12, 0.18), 0xff7059, 0, 2.24, -1.15, 0, 0, 0, 1, F.SATIN),
      // bumpers, mirrors, handles, seams
      part(roundedBox(1.88, 0.16, 0.24, 0.05), CHROME, 0, 0.44, 2.2, 0, 0, 0, 1, F.CHROME),
      part(roundedBox(1.88, 0.16, 0.24, 0.05), CHROME, 0, 0.44, -2.2, 0, 0, 0, 1, F.CHROME),
      part(box(0.14, 0.025, 0.025), DARK, -0.96, 1.6, 1.95, 0, 0, 0, 1, F.MATTE),
      part(box(0.14, 0.025, 0.025), DARK, 0.96, 1.6, 1.95, 0, 0, 0, 1, F.MATTE),
      part(cyl(0.07, 0.07, 0.025, 10), CHROME, -1.01, 1.6, 1.93, Math.PI / 2, 0, 0, 1, F.CHROME),
      part(cyl(0.07, 0.07, 0.025, 10), CHROME, 1.01, 1.6, 1.93, Math.PI / 2, 0, 0, 1, F.CHROME),
      // interior: dash + front bench + cargo crate
      part(box(1.5, 0.14, 3.4), 0x1d2025, 0, 1.37, -0.3, 0, 0, 0, 1, F.MATTE),
      part(box(1.5, 0.12, 0.3), DASH, 0, 1.48, 1.85, 0, 0, 0, 1, F.MATTE),
      part(cyl(0.11, 0.11, 0.025, 10), 0x0e1013, -0.4, 1.54, 1.72, 1.4, 0, 0, 1, F.MATTE),
      part(box(1.34, 0.12, 0.55), SEAT, 0, 1.47, 1.35, 0, 0, 0, 1, F.MATTE),
      part(box(1.34, 0.34, 0.09), SEAT, 0, 1.6, 1.06, 0.15, 0, 0, 1, F.MATTE),
      part(box(0.8, 0.3, 1.2), 0x8a6b4a, 0, 1.55, -1.0, 0, 0, 0, 1, F.MATTE),
    ];
    for (const sx of [-1, 1]) {
      parts.push(
        part(box(0.018, 0.03, 0.15), CHROME, sx * 0.925, 1.05, 0.5, 0, 0, 0, 1, F.CHROME),
        part(box(0.018, 0.03, 0.15), CHROME, sx * 0.925, 1.05, -0.6, 0, 0, 0, 1, F.CHROME),
      );
      for (const z of [1.15, 0.05, -1.35]) {
        parts.push(part(box(0.014, 0.5, 0.024), SEAM, sx * 0.923, 0.85, z, 0, 0, 0, 1, F.MATTE));
      }
    }
    arches(parts, 0.923, 0.37, [1.45, -1.45], 0.45);
    const glass = [
      // split windshield: two proud panes, the cream nose face between them IS the pillar
      part(box(0.7, 0.48, 0.028), GLASS_FRONT, -0.39, 1.66, 2.2, -0.05, 0, 0),
      part(box(0.7, 0.48, 0.028), GLASS_FRONT, 0.39, 1.66, 2.2, -0.05, 0, 0),
      part(box(0.026, 0.44, 3.3), GLASS_SIDE, -0.933, 1.63, -0.35),
      part(box(0.026, 0.44, 3.3), GLASS_SIDE, 0.933, 1.63, -0.35),
      part(box(1.2, 0.4, 0.026), GLASS_FRONT, 0, 1.62, -2.19, 0, 0, 0, 0.92),
    ];
    return {
      bodyGeo: bakeAO(mergeParts(parts), 0.3, 1.2, 0.6),
      glassGeo: mergeParts(glass),
      lights: buildLights({
        head: [lightCyl(0.115, -0.6, 1.5, 2.19), lightCyl(0.115, 0.6, 1.5, 2.19)],
        tail: [lightBox(0.16, 0.22, -0.68, 0.85, -2.19, 0.05), lightBox(0.16, 0.22, 0.68, 0.85, -2.19, 0.05)],
      }),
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
    const parts = [
      part(box(0.14, 0.1, 1.05), DARK, 0, 0.56, 0, 0, 0, 0, 1, F.MATTE),          // frame spine
      part(box(0.3, 0.3, 0.48), 0x33373e, 0, 0.42, 0.03, 0, 0, 0, 1, F.MATTE),    // engine block
      part(box(0.34, 0.03, 0.4), 0x9298a2, 0, 0.34, 0.03, 0, 0, 0, 1, F.SATIN),   // cooling fins
      part(box(0.34, 0.03, 0.4), 0x9298a2, 0, 0.42, 0.03, 0, 0, 0, 1, F.SATIN),
      part(box(0.34, 0.03, 0.4), 0x9298a2, 0, 0.5, 0.03, 0, 0, 0, 1, F.SATIN),
      part(roundedBox(0.36, 0.24, 0.6, 0.09), paint, 0, 0.7, 0.22),               // tank
      part(roundedBox(0.3, 0.1, 0.62, 0.04), 0x121316, 0, 0.7, -0.34, 0, 0, 0, 1, F.MATTE), // seat
      part(roundedBox(0.3, 0.16, 0.35, 0.06), paint, 0, 0.7, -0.72),              // tail cowl
      part(roundedBox(0.22, 0.24, 0.18, 0.05), paint, 0, 0.7, 0.52),              // headlamp fairing
      // fenders hugging the wheels
      part(torus(0.36, 0.04, 5, 9, 1.9), paint, 0, 0.31, 0.73, 0, Math.PI / 2, Math.PI / 2 - 0.95),
      part(torus(0.35, 0.04, 5, 8, 1.4), paint, 0, 0.32, -0.72, 0, Math.PI / 2, Math.PI / 2 - 0.7),
      // exhaust: pipe + chrome muffler
      part(cyl(0.035, 0.035, 0.55, 8), CHROME, 0.15, 0.33, -0.28, Math.PI / 2, 0, 0, 1, F.CHROME),
      part(cyl(0.065, 0.055, 0.4, 8), CHROME, 0.16, 0.37, -0.62, Math.PI / 2, 0, 0, 1, F.CHROME),
      // forks + swingarm
      part(cyl(0.024, 0.024, 0.62, 6), CHROME, -0.09, 0.52, 0.6, -0.42, 0, 0, 1, F.CHROME),
      part(cyl(0.024, 0.024, 0.62, 6), CHROME, 0.09, 0.52, 0.6, -0.42, 0, 0, 1, F.CHROME),
      part(box(0.05, 0.06, 0.55), DARK, -0.09, 0.36, -0.5, 0, 0, 0, 1, F.MATTE),
      part(box(0.05, 0.06, 0.55), DARK, 0.09, 0.36, -0.5, 0, 0, 0, 1, F.MATTE),
      // handlebar + grips + mirrors
      part(box(0.5, 0.035, 0.035), CHROME, 0, 0.88, 0.44, 0, 0, 0, 1, F.CHROME),
      part(box(0.09, 0.05, 0.05), 0x131316, -0.24, 0.88, 0.44, 0, 0, 0, 1, F.MATTE),
      part(box(0.09, 0.05, 0.05), 0x131316, 0.24, 0.88, 0.44, 0, 0, 0, 1, F.MATTE),
      part(box(0.02, 0.14, 0.02), DARK, -0.16, 0.95, 0.44, 0, 0, -0.5, 1, F.MATTE),
      part(box(0.02, 0.14, 0.02), DARK, 0.16, 0.95, 0.44, 0, 0, 0.5, 1, F.MATTE),
      part(box(0.07, 0.05, 0.02), CHROME, -0.22, 1.0, 0.44, 0, 0, 0, 1, F.CHROME),
      part(box(0.07, 0.05, 0.02), CHROME, 0.22, 1.0, 0.44, 0, 0, 0, 1, F.CHROME),
    ];
    return {
      bodyGeo: bakeAO(mergeParts(parts), 0.12, 0.55, 0.7),
      glassGeo: mergeParts([
        part(box(0.2, 0.16, 0.02), GLASS_FRONT, 0, 0.86, 0.5, -0.45, 0, 0),
      ]),
      lights: buildLights({
        head: [lightCyl(0.07, 0, 0.7, 0.63)],
        tail: [lightBox(0.1, 0.07, 0, 0.66, -0.88, 0.04)],
      }),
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
