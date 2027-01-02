/** The off-road world: the patch, the vehicles on it, the winch, cargo, water, fuel and damage. */
import type { Bus, PropDef, PropState, V3 } from '../../contracts';
import type { Anchor, OffBus, OffControls, OffSim, ParkedVehicle, Region, RigState, RigWheel, VehicleSpec } from '../contracts';
import { Clods } from './clods';
import { EDGE, ROOM } from './edge';
import { Ground, MUD } from './ground';
import { Loose } from './loose';
import { PatchImpl } from './patch';
import { DOFS, MAXW, RSLOTS, Rig, SNAP, snapForce, type Drive } from './rig';
import { NV, SLOTS, Solver } from './solver';
import { Winch } from './winch';

const H = 1 / 120, MAXV = Math.min(Math.floor(NV / DOFS), Math.floor((SLOTS - 330) / RSLOTS));
/** Litres burnt per real litre, so that fuel matters on a map this small. */
export const THIRST = 6;
const PARK: Drive = { throttle: 0, brake: 0, steer: 0, dir: 0, low: false, awd: true, lock: false, hand: false, on: false, parked: true };
const WHAT = ['tree', 'rock', 'prop', 'ground'] as const;
const v3 = (): V3 => ({ x: 0, y: 0, z: 0 });
const wheels = (n: number): RigWheel[] => Array.from({ length: n }, () => ({ pos: v3(), steer: 0, spin: 0, roll: 0, load: 0, slip: 0, sink: 0, contact: false, surface: 'topsoil' as const, water: 0 }));

export class OffSimImpl implements OffSim {
  region!: Region; readonly patch = new PatchImpl(); readonly ground = new Ground(this.patch); readonly solver = new Solver(); readonly winch: Winch; readonly loose: Loose; readonly dirt = new Clods();
  rigs: Rig[] = []; rig!: Rig; readonly vehicles: ParkedVehicle[] = [];
  readonly state: RigState = { spec: null as unknown as VehicleSpec, pos: v3(), quat: { x: 0, y: 0, z: 0, w: 1 }, vel: v3(), speed: 0, wheels: [], rpm: 0, engineLoad: 0, engineOn: true, gear: 0, fuel: 0, damage: 0, tilt: { pitch: 0, roll: 0 }, water: 0, mudOn: 0, stuck: 0, winch: { on: false, from: v3(), to: v3(), length: 0, tension: 0, snapped: false }, cargo: [] };
  private acc = 0; private time = 0; private gear = 0; private hitT = 0; private splashT = 0; private mudT = 0; private rolled = false; private down = 0; private dead = 0; private wetW = new Float64Array(MAXW); private safe = { x: 0, z: 0, yaw: 0, t: 0 };
  constructor(_bus: Bus, private off: OffBus) { this.winch = new Winch(this, off); this.loose = new Loose(this, off); }
  get props(): PropState[] { return this.loose.states; }
  get clods() { return this.dirt; }
  get fallen(): ReadonlySet<number> { return this.ground.fallen; }

