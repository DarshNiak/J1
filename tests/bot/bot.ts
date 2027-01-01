/** Headless operator. It touches the simulation only through Controls and reads only public Sim state. */
import { SPEC, TRANSPORT, backhoeFK, loaderFK, type BackhoeJoints, type V3 } from '../../src/spec';
import { TRUCK_BED, type Controls, type PropState, type Sim } from '../../src/contracts';
import { DEG, armPlane, attitude, backhoeIKNear, carryPose, clamp, loaderLow, toLocal, toWorld, wrap, yawOf } from './ik';

export const neutralControls = (): Controls => ({
  seat: 'drive', throttle: 0, brake: 0, steer: 0, direction: 0, gear: 1, autoGear: true, parkBrake: false,
  fourWheelDrive: true, diffLock: false, loaderArm: 0, loaderBucket: 0, swing: 0, boom: 0, dipper: 0, bucket: 0,
  stabL: 0, stabR: 0, rpm: 0, engineOn: true, horn: false, lights: false, beacon: false,
});

/** ok = goal reached. Otherwise `why` says what stopped it and `error` how far off it was (m or rad). */
export interface Result { ok: boolean; why?: string; error: number; time: number }
export interface Carry { tilt: number; clear: number }

/** Spool sign that increases each state angle. Bucket is the odd one: spool + curls IN, which lowers the angle. */
const SIGN = { swing: 1, boom: 1, dipper: 1, bucket: -1 } as const;
type Joint = keyof typeof SIGN;
const JOINTS: Joint[] = ['swing', 'boom', 'dipper', 'bucket'];
const WHEELBASE = SPEC.front.z - SPEC.rear.z;

/** Returns a description of the first impossible value in the public state, or null. */
export function findBadState(sim: Sim): string | null {
  const s = sim.state;
  const nums: [string, number][] = [
    ['pos.x', s.pos.x], ['pos.y', s.pos.y], ['pos.z', s.pos.z], ['speed', s.speed], ['rpm', s.rpm],
    ['quat', s.quat.x + s.quat.y + s.quat.z + s.quat.w], ['vel', s.vel.x + s.vel.y + s.vel.z],
    ['loaderArm', s.loaderArm], ['loaderBucket', s.loaderBucket], ['digForce', s.digForce],
    ['stabL', s.stabL], ['stabR', s.stabR], ['tipRisk', s.tipRisk],
    ['front.volume', s.front.volume], ['rear.volume', s.rear.volume],
    ...JOINTS.map((j): [string, number] => [j, s[j]]),
  ];
  for (const [n, v] of nums) if (!Number.isFinite(v)) return `${n} is ${v}`;
  const q = Math.hypot(s.quat.x, s.quat.y, s.quat.z, s.quat.w);
  if (Math.abs(q - 1) > 0.01) return `quaternion length ${q}`;
  const tol = 3 * DEG;
  for (const j of JOINTS) {
    const r = SPEC.backhoe[j];
    if (s[j] < r.min - tol || s[j] > r.max + tol) return `${j} ${(s[j] / DEG).toFixed(1)} deg is past its stop`;
  }
  if (s.loaderArm < SPEC.loader.arm.min - tol || s.loaderArm > SPEC.loader.arm.max + tol) return 'loaderArm is past its stop';
  if (s.loaderBucket < SPEC.loader.bucket.min - tol || s.loaderBucket > SPEC.loader.bucket.max + tol) return 'loaderBucket is past its stop';
  if (s.front.volume < -1e-6 || s.rear.volume < -1e-6) return 'negative payload';
  if (Math.hypot(s.vel.x, s.vel.y, s.vel.z) > 30) return 'speed over 30 m/s';
  for (const p of sim.props)
    if (!Number.isFinite(p.pos.x + p.pos.y + p.pos.z + p.quat.w + p.loadVolume)) return `prop ${p.def.id} is not finite`;
  return null;
}

