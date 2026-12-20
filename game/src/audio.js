// Synthesised WebAudio only — no samples, no network. Engine putter tracks
// throttle, wind noise tracks airspeed, and rings answer with a warm chime.
// Everything starts after a user gesture, as browsers require.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
    this.windGain = null;
  }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a low-pass, puttering via an LFO.
    this.engineOsc = ctx.createOscillator(); this.engineOsc.type = 'sawtooth';
    this.engineOsc2 = ctx.createOscillator(); this.engineOsc2.type = 'square';
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass'; engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0.0;
    const putter = ctx.createOscillator(); putter.frequency.value = 11;
    const putterGain = ctx.createGain(); putterGain.gain.value = 0.35;
    putter.connect(putterGain); putterGain.connect(this.engineGain.gain);
    this.engineOsc.connect(engineFilter); this.engineOsc2.connect(engineFilter);
    engineFilter.connect(this.engineGain); this.engineGain.connect(this.master);
    this.engineOsc.start(); this.engineOsc2.start(); putter.start();
    this.putter = putter;

    // Wind: looped filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const white = Math.random() * 2 - 1; last = (last + 0.02 * white) / 1.02; data[i] = last * 3.2; }
    const noise = ctx.createBufferSource(); noise.buffer = buffer; noise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 640; windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    noise.connect(windFilter); windFilter.connect(this.windGain); this.windGain.connect(this.master);
    noise.start();
  }

  update(flight, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = flying ? 42 + flight.throttle * 74 + flight.speed * 0.22 : 0;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 0.5 + 1.5, t, 0.08);
    this.putter.frequency.setTargetAtTime(7 + flight.throttle * 13, t, 0.1);
    this.engineGain.gain.setTargetAtTime(flying ? 0.05 + flight.throttle * 0.075 : 0, t, 0.12);
    this.windGain.gain.setTargetAtTime(flying ? Math.min(0.16, flight.speed / 620) : 0, t, 0.2);
  }

  tone(freq, when, dur, gain = 0.16, type = 'sine') {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator(); osc.type = type; osc.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(gain, when + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(when); osc.stop(when + dur + 0.05);
  }

  chime(precision = 0.6) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = precision > 0.82 ? 880 : 659.25;
    this.tone(base, t, 0.9, 0.18);
    this.tone(base * 1.5, t + 0.09, 1.0, 0.12);
    if (precision > 0.82) this.tone(base * 2, t + 0.18, 1.2, 0.1);
  }

  thud() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(68, t, 0.55, 0.32, 'triangle');
    this.tone(45, t + 0.04, 0.7, 0.26, 'sine');
  }

  fanfare() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, t + i * 0.14, 1.1, 0.15));
  }

  stallHorn(on) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (on && (!this.lastHorn || t - this.lastHorn > 0.65)) {
      this.lastHorn = t;
      this.tone(392, t, 0.28, 0.07, 'square');
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    return this.muted;
  }
}
