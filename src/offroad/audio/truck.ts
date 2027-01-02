/** The truck itself: two engines built on one graph, air and gears, driveline whine, tyres on whatever they stand on. */
import type { Soil } from '../../contracts';
import type { OffControls, RigState, VehicleSpec } from '../contracts';
import { prebake, release, soundIfReady } from '../../audio/bank';
import { clamp, smooth, SR } from '../../audio/dsp';
import { atRate } from '../../audio/machine';
import { Loop, Mixer, Param, slow } from '../../audio/mixer';

/** rpm-independent numbers that make one engine not the other. base = rpm at which the loop was baked. */
interface Voice {
  eng: string; ex: string; block: string; base: number; crank: number; horn: string; air: boolean; gear: string;
  out: [number, number, number, number]; // exhaust level: idle, + revs, + load, + lugging
  lp: [number, number, number]; drive: [number, number, number]; heavy: number;
  knock: [number, number, number]; mech: [number, number]; intake: [number, number, number]; intakeHz: [number, number]; fan: number;
  turbo: number; turboHz: [number, number]; spool: number; teeth: number; whine: number; trim: number;
}
const VOICES: Record<string, Voice> = {
  pike: {
    eng: 'eng_pike', ex: 'ir_pike_ex', block: 'ir_pike_bl', base: 2000, crank: 1.35, horn: 'horn', air: false, gear: 'gear_light',
    out: [0.08, 0.07, 0.055, 0.02], lp: [1100, 1900, 1900], drive: [0.9, 1.5, 0.6], heavy: 1.25,
    knock: [0.12, 0.05, 0.1], mech: [0.13, 0.05], intake: [0.01, 0.045, 0.12], intakeHz: [330, 620], fan: 0.03, turbo: 0, turboHz: [3600, 3400], spool: 3.2, teeth: 13, whine: 0.022, trim: 1,
  },
  moose: {
    eng: 'eng_moose', ex: 'ir_moose_ex', block: 'ir_moose_bl', base: 1300.8, crank: 0.78, horn: 'airhorn', air: true, gear: 'gear_heavy',
    out: [0.088, 0.045, 0.075, 0.035], lp: [800, 700, 1900], drive: [1.3, 1.9, 1.3], heavy: 1.5,
    knock: [0.24, 0.1, 0.16], mech: [0.13, 0.05], intake: [0.012, 0.05, 0.13], intakeHz: [210, 260], fan: 0.15, turbo: 0.008, turboHz: [1900, 3100], spool: 1.3, teeth: 19, whine: 0.03, trim: 0.7,
  },
};
const voiceOf = (s: VehicleSpec): Voice => VOICES[s.id] ?? (s.class === 'scout' ? VOICES.pike : VOICES.moose);
/** Buffers a vehicle needs before it can be heard. */
export const engineSet = (s: VehicleSpec): string[] => { const v = voiceOf(s); return [v.eng, v.ex, v.block, 'noise']; };
const GROUND: Record<Soil, 0 | 1 | 2 | 3 | 4> = { asphalt: 0, concrete: 0, gravel: 1, sand: 2, topsoil: 2, clay: 2, rock: 3, mud: 4 };