export class Bot {
  readonly c = neutralControls();
  time = 0;
  /** Worst tipRisk seen and the first invalid state, for assertions. */
  maxTip = 0; bad: string | null = null;
  constructor(readonly sim: Sim, private readonly opt: { dt?: number; onStep?: () => void } = {}) {}

  step(): void {
    const dt = this.opt.dt ?? 1 / 60;
    this.sim.step(dt, this.c); this.time += dt;
    this.maxTip = Math.max(this.maxTip, this.sim.state.tipRisk);
    if (!this.bad) { const b = findBadState(this.sim); if (b) this.bad = `t=${this.time.toFixed(2)}s: ${b}`; }
    this.opt.onStep?.();
  }
  wait(seconds: number): void { for (const end = this.time + seconds; this.time < end;) this.step(); }
  /** Tick `each` then the sim until `done`, or the time runs out. */
  until(done: () => boolean, timeout: number, each: () => void = () => {}): boolean {
    for (const end = this.time + timeout; this.time < end;) { if (done()) return true; each(); this.step(); }
    return done();
  }
  release(): void {
    Object.assign(this.c, { throttle: 0, steer: 0, loaderArm: 0, loaderBucket: 0, swing: 0, boom: 0, dipper: 0, bucket: 0, stabL: 0, stabR: 0 });
  }
  joints(): BackhoeJoints { const { swing, boom, dipper, bucket } = this.sim.state; return { swing, boom, dipper, bucket }; }
  tipWorld(): V3 { return toWorld(this.sim.state, backhoeFK(this.joints()).tip); }
  lipWorld(): V3 { return toWorld(this.sim.state, loaderFK(this.sim.state.loaderArm, this.sim.state.loaderBucket).lip); }

  // ---------- hydraulics ----------
  private spool(err: number, tol: number): number {
    return Math.abs(err) <= tol ? 0 : Math.sign(err) * clamp(Math.abs(err) * 6, 0.12, 1);
  }
  /** Drive the joints toward a goal that is re-evaluated each tick. `onStall` may change the goal and return true to go on. */
  private chase(goal: () => BackhoeJoints | null, tol: number, timeout: number, only: Joint[] = JOINTS, onStall?: () => boolean): Result {
    const t0 = this.time, prev = this.joints();
    let err = Infinity, still = 0, why = 'timeout';
    for (const end = t0 + timeout; this.time < end;) {
      const g = goal();
      if (!g) { why = 'unreachable'; break; }
      const now = this.joints();
      err = Math.max(...only.map((j) => Math.abs(g[j] - now[j])));
      if (err <= tol) { this.release(); return { ok: true, error: err, time: this.time - t0 }; }
      for (const j of only) this.c[j] = SIGN[j] * this.spool(g[j] - now[j], tol * 0.7);
      this.step();
      const moved = Math.max(...only.map((j) => Math.abs(this.sim.state[j] - prev[j])));
      for (const j of only) prev[j] = this.sim.state[j];
      const dt = this.opt.dt ?? 1 / 60;
      still = moved < 0.01 * dt ? still + dt : 0;
      if (still > 0.8) { still = 0; if (!onStall?.()) { why = 'stalled'; break; } }
    }
    this.release();
    return { ok: false, why, error: err, time: this.time - t0 };
  }
  moveJoints(g: Partial<BackhoeJoints>, o: { tol?: number; timeout?: number } = {}): Result {
    this.digSeat();
    const only = JOINTS.filter((j) => g[j] !== undefined);
    return this.chase(() => ({ ...this.joints(), ...g }), o.tol ?? 1.5 * DEG, o.timeout ?? 15, only);
  }
  /** Put the tooth tip at a WORLD point with a bucket attitude (see ik.attitude). */
  reach(p: V3, att: number, o: { tol?: number; timeout?: number; slack?: number; onStall?: () => boolean } = {}): Result {
    this.digSeat();
    return this.chase(() => backhoeIKNear(toLocal(this.sim.state, p), att, o.slack), o.tol ?? 1.5 * DEG, o.timeout ?? 12, JOINTS, o.onStall);
  }
  moveLoader(arm: number, bucket: number, o: { tol?: number; timeout?: number } = {}): Result {
    const t0 = this.time, tol = o.tol ?? 1.5 * DEG, s = this.sim.state;
    const err = () => Math.max(Math.abs(arm - s.loaderArm), Math.abs(bucket - s.loaderBucket));
    const ok = this.until(() => err() <= tol, o.timeout ?? 12, () => this.steerLoader(arm, bucket, tol));
    this.release();
    return { ok, why: ok ? undefined : 'timeout', error: err(), time: this.time - t0 };
  }
  private steerLoader(arm: number, bucket: number, tol = 1.5 * DEG): void {
    this.c.loaderArm = this.spool(arm - this.sim.state.loaderArm, tol * 0.7);
    this.c.loaderBucket = this.spool(bucket - this.sim.state.loaderBucket, tol * 0.7);
  }

