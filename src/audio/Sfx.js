// CARIOCA — one-shot sound effect library. 100% Web Audio synthesis.
// Every function: (A, out, t, o) → duration in seconds.
//   A   = shared kit {ctx, white, pink, brown} (noise AudioBuffers)
//   out = per-shot GainNode already routed (and panned) by AudioEngine
//   t   = ctx time to start at
//   o   = {rate} — pitch multiplier (volume is handled by the caller's gain)

function osc(A, type, freq, t) {
  const n = A.ctx.createOscillator();
  n.type = type;
  n.frequency.setValueAtTime(freq, t);
  return n;
}
function noise(A, kind, rate = 1) {
  const s = A.ctx.createBufferSource();
  s.buffer = A[kind];
  s.loop = true;
  s.playbackRate.value = rate;
  // random start offset so repeated shots never phase-align
  s._offset = Math.random() * (s.buffer.duration - 0.05);
  return s;
}
function startNoise(s, t, dur) { s.start(t, s._offset); s.stop(t + dur); }
function filt(A, type, freq, Q = 1) {
  const f = A.ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = Q;
  return f;
}
// attack/decay envelope gain node
function env(A, t, a, peak, d, end = 0.0001) {
  const g = A.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(Math.max(end, 0.0001), t + a + d);
  return g;
}
function chain(...nodes) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return nodes[nodes.length - 1];
}
// short decaying sine "ping"
function ping(A, out, t, freq, peak, dur, type = 'sine') {
  const p = osc(A, type, freq, t);
  chain(p, env(A, t, 0.002, peak, dur), out);
  p.start(t); p.stop(t + dur + 0.05);
}
// FM bell: carrier + modulator, index decays — metallic/inharmonic when ratio is irrational
function fmBell(A, out, t, freq, ratio, index, peak, dur) {
  const car = osc(A, 'sine', freq, t);
  const mod = osc(A, 'sine', freq * ratio, t);
  const mg = A.ctx.createGain();
  mg.gain.setValueAtTime(freq * index, t);
  mg.gain.exponentialRampToValueAtTime(1, t + dur);
  chain(mod, mg).connect(car.frequency);
  chain(car, env(A, t, 0.002, peak, dur), out);
  car.start(t); mod.start(t);
  car.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
}
// soft synth pad — detuned saws through a lowpass, slow attack
function pad(A, out, t, freqs, peak, attack, dur, lpFreq) {
  const lp = filt(A, 'lowpass', lpFreq, 0.6);
  const g = A.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.setValueAtTime(peak, t + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  chain(lp, g, out);
  for (const f of freqs) {
    for (const det of [-6, 5]) {
      const s = osc(A, 'sawtooth', f, t);
      s.detune.value = det;
      const sg = A.ctx.createGain(); sg.gain.value = 0.5;
      chain(s, sg, lp);
      s.start(t); s.stop(t + dur + 0.05);
    }
  }
}
// simple pitched lead note (triangle + sine blend)
function note(A, out, t, freq, peak, dur) {
  const g = env(A, t, 0.01, peak, dur);
  g.connect(out);
  const a = osc(A, 'triangle', freq, t);
  const b = osc(A, 'sine', freq * 2, t);
  const bg = A.ctx.createGain(); bg.gain.value = 0.18;
  a.connect(g); chain(b, bg, g);
  a.start(t); b.start(t); a.stop(t + dur + 0.05); b.stop(t + dur + 0.05);
}

// ---------------------------------------------------------------- one-shots

function gunshot(A, out, t, o) {
  const r = o.rate || 1;
  // crack: white noise burst, band-passed high with a fast pitch-down feel
  const n = noise(A, 'white');
  const bp = filt(A, 'bandpass', 2400 * r, 0.5);
  bp.frequency.exponentialRampToValueAtTime(900 * r, t + 0.09);
  chain(n, bp, env(A, t, 0.001, 1.0, 0.11), out);
  startNoise(n, t, 0.2);
  // body: mid noise
  const n2 = noise(A, 'pink');
  chain(n2, filt(A, 'lowpass', 800, 0.7), env(A, t, 0.001, 0.7, 0.08), out);
  startNoise(n2, t, 0.15);
  // thump: 90Hz sine dropping
  const th = osc(A, 'sine', 95 * r, t);
  th.frequency.exponentialRampToValueAtTime(50, t + 0.12);
  chain(th, env(A, t, 0.001, 0.9, 0.14), out);
  th.start(t); th.stop(t + 0.2);
  // slap-back tail: send the crack through a short delay
  const dl = A.ctx.createDelay(0.2); dl.delayTime.value = 0.062;
  const fb = A.ctx.createGain(); fb.gain.value = 0.33;
  const dlLp = filt(A, 'lowpass', 1300, 0.7);
  const send = A.ctx.createGain(); send.gain.value = 0.4;
  bp.connect(send); send.connect(dl);
  chain(dl, dlLp, fb, dl);
  const tailG = env(A, t, 0.001, 0.6, 0.45);
  dl.connect(tailG); tailG.connect(out);
  return 0.7;
}

function crashCommon(A, out, t, r, big) {
  // filtered impact noise
  const n = noise(A, 'white');
  const lp = filt(A, 'lowpass', (big ? 2600 : 1500) * r, 0.8);
  lp.frequency.exponentialRampToValueAtTime(300, t + (big ? 0.5 : 0.28));
  chain(n, lp, env(A, t, 0.002, big ? 1.0 : 0.75, big ? 0.45 : 0.25), out);
  startNoise(n, t, big ? 0.7 : 0.45);
  // detuned inharmonic metal partials (FM clang)
  const parts = big ? [211, 317, 473, 693] : [287, 431, 659];
  for (let i = 0; i < parts.length; i++) {
    fmBell(A, out, t + Math.random() * 0.02, parts[i] * r * (0.97 + Math.random() * 0.06),
      1.618, 2.5, (big ? 0.4 : 0.3) / (1 + i * 0.5), (big ? 0.5 : 0.3) - i * 0.04);
  }
}
function crash_soft(A, out, t, o) {
  crashCommon(A, out, t, o.rate || 1, false);
  return 0.6;
}
function crash_hard(A, out, t, o) {
  const r = o.rate || 1;
  crashCommon(A, out, t, r, true);
  // low boom
  const b = osc(A, 'sine', 70 * r, t);
  b.frequency.exponentialRampToValueAtTime(34, t + 0.4);
  chain(b, env(A, t, 0.004, 1.0, 0.5), out);
  b.start(t); b.stop(t + 0.6);
  // glass tinkles — short high sine pings scattered after impact
  for (let i = 0; i < 7; i++) {
    const tt = t + 0.05 + Math.random() * 0.45;
    ping(A, out, tt, (2600 + Math.random() * 3400) * r, 0.10 + Math.random() * 0.08, 0.05 + Math.random() * 0.06);
  }
  return 1.1;
}

function horn(A, out, t, o) {
  const r = o.rate || 1;
  const dur = o.duration || 0.42;
  const lp = filt(A, 'lowpass', 2400, 1.2);
  const g = A.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.55, t + 0.015);
  g.gain.setValueAtTime(0.55, t + dur - 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  chain(lp, g, out);
  for (const f of [352, 447]) {
    const a = osc(A, 'sawtooth', f * r * 1.06, t); // attack blip: starts sharp, settles
    a.frequency.exponentialRampToValueAtTime(f * r, t + 0.06);
    const sq = osc(A, 'square', f * r * 0.5, t);
    const sg = A.ctx.createGain(); sg.gain.value = 0.35;
    a.connect(lp); chain(sq, sg, lp);
    a.start(t); sq.start(t);
    a.stop(t + dur + 0.05); sq.stop(t + dur + 0.05);
  }
  return dur + 0.1;
}

function footstep(A, out, t, o) {
  const r = (o.rate || 1) * (0.85 + Math.random() * 0.3); // subtle pitch variance
  const n = noise(A, 'white');
  const bp = filt(A, 'bandpass', 420 * r, 1.1);
  bp.frequency.exponentialRampToValueAtTime(180 * r, t + 0.05);
  chain(n, bp, env(A, t, 0.002, 0.5, 0.055), out);
  startNoise(n, t, 0.09);
  const k = osc(A, 'sine', 95 * r, t);
  chain(k, env(A, t, 0.001, 0.22, 0.04), out);
  k.start(t); k.stop(t + 0.08);
  return 0.12;
}

function doorClunk(A, out, t, r, open) {
  const n = noise(A, 'white');
  chain(n, filt(A, 'lowpass', (open ? 900 : 650) * r, 1), env(A, t, 0.002, 0.6, open ? 0.12 : 0.08), out);
  startNoise(n, t, 0.2);
  const k = osc(A, 'sine', 128 * r, t);
  k.frequency.exponentialRampToValueAtTime(70, t + 0.09);
  chain(k, env(A, t, 0.001, open ? 0.5 : 0.75, 0.11), out);
  k.start(t); k.stop(t + 0.18);
  if (!open) { // latch click on close
    const c = noise(A, 'white');
    chain(c, filt(A, 'bandpass', 2600, 2), env(A, t + 0.045, 0.001, 0.3, 0.03), out);
    startNoise(c, t + 0.045, 0.05);
  }
  return 0.3;
}
function door_open(A, out, t, o) { return doorClunk(A, out, t, o.rate || 1, true); }
function door_close(A, out, t, o) { return doorClunk(A, out, t, o.rate || 1, false); }

function pickup_money(A, out, t, o) {
  const r = o.rate || 1;
  const steps = [880, 1174.7, 1568, 2093];
  for (let i = 0; i < steps.length; i++) {
    fmBell(A, out, t + i * 0.055, steps[i] * r, 3.01, 1.8, 0.28 - i * 0.03, 0.22);
  }
  return 0.5;
}

function missionMotif(A, out, t, r, notes, gap, padFreqs, lpF, noteDur) {
  for (let i = 0; i < notes.length; i++) note(A, out, t + i * gap, notes[i] * r, 0.4, noteDur);
  pad(A, out, t, padFreqs.map((f) => f * r), 0.16, 0.15, notes.length * gap + 0.9, lpF);
  return notes.length * gap + 1.0;
}
function mission_start(A, out, t, o) {
  return missionMotif(A, out, t, o.rate || 1, [392, 523.25, 659.25], 0.13, [261.6, 329.6, 392], 1400, 0.4);
}
function mission_complete(A, out, t, o) {
  const r = o.rate || 1;
  const d = missionMotif(A, out, t, r, [523.25, 659.25, 784], 0.14, [261.6, 329.6, 392, 523.25], 1800, 0.5);
  fmBell(A, out, t + 0.42, 1046.5 * r, 3.01, 1.5, 0.3, 0.6); // octave sparkle on top
  return d;
}
function mission_fail(A, out, t, o) {
  return missionMotif(A, out, t, o.rate || 1, [440, 349.23, 293.66], 0.24, [146.8, 174.6, 220], 700, 0.55);
}

function splash(A, out, t, o) {
  const r = o.rate || 1;
  const n = noise(A, 'pink');
  const lp = filt(A, 'lowpass', 3200 * r, 0.7);
  lp.frequency.exponentialRampToValueAtTime(260, t + 0.55);
  const g = A.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.9, t + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
  chain(n, lp, g, out);
  startNoise(n, t, 0.8);
  // droplets
  for (let i = 0; i < 4; i++) {
    ping(A, out, t + 0.12 + Math.random() * 0.3, 900 + Math.random() * 1400, 0.08, 0.05);
  }
  return 0.85;
}

function police_blip(A, out, t, o) {
  const r = o.rate || 1;
  const s = osc(A, 'sawtooth', 720 * r, t);
  // fast yelp: up-down-up over ~0.35s
  s.frequency.exponentialRampToValueAtTime(1450 * r, t + 0.09);
  s.frequency.exponentialRampToValueAtTime(740 * r, t + 0.19);
  s.frequency.exponentialRampToValueAtTime(1420 * r, t + 0.3);
  const bp = filt(A, 'bandpass', 1100 * r, 0.8);
  const g = A.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.5, t + 0.02);
  g.gain.setValueAtTime(0.5, t + 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.37);
  chain(s, bp, g, out);
  s.start(t); s.stop(t + 0.4);
  return 0.45;
}

