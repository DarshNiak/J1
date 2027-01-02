/** Plays real career jobs: real site data, real JobRun scoring, real Sim, and nothing but Controls. */
import type { Marker, PropState, Sim } from '../../src/contracts';
import { PROPS, TRUCK_BED } from '../../src/contracts';
import { SPEC, loaderFK } from '../../src/spec';
import { JobRun, type Row } from '../../src/career/run';
import { originalAt } from '../../src/career/objectives';
import { inShape, markerOf, toLocal as shapeLocal, toWorld as shapeWorld, type JobDef } from '../../src/career/types';
import type { Bus } from '../../src/contracts';
import { Bot, type Result } from './bot';
import { DEG, clamp, loaderLow, toWorld, wrap, yawOf } from './ik';
import { blocksFrom, plan, type Block, type Pose } from './plan';
import { breakArea, hammerAt, entries, forkPose, pickUp, right, rightingStand, setDown, standFor, upright } from './tools';

class JobOver extends Error {}
/** Loose things the machine can push out of its way without harm. */
const NUDGE: string[] = ['log', 'pipe', 'cone', 'barrel'];
const Q = Math.PI / 2, KING = -SPEC.backhoe.kingpost.z;

export class Crew {
  readonly bot: Bot; readonly run: JobRun; readonly log: string[] = [];
  constructor(readonly sim: Sim, bus: Bus, readonly job: JobDef, private limit: number) {
    sim.loadSite(job.site);
    this.run = new JobRun(job, sim, bus, (s) => this.note(`stage ${s}`), true);
    const dt = 1 / 60;
    this.bot = new Bot(sim, { dt, onStep: () => {
      this.run.update(dt);
      // "Sign it off" is there, but keep tidying for the accuracy star for two minutes before pressing it
      if (this.run.ready) { this.readyAt ||= this.run.seconds; if (this.run.seconds - this.readyAt > 120) this.run.signOff(); }
      if (this.run.state !== 'running' || this.run.seconds > this.limit) throw new JobOver();
    } });
  }
  note(s: string) { this.log.push(`${this.run.seconds.toFixed(0)}s ${s}`); }
  private readyAt = 0;
  private check(r: Result, what: string): boolean { if (!r.ok) this.note(`${what}: ${r.why} (${r.error.toFixed(2)})`); return r.ok; }
  get pose(): Pose { return { x: this.sim.state.pos.x, z: this.sim.state.pos.z, yaw: yawOf(this.sim.state.quat) }; }
  private prop(id: string): PropState { return this.sim.props.find((p) => p.def.id === id)!; }
  private marker(id: string): Marker { return markerOf(this.job.site, id); }

  play(): void {
    try {
      this.bot.wait(1.5);
      let idle = 0;
      for (let guard = 0; guard < 200; guard++) {
        const r = this.run.rows.find((q) => q.active && (!q.read.done || (this.run.ready && q.o.kind === 'level')));
        if (!r) { this.bot.wait(0.5); continue; }
        const t = this.run.seconds, p = r.read.progress;
        this.objective(r);
        idle = this.run.seconds - t < 1 || r.read.progress <= p ? idle + 1 : 0;
        if (idle >= 4) { this.note(`no progress on "${r.o.text}"`); return; }
      }
      this.note('gave up');
    } catch (e) { if (!(e instanceof JobOver)) throw e; }
    finally { this.run.dispose(); }
  }
  private objective(r: Row): void {
    const o = r.o, b = this.bot;
    switch (o.kind) {
      case 'drive': { const s = this.marker(o.marker).shape; this.goto({ x: s.x, z: s.z, yaw: Math.atan2(s.x - this.pose.x, s.z - this.pose.z) }, 1.2); return; }
      case 'park': { const s = this.marker(o.marker).shape; this.goto({ x: s.x, z: s.z, yaw: o.yaw ?? (s.type === 'rect' ? s.yaw ?? 0 : 0) }); b.wait(1.5); return; }
      case 'pose':
        if (o.pose === 'seatDig') b.digSeat(); else if (o.pose === 'seatDrive') b.driveSeat(); else if (o.pose === 'stabsDown') this.check(b.stabilise(), 'legs'); else this.check(b.stow(), 'stow');
        b.wait(1); return;
      case 'break': this.swap('rear', 'breaker'); this.breakUp(r); return;
      case 'trench': case 'pit': this.swap('rear', 'bucket'); this.excavate(r); return;
      case 'load': this.swap('front', 'bucket'); this.loadTruck(r); return;
      case 'place': if (this.sim.tuning?.frontTool === 'forks') this.carryAll(r); else this.pushAll(r); return;
      case 'level': case 'heap': this.swap('front', 'bucket'); this.earthmove(r); return;
      default: throw new Error(`no strategy for ${o.kind}`);
    }
  }

  /** What the pause menu does: stand still, then change what is pinned on one end. */
  private swap(end: 'rear' | 'front', tool: 'bucket' | 'breaker' | 'forks'): void {
    const k = end === 'rear' ? 'rearTool' : 'frontTool'; if ((this.sim.tuning?.[k] ?? 'bucket') === tool) return;
    this.bot.stop(); if (end === 'rear') this.bot.stow(); this.sim.setTuning({ [k]: tool }); this.bot.wait(0.5); this.note(`fitted the ${tool}`);
  }

