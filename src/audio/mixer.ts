/** Buses, the cab filter, the master limiter, and the two kinds of voice everything is played through. */
import { sound, soundIfReady, variantOf } from './bank';
import { clamp, SR } from './dsp';

/** Filter sweeps worked out per block instead of per sample: same sound, much cheaper. */
export const slow = (p: AudioParam): void => { try { p.automationRate = 'k-rate'; } catch { /* fixed on some browsers */ } };
/** AudioParam that only schedules when the value really moved: keeps automation lists and CPU down. */
export class Param {
  private last = NaN;
  constructor(private p: AudioParam, private tau = 0.04, private rel = 0.01, private abs = 0.0004) {}
  set(v: number, t: number, tau = this.tau): void {
    if (Math.abs(v - this.last) <= Math.max(this.abs, Math.abs(this.last) * this.rel) && !(v === 0 && this.last !== 0)) return;
    this.last = v;
    this.p.setTargetAtTime(v, t, tau);
  }
}
export type Out = 'machine' | 'machineIn' | 'fx' | 'fxIn' | 'amb' | 'ambIn' | 'music' | 'ui';
/** 'In' buses are heard from inside the cab shell and skip the cab filter. */
const WORLD: Out[] = ['machine', 'machineIn', 'fx', 'fxIn'];
const OUTS: Out[] = ['machine', 'machineIn', 'fx', 'fxIn', 'amb', 'ambIn', 'music', 'ui'];
export interface Volumes { master: number; machine: number; effects: number; ambience: number; music: number }
/** Same starting values as the career's settings screen. */
export const DEFAULTS: Volumes = { master: 0.8, machine: 0.8, effects: 0.9, ambience: 0.6, music: 0.5 };