function gullChirp(A, out, t, f0, dur) {
  const s = osc(A, 'sawtooth', f0, t);
  s.frequency.exponentialRampToValueAtTime(f0 * 0.62, t + dur);
  const vib = osc(A, 'sine', 26, t);
  const vg = A.ctx.createGain(); vg.gain.value = f0 * 0.05;
  chain(vib, vg).connect(s.frequency);
  const formant = filt(A, 'bandpass', 2600, 3.5);
  const g = A.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.6, t + dur * 0.25);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  chain(s, formant, g, out);
  s.start(t); vib.start(t); s.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
}
function seagull(A, out, t, o) {
  const r = (o.rate || 1) * (0.9 + Math.random() * 0.2);
  gullChirp(A, out, t, 1350 * r, 0.28);
  gullChirp(A, out, t + 0.34, 1150 * r, 0.34);
  return 0.75;
}

function jump(A, out, t, o) {
  const r = o.rate || 1;
  const n = noise(A, 'pink');
  const bp = filt(A, 'bandpass', 350 * r, 1);
  bp.frequency.exponentialRampToValueAtTime(1100 * r, t + 0.18);
  chain(n, bp, env(A, t, 0.03, 0.28, 0.16), out);
  startNoise(n, t, 0.25);
  return 0.3;
}
function land(A, out, t, o) {
  const r = o.rate || 1;
  const th = osc(A, 'sine', 120 * r, t);
  th.frequency.exponentialRampToValueAtTime(52, t + 0.09);
  chain(th, env(A, t, 0.002, 0.7, 0.11), out);
  th.start(t); th.stop(t + 0.16);
  const n = noise(A, 'white');
  chain(n, filt(A, 'lowpass', 700, 1), env(A, t, 0.002, 0.35, 0.06), out);
  startNoise(n, t, 0.1);
  return 0.2;
}

