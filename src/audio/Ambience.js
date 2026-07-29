// CARIOCA — ambience bed: ocean, foam, wind on hills, city rumble, crickets.
// Continuous synth layers whose gains crossfade from apply(); seagull one-shots
// are triggered by AudioEngine (it owns positional routing).

export class Ambience {
  constructor(A, bus) {
    this.A = A;
    this.ctx = A.ctx;
    this.bus = bus;
    this.started = false;
    this.layers = {}; // name → GainNode (the layer's final fader, starts silent)
  }

  _fader(name) {
    const g = this.ctx.createGain();
    g.gain.value = 0.0001;
    g.connect(this.bus);
    this.layers[name] = g;
    return g;
  }
  _noise(kind) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.A[kind];
    s.loop = true;
    s.start(0, Math.random() * 1.5);
    return s;
  }
  // attach an LFO that ADDS ±depth·sin to the param (never touches its base value)
  _lfo(param, freq, depth) {
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = freq;
    lfo.detune.value = Math.random() * 24 - 12; // desync layers between sessions
    const g = this.ctx.createGain();
    g.gain.value = depth;
    lfo.connect(g).connect(param);
    lfo.start();
    return lfo;
  }

  start() {
    if (this.started) return;
    this.started = true;
    const ctx = this.ctx;

    // OCEAN — deep brown-noise swells, two slow LFOs beating against each other
    {
      const fader = this._fader('ocean');
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 460; lp.Q.value = 0.5;
      const swell = ctx.createGain();
      swell.gain.value = 0.55;
      this._noise('brown').connect(lp).connect(swell).connect(fader);
      this._lfo(swell.gain, 0.065, 0.3);
      this._lfo(swell.gain, 0.11, 0.16);
      this._lfo(lp.frequency, 0.065, 170); // waves brighten as they crest
    }
    // FOAM — white-noise hiss riding a similar rhythm, slightly out of step
    {
      const fader = this._fader('foam');
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1600; bp.Q.value = 0.4;
      const swell = ctx.createGain();
      swell.gain.value = 0.13;
      this._noise('white').connect(bp).connect(swell).connect(fader);
      this._lfo(swell.gain, 0.071, 0.11);
    }
    // WIND — pink noise band, gusty (two mid-rate LFOs on gain + filter sweep)
    {
      const fader = this._fader('wind');
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.3;
      const gust = ctx.createGain();
      gust.gain.value = 0.5;
      this._noise('pink').connect(bp).connect(gust).connect(fader);
      this._lfo(gust.gain, 0.19, 0.22);
      this._lfo(gust.gain, 0.53, 0.14);
      this._lfo(bp.frequency, 0.23, 230);
    }
    // CITY RUMBLE — very low filtered brown noise, distant traffic wash
    {
      const fader = this._fader('city');
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 170; lp.Q.value = 0.4;
      const g = ctx.createGain();
      g.gain.value = 0.55;
      this._noise('brown').connect(lp).connect(g).connect(fader);
      this._lfo(g.gain, 0.045, 0.12);
      // faint mid murmur on top
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 800; bp.Q.value = 0.5;
      const mg = ctx.createGain(); mg.gain.value = 0.06;
      this._noise('pink').connect(bp).connect(mg).connect(fader);
    }
    // CRICKETS — high tones, AM-trilled ~27Hz, swelling in slow phrases
    {
      const fader = this._fader('crickets');
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 3000;
      hp.connect(fader);
      const cricket = (freq, trill, phraseRate, base) => {
        const tone = ctx.createOscillator();
        tone.type = 'sine'; tone.frequency.value = freq;
        const am = ctx.createGain();
        am.gain.value = 0.5;
        this._lfo(am.gain, trill, 0.5);
        const phrase = ctx.createGain();
        phrase.gain.value = base;
        this._lfo(phrase.gain, phraseRate, base * 0.95); // gates almost to silence
        tone.connect(am).connect(phrase).connect(hp);
        tone.start();
      };
      cricket(4300, 27, 0.7, 0.4);
      cricket(3870, 23, 0.53, 0.34);
    }
  }

  // targets: {ocean, foam, wind, city, crickets} 0..≈1 — smoothed, never zipper
  apply(targets, tc = 1.2) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    for (const name in targets) {
      const fader = this.layers[name];
      if (!fader) continue;
      fader.gain.setTargetAtTime(Math.max(0.0001, targets[name]), t, tc);
    }
  }
}