export class Mixer {
  readonly bus = {} as Record<Out, GainNode>;
  private gates = {} as Record<Out, Param>;
  private cabLp: Param; private cabGain: Param; private cabBoom: Param; private master: Param;
  private plugged = true; private idleAt = 0; private ext: GainNode; private pre: GainNode;
  private open: number; // cab filter fully open; Bluetooth can drop a phone's context to 16 or 24 kHz
  private loops: Loop[] = [];
  private strips: Strip[] = []; private blows: Strip[] = []; private nextBlow = 0;
  constructor(readonly ctx: BaseAudioContext) {
    const ext = ctx.createGain(), lp = ctx.createBiquadFilter(), boom = ctx.createBiquadFilter(), cab = ctx.createGain(), pre = ctx.createGain();
    this.ext = ext; this.pre = pre;
    lp.type = 'lowpass'; slow(lp.frequency); lp.Q.value = 0.5; lp.frequency.value = this.open = Math.min(18000, ctx.sampleRate * 0.49);
    boom.type = 'peaking'; boom.frequency.value = 130; boom.Q.value = 0.9; boom.gain.value = 0;
    ext.connect(lp).connect(boom).connect(cab).connect(pre);
    this.cabLp = new Param(lp.frequency, 0.09); this.cabBoom = new Param(boom.gain, 0.09); this.cabGain = new Param(cab.gain, 0.09);
    for (const o of OUTS) {
      const g = (this.bus[o] = ctx.createGain()); g.gain.value = 0;
      g.connect(o === 'machine' || o === 'fx' || o === 'amb' ? ext : pre);
      this.gates[o] = new Param(g.gain, 0.06);
    }
    // master: volume, sub-sonic cut, limiter, then a soft ceiling that can never pass 0.97
    const hp = ctx.createBiquadFilter(), lim = ctx.createDynamicsCompressor(), trim = ctx.createGain(), clip = ctx.createWaveShaper();
    hp.type = 'highpass'; hp.frequency.value = 34; hp.Q.value = 0.7;
    lim.threshold.value = -13; lim.knee.value = 8; lim.ratio.value = 7; lim.attack.value = 0.003; lim.release.value = 0.18;
    trim.gain.value = LIMITER_TRIM * 0.5; // half scale: the curve spans twice full scale
    clip.curve = ceiling();
    pre.gain.value = 0; this.master = new Param(pre.gain, 0.06);
    pre.connect(hp).connect(lim).connect(trim).connect(clip).connect(ctx.destination);
    for (let i = 0; i < 12; i++) this.strips.push(new Strip(ctx, true));
    for (let i = 0; i < 3; i++) this.blows.push(new Strip(ctx, true));
    for (let i = 0; i < 14; i++) this.strips.push(new Strip(ctx, false));
  }
  /** gate = how open each group is for the current scene */
  levels(v: Volumes, world: number, amb: number, music: number, t: number, near = 1): void {
    // in menus the machine graph is unplugged once it has faded, so it costs no battery
    if (world > 0) { this.idleAt = t + 1; if (!this.plugged) { this.plugged = true; for (const o of WORLD) this.bus[o].connect(o === 'machineIn' || o === 'fxIn' ? this.pre : this.ext); } }
    else if (this.plugged && t > this.idleAt) { this.plugged = false; for (const o of WORLD) this.bus[o].disconnect(); }
    const c = (x: number, ref: number) => (clamp(x) / ref) ** 1.5; // perceptual taper; the mix is balanced with every slider at its default
    this.master.set(c(v.master, DEFAULTS.master), t);
    this.gates.machine.set(c(v.machine, DEFAULTS.machine) * world * near, t); this.gates.machineIn.set(c(v.machine, DEFAULTS.machine) * world, t);
    this.gates.fx.set(c(v.effects, DEFAULTS.effects) * world, t); this.gates.fxIn.set(c(v.effects, DEFAULTS.effects) * world, t);
    this.gates.amb.set(c(v.ambience, DEFAULTS.ambience) * amb, t); this.gates.ambIn.set(c(v.ambience, DEFAULTS.ambience) * amb, t);
    this.gates.music.set(c(v.music, DEFAULTS.music) * music, t, 0.4); this.gates.ui.set(c(v.effects, DEFAULTS.effects), t);
  }
  cab(inside: boolean, t: number): void {
    this.cabLp.set(inside ? 950 : this.open, t); this.cabGain.set(inside ? 0.8 : 1, t); this.cabBoom.set(inside ? 4 : 0, t);
  }
  loop(name: string, out: Out, tau = 0.05, plain = false): Loop { const l = new Loop(this.ctx, name, this.bus[out], tau, plain); this.loops.push(l); return l; }
  /**
   * Fire a one-shot. World sounds (spatial buses) use the 12 filtered strips, UI and music the 14 plain ones.
   * When a pool is full the least important, oldest voice is faded out in 8 ms and its strip reused.
   */
  play(name: string, out: Out, gain: number, pan = 0, rate = 1, lp = 20000, prio = 1, when = 0): void {
    if (gain < 0.0015) return;
    const now = this.ctx.currentTime, world = out !== 'music' && out !== 'ui';
    let s: Strip | null = null;
    for (const c of this.strips) {
      if (c.world !== world) continue;
      if (c.until <= now) { s = c; break; }
      if (!s || c.prio < s.prio || (c.prio === s.prio && c.began < s.began)) s = c;
    }
    if (!s || (s.until > now && s.prio > prio)) return;
    const v = variantOf(name), b = out === 'ui' ? sound(v) : soundIfReady(v); if (!b) return; // still baking: better silent than a stalled frame
    s.start(b, this.bus[out], gain, pan, rate, lp, prio, Math.max(when, now), now);
  }
  /** Breaker blows have three strips of their own, used in turn, so a rapid beat can never push other sounds out. */
  blow(name: string, gain: number, pan: number, rate: number, lp: number, when: number): void {
    const b = soundIfReady(variantOf(name)); if (!b) return;
    const now = this.ctx.currentTime, s = this.blows[this.nextBlow]; this.nextBlow = (this.nextBlow + 1) % this.blows.length;
    s.start(b, this.bus.fx, gain, pan, rate, lp, 1, Math.max(when, now), now);
  }
  sweep(t: number): void { for (const l of this.loops) l.sweep(t); for (const s of this.strips) s.sweep(t); for (const s of this.blows) s.sweep(t); }
  activeVoices(): number { let n = 0; for (const l of this.loops) if (l.playing) n++; for (const s of this.strips) if (s.until > this.ctx.currentTime) n++; for (const s of this.blows) if (s.until > this.ctx.currentTime) n++; return n; }
}
/** Output level after the limiter, including the makeup gain DynamicsCompressor adds by itself. Set from offline renders. */
const LIMITER_TRIM = 0.68;
function ceiling(): Float32Array<ArrayBuffer> {
  const n = 2049, c = new Float32Array(n), knee = 0.72, top = 0.97;
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 4 - 2, a = Math.abs(x), y = a < knee ? a : knee + (top - knee) * Math.tanh((a - knee) / (top - knee)); c[i] = Math.sign(x) * y; }
  return c;
}