function ricochet(A, out, t, o) {
  const r = o.rate || 1;
  const p = osc(A, 'triangle', 2600 * r, t);
  p.frequency.exponentialRampToValueAtTime(480 * r, t + 0.32);
  const vib = osc(A, 'sine', 60, t);
  const vg = A.ctx.createGain(); vg.gain.value = 90;
  chain(vib, vg).connect(p.frequency);
  chain(p, env(A, t, 0.001, 0.4, 0.3), out);
  p.start(t); vib.start(t); p.stop(t + 0.38); vib.stop(t + 0.38);
  const n = noise(A, 'white'); // zip
  chain(n, filt(A, 'bandpass', 3400, 2), env(A, t, 0.001, 0.25, 0.05), out);
  startNoise(n, t, 0.08);
  return 0.45;
}

function explosion(A, out, t, o) {
  const r = o.rate || 1;
  // initial crack
  const c = noise(A, 'white');
  chain(c, filt(A, 'highpass', 900, 0.7), env(A, t, 0.001, 0.9, 0.09), out);
  startNoise(c, t, 0.15);
  // main body
  const n = noise(A, 'brown');
  const lp = filt(A, 'lowpass', 900 * r, 0.7);
  lp.frequency.exponentialRampToValueAtTime(120, t + 1.1);
  chain(n, lp, env(A, t, 0.005, 1.4, 1.0), out);
  startNoise(n, t, 1.3);
  // sub drop
  const sub = osc(A, 'sine', 82 * r, t);
  sub.frequency.exponentialRampToValueAtTime(26, t + 0.7);
  chain(sub, env(A, t, 0.004, 1.3, 0.8), out);
  sub.start(t); sub.stop(t + 0.9);
  // rumble tail
  const rb = noise(A, 'brown');
  chain(rb, filt(A, 'lowpass', 140, 0.6), env(A, t + 0.3, 0.15, 0.5, 1.6), out);
  startNoise(rb, t + 0.3, 2.2);
  return 2.6;
}