  // ---------- set up ----------
  load(r: Region, fleet: { id: string; spec: VehicleSpec; x: number; z: number; yaw: number; fuel: number; damage: number }[], active: string, saved?: Uint8Array): void {
    this.region = r; this.ground.load(r); this.winch.clear(); const a = fleet.find((f) => f.id === active) ?? fleet[0]; if (!a) throw new Error('off-road: no vehicles to load');
    const ruts = saved && this.unpack(saved); this.patch.load(r, a.x, a.z, ruts); this.loose.load(r);
    this.rigs = fleet.slice(0, MAXV).map((f, i) => { const g = new Rig(f.id, f.spec, this.solver, this.ground, i); g.treeAt = this.treeAt; g.fuel = f.fuel; g.damage = f.damage; this.ground.gather(f.x, f.z, g.reach); g.place(f.x, f.z, f.yaw); return g; });
    const spot = { x: a.x, z: a.z, yaw: a.yaw }; this.rigs.forEach((g, i) => { const f = fleet[i]; let b = this.within(g, f); const w = this.walled(g, b.x, b.z, b.yaw); if (w) b = this.clear(g, b); if (w || b.x !== f.x || b.z !== f.z) { this.ground.gather(b.x, b.z, g.reach); g.place(b.x, b.z, b.yaw); } if (f.id === a.id) { spot.x = b.x; spot.z = b.z; } else { this.ground.gather(b.x, b.z, g.reach); g.settle(); g.awake = g.engineOn = false; } });
    this.acc = 0; this.take(a.id); this.rig.engineOn = this.rig.fuel > 0 && this.rig.damage < 1; this.solver.v[this.rig.o + DOFS - 1] = this.rig.spec.engine.idle * Math.PI / 30; this.safe = { ...spot, t: 0 }; this.publish();
  }
  private treeAt = (i: number, o: Float64Array): void => { const T = this.region.trees, k = i * 5; o[0] = T[k]; o[1] = this.patch.base(T[k], T[k + 1]); o[2] = Math.max(T[k + 2], 0.04); o[3] = T[k + 1]; o[4] = T[k + 4] === 2 ? 0.5 : T[k + 3] * 0.9; };
  /** [fallen count u16][fallen trees u16 each][ruts] */
  packGround(): Uint8Array { const f = [...this.ground.fallen], g = this.patch.pack(980e3 - f.length * 2), o = new Uint8Array(2 + f.length * 2 + g.length); o[0] = f.length & 255; o[1] = f.length >> 8; f.forEach((t, i) => { o[2 + i * 2] = t & 255; o[3 + i * 2] = t >> 8; }); o.set(g, 2 + f.length * 2); return o; }
  private unpack(d: Uint8Array): Uint8Array | undefined { if (d.length < 2) return; const n = d[0] | d[1] << 8, e = 2 + n * 2; if (d.length < e) return; for (let i = 0; i < n; i++) { const t = d[2 + i * 2] | d[3 + i * 2] << 8; if (t * 5 < this.region.trees.length) this.ground.fallen.add(t); } return d.subarray(e); }
  private take(id: string): void {
    this.rig = this.rigs.find((g) => g.id === id)!; const g = this.rig, s = this.state; g.awake = true; g.quiet = 0; s.wheels = wheels(g.nw); this.wetW.fill(0); this.rolled = false; this.down = 0; this.dead = 0; g.engineOn = false; this.start = 0;
    this.vehicles.length = 0; for (const q of this.rigs) if (q !== g) { const p: ParkedVehicle = { id: q.id, spec: q.spec, pos: v3(), quat: { x: 0, y: 0, z: 0, w: 1 }, fuel: q.fuel, damage: q.damage, cargo: q.loads.map((l) => l.id), mudOn: q.mudOn, wheels: wheels(q.nw) }; q.pose(p.pos, p.quat); q.wheels(p.wheels!); this.vehicles.push(p); }
  }
  enter(id: string): boolean {
    const g = this.rigs.find((q) => q.id === id); if (!g) return false; if (g === this.rig) return true; this.releaseWinch(); this.rig.engineOn = false; this.rig.stuck = 0; if (!this.patch.inside(g.x[0], g.x[2], 24)) { this.rig.awake = false; for (let k = 0; k < DOFS; k++) this.solver.v[this.rig.o + k] = 0; this.patch.jump(g.x[0], g.x[2]); }
    this.take(id); this.publish(); this.off.emit('off:enter', { vehicle: id }); return true;
  }
  private walled(g: Rig, x: number, z: number, yaw: number): boolean { return this.ground.walls.hits(x, z, yaw, g.wide + 0.25, g.fore + 0.3, g.aft + 0.3); }
  /** Brought inside the edge, bumpers and all. */
  private within(g: Rig, at: { x: number; z: number; yaw: number }): { x: number; z: number; yaw: number } {
    const s = Math.sin(at.yaw), c = Math.cos(at.yaw), fit = (v: number, f: number, l: number) => { const e = EDGE - ROOM + 0.2, w = Math.abs(l) * g.wide; return Math.max(-e + Math.max(-f * g.fore, f * g.aft) + w, Math.min(e - Math.max(f * g.fore, -f * g.aft) - w, v)); }; return { x: fit(at.x, s, c), z: fit(at.z, c, s), yaw: at.yaw };
  }
  /** The nearest spot where it stands in no building, vehicle, trunk or boulder. */
  private clear(g: Rig, at: { x: number; z: number; yaw: number }): { x: number; z: number; yaw: number } {
    for (let i = 0; i < 90; i++) {
      const d = i * 0.3, a = i * 2.4, x = at.x + Math.cos(a) * d, z = at.z + Math.sin(a) * d; const e = this.within(g, { x, z, yaw: at.yaw }); if (e.x !== x || e.z !== z || this.walled(g, x, z, at.yaw)) continue; this.ground.gather(x, z, g.reach * 0.75); let ok = true;
      for (let t = 0; t < this.ground.nt && ok; t++) if (this.region.trees[this.ground.nearT[t] * 5 + 4] !== 2) ok = false; for (let t = 0; t < this.ground.nr && ok; t++) if (this.region.rocks[this.ground.near[t] * 4 + 2] > 0.5) ok = false;
      for (const q of this.rigs) if (q !== g && Math.hypot(q.x[0] - x, q.x[2] - z) < q.reach + g.reach) ok = false; if (ok) return { x, z, yaw: at.yaw };
    } return at;
  }
  recover(to: { x: number; z: number; yaw: number }): void {
    this.releaseWinch(); const g = this.rig, at = this.within(g, to); if (!this.patch.inside(at.x, at.z, 24)) this.patch.jump(at.x, at.z); const b = this.clear(g, at);
    this.loose.clear(b.x, b.z, g.reach); this.ground.gather(b.x, b.z, g.reach); g.place(b.x, b.z, b.yaw); this.rolled = false; this.down = 0; g.drown = 0; this.safe = { ...b, t: this.time }; this.publish();
  }
  /** Put a parked vehicle somewhere else, standing on its wheels. */
  moveVehicle(id: string, to: { x: number; z: number; yaw: number }): boolean {
    const g = this.rigs.find((q) => q.id === id); if (!g) return false; const at = this.within(g, to); if (g === this.rig) { this.recover(at); return true; } if (this.winch.other === g) this.releaseWinch(); const b = this.walled(g, at.x, at.z, at.yaw) ? this.clear(g, at) : at; this.ground.gather(b.x, b.z, g.reach); this.solverTick = 0; g.place(b.x, b.z, b.yaw); g.awake = this.patch.inside(b.x, b.z, 8); if (!g.awake) g.settle(); this.publish(); return true;
  }
  setSpec(id: string, s: VehicleSpec): void { const g = this.rigs.find((q) => q.id === id); if (!g) return; g.setSpec(s); g.awake = true; g.quiet = 0; const p = this.vehicles.find((v) => v.id === id); if (p) p.spec = s; if (g === this.rig) this.publish(); }
  setFuel(l: number): void { this.rig.fuel = Math.max(0, Math.min(this.rig.spec.tank, l)); this.state.fuel = this.rig.fuel; }
  setDamage(d: number): void { this.rig.damage = Math.max(0, Math.min(1, d)); this.state.damage = this.rig.damage; }
  addProp(p: PropDef): void { this.loose.add(p); }
  removeProp(id: string): void { if (this.winch.id === id) this.releaseWinch(); this.loose.remove(id); this.publish(); }
  /** With a vehicle named, straps the thing to that one wherever both are: for putting a saved fleet back together. */
  strap(id: string, vehicle?: string): boolean { const g = vehicle === undefined ? this.rig : this.rigs.find((q) => q.id === vehicle); if (!g) return false; const ok = this.loose.strap(g, id, vehicle !== undefined); if (ok) { if (this.winch.id === id) this.releaseWinch(); this.publish(); } return ok; }
  unstrap(id: string): void { this.loose.unstrap(id, false); this.publish(); }
  anchors(max = 12): Anchor[] { return this.winch.anchors(max); }
  attachWinch(id: string): boolean { return this.winch.attach(id); }
  releaseWinch(): void { this.winch.release(); }

