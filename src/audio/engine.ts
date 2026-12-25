import { clamp, smooth } from '../sim/math';
import { Ev, Phase, type World } from '../sim/world';

/** Весь звук синтезируется: ветер, море, дизель, удары волн, трос, гудок, ракеты, гром. */
export class AudioEngine {
  private c: AudioContext | null = null;
  private master!: GainNode; private bus!: GainNode; private echo!: ConvolverNode; private pink!: AudioBuffer; private white!: AudioBuffer;
  private wind!: GainNode; private windF!: BiquadFilterNode; private howl!: GainNode; private howlF!: BiquadFilterNode; private sea!: GainNode; private seaF!: BiquadFilterNode; private hiss!: GainNode;
  private eng!: GainNode; private engO: OscillatorNode[] = []; private thump!: OscillatorNode; private creak!: GainNode; private creakO!: OscillatorNode; private hornG!: GainNode;
  private cursor = 0; private t = 0; private radioIn = 25;

  /** Вызывать из касания: иначе iOS не даст звук. */
  start(volume: number): void {
    if (this.c) { void this.c.resume(); this.volume(volume); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const c = this.c = new AC(); this.pink = this.noise(6, true); this.white = this.noise(2, false);
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -10; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.2;
    this.master = this.gain(0); this.master.connect(lim); lim.connect(this.gain(0.85, c.destination));
    this.bus = this.gain(1, this.master); this.echo = c.createConvolver(); this.echo.buffer = this.impulse(3.6); this.echo.connect(this.gain(0.8, this.bus));
    this.wind = this.gain(0, this.bus); this.windF = this.filter('bandpass', 320, 0.5, this.wind); this.loop(this.pink, this.windF);
    this.howl = this.gain(0, this.bus); this.howlF = this.filter('bandpass', 620, 12, this.howl); this.loop(this.white, this.howlF);
    this.sea = this.gain(0, this.bus); this.seaF = this.filter('lowpass', 260, 0.6, this.sea); this.loop(this.pink, this.seaF, 0.6);
    this.hiss = this.gain(0, this.bus); this.loop(this.white, this.filter('bandpass', 2400, 0.5, this.hiss), 0.7);
    this.eng = this.gain(0, this.bus); const lp = this.filter('lowpass', 190, 0.8, this.eng);
    for (const [ty, a] of [['sawtooth', 0.4], ['sawtooth', 0.34], ['sine', 0.6]] as const) this.engO.push(this.osc(ty, 40, this.gain(a, lp)));
    const am = this.gain(0.5, this.eng); this.loop(this.pink, this.filter('bandpass', 240, 0.9, am), 0.8); this.thump = this.osc('sine', 8, this.gain(0.5, am.gain));
    this.creak = this.gain(0, this.bus); const cf = this.filter('bandpass', 540, 9, this.creak); this.creakO = this.osc('sawtooth', 62, cf);
    this.hornG = this.gain(0, this.bus); this.hornG.connect(this.gain(0.5, this.echo)); const hf = this.filter('lowpass', 1100, 0.8, this.hornG);
    for (const [f, a] of [[155.6, 0.30], [157, 0.24], [233.1, 0.2], [311, 0.08]] as const) this.osc('sawtooth', f, this.gain(a, hf));
    this.master.gain.setTargetAtTime(volume, c.currentTime, 1.2);
  }
  volume(v: number): void { if (this.c) this.master.gain.setTargetAtTime(v, this.c.currentTime, 0.05); }
  pause(on: boolean): void { if (!this.c) return; this.bus.gain.setTargetAtTime(on ? 0.12 : 1, this.c.currentTime, 0.25); this.hornG.gain.setTargetAtTime(0, this.c.currentTime, 0.1); }
  hidden(on: boolean): void { if (!this.c) return; if (on) void this.c.suspend(); else void this.c.resume(); }
  attach(w: World): void { this.cursor = w.head; this.radioIn = 25; }
  get running(): boolean { return this.c?.state === 'running'; }

  private gain(v: number, to?: AudioNode | AudioParam): GainNode { const g = this.c!.createGain(); g.gain.value = v; if (to instanceof AudioParam) g.connect(to); else if (to) g.connect(to); return g; }
  private filter(type: BiquadFilterType, f: number, q: number, to: AudioNode): BiquadFilterNode { const b = this.c!.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; }
  private loop(b: AudioBuffer, to: AudioNode, rate = 1): AudioBufferSourceNode { const s = this.c!.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(0, Math.random() * b.duration); return s; }
  private osc(type: OscillatorType, f: number, to: AudioNode): OscillatorNode { const o = this.c!.createOscillator(); o.type = type; o.frequency.value = f; o.connect(to); o.start(); return o; }
  private noise(sec: number, pink: boolean): AudioBuffer {
    const c = this.c!, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); let a = 0, e = 0, f = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (!pink) { d[i] = w; continue; } a = 0.997 * a + 0.03 * w; e = 0.963 * e + 0.075 * w; f = 0.57 * f + 0.3 * w; d[i] = (a + e + f + w * 0.05) * 0.8; }
    const x = Math.floor(c.sampleRate * 0.05); for (let i = 0; i < x; i++) { const k = i / x; d[n - x + i] = d[n - x + i]! * (1 - k) + d[i]! * k; }
    return b;
  }
  private impulse(sec: number): AudioBuffer {
    const c = this.c!, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let lp = 0; for (let i = 0; i < n; i++) { const t = i / c.sampleRate; lp += (Math.random() * 2 - 1 - lp) * (0.3 * Math.exp(-t) + 0.03); d[i] = lp * Math.exp(-t * 1.7) * Math.min(1, t * 12) * 0.5; } }
    return b;
  }
  private burst(b: AudioBuffer, type: BiquadFilterType, f: number, q: number, vol: number, atk: number, dec: number, to: AudioNode = this.bus, at = 0, rate = 1, f1 = f): void {
    const c = this.c!, t = c.currentTime + at, g = this.gain(0, to), s = c.createBufferSource(), k = this.filter(type, f, q, g);
    s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.connect(k); if (f1 !== f) { k.frequency.setValueAtTime(f, t); k.frequency.exponentialRampToValueAtTime(f1, t + atk + dec); }
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + atk + dec);
    s.start(t, Math.random() * b.duration * 0.8); s.stop(t + atk + dec + 0.05); s.onended = () => g.disconnect();
  }
  private tone(f0: number, f1: number, vol: number, dec: number, at = 0, type: OscillatorType = 'sine', to: AudioNode = this.bus): void {
    const c = this.c!, t = c.currentTime + at, g = this.gain(0, to), o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dec); o.connect(g);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dec); o.start(t); o.stop(t + dec + 0.05); o.onended = () => g.disconnect();
  }
  /** Обрывок эфира: шипение и неразборчивый голос. */
  private radio(p: number): void {
    const c = this.c!, t = c.currentTime, len = 1.6 + Math.random() * 1.6, out = this.gain(0, this.master), lp = this.filter('lowpass', 2500, 0.8, this.filter('highpass', 450, 0.7, out));
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.10 * p, t + 0.03); out.gain.setValueAtTime(0.10 * p, t + len); out.gain.linearRampToValueAtTime(0, t + len + 0.04);
    const s = this.loop(this.white, this.gain(0.3, lp)); s.stop(t + len + 0.1); s.onended = () => out.disconnect();
    const o = c.createOscillator(), a = this.gain(0), f1 = this.filter('bandpass', 600, 5, lp), f2 = this.filter('bandpass', 1500, 7, lp); o.type = 'sawtooth'; o.connect(a); a.connect(f1); a.connect(f2);
    for (let x = 0.15; x < len - 0.2; x += 0.09 + Math.random() * 0.13) { o.frequency.setTargetAtTime(105 + Math.random() * 38, t + x, 0.03); a.gain.setTargetAtTime(Math.random() < 0.24 ? 0 : 1.6, t + x, 0.02); f1.frequency.setTargetAtTime(320 + Math.random() * 520, t + x, 0.03); f2.frequency.setTargetAtTime(950 + Math.random() * 1200, t + x, 0.03); }
    a.gain.setTargetAtTime(0, t + len - 0.2, 0.02); o.start(t); o.stop(t + len + 0.1);
  }

  update(dt: number, w: World): void {
    const c = this.c; if (!c) return;
    this.t += dt; const t = c.currentTime, T = this.t, st = w.storm, g = w.tug, set = (p: AudioParam, v: number, k = 0.15): void => { p.setTargetAtTime(v, t, k); };
    const gust = 0.72 + 0.28 * Math.sin(T * 0.33) * Math.sin(T * 0.19 + 1) + 0.12 * Math.sin(T * 1.3), far = smooth(60, 300, Math.hypot(g.x, g.z)), lift = clamp(g.slopeF * 2.2, -1, 1);
    set(this.wind.gain, 0.34 * st * gust); set(this.windF.frequency, 230 + 260 * st * gust); set(this.howl.gain, 0.30 * st * st * Math.max(0, gust - 0.55)); set(this.howlF.frequency, 480 + 330 * gust + 40 * Math.sin(T * 2.1));
    set(this.sea.gain, (0.16 + 0.62 * far) * st * (0.8 + 0.4 * lift)); set(this.seaF.frequency, 210 + 160 * (0.5 + 0.5 * lift)); set(this.hiss.gain, (0.012 + 0.05 * clamp(g.v / 8, 0, 1)) * (0.6 + 0.4 * Math.max(0, -lift)));
    const load = clamp(0.25 + 0.6 * Math.abs(w.order.power) + 0.2 * Math.max(0, lift) + 0.2 * Math.min(1, w.tension), 0, 1.2), rpm = 26 + 24 * Math.abs(w.order.power) - 4 * Math.max(0, lift);
    this.engO.forEach((o, i) => set(o.frequency, rpm * [1, 1.012, 2][i]!, 0.35)); set(this.thump.frequency, rpm / 4.4, 0.35); set(this.eng.gain, 0.20 * load, 0.3);
    set(this.creak.gain, w.phase === Phase.Tow ? 0.16 * smooth(0.6, 1.3, w.tension) : 0, 0.06); set(this.creakO.frequency, 48 + 46 * w.tension + 5 * Math.sin(T * 23), 0.05);
    set(this.hornG.gain, w.order.horn ? 0.55 : 0, w.order.horn ? 0.05 : 0.12);
    this.radioIn -= dt; if (this.radioIn <= 0 && w.phase !== Phase.Done) { this.radioIn = 22 + Math.random() * 30; this.radio(0.8); }
    for (this.cursor = w.catchUp(this.cursor); this.cursor < w.head; this.cursor++) {
      const i = w.slot(this.cursor), e = w.evType[i]!, p = w.evPower[i]! / (1 + Math.hypot(w.evX[i]! - g.x, w.evZ[i]! - g.z) / 60);
      if (e === Ev.Slam) { this.tone(74, 30, 0.75 * p, 0.55); this.burst(this.pink, 'lowpass', 300, 0.7, 0.9 * p, 0.01, 0.7); this.burst(this.white, 'bandpass', 1900, 0.4, 0.22 * p, 0.05, 1.3, this.bus, 0.07); }
      else if (e === Ev.Hit) { this.tone(58, 26, 0.9 * p, 0.8); [1, 1.63, 2.41, 3.4].forEach((k, j) => this.tone(96 * k, 94 * k, (0.22 * p) / (1 + j), 1.6 / (1 + j * 0.5))); this.burst(this.pink, 'bandpass', 700, 0.8, 0.8 * p, 0.004, 0.5); }
      else if (e === Ev.Flare) { this.burst(this.white, 'bandpass', 900, 2, 0.12, 0.08, 1.5, this.echo, 0, 1, 2600); this.tone(140, 60, 0.10, 0.25, 1.5); }
      else if (e === Ev.Snap) { this.burst(this.white, 'highpass', 1400, 0.6, 0.6, 0.001, 0.14); this.tone(620, 90, 0.3, 0.5, 0, 'triangle'); this.burst(this.pink, 'bandpass', 500, 1, 0.5, 0.01, 0.8); }
      else if (e === Ev.Line) { this.tone(210, 180, 0.2, 0.3, 0, 'triangle'); this.tone(150, 130, 0.25, 0.35, 0.35, 'triangle'); this.radio(1); }
      else if (e === Ev.Near || e === Ev.Free) this.radio(1.2);
      else if (e === Ev.Home) for (const at of [0.3, 2.6]) for (const f of [116.5, 117.4, 155.6]) this.tone(f, f * 0.99, 0.2, 2.0, at, 'sawtooth', this.echo);
      else if (e === Ev.Thunder) { this.burst(this.pink, 'lowpass', 120, 0.7, 1.3, 0.25, 4.2, this.bus, 1.4, 0.5); this.burst(this.pink, 'lowpass', 70, 0.7, 1.2, 0.8, 5, this.bus, 2.3, 0.4); }
    }
  }
}