  // ---------- getting about ----------
  /** Plan round the props and follow the legs. */
  private beached = 0;
  goto(to: Pose, tol = 0.35, o: { avoid?: Block[]; skip?: string[]; speed?: number } = {}): boolean {
    const b = this.bot, s = this.sim.state;
    if (b.c.seat === 'dig' || s.stabL > 0.05 || s.stabR > 0.05) this.check(b.stow(), 'stow');
    for (let attempt = 0; attempt < 3; attempt++) {
      const p = this.pose;
      if (Math.hypot(p.x - to.x, p.z - to.z) < tol && Math.abs(wrap(p.yaw - to.yaw)) < (tol > 1 ? 9 : 5 * DEG)) return true;
      let legs = plan(p, to, [...blocksFrom(this.sim.props, o.skip), ...(o.avoid ?? [])]);
      if (!legs) { // a driver would rather nudge a loose log aside than give up
        const light = this.sim.props.filter((q) => NUDGE.includes(q.def.kind)).map((q) => q.def.id);
        legs = light.length ? plan(p, to, [...blocksFrom(this.sim.props, [...(o.skip ?? []), ...light]), ...(o.avoid ?? [])]) : null;
        if (legs) this.note(`nudging past loose things to ${to.x.toFixed(1)},${to.z.toFixed(1)}`);
      }
      if (!legs) { this.note(`no route from ${p.x.toFixed(1)},${p.z.toFixed(1)} to ${to.x.toFixed(1)},${to.z.toFixed(1)}`); return false; }
      for (const leg of legs) {
        const end = leg.pts[leg.pts.length - 1]; let i = 0, best = this.bot.time;
        const axle = () => { const q = this.pose; return { x: q.x + Math.sin(q.yaw) * SPEC.rear.z, z: q.z + Math.cos(q.yaw) * SPEC.rear.z }; };
        if (Math.sign(s.speed) === -leg.dir && Math.abs(s.speed) > 0.05) b.stop();
        const arrived = () => { const a = axle(); return ((end.x - a.x) * Math.sin(end.yaw) + (end.z - a.z) * Math.cos(end.yaw)) * leg.dir < 0.12 && i >= leg.pts.length - 2; };
        b.until(() => arrived() || b.time - best > 6, 60, () => {
          const a = axle(), look = 1.7;
          while (i < leg.pts.length - 1 && Math.hypot(leg.pts[i].x - a.x, leg.pts[i].z - a.z) < look) { i++; best = b.time; }
          const q = leg.pts[i], over = i === leg.pts.length - 1 ? look : 0;
          b.steerAt(q.x + Math.sin(end.yaw) * leg.dir * over, q.z + Math.cos(end.yaw) * leg.dir * over);
          const left = (leg.pts.length - 1 - i) * 0.7 + Math.hypot(q.x - a.x, q.z - a.z);
          b.pedals(leg.dir, Math.min(o.speed ?? 2.4, 0.35 + left * 0.6));
        });
        b.stop(); b.release();
      }
    }
    const p = this.pose, d = Math.hypot(p.x - to.x, p.z - to.z), ok = d < Math.max(tol, 0.7);
    if (!ok) this.note(`stopped ${d.toFixed(1)} m from ${to.x.toFixed(1)},${to.z.toFixed(1)}`);
    if (!ok && d > 1 && ++this.beached % 2 === 0) { this.run.recover(); this.bot.wait(2); this.note('called the recovery truck'); }
    return ok;
  }
  /** Get exactly onto a line by running at it from `run` metres away. */
  lineUp(x: number, z: number, yaw: number, reverse: boolean, run = 3.5, o: { avoid?: Block[]; skip?: string[] } = {}): boolean {
    const k = reverse ? 1 : -1, r = this.goto({ x: x + Math.sin(yaw) * run * k, z: z + Math.cos(yaw) * run * k, yaw }, 0.35, o);
    return this.check(this.bot.driveTo({ x, z, yaw, reverse, speed: 1.2, tol: 0.12 }), 'line up') && r;
  }