  // ---------- running ----------
  step(dt: number, c: OffControls): void {
    if (!(dt > 0)) return; this.acc = Math.min(this.acc + dt, 0.1); let n = 0; const g = this.rig, d = g.drive(c); this.ignition(dt, c);
    while (this.acc >= H - 1e-9) { this.acc -= H; n++; this.sub(d, c); }
    if (n) { this.watch(n * H, c); this.publish(); }
    this.patch.follow(g.x[0], g.x[2], 0.45);
  }
  private start = 0;
  /** Starting takes a moment, and not under water, without fuel or with a broken engine. */
  private ignition(dt: number, c: OffControls): void {
    const g = this.rig; const stall = (why: 'water' | 'fuel' | 'damage') => { if (g.engineOn) { g.engineOn = false; this.off.emit('off:stall', { why }); } this.start = 0; };
    if (!c.engineOn) { g.engineOn = false; this.start = 0; return; }
    if (g.drown > 0.5) { if (g.engineOn) g.damage = Math.min(1, g.damage + 0.06); stall('water'); return; } if (g.fuel <= 0) { stall('fuel'); return; } if (g.damage >= 1) { stall('damage'); return; } if (g.upright < 0.1 && this.down > 2) { g.engineOn = false; return; }
    if (!g.engineOn && g.drown === 0) { this.start += dt; if (this.start > 0.9) { g.engineOn = true; this.solver.v[g.o + DOFS - 1] = g.spec.engine.idle * 0.11; } }
  }
  private sub(d: Drive, c: OffControls): void {
    const S = this.solver, g = this.rig; this.time += H; S.begin(); let many = 0; for (const q of this.rigs) if (q.awake) many++;
    for (const q of this.rigs) if ((q.solved = q.awake)) { if (many > 1 || this.solverTick++ % 4 === 0) this.ground.gather(q.x[0], q.x[2], q.reach + 0.6); q.pre(H, q === g ? d : PARK); }
    if (this.rigs.length > 1) this.bump(); this.winch.pre(H, c); this.loose.pre(H); S.solve(12);
    for (const q of this.rigs) if (q.solved) { q.post(H); this.snapTrees(q); if (!q.finite()) { S.forget(); for (let k = 0; k < DOFS; k++) S.v[q.o + k] = 0; q.place(q === g ? this.safe.x : this.patch.ox, q === g ? this.safe.z : this.patch.oz, this.safe.yaw); continue; } if (q !== g) this.rest(q); }
    this.winch.post(H); this.loose.step(); this.dirt.step(H, this.patch);
  }
  private solverTick = 0;
  /** Parked vehicles fall asleep when still, and when the detailed ground leaves them. */
  private rest(q: Rig): void {
    const v = this.solver.v, o = q.o, e = v[o] ** 2 + v[o + 1] ** 2 + v[o + 2] ** 2 + v[o + 3] ** 2 + v[o + 4] ** 2 + v[o + 5] ** 2; q.quiet = e < 0.0009 && this.winch.other !== q ? q.quiet + H : 0;
    if (q.quiet > 1 || !this.patch.inside(q.x[0], q.x[2], 6)) { q.awake = false; for (let k = 0; k < DOFS; k++) v[o + k] = 0; }
  }
  /** Vehicles against each other: corners of one in the boxes of the other. */
  private bump(): void {
    let slot = SLOTS - 120; const A = this.rig;
    for (const B of this.rigs) {
      if (B === A || Math.hypot(A.x[0] - B.x[0], A.x[2] - B.x[2]) > A.reach + B.reach) continue; let n = 0;
      for (const [P, Q] of [[A, B], [B, A]] as const) for (const b of P.spec.boxes) for (let i = 0; i < 12 && n < 10; i++) {
        PT[0] = b.c[0] + b.h[0] * (i & 1 ? 1 : -1); PT[1] = b.c[1] + b.h[1] * (i < 8 ? (i & 2 ? 1 : -1) : 0); PT[2] = b.c[2] + b.h[2] * (i < 8 ? (i & 4 ? 1 : -1) : (i & 2 ? 0.35 : -0.35)); P.world(PT, W); const R = Q.R, dx = W[0] - Q.x[0], dy = W[1] - Q.x[1], dz = W[2] - Q.x[2];
        for (const t of Q.spec.boxes) {
          const l = [R[0] * dx + R[3] * dy + R[6] * dz + Q.com[0] - t.c[0], R[1] * dx + R[4] * dy + R[7] * dz + Q.com[1] - t.c[1], R[2] * dx + R[5] * dy + R[8] * dz + Q.com[2] - t.c[2]]; let best = 9, k = 0; for (let a = 0; a < 3; a++) { const p = t.h[a] - Math.abs(l[a]); if (p < best) { best = p; k = a; } } if (best <= 0) continue;
          const s = Math.sign(l[k]) || 1; if (!B.awake) { B.awake = true; B.quiet = 0; break; } P.contact(slot + n * 3, H, R[k] * s, R[3 + k] * s, R[6 + k] * s, W[0], W[1], W[2], Math.min(best, 0.15), 0.4, Q); n++; P.velAt(W[0], W[1], W[2], U); Q.velAt(W[0], W[1], W[2], V); const vn = -((U[0] - V[0]) * R[k] + (U[1] - V[1]) * R[3 + k] + (U[2] - V[2]) * R[6 + k]) * s; if (vn > A.hitV && vn > 0.8) { A.hitV = vn; A.hitWhat = 2; A.hitP.x = W[0]; A.hitP.y = W[1]; A.hitP.z = W[2]; } break;
        }
      }
      slot += 30; if (slot > SLOTS - 40) break;
    }
  }
  private snapTrees(q: Rig): void {
    for (let i = 0; i < q.tn; i++) { const t = q.tree[i], r = this.region.trees[t * 5 + 2], F = this.solver.lam[q.trow[i]] / H; if (r < SNAP && F >= snapForce(Math.max(r, 0.04))) this.fell(t, { x: q.tpos[i * 3], y: q.tpos[i * 3 + 1], z: q.tpos[i * 3 + 2] }); }
  }
  fell(t: number, pos: V3): void { if (this.ground.fallen.has(t)) return; this.ground.fallen.add(t); this.solverTick = 0; this.off.emit('off:treeSnap', { pos, index: t }); }