  // ---------- seats and stabilisers ----------
  digSeat(): void {
    if (this.c.seat === 'dig') return;
    this.stop(); this.release();
    Object.assign(this.c, { seat: 'dig', direction: 0, parkBrake: true, brake: 0, rpm: 0.85 });
    this.until(() => this.sim.state.seat === 'dig', 4);
  }
  /** Lower the pads until they carry most of the rear axle, as an operator does. */
  stabilise(timeout = 12): Result {
    this.digSeat();
    const s = this.sim.state, rear = () => (s.wheels[2]?.load ?? 0) + (s.wheels[3]?.load ?? 0);
    const before = rear(), t0 = this.time;
    const planted = () => (s.stabL > 0.98 && s.stabR > 0.98) || (before > 0 && rear() < before * 0.25);
    const ok = this.until(planted, timeout, () => { this.c.stabL = this.c.stabR = 1; });
    this.release(); this.wait(0.3);
    return { ok, why: ok ? undefined : 'pads never took the weight', error: rear(), time: this.time - t0 };
  }
  /** Tuck the backhoe, raise the pads, lift the loader and return to the driving seat. */
  stow(): Result {
    const t0 = this.time;
    this.digSeat();
    // lift before swinging so the bucket clears the trench wall and any truck
    let r = this.moveJoints({ boom: TRANSPORT.boom });
    if (r.ok) r = this.moveJoints({ swing: 0 });
    if (r.ok) r = this.moveJoints({ boom: TRANSPORT.boom, dipper: TRANSPORT.dipper, bucket: TRANSPORT.bucket });
    const up = this.until(() => this.sim.state.stabL < 0.02 && this.sim.state.stabR < 0.02, 12, () => { this.c.stabL = this.c.stabR = -1; });
    this.release(); this.driveSeat();
    const l = this.moveLoader(TRANSPORT.loaderArm, TRANSPORT.loaderBucket);
    const ok = r.ok && up && l.ok;
    return { ok, why: ok ? undefined : !r.ok ? `backhoe ${r.why}` : !up ? 'pads did not rise' : 'loader did not reach pose', error: r.error, time: this.time - t0 };
  }