  // ---------- backhoe ----------
  /** Dig a trench or pit: farthest unfinished ground first, moving the machine when it is out of reach. */
  private excavate(r: Row): void {
    const o = r.o; if (o.kind !== 'trench' && o.kind !== 'pit') return;
    const s = this.marker(o.marker).shape, t = this.sim.terrain, hx = s.type === 'rect' ? s.hx : s.r, hz = s.type === 'rect' ? s.hz : s.r, yaw = s.type === 'rect' ? s.yaw ?? 0 : 0;
    const lanes = o.kind === 'trench' ? [0] : Array.from({ length: Math.max(1, Math.round((hx * 2) / 0.5)) }, (_, i, a = Math.max(1, Math.round((hx * 2) / 0.5))) => -hx + 0.3 + (i * (2 * hx - 0.6)) / Math.max(1, a - 1));
    const want = o.depth + 0.02, N = Math.ceil((hz * 2) / 0.1);
    // along: station distance behind the machine, measured from the marker centre; the machine faces marker yaw
    const station = (i: number) => -hz + ((i + 0.5) / N) * 2 * hz;
    const short = (u: number, v: number) => { const w = shapeWorld(s, u, v); return want - (originalAt(t, w.x, w.z) - t.heightAt(w.x, w.z)); };
    const fails = new Map<string, number>();
    let side = 1, last = -1, lost = 0;
    for (let pass = 0; pass < 90 && r.active && !r.read.done; pass++) {
      // farthest short station over all lanes; lanes worked in the order of most left
      let pick: { u: number; v: number; len: number } | null = null, most = 0;
      for (const u of lanes) {
        let sum = 0, first = -1, lastI = -1;
        for (let i = 0; i < N; i++) { const d = short(u, station(i)); if (d > 0.05) { sum += d; if (first < 0) first = i; if (i - Math.max(first, lastI) < 4) lastI = i; } }
        if (first < 0 || (fails.get(`${u}`) ?? 0) > 3) continue;
        if (sum > most) { most = sum; pick = { u, v: station(first) - 0.25, len: ((lastI - first + 1) / N) * 2 * hz + 0.5 }; }
      }
      if (!pick) { if (fails.size) { fails.clear(); this.note('lanes stuck, trying again'); } else { this.bot.wait(0.5); } continue; }
      // place the kingpost so the far end is at a comfortable reach
      const here = this.pose, c = { x: here.x - Math.sin(here.yaw) * KING, z: here.z - Math.cos(here.yaw) * KING };
      const far = shapeWorld(s, pick.u, pick.v), dist = Math.hypot(far.x - c.x, far.z - c.z), axis = shapeWorld(s, 0, pick.v);
      const offLine = Math.abs((here.x - axis.x) * Math.cos(yaw) - (here.z - axis.z) * Math.sin(yaw)), offYaw = Math.abs(wrap(here.yaw - yaw));
      const MAXR = 4.5, MINR = 2.6;
      if (dist > MAXR + 0.2 || dist < MINR || offLine > 0.25 || offYaw > 7 * DEG) {
        const span = Math.min(pick.len, MAXR - MINR), back = Math.min(MAXR, MINR + span + 0.25) + KING;
        const px = axis.x + Math.sin(yaw) * back, pz = axis.z + Math.cos(yaw) * back;
        this.note(`set up at ${px.toFixed(1)},${pz.toFixed(1)}`);
        this.bot.stow();
        // whole trench stays between the wheels while lining up
        const fwd = ((px - here.x) * Math.sin(yaw) + (pz - here.z) * Math.cos(yaw));
        if (offLine < 0.25 && offYaw < 6 * DEG) this.check(this.bot.driveTo({ x: px, z: pz, yaw, reverse: fwd < 0, speed: 1.2, tol: 0.15 }), 'shift');
        else this.lineUp(px, pz, yaw, true, 4);
        const q = this.pose;
        if (Math.hypot(q.x - px, q.z - pz) > 0.8) { this.note('could not set up there'); if (++last > 6) { this.note('no way to reach the dig'); this.bot.wait(30); } }
      }
      if (this.sim.state.stabL < 0.3) this.check(this.bot.stabilise(), 'legs');
      const top = t.heightAt(far.x, far.z), base = originalAt(t, far.x, far.z) - want, before = r.read.progress;
      const len = clamp(Math.min(pick.len, dist - 2.2), 0.45, 1.5);
      const d = this.bot.dig({ x: far.x, z: far.z, bottom: Math.max(base - 0.04, top - 0.4), length: len });
      if (!d.ok) this.note(`dig ${d.why}`);
      if (!d.ok && /unreachable|stalled|timeout/.test(d.why ?? '') && ++lost > 3) { lost = 0; this.note('sitting badly, setting up again'); this.bot.stow(); const g = this.pose; this.bot.driveTo({ x: g.x + Math.sin(g.yaw) * 5, z: g.z + Math.cos(g.yaw) * 5, speed: 1.2, timeout: 12 }); continue; }
      if (this.sim.state.rear.volume > 0.015) {
        const p = this.pose, k = { x: p.x - Math.sin(p.yaw) * KING, z: p.z - Math.cos(p.yaw) * KING };
        // spoil goes to the side with nothing in the way
        const spot = [side, -side].flatMap((sd) => [62, 72, 50, 80].map((a) => { const g = p.yaw + Math.PI - sd * a * DEG; return { sd, x: k.x + Math.sin(g) * 3.8, z: k.z + Math.cos(g) * 3.8 }; }))
          .find((q) => blocksFrom(this.sim.props).every((w) => Math.hypot(w.x - q.x, w.z - q.z) > Math.hypot(w.hx, w.hz) + 0.9));
        if (!spot) { this.note('nowhere to put spoil'); return; }
        side = spot.sd;
        const u = this.bot.dump({ x: spot.x, z: spot.z, clear: t.heightAt(spot.x, spot.z) + 1.25 }); // opening swings the teeth 0.95 m below the wrist
        if (!u.ok) this.note(`dump ${u.why}`);
      }
      if (r.read.progress <= before + 0.002) fails.set(`${pick.u}`, (fails.get(`${pick.u}`) ?? 0) + 1); else fails.delete(`${pick.u}`);
    }
  }

