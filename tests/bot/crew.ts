/** Plays real career jobs: real site data, real JobRun scoring, real Sim, and nothing but Controls. */
import type { Marker, PropState, Sim } from '../../src/contracts';
import { PROPS, TRUCK_BED } from '../../src/contracts';
import { SPEC, loaderFK } from '../../src/spec';
import { JobRun, type Row } from '../../src/career/run';
import { originalAt } from '../../src/career/objectives';
import { markerOf, toWorld as shapeWorld, type JobDef } from '../../src/career/types';
import type { Bus } from '../../src/contracts';
import { Bot, type Result } from './bot';
import { DEG, clamp, loaderLow, toWorld, wrap, yawOf } from './ik';
import { blocksFrom, plan, type Block, type Pose } from './plan';

class JobOver extends Error {}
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
      case 'trench': case 'pit': this.excavate(r); return;
      case 'load': this.loadTruck(r); return;
      case 'place': this.pushAll(r); return;
      case 'level': case 'heap': this.earthmove(r); return;
      default: throw new Error(`no strategy for ${o.kind}`);
    }
  }

  // ---------- getting about ----------
  /** Plan round the props and follow the legs. */
  goto(to: Pose, tol = 0.35, o: { avoid?: Block[]; skip?: string[]; speed?: number } = {}): boolean {
    const b = this.bot, s = this.sim.state;
    if (b.c.seat === 'dig' || s.stabL > 0.05 || s.stabR > 0.05) this.check(b.stow(), 'stow');
    for (let attempt = 0; attempt < 3; attempt++) {
      const p = this.pose;
      if (Math.hypot(p.x - to.x, p.z - to.z) < tol && Math.abs(wrap(p.yaw - to.yaw)) < (tol > 1 ? 9 : 5 * DEG)) return true;
      const legs = plan(p, to, [...blocksFrom(this.sim.props, o.skip), ...(o.avoid ?? [])]);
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
    let side = 1, last = -1;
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
      const out = o.props.map((id) => this.prop(id)).filter((p) => Math.abs(p.pos.x - s.x) > hx - 0.3 || Math.abs(p.pos.z - s.z) > hz - 0.3 || o.below !== undefined)
        .sort((a, b) => (tried.get(a.def.id) ?? 0) - (tried.get(b.def.id) ?? 0) || Math.hypot(a.pos.x - s.x, a.pos.z - s.z) - Math.hypot(b.pos.x - s.x, b.pos.z - s.z));
      const p = out[0]; if (!p) return;
      tried.set(p.def.id, (tried.get(p.def.id) ?? 0) + 1);
      // straight at the marker's nearest face, along the marker's own axis when that works
      const tx = clamp(p.pos.x, s.x - hx + 1.3, s.x + hx - 1.3), deep = o.below !== undefined, aim = deep ? { x: s.x, z: p.pos.z } : { x: tx, z: s.z };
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
  /** Clearing, heaping and levelling with the loader. */
  private earthmove(r: Row): void {
    const id = this.job.id, b = this.bot;
    if (id === 'lane') { // scoop the slip, tip on the verge
      const tip = this.marker('tip').shape, heap = { x: 4, z: 0, r: 2.6 };
      const got = this.scoop(heap, Q);
      if (got < 0.03) { this.skim(heap, Q, 2); return; }
      const yaw = 50 * DEG, x = tip.x - 1 + ((this.run.seconds | 0) % 3) * 0.8, z = tip.z - 0.6;
      this.tipAt(x, z, yaw, 0.9); return;
    }
    if (id === 'slip') { const got = this.scoop({ x: 6, z: 0.5, r: 2.7 }, Q); if (got > 0.03) this.tipAt(-4, 2.6, 0.3, 0.9); else this.skim({ x: 6, z: 0, r: 2 }, Q, 2); return; }
    if (id === 'reinstate') { this.regrade(r); return; }
    if (id === 'culvert') {
      const got = this.scoop(this.heapOf()[0], Q); if (got < 0.1) return;
      const s = this.marker('tr').shape, w = shapeWorld(s, 0, [-0.9, 0.9, 0][(this.run.seconds | 0) % 3]);
      this.tipAt(w.x, w.z, Q, 0.9); this.note(`backfill ${r.read.text}`); return;
    }
    throw new Error(`no earthmoving plan for ${id}`);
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
    const b = this.bot, s = this.marker('fill').shape, t = this.sim.terrain;
    for (let n = 0; n < 9 && r.active; n++) {
      const u = [0, -1.1, 1.1][n % 3], reach = loaderFK(loaderLow(0.06)!.arm, loaderLow(0.06)!.bucket).lip.z;
      if (!this.goto({ x: -3.6 - reach, z: u, yaw: Q })) return;
      this.low(0.06); b.driveTo({ x: s.x + 1.5 - reach, z: u, yaw: Q, speed: 1.1, timeout: 25, hold: () => { b.c.throttle = Math.max(b.c.throttle, 0.4); } });
      b.moveLoader(-25 * DEG, 20 * DEG); // drop what is held
      b.driveTo({ x: -3.6 - reach, z: u, yaw: Q, reverse: true, speed: 2 });
      this.note(`pass ${n + 1}: ${r.read.text}, accuracy ${r.read.accuracy?.toFixed(2)}, middle at ${t.heightAt(s.x, s.z).toFixed(2)}`);
      if (n % 3 === 2) this.skim({ x: s.x, z: s.z, r: 1.8 }, Q, 2);
    }
  }
}
/** Square to the heap from the truck's side. */
function yawToHeap(truck: { x: number; z: number }, heap: { x: number; z: number }): number { return Math.round(Math.atan2(heap.x - truck.x, heap.z - truck.z) / Q) * Q; }
