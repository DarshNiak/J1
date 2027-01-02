/** What wheels and bodies feel underneath: the patch, boulders standing on it, and how soft ground gives way. */
import { SOILS, type Soil } from '../../contracts';
import { SI, SP } from '../../physics/soil';
import type { Region } from '../contracts';
import type { PatchImpl } from './patch';
import { Walls } from './walls';
export const MUD = SI.mud;
/** Boulders are half-buried domes: height above the ground around them at distance d from the middle. */
export const rockTop = (r: number, d: number): number => d < r ? 0.8 * Math.sqrt(r * r - d * d) - 0.1 * r : -99;
const per = (o: Partial<Record<Soil, number>>, e: number) => SOILS.map((s) => o[s] ?? e);
/** Bearing strength, Pa: at the surface, and added per metre of sinkage. */
export const Q0 = per({ topsoil: 120e3, clay: 150e3, sand: 85e3, gravel: 260e3, mud: 19e3 }, 9e9), QZ = per({ topsoil: 14e5, clay: 2e6, sand: 9e5, gravel: 4e6, mud: 125e3 }, 0);
/** How fast a spinning tyre throws it out, m/s of depth per m/s of slip. */
export const DIG = per({ topsoil: 0.006, clay: 0.005, sand: 0.02, gravel: 0.004, mud: 0.03 }, 0);

