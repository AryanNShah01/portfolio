// Procedural ambience + interaction cues: no audio files to download. Opt-in only.
export class Ambience {
  constructor() { this.ctx = null; this.on = false; }

  _init() {
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    // Brown-noise rumble through a low-pass filter whose cutoff follows depth.
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 1.5;   // quiet bed; interaction cues sit on top
    }
    this.noiseBuf = buf;
    const noise = ctx.createBufferSource();
    noise.buffer = buf; noise.loop = true;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass'; this.filter.frequency.value = 520; this.filter.Q.value = 0.4;
    // second gentle low-pass removes the remaining hiss so it reads as distant water, not static
    const soft = ctx.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 700; soft.Q.value = 0.3;
    noise.connect(this.filter).connect(soft).connect(this.master);
    noise.start();

    const osc = ctx.createOscillator();
    osc.type = 'sine'; osc.frequency.value = 48;
    const og = ctx.createGain(); og.gain.value = 0.08;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.08;
    const lg = ctx.createGain(); lg.gain.value = 0.06;
    lfo.connect(lg).connect(og.gain);
    osc.connect(og).connect(this.master);
    osc.start(); lfo.start();

    // Echo bus for pings
    this.delay = ctx.createDelay(1.5); this.delay.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.38;
    this.delay.connect(fb).connect(this.delay);
    this.delay.connect(this.master);

