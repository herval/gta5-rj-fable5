// CARIOCA — AudioEngine. 100% Web Audio synthesis, zero samples.
// Graph: voices → buses → master gain → soft-knee compressor → destination.
// Positional audio = equal-power stereo pan from listener-space azimuth + 1/d rolloff.

import { SFX } from './Sfx.js';
import { Ambience } from './Ambience.js';
import { Music } from './Music.js';

const REF_DIST = 9;        // distance (m) at which positional gain = 1
const CULL_DIST = 280;     // beyond this, one-shots are skipped entirely
const MAX_VOICES = 30;

export class AudioEngine {
  constructor(game) {
    this.game = game;
    this.ok = false;
    this._warned = new Set();
    this._voices = 0;
    this._engines = new Map();
    this._sirens = new Map();
    this._pg = { pan: 0, gain: 0, dist: 0 };   // reused, hot path
    this._tmpPos = { x: 0, y: 0, z: 0 };       // reused for scheduled ambient calls
    // listener frame (position, right, forward) — plain numbers, no allocs
    this._lx = 0; this._ly = 0; this._lz = 0;
    this._rx = 1; this._ry = 0; this._rz = 0;
    this._fx = 0; this._fy = 0; this._fz = -1;

    this._ambCtx = { oceanNear: 0, day: 1, night: 0, elev: 0, inVehicle: false };
    this._ambTargets = { ocean: 0, foam: 0, wind: 0, city: 0, crickets: 0 }; // reused per frame
    this._gullTimer = 3;
    this._hornTimer = 14;
    this._extIntensity = 0.4;
    this._wantedFloor = 0;

    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      const ctx = this.ctx;

      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -18;
      this.comp.knee.value = 28;          // soft knee
      this.comp.ratio.value = 6;
      this.comp.attack.value = 0.004;
      this.comp.release.value = 0.24;
      this.master.connect(this.comp).connect(ctx.destination);

      const bus = (v) => { const g = ctx.createGain(); g.gain.value = v; g.connect(this.master); return g; };
      this.sfxBus = bus(1.0);
      this.engineBus = bus(0.85);
      this.sirenBus = bus(0.7);
      this.ambBus = bus(0.55);
      this.musicBus = bus(0.5);

      this._makeNoise();
      // shared kit handed to synth helpers
      this.kit = { ctx, white: this.white, pink: this.pink, brown: this.brown };

      this.amb = new Ambience(this.kit, this.ambBus);
      this.music = new Music(this.kit, this.musicBus);
      this.ok = true;
    } catch (err) {
      console.error('[audio] Web Audio unavailable:', err);
    }

