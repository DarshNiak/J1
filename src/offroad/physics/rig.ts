/**
 * One vehicle: a sprung chassis, a hub per wheel that slides on its suspension, wheel spins and the engine, all solved together.
 * Tyres hold the ground through brush springs; soft ground carries only so much, so heavy or spinning wheels sink, and what they
 * sink into has to be pushed out of the way.
 */
import { SOILS, type Quat, type V3 } from '../../contracts';
import { qmat } from '../../physics/props';
import { SP } from '../../physics/soil';
import type { OffControls, RigState, RigWheel, VehicleSpec } from '../contracts';
import { allowed, BAND, EDGE, ROOM } from './edge';
import { DIG, MUD, Q0, QZ, type Ground } from './ground';
import type { Body, Solver } from './solver';

const G = 9.81, INF = Infinity;
export const MAXW = 8, DOFS = 6 + 2 * MAXW + 1, MAXP = 40, MAXC = 14, RSLOTS = 8 * MAXW + 16 + 3 * MAXP + 60 + 3 * MAXC + 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** Trunks thinner than this break, at this push at bumper height. */
export const SNAP = 0.07, snapForce = (r: number): number => 6.5e7 * r * r * r;
/** One thing strapped on: mass and where it sits in the vehicle frame. */
export interface Load { id: string; mass: number; p: [number, number, number] }
const ANG = Array.from({ length: 9 }, (_, i) => (i - 4) * 0.33), SA = ANG.map(Math.sin), CA = ANG.map(Math.cos);
export interface Drive { throttle: number; brake: number; steer: number; dir: -1 | 0 | 1; low: boolean; awd: boolean; lock: boolean; hand: boolean; on: boolean; parked: boolean }

export class Rig implements Body {
  nw = 0; o = 0; s0 = 0;
  x = new Float64Array(3); q = new Float64Array([0, 0, 0, 1]); R = new Float64Array(9);
  com = new Float64Array(3); iM = 0; iU = 0; ux = 0; uy = 1; uz = 0; iI = new Float64Array(9); private ii = new Float64Array(3);
  mass = 1; private m0 = 1; loads: Load[] = [];
  fuel = 0; damage = 0; rpmW = 0; engineOn = true; engineLoad = 0; gear = 0; private shiftT = 0; private holdT = 0; private foot = 0; awake = true; /** took part in this substep */ solved = false; quiet = 0;
  // per wheel: fixed
  private wl = new Float64Array(MAXW); wz = new Float64Array(MAXW); wr = new Float64Array(MAXW); ww = new Float64Array(MAXW); private p0 = new Float64Array(MAXW); private kt = new Float64Array(MAXW); private mate = new Int32Array(MAXW); private mw = new Float64Array(MAXW); private st0 = new Float64Array(MAXW); private ax = new Int32Array(MAXW); private drv = new Uint8Array(MAXW);
  // per wheel: moving
  s = new Float64Array(MAXW); steerA = new Float64Array(MAXW); hub = new Float64Array(MAXW * 3); load = new Float64Array(MAXW); slip = new Float64Array(MAXW); sink = new Float64Array(MAXW); con = new Uint8Array(MAXW); kind = new Uint8Array(MAXW); wet = new Float64Array(MAXW); roll = new Float64Array(MAXW);
  private bx = new Float64Array(MAXW); private by = new Float64Array(MAXW); private cp = new Float64Array(MAXW * 3); private cn = new Float64Array(MAXW * 3); private fw = new Float64Array(MAXW * 3); private hc = new Float64Array(MAXW); private fc = new Float64Array(MAXW); private len = new Float64Array(MAXW); private bog = new Float64Array(MAXW); private slipV = new Float64Array(MAXW); private doze = new Float64Array(MAXW);
  private rn = new Int32Array(MAXW); private kx = new Float64Array(MAXW); private ky = new Float64Array(MAXW);
  /** Outline seen from above: half width, ahead, behind. */
  wide = 1; fore = 2; aft = 2;
  steer = 0; zc = 0; reach = 3; mudOn = 0; hull = 0; speed = 0; stuck = 0; hitV = 0; readonly hitP: V3 = { x: 0, y: 0, z: 0 }; hitWhat = 0; drown = 0; cargoG = new Float64Array(3);
  // body contact points
  private bp: [number, number, number][] = []; private ba = 0;
  private ve = new Float64Array(6);
  constructor(readonly id: string, public spec: VehicleSpec, private S: Solver, private g: Ground, index: number) { this.o = index * DOFS; this.s0 = index * RSLOTS; this.setSpec(spec); this.rpmW = spec.engine.idle * Math.PI / 30; }