    this._initMusic();
  }

  // ---- Music: generative soft piano that follows the dive -------------------------------------
  // Pentatonic notes with long gaps and a stereo reverb. Near the surface it is brighter and more
  // melodic; deeper it slows, drops in register, gets more reverb, and a faint drone joins at the wreck.
  _initMusic() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 4, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    this.mDry = ctx.createGain(); this.mWet = ctx.createGain();
    this.mDry.connect(this.master); this.mWet.connect(conv).connect(this.master);
    this.drone = ctx.createOscillator(); this.droneGain = ctx.createGain();
    this.drone.type = 'sine'; this.drone.frequency.value = 55; this.droneGain.gain.value = 0;
    this.drone.connect(this.droneGain).connect(this.mDry); this.drone.start();
    this.depthK = 0; this.nextNote = ctx.currentTime + 1.5; this.degree = 2;
    this.musicTimer = setInterval(() => this._schedule(), 250);
  }

  _pianoNote(freq, t, vel, bright) {
    const ctx = this.ctx, out = ctx.createGain();
    out.connect(this.mDry); out.connect(this.mWet);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800 * bright + freq * 1.5; lp.connect(out);
    const dur = 2.2 + 1.8 * (1 - Math.min(freq / 1200, 1));
    [[1, 1, 'sine'], [2, 0.35, 'triangle'], [3, 0.12, 'sine'], [4.02, 0.05, 'sine']].forEach(([m, a, type], i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = freq * m; o.detune.value = (Math.random() - 0.5) * 6;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vel * a, t + 0.008);
      g.gain.exponentialRampToValueAtTime(vel * a * 0.35, t + 0.25 + i * 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur / (1 + i * 0.6));
      o.connect(g).connect(lp); o.start(t); o.stop(t + dur + 0.1);
    });
  }

  _schedule() {
    if (!this.on) return;
    const ctx = this.ctx, now = ctx.currentTime;
    if (this.nextNote < now - 0.5) this.nextNote = now + 0.3;   // tab was asleep: don't burst-play the backlog
    const k = this.depthK;
    const midi = (n) => 440 * Math.pow(2, (n - 69) / 12), PENTA = [0, 2, 4, 7, 9];
    const base = 72 - Math.round(k * 14), gapMin = 1.0 + k * 1.6, gapMax = 3.2 + k * 3.5;
    const bright = 1.15 - k * 0.8, vel = (0.42 - k * 0.12) * 0.75, phrase = 0.35 - k * 0.25;
    this.mWet.gain.setTargetAtTime(0.45 + k * 0.4, now, 0.8);
    this.mDry.gain.setTargetAtTime(1 - (0.45 + k * 0.4) * 0.4, now, 0.8);
    this.droneGain.gain.setTargetAtTime(k > 0.75 ? (k - 0.75) * 0.2 : 0, now, 2);
    while (this.nextNote < now + 1.5) {
      const t = this.nextNote;
      this.degree = Math.max(0, Math.min(9, this.degree + [-2, -1, -1, 0, 1, 1, 2, 3][Math.floor(Math.random() * 8)]));
      const deg = this.degree, n = base + 12 * (Math.floor(deg / 5) - 1) + PENTA[deg % 5];
      this._pianoNote(midi(n), t, vel * (0.75 + Math.random() * 0.4), bright);
      if (Math.random() < phrase) this._pianoNote(midi(n + PENTA[(deg + 2) % 5] - PENTA[deg % 5] + (deg % 5 > 2 ? 12 : 0)), t + 0.32, vel * 0.7, bright);
      if (Math.random() < 0.12) this._pianoNote(midi(base - 12 + PENTA[Math.floor(Math.random() * 3)]), t, vel * 0.55, bright * 0.7);
      this.nextNote += gapMin + Math.random() * (gapMax - gapMin);
    }
  }

  async toggle() {
    if (!this.ctx) this._init();
    await this.ctx.resume();
    this.on = !this.on;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.linearRampToValueAtTime(this.on ? 0.55 : 0, t + 1.0);
    return this.on;
  }

  _tone(freq, dur, type = 'sine', vol = 0.25, toDelay = false, glide = 0) {
    if (!this.on) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(freq * glide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    if (toDelay) g.connect(this.delay);
    o.start(t); o.stop(t + dur + 0.05);
  }

  _noise(dur, freq, vol = 0.3, q = 1) {
    if (!this.on) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 2); s.stop(t + dur + 0.05);
  }

  ping() { this._tone(1320, 1.1, 'sine', 0.22, true, 0.98); }
  hover() { this._tone(880, 0.12, 'triangle', 0.05); }
  fire() { this._noise(2.2, 220, 0.6, 0.7); this._tone(70, 1.6, 'sawtooth', 0.06, false, 1.6); }
  creak() { this._noise(0.7, 420, 0.35, 6); }
  chest() { this._noise(0.6, 300, 0.4, 4); setTimeout(() => [988, 1319, 1568].forEach((f, i) => setTimeout(() => this._tone(f, 0.9, 'sine', 0.12, true), i * 90)), 350); }
  jelly() { [1568, 2093].forEach((f, i) => setTimeout(() => this._tone(f, 1.4, 'sine', 0.08, true), i * 70)); }
  // Two long, gliding moans with vibrato, sent through the echo bus.
  whale() {
    if (!this.on) return;
    const ctx = this.ctx;
    [[190, 120, 0, 3.2], [260, 330, 2.6, 2.4]].forEach(([f0, f1, at, dur]) => {
      const t = ctx.currentTime + at;
      const o = ctx.createOscillator(), g = ctx.createGain(), v = ctx.createOscillator(), vg = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      v.frequency.value = 5.5; vg.gain.value = 6; v.connect(vg).connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.master); g.connect(this.delay);
      o.start(t); v.start(t); o.stop(t + dur + 0.1); v.stop(t + dur + 0.1);
    });
  }
  pearl(done) {
    const notes = done ? [784, 988, 1175, 1568, 1976] : [1175, 1568];
    notes.forEach((f, i) => setTimeout(() => this._tone(f, 1.2, 'sine', 0.1, true), i * 90));
  }
  angler() { this._tone(120, 0.5, 'sawtooth', 0.08, false, 0.5); this._noise(0.4, 180, 0.3, 3); }
  scan() { this._tone(400, 1.4, 'sine', 0.12, false, 3.5); }

  update(depth) {
    if (!this.ctx) return;
    this.depthK = depth;
    this.filter.frequency.setTargetAtTime(Math.max(140, 560 - depth * 380), this.ctx.currentTime, 0.3);
  }
}
