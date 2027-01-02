/** Attachments: the breaker's blows, the forks and what rides on them. Everything here sleeps unless the tool is fitted. */
import type { Bus, MachineState, PropKind, Sim, Soil, V3 } from '../contracts';
import { loaderFK, SPEC } from '../spec';
import { prebake, TOOL_SETS } from './bank';
import { clamp, smooth } from './dsp';
import { Loop, Mixer } from './mixer';
import type { Ear } from './world';

const BLOW: Record<Soil, [string, number]> = { rock: ['blow_rock', 1], concrete: ['blow_concrete', 1], asphalt: ['blow_asphalt', 0.95], gravel: ['blow_soil', 0.9], topsoil: ['blow_soil', 0.75], clay: ['blow_soil', 0.75], sand: ['blow_soil', 0.65], mud: ['blow_soil', 0.6] };
const WOODEN: PropKind[] = ['pallet', 'bricks', 'log'];
export class Tools {
  /** 0..1, how much the breaker asks of the engine; the engine voice reads it */
  work = 0;
  private now = 0; private last = -9; private beat = -9; private lead = 0.004; private period = 0.09; private heard = -9; private tired = 0; private crackT = 0; private at: V3 = { x: 0, y: 0, z: 0 };
  private slide: Loop; private rattle: Loop; private held = 0; private settled = 0; private wood = true; private since = 0; private creakT = 0; private strain = 0; private vy = 0; private clankT = 0; private slideV = 0;
  private breaker = false; private running = false; private forks = false;
  constructor(private m: Mixer, private ear: Ear, on: Bus['on'], private rubble: (soil: Soil, volume: number, at: V3) => void) {
    this.slide = m.loop('tine_slide', 'fx', 0.05); this.rattle = m.loop('rack_rattle', 'fx', 0.08);
    on('hammer', (e) => {
      this.heard = this.now; this.at.x = e.pos.x; this.at.y = e.pos.y; this.at.z = e.pos.z;
      const blank = e.energy < 0.03; // physics reports a stroke into thin air as 0
      this.blow(blank ? 'blow_blank' : BLOW[e.soil][0], blank ? 0.55 : BLOW[e.soil][1] * (0.4 + 0.6 * clamp(e.energy) ** 0.7));
      if (e.broke > 0) {
        this.rubble(e.soil, e.broke * 0.8, e.pos);
        if (this.now > this.crackT) { this.crackT = this.now + 0.16 + 0.2 * Math.random(); const g = clamp(e.broke / 0.02) ** 0.4, p = this.ear; this.m.play(e.soil === 'asphalt' ? 'crack_soft' : 'crack', 'fx', (0.28 + 0.4 * g) * p.gain, p.pan, 0.88 + Math.random() * 0.26, p.lp, 3); }
      }
    });
  }
  /**
   * Blows arrive on video frames, which would make the beat stumble. A loose phase lock on the running period puts each one
   * back on the beat; it waits 30 ms at most, and a real change of pace is followed at once.
   */
  private blow(name: string, g: number): void {
    const now = this.m.ctx.currentTime, err = now - (this.beat + this.period);
    if (Math.abs(err) < 0.06 && this.beat > 0) { this.beat += this.period + err * 0.15; this.period = clamp(this.period + err * 0.03, 0.05, 0.3); }
    else { if (now - this.beat < 0.4) this.period = clamp(now - this.beat, 0.05, 0.3); this.beat = now; }
    const short = now - (this.beat + this.lead); // just enough delay to cover late frames, given back when they stop
    this.lead = clamp(this.lead + (short > 0 ? short * 0.6 : -0.0004), 0.002, 0.03);
    const t = Math.max(now, this.beat + this.lead); this.last = t;
    const p = this.ear; p.hear(this.at);
    // after a few seconds of hammering the ear has had enough: ease the level and the top end, recover in the pauses
    this.tired = Math.min(1, this.tired + 0.02);
    this.m.blow(name, (0.8 - 0.22 * this.tired) * g * (0.86 + 0.28 * Math.random()) * p.gain, p.pan, (name === 'blow_blank' ? 0.94 : 0.965) + Math.random() * (name === 'blow_blank' ? 0.12 : 0.07), Math.min(p.lp, 11000 - 6000 * this.tired), t);
  }
  update(dt: number, sim: Sim, t: number): void {
    this.now += dt;
    const s = sim.state, h = s.hammer, f = s.forks;
    if (!!h !== this.breaker) { this.breaker = !!h; if (h) prebake(TOOL_SETS.breaker); }
    if (!!f !== this.forks) { this.forks = !!f; if (f) prebake(TOOL_SETS.forks); this.held = this.settled = 0; }
    // ---- breaker
    const firing = !!h && h.rate > 0.5; if (firing && !this.running) this.heard = this.now; this.running = firing;
    this.work += ((firing ? 0.55 + 0.25 * clamp(h.bite) : 0) - this.work) * Math.min(1, dt * 8);
    this.tired = Math.max(0, this.tired - dt * (firing ? 0.02 : 0.25));
    if (h && firing && this.now - this.heard > 0.3 && t > this.last + 1 / h.rate - 0.02) { // running, but nobody reports blows: it is beating air
      this.at.x = s.pos.x; this.at.y = s.pos.y; this.at.z = s.pos.z; this.blow('blow_blank', 0.55);
    }
    if (f) this.fork(dt, sim, s, f, t); else { this.slide.set(0, t); this.rattle.set(0, t); }
  }
  private fork(dt: number, sim: Sim, s: MachineState, f: { ids: string[]; mass: number }, t: number): void {
    const m = this.m, p = this.ear, q = s.quat, v = Math.abs(s.speed), rough = this.roughness(s);
    const k = loaderFK(s.loaderArm, s.loaderBucket), a = s.loaderArm + s.loaderBucket, mx = (y: number, z: number, o: V3) => { // machine frame (x = 0) to world
      const ty = 2 * -q.x * z, tz = 2 * q.x * y, tx = 2 * (q.y * z - q.z * y); // standard quaternion rotate
      o.x = s.pos.x + q.w * tx + (q.y * tz - q.z * ty); o.y = s.pos.y + y + q.w * ty + (q.z * tx - q.x * tz); o.z = s.pos.z + z + q.w * tz + (q.x * ty - q.y * tx); return o; };
    const tip = mx(k.pin.y + Math.sin(a) * SPEC.forks.length, k.pin.z + Math.cos(a) * SPEC.forks.length, this.tip); p.hear(tip);
    // ---- load on and off, believed once it has held for a moment
    const mass = f.mass > 20 ? f.mass : 0;
    if (Math.abs(mass - this.held) > 40) { this.held = mass; this.since = 0; if (mass) { this.wood = false; for (const pr of sim.props) if (f.ids.includes(pr.def.id) && WOODEN.includes(pr.def.kind)) this.wood = true; } }
    else if ((this.since += dt) > 0.22 && Math.abs(this.held - this.settled) > 40) {
      const g = clamp(Math.abs(this.held - this.settled) / 1000) ** 0.5;
      if (this.held > this.settled) m.play(this.wood ? 'timber_creak' : 'fork_take', 'fx', (0.25 + 0.3 * g) * p.gain, p.pan, 1.12 - 0.25 * g, p.lp, 2);
      else m.play(this.wood ? 'setdown_wood' : 'hit_stone', 'fx', (0.3 + 0.45 * g) * p.gain, p.pan, 1.15 - 0.3 * g, p.lp, 2);
      this.settled = this.held;
    }
    // ---- timber works as the load is jolted or lifted
    const arm = Math.abs(s.hyd.rates.loaderArm) + Math.abs(s.hyd.rates.loaderBucket), jolt = Math.abs(s.vel.y - this.vy) / Math.max(dt, 0.01); this.vy = s.vel.y;
    if (this.settled > 0) {
      this.strain += dt * (0.5 * smooth(0.02, 0.4, arm) + 0.45 * smooth(0.3, 3, v) * rough + 0.25 * smooth(1, 6, jolt)) * (0.5 + this.settled / 1200);
      if (this.strain > 0.7 + this.creakT) { this.strain = 0; this.creakT = Math.random() * 0.9; m.play(this.wood ? 'timber_creak' : 'fork_take', 'fx', (0.1 + 0.16 * Math.random()) * p.gain, p.pan, 0.85 + Math.random() * 0.4, Math.min(p.lp, 6000), 1); }
    }
    // ---- empty rack: chain and carriage dance with speed and ground
    const shake = this.settled > 0 ? 0.12 : 1, lv = shake * (0.1 * smooth(0.3, 1.2, v) + 0.34 * smooth(0.6, 6, v) * rough + 0.14 * smooth(2, 9, jolt));
    this.rattle.set(0.55 * lv * p.gain, t, 0.9 + 0.035 * v, p.lp, p.pan);
    if (v > 0.8 && shake === 1 && this.now > this.clankT) { this.clankT = this.now + (0.5 + 2.6 * Math.random()) / (0.4 + rough); m.play('rack_clank', 'fx', (0.06 + 0.16 * Math.random()) * rough * smooth(0.5, 4, v) * p.gain, p.pan, 0.9 + Math.random() * 0.25, p.lp, 1); }
    // ---- tines running in under a load
    let inside = 0; if (!this.settled) for (const pr of sim.props) if (WOODEN.includes(pr.def.kind) && this.within(pr.pos, pr.quat, tip)) { inside = 1; break; }
    const slideV = inside * (v + 0.5 * arm); this.slideV += (slideV - this.slideV) * Math.min(1, dt * 14);
    this.slide.set(this.slideV > 0.02 ? 0.5 * smooth(0.01, 0.7, this.slideV) * p.gain : 0, t, 0.8 + 0.35 * clamp(this.slideV), p.lp, p.pan);
  }
  private tip: V3 = { x: 0, y: 0, z: 0 };
  private roughness(s: MachineState): number { let r = 0; for (const w of s.wheels) r += w.surface === 'asphalt' || w.surface === 'concrete' ? 0.35 : w.surface === 'gravel' || w.surface === 'rock' ? 1 : 0.75; return r / (s.wheels.length || 1); }
  /** tip inside the prop's footprint, within its height */
  private within(c: V3, q: { x: number; y: number; z: number; w: number }, p: V3): boolean {
    const dx = p.x - c.x, dz = p.z - c.z; if (dx * dx + dz * dz > 1.2 || p.y < c.y - 0.15 || p.y > c.y + 1) return false;
    const yaw = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)), co = Math.cos(yaw), si = Math.sin(yaw);
    return Math.abs(dx * co - dz * si) < 0.62 && Math.abs(dx * si + dz * co) < 0.55;
  }
  hush(): void { this.held = this.settled = this.strain = this.tired = 0; this.last = this.beat = this.heard = -9; }
}
