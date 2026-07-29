// CARIOCA — procedural baile funk. 130bpm tamborzão, sample-accurate lookahead
// scheduler on the AudioContext clock. Key: F minor. All layers share one step
// counter and one nextNoteTime → zero drift, ever.

const LOOKAHEAD_MS = 25;     // scheduler tick
const AHEAD_S = 0.1;         // how far to schedule into the future

// note frequencies (F minor world)
const F1 = 43.65, Ab1 = 51.91, C2 = 65.41, Eb2 = 77.78, Db2 = 69.30;
const AGOGO_HI = 1244, AGOGO_LO = 830; // Eb6 / Ab5-ish bell tones

// ---- patterns: 16 sixteenths per bar, 4-bar phrase ------------------------
// TAMBORZÃO: sub hits the "boom . . boom . . boom" (0,3,6), the rim answers
// in the second half (8,11,14) — the classic call & response.
const SUB = [
  { 0: F1, 3: F1, 6: F1 },
  { 0: F1, 3: F1, 6: F1 },
  { 0: F1, 3: F1, 6: F1, 10: Ab1 },
  { 0: F1, 3: Ab1, 6: C2, 11: Eb2, 14: Db2 }, // turnaround bar
];
const RIM = [
  { 8: 1, 11: 0.8, 14: 1 },
  { 8: 1, 11: 0.8, 14: 1 },
  { 8: 1, 10: 0.5, 11: 0.8, 14: 1 },
  { 8: 1, 10: 0.6, 12: 0.7, 14: 1, 15: 0.5 },
];
const CLAP = { 4: 1, 12: 1 };
// shaker velocity groove (accent on the beat, push on the "a")
const SHAKER_VEL = [1, 0.3, 0.5, 0.65, 0.9, 0.3, 0.5, 0.6, 1, 0.3, 0.55, 0.65, 0.9, 0.35, 0.5, 0.75];
// agogô riff over 2 bars (step within 32 → hi/lo)
const AGOGO = { 2: 1, 5: 1, 7: 0, 10: 1, 13: 0, 18: 1, 20: 0, 23: 1, 25: 0, 28: 1, 30: 0 };
// minor stab chord (Fm: F3 Ab3 C4) at phrase heads when intensity maxed
const STAB = [174.61, 207.65, 261.63];

export class Music {
  constructor(A, bus) {
    this.A = A;
    this.ctx = A.ctx;
    this.running = false;
    this.timer = null;
    this.step = 0;           // global sixteenth counter
    this.nextTime = 0;       // ctx time of this.step
    this.intensity = 0.4;    // smoothed, actual
    this.target = 0.4;       // requested via setMusicIntensity

    // bus → brightness lowpass → fader → out
    this.lp = A.ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 3000;
    this.lp.Q.value = 0.4;
    this.fader = A.ctx.createGain();
    this.fader.gain.value = 0.0001;
    this.lp.connect(this.fader).connect(bus);
    this.voiceIn = this.lp;  // all voices connect here

    // gentle saturation for the sub so it reads on small speakers
    this.subShaper = A.ctx.createWaveShaper();
    const curve = new Float32Array(257);
    for (let i = 0; i < 257; i++) {
      const x = (i / 128) - 1;
      curve[i] = Math.tanh(x * 1.8);
    }
    this.subShaper.curve = curve;
    this.subShaper.connect(this.voiceIn);
  }

  get bpm() { return 128 + this.intensity * 10; }
  get spb() { return 60 / this.bpm / 4; } // seconds per sixteenth