  // ---------- digging ----------
  /** One radial cut: teeth enter at world (x,z) and are drawn `length` m toward the machine at `bottom` (world y), then curl and lift. */
  dig(o: { x: number; z: number; bottom: number; length?: number }): Result & { volume: number } {
    this.digSeat();
    const t0 = this.time, s = this.sim.state, v0 = s.rear.volume;
    const length = o.length ?? 1.2, top = this.sim.terrain.heightAt(o.x, o.z);
    const entry = toLocal(s, { x: o.x, y: top, z: o.z });
    const out = Math.hypot(entry.x, entry.z - SPEC.backhoe.kingpost.z);
    const swing = Math.atan2(entry.x, SPEC.backhoe.kingpost.z - entry.z);
    const at = (back: number, y: number): V3 => { const p = toWorld(s, armPlane(swing, out - back, 0)); return { x: p.x, y, z: p.z }; };
    const done = (r: Result, stage: string) => ({ ...r, ok: r.ok, why: r.ok ? undefined : `${stage}: ${r.why}`, time: this.time - t0, volume: s.rear.volume - v0 });

    // clear height first: swing with the bucket up, then lower over the entry
    let r = this.moveJoints({ boom: Math.max(s.boom, 35 * DEG) });
    if (!r.ok && this.unhook()) r = this.moveJoints({ boom: Math.max(s.boom, 35 * DEG) });
    if (r.ok) r = this.moveJoints({ swing });
    // dipper out before the boom comes down, or the teeth plough the ground on the way
    if (r.ok && s.dipper < -95 * DEG) r = this.moveJoints({ dipper: -75 * DEG, bucket: -40 * DEG }, { tol: 5 * DEG });
    if (r.ok) r = this.reach(at(0, top + 0.35), -75 * DEG, { tol: 2.5 * DEG });
    if (!r.ok) return done(r, 'approach');
    // ease off when the soil stalls the arm
    let y = o.bottom, eased = 0;
    const ease = () => { y += 0.07; return ++eased <= 8; };
    const cut = (back: number, att: number) => {
      const t = this.time;
      return this.chase(() => backhoeIKNear(toLocal(s, at(back, y)), att), 3 * DEG, 8, JOINTS, () => this.time - t > 0.5 && ease());
    };
    cut(0, -70 * DEG);                                                   // may legitimately stall short of depth
    for (let i = 1; i <= 4; i++) cut((length * i) / 4, (-75 - 12 * i) * DEG);
    r = this.curlAndLift(top + 0.6);
    return done(r, 'lift');
  }
  private curlAndLift(y: number): Result {
    const s = this.sim.state;
    const level = () => clamp(-Math.PI - s.boom - s.dipper, SPEC.backhoe.bucket.min, SPEC.backhoe.bucket.max);
    this.chase(() => ({ ...this.joints(), bucket: level() }), 3 * DEG, 5, ['bucket', 'boom'], () => false);
    const wristUp = () => toWorld(s, backhoeFK(this.joints()).wrist).y > y;
    const t0 = this.time;
    const ok = this.until(wristUp, 8, () => {
      this.c.boom = 1; this.c.bucket = -this.spool(level() - s.bucket, 2 * DEG);
    });
    this.release(); if (!ok && this.unhook()) return { ok: true, error: 0, time: this.time - t0 };
    return { ok, why: ok ? undefined : 'bucket did not come out', error: 0, time: this.time - t0 };
  }
  /** Teeth caught under a hard lip: open the bucket, push the dipper out a little, lift. The load is lost. */
  unhook(): boolean {
    const s = this.sim.state, b0 = s.boom; this.unhooked++;
    this.until(() => s.boom > b0 + 12 * DEG, 7, () => { this.c.bucket = -1; this.c.dipper = 0.3; this.c.boom = this.c.bucket < 0 && s.bucket > -30 * DEG ? 1 : 0.2; }); this.release();
    return s.boom > b0 + 8 * DEG;
  }
  unhooked = 0;
  /** Swing to a world point and open the bucket. `clear` = world height every part of the bucket must pass over. */
  dump(p: { x: number; z: number; clear: number }): Result & { carry: Carry | null; left: number } {
    this.digSeat();
    const s = this.sim.state, t0 = this.time, q = toLocal(s, { x: p.x, y: p.clear, z: p.z });
    const swing = Math.atan2(q.x, SPEC.backhoe.kingpost.z - q.z), out = Math.hypot(q.x, q.z - SPEC.backhoe.kingpost.z);
    const pose = carryPose(s.swing, q.y + 0.1, out - 0.3);
    const carry = pose && { tilt: pose.tilt, clear: q.y + 0.1 };
    const fail = (why: string, error = 0) => ({ ok: false, why, error, time: this.time - t0, carry, left: s.rear.volume });
    if (Math.abs(swing) > SPEC.backhoe.swing.max) return fail('target is outside the swing arc', Math.abs(swing));
    if (!pose) return fail('no pose clears that height');
    const { boom, dipper, bucket } = pose.joints;
    let r = this.moveJoints({ boom, dipper, bucket }, { tol: 2.5 * DEG });
    if (!r.ok && this.unhook()) r = this.moveJoints({ boom, dipper, bucket }, { tol: 2.5 * DEG });
    if (!r.ok) return fail(`raise: ${r.why}`, r.error);
    r = this.moveJoints({ swing }, { tol: 2 * DEG });
    if (!r.ok) return fail(`swing: ${r.why}`, r.error);
    // put the wrist over the target before opening, or the teeth sweep through the near side of a truck
    const over = carryPose(swing, q.y + 0.1, out - 0.4, 5)!.joints;
    // dipper out while the boom is high, then lower: the other order dips below the rim
    r = this.moveJoints({ dipper: over.dipper, bucket: over.bucket }, { tol: 2.5 * DEG });
    if (r.ok) r = this.moveJoints({ boom: over.boom }, { tol: 2.5 * DEG });
    if (!r.ok) return fail(`extend: ${r.why}`, r.error);
    r = this.moveJoints({ bucket: clamp(-15 * DEG - over.boom - over.dipper, SPEC.backhoe.bucket.min, SPEC.backhoe.bucket.max) }, { timeout: 5, tol: 3 * DEG });
    if (!r.ok) return fail(`open: ${r.why}`, r.error);
    this.wait(1.2);
    const left = s.rear.volume;
    r = this.moveJoints({ bucket: over.bucket }, { tol: 3 * DEG });
    if (r.ok) r = this.moveJoints({ boom }, { tol: 3 * DEG });
    if (r.ok) r = this.moveJoints({ dipper, bucket }, { tol: 3 * DEG });
    return { ok: r.ok && left < 0.02, why: left >= 0.02 ? 'bucket did not empty' : r.why, error: r.error, time: this.time - t0, carry, left };
  }
  /** Dump into the nearest reachable part of a truck bed. `added` = m3 the truck reports gaining. */
  dumpInTruck(truck: PropState): ReturnType<Bot['dump']> & { added: number } {
    const k = this.sim.state, v0 = truck.loadVolume, rim = truck.pos.y + TRUCK_BED.rim;
    const king = toWorld(k, { x: 0, y: 0, z: SPEC.backhoe.kingpost.z });
    let best: V3 | null = null, cost = Infinity;
    for (let z = TRUCK_BED.z[0] + 0.5; z <= TRUCK_BED.z[1] - 0.5; z += 0.25) {
      const w = toWorld(truck, { x: 0, y: TRUCK_BED.rim, z }), l = toLocal(k, w);
      const a = Math.abs(Math.atan2(l.x, SPEC.backhoe.kingpost.z - l.z));
      const c = Math.abs(Math.hypot(w.x - king.x, w.z - king.z) - 3.7) + 0.2 * a + (a > SPEC.backhoe.swing.max - 2 * DEG ? 100 : 0);
      if (c < cost) { cost = c; best = w; }
    }
    const r = this.dump({ x: best!.x, z: best!.z, clear: rim });
    return { ...r, added: truck.loadVolume - v0 };
  }

