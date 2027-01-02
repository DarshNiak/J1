/** Things that are not vehicles: cargo, barrels, signs. Rapier moves them; the vehicles push them and are held up or stopped by them. */
import RAPIER from '@dimforge/rapier3d-compat';
import { PROPS, type PropDef, type PropState, type V3 } from '../../contracts';
import type { OffBus, Region } from '../contracts';
import type { OffSimImpl } from './index';
import { EDGE } from './edge';
import { TC, TM } from './patch';
import type { Rig } from './rig';
import { SLOTS } from './solver';

/** Collision groups, member bits << 16 | bits it meets: 1 ground, 2 things, 4 vehicles. */
const GROUND = 0x10002, THING = 0x20007, GHOST = 0x40002;
const NT = TC / 2, G = 9.81, HC = Math.SQRT1_2;
interface Item { s: PropState; rb: RAPIER.RigidBody; dyn: boolean; mass: number; r: number; rig: Rig | null; at: [number, number, number]; turn: boolean; lx: number; lz: number; live: boolean; cy: number }
interface Ghost { rig: Rig; rb: RAPIER.RigidBody; cols: RAPIER.Collider[]; wheel: number[]; spec: unknown }
const W = new Float64Array(3), U = new Float64Array(6);
export class Loose {
  static ready(): Promise<void> { return RAPIER.init(); }
  states: PropState[] = []; list: Item[] = []; private world!: RAPIER.World; private floor!: RAPIER.RigidBody; private tiles = new Map<number, RAPIER.Collider>(); private byCol = new Map<number, Item>(); private ghosts: Ghost[] = []; private buf = new Float32Array((NT + 1) ** 2);
  strainNow = 0; private lv = new Float64Array(3); private felt = new Float64Array([0, G, 0]); private busy = false; private tick = 0; private tmp: V3 = { x: 0, y: 0, z: 0 }; private tq = { x: 0, y: 0, z: 0, w: 1 };
  constructor(private sim: OffSimImpl, private off: OffBus) {}
  load(r: Region): void {
    this.world?.free(); this.world = new RAPIER.World({ x: 0, y: -G, z: 0 }); this.world.timestep = 1 / 120; this.floor = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed()); this.tiles.clear(); this.byCol.clear(); this.ghosts = []; this.list = []; this.states = []; this.strainNow = 0; this.busy = false;
    for (const w of this.sim.ground.walls.list) { const h = (w.top - w.y) / 2 + 1; this.world.createCollider(RAPIER.ColliderDesc.cuboid(w.hx, h, w.hz).setFriction(0.5).setCollisionGroups(GROUND).setTranslation(w.x, w.top - h, w.z).setRotation({ x: 0, y: Math.sin(w.yaw / 2), z: 0, w: Math.cos(w.yaw / 2) }), this.floor); }
    for (const a of [0, 1]) for (const q of [-1, 1]) { const o = (EDGE + 10) * q; this.world.createCollider(RAPIER.ColliderDesc.cuboid(a ? EDGE + 20 : 10, 400, a ? 10 : EDGE + 20).setFriction(0.2).setCollisionGroups(GROUND).setTranslation(a ? 0 : o, 0, a ? o : 0), this.floor); }
    for (const p of r.props) this.add(p);
  }
  add(def: PropDef): void {
    if (this.list.some((i) => i.s.def.id === def.id)) return; const k = PROPS[def.kind], [hx, hy, hz] = k.half, dyn = k.mass > 0 && !def.fixed, yaw = def.yaw ?? 0, c = Math.cos(yaw), s = Math.sin(yaw), at = { x: def.x, z: def.z }; if (dyn) this.free(at, Math.hypot(hx, hz)); let y = def.y;
    if (y === undefined) { let hi = -1e9, sum = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const h = this.sim.patch.heightAt(at.x + c * hx * a + s * hz * b, at.z - s * hx * a + c * hz * b); hi = Math.max(hi, h); sum += h / 9; } y = dyn ? hi + 0.02 : sum; }
    const quat = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, st: PropState = { def, pos: { x: at.x, y, z: at.z }, quat, loadVolume: 0, loadMass: 0 };
    const rb = this.world.createRigidBody((dyn ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed()).setTranslation(at.x, y, at.z).setRotation(quat).setLinearDamping(0.05).setAngularDamping(k.shape === 'box' ? 0.2 : k.shape === 'cyl' ? 6 : 1.5));
    const it: Item = { s: st, rb, dyn, mass: k.mass, r: Math.hypot(hx, hy, hz), rig: null, at: [0, 0, 0], turn: false, lx: 0, lz: 0, live: true, cy: hy }, put = (d: RAPIER.ColliderDesc, grp = THING) => { const q = this.world.createCollider(d.setFriction(0.6).setRestitution(0.02).setDensity(0).setCollisionGroups(grp), rb); this.byCol.set(q.handle, it); };
    if (k.shape === 'cyl') { put(RAPIER.ColliderDesc.capsule(Math.max(0.01, hx - hy), hy).setRotation({ x: 0, y: 0, z: HC, w: HC }).setTranslation(0, hy, 0), dyn ? 0x20006 : THING); if (dyn) for (let n = hx > 1 ? 5 : 3, i = 0; i < n; i++) put(RAPIER.ColliderDesc.ball(hy).setTranslation((hx - hy) * (i / (n - 1) * 2 - 1), hy, 0), 0x20001); } else if (k.shape === 'ball') put(RAPIER.ColliderDesc.ball(hy).setTranslation(0, hy, 0)); else if (def.kind === 'sign') put(RAPIER.ColliderDesc.cuboid(0.06, hy, 0.05).setTranslation(0, hy, 0)); else put(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(0, hy, 0));
    const m = k.mass; if (dyn) rb.setAdditionalMassProperties(m, { x: 0, y: hy * 0.9, z: 0 }, { x: m * (hy * hy + hz * hz) / 3, y: m * (hx * hx + hz * hz) / 3, z: m * (hx * hx + hy * hy) / 3 }, { x: 0, y: 0, z: 0, w: 1 }, true);
    this.list.push(it); this.states.push(st);
  }
  private item(id: string): Item | undefined { return this.list.find((i) => i.s.def.id === id); }
  remove(id: string): void { const i = this.list.findIndex((q) => q.s.def.id === id); if (i < 0) return; const it = this.list[i]; if (it.rig) { it.rig.loads = it.rig.loads.filter((l) => l.id !== id); it.rig.weigh(); } for (let c = 0; c < it.rb.numColliders(); c++) this.byCol.delete(it.rb.collider(c).handle); this.world.removeRigidBody(it.rb); this.list.splice(i, 1); this.states.splice(this.states.indexOf(it.s), 1); }
  onBed(id: string): boolean { return !!this.item(id)?.rig; }

  // ---------- cargo ----------
  strap(g: Rig, id: string, far = false): boolean {
    const it = this.item(id), bed = g.spec.bed; if (!it || it.rig || !bed || !it.dyn || g.loads.length >= bed.slots) return false; const k = PROPS[it.s.def.kind].half; g.world(bed.c, W); if (Math.hypot(W[0] - it.s.pos.x, W[2] - it.s.pos.z) > 7.5 && !far) return false;
    const on = this.list.filter((q) => q.rig === g), turn = k[0] > bed.h[0] * 0.9, hl = turn ? k[0] : k[2], long = hl > bed.h[2] / bed.slots * 1.15; let slot = 0; while (on.some((q) => q.at[2] === this.place(bed, slot, long)[2] && q.at[0] === this.place(bed, slot, long)[0])) slot++; if (slot >= bed.slots) return false;
    it.at = this.place(bed, slot, long); it.turn = turn; it.rig = g; it.rb.setEnabled(false); g.loads.push({ id, mass: it.mass, p: [it.at[0], it.at[1] + k[1], it.at[2]] }); g.weigh(); if (!far) { g.awake = true; g.quiet = 0; this.strainNow = 0; } this.ride(it); return true;
  }
  private place(b: NonNullable<Rig['spec']['bed']>, i: number, long: boolean): [number, number, number] { return long ? [(i - (b.slots - 1) / 2) * Math.min(1, 2 * b.h[0] / b.slots) * 0.8, b.c[1] + b.h[1], b.c[2]] : [0, b.c[1] + b.h[1], b.c[2] + b.h[2] * ((2 * i + 1) / b.slots - 1) * -1]; }
  private ride(it: Item): void { const g = it.rig!, p = it.s.pos, q = it.s.quat, [x, y, z, w] = g.q, c = it.turn ? HC : 1, s = it.turn ? HC : 0; g.world(it.at, W); p.x = W[0]; p.y = W[1]; p.z = W[2]; q.x = x * c - z * s; q.y = y * c + w * s; q.z = z * c + x * s; q.w = w * c - y * s; }
  /** Off the truck: set down beside it, or `lost`, flung off as it is moving. */
  unstrap(id: string, lost: boolean): void {
    const it = this.item(id); if (!it?.rig) return; const g = it.rig; this.ride(it); g.loads = g.loads.filter((l) => l.id !== id); g.weigh(); it.rig = null; it.rb.setEnabled(true); it.live = true; const p = it.s.pos;
    if (lost) { g.velAt(p.x, p.y, p.z, U); p.y += 0.06; it.rb.setTranslation(p, true); it.rb.setRotation(it.s.quat, true); it.rb.setLinvel({ x: U[0], y: U[1] + 0.4, z: U[2] }, true); const v = this.sim.solver.v; it.rb.setAngvel({ x: v[g.o + 3], y: v[g.o + 4], z: v[g.o + 5] }, true); this.off.emit('off:cargoLost', { id }); return; }
    const k = PROPS[it.s.def.kind].half, off = g.spec.boxes[0].h[0] + 1.3 + (it.turn ? k[2] : k[0]), yaw = Math.atan2(g.R[2], g.R[8]) + (it.turn ? Math.PI / 2 : 0); let best = -1e9, bx = p.x, bz = p.z, by = p.y; // the flatter, emptier side
    for (const s of [1, -1]) { const x = p.x + g.R[0] * off * s, z = p.z + g.R[6] * off * s, y = this.sim.patch.heightAt(x, z); let sc = -Math.abs(y - g.x[1]); this.tmp.x = x; this.tmp.z = z; if (this.free(this.tmp, it.r)) sc -= 20; for (const o of this.list) if (o !== it && !o.rig && Math.hypot(o.s.pos.x - x, o.s.pos.z - z) < o.r + it.r * 0.7) sc -= 5; if (sc > best) { best = sc; bx = x; bz = z; by = y; } }
    this.tmp.x = bx; this.tmp.z = bz; if (this.free(this.tmp, it.r)) { bx = this.tmp.x; bz = this.tmp.z; by = this.sim.patch.heightAt(bx, bz); }
    const q = it.s.quat; q.x = q.z = 0; q.y = Math.sin(yaw / 2); q.w = Math.cos(yaw / 2); p.x = bx; p.z = bz; p.y = by + 0.12; it.rb.setTranslation(p, true); it.rb.setRotation(q, true); it.rb.setLinvel({ x: 0, y: 0, z: 0 }, true); it.rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }
  /** Straps work loose when the load leans or is thrown about: 0 tight, 1 gone. */
  strain(dt: number): void {
    const g = this.sim.rig, v = this.sim.solver.v, f = this.felt, R = g.R, k = Math.min(1, dt / 0.12); for (let a = 0; a < 3; a++) { f[a] += ((v[g.o + a] - this.lv[a]) / dt + (a === 1 ? G : 0) - f[a]) * k; this.lv[a] = v[g.o + a]; } if (!g.loads.length) { this.strainNow = 0; return; }
    const sx = R[0] * f[0] + R[3] * f[1] + R[6] * f[2], up = R[1] * f[0] + R[4] * f[1] + R[7] * f[2], sz = R[2] * f[0] + R[5] * f[1] + R[8] * f[2], lean = Math.max(Math.hypot(sx, sz * 0.8) / Math.max(0.35 * G, up), 0.85 * Math.hypot(R[3], R[5] * 0.8) / Math.max(0.2, R[4])), over = lean - 0.53; this.strainNow = Math.max(0, this.strainNow + (over > 0 ? Math.min(over, 1.5) * 1.7 : -0.07) * dt); if (g.upright < 0.35) this.strainNow = 2;
    if (this.strainNow > 1) { this.strainNow = 0.55; this.unstrap(g.loads[g.loads.length - 1].id, true); }
  }

  // ---------- with the vehicles ----------
  hook(id: string, p: V3): boolean { const it = this.item(id); if (!it || it.rig) return false; p.x = it.s.pos.x; p.y = it.s.pos.y + Math.min(0.6, it.cy); p.z = it.s.pos.z; return true; }
  pull(id: string, p: V3, x: number, y: number, z: number): void { const it = this.item(id); if (!it?.dyn) return; this.tmp.x = x; this.tmp.y = y; this.tmp.z = z; it.rb.applyImpulseAtPoint(this.tmp, p, true); }
  clear(x: number, z: number, r: number): void { for (const it of this.list) if (it.dyn && !it.rig) { const p = it.s.pos, dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz), m = r * 0.8 + it.r; if (d < m) { const k = m / (d || 1); p.x = x + (dx || 1) * k; p.z = z + dz * k; this.free(p, it.r); p.y = this.sim.patch.heightAt(p.x, p.z) + 0.15; it.rb.setTranslation(p, true); } } }
  private ghost(g: Rig): Ghost {
    let h = this.ghosts.find((q) => q.rig === g); if (h && h.spec === g.spec) return h; if (h) { this.world.removeRigidBody(h.rb); this.ghosts.splice(this.ghosts.indexOf(h), 1); }
    const rb = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicVelocityBased()); h = { rig: g, rb, cols: [], wheel: [], spec: g.spec }; const put = (d: RAPIER.ColliderDesc, w: number) => { h!.cols.push(this.world.createCollider(d.setFriction(0.5).setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.ALL).setCollisionGroups(GHOST), rb)); h!.wheel.push(w); };
    for (const b of g.spec.boxes) put(RAPIER.ColliderDesc.cuboid(b.h[0], b.h[1], b.h[2]).setTranslation(b.c[0], b.c[1], b.c[2]), -1); for (let w = 0; w < g.nw; w++) put(RAPIER.ColliderDesc.cylinder(g.ww[w] / 2, g.wr[w]).setRotation({ x: 0, y: 0, z: HC, w: HC }).setTranslation(g.spec.axles[w >> 1].halfTrack * (w & 1 ? -1 : 1), g.wr[w], g.wz[w]), w);
    this.ghosts.push(h); return h;
  }
  /** Out of the buildings and inside the edge. */
  private free(p: { x: number; z: number }, r: number): boolean { const e = EDGE - r, x = Math.max(-e, Math.min(e, p.x)), z = Math.max(-e, Math.min(e, p.z)), cut = x !== p.x || z !== p.z; p.x = x; p.z = z; return this.sim.ground.walls.out(p, r) || cut; }
  /** Rows that let the vehicle stand on and bump into things, from the contacts of the last step. */
  pre(dt: number): void {
    const near = this.near(); this.busy = near; if (!near) return; let slot = SLOTS - 320, n = 0;
    for (const h of this.ghosts) { const g = h.rig; if (!g.awake) continue; for (let i = 0; i < h.cols.length; i++) { const col = h.cols[i], w = h.wheel[i]; if (w >= 0) { this.tmp.x = g.spec.axles[w >> 1].halfTrack * (w & 1 ? -1 : 1); this.tmp.y = g.wr[w] + g.s[w]; this.tmp.z = g.wz[w]; col.setTranslationWrtParent(this.tmp); }
      this.world.contactPairsWith(col, (o) => { const it = this.byCol.get(o.handle); if (!it || n >= 20) return; this.world.contactPair(col, o, (m, flip) => {
        const nn = m.normal(), s = flip ? 1 : -1, nx = nn.x * s, ny = nn.y * s, nz = nn.z * s; if (it.dyn && ny < 0.5) { const at = m.numSolverContacts() ? m.solverContactPoint(0) : null; if (at) this.react(it, g, at); return; } // light things are pushed aside instead
        for (let c = 0; c < Math.min(2, m.numSolverContacts()) && n < 20; c++) { const p = m.solverContactPoint(c), pen = -m.solverContactDist(c); if (!p || pen < -0.01) continue; n++; g.velAt(p.x, p.y, p.z, U); const vn = -(U[0] * nx + U[1] * ny + U[2] * nz); if (vn > g.hitV && vn > 0.9) { g.hitV = vn; g.hitWhat = 2; g.hitP.x = p.x; g.hitP.y = p.y; g.hitP.z = p.z; }
          if (w >= 0) g.step(slot, dt, w, nx, ny, nz, p.x, p.y, p.z, Math.min(pen, 0.12)); else g.contact(slot, dt, nx, ny, nz, p.x, p.y, p.z, Math.min(pen, 0.15), 0.4); slot += 3; }
      }); }); } }
  }
  /** What a shoved thing gives back: its change of momentum and its drag on the ground. */
  private react(it: Item, g: Rig, p: V3): void { const v = it.rb.linvel(), dx = v.x - it.lx, dz = v.z - it.lz, sp = Math.hypot(v.x, v.z), k = sp > 0.05 ? 0.55 * G / 120 / sp : 0, m = it.mass, lim = 0.25 / g.iM; let jx = -(dx + v.x * k) * m, jz = -(dz + v.z * k) * m; const j = Math.hypot(jx, jz); if (j > lim) { jx *= lim / j; jz *= lim / j; } g.impulse(p.x, p.y, p.z, jx, 0, jz); it.lx = v.x; it.lz = v.z; }
  /** Anything worth simulating? Things far from the detailed ground wait where they are. */
  private near(): boolean {
    const P = this.sim.patch, g = this.sim.rig; let any = false; this.tick++; if (this.tick % 8 !== 1) return this.busy; const t = P.tileDirty, T = P.tiles, S = T * TM / 2;
    for (const it of this.list) { if (it.rig) continue; const p = it.s.pos, d = Math.hypot(p.x - g.x[0], p.z - g.x[2]), live = P.inside(p.x, p.z, it.r + 1.5); if (it.dyn && live !== it.live) { it.live = live; it.rb.setEnabled(live); } if (!live) continue; if (d < g.reach + it.r + 3 || (it.dyn && !it.rb.isSleeping())) any = true;
      if (it.dyn) { const a0 = Math.floor((p.x - it.r - 0.5 + S) / TM), a1 = Math.floor((p.x + it.r + 0.5 + S) / TM), b0 = Math.floor((p.z - it.r - 0.5 + S) / TM), b1 = Math.floor((p.z + it.r + 0.5 + S) / TM); for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { if (a < 0 || b < 0 || a >= T || b >= T || !P.hasTile(a, b)) continue; const k = b * T + a, c = this.tiles.get(k); if (c && !t[k]) continue; if (c && this.tick % 32 !== 1) continue; t[k] = 0; if (c) this.world.removeCollider(c, false); P.tileHeights(a, b, this.buf); const e = { x: TM, y: 1, z: TM }; this.tiles.set(k, this.world.createCollider(RAPIER.ColliderDesc.heightfield(NT, NT, this.buf, e).setFriction(0.8).setCollisionGroups(GROUND).setTranslation(a * TM - S + TM / 2, 0, b * TM - S + TM / 2), this.floor)); any = true; if (c) it.rb.wakeUp(); } } }
    if (this.tick % 480 === 1) for (const [k, c] of this.tiles) if (!P.hasTile(k % T, (k / T) | 0)) { this.world.removeCollider(c, false); this.tiles.delete(k); } return any;
  }
  step(): void {
    if (!this.busy) return; const v = this.sim.solver.v; for (const g of this.sim.rigs) { if (!this.sim.patch.inside(g.x[0], g.x[2])) continue; const h = this.ghost(g), b = h.rb, o = g.o; g.pose(this.tmp, this.tq); b.setTranslation(this.tmp, true); b.setRotation(this.tq, true); g.velAt(this.tmp.x, this.tmp.y, this.tmp.z, U); this.tmp.x = U[0]; this.tmp.y = U[1]; this.tmp.z = U[2]; b.setLinvel(this.tmp, true); this.tmp.x = v[o + 3]; this.tmp.y = v[o + 4]; this.tmp.z = v[o + 5]; b.setAngvel(this.tmp, true); }
    for (const it of this.list) if (it.dyn && it.live && !it.rig) { const q = it.rb.linvel(); it.lx = q.x; it.lz = q.z; }
    this.world.step();
  }
  publish(): void { for (const it of this.list) { if (it.rig) this.ride(it); else if (it.dyn && it.live && this.busy) { const p = it.rb.translation(), q = it.rb.rotation(), s = it.s; if (Math.abs(p.x) > EDGE || Math.abs(p.z) > EDGE) { p.x = Math.max(-EDGE, Math.min(EDGE, p.x)); p.z = Math.max(-EDGE, Math.min(EDGE, p.z)); it.rb.setTranslation(p, true); it.rb.setLinvel({ x: 0, y: 0, z: 0 }, true); } s.pos.x = p.x; s.pos.y = p.y; s.pos.z = p.z; s.quat.x = q.x; s.quat.y = q.y; s.quat.z = q.z; s.quat.w = q.w; } } }
}