class Tone {
  private s: AudioBufferSourceNode; private f: Param; private g: Param; private n: GainNode; private idle = 0; private on = false;
  constructor(c: BaseAudioContext, private out: AudioNode, partials: number[], private period: number) {
    const n = period * 32, b = c.createBuffer(1, n, SR), x = b.getChannelData(0); for (let i = 0; i < n; i++) partials.forEach((a, h) => { x[i] += a * Math.sin((2 * Math.PI * (h + 1) * i) / period + h * h * 1.3); });
    this.s = c.createBufferSource(); this.s.buffer = b; this.s.loop = true; this.n = c.createGain(); this.n.gain.value = 0; this.s.connect(this.n); this.s.start(); this.f = new Param(this.s.playbackRate, 0.05, 0.002); this.g = new Param(this.n.gain, 0.06);
  }
  set(hz: number, level: number, t: number): void {
    if (level > 0.0006) { this.idle = t + 0.5; if (!this.on) { this.on = true; this.n.connect(this.out); } } else { level = 0; if (this.on && t > this.idle) { this.on = false; this.n.disconnect(); } }
    if (!this.on) return; this.f.set((hz * this.period) / SR, t); this.g.set(level, t);
  }
}
export class Truck {
  rpm = 0; /** 0..1, wheels spinning free */ spin = 0;
  private v: Voice = VOICES.pike; private id = ''; private c: BaseAudioContext;
  private on = false; private crank = 0; private turning = 0; private fire = 0; private cut = 1; private load = 0; private turbo = 0; private hunt = 0; private huntTo = 0; private t = 0; private shift = 0; private miss = 0; private missTo = 0; private limT = 0;
  private gearNow = 0; private brakeWas = 0; private air = 1; private purge = 30; private hand = false; private low = false; private awd = false; private lock = false; private lights = false; private drowned = -9;
  private rate: Param | null = null; private eng: AudioBufferSourceNode | null = null; private noiseOn = false; private ready = false;
  private split: ChannelSplitterNode; private exCv: ConvolverNode; private blCv: ConvolverNode; private noise: GainNode;
  private gLight: Param; private gHeavy: Param; private gKnock: Param; private gMech: Param; private drive: Param; private exLp: Param; private exOut: Param;
  private inG: Param; private inF: Param; private fanG: Param; private fanF: Param; private hissG: Param; private hissF: Param; private whistle: Tone; private gears: Tone;
  private crankL: Loop; private horns: Record<string, Loop>; private bubbles: Loop; private brake: Loop; private beeper: Loop;
  private ground: Loop[]; private mudSpin: Loop; private scrub: Loop; private w5 = [0, 0, 0, 0, 0];
  private slapT = 0; private suckT = 0;
  constructor(private m: Mixer) {
    const c = (this.c = m.ctx), out = m.bus.machine;
    const gain = (to: AudioNode, v = 0) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const filt = (type: BiquadFilterType, f: number, q: number, to: AudioNode) => { const b = c.createBiquadFilter(); b.type = type; slow(b.frequency); b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
    const conv = (to: AudioNode) => { const v = c.createConvolver(); v.normalize = false; v.connect(to); return v; };
    this.split = c.createChannelSplitter(4);
    const exG = gain(out), exLp = filt('lowpass', 1200, 0.5, exG); this.exCv = conv(exLp);
    const shaper = c.createWaveShaper(), drive = gain(shaper, 1), curve = new Float32Array(1025);
    for (let i = 0; i < 1025; i++) { const x = (i / 512 - 1) * 3; curve[i] = Math.tanh(x + 0.18 * x * x * Math.exp(-x * x)) * 0.9; }
    shaper.curve = curve; shaper.connect(this.exCv); this.blCv = conv(filt('lowpass', 5200, 0.5, out));
    const ch = (i: number, to: AudioNode) => { const g = gain(to); this.split.connect(g, i); return new Param(g.gain, 0.05); };
    this.gLight = ch(0, drive); this.gHeavy = ch(1, drive); this.gKnock = ch(2, this.blCv); this.gMech = ch(3, this.blCv);
    this.drive = new Param(drive.gain, 0.06); this.exOut = new Param(exG.gain, 0.045); this.exLp = new Param(exLp.frequency, 0.08);
    this.noise = c.createGain();
    const air = (f: number, q: number): [Param, Param] => { const g = gain(out), b = filt('bandpass', f, q, g); this.noise.connect(b); return [new Param(g.gain, 0.07), new Param(b.frequency, 0.07)]; };
    [this.inG, this.inF] = air(420, 1.1); [this.fanG, this.fanF] = air(700, 0.5); [this.hissG, this.hissF] = air(3500, 3);
    // pure tones as tiny loops: a fraction of what an oscillator costs, and nothing at all once unplugged
    const tone = (partials: number[], period: number): Tone => new Tone(c, out, partials, period);
    this.whistle = tone([1, 0.12], 32); this.gears = tone([0.7, 0.4, 0.22, 0.1], 64);
    const L = (n: string, tau: number) => m.loop(n, 'machine', tau), G = (n: string, tau: number) => m.loop(n, 'fx', tau);
    this.crankL = L('crank', 0.03); this.horns = { horn: L('horn', 0.012), airhorn: L('airhorn', 0.03) }; this.brake = L('brake', 0.08); this.beeper = L('beeper', 0.01);
    this.bubbles = G('bubbles', 0.1); this.ground = ['tyre_hard', 'tyre_gravel', 'tyre_soft', 'rock_roll', 'mud_roll'].map((n) => G(n, 0.12)); this.mudSpin = G('mud_spin', 0.06); this.scrub = G('scrub', 0.06);
  }
  /** Another truck: fetch its engine, drop the last one. */
  private take(s: RigState, c: OffControls): void {
    const old = this.id ? [this.v.eng, this.v.ex, this.v.block] : []; this.id = s.spec.id; this.v = voiceOf(s.spec);
    this.ready = false; this.eng?.stop(); this.eng?.disconnect(); this.eng = null; this.rate = null;
    release(old.filter((n) => n !== this.v.eng && n !== this.v.ex && n !== this.v.block)); prebake(engineSet(s.spec)); this.sync(s, c);
  }
  /** As it stands: an engine already running does not start again. */
  sync(s: RigState, c: OffControls): void {
    this.on = s.engineOn; this.fire = s.engineOn ? 1 : 0; this.rpm = s.engineOn ? s.rpm : 0; this.crank = this.turning = 0; this.gearNow = s.gear; this.load = this.turbo = 0;
    this.hand = c.handbrake; this.low = c.range === 'low'; this.awd = c.awd; this.lock = c.diffLock; this.lights = c.lights; this.brakeWas = c.brake;
  }
  private attach(): void {
    const v = this.v, a = soundIfReady(v.eng), e = soundIfReady(v.ex), b = soundIfReady(v.block), n = soundIfReady('noise'); if (!a || !e || !b || !n) return;
    const src = (x: AudioBuffer, to: AudioNode) => { const s = this.c.createBufferSource(); s.buffer = x; s.loop = true; s.connect(to); s.start(); return s; };
    this.exCv.buffer = atRate(this.c, e); this.blCv.buffer = atRate(this.c, b); this.eng = src(a, this.split); this.rate = new Param(this.eng.playbackRate, 0.03, 0.001, 0.0005);
    if (!this.noiseOn) { this.noiseOn = true; src(n, this.noise); }
    this.ready = true;
  }
  /** off:gear */
  shifted(g: number): void {
    const was = this.gearNow; this.gearNow = g; if (was === g) return; const v = this.v;
    this.m.play(v.gear, 'machine', g && was ? 0.24 : 0.17, 0, 0.95 + Math.random() * 0.1, 20000, 2);
    if (g && was && Math.sign(g) === Math.sign(was)) this.shift = v.air ? 0.34 : 0.17; // torque comes off while the gears change
    if (v.air && g) this.m.play('air_off', 'machine', 0.1, 0.1, 1.25, 9000, 1, this.c.currentTime + 0.16);
  }
  stall(why: 'water' | 'fuel' | 'damage'): void {
    this.drowned = this.t; this.fire = 0; this.on = false; this.crank = this.turning = 0;
    if (why === 'water') this.m.play('drown', 'machine', 0.7, 0, this.v.air ? 0.84 : 1.08, 20000, 5); else { this.m.play('sputter', 'machine', 0.5, 0, this.v.air ? 0.8 : 1.15, 20000, 5); if (why === 'damage') this.m.play('susp_stop', 'machine', 0.5, 0, 0.8, 20000, 4); }
  }
  update(dt: number, s: RigState, c: OffControls, t: number, near: { pan: number; lp: number; gain: number }): void {
    if (s.spec.id !== this.id) this.take(s, c);
    if (!this.ready) this.attach();
    this.t += dt; const m = this.m, v = this.v, e = s.spec.engine, speed = Math.abs(s.speed);
    // ---- start, stop
    let slip = 0, deep = 0; for (const w of s.wheels) { if (w.contact || w.sink > 0.02) slip = Math.max(slip, Math.abs(w.slip)); deep = Math.max(deep, w.water); }
    const belly = s.spec.boxes[0], sunk = clamp(Math.max(deep, s.water > 0 ? s.water + belly.c[1] - belly.h[1] : 0) / s.spec.intake); // state.water counts from the underside of the hull
    // the Sim takes about a second to start; the starter is heard from the key turning until it catches, or gives up and tries again
    const asked = c.engineOn && !s.engineOn && s.fuel > 0 && s.damage < 1 && sunk < 0.97 && this.t - this.drowned > 1.6;
    this.turning = asked ? this.turning + dt : 0; this.crank = asked && this.turning % 4 < 2 ? 1 : 0;
    if (s.engineOn && !this.on) { this.on = true; this.fire = 0.2; this.rpm = Math.max(this.rpm, e.idle * 0.5); m.play('catch', 'machine', v.air ? 0.44 : 0.3, 0, v.air ? 0.8 : 1.35, 20000, 4); }
    if (!s.engineOn) this.on = false;
    if (this.crank) { this.rpm = e.idle * 0.28;
    } else if (this.on) { this.rpm += clamp(Math.max(s.rpm, e.idle * 0.6) - this.rpm, -e.max * 1.9 * dt, (this.fire < 1 ? 1.1 : 3) * e.max * dt); this.fire = Math.min(1, this.fire + dt * 2.2); }
    else {
      const was = this.rpm, edge = e.idle * 0.5; this.rpm = Math.max(0, Math.min(was, was - e.max * 0.75 * dt, Math.max(s.rpm, was - e.max * 0.75 * dt)));
      if (was > edge && this.rpm <= edge && this.t - this.drowned > 2) m.play('shutdown', 'machine', v.air ? 0.32 : 0.2, 0, v.air ? 0.85 : 1.4, 20000, 3);
    }
    this.crankL.set(this.crank > 0 ? 0.5 : 0, t, v.crank);
    this.cut += ((this.on ? 1 : 0.45) - this.cut) * Math.min(1, dt * 6);
    // ---- what the engine is going through
    const r = clamp((this.rpm - e.idle) / (e.max - e.idle)); let want = this.on ? clamp(s.engineLoad) * (1 - 0.4 * smooth(0.99, 1.04, this.rpm / e.max)) : 0; // on the governor the fuel is already cut back
    this.shift = Math.max(0, this.shift - dt); if (this.shift > 0) want *= 0.08;
    const lastL = this.load; this.load += (want - this.load) * Math.min(1, dt * (this.shift > 0 ? 20 : 9)); const L = this.load;
    const lug = smooth(0.55, 0.95, L) * (1 - smooth(0.14, 0.42, r));
    const loose = smooth(0.3, 0.9, slip) * smooth(0.02, 0.25, slip * 0.3 + speed); this.spin += (loose - this.spin) * Math.min(1, dt * 7);
    const over = this.spin * smooth(0.55, 0.92, r); // wheels let go, engine runs away
    // water at the intake: it coughs before it dies
    const choke = smooth(0.78, 1, sunk) * (this.on ? 1 : 0), pipe = smooth(0.3, 0.6, sunk) * (v.air ? 0.45 : 1); // the Moose breathes out of a stack
    if (choke > 0 && this.t > this.missTo) { this.miss = this.miss > 0.5 ? 0 : 1; this.missTo = this.t + (this.miss ? 0.05 + 0.1 * Math.random() * choke : (0.1 + 0.5 * Math.random()) * (1.3 - choke)); } else if (!choke) this.miss = 0;
    // wheels off the leash against the limiter: fuel chops in and out. Just holding top revs in low range stays smooth
    this.limT = this.rpm > e.max * 0.985 && this.on ? this.limT + dt : 0; const limit = this.limT > 0.05 ? 1 - 0.34 * this.spin * (v.air ? 0.5 : 1) * (Math.sin(this.t * 74) > 0 ? 0 : 1) : 1;
    const run = smooth(0.14 * e.idle, 0.6 * e.idle, this.rpm) * (this.on ? this.fire : this.cut) * (this.crank > 0 ? 0 : 1) * (1 - 0.75 * this.miss * choke);
    if (this.t > this.huntTo) { this.huntTo = this.t + 0.25 + Math.random() * 0.7; this.hunt = (Math.random() - 0.5) * (v.air ? 0.02 : 0.012) * (1 - 0.7 * r); }
    this.rate?.set((this.rpm * (1 + this.hunt) * (1 - 0.05 * this.miss * choke)) / v.base, t);
    // ---- exhaust, block, air
    const ex = 0.3 + 0.12 * r, [o0, o1, o2, o3] = v.out;
    this.gLight.set(ex * (1 - 0.72 * L), t); this.gHeavy.set(ex * (0.12 + v.heavy * L + 0.25 * over) * (1 + 0.45 * lug), t);
    this.drive.set(v.drive[0] + v.drive[1] * L + v.drive[2] * lug + 0.8 * over, t); this.exLp.set(((v.lp[0] + v.lp[1] * r + v.lp[2] * L) * (1 - 0.28 * lug) + 900 * over) * (1 - 0.72 * pipe), t);
    this.exOut.set(run * limit * (o0 + o1 * r + o2 * L + o3 * lug + 0.03 * over) * (1 - 0.35 * pipe), t);
    this.gKnock.set(run * (v.knock[0] + v.knock[1] * L + v.knock[2] * lug), t); this.gMech.set(run * (v.mech[0] + v.mech[1] * r + 0.1 * over), t);
    this.inG.set(run * limit * (v.intake[0] + v.intake[1] * r + v.intake[2] * L * (0.25 + 0.75 * r)), t); this.inF.set(v.intakeHz[0] + v.intakeHz[1] * r, t);
    this.fanG.set(run * v.fan * (this.rpm / e.max) ** 2, t); this.fanF.set(350 + 420 * r, t);
    const drop = lastL - L; this.turbo += (run * (0.12 * r + 0.88 * L * (0.3 + 0.7 * r)) - this.turbo) * Math.min(1, dt * v.spool);
    if (v.air && this.turbo > 0.42 && drop / Math.max(dt, 0.01) > 3.2) { m.play('turbo_sigh', 'machine', 0.16 * this.turbo, 0, 0.9 + 0.25 * this.turbo, 9000, 2); this.turbo *= 0.45; }
    const tf = v.turboHz[0] + v.turboHz[1] * this.turbo; this.hissF.set(tf * 0.9, t); this.whistle.set(tf, v.turbo * smooth(0.15, 0.85, this.turbo), t); this.hissG.set((v.air ? 0.1 : 0.022) * this.turbo ** 1.5, t);
    this.bubbles.set(run * pipe * (0.14 + 0.24 * r), t, 0.7 + 0.7 * r, 4000, near.pan);
    // ---- gears sing in low range and reverse; lightly on the road
    const g = Math.abs(s.gear), top = s.gear < 0 ? s.spec.reverse : s.spec.gears[Math.max(0, g - 1)] ?? 20, low = s.gear < 0 || c.range === 'low' || g === 1 ? 1 : 0;
    this.gears.set(Math.max(40, ((speed * 3.6) / top) * (e.max / 60) * v.teeth), g ? v.whine * (0.18 + 0.82 * low) * smooth(0.05, 0.35, (speed * 3.6) / top) * (0.45 + 0.8 * L) : 0, t);
    // ---- brakes, air, switches
    const stop = Math.max(c.brake, c.handbrake ? 1 : 0);
    this.brake.set(c.brake > 0.25 ? (v.air ? 0.1 : 0.05) * clamp(c.brake) * smooth(0.12, 0.5, speed) * (1 - smooth(1.5, 3, speed)) * (1 - smooth(0.05, 0.3, deep)) : 0, t, v.air ? 0.72 : 1.25, 3500);
    if (v.air) {
      if (this.brakeWas > 0.3 && c.brake < 0.1) { m.play('air_off', 'machine', 0.16 + 0.2 * this.air, 0, 0.9 + Math.random() * 0.15, 12000, 2); this.air = Math.max(0.3, this.air - 0.2); this.brakeWas = 0; }
      if (c.handbrake !== this.hand) m.play(c.handbrake ? 'air_dump' : 'air_off', 'machine', 0.3, 0, c.handbrake ? 1 : 0.75, 12000, 3);
      this.air = Math.min(1, this.air + dt * 0.05); this.purge -= this.on ? dt : 0; if (this.purge < 0) { this.purge = 45 + 50 * Math.random(); m.play('air_off', 'machine', 0.13, -0.2, 1.4, 9000, 1); }
    } else if (c.handbrake !== this.hand) m.play('ratchet', 'machineIn', 0.14, -0.2, 1, 9000, 1);
    this.hand = c.handbrake; this.brakeWas = c.brake > this.brakeWas ? c.brake : stop < 0.1 ? 0 : this.brakeWas;
    if ((c.range === 'low') !== this.low || c.awd !== this.awd || c.diffLock !== this.lock) { this.low = c.range === 'low'; this.awd = c.awd; this.lock = c.diffLock; m.play(v.air ? 'gear_heavy' : 'gear_light', 'machine', 0.14, 0, 1.2, 6000, 2); if (v.air) m.play('air_off', 'machine', 0.08, 0, 1.6, 9000, 1); }
    if (c.lights !== this.lights) { this.lights = c.lights; m.play('gear_click', 'machineIn', 0.08, 0.2, 1.5, 9000, 1); }
    for (const k in this.horns) this.horns[k].set(c.horn && k === v.horn ? (v.air ? 0.85 : 0.5) : 0, t, v.air ? 1 : 1.13, 5000);
    this.beeper.set(v.air && this.on && s.gear < 0 ? 0.09 : 0, t, 0.92);
    this.tyres(dt, s, t, speed, slip, near);
  }
  private tyres(dt: number, s: RigState, t: number, speed: number, slip: number, near: { pan: number; lp: number; gain: number }): void {
    const w5 = this.w5, m = this.m, big = this.v.air ? 1 : 0, lug = 0.6 + 0.7 * s.spec.tyre.mud; w5.fill(0); let n = 0, sink = 0, mudSlip = 0, hardSlip = 0;
    for (const w of s.wheels) { if (!w.contact && w.sink < 0.02) continue; n++; const k = w.sink > 0.14 && w.surface !== 'asphalt' ? 4 : GROUND[w.surface]; w5[k] += 1 - 0.7 * smooth(0.1, 0.4, w.water); const a = Math.abs(w.slip); if (k === 4) { mudSlip = Math.max(mudSlip, a); sink = Math.max(sink, w.sink); } else if (k === 3 || k === 0) hardSlip = Math.max(hardSlip, a); }
    const inv = n ? 1 / n : 0, roll = smooth(0.05, 5, speed) ** 0.8, turn = speed + slip * 2.5, size = big ? 0.82 : 1.15, lp = near.lp, pan = near.pan, heft = (0.8 + 0.3 * big) * near.gain;
    const g = this.ground, spin = this.spin;
    g[0].set(w5[0] * inv * heft * lug * 0.3 * smooth(1, 17, speed) ** 0.8, t, clamp((speed / 9) * size + 0.2, 0.25, 2.6), Math.min(lp, 900 + 260 * speed), pan); // tread hum climbs with the road
    g[1].set(w5[1] * inv * heft * (0.42 * roll + 0.3 * spin), t, clamp((0.6 + speed * 0.06) * size, 0.5, 1.5), Math.min(lp, 2200 + 700 * speed), pan);
    g[2].set(w5[2] * inv * heft * (0.34 * roll + 0.3 * spin), t, clamp((0.65 + speed * 0.05) * size, 0.55, 1.4), Math.min(lp, 1000 + 260 * speed), pan);
    g[3].set(w5[3] * inv * heft * (0.5 * smooth(0.05, 3, speed) + 0.15 * spin), t, clamp((0.75 + speed * 0.08) * size, 0.6, 1.4), lp, pan);
    const wet = smooth(0.03, 0.3, sink);
    g[4].set(w5[4] * inv * heft * 0.55 * (0.45 + 0.55 * wet) * smooth(0.03, 2.2, turn), t, clamp((0.6 + 0.12 * turn) * size, 0.5, 1.35), Math.min(lp, 1400 + 500 * turn), pan);
    // spinning in mud: the faster the tread flings, the faster the slaps
    this.mudSpin.set(w5[4] * inv * heft * 0.62 * smooth(0.15, 0.8, mudSlip) * (0.5 + 0.5 * wet), t, clamp((0.55 + 0.75 * mudSlip + 0.3 * (this.rpm / s.spec.engine.max)) * size, 0.45, 1.6), Math.min(lp, 3200 + 2500 * mudSlip), pan);
    this.scrub.set((w5[3] + w5[0]) * inv * near.gain * 0.3 * smooth(0.2, 0.8, hardSlip) * smooth(0.1, 0.6, hardSlip + speed * 0.2), t, (0.85 + 0.25 * hardSlip) * size, 4500, pan);
    // pulling out of the hole each wheel has made, and gobs landing in the arches
    if (w5[4] && wet > 0.25 && turn > 0.15 && (this.suckT -= dt * (0.5 + turn)) < 0) { this.suckT = 1.8 + 5 * Math.random() ** 1.5; m.play('mud_suck', 'fx', (0.06 + 0.2 * wet * (0.4 + 0.6 * Math.random())) * heft, pan + (Math.random() - 0.5) * 0.4, (0.72 + 0.5 * Math.random()) * size, lp, 2); }
    if (w5[4] && mudSlip > 0.25 && (this.slapT -= dt * (0.5 + mudSlip)) < 0) { this.slapT = 0.25 + 0.6 * Math.random(); m.play('mud_spat', 'fx', (0.1 + 0.2 * Math.random()) * heft * mudSlip ** 0.5, pan + (Math.random() - 0.5) * 0.7, (0.85 + 0.35 * Math.random()) * size, lp, 1); }
  }
}