  start() {
    if (this.running) return;
    this.running = true;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.fader.gain.setTargetAtTime(0.9, this.ctx.currentTime, 1.5);
    const tick = () => {
      if (!this.running) return;
      try { this._schedule(); } catch (e) { console.error('[audio] music scheduler:', e); }
      this.timer = setTimeout(tick, LOOKAHEAD_MS);
    };
    tick();
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.fader.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.4);
  }

  setIntensity(v) { this.target = Math.min(1, Math.max(0, v)); }

  // called from AudioEngine.update — smooth intensity + brightness (audio-rate params
  // are already smoothed; this is the musical-level lag so drops feel intentional)
  update(dt) {
    const k = 1 - Math.exp(-dt * 0.8);
    this.intensity += (this.target - this.intensity) * k;
    if (this.running) {
      this.lp.frequency.setTargetAtTime(1600 + this.intensity * 9000, this.ctx.currentTime, 0.3);
    }
  }

  _schedule() {
    const ctx = this.ctx;
    // if the tab slept and we fell behind, jump the grid forward (keeps phase)
    if (this.nextTime < ctx.currentTime - 0.25) {
      const missed = Math.ceil((ctx.currentTime - this.nextTime) / this.spb);
      this.step += missed;
      this.nextTime += missed * this.spb;
    }
    while (this.nextTime < ctx.currentTime + AHEAD_S) {
      this._playStep(this.step, this.nextTime);
      this.nextTime += this.spb; // bpm sampled per-step → tempo eases smoothly, no drift
      this.step++;
    }
  }

  _playStep(step, t) {
    const i = this.intensity;
    const s16 = step % 16;          // step in bar
    const bar = (step >> 4) % 4;    // bar in phrase
    const s32 = step % 32;

    // SHAKER — always on, the heartbeat of the chill state
    {
      const vel = SHAKER_VEL[s16] * (0.92 + Math.random() * 0.16);
      this._shaker(t, vel * (0.4 + i * 0.35));
    }
    // AGOGÔ — in from the very bottom
    if (i >= 0.08 && AGOGO[s32] !== undefined) {
      this._agogo(t, AGOGO[s32] ? AGOGO_HI : AGOGO_LO, 0.30 + i * 0.18);
    }
    // SUB 808 — enters ~0.3
    if (i >= 0.28) {
      const f = SUB[bar][s16];
      if (f !== undefined) this._sub(t, f, 0.65 + i * 0.5);
    }
    // RIM answer — with the sub
    if (i >= 0.32) {
      const v = RIM[bar][s16];
      if (v !== undefined) this._rim(t, v * (0.45 + i * 0.35));
    }
    // CLAP backbeat — driving state
    if (i >= 0.55 && CLAP[s16] !== undefined) {
      this._clap(t, 0.35 + i * 0.3);
    }
    // MINOR STAB — max tension, phrase heads (bars 1 & 3)
    if (i >= 0.8 && s16 === 0 && (bar === 0 || bar === 2)) {
      this._stab(t, 0.16 + (i - 0.8) * 0.8);
    }
    // PITCH RISER — into each phrase when things are hot
    if (i >= 0.6 && s16 === 0 && bar === 3) {
      this._riser(t, this.spb * 16, 0.12 + i * 0.1);
    }
  }

  // ---- voices -------------------------------------------------------------

  _env(t, a, peak, d) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    return g;
  }
  _noiseSrc(kind, t, dur) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.A[kind];
    s.loop = true;
    s.start(t, Math.random() * (s.buffer.duration - 0.1));
    s.stop(t + dur);
    return s;
  }

  _sub(t, freq, vel) {
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 2.6, t);       // pitch-drop click gives the 808 knock
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.035);
    const g = this._env(t, 0.004, vel, 0.34);
    o.connect(g).connect(this.subShaper);
    o.start(t); o.stop(t + 0.4);
  }

  _shaker(t, vel) {
    const n = this._noiseSrc('white', t, 0.06);
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 6500; hp.Q.value = 0.7;
    const g = this._env(t, 0.005, vel * 0.28, 0.045);
    n.connect(hp).connect(g).connect(this.voiceIn);
  }

  _rim(t, vel) {
    const n = this._noiseSrc('white', t, 0.03);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1900; bp.Q.value = 2.5;
    const g = this._env(t, 0.001, vel * 0.7, 0.025);
    n.connect(bp).connect(g).connect(this.voiceIn);
    const o = this.ctx.createOscillator(); // woody body
    o.type = 'sine'; o.frequency.value = 840;
    const og = this._env(t, 0.001, vel * 0.35, 0.03);
    o.connect(og).connect(this.voiceIn);
    o.start(t); o.stop(t + 0.05);
  }

  _clap(t, vel) {
    // three micro-bursts then the body — classic clap
    for (let k = 0; k < 3; k++) {
      const tt = t + k * 0.011;
      const n = this._noiseSrc('white', tt, 0.02);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1150; bp.Q.value = 1.4;
      const g = this._env(tt, 0.001, vel * 0.5, 0.015);
      n.connect(bp).connect(g).connect(this.voiceIn);
    }
    const n = this._noiseSrc('white', t + 0.033, 0.15);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1000; bp.Q.value = 1.1;
    const g = this._env(t + 0.033, 0.001, vel * 0.6, 0.12);
    n.connect(bp).connect(g).connect(this.voiceIn);
  }

  _agogo(t, freq, vel) {
    // metallic bell: two slightly inharmonic partials
    for (const [ratio, amt, dur] of [[1, 1, 0.11], [2.57, 0.35, 0.06]]) {
      const o = this.ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = freq * ratio;
      const g = this._env(t, 0.001, vel * 0.32 * amt, dur);
      o.connect(g).connect(this.voiceIn);
      o.start(t); o.stop(t + dur + 0.03);
    }
  }

  _stab(t, vel) {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 3;
    lp.frequency.setValueAtTime(3000, t);
    lp.frequency.exponentialRampToValueAtTime(500, t + 0.28);
    const g = this._env(t, 0.005, vel, 0.3);
    lp.connect(g).connect(this.voiceIn);
    for (const f of STAB) {
      for (const det of [-8, 7]) {
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
        const og = this.ctx.createGain(); og.gain.value = 0.33;
        o.connect(og).connect(lp);
        o.start(t); o.stop(t + 0.38);
      }
    }
  }

  _riser(t, dur, vel) {
    const n = this._noiseSrc('white', t, dur);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 5;
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(4500, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + dur * 0.9);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    n.connect(bp).connect(g).connect(this.voiceIn);
  }
}