function heal(A, out, t, o) {
  const r = o.rate || 1;
  // warm major-add9 swell
  pad(A, out, t, [261.6 * r, 329.6 * r, 392 * r, 587.3 * r], 0.22, 0.3, 1.3, 1200);
  fmBell(A, out, t + 0.25, 1046.5 * r, 2.0, 1.2, 0.15, 0.7);
  return 1.4;
}

function punch(A, out, t, o) {
  const r = o.rate || 1;
  const k = osc(A, 'sine', 160 * r, t);
  k.frequency.exponentialRampToValueAtTime(48, t + 0.1);
  chain(k, env(A, t, 0.001, 1.0, 0.12), out);
  k.start(t); k.stop(t + 0.18);
  const n = noise(A, 'white');
  chain(n, filt(A, 'bandpass', 1200, 0.8), env(A, t, 0.001, 0.4, 0.045), out);
  startNoise(n, t, 0.08);
  return 0.2;
}

function scream(A, out, t, o) {
  const r = o.rate || 1;
  const s = osc(A, 'sawtooth', 620 * r, t);
  s.frequency.setValueAtTime(620 * r, t + 0.12);
  s.frequency.exponentialRampToValueAtTime(240 * r, t + 0.5); // comedic pitch fall
  const vib = osc(A, 'sine', 7, t);
  const vg = A.ctx.createGain(); vg.gain.value = 28 * r;
  chain(vib, vg).connect(s.frequency);
  const f1 = filt(A, 'bandpass', 900, 2.5);  // "aah" formants sweeping down
  const f2 = filt(A, 'bandpass', 1900, 3);
  f1.frequency.exponentialRampToValueAtTime(500, t + 0.5);
  f2.frequency.exponentialRampToValueAtTime(1100, t + 0.5);
  const g = A.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.6, t + 0.04);
  g.gain.setValueAtTime(0.55, t + 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
  s.connect(f1); s.connect(f2); f1.connect(g); f2.connect(g); g.connect(out);
  s.start(t); vib.start(t); s.stop(t + 0.6); vib.stop(t + 0.6);
  return 0.65;
}

