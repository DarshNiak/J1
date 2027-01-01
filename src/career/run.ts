import type { Bus, PropKind, Sim } from '../contracts';
import { ACCURACY_STAR, type Outcome } from './economy';
import { gauge, type Gauge, type Reading, type Short } from './objectives';
import type { JobDef, Objective } from './types';

export interface Row { o: Objective; read: Reading; gauge: Gauge; active: boolean; passed: boolean }
export type RunState = 'running' | 'overturned' | 'done' | 'failed';
/** Things that belong to somebody else. */
const PROPERTY: Partial<Record<PropKind, number>> = { house: 1.6, car: 1.5, shed: 1, wall: 1, hydrant: 2, truck: 1, fence: 0.6, lamp: 1, portaloo: 1, container: 0.3, tree: 0 };
const HOLD = 0.7; // seconds a stage must stay true before it is signed off
export const burn = (engineLoad: number, rpm: number, on: boolean) => (on ? 0.006 + 0.012 * Math.min(1, rpm / 2200) + 0.045 * Math.min(1, Math.max(0, engineLoad)) : 0); // L/s

/** One job in progress: watches the sim, keeps score. No DOM in here. */
export class JobRun {
  rows: Row[]; stage = 1; readonly stages: number; state: RunState = 'running'; failReason = '';
  seconds = 0; litres = 0; damage = 0; claims = 0; strikes = 0; rollovers = 0; recoveries = 0;
  /** Work is good enough to sign off, but the player may go on tidying for the accuracy star. Only when `polish` is set. */
  ready = false;
  /** Shallowest place on a nearly finished dig; stays put until it is dug out. */
  spot: Short | null = null;
  private hold = 0; private sinceRead = 1; private sinceHit = 1; private off: (() => void)[];
  constructor(readonly job: JobDef, private sim: Sim, private bus: Bus, private onStage: (stage: number) => void = () => {}, private polish = false) {
    this.stages = Math.max(...job.objectives.map((o) => o.stage));
    this.rows = job.objectives.map((o) => { const g = gauge(o, job.site, sim); const active = o.stage === 1, read = g(sim); return { o, gauge: g, read: { ...read, done: active && read.done }, active, passed: false }; });
    this.off = [
      bus.on('impact', (e) => this.impact(e.energy, e.a, e.b, e.kind)),
      bus.on('utilityStrike', () => this.strike()),
      bus.on('rollover', () => { if (this.state === 'running') { this.state = 'overturned'; this.rollovers++; this.damage += 12; } }),
    ];
  }
  get progress(): number { return this.rows.reduce((a, r) => a + (r.passed ? 1 : r.active ? r.read.progress : 0), 0) / this.rows.length; }
  /** Objectives to cross out: signed off, or true right now in the current stage. Later stages never count. */
  get finished(): string[] { return this.rows.filter((r) => r.passed || (r.active && r.read.done)).map((r) => r.o.id); }
  get timeLeft(): number | null { return this.job.timeLimit ? Math.max(0, this.job.timeLimit - this.seconds) : null; }
  /** Markers the player should see now. */
  get markers(): string[] { return [...new Set(this.rows.filter((r) => r.active && !(r.read.done && r.o.kind !== 'load')).flatMap((r) => ('marker' in r.o ? [r.o.marker] : r.o.kind === 'load' ? this.job.site.markers.filter((m) => m.kind === 'dump').map((m) => m.id) : [])))]; }

  private impact(energy: number, a: string, b: string, kind?: PropKind) {
    if (this.state !== 'running' || this.sinceHit < 0.5) return;
    // A bucket meeting soil or a log is the job. The machine meeting a wall is not.
    const hard = b === 'static' || (b === 'prop' && a === 'machine');
    if (a === 'prop' || !hard || energy < 1500) return;
    this.sinceHit = 0;
    this.damage += Math.min(10, (energy - 1500) / 3500);
    const value = kind ? PROPERTY[kind] ?? 0 : 0;
    if (value && energy > 3000) this.claims += Math.min(140, Math.round(energy / 250) * value);
  }
  private strike() {
    if (this.state !== 'running') return;
    this.strikes++; this.damage += 2;
    if (this.job.strikeFails) this.fail('You hit a live service. Work stops here.');
  }
  private fail(reason: string) { this.state = 'failed'; this.failReason = reason; this.bus.emit('jobFail', { reason }); }
  /** After a rollover or when stuck: back on the wheels, for a price. */
  recover() {
    const { pos } = this.sim.state, yaw = this.job.site.spawn.yaw;
    this.recoveries++;
    this.sim.recover(Math.abs(pos.x) < 36 && Math.abs(pos.z) < 36 ? { x: pos.x, z: pos.z, yaw } : undefined);
    if (this.state === 'overturned') this.state = 'running';
  }
  update(dt: number) {
    if (this.state !== 'running') return;
    const s = this.sim.state;
    this.seconds += dt; this.sinceHit += dt; this.litres += burn(s.engineLoad, s.rpm, s.engineOn) * dt;
    if (this.timeLeft === 0 && this.ready) { this.signOff(); return; }
    if (this.timeLeft === 0) { this.fail('Out of time.'); return; }
    this.sinceRead += dt;
    if (this.sinceRead < 0.2) return;
    const span = Math.min(0.3, this.sinceRead); this.sinceRead = 0;
    let all = true;
    for (const r of this.rows) if (r.active) {
      const was = r.read.done;
      r.read = r.gauge(this.sim);
      if (r.read.done && !was) this.bus.emit('objectiveDone', { id: r.o.id });
      all &&= r.read.done;
    }
    this.findSpot();
    this.hold = all ? this.hold + span : 0;
    if (!all) this.ready = false;
    if (this.hold < HOLD) return;
    if (this.polish && this.stage >= this.stages && this.rows.some((r) => r.active && r.o.kind === 'level') && (this.outcome().accuracy ?? 1) < ACCURACY_STAR) { this.ready = true; return; }
    this.advance();
  }
  private findSpot() {
    const short = this.rows.flatMap((r) => (r.active && r.read.short) || []), at = this.spot, near = (a: Short, b: Short) => Math.hypot(a.x - b.x, a.z - b.z) < 0.3;
    if (at && short.some((q) => near(q, at))) return;
    // worst by neighbourhood, so one ragged cell does not outrank a real hump
    let best = 0; this.spot = null;
    for (const q of short) { let v = 0; for (const w of short) if (near(q, w)) v += w.left; if (v > best) { best = v; this.spot = q; } }
  }
  signOff() { if (this.ready && this.state === 'running') { this.ready = false; this.advance(); } }
  private advance() {
    this.hold = 0; this.spot = null;
    for (const r of this.rows) if (r.active) { r.active = false; r.passed = true; }
    if (this.stage >= this.stages) { this.state = 'done'; return; }
    this.stage++;
    for (const r of this.rows) if (r.o.stage === this.stage) { r.active = true; r.read = { ...r.gauge(this.sim), done: false }; }
    this.onStage(this.stage);
  }
  outcome(): Outcome {
    const acc = this.rows.map((r) => r.read.accuracy).filter((a): a is number => a !== null);
    return { seconds: this.seconds, litres: this.litres, damage: Math.min(60, this.damage), claims: this.claims, strikes: this.strikes, rollovers: this.rollovers, recoveries: this.recoveries, accuracy: acc.length ? acc.reduce((a, b) => a + b, 0) / acc.length : null };
  }
  dispose() { this.off.forEach((f) => f()); this.off = []; }
}