  setSpec(s: VehicleSpec): void {
    this.spec = s; const n = this.nw = s.axles.length * 2; let mh = 0, fz = 0, nf = 0;
    s.axles.forEach((a, i) => { for (let k = 0; k < 2; k++) { const w = i * 2 + k; this.wl[w] = k ? -a.halfTrack : a.halfTrack; this.wz[w] = a.z; this.wr[w] = a.radius; this.ww[w] = a.width * (a.dual ? 1.9 : 1); this.mw[w] = a.mass / 2; this.ax[w] = i; this.drv[w] = a.driven === 'always' ? 2 : a.driven === 'awd' ? 1 : 0; this.mate[w] = -1; } mh += a.mass; if (!a.steer) { fz += a.z; nf++; } });
    this.zc = nf ? fz / nf : s.axles[s.axles.length - 1].z; this.m0 = s.mass;
    // static loads: axle groups close together share equally, front group against rear group
    const ms = s.mass - mh, f: number[] = [], r: number[] = []; s.axles.forEach((a, i) => (a.z > s.com[2] ? f : r).push(i)); const mid = (l: number[]) => l.reduce((t, i) => t + s.axles[i].z, 0) / Math.max(1, l.length), zf = mid(f), zr = mid(r), front = ms * G * (s.com[2] - zr) / (zf - zr);
    for (let w = 0; w < n; w++) { const F = f.includes(this.ax[w]); this.p0[w] = (F ? front / f.length : (ms * G - front) / r.length) / 2; this.st0[w] = this.p0[w] + this.mw[w] * G; this.kt[w] = this.st0[w] / (0.055 * this.wr[w]); }
    for (let w = 0; w < n; w++) for (let u = 0; u < n; u++) if (u !== w && u % 2 === w % 2 && Math.abs(this.wz[u] - this.wz[w]) < 1.7 && !s.axles[this.ax[w]].steer && !s.axles[this.ax[u]].steer) this.mate[w] = u;
    this.bp.length = 0; s.boxes.forEach((b, i) => { for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) this.bp.push([b.c[0] + sx * b.h[0], b.c[1] + sy * b.h[1], b.c[2] + sz * b.h[2]]); if (!i) for (const sx of [-0.9, 0.9]) for (const sz of [-0.62, -0.2, 0.2, 0.62]) this.bp.push([b.c[0] + sx * b.h[0], b.c[1] - b.h[1], b.c[2] + sz * b.h[2]]); });
    this.bp.length = Math.min(this.bp.length, MAXP); this.ba = 4 * s.boxes[0].h[0] * s.boxes[0].h[2] / 12; this.reach = Math.max(...s.boxes.map((b) => Math.hypot(Math.abs(b.c[2]) + b.h[2], b.h[0]))) + 0.5;
    this.wide = Math.max(...s.boxes.map((b) => Math.abs(b.c[0]) + b.h[0]), ...s.axles.map((a, i) => a.halfTrack + this.ww[i * 2] / 2)); this.fore = Math.max(...s.boxes.map((b) => b.c[2] + b.h[2])); this.aft = Math.max(...s.boxes.map((b) => b.h[2] - b.c[2]));
    const S = this.S; for (let w = 0; w < n; w++) { S.im[this.o + 6 + w] = 1 / this.mw[w]; S.im[this.o + 6 + MAXW + w] = 1 / (0.45 * this.mw[w] * this.wr[w] ** 2); } S.im[this.o + DOFS - 1] = 1 / (0.0009 * s.engine.torque * (s.class === 'scout' ? 0.9 : 1.3));
    this.weigh();
  }
  /** Mass, balance and inertia with what is on the bed. */
  weigh(): void {
    const s = this.spec, R = this.R, old = [this.com[0], this.com[1], this.com[2]]; let m = s.mass, x = s.com[0] * m, y = s.com[1] * m, z = s.com[2] * m; for (const l of this.loads) { m += l.mass; x += l.mass * l.p[0]; y += l.mass * l.p[1]; z += l.mass * l.p[2]; }
    x /= m; y /= m; z /= m; let ix = s.inertia[0], iy = s.inertia[1], iz = s.inertia[2]; const add = (k: number, a: number, b: number, c: number) => { ix += k * (b * b + c * c); iy += k * (a * a + c * c); iz += k * (a * a + b * b); };
    add(s.mass, s.com[0] - x, s.com[1] - y, s.com[2] - z); for (const l of this.loads) add(l.mass, l.p[0] - x, l.p[1] - y, l.p[2] - z);
    let mh = 0; for (let w = 0; w < this.nw; w++) mh += this.mw[w]; this.mass = m; this.iM = 1 / m; this.iU = 1 / (m - mh); this.ii.set([1 / ix, 1 / iy, 1 / iz]);
    const d = [x - old[0], y - old[1], z - old[2]]; for (let k = 0; k < 3; k++) this.x[k] += R[k * 3] * d[0] + R[k * 3 + 1] * d[1] + R[k * 3 + 2] * d[2]; this.com.set([x, y, z]);
  }
  /** Frame point to world. */
  world(p: ArrayLike<number>, o: Float64Array): Float64Array { const R = this.R, a = p[0] - this.com[0], b = p[1] - this.com[1], c = p[2] - this.com[2]; for (let k = 0; k < 3; k++) o[k] = this.x[k] + R[k * 3] * a + R[k * 3 + 1] * b + R[k * 3 + 2] * c; return o; }
  velAt(x: number, y: number, z: number, o: Float64Array): void { const v = this.S.v, b = this.o; x -= this.x[0]; y -= this.x[1]; z -= this.x[2]; o[0] = v[b] + v[b + 4] * z - v[b + 5] * y; o[1] = v[b + 1] + v[b + 5] * x - v[b + 3] * z; o[2] = v[b + 2] + v[b + 3] * y - v[b + 4] * x; }
  impulse(x: number, y: number, z: number, jx: number, jy: number, jz: number): void {
    const v = this.S.v, b = this.o, I = this.iI; v[b] += jx * this.iM; v[b + 1] += jy * this.iM; v[b + 2] += jz * this.iM; x -= this.x[0]; y -= this.x[1]; z -= this.x[2]; const a = y * jz - z * jy, c = z * jx - x * jz, d = x * jy - y * jx;
    v[b + 3] += I[0] * a + I[1] * c + I[2] * d; v[b + 4] += I[3] * a + I[4] * c + I[5] * d; v[b + 5] += I[6] * a + I[7] * c + I[8] * d;
    const u = (jx * this.ux + jy * this.uy + jz * this.uz) * this.iM; for (let w = 0; w < this.nw; w++) v[b + 6 + w] += u;
  }
  private basis(): void {
    const R = this.R, q = this.q, I = this.iI, i = this.ii; qmat(q[0], q[1], q[2], q[3], R, 0); this.ux = R[1]; this.uy = R[4]; this.uz = R[7];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) I[a * 3 + b] = R[a * 3] * R[b * 3] * i[0] + R[a * 3 + 1] * R[b * 3 + 1] * i[1] + R[a * 3 + 2] * R[b * 3 + 2] * i[2];
  }
  /** Stand it on the ground at a spot, lying with the slope under its wheels. */
  place(x: number, z: number, yaw: number): void {
    const S = this.S, n = this.nw, sy = Math.sin(yaw), cy = Math.cos(yaw); let mz = 0, sh = 0, zz = 0, zh = 0, xx = 0, xh = 0; const h: number[] = [];
    for (let w = 0; w < n; w++) mz += this.wz[w] / n; for (let w = 0; w < n; w++) { const a = this.wl[w], b = this.wz[w]; h[w] = this.g.at(x + a * cy + b * sy, z - a * sy + b * cy) - 0.02; sh += h[w] / n; } for (let w = 0; w < n; w++) { const b = this.wz[w] - mz, a = this.wl[w]; zz += b * b; zh += b * h[w]; xx += a * a; xh += a * h[w]; }
    const pz = zh / zz, px = xh / xx, l = 1 / Math.hypot(pz, px, 1); // plane h = c + px X + pz Z in the yawed frame
    const ul = [-px * l, l, -pz * l], up = [ul[0] * cy + ul[2] * sy, ul[1], -ul[0] * sy + ul[2] * cy], f0 = [sy, 0, cy], d = f0[0] * up[0] + f0[2] * up[2], f = [f0[0] - up[0] * d, -up[1] * d, f0[2] - up[2] * d], fl = 1 / Math.hypot(f[0], f[1], f[2]); f[0] *= fl; f[1] *= fl; f[2] *= fl;
    const a = [up[1] * f[2] - up[2] * f[1], up[2] * f[0] - up[0] * f[2], up[0] * f[1] - up[1] * f[0]], M = [a[0], up[0], f[0], a[1], up[1], f[1], a[2], up[2], f[2]], t = M[0] + M[4] + M[8], q = this.q;
    if (t > 0) { const s = 2 * Math.sqrt(t + 1); q.set([(M[7] - M[5]) / s, (M[2] - M[6]) / s, (M[3] - M[1]) / s, s / 4]); } else if (M[0] > M[4] && M[0] > M[8]) { const s = 2 * Math.sqrt(1 + M[0] - M[4] - M[8]); q.set([s / 4, (M[1] + M[3]) / s, (M[2] + M[6]) / s, (M[7] - M[5]) / s]); } else if (M[4] > M[8]) { const s = 2 * Math.sqrt(1 + M[4] - M[0] - M[8]); q.set([(M[1] + M[3]) / s, s / 4, (M[5] + M[7]) / s, (M[2] - M[6]) / s]); } else { const s = 2 * Math.sqrt(1 + M[8] - M[0] - M[4]); q.set([(M[2] + M[6]) / s, (M[5] + M[7]) / s, s / 4, (M[3] - M[1]) / s]); }
    this.basis(); const y = sh - pz * mz, c = this.com, R = this.R; for (let k = 0; k < 3; k++) this.x[k] = [x, y, z][k] + R[k * 3] * c[0] + R[k * 3 + 1] * c[1] + R[k * 3 + 2] * c[2];
    S.v.fill(0, this.o, this.o + DOFS - 1); for (const a of [this.s, this.bx, this.by, this.load, this.slip, this.slipV, this.doze]) a.fill(0); this.steer = 0; this.steerA.fill(0); this.awake = true; this.quiet = 0; this.speed = 0; this.stuck = 0; this.hitV = 0; S.v[this.o + DOFS - 1] = this.engineOn ? this.spec.engine.idle * Math.PI / 30 : 0; this.hubs();
  }
  private hubs(): void { const R = this.R, c = this.com; for (let w = 0; w < this.nw; w++) { const a = this.wl[w] - c[0], b = this.wr[w] + this.s[w] - c[1], d = this.wz[w] - c[2]; for (let k = 0; k < 3; k++) this.hub[w * 3 + k] = this.x[k] + R[k * 3] * a + R[k * 3 + 1] * b + R[k * 3 + 2] * d; } }
  /** Left standing without being worked out: let the wheels at least follow the ground. */
  settle(): void { const R = this.R; for (let w = 0; w < this.nw; w++) { const h = w * 3, y = this.hub[h + 1] - this.wr[w] * R[4]; this.s[w] = clamp(this.g.at(this.hub[h], this.hub[h + 2]) - y, -0.2, 0.15); this.load[w] = this.st0[w]; this.con[w] = 1; this.sink[w] = 0; this.kind[w] = this.g.p.kindAt(this.hub[h], this.hub[h + 2]); } this.hubs(); }
  get upright(): number { return this.R[4]; }

  // ---------- one substep, part 1: forces and rows ----------
  pre(dt: number, c: Drive): void {
    this.basis(); this.hubs(); const S = this.S, v = S.v, o = this.o, n = this.nw, R = this.R, sp = this.spec, s0 = this.s0, g = this.g, E = o + DOFS - 1;
    for (let k = 0; k < 3; k++) { v[o + k] += k === 1 ? -G * dt : 0; } for (let w = 0; w < n; w++) v[o + 6 + w] -= G * this.uy * dt;
    this.speed = v[o] * R[2] + v[o + 1] * R[5] + v[o + 2] * R[8];
    const vv = Math.hypot(v[o], v[o + 1], v[o + 2]), air = 0.6 * (sp.class === 'scout' ? 1.1 : 5.2) * vv * dt * this.iM; for (let k = 0; k < 3; k++) v[o + k] *= 1 - Math.min(0.1, air);
    this.edge(dt, c); this.water(dt); this.engine(dt, c);
    // steering: full wheel asks for about what the tyres can hold at this speed, and takes about half a second to get there. In a slide
    // the front wheels may also turn as far as the truck is sliding, so steering into it can catch it.
    const f = sp.axles[0], most = f.steer, base0 = Math.abs(f.z - this.zc) || 1, ay = sp.class === 'scout' ? 6.4 : 4.6, lim = 1 / (1 + this.speed * this.speed * most / (base0 * ay));
    const side = v[o] * R[0] + v[o + 1] * R[3] + v[o + 2] * R[6], skid = this.speed > 4 ? Math.atan2(side, this.speed) : 0, into = c.steer * skid > 0 ? Math.min(1 - lim, Math.abs(skid) / most) : 0;
    const aim = c.steer * (lim + into), back = Math.abs(aim) < Math.abs(this.steer) ? 1.6 : 1, rate = (1.9 * (lim + into) + 0.05) * back * dt; this.steer += clamp(aim - this.steer, -rate, rate);
    for (let w = 0; w < n; w++) { const a = sp.axles[this.ax[w]]; if (!a.steer) continue; const base = Math.tan(this.steer * a.steer), L = Math.abs(a.z - this.zc) || 1; this.steerA[w] = Math.atan(base / (1 - base * this.wl[w] / L)); }
    for (let w = 0; w < n; w++) this.wheel(w, dt, c);
    // diffs: open unless locked; the centre clutch ties the front axles to the rear ones
    const sw = o + 6 + MAXW, hard = 1 / (dt * (sp.class === 'scout' ? 2500 : 16e3)), lsd = sp.engine.torque * 0.5; let nA = 0, nF = 0; for (let w = 0; w < n; w++) { if (this.drv[w] === 2) nA++; if (this.drv[w] === 1) nF++; }
    for (let w = 0; w < n; w += 2) { if (!this.drv[w] || (this.drv[w] === 1 && !c.awd)) continue; const lim = c.lock ? INF : lsd * dt, r = S.row(s0 + 7 * MAXW + (w >> 1), 0, hard, -lim, lim); S.dof(r, sw + w, 1); S.dof(r, sw + w + 1, -1); }
    let last = -1; for (let w = 0; w < n; w += 2) if (this.drv[w] === 2) { if (last >= 0) { const lim = c.lock ? INF : lsd * 2 * dt, r = S.row(s0 + 7 * MAXW + 4 + (w >> 1), 0, hard, -lim, lim); S.dof(r, sw + w, 0.5); S.dof(r, sw + w + 1, 0.5); S.dof(r, sw + last, -0.5); S.dof(r, sw + last + 1, -0.5); } last = w; }
    if (c.awd && nF && nA) { const r = S.row(s0 + 7 * MAXW + 8, 0, hard * 2, -INF, INF); for (let w = 0; w < n; w++) if (this.drv[w] === 1) S.dof(r, sw + w, 1 / nF); else if (this.drv[w] === 2) S.dof(r, sw + w, -1 / nA); }
    if (this.gear && nA) {
      const e = sp.engine, mx = e.max * Math.PI / 30, rat = this.ratio(this.gear), we = v[E]; let m = 0; for (let w = 0; w < n; w++) if (this.drv[w] === 2) m += v[sw + w] / nA; const sl = we - m * rat;
      let k = e.torque / (0.42 * mx) * clamp(1.5 * Math.max(we, Math.abs(m * rat)) / mx, 0.25, 1.35); if (sl < 0.16 * mx && Math.abs(m * rat) > 0.3 * mx) k *= 5; if (c.low) k *= 2.2; if (this.shiftT > 0) k *= 0.08; if (!this.engineOn) k *= 0.5;
      const r = S.row(s0 + 7 * MAXW + 9, 0, 1 / (dt * k), -3 * e.torque * dt, 3 * e.torque * dt); S.dof(r, E, 1); for (let w = 0; w < n; w++) if (this.drv[w] === 2) S.dof(r, sw + w, -rat / nA);
    }
    this.belly(dt, g); this.trees(dt); this.walls(dt);
  }
  private ratio(g: number): number { const s = this.spec, r = s.axles[s.axles.length - 1].radius, mx = s.engine.max * Math.PI / 30; return g > 0 ? mx * r / (s.gears[g - 1] / 3.6) : -mx * r / (s.reverse / 3.6); }
  private engine(dt: number, c: Drive): void {
    const S = this.S, E = this.o + DOFS - 1, e = this.spec.engine, k = Math.PI / 30, mx = e.max * k, idle = e.idle * k; let we = S.v[E]; const n = this.spec.gears.length, sp = this.speed;
    // gears: L is for the low range, the rest shift by themselves
    this.shiftT -= dt; this.holdT -= dt; let g = this.gear; const want = c.dir; let thr = this.engineOn ? c.throttle * this.cut : 0; this.foot += (thr - this.foot) * Math.min(1, dt / 0.5);
    if (want === 0) g = 0; else if (want < 0) { g = sp < 1.5 ? -1 : 0; } else if (g < 1) g = sp > -1.5 ? (c.low ? 1 : Math.min(2, n)) : 0;
    if (want > 0 && g > 0) {
      if (c.low) { if (g > 1 && sp < this.spec.gears[0] / 3.6 * 1.05) g = 1; else if (g > 1 && this.holdT < 0 && sp < this.spec.gears[g - 2] / 3.6 * 0.95) g--; }
      else if (g === 1) g = 2; else if (this.holdT < 0) {
        // both decisions look at the lower gear of the pair, with a gap between them that no throttle setting closes
        const at = (q: number) => sp / (this.spec.gears[q - 1] / 3.6), t = this.foot; if (g < n && at(g) > 0.58 + 0.32 * t && Math.abs(this.slipMax) < 2.5) g++; else if (g > 2 && at(g - 1) < 0.34 + 0.22 * t) g--;
      }
    }
    if (want * sp < -1.5) thr = 0; // rolling the wrong way: the pedal brakes instead, see wheel()
    if (g !== this.gear) { if (g > 1 && this.gear > 0) this.shiftT = 0.22; this.holdT = g < this.gear ? 2 : 1; this.gear = g; }
    const r = we / mx; let T = 0;
    if (this.engineOn) {
      const full = Math.min(e.torque * Math.min(1, 0.62 + 1.3 * Math.max(0, r - 0.18)), e.power / Math.max(we, 10)) * clamp((1.05 - r) / 0.06, 0, 1) * (1 - 0.45 * this.damage);
      const keep = clamp((idle - we) * e.torque / 12, 0, e.torque * 0.7), ask = Math.max(full * thr * (this.shiftT > 0 ? 0.3 : 1), keep); T = ask - (ask > keep ? 0.05 : 0.05 + 0.3 * (1 - thr) * r) * e.torque; if (T < 0 && we < idle) T = 0; this.engineLoad += (clamp(ask / Math.max(1, full), 0, 1) - this.engineLoad) * Math.min(1, 8 * dt);
    } else { T = -0.35 * e.torque; this.engineLoad = 0; }
    we = Math.max(0, we + T * S.im[E] * dt); S.v[E] = we; this.rpmW = we;
  }
  private slipMax = 0;
  /** Buoyancy, drag and the river's push. Bodies leak, so they only half float. */
  private water(dt: number): void {
    const p = this.g.p, sp = this.spec, R = this.R; this.hull = 0; const lv = p.waterAt(this.x[0], this.x[2]), any = lv > -900 || p.waterAt(this.hub[0], this.hub[2]) > -900 || p.waterAt(this.hub[(this.nw - 1) * 3], this.hub[(this.nw - 1) * 3 + 2]) > -900; if (!any) { this.wet.fill(0); this.drown = 0; return; }
    const P = TMP, L = TMP2, V = TMP3, fl = FLOW, j = 1000 * G * dt;
    for (let w = 0; w < this.nw; w++) {
      const h = w * 3, l = p.waterAt(this.hub[h], this.hub[h + 2]), r = this.wr[w], d = clamp(l - this.hub[h + 1] + r, 0, 3); this.wet[w] = l > -900 ? d : 0; if (this.wet[w] <= 0) continue;
      const f = Math.min(1, d / (2 * r)), vol = Math.PI * r * r * this.ww[w] * 0.55 * f; this.S.v[this.o + 6 + w] += vol * j / this.mw[w] * this.uy * 0.9;
      this.velAt(this.hub[h], this.hub[h + 1], this.hub[h + 2], V); p.flowAt(this.hub[h], this.hub[h + 2], fl); const ax = V[0] - fl.x, az = V[2] - fl.z, k = Math.min(0.5 * 1000 * 0.9 * r * 1.3 * f * r * Math.hypot(ax, az) * dt, 0.1 * this.mass); this.impulse(this.hub[h], this.hub[h + 1], this.hub[h + 2], -ax * k, 0, -az * k);
    }
    for (let b = 0; b < sp.boxes.length; b++) {
      const B = sp.boxes[b], h = B.h, tall = Math.abs(R[3]) * h[0] + Math.abs(R[4]) * h[1] + Math.abs(R[5]) * h[2], vol = 2 * h[0] * h[1] * h[2] * (b ? 0.3 : 0.38); let wet = 0;
      for (let q = 0; q < 4; q++) {
        L[0] = B.c[0] + (q & 1 ? 0.5 : -0.5) * h[0]; L[1] = B.c[1]; L[2] = B.c[2] + (q & 2 ? 0.5 : -0.5) * h[2]; this.world(L, P); const l = p.waterAt(P[0], P[2]); if (l < -900) continue;
        const d = l - P[1] + tall, f = clamp(d / (2 * tall), 0, 1); if (f <= 0) continue; wet += f / 4; if (!b) this.hull = Math.max(this.hull, d); this.impulse(P[0], P[1] - tall * (1 - f), P[2], 0, vol * f * j, 0);
      }
      if (!wet) continue; this.world(B.c, P); this.velAt(P[0], P[1], P[2], V); p.flowAt(P[0], P[2], fl); V[0] -= fl.x; V[2] -= fl.z;
      for (let a = 0; a < 3; a++) { const ax = R[a], ay = R[3 + a], az = R[6 + a], u = V[0] * ax + V[1] * ay + V[2] * az, area = 4 * h[(a + 1) % 3] * h[(a + 2) % 3] * wet, k = -Math.min(0.5 * 1000 * (a === 2 ? 0.75 : 1.1) * area * Math.abs(u) * dt, 0.12 * this.mass) * u; this.impulse(P[0], P[1], P[2], ax * k, ay * k, az * k); }
    }
    L[0] = 0; L[1] = sp.intake; L[2] = sp.axles[0].z; this.world(L, P); this.drown = p.waterAt(P[0], P[2]) > P[1] ? this.drown + dt : 0;
  }
  private wheel(w: number, dt: number, c: Drive): void {
    const S = this.S, v = S.v, o = this.o, g = this.g, R = this.R, h = w * 3, H = this.hub, r = this.wr[w], W = this.ww[w], a = this.spec.axles[this.ax[w]], s0 = this.s0 + w * 7, sh = o + 6 + w, ss = o + 6 + MAXW + w;
    // suspension: a solid axle is softer in roll than in heave, and a tandem pair shares its load
    const m = w ^ 1, t = this.mate[w], x = this.s[w]; let e = x + 0.28 * (this.s[m] - x); if (t >= 0) e += 0.42 * (this.s[t] - x);
    const hx = H[h], hy = H[h + 1], hz = H[h + 2]; let q = S.spring(s0, dt, a.spring, a.damper, -(e + this.p0[w] / a.spring), -0.4 * this.p0[w] * dt, INF); S.body(q, this, this.ux, this.uy, this.uz, hx, hy, hz); S.dof(q, sh, -1);
    const bump = 0.45 * a.travel, droop = 0.55 * a.travel; if (x > bump - 0.02) { q = S.spring(s0 + 1, dt, a.spring * 12, a.damper * 2, -(x - bump), 0, INF); S.body(q, this, this.ux, this.uy, this.uz, hx, hy, hz); S.dof(q, sh, -1); } else if (x < -droop + 0.02) { q = S.spring(s0 + 1, dt, a.spring * 12, a.damper * 2, -(x + droop), -INF, 0); S.body(q, this, this.ux, this.uy, this.uz, hx, hy, hz); S.dof(q, sh, -1); }
    // directions: forward along the wheel, axle to the left
    const st = this.steerA[w], cs = Math.cos(st), sn = Math.sin(st), fx = R[0] * sn + R[2] * cs, fy = R[3] * sn + R[5] * cs, fz = R[6] * sn + R[8] * cs, lx = R[0] * cs - R[2] * sn, ly = R[3] * cs - R[5] * sn, lz = R[6] * cs - R[8] * sn;
    // what is under the tyre
    const bx0 = hx - this.ux * r, bz0 = hz - this.uz * r; g.at(bx0, bz0); let hc = g.h; const fc = g.f, rockU = g.rock; let cover = hc - fc;
    { const l = 0.3 * W; g.at(bx0 + lx * l, bz0 + lz * l); const h1 = g.h, f1 = g.h - g.f; g.at(bx0 - lx * l, bz0 - lz * l); hc = (hc + h1 + g.h) / 3; cover = (cover + f1 + g.h - g.f) / 3; }
    let nx = 0, ny = 0, nz = 0, wt = 0, px = 0, py = 0, pz = 0, deep = 0, front = 0, dd = 0; const way = this.speed + 0.15 * v[ss] * r >= 0 ? 1 : -1;
    for (let i = 0; i < 9; i++) for (let k = -1; k <= 1; k++) {
      const l = k * 0.42 * W, sa = SA[i], ca = CA[i], dx = fx * sa - this.ux * ca, dy = fy * sa - this.uy * ca, dz = fz * sa - this.uz * ca, X = hx + dx * r + lx * l, Y = hy + dy * r + ly * l, Z = hz + dz * r + lz * l;
      g.at(X, Z); const top = g.h, sup = Math.min(top, g.f + cover), over = top - Math.max(sup, Y); if (i * way > 4 * way && over > 0 && Y < top) front = Math.max(front, Math.min(over, top - Y));
      const p = sup - Y; if (p <= 0) continue; const b = Math.min(p, 0.12), rd = p * Math.max(-dy, 0.3); deep = Math.max(deep, Math.min(rd, 0.14)); dd += b * Math.min(rd, 0.14); wt += b; nx -= dx * b; ny -= dy * b; nz -= dz * b; px += X * b; py += Y * b; pz += Z * b;
    }
    const kd = g.p.kindAt(bx0, bz0); this.kind[w] = kd; this.hc[w] = hc; this.fc[w] = hc - cover; this.fw[h] = fx; this.fw[h + 1] = fy; this.fw[h + 2] = fz; this.rn[w] = -1;
    const org = g.p.inside(bx0, bz0, 0.2) ? g.p.original[g.p.idx(bx0, bz0)] : hc; this.sink[w] = clamp(org - (hy - r * Math.max(0.2, this.uy)), 0, 1.5);
    { const t = kd === MUD ? clamp((org - (hc - cover) - 0.6) / 0.4, 0, 1) : 0; this.bog[w] = t * t * (3 - 2 * t); }
    // brakes and rolling resistance
    const soil = SP[kd], N = this.load[w], wrong = c.dir * this.speed < -1.5 ? c.throttle : 0; let br = Math.max(c.brake, wrong) * 1.25 * this.st0[w] * r; if (c.hand) br += (a.steer ? 0.7 : 1.05) * this.st0[w] * r; if (c.parked) br += 0.35 * (N || this.st0[w]) * r;
    q = S.row(s0 + 2, 0, 0, -(br + soil.rr * 0.35 * N * r) * dt, (br + soil.rr * 0.35 * N * r) * dt); S.dof(q, ss, 1);
    this.con[w] = wt > 0 ? 1 : 0; if (wt <= 0) { this.bx[w] = this.by[w] = 0; this.doze[w] = 0; this.slip[w] = clamp(v[ss] * r / 3, -1, 1); this.slipV[w] = v[ss] * r - this.speed; return; }
    let l = Math.hypot(nx, ny, nz); if (l < 1e-9) { nx = this.ux; ny = this.uy; nz = this.uz; l = 1; } nx /= l; ny /= l; nz /= l; px /= wt; py /= wt; pz /= wt; const pen = 0.5 * deep + 0.5 * dd / wt;
    // put the contact where the tyre really touches: below the hub along the normal
    px = 0.5 * px + 0.5 * (hx - nx * r); py = 0.5 * py + 0.5 * (hy - ny * r); pz = 0.5 * pz + 0.5 * (hz - nz * r);
    this.cp[h] = px; this.cp[h + 1] = py; this.cp[h + 2] = pz; this.cn[h] = nx; this.cn[h + 1] = ny; this.cn[h + 2] = nz;
    const plan = (row: number, x: number, y: number, z: number, X: number, Y: number, Z: number) => { const u = x * this.ux + y * this.uy + z * this.uz; S.body(row, this, x - this.ux * u, y - this.uy * u, z - this.uz * u, X, Y, Z); S.dof(row, sh, u); };
    const kt = this.kt[w], rn = S.spring(s0 + 3, dt, kt, 0.06 * kt / 10, -pen, 0, INF); plan(rn, nx, ny, nz, px, py, pz); this.rn[w] = rn;
    let d = fx * nx + fy * ny + fz * nz, tx = fx - nx * d, ty = fy - ny * d, tz = fz - nz * d; d = 1 / (Math.hypot(tx, ty, tz) || 1); tx *= d; ty *= d; tz *= d; const sx = ny * tz - nz * ty, sy = nz * tx - nx * tz, sz = nx * ty - ny * tx;
    // grip: by soil, tyre and how fast it is spinning; mud holds little until the tyre reaches firm ground below it
    const mud = this.spec.tyre.mud, sv = Math.abs(this.slipV[w]), firm = kd === MUD ? clamp(1 - cover / 0.12, 0, 1) : 1; let mu: number;
    if (kd === MUD) mu = (0.3 + 0.2 * mud) * (1 - firm) + (0.4 + 0.17 * mud) * firm; else mu = soil.mu * (kd < 3 ? 0.93 + 0.14 * mud : 1.03 - 0.1 * mud); mu *= 1 - 0.25 * this.bog[w]; if (this.wet[w] > 0.05) mu *= 0.85; if (rockU) mu = 0.72;
    mu *= this.spec.tyre.grip * (1 - (kd === MUD ? 0.3 : 0.2) * Math.min(1, sv / 5));
    mu *= this.ax[w] ? 1 + 0.07 * clamp((Math.abs(this.speed) - 7) / 7, 0, 1) : 1; // the rear holds on a little longer at speed, so it runs wide rather than round
    const k0 = Math.max(this.load[w], 0.4 * this.st0[w]), kx = this.kx[w] = 11 * k0 / 0.25, fast = clamp((Math.abs(this.speed) - 7) / 7, 0, 1), ky = this.ky[w] = 6.5 * (this.ax[w] ? 1 + 0.3 * fast : 1 - 0.1 * fast) * k0 / 0.3, dec = 1 / (1 + Math.abs(v[ss] * r) * dt / 0.28);
    q = S.spring(s0 + 4, dt, kx, kx * 0.012, this.bx[w] * dec, -INF, INF); plan(q, tx, ty, tz, px, py, pz); S.dof(q, ss, -r);
    const q2 = S.spring(s0 + 5, dt, ky, ky * 0.02, this.by[w] * dec, -INF, INF); plan(q2, sx, sy, sz, px, py, pz);
    const z = this.sink[w], walls = kd === MUD ? 9e3 * r * Math.min(z, 0.6) : 0; S.pair(q, rn, mu, 0, walls * dt);
    // the soil in front has to be shoved aside
    const wall = Math.min(front, kd === MUD ? 0.4 : 0.6), push = (kd === MUD ? 230e3 : 90e3) * W * wall * wall + (kd === MUD ? 1.5e3 * W * wall + 0.11 * this.bog[w] * this.load[w] : 0) + (kd === MUD ? 900 * W * Math.min(z, 1) * Math.abs(this.speed) : 0); this.doze[w] = push;
    if (push > 1) { q = S.row(s0 + 6, 0, 0, -push * dt, push * dt); S.body(q, this, R[2], R[5], R[8], hx, hy - 0.5 * r, hz); }
    this.len[w] = clamp(2 * Math.sqrt(2 * r * (pen + 0.6 * Math.max(0, hc - (hc - cover) > 0.01 ? org - hc : 0)) + 0.001), 0.16, 1.6 * r);
  }
  /** Chassis, cab, load and axle housings on the ground. Mud carries a belly only so far, and drags on it. */
  private belly(dt: number, g: Ground): void {
    const S = this.S, P = TMP, s1 = this.s0 + 8 * MAXW + 16, lowest = this.x[1] - this.reach;
    for (let i = 0; i < this.bp.length; i++) {
      const b = this.bp[i]; this.world(b, P); if (P[1] > this.x[1] + 1.5 && this.R[4] > 0.8) continue; const top = g.at(P[0], P[2]), f = g.f, rock = g.rock; if (top < P[1] || P[1] < lowest - 3) continue;
      const kd = g.p.kindAt(P[0], P[2]), deep = top - P[1]; g.slope(P[0], P[2]); let l = 1 / Math.hypot(g.gx, 1, g.gz); if (rock) { g.gx = clamp(g.gx, -3, 3); g.gz = clamp(g.gz, -3, 3); l = 1 / Math.hypot(g.gx, 1, g.gz); } const nx = -g.gx * l, ny = l, nz = -g.gz * l, firm = f - P[1] > 0 ? f - P[1] : 0, soft = deep - firm, m = this.mass / 4;
      const cap = firm > 0 && !(soft > 0.02 && firm < 0.005) ? INF : (kd === MUD ? 26e3 : 200e3) * this.ba * Math.min(1, soft / 0.06) * dt, pen = Math.min(0.15, (firm > 0 ? firm : deep) * ny), k = m * 900, r = S.spring(s1 + i * 3, dt, k, m * 45, -pen, 0, cap); S.body(r, this, nx, ny, nz, P[0], P[1], P[2]);
      const ax = ny, ay = -nx, al = 1 / Math.hypot(ax, ay), tx = ax * al, ty = ay * al, cx = -nz * ty, cy = nz * tx, cz = nx * ty - ny * tx, q = S.row(s1 + i * 3 + 1, 0, 0, -INF, INF); S.body(q, this, tx, ty, 0, P[0], P[1], P[2]); const q2 = S.row(s1 + i * 3 + 2, 0, 0, -INF, INF); S.body(q2, this, cx, cy, cz, P[0], P[1], P[2]);
      S.pair(q, r, kd === MUD && !rock ? 0.22 : 0.45, kd === MUD ? 1.5e3 * this.ba * Math.min(1, soft / 0.15) * dt : 0);
      this.velAt(P[0], P[1], P[2], this.ve); const vn = -(this.ve[0] * nx + this.ve[1] * ny + this.ve[2] * nz); if (cap === INF && vn > this.hitV && vn > 1) { this.hitV = vn; this.hitWhat = rock ? 1 : 3; this.hitP.x = P[0]; this.hitP.y = P[1]; this.hitP.z = P[2]; }
      if (kd === MUD && soft > 0.03 && Math.abs(this.speed) > 0.05) g.rut(P[0], P[2], this.R[2], this.R[8], 0.12, 0.25, top, f, 0.0015, 0, 0.3);
    }
    // axle housings hang between the wheels, a third of a wheel lower than the hub
    for (let w = 0; w < this.nw; w += 2) {
      const a = w * 3, b = a + 3, H = this.hub, x = (H[a] + H[b]) / 2, z = (H[a + 2] + H[b + 2]) / 2, y = (H[a + 1] + H[b + 1]) / 2 - 0.36 * this.wr[w], top = g.at(x, z), f = g.f, deep = top - y; if (deep <= 0) continue; const kd = g.p.kindAt(x, z), A = 1.1 * this.wl[w & ~1] * 0.34, hard = f - y > 0, s = this.s0 + 7 * MAXW + 10 + (w >> 1), m = this.mass / 6;
      const r = S.spring(s, dt, m * 700, m * 40, -Math.min(0.12, hard ? f - y : deep), 0, hard ? INF : (kd === MUD ? 24e3 : 160e3) * A * Math.min(1, deep / 0.05) * dt); S.dof(r, this.o + 6 + w, 0.5); S.dof(r, this.o + 7 + w, 0.5);
      const drag = (kd === MUD ? 20e3 : 60e3) * Math.min(deep, 0.35) * 1.2 * this.wl[w & ~1] + 0.4 * (this.housing[w >> 1] || 0), q = S.row(s + 4, 0, 0, -drag * dt, drag * dt); S.body(q, this, this.R[2], this.R[5], this.R[8], x, y, z); this.hr[w >> 1] = r + 1;
      if (Math.abs(this.speed) > 0.05 && !SP[kd].hard) g.rut(x, z, this.R[2], this.R[8], 0.12, 0.3, top, f, 0.0025, 0, 0.2);
    }
  }
  private housing = new Float64Array(4); private hr = new Int32Array(4);
  /** Trunks against the boxes and the wheels. The world snaps the thin ones afterwards. */
  tn = 0; tree = new Int32Array(16); trow = new Int32Array(16); tpos = new Float64Array(48);
  treeAt: (i: number, o: Float64Array) => void = () => {};
  private trees(dt: number): void {
    this.tn = 0; const g = this.g, T = TMP2; const s1 = this.s0 + 8 * MAXW + 16 + MAXP * 3;
    for (let q = 0; q < g.nt && this.tn < 10; q++) {
      this.treeAt(g.nearT[q], T); const rad = T[2], best = this.post1(T[0], T[1], T[3], rad, T[4]); if (best <= 0) continue; const { bx, by, bz, nx, nz } = this.tc; this.contact(s1 + this.tn * 3, dt, nx, 0, nz, bx, by, bz, Math.min(best, 0.2), 0.35); const thin = rad < SNAP; if (thin) this.S.hi[this.S.n - 3] = snapForce(rad) * 1.05 * dt; const n = this.tn++; this.tree[n] = g.nearT[q]; this.trow[n] = this.S.n - 3; this.tpos[n * 3] = bx; this.tpos[n * 3 + 1] = by; this.tpos[n * 3 + 2] = bz;
      this.velAt(bx, by, bz, this.ve); const vn = -(this.ve[0] * nx + this.ve[2] * nz) * (thin ? 0.3 : 1); if (vn > this.hitV && vn > 0.8) { this.hitV = vn; this.hitWhat = 0; this.hitP.x = bx; this.hitP.y = by; this.hitP.z = bz; }
    }
  }
  private tc = { bx: 0, by: 0, bz: 0, nx: 0, nz: 0 };
  /** How deep an upright post stands in this vehicle; where, and which way is out, go to tc. */
  private post1(tx: number, base: number, tz: number, rad: number, high: number): number {
    const R = this.R, L = TMP, sp = this.spec; if (Math.abs(R[4]) < 0.05) return 0; let best = 0, bx = 0, by = 0, bz = 0, nx = 0, nz = 0;
    const test = (cx: number, cy: number, cz: number, ex: number, ey: number, ez: number) => {
      // the trunk crosses the level of the box centre here
      L[0] = cx; L[1] = cy; L[2] = cz; this.world(L, TMP4); const y = TMP4[1]; if (y > base + high || y < base - 0.5) return; const dx = tx - TMP4[0], dz = tz - TMP4[2], a = dx * R[0] + dz * R[6], b = dx * R[1] + dz * R[7], c = dx * R[2] + dz * R[8], k = -b / R[4]; // slide along the trunk to the box's own level
      const lx = a + k * R[3], lz = c + k * R[5]; void ey; if (Math.abs(lx) > ex + rad || Math.abs(lz) > ez + rad) return; const qx = clamp(lx, -ex, ex), qz = clamp(lz, -ez, ez); let ox = lx - qx, oz = lz - qz, pen: number;
      const d = Math.hypot(ox, oz); if (d > 1e-6) { pen = rad - d; ox /= d; oz /= d; } else { const ax = ex - Math.abs(lx), az = ez - Math.abs(lz); if (ax < az) { ox = Math.sign(lx) || 1; oz = 0; pen = ax + rad; } else { ox = 0; oz = Math.sign(lz) || 1; pen = az + rad; } }
      if (pen <= best) return; best = pen; L[0] = cx + qx; L[1] = cy; L[2] = cz + qz; this.world(L, TMP4); bx = TMP4[0]; by = TMP4[1]; bz = TMP4[2]; nx = R[0] * ox + R[2] * oz; nz = R[6] * ox + R[8] * oz;
    };
    for (const b of sp.boxes) test(b.c[0], b.c[1], b.c[2], b.h[0], b.h[1], b.h[2]); for (let w = 0; w < this.nw; w++) test(this.wl[w], this.wr[w] + this.s[w], this.wz[w], this.ww[w] / 2, this.wr[w], this.wr[w] * 0.92);
    if (best > 0) { const l = -(Math.hypot(nx, nz) || 1), t = this.tc; t.bx = bx; t.by = by; t.bz = bz; t.nx = nx / l; t.nz = nz / l; } return best;
  }
  /** Buildings: our corners in their walls, and their corners in our sides. */
  private walls(dt: number): void {
    const near = this.g.walls.near; if (!near.length) return; const G2 = this.g.walls, s1 = this.s0 + 8 * MAXW + 16 + MAXP * 3 + 60, P = TMP4, L = TMP; let n = 0;
    const hit = (nx: number, ny: number, nz: number, x: number, y: number, z: number, pen: number) => { this.contact(s1 + n++ * 3, dt, nx, ny, nz, x, y, z, Math.min(pen, 0.25), 0.3, undefined, 2.6); this.velAt(x, y, z, this.ve); const vn = -(this.ve[0] * nx + this.ve[1] * ny + this.ve[2] * nz); if (vn > this.hitV && vn > 0.8) { this.hitV = vn; this.hitWhat = 2; this.hitP.x = x; this.hitP.y = y; this.hitP.z = z; } };
    for (const w of near) {
      const a = Math.hypot(w.x - this.x[0], w.z - this.x[2]); if (a > this.reach + w.hx + w.hz) continue;
      for (let q = 0; q < 4 && n < MAXC; q++) { const u = q & 1 ? w.hx : -w.hx, v = q & 2 ? w.hz : -w.hz, pen = this.post1(w.x + w.c * u + w.s * v, w.y, w.z - w.s * u + w.c * v, 0.02, w.top - w.y); if (pen > 0) { const t = this.tc; hit(t.nx, 0, t.nz, t.bx, t.by, t.bz, pen); } }
      for (const b of this.spec.boxes) for (let i = 0; i < 8 && n < MAXC; i++) { L[0] = b.c[0] + (i & 1 ? b.h[0] : -b.h[0]); L[1] = b.c[1] + (i & 2 ? b.h[1] : -b.h[1]); L[2] = b.c[2] + (i & 4 ? b.h[2] : -b.h[2]); this.world(L, P); if (G2.inside(w, P[0], P[1], P[2])) hit(G2.nx, G2.ny, G2.nz, P[0], P[1], P[2], G2.pen); }
      for (let k = 0; k < this.nw; k++) for (let i = 0; i < 2 && n < MAXC; i++) { L[0] = this.wl[k] + Math.sign(this.wl[k]) * this.ww[k] / 2; L[1] = this.wr[k] + this.s[k]; L[2] = this.wz[k] + (i ? 0.9 : -0.9) * this.wr[k]; this.world(L, P); if (G2.inside(w, P[0], P[1], P[2])) hit(G2.nx, G2.ny, G2.nz, P[0], P[1], P[2], G2.pen); }
    }
  }
  private cut = 1; /** the edge of the valley is what stops her */ held = false;
  /** How far the bumpers reach along x (or z) from the vehicle's origin, towards side q. */
  private span(ax: number, q: number): number { const f = this.R[ax * 3 + 2] * q, l = this.R[ax * 3] * q; return Math.max(f * this.fore, -f * this.aft) + Math.abs(l) * this.wide; }
  /** The last metres before the edge: a pull back at the middle of the truck that never hurts, and less push from the engine. It gives way at once when she turns round. */
  private edge(dt: number, c: Drive): void {
    this.cut = 1; this.held = false; const S = this.S, x = this.x, R = this.R, m = this.com; if (Math.max(Math.abs(x[0]), Math.abs(x[2])) < EDGE - BAND - 8) return;
    for (let a = 0; a < 3; a += 2) {
      const o = x[a] - R[a * 3] * m[0] - R[a * 3 + 1] * m[1] - R[a * 3 + 2] * m[2], q = o < 0 ? -1 : 1, d = EDGE - ROOM - Math.abs(o) - this.span(a, q); if (d > BAND) continue;
      const go = allowed(d), v = S.v[this.o + a] * q, r = S.row(this.s0 + RSLOTS - 2 + (a >> 1), go, 0, 0, this.mass * Math.min(80, Math.max(12, v > 0 ? 0.6 * v * v / Math.max(d, 0.2) : 0)) * dt); S.body(r, this, a ? 0 : -q, 0, a ? -q : 0, x[0], x[1], x[2]);
      const out = R[a * 3 + 2] * q * c.dir; if (out > 0) { this.cut = Math.min(this.cut, 1 - out * (1 - clamp(go / 3, 0, 1))); if (d < 1.5 && out > 0.3) this.held = true; }
    }
  }
  /** Firm contact pushing this body along n at p, with friction. */
  contact(slot: number, dt: number, nx: number, ny: number, nz: number, x: number, y: number, z: number, pen: number, mu: number, other?: Rig, firm = 1): void {
    const S = this.S, m = other ? 1 / (this.iM + other.iM) : this.mass, r = S.spring(slot, dt, m * 300 * firm, m * 28 * firm, -Math.max(0, pen - 0.01), 0, INF); let tx = -nz, tz = nx; const l = Math.hypot(tx, tz); if (l < 0.1) { tx = 1; tz = 0; } else { tx /= l; tz /= l; } const ux = ny * tz, uy = nz * tx - nx * tz, uz = -ny * tx;
    const a = S.row(slot + 1, 0, 0, -INF, INF), b = S.row(slot + 2, 0, 0, -INF, INF); S.body(r, this, nx, ny, nz, x, y, z); S.body(a, this, tx, 0, tz, x, y, z); S.body(b, this, ux, uy, uz, x, y, z); if (other) { S.body(r, other, -nx, -ny, -nz, x, y, z, true); S.body(a, other, -tx, 0, -tz, x, y, z, true); S.body(b, other, -ux, -uy, -uz, x, y, z, true); } S.pair(a, r, mu, 0);
  }

  /** A wheel standing on or against something that is not ground. */
  step(slot: number, dt: number, w: number, nx: number, ny: number, nz: number, x: number, y: number, z: number, pen: number): void {
    const S = this.S, k = this.kt[w], sh = this.o + 6 + w, h = w * 3, put = (r: number, a: number, b: number, c: number) => { const u = a * this.ux + b * this.uy + c * this.uz; S.body(r, this, a - this.ux * u, b - this.uy * u, c - this.uz * u, x, y, z); S.dof(r, sh, u); }, r = S.spring(slot, dt, k, k * 0.006, -pen, 0, INF); put(r, nx, ny, nz);
    const fx = this.fw[h], fy = this.fw[h + 1], fz = this.fw[h + 2], d = fx * nx + fy * ny + fz * nz; let tx = fx - nx * d, ty = fy - ny * d, tz = fz - nz * d; const l = 1 / (Math.hypot(tx, ty, tz) || 1); tx *= l; ty *= l; tz *= l; const a = S.row(slot + 1, 0, 0, -INF, INF); put(a, tx, ty, tz); S.dof(a, this.o + 6 + MAXW + w, -this.wr[w]); const b = S.row(slot + 2, 0, 0, -INF, INF); put(b, ny * tz - nz * ty, nz * tx - nx * tz, nx * ty - ny * tx); S.pair(a, r, 0.55, 0);
  }

  // ---------- part 2: move ----------
  post(dt: number): void {
    const S = this.S, v = S.v, o = this.o, n = this.nw, lam = S.lam, g = this.g; let worst = 0;
    for (let k = 0; k < 3; k++) v[o + k] = clamp(v[o + k], -60, 60); for (let k = 3; k < 6; k++) v[o + k] = clamp(v[o + k], -12, 12);
    for (let i = 0; i < 4; i++) { this.housing[i] = this.hr[i] ? lam[this.hr[i] - 1] / dt : 0; this.hr[i] = 0; }
    for (let w = 0; w < n; w++) {
      const h = w * 3, H = this.hub, sh = o + 6 + w; this.velAt(H[h], H[h + 1], H[h + 2], this.ve); this.s[w] = clamp(this.s[w] + (v[sh] - this.ve[0] * this.ux - this.ve[1] * this.uy - this.ve[2] * this.uz) * dt, -0.5, 0.4); this.roll[w] += v[o + 6 + MAXW + w] * dt;
      const r = this.rn[w]; if (r < 0) { this.load[w] = 0; continue; } const N = this.load[w] = lam[r] / dt; this.bx[w] = -lam[r + 1] / (dt * this.kx[w]); this.by[w] = -lam[r + 2] / (dt * this.ky[w]);
      const F = this.fw, vx = this.ve[0] * F[h] + this.ve[1] * F[h + 1] + this.ve[2] * F[h + 2], rs = v[o + 6 + MAXW + w] * this.wr[w], sl = rs - vx; this.slipV[w] += (sl - this.slipV[w]) * 0.3; this.slip[w] = clamp(sl / Math.max(1.2, Math.abs(vx), Math.abs(rs)), -1, 1); if (Math.abs(sl) > worst) worst = Math.abs(sl);
      // the ground gives way
      const kd = this.kind[w], hard = SP[kd].hard, W = this.ww[w], cover = this.hc[w] - this.fc[w], sv = Math.abs(this.slipV[w]); let dz = 0;
      const X = this.cp[h], Z = this.cp[h + 2]; if (!hard && this.cn[h + 1] > 0.5 && cover > 0.002) {
        const area = (W + 0.04) * this.len[w], pr = N / area, bog = this.bog[w], cap = (Q0[kd] * (1 - 0.3 * bog) + QZ[kd] * (1 - 0.88 * bog) * this.sink[w]) * (1 + 1.2 * Math.max(0, this.spec.tyre.mud - 0.7)) * (1 - (kd === MUD ? 0.5 : 0.3) * Math.min(1, sv / 3)); dz = clamp(0.3 * (pr / cap - 1), 0, kd === MUD ? 0.45 - 0.29 * bog : 0.25) * dt; if (sv > 0.3) dz += DIG[kd] * Math.min(sv, 7) * Math.min(1, N / this.st0[w]) * dt;
      }
      const fl = Math.hypot(F[h], F[h + 2]) || 1; g.rut(X, Z, F[h] / fl, F[h + 2] / fl, Math.max(0.1, this.len[w] * 0.5), W / 2 + 0.07, this.hc[w], this.fc[w], dz, sv > 0.8 && dz > 0 ? Math.sign(this.slipV[w]) * Math.min(1, sv / 4) : 0, hard ? 0.5 : 0.5 + 0.5 * Math.min(1, sv));
    }
    this.slipMax = worst; for (let k = 0; k < 3; k++) this.x[k] += v[o + k] * dt;
    const q = this.q, a = v[o + 3] * dt / 2, b = v[o + 4] * dt / 2, c = v[o + 5] * dt / 2, [x, y, z, w] = q; q[0] = x + a * w + b * z - c * y; q[1] = y + b * w + c * x - a * z; q[2] = z + c * w + a * y - b * x; q[3] = w - a * x - b * y - c * z; const l = 1 / Math.hypot(q[0], q[1], q[2], q[3]); q[0] *= l; q[1] *= l; q[2] *= l; q[3] *= l;
  }
  finite(): boolean { let s = 0; for (let i = 0; i < DOFS; i++) s += this.S.v[this.o + i]; for (let k = 0; k < 3; k++) s += this.x[k]; for (let w = 0; w < this.nw; w++) s += this.s[w] + this.load[w] + this.bx[w]; return Number.isFinite(s); }
  pose(p: V3, q: Quat): void { const R = this.R, c = this.com; qmat(this.q[0], this.q[1], this.q[2], this.q[3], R, 0); p.x = this.x[0] - R[0] * c[0] - R[1] * c[1] - R[2] * c[2]; p.y = this.x[1] - R[3] * c[0] - R[4] * c[1] - R[5] * c[2]; p.z = this.x[2] - R[6] * c[0] - R[7] * c[1] - R[8] * c[2]; q.x = this.q[0]; q.y = this.q[1]; q.z = this.q[2]; q.w = this.q[3]; }
  wheels(l: RigWheel[]): void {
    const v = this.S.v, o = this.o; for (let w = 0; w < this.nw; w++) { const t = l[w]; t.pos.x = this.wl[w]; t.pos.y = this.wr[w] + this.s[w]; t.pos.z = this.wz[w]; t.steer = this.steerA[w]; t.spin = v[o + 6 + MAXW + w]; t.roll = this.roll[w]; t.load = this.load[w]; t.slip = this.slip[w]; t.sink = this.con[w] ? this.sink[w] : 0; t.contact = !!this.con[w]; t.surface = SOILS[this.kind[w]]; t.water = this.wet[w]; }
  }
  publish(s: RigState): void {
    s.spec = this.spec; this.pose(s.pos, s.quat); const v = this.S.v, o = this.o, R = this.R; s.vel.x = v[o]; s.vel.y = v[o + 1]; s.vel.z = v[o + 2]; s.speed = v[o] * R[2] + v[o + 1] * R[5] + v[o + 2] * R[8];
    this.wheels(s.wheels);
    s.rpm = this.rpmW * 30 / Math.PI; s.engineLoad = this.engineLoad; s.engineOn = this.engineOn; s.gear = this.gear; s.fuel = this.fuel; s.damage = this.damage; s.tilt.pitch = Math.asin(clamp(R[5], -1, 1)); s.tilt.roll = Math.asin(clamp(R[3], -1, 1)); s.water = Math.max(0, this.hull); s.mudOn = this.mudOn; s.stuck = this.stuck;
  }
  drive(c: OffControls): Drive { return { throttle: c.throttle, brake: c.brake, steer: c.steer, dir: c.direction, low: c.range === 'low', awd: c.awd, lock: c.diffLock, hand: c.handbrake, on: c.engineOn, parked: false }; }
}
const TMP = new Float64Array(6), TMP2 = new Float64Array(6), TMP3 = new Float64Array(6), TMP4 = new Float64Array(6), FLOW = { x: 0, z: 0 };
