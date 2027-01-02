import { PROPS } from '../src/contracts';
import { SPEC, loaderFK } from '../src/spec';
import { markerOf, toWorld as shapeWorld } from '../src/career/types';
import { startKit, tuningOf } from '../src/career/economy';
import { Crew } from './bot/crew';
import { backhoeIKNear, toLocal, loaderLow } from './bot/ik';
const D = Math.PI / 180, Q = Math.PI / 2, LOW = Math.asin((0.04 - SPEC.loader.pivot.y) / SPEC.loader.armLength), PIN = loaderFK(LOW, -LOW).pin.z;
/** The tester's Crew, taught to hammer, to carry on the forks and to change tools. Crew keeps its parts private, hence the `any`. */
export class ToolCrew extends (Crew as any) {
  save: any; kit: any;
  setKit(k: any) { this.kit = { ...this.kit, ...k }; this.sim.setTuning(tuningOf(this.save, this.kit)); }
  objective(r: any) {
    const o = r.o;
    if (o.kind === 'break') return this.breakUp(r);
    if (o.kind === 'place' && this.job.tools?.includes('forks')) return this.carryAll(r);
    if ((o.kind === 'trench' || o.kind === 'pit') && this.kit?.rear === 'breaker') { this.note('swap to bucket'); this.bot.reach({ ...this.at(0, 1.5, -5) }, -90 * D); this.setKit({ rear: 'bucket' }); this.bot.wait(1); }
    if (this.job.id === 'patio') return this.shovel(r);
    return (Crew.prototype as any).objective.call(this, r);
  }
  at(x: number, y: number, z: number) { const p = this.pose; return { x: p.x + x * Math.cos(p.yaw) + z * Math.sin(p.yaw), y, z: p.z - x * Math.sin(p.yaw) + z * Math.cos(p.yaw) }; }
  breakUp(r: any) {
    const b = this.bot, t = this.sim.terrain, s = markerOf(this.job.site, r.o.marker).shape as any; if (b.c.seat !== 'dig') { b.stabilise(); b.c.rpm = 1; }
    const y0 = (p: any) => t.original[t.idx(p.x, p.z)];
    const whole = () => { const marks = r.read.short ?? []; if (marks.length) return marks; const out: any[] = []; // the game's own marks once it shows them, and before that every patch still hard
      for (let u = -s.hx + 0.05; u <= s.hx; u += 0.15) for (let v = -s.hz + 0.05; v <= s.hz; v += 0.15) { const w = shapeWorld(s, u, v), i = t.idx(w.x, w.z), top = t.height[i] - t.loose[i]; if (['rock', 'concrete', 'asphalt'].includes(t.soilAt(w.x, w.z, top - 0.01)) && y0(w) - top < r.o.depth - 0.03) out.push(w); } return out; };
    for (let n = 0; n < 200 && r.active && !r.read.done; n++) {
      const w = whole(); if (!w.length) { b.wait(0.5); continue; } const tip = b.tipWorld(); w.sort((a: any, c: any) => Math.hypot(a.x - tip.x, a.z - tip.z) - Math.hypot(c.x - tip.x, c.z - tip.z)); const q = w.find((a: any) => Math.hypot(a.x - tip.x, a.z - tip.z) > 0.15 || n % 3 === 0) ?? w[0];
      b.c.aux = 0; const g = t.heightAt(q.x, q.z), k = b.reach({ x: q.x, y: g + 0.2, z: q.z }, -90 * D); 
      if (!k.ok && n % 10 === 9) { const l = toLocal(this.sim.state, { x: q.x, y: g, z: q.z }); this.note(`reach ${k.why}`); if (l.z < -6 || l.z > -4) { b.stow(); b.driveTo({ x: this.pose.x, z: s.z + 5.1, yaw: 0, reverse: this.pose.z > s.z + 5.1, speed: 0.8, tol: 0.1, timeout: 15 }); b.stabilise(); b.c.rpm = 1; } }
      const i = t.idx(q.x, q.z), d0 = t.height[i] - t.loose[i], e = b.time + 6; b.c.aux = 1;
      while (b.time < e && t.height[i] - t.loose[i] > d0 - 0.05) { const tt = b.tipWorld(), j = backhoeIKNear(toLocal(this.sim.state, { x: q.x, y: tt.y - 0.06, z: q.z }), -90 * D), z = b.joints(); if (j) for (const a of ['swing', 'boom', 'dipper', 'bucket'] as const) (b.c as any)[a] = Math.max(-1, Math.min(1, (j[a] - z[a]) * 12 * (a === 'bucket' ? -1 : 1))); b.step(); }
      b.release(); b.c.aux = 0;
    }
    this.note(`broken ${r.read.text}`);
  }
  carryAll(r: any) {
    const b = this.bot, s = markerOf(this.job.site, r.o.marker).shape as any;
    for (let n = 0; n < 6 && r.active && !r.read.done; n++) {
      const list = r.o.props.map((id: string) => this.prop(id)).filter((p: any) => Math.abs(p.pos.x - s.x) > s.hx || Math.abs(p.pos.z - s.z) > s.hz), p = list[0]; if (!p) { b.wait(1); return; }
      const half = PROPS[p.def.kind as 'log'].half[2], cyl = PROPS[p.def.kind as 'log'].shape === 'cyl', off = PIN + half - 0.07;
      if (!this.goto({ x: p.pos.x, z: p.pos.z - off - 4.5, yaw: 0 }, 0.3)) { this.note('no way to ' + p.def.id); return; }
      b.moveLoader(LOW + 5 * D, -LOW - 5 * D); b.driveTo({ x: p.pos.x, z: p.pos.z - off - 1.3, yaw: 0, speed: 1, tol: 0.1, timeout: 15 });
      if (Math.abs(this.pose.x - p.pos.x) > 0.05 || Math.abs(this.pose.yaw) > 0.03) { b.driveTo({ x: p.pos.x, z: p.pos.z - off - 7, yaw: 0, reverse: true, speed: 1.2, timeout: 20 }); b.driveTo({ x: p.pos.x, z: p.pos.z - off - 1.3, yaw: 0, speed: 1, tol: 0.1, timeout: 15 }); }
      b.moveLoader(LOW, -LOW); if (cyl) { for (let i = 0; i < 90; i++) { b.c.loaderArm = -0.15; b.step(); } b.c.loaderArm = 0; }
      b.driveTo({ x: p.pos.x, z: p.pos.z - off, yaw: 0, speed: 0.7, tol: 0.08, timeout: 15 }); b.stop(); b.moveLoader(LOW, -LOW + 8 * D); b.moveLoader(LOW + 14 * D, -LOW - 4 * D); b.wait(0.6);
      this.note(`${p.def.id} up: ${JSON.stringify(this.sim.state.forks)}`); if (!this.sim.state.forks.ids.length) continue;
      b.driveTo({ x: this.pose.x, z: this.pose.z - 3.5, yaw: 0, reverse: true, speed: 1.4 });
      const pal = [0, 1, -1][r.o.props.length - list.length] * 1.5, z = r.o.props.length === 3 && !cyl ? s.z + pal : s.z + (cyl ? (list.length < r.o.props.length ? 0.3 : -0.3) : list.length < r.o.props.length ? 1 : -1) * s.hz * 0.5, x = s.x - off - (cyl ? (list.length < r.o.props.length ? 0.9 : -0.9) : 0);
      if (!this.goto({ x: x - 1, z, yaw: Q }, 0.5, { skip: [p.def.id], speed: 1.8 })) this.note('carry failed');
      b.driveTo({ x, z, yaw: Q, speed: 0.8, tol: 0.15 }); b.stop(); b.moveLoader(LOW + (cyl ? 5 * D : 0), -LOW - (cyl ? 16 * D : 0)); b.wait(cyl ? 1.5 : 0.4);
      b.driveTo({ x: x - 3, z, yaw: Q, reverse: true, speed: 1, timeout: 12 }); b.moveLoader(-22 * D, 22 * D); this.note(`down at ${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)} ${r.read.text}`);
    }
  }
  shovel(r: any) {
    const b = this.bot, n = (this.nn = (this.nn ?? -1) + 1), s = markerOf(this.job.site, 'slab').shape as any, tip = markerOf(this.job.site, 'tip').shape as any, z = s.z + [0, 0.5, -0.5][n % 3];
    const P = loaderLow(0.02)!, lip = loaderFK(P.arm, P.bucket).lip.z;
    if (!this.goto({ x: s.x - 3 - lip, z, yaw: Q })) return;
    const dn = [0.5, 1, 0][n % 3]; b.moveLoader(loaderLow(0)!.arm - dn * D, loaderLow(0)!.bucket - 3 * dn * D, { timeout: 4 }); b.driveTo({ x: s.x + 1.8 - lip, z, yaw: Q, speed: 1, timeout: 14, hold: () => { b.c.throttle = Math.max(b.c.throttle, 0.4); } });
    b.until(() => this.sim.state.loaderArm + this.sim.state.loaderBucket > 32 * D, 4, () => { b.c.loaderBucket = 1; }); b.moveLoader(-22 * D, 60 * D); b.driveTo({ x: s.x - 3.5 - lip, z, yaw: Q, reverse: true, speed: 1.3, timeout: 20 });
    this.note(`scoop ${this.sim.state.front.volume.toFixed(2)} ${r.read.text}`);
    if (this.sim.state.front.volume > 0.05) this.tipAt(tip.x - 0.5, tip.z, Q, 0.8);
  }
}
/** Puts on the machine what the game would. */
export function outfit(c: any, save: any, job: any) { c.save = save; c.kit = startKit(save, job); c.sim.setTuning(tuningOf(save, c.kit)); }