  // ---------- driving ----------
  driveSeat(): void {
    if (this.c.seat === 'drive') return;
    this.release(); this.c.seat = 'drive';
    this.until(() => this.sim.state.seat === 'drive', 4);
    this.c.parkBrake = false;
  }
  stop(timeout = 8): boolean {
    this.c.throttle = 0; this.c.brake = 1;
    const ok = this.until(() => Math.abs(this.sim.state.speed) < 0.03, timeout);
    return ok;
  }
  pedals(dir: 1 | -1, want: number): void {
    const v = this.sim.state.speed * dir;
    this.c.direction = dir; this.c.parkBrake = false;
    this.c.throttle = clamp((want - v) * 0.9 + 0.08, 0, 1);
    this.c.brake = v > want + 0.5 ? clamp((v - want) * 0.5, 0, 1) : 0;
  }
  /** Pure pursuit from the rear axle, the point that follows the steered arc exactly in both directions. */
  steerAt(ax: number, az: number): void {
    const s = this.sim.state, yaw = yawOf(s.quat), dx = ax - s.pos.x - Math.sin(yaw) * SPEC.rear.z, dz = az - s.pos.z - Math.cos(yaw) * SPEC.rear.z;
    const left = dx * Math.cos(yaw) - dz * Math.sin(yaw), d2 = Math.max(1.5, dx * dx + dz * dz);
    this.c.steer = clamp(Math.atan((2 * left * WHEELBASE) / d2) / SPEC.front.maxSteer, -1, 1);
  }
  /** Steer to a world point. With `yaw`, follow the line through the point so the machine ends up facing that way.
   *  `hold` runs each tick, e.g. to work the loader while moving. */
  driveTo(o: { x: number; z: number; yaw?: number; reverse?: boolean; speed?: number; tol?: number; timeout?: number; hold?: () => void }): Result {
    this.driveSeat();
    const s = this.sim.state, dir = o.reverse ? -1 : 1, t0 = this.time, tol = o.tol ?? 0.35, vmax = o.speed ?? 2.5;
    const remaining = () => {
      const dx = o.x - s.pos.x, dz = o.z - s.pos.z;
      return o.yaw === undefined ? Math.hypot(dx, dz) : (dx * Math.sin(o.yaw) + dz * Math.cos(o.yaw)) * dir;
    };
    if (s.speed * dir < -0.05) this.stop();
    let best = Infinity, bestAt = this.time, why = 'timeout', ok = false;
    for (const end = t0 + (o.timeout ?? 60); this.time < end;) {
      const rem = remaining();
      if (rem <= tol) { ok = true; break; }
      if (rem < best - 0.05) { best = rem; bestAt = this.time; }
      if (this.time - bestAt > 6) { why = rem > best + 0.5 ? 'missed the target' : 'stuck'; break; }
      let ax = o.x, az = o.z;
      if (o.yaw !== undefined) { // look ahead along the line
        const back = Math.max(2.5, Math.abs(s.speed) * 1.3) - rem;
        ax += Math.sin(o.yaw) * dir * back; az += Math.cos(o.yaw) * dir * back;
      }
      this.steerAt(ax, az);
      this.pedals(dir, Math.min(vmax, 0.35 + rem * 0.7));
      o.hold?.(); this.step();
    }
    this.stop(); this.release();
    const yawErr = o.yaw === undefined ? 0 : Math.abs(wrap(yawOf(s.quat) - o.yaw));
    const miss = Math.hypot(o.x - s.pos.x, o.z - s.pos.z);
    if (ok && o.yaw !== undefined && (yawErr > 6 * DEG || miss > tol + 0.5)) { ok = false; why = `parked ${miss.toFixed(2)} m and ${(yawErr / DEG).toFixed(0)} deg off`; }
    return { ok, why: ok ? undefined : why, error: miss, time: this.time - t0 };
  }
  /** Shuttle forward and back on full lock until facing `yaw`. */
  turnTo(yaw: number, o: { leg?: number; timeout?: number; tol?: number } = {}): Result {
    this.driveSeat();
    const s = this.sim.state, t0 = this.time, tol = o.tol ?? 3 * DEG, err = () => wrap(yaw - yawOf(s.quat));
    let dir: 1 | -1 = 1;
    while (Math.abs(err()) > tol && this.time - t0 < (o.timeout ?? 90)) {
      const x = s.pos.x, z = s.pos.z;
      this.until(() => Math.abs(err()) <= tol || Math.hypot(s.pos.x - x, s.pos.z - z) > (o.leg ?? 2.5), 8, () => {
        this.c.steer = clamp(err() * dir * 4, -1, 1); this.pedals(dir, 1.2);
      });
      this.stop(); dir = dir === 1 ? -1 : 1;
    }
    this.release();
    const ok = Math.abs(err()) <= tol + 1 * DEG;
    return { ok, why: ok ? undefined : 'did not reach heading', error: Math.abs(err()), time: this.time - t0 };
  }