/** A looping texture. It only owns a source (and a place in the graph) while it is audible. A plain one is all around: no filter, no pan, half the cost. */
export class Loop {
  private g: GainNode; private f: BiquadFilterNode; private p: StereoPannerNode;
  private pg: Param; private pf: Param; private pp: Param; private pr: Param | null = null;
  private src: AudioBufferSourceNode | null = null;
  private quiet = 0; private tail: AudioNode;
  get playing(): boolean { return !!this.src; }
  constructor(private ctx: BaseAudioContext, readonly name: string, private out: AudioNode, tau: number, private plain = false) {
    this.g = ctx.createGain(); this.g.gain.value = 0; this.f = ctx.createBiquadFilter(); this.f.type = 'lowpass'; slow(this.f.frequency); this.f.Q.value = 0.5; this.f.frequency.value = Math.min(15000, ctx.sampleRate * 0.49); this.p = ctx.createStereoPanner();
    if (!plain) this.g.connect(this.f).connect(this.p); this.tail = plain ? this.g : this.p;
    this.pg = new Param(this.g.gain, tau, 0.03); this.pf = new Param(this.f.frequency, 0.06, 0.03); this.pp = new Param(this.p.pan, 0.06, 0.02, 0.01);
  }
  set(level: number, t: number, rate = 1, lp = 15000, pan = 0, tau?: number): void {
    if (level < 0.0008) level = 0;
    if (level > 0) {
      this.quiet = t + 0.9;
      if (!this.src) {
        const b = soundIfReady(this.name); if (!b) return;
        const s = (this.src = this.ctx.createBufferSource());
        s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.connect(this.g);
        s.start(t, (this.name.length * 0.37 * b.duration) % b.duration);
        this.tail.connect(this.out); this.pr = new Param(s.playbackRate, 0.04, 0.003, 0.0005);
      }
    }
    if (!this.src) return;
    this.pr!.set(rate, t); if (this.plain) { this.pg.set(level * Math.SQRT1_2, t, tau); return; } // a centred panner gives each side this much
    this.pg.set(level, t, tau); this.pf.set(Math.min(lp, this.ctx.sampleRate * 0.49), t); this.pp.set(pan, t);
  }
  sweep(t: number): void {
    if (!this.src || t < this.quiet) return;
    this.pg.set(0, t);
    if (t < this.quiet + 0.6) return;
    this.src.stop(); this.src.disconnect(); this.src = null; this.tail.disconnect();
  }
}
class Strip {
  until = 0; prio = 0; began = 0;
  private g: GainNode; private f: BiquadFilterNode | null = null; private p: StereoPannerNode;
  private src: AudioBufferSourceNode | null = null;
  constructor(private ctx: BaseAudioContext, readonly world: boolean) {
    this.g = ctx.createGain(); this.p = ctx.createStereoPanner();
    if (world) { this.f = ctx.createBiquadFilter(); this.f.type = 'lowpass'; slow(this.f.frequency); this.f.Q.value = 0.5; this.g.connect(this.f).connect(this.p); } else this.g.connect(this.p);
  }
  start(b: AudioBuffer, out: AudioNode, gain: number, pan: number, rate: number, lp: number, prio: number, when: number, now: number): void {
    const g = this.g.gain;
    if (this.until > now && this.src) { // steal
      g.cancelScheduledValues(now); g.setTargetAtTime(0, now, 0.0016); this.src.stop(now + 0.008);
      when = Math.max(when, now + 0.008);
    } else this.release();
    const old = this.src, s = (this.src = this.ctx.createBufferSource());
    if (old) setTimeout(() => old.disconnect(), 60);
    s.buffer = b; s.playbackRate.value = rate; s.connect(this.g);
    g.setValueAtTime(gain, when); this.p.pan.setValueAtTime(clamp(pan, -1, 1), when); this.f?.frequency.setValueAtTime(Math.min(lp, SR * 0.45, this.ctx.sampleRate * 0.49), when);
    this.p.disconnect(); this.p.connect(out);
    s.start(when);
    this.began = now; this.prio = prio; this.until = when + b.duration / rate + 0.02;
  }
  private release(): void { if (this.src) { this.src.disconnect(); this.src = null; this.p.disconnect(); } }
  sweep(t: number): void { if (this.src && t > this.until + 0.05) this.release(); }
}