  // ---------- loader ----------
  private low(edge = 0.05) { const p = loaderLow(edge)!; this.check(this.bot.moveLoader(p.arm, p.bucket), 'bucket down'); return loaderFK(p.arm, p.bucket).lip.z; }
  /** Fill the bucket at a heap inside a disc, coming in along `yaw`. Returns m3 held. */
  private scoop(heap: { x: number; z: number; r: number }, yaw: number, o: { skip?: string[]; edge?: number; above?: number } = {}): number {
    const t = this.sim.terrain, sx = Math.sin(yaw), cz = Math.cos(yaw), above = o.above ?? 0;
    // the 2 m wide strip with most in it, and where it starts
    let best = { u: 0, v: 0, sum: -1 };
    for (let u = -heap.r; u <= heap.r + 1e-6; u += 0.4) {
      let sum = 0, start = NaN;
      for (let v = -heap.r - 1; v <= heap.r + 1; v += 0.25) {
        let h = 0; for (const w of [-0.8, -0.4, 0, 0.4, 0.8]) { const x = heap.x + cz * (u + w) + sx * v, z = heap.z - sx * (u + w) + cz * v; h += Math.max(0, t.heightAt(x, z) - (above + (originalAt(t, x, z) > 0.4 ? 0 : 0))) / 5; }
        if (h > 0.1) { sum += h; if (Number.isNaN(start)) start = v; }
      }
      sum -= Math.abs(u) * 0.15;
      if (sum > best.sum && !Number.isNaN(start)) best = { u, v: start, sum };
    }
    if (best.sum < 0) { this.note('heap is gone'); return 0; }
    const ex = heap.x + cz * best.u + sx * best.v, ez = heap.z - sx * best.u + cz * best.v, lipZ = loaderFK(loaderLow(0.05)!.arm, loaderLow(0.05)!.bucket).lip.z;
    const at = (d: number) => ({ x: ex - sx * (lipZ + d), z: ez - cz * (lipZ + d) });
    const stand = at(1);
    if (!this.goto({ ...stand, yaw }, 0.35, { skip: [...(o.skip ?? []), ...this.sim.props.filter((p) => p.def.kind === 'cone').map((p) => p.def.id)] })) return 0;
    this.low(o.edge ?? 0.04);
    const s = this.sim.state, b = this.bot, go = at(-2.6);
    // push until full, stalled, or through the heap
    let slow = 0;
    b.until(() => s.front.fill > 0.85 || slow > 1.1 || ((go.x - s.pos.x) * sx + (go.z - s.pos.z) * cz) < 0.1, 14, () => {
      b.steerAt(s.pos.x + sx * 4 - (s.pos.x - go.x) * cz * cz * 0.6, s.pos.z + cz * 4 - (s.pos.z - go.z) * sx * sx * 0.6);
      b.pedals(1, 1.3); b.c.throttle = Math.max(b.c.throttle, 0.55); slow = Math.abs(s.speed) < 0.1 ? slow + 1 / 60 : 0;
    });
    // crowd while still pushing
    const arm = s.loaderArm;
    b.until(() => s.loaderBucket + s.loaderArm > 32 * DEG, 4, () => { b.c.loaderBucket = 1; b.c.loaderArm = s.loaderArm < arm + 12 * DEG ? 0.5 : 0; b.c.throttle = 0.35; });
    b.stop(); b.release(); b.moveLoader(-22 * DEG, 62 * DEG, { timeout: 6 });
    b.driveTo({ ...at(1.2), yaw, reverse: true, speed: 1.6, tol: 0.4, timeout: 15 });
    return s.front.volume;
  }
  private heapOf(): { x: number; z: number; r: number }[] {
    return this.job.site.ground.flatMap((g) => (g.type === 'pile' && g.shape.type === 'circle' ? [{ x: g.shape.x, z: g.shape.z, r: g.shape.r }] : []));
  }
  private loadTruck(r: Row): void {
    const o = r.o; if (o.kind !== 'load') return;
    const truck = this.prop(o.prop), ty = yawOf(truck.quat), heap = this.heapOf()[0];
    const mid = (TRUCK_BED.z[0] + TRUCK_BED.z[1]) / 2;
    const bed = (dz: number) => toWorld(truck, { x: 0, y: 0, z: mid + dz });
    const c = bed(0), side = Math.sign((heap.x - c.x) * Math.cos(ty) - (heap.z - c.z) * Math.sin(ty)) || 1, yaw = ty - side * Q; // face the bed from the heap's side
    for (let n = 0; n < 12 && r.active && !r.read.done; n++) {
      const sc = this.job.id === 'slip' ? Q : yawToHeap(c, heap);
      const got = this.scoop(heap, sc);
      if (got < 0.15) { this.note(`thin scoop ${got.toFixed(2)}`); if (got < 0.02) { this.bot.moveLoader(-22 * DEG, 50 * DEG); if (n > 8) return; continue; } }
      const p = bed([0, 1, -1][n % 3]), before = r.read.text;
      const at = (d: number) => ({ x: p.x - Math.sin(yaw) * d, z: p.z - Math.cos(yaw) * d });
      if (!this.goto({ ...at(6), yaw })) continue;
      const a = SPEC.loader.arm.max - 2 * DEG;
      this.check(this.bot.moveLoader(a, 42 * DEG - a, { timeout: 15 }), 'lift');
      this.check(this.bot.driveTo({ ...at(3.25), yaw, speed: 0.8, tol: 0.12 }), 'creep in');
      this.bot.moveLoader(a, SPEC.loader.bucket.min + 2 * DEG); this.bot.wait(1);
      this.bot.moveLoader(a, 20 * DEG - a, { timeout: 4 });
      this.bot.driveTo({ ...at(5.5), yaw, reverse: true, speed: 1.3 });
      this.bot.moveLoader(-22 * DEG, 50 * DEG, { timeout: 8 });
      this.note(`load ${n + 1}: ${got.toFixed(2)} m3, ${before} to ${r.read.text}`);
    }
  }
  /** Push loose props into a marker with the bucket low. */
  private pushAll(r: Row): void {
    const o = r.o; if (o.kind !== 'place') return;
    const s = this.marker(o.marker).shape, tried = new Map<string, number>(), hx = s.type === 'rect' ? s.hx : s.r, hz = s.type === 'rect' ? s.hz : s.r;
    for (let n = 0, stuck = 0; n < 16 && stuck < 3 && r.active && !r.read.done; n++) {
      const loc = (p: PropState) => shapeLocal(s, p.pos.x, p.pos.z);
      const out = o.props.map((id) => this.prop(id)).filter((p) => Math.abs(loc(p).u) > hx - 0.3 || Math.abs(loc(p).v) > hz - 0.3 || o.below !== undefined)
        .sort((a, b) => (tried.get(a.def.id) ?? 0) - (tried.get(b.def.id) ?? 0) || Math.hypot(a.pos.x - s.x, a.pos.z - s.z) - Math.hypot(b.pos.x - s.x, b.pos.z - s.z));
      const p = out[0]; if (!p) return;
      tried.set(p.def.id, (tried.get(p.def.id) ?? 0) + 1);
      // straight at the marker's nearest face, along the marker's own axis when that works
      const deep = o.below !== undefined, q0 = loc(p), aim = deep ? shapeWorld(s, 0, q0.v) : shapeWorld(s, clamp(q0.u, -hx + 1.3, hx - 1.3), 0);
      const yaw = Math.atan2(aim.x - p.pos.x, aim.z - p.pos.z), sx = Math.sin(yaw), cz = Math.cos(yaw), size = PROPS[p.def.kind].half[2];
      const lip = loaderFK(loaderLow(0.1)!.arm, loaderLow(0.1)!.bucket).lip.z, back = (d: number) => ({ x: p.pos.x - sx * (lip + size + d), z: p.pos.z - cz * (lip + size + d) });
      const from = { ...p.pos };
      if (!this.goto({ ...back(1.1), yaw })) { this.note(`cannot get behind ${p.def.id}`); stuck++; this.bot.wait(8); continue; }
      // a pipe rolls into an open bucket, so push it with the bucket tipped down like a blade
      if (deep) { const arm = Math.asin((0.25 + Math.sin(50 * DEG) * SPEC.loader.depth - SPEC.loader.pivot.y) / SPEC.loader.armLength); this.bot.moveLoader(arm, -50 * DEG - arm); } else this.low(0.1);
      const st = this.sim.state, b = this.bot; let still = 0;
      const into = () => (deep ? r.read.done : (aim.x - p.pos.x) * sx + (aim.z - p.pos.z) * cz < hz - 0.9);
      const past = () => (deep && (p.pos.x - aim.x) * sx + (p.pos.z - aim.z) * cz > 1.2) || (p.pos.x - st.pos.x) * sx + (p.pos.z - st.pos.z) * cz < lip - 0.6;
      const lx = p.pos.x, lz = p.pos.z;
      b.until(() => into() || still > 3 || past(), 45, () => {
        const e = (st.pos.x - lx) * cz - (st.pos.z - lz) * sx, ahead = ((st.pos.x - lx) * sx + (st.pos.z - lz) * cz) + 3.5;
        b.steerAt(lx + sx * ahead - cz * e * 0.3, lz + cz * ahead + sx * e * 0.3);
        b.pedals(1, deep ? 0.5 : 1.1); if (!deep) b.c.throttle = Math.max(b.c.throttle, 0.35); still = Math.abs(st.speed) < 0.05 ? still + 1 / 60 : 0;
      });
      b.stop(); b.release();
      this.note(`${p.def.id} ${from.x.toFixed(1)},${from.z.toFixed(1)} to ${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)} ${into() ? 'in' : past() ? 'slid past' : 'stuck'}`);
      const q = this.pose; b.driveTo({ x: q.x - sx * 2.5, z: q.z - cz * 2.5, yaw: q.yaw, reverse: true, speed: 1.6, timeout: 12 });
      b.moveLoader(-22 * DEG, 50 * DEG);
    }
  }
  /** Clearing, heaping and levelling with the loader, from the shape of the work rather than the name of the job. */
  private earthmove(r: Row): void {
    const o = r.o, b = this.bot; if (o.kind !== 'level' && o.kind !== 'heap') return;
    const heaps = this.heapOf(), m = this.marker(o.marker).shape;
    if (o.kind === 'level' && o.side === 'both') { this.regrade(r); return; }
    if (o.kind === 'level' && o.side === 'above') { // backfill from the nearest heap
      const got = this.scoop(heaps[0], Q); if (got < 0.1) return;
      const w = shapeWorld(m, 0, [-0.9, 0.9, 0][(this.run.seconds | 0) % 3]); this.tipAt(w.x, w.z, Q, 0.9); this.note(`backfill ${r.read.text}`); return;
    }
    // something to clear away: the soil comes from the ground to be cleared, and goes to the tip, or to one side
    const from = this.run.rows.map((q) => q.o).find((q) => q.kind === 'level' && q.side === 'below'), src = from && from.kind === 'level' ? this.marker(from.marker).shape : null;
    if (!src) { this.shovel(r); return; }
    const near = heaps.length ? heaps.reduce((a, h) => (Math.hypot(h.x - src.x, h.z - src.z) < Math.hypot(a.x - src.x, a.z - src.z) ? h : a)) : { ...src, r: 2.4 }, heap = { x: near.x, z: near.z, r: near.r + 0.2 }, yaw = this.openWay(heap);
    const got = this.scoop(heap, yaw); if (got < 0.03) { this.skim(heap, yaw, 2); return; }
    const tip = this.job.site.markers.find((q) => q.kind === 'dump' && this.run.rows.some((w) => w.o.kind === 'heap' && w.o.marker === q.id));
    const n = this.loads++; if (tip) { const q = shapeWorld(tip.shape, 0, [0, 1, -1][n % 3]); this.tipAt(q.x, q.z, Math.atan2(q.x - this.pose.x, q.z - this.pose.z), 0.9); }
    else { const side = shapeWorld({ type: 'rect', x: heap.x, z: heap.z, hx: 1, hz: 1, yaw }, this.job.id === 'slip' ? -2.1 : 5.5, this.job.id === 'slip' ? -10 : -2 - (n % 3)); this.tipAt(side.x, side.z, Math.atan2(side.x - this.pose.x, side.z - this.pose.z), 0.9); }
    this.note(`took ${got.toFixed(2)}, ${r.read.text}`);
  }
  private loads = 0;
  /** Heading to come at a heap on, of the four square to the site, with the shortest way round. */
  private openWay(heap: { x: number; z: number; r: number }): number {
    const p = this.pose; let best = 0, cost = Infinity;
    for (const k of [0, 1, 2, 3]) { const yaw = k * Q, d = heap.r + 4.5, at = { x: heap.x - Math.sin(yaw) * d, z: heap.z - Math.cos(yaw) * d, yaw }; if (!plan(at, { ...at, x: at.x - Math.sin(yaw), z: at.z - Math.cos(yaw) }, blocksFrom(this.sim.props), 2000)) continue; const c = Math.hypot(at.x - p.x, at.z - p.z) + 3 * Math.abs(wrap(yaw - p.yaw)); if (c < cost) { cost = c; best = yaw; } }
    return wrap(best);
  }
  /** Take a thin layer of rubble off the ground and tip it in the marker. */
  private shovel(r: Row): void {
    const o = r.o, src = this.run.rows.map((q) => q.o).find((q) => q.kind === 'break'); if (o.kind !== 'heap' || !src || src.kind !== 'break') throw new Error(`no earthmoving plan for ${this.job.id}`);
    const b = this.bot, s = this.marker(src.marker).shape, tip = this.marker(o.marker).shape, n = this.loads++, yaw = Math.round(Math.atan2(tip.x - s.x, tip.z - s.z) / Q) * Q, sx = Math.sin(yaw), cz = Math.cos(yaw), u = [0, 0.5, -0.5][n % 3], flat = loaderLow(0)!, lip = loaderFK(flat.arm, flat.bucket).lip.z;
    const at = (v: number) => ({ x: s.x + cz * u + sx * (v - lip), z: s.z - sx * u + cz * (v - lip) });
    if (!this.goto({ ...at(-2.8), yaw })) return; const press = [0.5, 1.2, 0][n % 3]; b.moveLoader(flat.arm - press * DEG, flat.bucket - 2 * press * DEG, { timeout: 4 });
    b.driveTo({ ...at(1.8), yaw, speed: 1, timeout: 14, hold: () => { b.c.throttle = Math.max(b.c.throttle, 0.4); } });
    b.until(() => this.sim.state.loaderArm + this.sim.state.loaderBucket > 32 * DEG, 4, () => { b.c.loaderBucket = 1; }); b.moveLoader(-22 * DEG, 60 * DEG);
    const got = this.sim.state.front.volume; b.driveTo({ ...at(-3.2), yaw, reverse: true, speed: 1.3, timeout: 20 }); this.note(`shovelled ${got.toFixed(2)}, ${r.read.text}`);
    if (got > 0.04) { const q = shapeWorld(tip, 0, [0, 0.8, -0.8][n % 3]); this.tipAt(q.x, q.z, yaw, 0.8); }
  }

