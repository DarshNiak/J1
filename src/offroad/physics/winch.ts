/** One cable, from the nearer end of the active vehicle to a tree, a boulder, a thing or another vehicle. */
import { PROPS, type PropKind, type V3 } from '../../contracts';
import type { Anchor, OffBus, OffControls, RigState } from '../contracts';
import type { OffSimImpl } from './index';
import type { Rig } from './rig';
import { SLOTS } from './solver';

const SLOT = SLOTS - 1, A = new Float64Array(3), B = new Float64Array(3);
export class Winch {
  on = false; id = ''; kind: Anchor['kind'] = 'tree'; other: Rig | null = null; private idx = 0; private at: V3 = { x: 0, y: 0, z: 0 }; private ends: [number, number, number] = [0, 0, 0]; private tip: [number, number, number] = [0, 0, 0];
  length = 0; tension = 0; snapped = 0; private strength = 0; private row = -1; private over = 0;
  constructor(private w: OffSimImpl, private off: OffBus) {}
  clear(): void { this.on = false; this.other = null; this.id = ''; this.tension = 0; this.row = -1; this.snapped = 0; }
  private tree(i: number): Anchor { const T = this.w.region.trees, k = i * 5, r = T[k + 2], x = T[k], z = T[k + 1]; return { id: `tree:${i}`, kind: 'tree', pos: { x, y: this.w.patch.base(x, z) + 0.7, z }, dist: 0, strength: 4.6e6 * r * r * (T[k + 4] === 3 ? 0.35 : 1) }; }
  private rock(i: number): Anchor { const K = this.w.region.rocks, k = i * 4, r = K[k + 2]; return { id: `rock:${i}`, kind: 'rock', pos: { x: K[k], y: this.w.ground.rockY(i) + 0.4 * r, z: K[k + 1] }, dist: 0, strength: 190e3 * r * r }; }
  /** A building stands between that end and the anchor. */
  private hidden(e: [number, number, number], p: V3): boolean { this.w.rig.world(e, A); return this.w.ground.walls.blocks(A[0], A[1], A[2], p.x, p.y, p.z); }
  /** Nearer end of the active vehicle to a point. */
  private end(p: V3): { p: [number, number, number]; d: number } { let d = 1e9, b = this.w.rig.spec.winch.points[0]; for (const q of this.w.rig.spec.winch.points) { this.w.rig.world(q, A); const e = Math.hypot(A[0] - p.x, A[1] - p.y, A[2] - p.z); if (e < d) { d = e; b = q; } } return { p: b, d }; }
  private tipOf(o: Rig): [number, number, number] { const g = this.w.rig; let d = 1e9, b = o.spec.winch.points[0]; for (const q of o.spec.winch.points) { o.world(q, B); const e = Math.hypot(B[0] - g.x[0], B[2] - g.x[2]); if (e < d) { d = e; b = q; } } return b; }
  private find(id: string): Anchor | null {
    const w = this.w, [k, n] = id.split(':'); if (k === 'tree' && n !== undefined) { const i = Number(n); return i >= 0 && i * 5 < w.region.trees.length && !w.ground.fallen.has(i) && w.region.trees[i * 5 + 4] !== 2 ? this.tree(i) : null; } if (k === 'rock' && n !== undefined) { const i = Number(n); return i >= 0 && i * 4 < w.region.rocks.length ? this.rock(i) : null; }
    const o = w.rigs.find((q) => q.id === id && q !== w.rig); if (o) { o.world(this.tipOf(o), B); return { id, kind: 'vehicle', pos: { x: B[0], y: B[1], z: B[2] }, dist: 0, strength: o.mass * 9.81 * 0.35 }; }
    const p = w.loose.states.find((s) => s.def.id === id); if (!p || w.loose.onBed(id)) return null; const d = PROPS[p.def.kind as PropKind], fixed = p.def.fixed || !d.mass; return { id, kind: 'prop', pos: { x: p.pos.x, y: p.pos.y + Math.min(0.6, d.half[1]), z: p.pos.z }, dist: 0, strength: fixed ? 60e3 : d.mass * 9.81 * 0.6 };
  }
  anchors(max: number): Anchor[] {
    const w = this.w, g = w.rig, reach = g.spec.winch.length, x = g.x[0], z = g.x[2], out: Anchor[] = [], T = w.region.trees, K = w.region.rocks, far = reach + g.reach; const add = (a: Anchor | null) => { if (!a) return; const e = this.end(a.pos); a.dist = e.d; if (a.dist <= reach && a.dist > 1.2 && !this.hidden(e.p, a.pos)) out.push(a); };
    w.ground.each('trees', x, z, far, (i) => { if (T[i * 5 + 2] >= 0.07 && T[i * 5 + 4] !== 2 && !w.ground.fallen.has(i) && Math.hypot(T[i * 5] - x, T[i * 5 + 1] - z) < far) add(this.tree(i)); }); w.ground.each('rocks', x, z, far, (i) => { if (K[i * 4 + 2] > 0.55) add(this.rock(i)); });
    for (const o of w.rigs) if (o !== g) add(this.find(o.id)); for (const p of w.loose.states) if (PROPS[p.def.kind].mass > 200 || p.def.fixed || !PROPS[p.def.kind].mass) add(this.find(p.def.id));
    // best: strong enough, a good length of cable, in line with the truck
    const need = Math.min(g.spec.winch.pull, g.mass * 9.81 * 0.6), f = [g.R[2], g.R[8]], score = (a: Anchor) => { const dx = a.pos.x - x, dz = a.pos.z - z, d = Math.hypot(dx, dz) || 1, c = (dx * f[0] + dz * f[1]) / d; return Math.min(1.2, a.strength / need) * 2 + Math.abs(c) * 1.2 + (c > 0 ? 0.35 : 0) + Math.min(1, a.dist / 8) * 0.8 - a.dist / 60 - Math.max(0, g.x[1] - a.pos.y) * 0.03; }, m = new Map(out.map((a) => [a, score(a)])); return out.sort((a, b) => m.get(b)! - m.get(a)!).slice(0, max);
  }
  attach(id: string): boolean {
    const a = this.find(id); if (!a) return false; const e = this.end(a.pos); if (e.d > this.w.rig.spec.winch.length + 0.5 || this.hidden(e.p, a.pos)) return false; if (this.on) this.release(); this.on = true; this.id = id; this.kind = a.kind; this.ends = e.p; this.at = a.pos; this.strength = a.strength; this.length = e.d + 0.02; this.tension = 0; this.snapped = 0; this.over = 0; this.idx = Number(id.split(':')[1] ?? 0);
    this.other = a.kind === 'vehicle' ? this.w.rigs.find((q) => q.id === id)! : null; if (this.other) { this.tip = this.tipOf(this.other); this.other.awake = true; this.other.quiet = 0; } this.off.emit('off:winch', { what: 'attach' }); return true;
  }
  release(): void { if (!this.on) return; this.on = false; this.other = null; this.id = ''; this.tension = 0; this.row = -1; this.off.emit('off:winch', { what: 'release' }); }
  private snap(): void { this.on = false; this.other = null; this.id = ''; this.tension = 0; this.row = -1; this.snapped = 2; this.off.emit('off:winch', { what: 'snap' }); }
  private d = new Float64Array(4);
  /** Direction and distance from our end to the far one. */
  private line(): void { const g = this.w.rig, d = this.d; g.world(this.ends, A); if (this.other) { this.other.world(this.tip, B); this.at.x = B[0]; this.at.y = B[1]; this.at.z = B[2]; } else if (this.kind === 'prop') { if (!this.w.loose.hook(this.id, this.at)) { this.release(); return; } } const x = this.at.x - A[0], y = this.at.y - A[1], z = this.at.z - A[2], l = Math.hypot(x, y, z) || 1; d[0] = x / l; d[1] = y / l; d[2] = z / l; d[3] = l; }
  pre(dt: number, c: OffControls): void {
    this.row = -1; if (!this.on) return; const w = this.w, g = w.rig, W = g.spec.winch; if (this.other && !this.other.awake) this.other.awake = true; this.line(); if (!this.on) return; const d = this.d, T = this.tension;
    if (c.winch > 0.05 && g.engineOn) this.length -= c.winch * 0.75 * Math.max(0, 1 - T / W.pull) * dt; else if (c.winch < -0.05) this.length += 0.9 * -c.winch * dt;
    if (T > 1.15 * W.pull) this.length += 0.8 * (T / W.pull - 1.15) * dt * 4; // the drum slips before the cable goes
    if (c.winch > 0.05 && d[3] < this.length - 0.05) this.length = Math.max(d[3], this.length - 1.6 * dt); this.length = Math.max(Math.min(1.6, this.length), Math.min(W.length + 1.5, this.length));
    const e = d[3] - this.length; if (e <= 0) { this.tension *= 0.6; return; } const k = W.pull * 7, r = w.solver.spring(SLOT, dt, k, k * 0.04, -e, 0, Infinity); w.solver.body(r, g, d[0], d[1], d[2], A[0], A[1], A[2]); if (this.other) w.solver.body(r, this.other, -d[0], -d[1], -d[2], B[0], B[1], B[2], true); this.row = r;
  }
  post(dt: number): void {
    if (!this.on || this.row < 0) return; const w = this.w, W = w.rig.spec.winch, T = this.tension = w.solver.lam[this.row] / dt; if (this.kind === 'prop') w.loose.pull(this.id, this.at, -this.d[0] * T * dt, -this.d[1] * T * dt, -this.d[2] * T * dt);
    this.over = T > 1.75 * W.pull ? this.over + 1 : 0; if (this.over > 2) { this.snap(); return; }
    if (this.kind === 'tree' && T > this.strength) { const p = { ...this.at }; this.release(); w.fell(this.idx, p); } else if (this.kind === 'rock' && T > this.strength) this.release();
  }
  publish(s: RigState['winch']): void { this.snapped = Math.max(0, this.snapped - 1 / 60); s.on = this.on; s.snapped = this.snapped > 0; s.tension = this.on ? this.tension : 0; s.length = this.on ? this.length : 0; if (this.on) { this.line(); if (!this.on) return; s.from.x = A[0]; s.from.y = A[1]; s.from.z = A[2]; s.to.x = this.at.x; s.to.y = this.at.y; s.to.z = this.at.z; } }
}