  private watch(dt: number, c: OffControls): void {
    const g = this.rig, e = g.spec.engine, off = this.off; this.hitT -= dt; this.splashT -= dt; this.mudT -= dt;
    if (g.engineOn) g.fuel = Math.max(0, g.fuel - g.spec.burn / 3600 * THIRST * (0.06 + 0.94 * g.engineLoad * Math.min(1, g.rpmW / (e.max * Math.PI / 30))) * dt);
    // knocks
    if (g.hitV > 0) { const v = g.hitV; if (v > 3) g.damage = Math.min(1, g.damage + Math.min(0.5, 0.0045 * (v - 3) ** 2 + 0.006 * (v - 3))); if (this.hitT <= 0 && v > 0.9) { this.hitT = 0.25; off.emit('off:hit', { pos: { ...g.hitP }, energy: 0.5 * Math.min(g.mass, 3000) * v * v, what: WHAT[g.hitWhat] }); } g.hitV = 0; }
    // stuck: asking for movement, wheels or engine working, going nowhere
    const ask = !g.held && c.throttle > 0.3 && c.direction !== 0 && g.engineOn && !c.handbrake && c.brake < 0.1, sp = Math.hypot(this.solver.v[g.o], this.solver.v[g.o + 2]); g.stuck = Math.max(0, Math.min(1, g.stuck + (ask && sp < 0.35 ? dt / 1.8 : sp > 0.9 ? -dt / 0.5 : ask ? 0 : -dt / 6)));
    // dirt and spray
    let mud = 0, deep = 0; for (let w = 0; w < g.nw; w++) {
      const h = w * 3, sl = Math.abs(g.slip[w]) * Math.abs(this.solver.v[g.o + 6 + MAXW + w]) * g.wr[w]; if (g.kind[w] === MUD && g.con[w]) mud += Math.min(1, g.sink[w] * 3) * (0.1 * Math.abs(g.speed) + 0.25 * sl);
      if (g.con[w] && sl > 1.2 && g.wet[w] < 0.3) this.dirt.throwFrom(g, w, sl, dt, () => this.ground.rnd());
      const was = this.wetW[w], now = g.wet[w]; deep = Math.max(deep, now); this.wetW[w] = now; if (now > 0.08 && this.splashT <= 0 && (was <= 0.08 || Math.abs(g.speed) > 2)) { this.splashT = was <= 0.08 ? 0.15 : 0.3; off.emit('off:splash', { pos: { x: g.hub[h], y: g.hub[h + 1] - g.wr[w] + now, z: g.hub[h + 2] }, speed: Math.abs(g.speed) }); }
      if (g.kind[w] === MUD && sl > 1.5 && g.con[w] && this.mudT <= 0) { this.mudT = 0.18; off.emit('off:mud', { pos: { x: g.hub[h], y: g.hub[h + 1] - g.wr[w], z: g.hub[h + 2] }, amount: Math.min(1, sl / 8) }); }
    }
    g.mudOn = Math.max(0, Math.min(1, g.mudOn + mud * dt * 0.05 - (deep > 0.35 ? dt * 0.06 * deep : 0) - (this.region.weather === 'rain' ? dt * 0.002 : 0)));
    if (g.gear !== this.gear) { this.gear = g.gear; off.emit('off:gear', { gear: g.gear }); }
    if (g.upright < 0.45) { this.down += dt; if (!this.rolled && (this.down > 0.8 || g.upright < 0.1)) { this.rolled = true; off.emit('off:rollover', {}); } } else { this.down = 0; if (g.upright > 0.8) this.rolled = false; if (g.upright > 0.9 && this.time - this.safe.t > 2) this.safe = { x: g.x[0], z: g.x[2], yaw: Math.atan2(g.R[2], g.R[8]), t: this.time }; }
    this.loose.strain(dt);
  }
  publish(): void {
    const s = this.state; this.rig.publish(s); s.cargo = this.rig.loads.length === s.cargo.length && this.rig.loads.every((l, i) => l.id === s.cargo[i]) ? s.cargo : this.rig.loads.map((l) => l.id); this.winch.publish(s.winch); s.cargoStrain = this.rig.loads.length ? Math.min(1, this.loose.strainNow) : 0; this.loose.publish();
    for (const p of this.vehicles) { const q = this.rigs.find((r) => r.id === p.id)!; q.pose(p.pos, p.quat); p.fuel = q.fuel; p.damage = q.damage; p.mudOn = q.mudOn; if (p.wheels!.length !== q.nw) p.wheels = wheels(q.nw); q.wheels(p.wheels!); if (p.cargo.length !== q.loads.length) p.cargo = q.loads.map((l) => l.id); }
  }
}
const PT = [0, 0, 0], W = new Float64Array(3), U = new Float64Array(6), V = new Float64Array(6);
export async function createOffSim(bus: Bus, off: OffBus): Promise<OffSim> { await Loose.ready(); return new OffSimImpl(bus, off); }