    // music tension follows wanted level even if nobody calls setMusicIntensity
    game.on('wanted-changed', (d) => {
      const lvl = d && typeof d.level === 'number' ? d.level : 0;
      this._wantedFloor = lvl > 0 ? 0.35 + lvl * 0.13 : 0;
    });
  }

  _makeNoise() {
    const ctx = this.ctx;
    const sr = ctx.sampleRate, len = 2 * sr;
    const mk = () => ctx.createBuffer(1, len, sr);
    this.white = mk(); this.pink = mk(); this.brown = mk();
    const w = this.white.getChannelData(0);
    const p = this.pink.getChannelData(0);
    const b = this.brown.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
    for (let i = 0; i < len; i++) {
      const x = Math.random() * 2 - 1;
      w[i] = x;
      // Paul Kellet pink filter
      b0 = 0.99886 * b0 + x * 0.0555179;
      b1 = 0.99332 * b1 + x * 0.0750759;
      b2 = 0.96900 * b2 + x * 0.1538520;
      b3 = 0.86650 * b3 + x * 0.3104856;
      b4 = 0.55000 * b4 + x * 0.5329522;
      b5 = -0.7616 * b5 - x * 0.0168980;
      p[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11;
      b6 = x * 0.115926;
      // brown: leaky integrator
      br = (br + 0.02 * x) / 1.02;
      b[i] = br * 3.5;
    }
  }

  // ---- lifecycle ----------------------------------------------------------

  resume() {
    if (!this.ok) return;
    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch((e) => console.error('[audio] resume failed:', e));
    }
  }

  get _live() { return this.ok && this.ctx.state === 'running'; }

  // ---- listener + positional helper --------------------------------------

  setListener(camera) {
    if (!this.ok || !camera) return;
    const e = camera.matrixWorld.elements;
    this._rx = e[0]; this._ry = e[1]; this._rz = e[2];
    this._fx = -e[8]; this._fy = -e[9]; this._fz = -e[10];
    this._lx = e[12]; this._ly = e[13]; this._lz = e[14];
  }

  // compute {pan, gain, dist} for a world position into this._pg (reused object)
  _panGain(x, y, z) {
    const dx = x - this._lx, dy = (y || 0) - this._ly, dz = z - this._lz;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const pg = this._pg;
    pg.dist = dist;
    if (dist < 0.001) { pg.pan = 0; pg.gain = 1; return pg; }
    const inv = 1 / dist;
    const side = (dx * this._rx + dy * this._ry + dz * this._rz) * inv;
    const front = (dx * this._fx + dy * this._fy + dz * this._fz) * inv;
    pg.pan = Math.max(-1, Math.min(1, side)) * 0.85;
    pg.gain = REF_DIST / Math.max(dist, REF_DIST);
    if (front < 0) pg.gain *= 1 + front * 0.2; // sounds behind slightly duller
    return pg;
  }

  // tiny helper from the spec: route `node` through equal-power pan + distance
  // gain for `worldPos`; returns the output node (already connected to sfxBus).
  positional(node, worldPos, bus) {
    const pg = this._panGain(worldPos.x, worldPos.y, worldPos.z);
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pg.pan;
    const g = this.ctx.createGain();
    g.gain.value = pg.gain;
    node.connect(panner).connect(g).connect(bus || this.sfxBus);
    return g;
  }

  // ---- one-shots ----------------------------------------------------------

  play(name, opts) {
    if (!this._live) return;
    const fn = SFX[name];
    if (!fn) {
      if (!this._warned.has(name)) {
        this._warned.add(name);
        console.warn(`[audio] unknown sound "${name}"`);
      }
      return;
    }
    const o = opts || {};
    let vol = o.volume !== undefined ? o.volume : 1;
    const shot = this.ctx.createGain();
    let tail = shot;
    if (o.position) {
      const pg = this._panGain(o.position.x, o.position.y || 0, o.position.z);
      if (pg.dist > CULL_DIST && name !== 'explosion') return;
      vol *= pg.gain;
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = pg.pan;
      shot.connect(panner);
      tail = panner;
    }
    if (vol <= 0.002) return;
    if (this._voices >= MAX_VOICES && vol < 0.5) return; // shed quiet voices under load
    shot.gain.value = Math.min(vol, 2);
    tail.connect(this.sfxBus);
    this._voices++;
    const t = this.ctx.currentTime + 0.005;
    let dur = 0.5;
    try {
      dur = fn(this.kit, shot, t, o) || 0.5;
    } catch (err) {
      console.error(`[audio] sfx "${name}" failed:`, err);
    }
    setTimeout(() => {
      try { shot.disconnect(); tail.disconnect(); } catch (e) { /* already gone */ }
      this._voices--;
    }, (dur + 0.25) * 1000);
  }

  // ---- engines (continuous, per vehicle) ----------------------------------

  createEngine(id) {
    if (!this.ok || this._engines.has(id)) return;
    const ctx = this.ctx;
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass'; lpf.frequency.value = 300; lpf.Q.value = 1.1;
    const putterG = ctx.createGain(); putterG.gain.value = 1; // AM'd at firing rate
    const vol = ctx.createGain(); vol.gain.value = 0.0001;
    const panner = ctx.createStereoPanner();
    const posG = ctx.createGain(); posG.gain.value = 1;
    lpf.connect(putterG).connect(vol).connect(panner).connect(posG).connect(this.engineBus);

    const mkSaw = (det) => {
      const s = ctx.createOscillator();
      s.type = 'sawtooth'; s.frequency.value = 55; s.detune.value = det;
      const g = ctx.createGain(); g.gain.value = 0.4;
      s.connect(g).connect(lpf); s.start();
      return s;
    };
    const saw1 = mkSaw(-9), saw2 = mkSaw(8);
    const sub = ctx.createOscillator();
    sub.type = 'sine'; sub.frequency.value = 27.5;
    const subG = ctx.createGain(); subG.gain.value = 0.6;
    sub.connect(subG).connect(lpf); sub.start();
    // throttle "roar" noise
    const nz = ctx.createBufferSource();
    nz.buffer = this.pink; nz.loop = true;
    const nzBp = ctx.createBiquadFilter();
    nzBp.type = 'bandpass'; nzBp.frequency.value = 900; nzBp.Q.value = 0.6;
    const nzG = ctx.createGain(); nzG.gain.value = 0.0001;
    nz.connect(nzBp).connect(nzG).connect(lpf);
    nz.start(0, Math.random() * 1.5);
    // idle wobble LFO → saw pitch (depth fades out as rpm rises)
    const wob = ctx.createOscillator();
    wob.type = 'sine'; wob.frequency.value = 4.5 + Math.random() * 1.5;
    const wobG = ctx.createGain(); wobG.gain.value = 3;
    wob.connect(wobG);
    wobG.connect(saw1.frequency); wobG.connect(saw2.frequency); wobG.connect(sub.frequency);
    wob.start();
    // exhaust putter: square AM at the firing rate — lopes at idle, smooths at speed
    const put = ctx.createOscillator();
    put.type = 'square'; put.frequency.value = 27;
    const putD = ctx.createGain(); putD.gain.value = 0.2;
    put.connect(putD).connect(putterG.gain);
    put.start();

    this._engines.set(id, { saw1, saw2, sub, nz, nzG, wob, wobG, put, putD, lpf, vol, panner, posG });
  }

  setEngine(id, p) {
    if (!this.ok) return;
    const E = this._engines.get(id);
    if (!E || !p) return;
    const t = this.ctx.currentTime;
    const rpm = Math.max(0, Math.min(1, p.rpm || 0));
    const th = Math.max(0, Math.min(1, p.throttle || 0));
    const f = 52 + rpm * 175 + th * 14;
    // setTargetAtTime everywhere — zero zipper noise
    E.saw1.frequency.setTargetAtTime(f, t, 0.06);
    E.saw2.frequency.setTargetAtTime(f * 1.006, t, 0.06);
    E.sub.frequency.setTargetAtTime(f * 0.5, t, 0.06);
    E.lpf.frequency.setTargetAtTime(240 + th * 2400 + rpm * 1100, t, 0.09);
    E.nzG.gain.setTargetAtTime(0.03 + th * 0.4 + rpm * 0.1, t, 0.09);
    E.wobG.gain.setTargetAtTime((1 - rpm) * (1 - rpm) * 3.5, t, 0.15);
    E.put.frequency.setTargetAtTime(f * 0.5, t, 0.06);
    E.putD.gain.setTargetAtTime(0.06 + (1 - rpm) * 0.18, t, 0.15);
    const wanted = p.volume !== undefined ? p.volume : 1;
    E.vol.gain.setTargetAtTime(Math.max(0.0001, wanted * 0.5), t, 0.08);
    if (p.position) {
      const pg = this._panGain(p.position.x, p.position.y || 0, p.position.z);
      E.panner.pan.setTargetAtTime(pg.pan, t, 0.08);
      E.posG.gain.setTargetAtTime(Math.max(0.0001, pg.gain), t, 0.08);
    } else {
      E.panner.pan.setTargetAtTime(0, t, 0.08);
      E.posG.gain.setTargetAtTime(1, t, 0.08);
    }
  }

  removeEngine(id) {
    if (!this.ok) return;
    const E = this._engines.get(id);
    if (!E) return;
    this._engines.delete(id);
    const t = this.ctx.currentTime;
    E.vol.gain.setTargetAtTime(0.0001, t, 0.05);
    setTimeout(() => {
      try {
        E.saw1.stop(); E.saw2.stop(); E.sub.stop(); E.nz.stop(); E.wob.stop(); E.put.stop();
        E.posG.disconnect();
      } catch (e) { /* already stopped */ }
    }, 300);
  }

  // ---- sirens --------------------------------------------------------------

  startSiren(id, pos) {
    if (!this.ok) return;
    if (this._sirens.has(id)) { this.updateSiren(id, pos); return; }
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth'; osc.frequency.value = 850;
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine'; osc2.frequency.value = 1700;
    // the wail: slow LFO sweeping the pitch up and down
    const lfo = ctx.createOscillator();
    lfo.type = 'sine'; lfo.frequency.value = 0.42;
    const lfoG = ctx.createGain(); lfoG.gain.value = 290;
    lfo.connect(lfoG);
    lfoG.connect(osc.frequency);
    const lfoG2 = ctx.createGain(); lfoG2.gain.value = 2; // double depth for the octave partial
    lfoG.connect(lfoG2).connect(osc2.frequency);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1250; bp.Q.value = 0.8;
    const o2g = ctx.createGain(); o2g.gain.value = 0.25;
    const vol = ctx.createGain(); vol.gain.value = 0.0001;
    const panner = ctx.createStereoPanner();
    const posG = ctx.createGain();
    osc.connect(bp); osc2.connect(o2g).connect(bp);
    bp.connect(vol).connect(panner).connect(posG).connect(this.sirenBus);
    osc.start(); osc2.start(); lfo.start();
    const t = ctx.currentTime;
    vol.gain.setTargetAtTime(0.55, t, 0.3);
    const S = { osc, osc2, lfo, vol, panner, posG, lastDist: -1, lastT: t };
    this._sirens.set(id, S);
    this.updateSiren(id, pos);
  }

  updateSiren(id, pos) {
    if (!this.ok) return;
    const S = this._sirens.get(id);
    if (!S || !pos) return;
    const t = this.ctx.currentTime;
    const pg = this._panGain(pos.x, pos.y || 0, pos.z);
    S.panner.pan.setTargetAtTime(pg.pan, t, 0.1);
    S.posG.gain.setTargetAtTime(Math.max(0.0001, pg.gain), t, 0.1);
    // doppler-ish: radial velocity → detune (≈ 5 cents per m/s)
    const dtc = t - S.lastT;
    if (S.lastDist >= 0 && dtc > 0.04) {
      const vr = (pg.dist - S.lastDist) / dtc; // + receding, − approaching
      const cents = Math.max(-350, Math.min(350, -vr * 5));
      S.osc.detune.setTargetAtTime(cents, t, 0.2);
      S.osc2.detune.setTargetAtTime(cents, t, 0.2);
      S.lastDist = pg.dist; S.lastT = t;
    } else if (S.lastDist < 0) {
      S.lastDist = pg.dist; S.lastT = t;
    }
  }

  stopSiren(id) {
    if (!this.ok) return;
    const S = this._sirens.get(id);
    if (!S) return;
    this._sirens.delete(id);
    S.vol.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.15);
    setTimeout(() => {
      try { S.osc.stop(); S.osc2.stop(); S.lfo.stop(); S.posG.disconnect(); } catch (e) { /* */ }
    }, 700);
  }

  // ---- ambience ------------------------------------------------------------

  startAmbience() {
    if (!this.ok) return;
    try { this.amb.start(); } catch (e) { console.error('[audio] ambience:', e); }
  }

  setAmbienceContext(c) {
    if (!this.ok || !c) return;
    const a = this._ambCtx;
    const tod = c.timeOfDay !== undefined ? c.timeOfDay : 12;
    // dayness: 1 during 7→18h, smooth ramps at dawn/dusk
    a.day = Math.max(0, Math.min(1, Math.min(tod - 5.5, 19.5 - tod) / 1.5));
    a.night = 1 - a.day;
    a.oceanNear = Math.max(0, Math.min(1, 1 - (c.distToOcean !== undefined ? c.distToOcean : 999) / 550));
    a.inVehicle = !!c.inVehicle;
    let elev = 0;
    try {
      const gh = this.game.city?.getGroundHeight?.(c.x, c.z);
      if (typeof gh === 'number' && isFinite(gh)) elev = gh;
    } catch (e) { /* city not ready */ }
    a.elev = elev;

    const duck = a.inVehicle ? 0.4 : 1;      // inside a car the world goes soft
    const on = a.oceanNear;
    const hill = Math.max(0, Math.min(1, (elev - 20) / 90));
    const T = this._ambTargets;
    T.ocean = (0.04 + Math.pow(on, 1.5) * 0.95) * duck;
    T.foam = on * on * 0.5 * duck;
    T.wind = (0.05 + hill * 0.6) * duck;
    T.city = (0.10 + a.night * 0.30) * (1 - on * 0.55) * (1 - hill * 0.6) * duck;
    T.crickets = a.night * (1 - on * 0.7) * (0.35 + hill * 0.4) * duck;
    this.amb.apply(T);
    if (this.music) {
      this.musicBus.gain.setTargetAtTime(a.inVehicle ? 0.42 : 0.5, this.ctx.currentTime, 0.8);
    }
  }

  // ---- music ---------------------------------------------------------------

  startMusic() {
    if (!this.ok) return;
    try { this.music.start(); } catch (e) { console.error('[audio] music:', e); }
  }
  stopMusic() {
    if (!this.ok) return;
    this.music.stop();
  }
  setMusicIntensity(v) {
    if (!this.ok) return;
    this._extIntensity = Math.max(0, Math.min(1, v));
  }

  // ---- frame update --------------------------------------------------------

  update(dt) {
    if (!this.ok) return;
    this.music.setIntensity(Math.max(this._extIntensity, this._wantedFloor));
    this.music.update(dt);
    if (!this._live) return;

    const a = this._ambCtx;
    // seagulls — random calls by day, denser near the water
    if (this.amb.started && a.day > 0.3 && a.oceanNear > 0.1) {
      this._gullTimer -= dt;
      if (this._gullTimer <= 0) {
        this._gullTimer = 3 + Math.random() * 11 * (1.4 - a.oceanNear);
        const ang = Math.random() * Math.PI * 2;
        const d = 22 + Math.random() * 45;
        this._tmpPos.x = this._lx + Math.cos(ang) * d;
        this._tmpPos.y = this._ly + 12 + Math.random() * 18;
        this._tmpPos.z = this._lz + Math.sin(ang) * d;
        this.play('seagull', { position: this._tmpPos, volume: 0.5 + Math.random() * 0.4 });
      }
    }
    // distant city life by day — a far-off horn now and then
    if (this.amb.started && a.day > 0.4 && a.oceanNear < 0.75) {
      this._hornTimer -= dt;
      if (this._hornTimer <= 0) {
        this._hornTimer = 12 + Math.random() * 20;
        const ang = Math.random() * Math.PI * 2;
        const d = 90 + Math.random() * 120;
        this._tmpPos.x = this._lx + Math.cos(ang) * d;
        this._tmpPos.y = this._ly;
        this._tmpPos.z = this._lz + Math.sin(ang) * d;
        this.play('horn', { position: this._tmpPos, volume: 3, rate: 0.85 + Math.random() * 0.35 });
      }
    }
  }
}