const CELL8 = 8;
export class Ground {
  h = 0; f = 0; rock = false;       // last sample: surface, firm level below it, on a boulder
  private r!: Region; private nb = 0;
  private trees: Int32Array[] = []; private rocks: Int32Array[] = []; private ry = new Float32Array(0);
  private seed = 1; rnd(): number { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0; return (this.seed >>> 0) / 4294967296; }
  nr = 0; near = new Int32Array(64); nt = 0; nearT = new Int32Array(64); gx = 0; gz = 0;
  readonly fallen = new Set<number>(); readonly walls = new Walls();
  constructor(readonly p: PatchImpl) {}
  load(r: Region): void {
    this.r = r; this.walls.load(r); this.fallen.clear(); const nb = this.nb = Math.ceil(r.size / CELL8);
    const bin = (a: Float32Array, step: number) => { const l: number[][] = Array.from({ length: nb * nb }, () => []); for (let i = 0; i * step < a.length; i++) l[this.cell(a[i * step], a[i * step + 1])].push(i); return l.map((x) => Int32Array.from(x)); };
    this.trees = bin(r.trees, 5); this.rocks = bin(r.rocks, 4); this.ry = new Float32Array(r.rocks.length / 4).fill(NaN);
  }
  private cell(x: number, z: number): number { const q = (v: number) => Math.max(0, Math.min(this.nb - 1, Math.floor((v + this.r.size / 2) / CELL8))); return q(z) * this.nb + q(x); }
  each(list: 'trees' | 'rocks', x: number, z: number, d: number, f: (i: number) => void): void { const S = this.r.size / 2, q = (v: number) => Math.max(0, Math.min(this.nb - 1, Math.floor((v + S) / CELL8))), l = this[list]; for (let k = q(z - d), e = q(z + d); k <= e; k++) for (let i = q(x - d), g = q(x + d); i <= g; i++) for (const t of l[k * this.nb + i]) f(t); }
  rockY(i: number): number { const a = this.ry; if (a[i] !== a[i]) a[i] = this.p.base(this.r.rocks[i * 4], this.r.rocks[i * 4 + 1]); return a[i]; }
  /** Collect boulders and trees within reach of a vehicle. */
  gather(x: number, z: number, d: number): void {
    this.walls.gather(x, z, d); this.nr = this.nt = 0; const K = this.r.rocks, T = this.r.trees;
    this.each('rocks', x, z, d + 2, (i) => { const r = K[i * 4 + 2] + d; if (this.nr < 64 && (K[i * 4] - x) ** 2 + (K[i * 4 + 1] - z) ** 2 < r * r) this.near[this.nr++] = i; });
    this.each('trees', x, z, d + 1, (i) => { if (this.nt < 64 && !this.fallen.has(i) && (T[i * 5] - x) ** 2 + (T[i * 5 + 1] - z) ** 2 < (d + 0.5) ** 2) this.nearT[this.nt++] = i; });
  }
  at(x: number, z: number): number {
    const p = this.p; this.rock = false; const h = p.heightAt(x, z); this.h = h; this.f = Math.min(h, p.floorAt(x, z));
    for (let q = 0; q < this.nr; q++) { const i = this.near[q], K = this.r.rocks, dx = x - K[i * 4], dz = z - K[i * 4 + 1], r = K[i * 4 + 2], d2 = dx * dx + dz * dz; if (d2 >= r * r) continue; const y = this.rockY(i) + 0.8 * Math.sqrt(r * r - d2) - 0.1 * r; if (y > this.h) { this.h = this.f = y; this.rock = true; } }
    return this.h;
  }
  /** Slope at a point, into gx, gz. */
  slope(x: number, z: number): void { const e = 0.14, a = this.at(x + e, z), b = this.at(x - e, z), c = this.at(x, z + e), d = this.at(x, z - e); this.gx = (a - b) / (2 * e); this.gz = (c - d) / (2 * e); }
  /**
   * Press or dig a footprint down by dz: centre, heading f, half length, half width. What leaves the hole is pushed up on both sides,
   * and with `back` metres also thrown behind the wheel (towards -f when back > 0).
   */
  rut(x: number, z: number, fx: number, fz: number, hl: number, hw: number, h0: number, f0: number, dz: number, back: number, shade: number): void {
    const p = this.p; if (!p.inside(x, z, 2)) return; const c = p.cell, rx = Math.abs(fx) * hl + Math.abs(fz) * (hw + 0.3), rz = Math.abs(fz) * hl + Math.abs(fx) * (hw + 0.3), n = p.n;
    const i0 = Math.ceil((x - rx - p.ox + p.half) / c), i1 = Math.floor((x + rx - p.ox + p.half) / c), k0 = Math.ceil((z - rz - p.oz + p.half) / c), k1 = Math.floor((z + rz - p.oz + p.half) / c), H = p.height, F = p.floor, O = p.original; let out = 0, sides = 0;
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const v = k * n + i, dx = p.ox - p.half + i * c - x, dz2 = p.oz - p.half + k * c - z, a = Math.abs(dx * fx + dz2 * fz), b = Math.abs(dx * fz - dz2 * fx); if (a > hl) continue;
      if (b <= hw) { p.mark(v, shade); if (dz > 0) { const t = Math.max(F[v], h0 - f0 + F[v] - dz), d = H[v] - t; if (d > 0) { const e = Math.min(d, dz * 4 + 0.004); p.move(v, -e); out += e; } } } else if (b < hw + 0.26) sides++;
    }
    if (out > 0) {
      const s = out * (back ? 0.4 : 0.55) / Math.max(1, sides);
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const v = k * n + i, dx = p.ox - p.half + i * c - x, dz2 = p.oz - p.half + k * c - z, a = Math.abs(dx * fx + dz2 * fz), b = Math.abs(dx * fz - dz2 * fx); if (a <= hl && b > hw && b < hw + 0.26 && H[v] > F[v] - 0.01 && H[v] < O[v] + 0.16 && !SP[p.kindOf(v)].hard) p.move(v, Math.min(s, 0.02)); }
      if (back) { const q = Math.sign(back), m = hl + 0.15 + Math.abs(back) * (0.3 + 0.7 * this.rnd()), cx = x - fx * q * m, cz = z - fz * q * m, j = p.idx(cx, cz), e = out * 0.4 / 9; for (let k = -1; k <= 1; k++) for (let i = -1; i <= 1; i++) { const v = j + k * n + i; if (v > 0 && v < n * n && H[v] < O[v] + 0.22 && !SP[p.kindOf(v)].hard) p.move(v, e); } p.touch((j % n) - 2, ((j / n) | 0) - 2, (j % n) + 2, ((j / n) | 0) + 2); }
    }
    p.touch(i0 - 1, k0 - 1, i1 + 1, k1 + 1);
  }
}
