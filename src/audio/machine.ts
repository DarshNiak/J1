/** Engine, hydraulics, transmission, tyres, brakes, horn and beeper: everything that follows MachineState every frame. */
import type { Controls, MachineState, Soil } from '../contracts';
import { soundIfReady } from './bank';
import { clamp, smooth } from './dsp';
import { ENGINE_BASE_RPM } from './engine-samples';
import { Loop, Mixer, Param, slow } from './mixer';
import { SPEC } from '../spec';

const SURFACE: Record<Soil, 0 | 1 | 2> = { topsoil: 2, clay: 2, sand: 2, gravel: 1, rock: 1, asphalt: 0, concrete: 0, mud: 2 };
/** Convolvers insist on the context's own rate. */
export function atRate(c: BaseAudioContext, b: AudioBuffer): AudioBuffer {
  const x = b.getChannelData(0), k = b.sampleRate / c.sampleRate, out = c.createBuffer(1, Math.ceil(x.length / k) + 1, c.sampleRate), y = out.getChannelData(0);
  for (let i = 0; i < y.length; i++) { const p = i * k, j = Math.floor(p), f = p - j; y[i] = k * ((x[j] ?? 0) * (1 - f) + (x[j + 1] ?? 0) * f); }
  return out;
}
export class Machine {
  /** what the ear is told, which lags and flares round the simulated value */
  rpm = 0;
  private on = false; private crank = 0; private fire = 0; private cut = 1; private turbo = 0; private load = 0; private hunt = 0; private huntTo = 0; private t = 0;
  private press = 0; private flow = 0; private prevRates = 0; private squeal = 0; private lights = false; private beacon = false; private park = true; private started = false;
  private rate: Param | null = null; private gLight: Param; private gHeavy: Param; private gKnock: Param; private gMech: Param; private drive: Param; private exLp: Param; private exOut: Param;
  private intakeG: Param; private fanG: Param; private fanF: Param; private turboG: Param; private turboF: Param; private turboHiss: Param; private turboHissF: Param;
  private pumpF1: Param; private pumpF2: Param; private pumpSoft: Param; private pumpHard: Param; private valve: Param; private valveF: Param;
  private gearF: Param; private gearG: Param;
  private crankL: Loop; private relief: Loop; private brake: Loop; private beeper: Loop; private horn: Loop; private tyre: Loop[];
  private mix3 = [0, 0, 0];
  constructor(private m: Mixer) {
    const c = m.ctx, out = m.bus.machine;
    const gain = (to: AudioNode, v = 0) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const filt = (type: BiquadFilterType, f: number, q: number, to: AudioNode) => { const b = c.createBiquadFilter(); b.type = type; slow(b.frequency); b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
    const conv = (name: string, to: AudioNode) => { const v = c.createConvolver(); v.normalize = false; v.connect(to); this.parts.push([name, (b) => { v.buffer = atRate(c, b); }]); return v; };
    // --- diesel
    const split = c.createChannelSplitter(4);
    const exG = gain(out), exLp = filt('lowpass', 1500, 0.5, exG), ex = conv('exhaustIR', exLp), shaper = c.createWaveShaper(), drive = gain(shaper, 1);
    const curve = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = (i / 512 - 1) * 3; curve[i] = Math.tanh(x + 0.18 * x * x * Math.exp(-x * x)) * 0.9; }
    shaper.curve = curve; shaper.connect(ex);
    const block = conv('blockIR', filt('lowpass', 5200, 0.5, out));
    const ch = (i: number, to: AudioNode) => { const g = gain(to); split.connect(g, i); return new Param(g.gain, 0.05); };
    this.gLight = ch(0, drive); this.gHeavy = ch(1, drive); this.gKnock = ch(2, block); this.gMech = ch(3, block);
    this.drive = new Param(drive.gain, 0.06); this.exOut = new Param(exG.gain, 0.05); this.exLp = new Param(exLp.frequency, 0.08);
    // --- air: one noise source feeds intake, fan, turbo and valve hiss
    const noise = c.createGain();
    const air = (type: BiquadFilterType, f: number, q: number): [Param, Param] => { const g = gain(out), b = filt(type, f, q, g); noise.connect(b); return [new Param(g.gain, 0.07), new Param(b.frequency, 0.07)]; };
    [this.intakeG] = air('bandpass', 420, 0.9); [this.fanG, this.fanF] = air('bandpass', 700, 0.5);
    [this.turboHiss, this.turboHissF] = air('bandpass', 4000, 3); [this.valve, this.valveF] = air('bandpass', 2600, 0.8);
    const tone = (partials: number[], f: number): [Param, Param] => {
      const o = c.createOscillator(), g = gain(out), im = new Float32Array(partials.length + 1), re = new Float32Array(partials.length + 1);
      partials.forEach((a, i) => { const ph = i * i * 1.3; re[i + 1] = a * Math.sin(ph); im[i + 1] = a * Math.cos(ph); });
      o.setPeriodicWave(c.createPeriodicWave(re, im, { disableNormalization: true })); o.frequency.value = f; o.connect(g); o.start();
      return [new Param(o.frequency, 0.05, 0.002), new Param(g.gain, 0.06)];
    };
    [this.turboF, this.turboG] = tone([1, 0.12], 3000);
    // --- nine-piston pump; the second, slightly off voice only speaks under pressure and carries upper partials for small speakers
    [this.pumpF1, this.pumpSoft] = tone([0.8, 0.5, 0.22, 0.1], 130);
    [this.pumpF2, this.pumpHard] = tone([0.15, 0.4, 0.5, 0.42, 0.3, 0.2, 0.12, 0.07], 131);
    [this.gearF, this.gearG] = tone([0.7, 0.35, 0.22, 0.08], 200);
    const src = (name: string, to: AudioNode, started: (s: AudioBufferSourceNode) => void = () => {}) => this.parts.push([name, (b) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.connect(to); started(s); s.start(); }]);
    src('engine', split, (s) => { this.rate = new Param(s.playbackRate, 0.03, 0.001, 0.0005); }); src('noise', noise);
    this.attach();
    this.crankL = m.loop('crank', 'machine', 0.03); this.relief = m.loop('relief', 'machine', 0.05); this.brake = m.loop('brake', 'machine', 0.08);
    this.beeper = m.loop('beeper', 'machine', 0.01); this.horn = m.loop('horn', 'machine', 0.012);
    this.tyre = [m.loop('tyre_hard', 'machine', 0.12), m.loop('tyre_gravel', 'machine', 0.12), m.loop('tyre_soft', 'machine', 0.12)];
  }
  /** The heavy buffers come from the worker. Until all four are in, the engine is silent and nothing waits for it. */
  private parts: [string, (b: AudioBuffer) => void][] = []; private ready = false;
  private attach(): void {
    for (const [n] of this.parts) if (!soundIfReady(n)) return;
    for (const [n, f] of this.parts) f(soundIfReady(n)!);
    this.ready = true;
  }
  /** Pick the machine up as it stands: no start sequence for an engine that is already running. */
  sync(s: MachineState, c: Controls): void { this.on = s.engineOn; this.fire = s.engineOn ? 1 : 0; this.rpm = s.engineOn ? s.rpm : 0; this.crank = 0; this.started = true; this.lights = c.lights; this.beacon = c.beacon; this.park = c.parkBrake; }

  update(dt: number, s: MachineState, c: Controls, t: number, work = 0): void {
    if (!this.started) this.sync(s, c);
    if (!this.ready) this.attach();
    this.t += dt;
    const m = this.m;
    // ---- start and stop
    if (s.engineOn && !this.on) { this.on = true; if (this.rpm < 400) { this.crank = 0.85; this.fire = 0; } }
    if (!s.engineOn && this.on) { this.on = false; this.crank = 0; }
    if (this.crank > 0) {
      this.crank -= dt; this.rpm = 220;
      if (this.crank <= 0) { m.play('catch', 'machine', 0.42, 0, 1, 20000, 4); this.rpm = 380; this.fire = 0.25; }
    } else if (this.on) {
      const target = Math.max(s.rpm, 500);
      this.rpm += clamp(target - this.rpm, -4000 * dt, (this.fire < 1 ? 1500 : 6000) * dt);
      this.fire = Math.min(1, this.fire + dt * 2.2);
    } else {
      const was = this.rpm;
      this.rpm = Math.max(0, was - 1500 * dt, Math.min(s.rpm, was));
      if (was > 400 && this.rpm <= 400) m.play('shutdown', 'machine', 0.3, 0, 1, 20000, 3); // last compressions rock the machine
    }
    this.crankL.set(this.crank > 0 ? 0.62 : 0, t, 1 - 0.1 * clamp(this.crank - 0.6));

    this.cut += ((this.on ? 1 : 0.5) - this.cut) * Math.min(1, dt * 6); // fuel off: no combustion, just air pumping
    const run = smooth(120, 520, this.rpm) * (this.on ? this.fire : this.cut) * (this.crank > 0 ? 0 : 1);
    const idle = SPEC.idleRpm, r = clamp((this.rpm - idle) / (SPEC.maxRpm - idle));
    this.load += (clamp(this.on ? Math.max(s.engineLoad, work) : 0) - this.load) * Math.min(1, dt * 9);
    const L = this.load, lug = smooth(0.55, 0.95, L) * (1 - smooth(1150, 1750, this.rpm)); // pulling hard, low in the rev range
    // idle hunts a little, so ten minutes of it never turns into a tape loop
    if (this.t > this.huntTo) { this.huntTo = this.t + 0.25 + Math.random() * 0.7; this.hunt = (Math.random() - 0.5) * 0.016 * (1 - 0.6 * r); }
    this.rate?.set((this.rpm * (1 + this.hunt)) / ENGINE_BASE_RPM, t);
    const ex = 0.3 + 0.12 * r;
    this.gLight.set(ex * (1 - 0.75 * L), t); this.gHeavy.set(ex * (0.12 + 1.45 * L) * (1 + 0.45 * lug), t);
    this.exOut.set(run * (0.086 + 0.05 * r + 0.085 * L + 0.03 * lug), t);
    this.drive.set(1.3 + 1.6 * L + 1.1 * lug, t); this.exLp.set((650 + 900 * r + 1500 * L) * (1 - 0.25 * lug), t);
    this.gKnock.set(run * (0.26 + 0.08 * L + 0.14 * lug - 0.07 * r), t); this.gMech.set(run * (0.16 + 0.04 * r), t);
    this.intakeG.set(run * (0.02 + 0.06 * r + 0.11 * L * r), t);
    this.fanG.set(run * 0.13 * (this.rpm / 2200) ** 2, t); this.fanF.set(350 + 0.33 * this.rpm, t);
    this.turbo += (run * (0.15 * r + 0.85 * L * (0.35 + 0.65 * r)) - this.turbo) * Math.min(1, dt * (L > this.turbo ? 1.8 : 1.1));
    const tf = 2100 + 3600 * this.turbo; this.turboF.set(tf, t); this.turboHissF.set(tf * 0.9, t);
    this.turboG.set(0.006 * smooth(0.15, 0.9, this.turbo), t); this.turboHiss.set(0.11 * this.turbo ** 1.5, t);

    // ---- hydraulics
    const h = s.hyd, k = Math.min(1, dt * 14);
    this.press += (Math.max(clamp(h.pressure), work) - this.press) * k; this.flow += (Math.max(clamp(h.flow), work) - this.flow) * k;
    const pf = (this.rpm / 60) * 9 * (1 - 0.025 * this.press), P = this.press, F = this.flow;
    this.pumpF1.set(pf, t); this.pumpF2.set(pf * 1.006, t);
    this.pumpSoft.set(run * (0.012 + 0.055 * F + 0.02 * P), t); this.pumpHard.set(run * P * (0.05 + 0.085 * F), t);
    const q = h.rates, sum = Math.abs(q.loaderArm) + Math.abs(q.loaderBucket) + Math.abs(q.swing) + Math.abs(q.boom) + Math.abs(q.dipper) + Math.abs(q.bucket) + Math.abs(q.stabL) + Math.abs(q.stabR);
    const jerk = Math.abs(sum - this.prevRates) / Math.max(dt, 0.004); this.prevRates = sum; // spools cracking open spit
    this.valve.set((0.1 * clamp(sum / 2.2) + 0.05 * clamp(jerk / 18)) * (0.4 + 0.6 * P), t); this.valveF.set(1900 + 1700 * P, t);
    this.squeal = h.relief ? this.squeal + dt : 0; // held against the stop it settles back, or it wears you out
    this.relief.set(h.relief && run > 0.2 ? 0.62 - 0.3 * smooth(0.5, 2, this.squeal) : 0, t, 0.94 + 0.1 * r, 6000);

    // ---- driveline
    const v = Math.abs(s.speed), gi = clamp(Math.abs(s.gear || c.gear) - 1, 0, 3);
    this.gearF.set(60 + v * [330, 205, 118, 68][gi], t);
    this.gearG.set((s.gear ? 0.03 : 0.014) * smooth(0.15, 2.5, v) * (0.45 + 0.75 * L) * (0.7 + 0.3 * (s.speed < 0 ? 2 : 1)), t);
    // ---- tyres: blend surfaces under the four wheels, spin and slide add to rolling
    const w3 = this.mix3; w3[0] = w3[1] = w3[2] = 0; let slip = 0, n = 0;
    for (const w of s.wheels) if (w.contact) { w3[SURFACE[w.surface]] += 1; slip = Math.max(slip, Math.abs(w.slip)); n++; }
    const spin = smooth(0.25, 1, slip) * smooth(0.02, 0.4, v + slip), roll = smooth(0.1, 5, v) ** 0.8, inv = n ? 1 / n : 0;
    this.tyre[0].set(w3[0] * inv * (0.28 * roll * roll + 0.2 * spin * smooth(1, 4, v)), t, clamp(v / 4.2, 0.25, 2.6), 900 + 500 * v);
    this.tyre[1].set(w3[1] * inv * (0.42 * roll + 0.3 * spin), t, clamp(0.55 + v * 0.09, 0.55, 1.35), 2200 + 900 * v);
    this.tyre[2].set(w3[2] * inv * (0.34 * roll + 0.3 * spin), t, clamp(0.6 + v * 0.07, 0.6, 1.2), 900 + 300 * v);
    this.brake.set(c.brake > 0.25 && n ? 0.1 * clamp(c.brake) * smooth(0.12, 0.5, v) * (1 - smooth(1.6, 3.2, v)) : 0, t, 0.94 + 0.05 * v, 3500);
    // ---- cab switches, beeper, horn
    this.beeper.set(this.on && s.gear < 0 && c.seat === 'drive' ? 0.15 : 0, t); this.horn.set(c.horn ? 0.8 : 0, t, 1, 5000);
    if (c.lights !== this.lights || c.beacon !== this.beacon) { this.lights = c.lights; this.beacon = c.beacon; m.play('gear_click', 'machineIn', 0.09, 0.2, 1.5, 9000, 1); }
    if (c.parkBrake !== this.park) { this.park = c.parkBrake; m.play(this.park ? 'ratchet' : 'gear_click', 'machineIn', 0.16, -0.2, 1, 9000, 1); }
  }
}
