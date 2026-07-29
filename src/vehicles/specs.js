// Per-type handling + feel numbers. Speeds m/s (taxi ~33.5 = 120 km/h).
// steer sign convention: steer > 0 turns LEFT (heading increases). Documented for AI authors.

export const SPECS = {
  sedan: {
    name: 'Imperial GL', maxSpeed: 31, accel: 10.5, brake: 26, grip: 7.5, driftGrip: 1.6,
    steerMax: 0.60, steerFalloff: 0.030, steerLerp: 9, wheelbase: 2.8, mass: 1200,
    engBrake: 2.4, bodyRoll: 0.055, bodyPitch: 0.022, clearance: 0.30, bound: 2.7,
    colliders: { offs: [1.3, -1.3], r: 1.0 }, horn: { rate: 1.0, vol: 0.7 },
    reverseK: 0.4, engineVol: 0.32, variants: 5,
  },
  hatch: {
    name: 'Furia 1.0', maxSpeed: 29, accel: 11.0, brake: 26, grip: 8.0, driftGrip: 1.7,
    steerMax: 0.68, steerFalloff: 0.034, steerLerp: 11, wheelbase: 2.45, mass: 980,
    engBrake: 2.6, bodyRoll: 0.06, bodyPitch: 0.024, clearance: 0.28, bound: 2.3,
    colliders: { offs: [1.05, -1.05], r: 0.95 }, horn: { rate: 1.2, vol: 0.6 },
    reverseK: 0.4, engineVol: 0.30, variants: 5,
  },
  taxi: {
    name: 'Táxi Carioca', maxSpeed: 33.5, accel: 11.5, brake: 27, grip: 7.0, driftGrip: 1.3,
    steerMax: 0.62, steerFalloff: 0.028, steerLerp: 10, wheelbase: 2.8, mass: 1200,
    engBrake: 2.4, bodyRoll: 0.06, bodyPitch: 0.024, clearance: 0.30, bound: 2.7,
    colliders: { offs: [1.3, -1.3], r: 1.0 }, horn: { rate: 1.3, vol: 0.75 },
    reverseK: 0.42, engineVol: 0.34, variants: 1,
  },
  bus: {
    name: 'Ônibus 583', maxSpeed: 19, accel: 3.6, brake: 13, grip: 9.5, driftGrip: 3.6,
    steerMax: 0.44, steerFalloff: 0.065, steerLerp: 4.5, wheelbase: 5.6, mass: 9000,
    engBrake: 1.6, bodyRoll: 0.075, bodyPitch: 0.016, clearance: 0.42, bound: 5.9,
    colliders: { offs: [3.4, 0, -3.4], r: 1.4 }, horn: { rate: 0.52, vol: 1.0 },
    reverseK: 0.3, engineVol: 0.45, variants: 1,
  },
  kombi: {
    name: 'Kombi do Surf', maxSpeed: 24.5, accel: 6.0, brake: 20, grip: 6.2, driftGrip: 1.8,
    steerMax: 0.58, steerFalloff: 0.038, steerLerp: 7, wheelbase: 2.5, mass: 1400,
    engBrake: 2.0, bodyRoll: 0.095, bodyPitch: 0.03, clearance: 0.34, bound: 2.7,
    colliders: { offs: [1.25, -1.25], r: 1.05 }, horn: { rate: 0.8, vol: 0.7 },
    reverseK: 0.38, engineVol: 0.34, variants: 3,
  },
  police: {
    name: 'Viatura PM', maxSpeed: 36, accel: 13.0, brake: 30, grip: 8.2, driftGrip: 1.5,
    steerMax: 0.62, steerFalloff: 0.026, steerLerp: 11, wheelbase: 2.8, mass: 1300,
    engBrake: 2.6, bodyRoll: 0.05, bodyPitch: 0.022, clearance: 0.30, bound: 2.7,
    colliders: { offs: [1.3, -1.3], r: 1.0 }, horn: { rate: 1.1, vol: 0.8 },
    reverseK: 0.45, engineVol: 0.36, variants: 1,
  },
  moto: {
    name: 'Moto 160', maxSpeed: 40.5, accel: 14.5, brake: 24, grip: 10.0, driftGrip: 2.6,
    steerMax: 0.80, steerFalloff: 0.045, steerLerp: 13, wheelbase: 1.45, mass: 230,
    engBrake: 3.0, bodyRoll: 0.0, bodyPitch: 0.03, clearance: 0.30, bound: 1.4,
    colliders: { offs: [0], r: 0.55 }, horn: { rate: 1.9, vol: 0.55 },
    reverseK: 0.15, engineVol: 0.30, variants: 3, lean: 0.55,
  },
};

export const TYPES = Object.keys(SPECS);

// mixed bag for parked street spawns (weighted, Rio flavor)
export const STREET_MIX = ['taxi', 'sedan', 'hatch', 'taxi', 'kombi', 'sedan', 'hatch', 'moto', 'kombi', 'bus', 'sedan', 'hatch', 'taxi', 'moto'];