  // ---------- loader work ----------
  /** Drive into a heap with the bucket low, crowd, lift to carry height and back out. Start facing the heap. */
  scoop(o: { x: number; z: number; push?: number; /** lip height above the tyres' ground */ edge?: number }): Result & { volume: number } {
    this.driveSeat();
    const s = this.sim.state, t0 = this.time, v0 = s.front.volume, yaw = Math.atan2(o.x - s.pos.x, o.z - s.pos.z);
    const start = { ...s.pos }, pose = loaderLow(o.edge ?? 0.04)!;
    let r = this.moveLoader(pose.arm, pose.bucket);
    const reachZ = loaderFK(pose.arm, pose.bucket).lip.z;
    const along = (d: number) => ({ x: o.x - Math.sin(yaw) * (reachZ - d), z: o.z - Math.cos(yaw) * (reachZ - d) });
    if (r.ok) this.driveTo({ ...along(o.push ?? 0.6), yaw, speed: 1.4, timeout: 20 }); // being stopped by the heap is normal
    this.moveLoader(pose.arm + 8 * DEG, 50 * DEG, { timeout: 5 });
    this.moveLoader(TRANSPORT.loaderArm + 4 * DEG, 62 * DEG, { timeout: 6 });
    r = this.driveTo({ x: start.x, z: start.z, yaw, reverse: true, speed: 1.5 });
    return { ...r, time: this.time - t0, volume: s.front.volume - v0 };
  }
  /** With the loader loaded and the machine square to the truck's side, lift, creep in, tip, back out.
   *  The lip stops over the near half: chassis (1.75 m) plus half a truck (1.25 m) keeps the machine 3 m from the centreline,
   *  and the lip only reaches 2.8 m ahead. */
  loaderDumpInTruck(truck: PropState): Result & { added: number } {
    this.driveSeat();
    const s = this.sim.state, t0 = this.time, v0 = truck.loadVolume, a = SPEC.loader.arm.max - 2 * DEG;
    const c = toWorld(truck, { x: 0, y: 0, z: (TRUCK_BED.z[0] + TRUCK_BED.z[1]) / 2 });
    const from = { ...s.pos }, yaw = Math.atan2(c.x - from.x, c.z - from.z), level = 45 * DEG - a;
    // keep the bucket crowded back while it rises, so nothing rolls out
    let r = this.moveLoader(a, level, { timeout: 15 });
    const gap = 3.25;
    if (r.ok) r = this.driveTo({ x: c.x - Math.sin(yaw) * gap, z: c.z - Math.cos(yaw) * gap, yaw, speed: 0.8, tol: 0.15 });
    if (r.ok) { r = this.moveLoader(a, SPEC.loader.bucket.min + 3 * DEG); this.wait(1.5); }
    this.moveLoader(a, level);
    this.driveTo({ x: from.x, z: from.z, yaw, reverse: true, speed: 1.2 });
    return { ...r, time: this.time - t0, added: truck.loadVolume - v0 };
  }
  get attitude(): number { return attitude(this.joints()); }
}
