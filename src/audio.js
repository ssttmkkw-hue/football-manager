// WebAudio 合成音效：人群底噪、进球欢呼、哨声、踢球、门框
export class Sfx {
  constructor() { this.ctx = null; this.on = true; this.level = 0; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = this.on ? 0.9 : 0; this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    // 人群：两层带通噪声
    const mk = (freq, q) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.master); s.start(); return { f, g }; };
    this.c1 = mk(520, 0.7); this.c2 = mk(1500, 0.9);
  }
  setOn(v) { this.on = v; if (this.master) this.master.gain.value = v ? 0.9 : 0; }
  // 每帧调用：excite 0..1
  crowd(excite) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.c1.g.gain.setTargetAtTime(0.05 + excite * 0.3, t, 0.25);
    this.c2.g.gain.setTargetAtTime(0.012 + excite * 0.16, t, 0.2);
    this.c2.f.frequency.setTargetAtTime(1300 + excite * 900, t, 0.3);
  }
  _tone(freq, dur, type = 'sine', vol = 0.2, slide = 0) {
    const ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  _burst(dur, freq, vol, type = 'lowpass') {
    const ctx = this.ctx, t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * 2); s.stop(t + dur + 0.02);
  }
  play(type, p = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    switch (type) {
      case 'kick': this._tone(170, 0.09, 'sine', 0.22 * p + 0.08, -110); this._burst(0.04, 2400, 0.1 * p + 0.03, 'highpass'); break;
      case 'tackle': this._burst(0.12, 700, 0.22); break;
      case 'save': this._tone(120, 0.12, 'sine', 0.3, -60); this._burst(0.08, 900, 0.15); break;
      case 'post': [640, 1270, 1930, 2610].forEach((f, i) => this._tone(f, 0.7 - i * 0.12, 'sine', 0.16 / (i + 1))); break;
      case 'net': this._burst(0.3, 1800, 0.16, 'bandpass'); break;
      case 'whistle': case 'whistle2': {
        const n = type === 'whistle2' ? 3 : 1;
        for (let i = 0; i < n; i++) {
          const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
          const st = t + i * 0.42 + (type === 'whistle2' ? 0.5 : 0), dur = i === n - 1 && n > 1 ? 0.8 : 0.32;
          o.frequency.value = 2350; o2.frequency.value = 2480; lfo.frequency.value = 38; lg.gain.value = 60;
          lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
          g.gain.setValueAtTime(0.0001, st); g.gain.linearRampToValueAtTime(0.09, st + 0.02); g.gain.setValueAtTime(0.09, st + dur - 0.05); g.gain.linearRampToValueAtTime(0.0001, st + dur);
          o.connect(g); o2.connect(g); g.connect(this.master);
          [o, o2, lfo].forEach((x) => { x.start(st); x.stop(st + dur + 0.02); });
        }
        break;
      }
    }
  }
}