  // ---------- breaker and forks ----------
  private breakUp(r: Row): void {
    const o = r.o, b = this.bot; if (o.kind !== 'break') return;
    const s = this.marker(o.marker).shape, hx = s.type === 'rect' ? s.hx : s.r, hz = s.type === 'rect' ? s.hz : s.r, t = this.sim.terrain, pts: { x: number; z: number; y: number }[] = [], D = 0.4;
    const nu = Math.ceil((2 * hx) / D), nv = Math.ceil((2 * hz) / D); for (let a = 0; a < nu; a++) for (let c = 0; c < nv; c++) { const w = shapeWorld(s, -hx + ((a + 0.5) / nu) * 2 * hx, -hz + ((c + 0.5) / nv) * 2 * hz); pts.push({ ...w, y: originalAt(t, w.x, w.z) }); }
    const axis = s.type === 'rect' ? s.yaw ?? 0 : 0, far = KING + 3.4, here = this.pose;
    for (const yaw of [axis, axis + Math.PI, axis + Q, axis - Q].sort((p, q) => Math.abs(wrap(p - here.yaw)) - Math.abs(wrap(q - here.yaw)))) {
      const at = { x: s.x + Math.sin(yaw) * far, z: s.z + Math.cos(yaw) * far }; if (Math.hypot(here.x - at.x, here.z - at.z) > 0.6 || Math.abs(wrap(here.yaw - yaw)) > 8 * DEG) { this.bot.stow(); if (!this.lineUp(at.x, at.z, yaw, true, 4)) continue; }
      if (this.sim.state.stabL < 0.3) this.check(b.stabilise(), 'legs'); b.c.rpm = 1;
      const k = breakArea(b, pts, o.depth, { done: () => r.read.done || !r.active, timeout: 300 }); this.note(`broke in ${k.time.toFixed(0)} s, ${k.spots} spots: ${r.read.text}`);
      // then the marks the game shows on whatever is still whole, as a player would
      for (let n = 0; n < 60 && r.active && !r.read.done; n++) { const q = r.read.short?.[0]; if (!q) { breakArea(b, pts, o.depth + 0.03, { done: () => r.read.done || !r.active, timeout: 60 }); continue; } const y = originalAt(t, q.x, q.z); hammerAt(b, { x: q.x, z: q.z }, y - o.depth - 0.03, { timeout: 8 }); if (n % 8 === 7) this.note(`marks: ${r.read.short?.length ?? 0} left, ${r.read.text}`); }
      b.moveJoints({ boom: 30 * DEG }); this.note(`breaking done: ${r.read.text}`); return;
    }
    this.note('nowhere to stand for the breaker');
  }
  private carryAll(r: Row): void {
    const o = r.o, b = this.bot; if (o.kind !== 'place') return; const s = this.marker(o.marker).shape, hx = s.type === 'rect' ? s.hx : s.r, hz = s.type === 'rect' ? s.hz : s.r;
    for (let n = 0, bad = 0; n < 12 && bad < 4 && r.active && !r.read.done; n++) {
      const all = o.props.map((id) => this.prop(id)), inside = all.filter((p) => inShape(s, p.pos.x, p.pos.z)), p = all.filter((q) => !inside.includes(q)).sort((a, c) => Math.hypot(a.pos.x - this.pose.x, a.pos.z - this.pose.z) - Math.hypot(c.pos.x - this.pose.x, c.pos.z - this.pose.z))[bad % Math.max(1, all.length - inside.length)]; if (!p) { b.wait(1); return; }
      const cyl = PROPS[p.def.kind].shape === 'cyl', high = forkPose(0.5); b.moveLoader(high.arm, high.bucket);
      if (!cyl && upright(p) < -0.7) { this.note(`${p.def.id} is upside down, pushing it`); const was = p.pos.x + p.pos.z; this.pushAll(r); if (Math.abs(p.pos.x + p.pos.z - was) < 0.3) bad++; continue; }
      if (!cyl && upright(p) < 0.7) { const at = rightingStand(p); if (!at || !this.goto(at)) { this.note(`cannot get to the top side of ${p.def.id}`); bad++; continue; } if (!this.check(right(b, p), `stand ${p.def.id} up`)) { bad++; continue; } }
      // in
      const ways = entries(p).map((yaw) => ({ yaw, at: standFor(p, yaw, 2.2) })).sort((a, c) => Math.hypot(a.at.x - this.pose.x, a.at.z - this.pose.z) + 2 * Math.abs(wrap(a.yaw - this.pose.yaw)) - Math.hypot(c.at.x - this.pose.x, c.at.z - this.pose.z) - 2 * Math.abs(wrap(c.yaw - this.pose.yaw)));
      const w = ways.slice(bad % ways.length).find((q) => this.goto(q.at, 0.3)); if (!w) { this.note(`no way to ${p.def.id}`); bad++; continue; }
      const u = pickUp(b, p, w.yaw); if (!u.ok) { this.note(`${p.def.id}: ${u.why}`); const q = this.pose; b.driveTo({ x: q.x - Math.sin(q.yaw) * 2.5, z: q.z - Math.cos(q.yaw) * 2.5, yaw: q.yaw, reverse: true, speed: 1, timeout: 12 }); bad++; continue; }
      const q = this.pose; b.driveTo({ x: q.x - Math.sin(q.yaw) * 2.5, z: q.z - Math.cos(q.yaw) * 2.5, yaw: q.yaw, reverse: true, speed: 1.2, timeout: 12 });
      // and down in a free corner of the marker
      const off = Math.hypot(p.pos.x - this.pose.x, p.pos.z - this.pose.z), size = cyl ? 1.5 : 0.8, spots: { x: number; z: number; yaw: number; c: number }[] = [];
      for (let a = -hx + 0.8; a <= hx - 0.7; a += 0.5) for (let c = -hz + 0.8; c <= hz - 0.7; c += 0.5) { const g = shapeWorld(s, a, c); if (this.sim.props.some((z) => z !== p && Math.hypot(z.pos.x - g.x, z.pos.z - g.z) < size + 0.8)) continue; for (const k of [0, 1, 2, 3]) { const yaw = wrap((s.type === 'rect' ? s.yaw ?? 0 : 0) + k * Q); spots.push({ ...g, yaw, c: Math.hypot(g.x - Math.sin(yaw) * 6 - this.pose.x, g.z - Math.cos(yaw) * 6 - this.pose.z) + 2 * Math.abs(wrap(yaw - this.pose.yaw)) - 1.5 * ((g.x - s.x) * Math.sin(yaw) + (g.z - s.z) * Math.cos(yaw)) }); } }
      let down = false; for (const g of spots.sort((a, c) => a.c - c.c).slice(0, 12)) {
        const back = (d: number) => ({ x: g.x - Math.sin(g.yaw) * (off + d), z: g.z - Math.cos(g.yaw) * (off + d), yaw: g.yaw }), wide = cyl ? blocksFrom(this.sim.props, [p.def.id]).map((k) => ({ ...k, hx: k.hx + 0.5, hz: k.hz + 0.5 })) : [];
        if (!this.goto(back(1.5), 0.35, { skip: [p.def.id], avoid: wide, speed: 1.8 })) continue; if (!this.sim.state.forks?.ids.includes(p.def.id)) { this.note(`dropped ${p.def.id} on the way`); break; }
        b.driveTo({ ...back(0), speed: 0.8, tol: 0.1, timeout: 15 }); this.check(setDown(b, p), `set ${p.def.id} down`); down = true; break;
      }
      if (!down) bad++; this.note(`${p.def.id} now at ${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}: ${r.read.text}`);
    }
  }
  /** Carry to a point, lift a little, tip, back off. The lip ends up over (x,z). */
  private tipAt(x: number, z: number, yaw: number, height: number): void {
    const b = this.bot, arm = Math.asin((height + 0.5 - SPEC.loader.pivot.y) / SPEC.loader.armLength), reach = loaderFK(arm, -45 * DEG - arm).lip.z - 0.2, sx = Math.sin(yaw), cz = Math.cos(yaw);
    const at = (d: number) => ({ x: x - sx * (reach + d), z: z - cz * (reach + d) });
    if (!this.goto({ ...at(1.5), yaw })) return;
    b.moveLoader(arm, 40 * DEG - arm); b.driveTo({ ...at(0), yaw, speed: 0.9, tol: 0.2, timeout: 12 });
    b.moveLoader(arm, clamp(-60 * DEG - arm, SPEC.loader.bucket.min, 1)); b.wait(0.8);
    b.driveTo({ ...at(2), yaw, reverse: true, speed: 1.3, timeout: 12 }); b.moveLoader(-22 * DEG, 50 * DEG);
  }
  /** Back-drag: edge on the ground, reverse over the patch. */
  private skim(c: { x: number; z: number; r: number }, yaw: number, lanes: number, edge = 0.03): void {
    const b = this.bot, sx = Math.sin(yaw), cz = Math.cos(yaw);
    for (let i = 0; i < lanes; i++) {
      const u = lanes === 1 ? 0 : -c.r * 0.5 + (i * c.r) / (lanes - 1), reach = loaderFK(loaderLow(0.03)!.arm, loaderLow(0.03)!.bucket).lip.z;
      const at = (v: number) => ({ x: c.x + cz * u + sx * (v - reach), z: c.z - sx * u + cz * (v - reach) });
      b.moveLoader(-10 * DEG, 10 * DEG);
      if (!this.goto({ ...at(c.r + 0.4), yaw })) return;
      this.low(edge); b.driveTo({ ...at(-c.r - 0.6), yaw, reverse: true, speed: 1, timeout: 15 });
    }
  }
  /** Shove the heap into the hole in lanes, then back-drag. */
  private regrade(r: Row): void {
    const b = this.bot, o = r.o; if (o.kind !== 'level') return; const s = this.marker(o.marker).shape, t = this.sim.terrain, h = this.heapOf()[0], yaw = Math.round(Math.atan2(s.x - h.x, s.z - h.z) / Q) * Q, sx = Math.sin(yaw), cz = Math.cos(yaw), gap = Math.hypot(s.x - h.x, s.z - h.z);
    for (let n = 0; n < 9 && r.active; n++) {
      const u = [0, -1.1, 1.1][n % 3], reach = loaderFK(loaderLow(0.06)!.arm, loaderLow(0.06)!.bucket).lip.z, at = (v: number) => ({ x: s.x + cz * u + sx * (v - reach), z: s.z - sx * u + cz * (v - reach), yaw });
      if (!this.goto(at(-gap - h.r - 0.6))) return;
      this.low(0.06); b.driveTo({ ...at(1.5), speed: 1.1, timeout: 25, hold: () => { b.c.throttle = Math.max(b.c.throttle, 0.4); } });
      b.moveLoader(-25 * DEG, 20 * DEG); // drop what is held
      b.driveTo({ ...at(-gap - h.r - 0.6), reverse: true, speed: 2 });
      this.note(`pass ${n + 1}: ${r.read.text}, accuracy ${r.read.accuracy?.toFixed(2)}, middle at ${t.heightAt(s.x, s.z).toFixed(2)}`);
      if (n % 3 === 2) this.skim({ x: s.x, z: s.z, r: 1.8 }, yaw, 2);
    }
  }
}
/** Square to the heap from the truck's side. */
function yawToHeap(truck: { x: number; z: number }, heap: { x: number; z: number }): number { return Math.round(Math.atan2(heap.x - truck.x, heap.z - truck.z) / Q) * Q; }
