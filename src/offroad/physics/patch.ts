/**
 * The ground. Detailed 0.125 m heightfield, 80 m square, that follows the truck in 16 m steps.
 * The next position is prepared in back buffers a slice per frame, then swapped in, so moving costs no hitch.
 * Ground that changed is kept per 16 m chunk as height differences and comes back when the patch returns.
 */
import { SOILS, type Soil, type V3 } from '../../contracts';
import { SI, SP } from '../../physics/soil';
import type { Patch, Region } from '../contracts';

const CELL = 0.125, N = 641, HALF = 40, INV = 8;
export const CH = 128, CHM = 16, SPAN = 5; // cells and metres per chunk, chunks across the patch
export const TC = 32, TM = 4;              // cells and metres per collider tile
const MUD = SI.mud, WMUD = 0.06;
/** Depth of soft skin on ordinary ground, m; tyres sink into it and leave tracks. */
const SKIN = SOILS.map((s) => ({ topsoil: 0.07, clay: 0.05, sand: 0.14, gravel: 0.025 } as Partial<Record<Soil, number>>)[s] ?? 0);
const hash = (x: number, y: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Seamless 32 m bump pattern, +-1: lumps at 4 m, 1.6 m and 0.5 m. */
const BUMP = ((): Float32Array => {
  const S = 256, o = new Float32Array(S * S), oct: [number, number][] = [[8, 0.5], [20, 0.3], [64, 0.13]];
  for (const [f, a] of oct) for (let k = 0; k < S; k++) for (let i = 0; i < S; i++) {
    const x = i * f / S, y = k * f / S, xi = x | 0, yi = y | 0; let u = x - xi, v = y - yi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const g = (p: number, q: number) => hash(p % f + f * 131, q % f + 7), A = g(xi, yi), B = g(xi + 1, yi), C = g(xi, yi + 1), D = g(xi + 1, yi + 1); o[k * S + i] += a * 2 * (A + (B - A) * u + (C - A) * v + (A - B - C + D) * u * v - 0.5);
  } return o;
})();
const ROUGH = [0.11, 0.07, 0.03, 0.006]; // bump height by road kind: open ground, track, gravel, asphalt

interface Buf { height: Float32Array; original: Float32Array; floor: Float32Array; loose: Float32Array; wet: Float32Array; compact: Float32Array; kind: Uint8Array }
const buf = (): Buf => { const f = () => new Float32Array(N * N); return { height: f(), original: f(), floor: f(), loose: f(), wet: f(), compact: f(), kind: new Uint8Array(N * N) }; };
/** Changed ground of one chunk: height change in mm, tyre marks 0..255. */
interface Memo { dh: Int16Array; c: Uint8Array; t: number }
const CAP = 640; // chunks remembered at most, 31 MB

export class PatchImpl implements Patch {
  readonly n = N; readonly cell = CELL; readonly half = HALF;
  ox = 0; oz = 0; epoch = 0;
  private a = buf(); private b = buf(); private r!: Region;
  private cx = 0; private cz = 0;                 // chunk at the patch corner
  private memo = new Map<number, Memo>(); private stamp = 1;
  private touched = new Uint8Array(SPAN * SPAN);  // chunks changed since they were last stored
  private late = { i0: 0, k0: 0, i1: -1, k1: 0 }; // changed since the back buffer was begun
  private job: { cx: number; cz: number; i: number; row: number } | null = null;
  private rects: { i0: number; k0: number; i1: number; k1: number }[] = [];
  /** Collider tiles whose ground moved, by world tile index. */
  tileDirty = new Uint8Array(1); tiles = 0; nc = 0; private rh = 0;
  private amp = new Float32Array(1); private sd = new Float32Array(1); private row = new Float64Array(16); private cu = new Float64Array(17 * 4);
  constructor() { for (let i = 0; i <= 16; i++) { const u = i / 16, u2 = u * u, u3 = u2 * u; this.cu.set([(-u3 + 2 * u2 - u) / 2, (3 * u3 - 5 * u2 + 2) / 2, (-3 * u3 + 4 * u2 + u) / 2, (u3 - u2) / 2], i * 4); } }
  get height() { return this.a.height; } get original() { return this.a.original; } get loose() { return this.a.loose; } get wet() { return this.a.wet; } get compact() { return this.a.compact; }
  get floor() { return this.a.floor; }

  load(r: Region, x: number, z: number, saved?: Uint8Array): void {
    this.r = r; this.rh = r.size / 2; this.nc = Math.round(r.size / CHM); this.tiles = Math.round(r.size / TM); this.tileDirty = new Uint8Array(this.tiles * this.tiles); this.memo.clear(); this.stamp = 1; this.job = null;
    const m = r.n * r.n, A = this.amp = new Float32Array(m), S = this.sd = new Float32Array(m), rain = r.weather === 'rain' ? 1.5 : 1;
    for (let v = 0; v < m; v++) {
      A[v] = ROUGH[r.road[v]] * (r.water[v] === r.water[v] ? 0.7 : 1); let soft = SKIN[r.soil[v]] * rain; if (r.road[v] === 0 && r.water[v] !== r.water[v]) for (const o of [1, -1, r.n, -r.n, 2, -2, 2 * r.n, -2 * r.n]) { const q = v + o; if (q >= 0 && q < m && r.water[q] === r.water[q] && r.height[v] - r.water[q] < 0.8) soft = Math.max(soft, Math.abs(o) % r.n === 1 || Math.abs(o) === r.n ? 0.24 : 0.14); } // soaked banks
      S[v] = Math.max(r.mud[v] * (rain > 1 ? 1.15 : 1), soft);
    }
    this.touched.fill(0); if (saved) this.unpack(saved); this.jump(x, z);
  }
  // ---------- following ----------
  private want(x: number): number { return Math.max(0, Math.min(this.nc - SPAN, Math.floor((x + this.rh) / CHM) - 2)); }
  private outside(x: number, c: number): boolean { const m = (c + 2.5) * CHM - this.rh; return Math.abs(x - m) > 12 && this.want(x) !== c; }
  /** Go there now. For spawns and vehicle swaps. */
  jump(x: number, z: number): void {
    this.keep(); this.job = null; this.cx = this.want(x); this.cz = this.want(z); this.seat();
    for (let i = 0; i < SPAN * SPAN; i++) for (let row = 0; row <= CH; row++) this.make(this.a, this.cx, this.cz, i, row);
    this.touched.fill(0); this.epoch++; this.rects.length = 0;
  }
  private seat(): void { this.ox = this.cx * CHM - this.rh + HALF; this.oz = this.cz * CHM - this.rh + HALF; }
  /** One frame's share of moving towards the truck. `ms` is the time it may take; more when the truck is close to the edge. */
  follow(x: number, z: number, ms: number): void {
    if (!this.job) { if (!this.outside(x, this.cx) && !this.outside(z, this.cz)) return; this.job = { cx: this.want(x), cz: this.want(z), i: 0, row: 0 }; this.late.i1 = -1; }
    const j = this.job, edge = HALF - Math.max(Math.abs(x - this.ox), Math.abs(z - this.oz)); if (edge < 22) ms *= edge < 6 ? 40 : edge < 14 ? 5 : 2;
    const end = performance.now() + ms, dx = j.cx - this.cx, dz = j.cz - this.cz;
    while (j.i < SPAN * SPAN) { // bring the back buffer together: old chunks are copied, new ones made
      const a = j.i % SPAN + dx, b = ((j.i / SPAN) | 0) + dz, here = a >= 0 && b >= 0 && a < SPAN && b < SPAN, n = here ? 16 : 4, e = Math.min(CH + 1, j.row + n);
      if (here) this.copy(a * CH, b * CH + j.row, CH + 1, e - j.row, dx, dz); else for (let k = j.row; k < e; k++) this.make(this.b, j.cx, j.cz, j.i, k);
      j.row = e; if (j.row > CH) { j.i++; j.row = 0; } if (performance.now() > end) return;
    }
    for (let i = 0; i < SPAN * SPAN; i++) { const a = i % SPAN - dx, b = ((i / SPAN) | 0) - dz; if (this.touched[i] && (a < 0 || b < 0 || a >= SPAN || b >= SPAN)) { this.store(i); if (performance.now() > end) return; } }
    // what was dug meanwhile; when that is a lot, catch up now and swap next frame
    const l = this.late, area = (l.i1 - l.i0 + 1) * (l.k1 - l.k0 + 1); if (l.i1 >= 0) { const i0 = Math.max(l.i0, dx * CH, 0), k0 = Math.max(l.k0, dz * CH, 0), i1 = Math.min(l.i1, N - 1 + Math.min(0, dx * CH)), k1 = Math.min(l.k1, N - 1 + Math.min(0, dz * CH)); if (i1 >= i0 && k1 >= k0) this.copy(i0, k0, i1 - i0 + 1, k1 - k0 + 1, dx, dz); l.i1 = -1; if (area > 9000 && edge > 6) return; }
    const was = this.touched.slice(), t = this.touched; t.fill(0); for (let i = 0; i < SPAN * SPAN; i++) { const a = i % SPAN + dx, b = ((i / SPAN) | 0) + dz; if (a >= 0 && b >= 0 && a < SPAN && b < SPAN) t[i] = was[b * SPAN + a]; }
    const s = this.a; this.a = this.b; this.b = s; this.cx = j.cx; this.cz = j.cz; this.seat(); this.job = null; this.epoch++; this.rects.length = 0;
  }
  /** Copy a block of the live buffers to its place in the back ones. */
  private copy(i0: number, k0: number, w: number, h: number, dx: number, dz: number): void {
    const A = this.a, B = this.b, o = k0 * N + i0, d = o - dz * CH * N - dx * CH; for (const k of KEYS) { const s = A[k], t = B[k]; for (let r = 0; r < h; r++) { const q = o + r * N; t.set(s.subarray(q, q + w) as never, d + r * N); } }
  }

  // ---------- making ground ----------
  /** Row `w` (0..128) of the chunk in slot `i` of a patch whose corner chunk is (cx, cz). */
  private make(B: Buf, cx: number, cz: number, i: number, w: number): void {
    const r = this.r, n = r.n, gx = cx + i % SPAN, gz = cz + ((i / SPAN) | 0), o = (((i / SPAN) | 0) * CH + w) * N + (i % SPAN) * CH, H = r.height, M = this.sd, A = this.amp, K = r.soil, P = this.row, cu = this.cu;
    const kz = gz * 8 + (w >> 4), fw = w & 15, c0 = gx * 8, top = n - 1, k0 = Math.min(top, kz), k1 = Math.min(top, kz + 1), v = fw / 16, wa = cu[fw * 4], wb = cu[fw * 4 + 1], wc = cu[fw * 4 + 2], wd = cu[fw * 4 + 3];
    const ra = Math.max(0, kz - 1) * n, rb = k0 * n, rc = k1 * n, rd = Math.min(top, kz + 2) * n;
    for (let q = 0; q < 12; q++) { const c = Math.max(0, Math.min(top, c0 + q - 1)); P[q] = H[ra + c] * wa + H[rb + c] * wb + H[rc + c] * wc + H[rd + c] * wd; }
    const bz = ((gz * CH + w) & 255) * 256, bx = (gx * CH) & 255;
    for (let q = 0; q < 9; q++) {
      const i0 = Math.min(top, c0 + q), i1 = Math.min(top, i0 + 1), a = rb + i0, b = rb + i1, c = rc + i0, d = rc + i1, h0 = P[q], h1 = P[q + 1], h2 = P[q + 2], h3 = P[q + 3];
      const aL = A[a] + (A[c] - A[a]) * v, aR = A[b] + (A[d] - A[b]) * v, mL = M[a] + (M[c] - M[a]) * v, mR = M[b] + (M[d] - M[b]) * v, same = K[a] === K[b] && K[a] === K[c] && K[a] === K[d];
      const dry = r.water[a] !== r.water[a] && r.water[b] !== r.water[b] && r.water[c] !== r.water[c] && r.water[d] !== r.water[d], lvl = dry ? 0 : this.waterAt(-this.rh + (c0 + q + 0.5) * 2, -this.rh + (kz + v) * 2);
      for (let u = 0, e = q === 8 ? 1 : 16; u < e; u++) {
        const x = q * 16 + u, f = u / 16, y = u * 4, V = o + x, bump = BUMP[bz + ((bx + x) & 255)], h = h0 * cu[y] + h1 * cu[y + 1] + h2 * cu[y + 2] + h3 * cu[y + 3] + bump * (aL + (aR - aL) * f), m = mL + (mR - mL) * f;
        let kind = K[a]; if (!same) { const s = (bump * 0.35), fu = f + s, fv = v - s * 0.8, wA = (1 - fu) * (1 - fv), wB = fu * (1 - fv), wC = (1 - fu) * fv, wD = fu * fv; let best = -9; const ks = [K[a], K[b], K[c], K[d]], ws = [wA, wB, wC, wD]; for (let g = 0; g < 4; g++) { let t = 0; for (let l = 0; l < 4; l++) if (ks[l] === ks[g]) t += ws[l]; if (t > best) { best = t; kind = ks[g]; } } }
        if (m > WMUD && (kind === MUD || m > 0.16) && kind !== 5 && kind !== 6) kind = MUD; else if (kind === MUD) kind = SI.clay; // the map may call it mud a cell too early
        B.height[V] = B.original[V] = h; B.floor[V] = SP[kind].hard ? h : h - m; B.loose[V] = kind === MUD ? m : 0; B.compact[V] = 0; B.kind[V] = kind; B.wet[V] = Math.min(1, (kind === MUD ? 0.55 + m * 0.6 : 0) + (dry ? 0 : lvl > h - 0.5 ? 0.9 : 0.3));
      }
    }
    const memo = this.memo; // what was done to it before
    for (let e = 0; e < 2; e++) { const g = w === CH ? memo.get((gz + 1) * this.nc + gx + e) : memo.get(gz * this.nc + gx + e), rw = (w === CH ? 0 : w) * CH; if (!g || gx + e >= this.nc) continue; for (let x = 0, l = e ? 1 : CH; x < l; x++) { const d = g.dh[rw + x], V = o + (e ? CH : x); if (d) { B.height[V] += d / 1000; if (B.kind[V] === MUD) B.loose[V] = Math.max(0, B.height[V] - B.floor[V]); } B.compact[V] = g.c[rw + x] / 255; } }
  }
  /** Ground as the map has it, with bumps but without ruts; for anywhere outside the patch. */
  base(x: number, z: number): number {
    const r = this.r, n = r.n, u = Math.max(0, Math.min(n - 1.001, (x + this.rh) / r.cell)), w = Math.max(0, Math.min(n - 1.001, (z + this.rh) / r.cell)), i = u | 0, k = w | 0, f = u - i, v = w - k; let h = 0;
    const cr = (t: number) => [(-t * t * t + 2 * t * t - t) / 2, (3 * t * t * t - 5 * t * t + 2) / 2, (-3 * t * t * t + 4 * t * t + t) / 2, (t * t * t - t * t) / 2], a = cr(f), b = cr(v);
    for (let q = 0; q < 4; q++) for (let p = 0; p < 4; p++) h += b[q] * a[p] * r.height[Math.max(0, Math.min(n - 1, k + q - 1)) * n + Math.max(0, Math.min(n - 1, i + p - 1))];
    const o = k * n + i, A = this.amp, amp = (A[o] * (1 - f) + A[o + 1] * f) * (1 - v) + (A[o + n] * (1 - f) + A[o + n + 1] * f) * v; return h + amp * BUMP[(Math.round((z + this.rh) * INV) & 255) * 256 + (Math.round((x + this.rh) * INV) & 255)];
  }

  // ---------- memory ----------
  private store(i: number): void {
    const A = this.a, o = ((i / SPAN) | 0) * CH * N + (i % SPAN) * CH, key = (this.cz + ((i / SPAN) | 0)) * this.nc + this.cx + i % SPAN; let m = this.memo.get(key); this.touched[i] = 0;
    if (!m) { if (this.memo.size >= CAP) { let old = -1, t = Infinity; for (const [k, q] of this.memo) if (q.t < t) { t = q.t; old = k; } this.memo.delete(old); } m = { dh: new Int16Array(CH * CH), c: new Uint8Array(CH * CH), t: 0 }; this.memo.set(key, m); }
    m.t = this.stamp++; const H = A.height, O = A.original, C = A.compact;
    for (let k = 0, q = 0; k < CH; k++) for (let x = 0, v = o + k * N; x < CH; x++, v++, q++) { m.dh[q] = Math.round((H[v] - O[v]) * 1000); m.c[q] = C[v] * 255; }
  }
  private keep(): void { for (let i = 0; i < SPAN * SPAN; i++) if (this.touched[i]) this.store(i); }
  /** Newest first: [u16 chunk][u16 bytes/… as u32 length][runs]. One byte per changed cell (2 cm steps, 3 shades of track), zero + varint for a run of untouched ones. */
  pack(limit: number): Uint8Array {
    this.keep(); const list = [...this.memo].sort((a, b) => b[1].t - a[1].t), out: Uint8Array[] = [], tmp = new Uint8Array(CH * CH + 64); let size = 0;
    for (const [key, m] of list) {
      let p = 6, run = 0, any = false; const flush = () => { if (!run) return; tmp[p++] = 0; while (run > 127) { tmp[p++] = 128 | (run & 127); run >>= 7; } tmp[p++] = run; run = 0; };
      for (let i = 0; i < CH * CH; i++) { const s = m.c[i], g = s < 50 ? 0 : s < 160 ? 1 : 2, h = Math.max(-60, Math.min(19, Math.round(m.dh[i] / 20))); if (!h && !g) { run++; continue; } flush(); tmp[p++] = (h + 60) * 3 + g + 1; any = true; if (p > CH * CH) break; }
      if (!any) continue; if (size + p > limit) break; tmp[0] = key & 255; tmp[1] = key >> 8; const l = p - 6; tmp[2] = l & 255; tmp[3] = l >> 8; tmp[4] = l >> 16; tmp[5] = 0; out.push(tmp.slice(0, p)); size += p;
    }
    const r = new Uint8Array(size); let o = 0; for (const b of out) { r.set(b, o); o += b.length; } return r;
  }
  unpack(d: Uint8Array): void {
    this.memo.clear(); let o = 0; const all: [number, Memo][] = [];
    while (o + 6 <= d.length) {
      const key = d[o] | d[o + 1] << 8, l = d[o + 2] | d[o + 3] << 8 | d[o + 4] << 16, m: Memo = { dh: new Int16Array(CH * CH), c: new Uint8Array(CH * CH), t: 0 }, end = Math.min(d.length, o + 6 + l); o += 6; let i = 0;
      while (o < end && i < CH * CH) { const b = d[o++]; if (b) { const q = b - 1; m.dh[i] = (((q / 3) | 0) - 60) * 20; m.c[i++] = [0, 110, 230][q % 3]; } else { let s = 0, n = 0, c: number; do { c = d[o++]; n |= (c & 127) << s; s += 7; } while (c > 127 && s < 28 && o < end); i += n; } }
      o = end; if (key < this.nc * this.nc) all.push([key, m]);
    }
    for (const [k, m] of all.reverse()) { m.t = this.stamp++; this.memo.set(k, m); } this.touched.fill(0); // oldest first again
  }

  // ---------- reading ----------
  inside(x: number, z: number, m = 0): boolean { return Math.abs(x - this.ox) < HALF - m && Math.abs(z - this.oz) < HALF - m; }
  idx(x: number, z: number): number { let i = Math.round((x - this.ox + HALF) * INV), k = Math.round((z - this.oz + HALF) * INV); i = i < 0 ? 0 : i > N - 1 ? N - 1 : i; k = k < 0 ? 0 : k > N - 1 ? N - 1 : k; return k * N + i; }
  private bil(a: Float32Array, x: number, z: number): number { const u = (x - this.ox + HALF) * INV, v = (z - this.oz + HALF) * INV, i = u | 0, k = v | 0, o = k * N + i, f = u - i, p = a[o] + (a[o + 1] - a[o]) * f, q = a[o + N] + (a[o + N + 1] - a[o + N]) * f; return p + (q - p) * (v - k); }
  heightAt(x: number, z: number): number { return this.inside(x, z, 0.13) ? this.bil(this.a.height, x, z) : this.base(x, z); }
  /** Top of the firm ground under the soft layer. */
  floorAt(x: number, z: number): number { return this.inside(x, z, 0.13) ? this.bil(this.a.floor, x, z) : this.base(x, z); }
  normalAt(x: number, z: number): V3 { const e = CELL, gx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e), gz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e), l = 1 / Math.sqrt(1 + gx * gx + gz * gz); return { x: -gx * l, y: l, z: -gz * l }; }
  kindAt(x: number, z: number): number { if (this.inside(x, z)) return this.a.kind[this.idx(x, z)]; const r = this.r, q = (v: number) => Math.max(0, Math.min(r.n - 1, Math.round((v + this.rh) / r.cell))); return r.soil[q(z) * r.n + q(x)]; }
  kindOf(v: number): number { return this.a.kind[v]; }
  soilAt(x: number, z: number): Soil { return SOILS[this.kindAt(x, z)]; }
  soilIndexAt(v: number): Soil { return SOILS[this.a.kind[v]]; }
  /** Water level, or -1000 where there is none. */
  waterAt(x: number, z: number): number {
    const r = this.r, n = r.n, u = Math.max(0, Math.min(n - 1.001, (x + this.rh) / r.cell)), v = Math.max(0, Math.min(n - 1.001, (z + this.rh) / r.cell)), i = u | 0, k = v | 0, f = u - i, g = v - k, o = k * n + i, W = r.water; let s = 0, t = 0;
    for (let q = 0; q < 4; q++) { const w = W[o + (q & 1) + (q >> 1) * n]; if (w === w) { const e = ((q & 1) ? f : 1 - f) * ((q >> 1) ? g : 1 - g) + 1e-4; s += e * w; t += e; } } return t > 0.0009 ? s / t : -1000;
  }
  flowAt(x: number, z: number, o: { x: number; z: number }): void { const r = this.r, q = (v: number) => Math.max(0, Math.min(r.n - 1, Math.round((v + this.rh) / r.cell))), i = (q(z) * r.n + q(x)) * 2; o.x = r.flow[i]; o.z = r.flow[i + 1]; }

  // ---------- changing ----------
  touch(i0: number, k0: number, i1: number, k1: number): void {
    i0 = Math.max(0, i0); k0 = Math.max(0, k0); i1 = Math.min(N - 1, i1); k1 = Math.min(N - 1, k1); if (i0 > i1 || k0 > k1) return; const r = this.rects; let hit = false;
    for (const q of r) if (i0 <= q.i1 + 6 && i1 >= q.i0 - 6 && k0 <= q.k1 + 6 && k1 >= q.k0 - 6) { q.i0 = Math.min(q.i0, i0); q.k0 = Math.min(q.k0, k0); q.i1 = Math.max(q.i1, i1); q.k1 = Math.max(q.k1, k1); hit = true; break; }
    if (!hit) { if (r.length < 12) r.push({ i0, k0, i1, k1 }); else { const q = r[0]; q.i0 = Math.min(q.i0, i0); q.k0 = Math.min(q.k0, k0); q.i1 = Math.max(q.i1, i1); q.k1 = Math.max(q.k1, k1); } }
    for (let b = Math.max(0, k0 - 1) / CH | 0; b <= Math.min(SPAN - 1, k1 / CH | 0); b++) for (let a = Math.max(0, i0 - 1) / CH | 0; a <= Math.min(SPAN - 1, i1 / CH | 0); a++) this.touched[b * SPAN + a] = 1;
    const l = this.late; if (l.i1 < 0) { l.i0 = i0; l.k0 = k0; l.i1 = i1; l.k1 = k1; } else { l.i0 = Math.min(l.i0, i0); l.k0 = Math.min(l.k0, k0); l.i1 = Math.max(l.i1, i1); l.k1 = Math.max(l.k1, k1); }
    const tx = this.cx * 4, tz = this.cz * 4, t = this.tiles; for (let b = Math.max(0, k0 - 1) >> 5; b <= Math.min(SPAN * 4 - 1, k1 >> 5); b++) for (let a = Math.max(0, i0 - 1) >> 5; a <= Math.min(SPAN * 4 - 1, i1 >> 5); a++) this.tileDirty[(tz + b) * t + tx + a] = 1;
  }
  drainDirty() { const r = this.rects; this.rects = []; return r; }
  /** Raise (+) or lower (-) one vertex. Callers flag the area with touch(). */
  move(v: number, dh: number): void { const A = this.a; A.height[v] += dh; if (A.kind[v] === MUD) A.loose[v] = Math.max(0, A.height[v] - A.floor[v]); }
  mark(v: number, c: number): void { const C = this.a.compact; if (C[v] < c) C[v] = c; }
  /** Heights of a collider tile (by world tile index), every second vertex, x-major as Rapier wants them. */
  tileHeights(a: number, b: number, out: Float32Array): void { const H = this.a.height, i0 = (a - this.cx * 4) * TC, k0 = (b - this.cz * 4) * TC; let o = 0; for (let i = 0; i <= TC; i += 2) for (let k = 0; k <= TC; k += 2) out[o++] = H[(k0 + k) * N + i0 + i]; }
  hasTile(a: number, b: number): boolean { const x = a - this.cx * 4, z = b - this.cz * 4; return x >= 0 && z >= 0 && x < SPAN * 4 && z < SPAN * 4; }
}
const KEYS = ['height', 'original', 'floor', 'loose', 'wet', 'compact', 'kind'] as const;
