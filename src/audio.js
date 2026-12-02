// All sound is synthesised with Web Audio (plus the instructor voice clips):
// plane engine, roaring free-fall wind, ring chimes, the chute snapping open, canopy flutter,
// the audible altimeter, landing thud and a crowd cheer.
import { VOICE_SUBS } from './voicelines.js';

export class GameAudio {
  constructor() { this.ctx = null; this.sfxOn = true; this.voices = new Map(); this.vq = []; this.vBusy = false; this.onSub = () => {}; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = this.sfxOn ? 0.9 : 0;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.55 + b * 2.2; }
    // wind: two filtered noise bands
    const mk = (type, f, q) => { const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.master); s.start(0, Math.random() * 2); return { fl, g }; };
    this.windLo = mk('lowpass', 300, 0.7);
    this.windHi = mk('bandpass', 1200, 0.6);
    // gust LFO on the high band
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.35; const lg = ctx.createGain(); lg.gain.value = 260; lfo.connect(lg); lg.connect(this.windHi.fl.frequency); lfo.start();
    // canopy flutter: low noise amplitude-modulated
    this.flut = mk('bandpass', 140, 1.2);
    const fl2 = ctx.createOscillator(); fl2.frequency.value = 13; const fg = ctx.createGain(); fg.gain.value = 0;
    fl2.connect(fg); fg.connect(this.flut.g.gain); fl2.start(); this.flutMod = fg; this.flutLfo = fl2;
    // plane engine: turboprop drone
    this.eng = ctx.createGain(); this.eng.gain.value = 0;
    const ef = ctx.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 520;
    for (const [f, t, v] of [[62, 'sawtooth', 0.5], [124.5, 'square', 0.18], [93, 'sawtooth', 0.3]]) { const o = ctx.createOscillator(); o.type = t; o.frequency.value = f; const g = ctx.createGain(); g.gain.value = v; o.connect(g); g.connect(ef); o.start(); }
    const en = mk('bandpass', 700, 0.8); en.g.disconnect(); en.g.gain.value = 0.5; en.g.connect(ef);
    ef.connect(this.eng); this.eng.connect(this.master);
    this.engF = ef;
  }
  setSfx(on) { this.sfxOn = on; if (this.master) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.05); }
  /** speed m/s, mode: 'plane' | 'free' | 'canopy' | 'ground' | 'off' */
  update(speed, mode, flare = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const free = mode === 'free', can = mode === 'canopy';
    const s = Math.min(1, speed / 60);
    this.windLo.g.gain.setTargetAtTime(free ? 0.25 + s * 0.55 : can ? 0.06 + flare * 0.04 : mode === 'plane' ? 0.12 : 0, t, 0.15);
    this.windLo.fl.frequency.setTargetAtTime(free ? 220 + s * 420 : 180, t, 0.2);
    this.windHi.g.gain.setTargetAtTime(free ? s * s * 0.32 : can ? 0.02 : mode === 'plane' ? 0.05 : 0, t, 0.15);
    this.windHi.fl.frequency.setTargetAtTime(free ? 900 + s * 1500 : 900, t, 0.2);
    this.flut.g.gain.setTargetAtTime(can ? 0.05 + flare * 0.05 : 0, t, 0.3);
    this.flutMod.gain.setTargetAtTime(can ? 0.05 : 0, t, 0.3);
    this.flutLfo.frequency.setTargetAtTime(9 + speed * 0.4, t, 0.3);
    this.eng.gain.setTargetAtTime(mode === 'plane' ? 0.32 : 0, t, mode === 'plane' ? 0.3 : 1.2);
  }
  /** plane flying away after the jump */
  engineFade(dist) { if (this.ctx && this.eng) this.eng.gain.setTargetAtTime(Math.max(0, 0.3 - dist / 900), this.ctx.currentTime, 0.2); }
  _tone(f, dur, vol, type = 'sine', when = 0, fEnd = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (fEnd) o.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  _noise(dur, f, vol, type = 'lowpass', fEnd = null, when = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const fl = this.ctx.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t);
    if (fEnd) fl.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(fl); fl.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  ring(streak, perfect) {
    const base = 660 * Math.pow(2, Math.min(12, streak) / 12);
    [1, 1.26, 1.5].forEach((m, i) => this._tone(base * m, 0.35, 0.09, 'triangle', i * 0.06));
    if (perfect) this._tone(base * 2, 0.6, 0.06, 'sine', 0.2);
    this._noise(0.35, 3000, 0.07, 'highpass', 8000);
  }
  miss() { this._tone(220, 0.3, 0.08, 'sawtooth', 0, 140); }
  pull() {
    this._noise(0.25, 2500, 0.35, 'bandpass', 600);                   // pilot chute out
    this._noise(1.4, 900, 0.5, 'lowpass', 120, 0.35);                  // canopy unfurling
    for (let i = 0; i < 7; i++) this._noise(0.09, 400, 0.25 - i * 0.03, 'lowpass', 200, 0.45 + i * 0.11);
    this._tone(70, 0.5, 0.3, 'sine', 1.3, 40);                         // the snatch
  }
  beep(kind) {
    if (kind === 'warn') { this._tone(1800, 0.15, 0.08, 'square'); this._tone(1800, 0.15, 0.08, 'square', 0.22); }
    else if (kind === 'pull') { for (let i = 0; i < 4; i++) this._tone(2200, 0.1, 0.09, 'square', i * 0.14); }
    else this._tone(2600, 0.08, 0.1, 'square');
  }
  thud(strength) { this._tone(85, 0.35, 0.2 + strength * 0.25, 'sine', 0, 40); this._noise(0.4, 700, 0.15 + strength * 0.2, 'lowpass', 120); }
  cheer(big) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, dur = big ? 3.5 : 2;
    const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 0.5;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(big ? 0.22 : 0.12, t + 0.3); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const am = this.ctx.createOscillator(); am.frequency.value = 7; const ag = this.ctx.createGain(); ag.gain.value = 0.05; am.connect(ag); ag.connect(g.gain); am.start(t); am.stop(t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur);
    if (big) for (let i = 0; i < 5; i++) this._tone(1900 + Math.random() * 900, 0.25, 0.03, 'sine', 0.3 + Math.random() * 1.5, 2600);
  }
  click() { this._tone(900, 0.05, 0.05, 'square'); }
  win() { [523, 659, 784, 1047].forEach((f, i) => this._tone(f, 0.25, 0.08, 'triangle', i * 0.11)); }

  // ---------- instructor voice clips ----------
  say(key) { this.vq.push(key); if (this.vq.length > 2) this.vq.splice(0, this.vq.length - 2); this._next(); }
  _load(key) {
    if (!this.voices.has(key)) {
      this.voices.set(key, fetch(`audio/voice/${key}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
        .then((b) => new Promise((res, rej) => this.ctx.decodeAudioData(b, res, rej))).catch(() => null));
    }
    return this.voices.get(key);
  }
  preload(keys) { if (this.ctx) for (const k of keys) this._load(k); }
  async _next() {
    if (this.vBusy || !this.vq.length) return;
    const key = this.vq.shift();
    if (!this.ctx || !this.sfxOn) { this.onSub(VOICE_SUBS[key] || ''); return this._next(); }
    this.vBusy = true;
    const buf = await this._load(key);
    this.onSub(VOICE_SUBS[key] || '', buf ? buf.duration * 1000 + 500 : 2500);
    if (buf) {
      const s = this.ctx.createBufferSource(); s.buffer = buf;
      const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 250;
      const g = this.ctx.createGain(); g.gain.value = 1.25;
      s.connect(hp); hp.connect(g); g.connect(this.master); s.start();
      s.onended = () => { this.vBusy = false; this._next(); };
    } else { this.vBusy = false; this._next(); }
  }
}