function whistle(A, out, t, o) {
  const r = o.rate || 1;
  const s = osc(A, 'sine', 1750 * r, t);
  s.frequency.exponentialRampToValueAtTime(2450 * r, t + 0.16);
  s.frequency.exponentialRampToValueAtTime(1950 * r, t + 0.42);
  const vib = osc(A, 'sine', 14, t);
  const vg = A.ctx.createGain(); vg.gain.value = 30;
  chain(vib, vg).connect(s.frequency);
  const g = A.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.35, t + 0.03);
  g.gain.setValueAtTime(0.32, t + 0.38);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
  chain(s, g, out);
  s.start(t); vib.start(t); s.stop(t + 0.55); vib.stop(t + 0.55);
  return 0.6;
}

// tire screech — squealing tone pair + rubber-hiss noise (VehicleSystem drifts)
function screech(A, out, t, o) {
  const r = o.rate || 1;
  for (const f of [900, 1180]) {
    const s = osc(A, 'sawtooth', f * r, t);
    s.frequency.exponentialRampToValueAtTime(f * r * 0.82, t + 0.2);
    const vib = osc(A, 'sine', 30, t);
    const vg = A.ctx.createGain(); vg.gain.value = 55;
    chain(vib, vg).connect(s.frequency);
    chain(s, filt(A, 'bandpass', f * r, 3.2), env(A, t, 0.012, 0.22, 0.18), out);
    s.start(t); vib.start(t); s.stop(t + 0.24); vib.stop(t + 0.24);
  }
  const n = noise(A, 'white');
  chain(n, filt(A, 'bandpass', 2200 * r, 1.1), env(A, t, 0.008, 0.18, 0.16), out);
  startNoise(n, t, 0.2);
  return 0.28;
}

function checkpoint(A, out, t, o) {
  const r = o.rate || 1;
  const f0 = 784 * r; // marimba-ish: odd inharmonic partials, woody attack
  const parts = [[1, 0.5, 0.4], [3.9, 0.2, 0.14], [9.2, 0.08, 0.07]];
  for (const [ratio, peak, dur] of parts) ping(A, out, t, f0 * ratio, peak, dur);
  const n = noise(A, 'white');
  chain(n, filt(A, 'bandpass', 1800, 1.5), env(A, t, 0.001, 0.2, 0.02), out);
  startNoise(n, t, 0.04);
  return 0.5;
}

export const SFX = {
  gunshot, crash_soft, crash_hard, horn, door_open, door_close, footstep,
  pickup_money, mission_start, mission_complete, mission_fail, punch, splash,
  police_blip, seagull, jump, land, ricochet, explosion, heal, scream, whistle, checkpoint,
  screech,
};
