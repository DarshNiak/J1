import { SOILS, type Shape, type SiteDef, type Soil, type Terrain, type V3 } from '../contracts';
import { SI, SP, SWELL } from './soil';

const CELL = 0.125, N = 641, HALF = 40, INV = 1 / CELL, A = CELL * CELL;
export const TILE = 40; // cells per collider tile
export const TILES = (N - 1) / TILE;
const BANK = 1 - 1 / SWELL; // height lost when a metre of loose soil is fully compacted

function hash(x: number, z: number, s: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(s, 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, z: number, s: number): number {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(xi, zi, s), b = hash(xi + 1, zi, s), c = hash(xi, zi + 1, s), d = hash(xi + 1, zi + 1, s);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
/** Signed distance to a shape outline, negative inside. Yaw turns like a prop's (about +Y). */
export function shapeDist(s: Shape, x: number, z: number): number {
  const dx = x - s.x, dz = z - s.z;
  if (s.type === 'circle') return Math.hypot(dx, dz) - s.r;
  const a = s.yaw ?? 0, c = Math.cos(a), n = Math.sin(a);
  const qx = Math.abs(c * dx - n * dz) - s.hx, qz = Math.abs(n * dx + c * dz) - s.hz;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
}
const interior = (v: number): boolean => { const i = v % N, k = (v / N) | 0; return i > 1 && k > 1 && i < N - 2 && k < N - 2; };

export class TerrainImpl implements Terrain {
  readonly n = N; readonly cell = CELL; readonly half = HALF;
  readonly height = new Float32Array(N * N); readonly original = new Float32Array(N * N);
  readonly loose = new Float32Array(N * N); readonly wet = new Float32Array(N * N); readonly compact = new Float32Array(N * N);
  private datum = new Float32Array(N * N);      // ground before holes and piles; layers hang from it
  private looseKind = new Uint8Array(N * N);
  private paintKind = new Uint8Array(N * N); private paintTh = new Float32Array(N * N);
  private layerKind: number[] = [0]; private layerBot: number[] = [Infinity];
  // slump queue
  private inQ = new Uint8Array(N * N); private q = new Int32Array(1 << 17); private qh = 0; private qt = 0;
  // dirty tracking
  private rects: { i0: number; k0: number; i1: number; k1: number }[] = [];
  readonly tileDirty = new Uint8Array(TILES * TILES);

  load(site: SiteDef): void {
    const { height: H, datum: D, loose: L } = this;
    D.fill(0); H.fill(0); L.fill(0); this.compact.fill(0); this.paintTh.fill(0); this.looseKind.fill(0);
    this.inQ.fill(0); this.qh = this.qt = 0;
    this.layerKind = []; this.layerBot = []; let t = 0;
    for (const l of site.layers.length ? site.layers : [{ soil: 'topsoil' as Soil, thickness: 1 }]) { t += l.thickness; this.layerKind.push(SI[l.soil]); this.layerBot.push(t); }
    this.layerBot[this.layerBot.length - 1] = Infinity;
    this.looseKind.fill(this.layerKind[0]);
    const sm = (x: number) => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };
    let fi = 0;
    for (const f of site.ground) {
      fi++;
      const seed = (site.seed | 0) + fi * 101;
      if (f.type === 'noise') {
        const s = 1 / Math.max(0.2, f.scale);
        for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) {
          const x = (i * CELL - HALF) * s, z = (k * CELL - HALF) * s, v = f.amp * (noise(x, z, seed) * 0.7 + noise(x * 2.3, z * 2.3, seed + 7) * 0.22 + noise(x * 5.1, z * 5.1, seed + 13) * 0.08);
          D[k * N + i] += v; H[k * N + i] += v;
        }
      } else if (f.type === 'slope') {
        const l = Math.hypot(f.dirX, f.dirZ) || 1;
        for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) { const v = ((i * CELL - HALF) * f.dirX + (k * CELL - HALF) * f.dirZ) / l * f.grade; D[k * N + i] += v; H[k * N + i] += v; }
      } else {
        const s = f.shape, rad = (s.type === 'circle' ? s.r : Math.hypot(s.hx, s.hz)) + Math.max(0.3, ('soft' in f ? f.soft ?? 1.5 : 1.5));
        const i0 = Math.max(0, Math.floor((s.x - rad + HALF) * INV)), i1 = Math.min(N - 1, Math.ceil((s.x + rad + HALF) * INV));
        const k0 = Math.max(0, Math.floor((s.z - rad + HALF) * INV)), k1 = Math.min(N - 1, Math.ceil((s.z + rad + HALF) * INV));
        const base = f.type === 'plateau' ? H[this.idx(s.x, s.z)] + f.height : 0;
        for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
          const v = k * N + i, x = i * CELL - HALF, z = k * CELL - HALF, dist = shapeDist(s, x, z);
          if (f.type === 'plateau') { const w = sm(1 - dist / Math.max(0.01, f.soft ?? 1.5)); if (w > 0) { const dh = (base - H[v]) * w; D[v] += dh; H[v] += dh; } }
          else if (f.type === 'hole') { const w = sm(1 - dist / Math.max(0.01, f.soft ?? 0.12)); H[v] -= f.depth * w; }
          else if (f.type === 'paint') { if (dist <= 0) { this.paintKind[v] = SI[f.soil]; this.paintTh[v] = f.thickness; } }
          else if (dist < 0) { // pile: rises from its outline at just under the angle of repose to a rounded top
            const kind = SI[f.soil], run = -dist * SP[kind].repose * 0.92;
            const lim = Math.min(run, f.height * (1 - Math.exp(-1.3 * run / f.height)) / 0.9 * (1 + 0.04 * noise(x * 2.1, z * 2.1, seed)));
            const add = Math.min(lim, f.height);
            H[v] += add; L[v] += add; this.looseKind[v] = kind;
          }
        }
      }
    }
    this.original.set(H);
    const w = Math.min(1, Math.max(0, site.wetness));
    for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) this.wet[k * N + i] = Math.min(1, Math.max(0, w * (1 + 0.35 * noise(i * 0.05, k * 0.05, site.seed + 55))));
    this.rects.length = 0; this.rects.push({ i0: 0, k0: 0, i1: N - 1, k1: N - 1 });
    this.tileDirty.fill(1);
  }

  idx(x: number, z: number): number {
    let i = Math.round((x + HALF) * INV), k = Math.round((z + HALF) * INV);
    i = i < 0 ? 0 : i > N - 1 ? N - 1 : i; k = k < 0 ? 0 : k > N - 1 ? N - 1 : k;
    return k * N + i;
  }
  private bil(a: Float32Array, x: number, z: number): number {
    let u = (x + HALF) * INV, v = (z + HALF) * INV;
    u = u > 0 ? (u > N - 1.001 ? N - 1.001 : u) : 0; v = v > 0 ? (v > N - 1.001 ? N - 1.001 : v) : 0;
    const i = u | 0, k = v | 0, o = k * N + i; u -= i; v -= k;
    const p = a[o] + (a[o + 1] - a[o]) * u, q = a[o + N] + (a[o + N + 1] - a[o + N]) * u;
    return p + (q - p) * v;
  }
  heightAt(x: number, z: number): number { return this.bil(this.height, x, z); }
  looseAt(x: number, z: number): number { return this.bil(this.loose, x, z); }
  normalAt(x: number, z: number): V3 { const o = { x: 0, y: 1, z: 0 }; this.normalTo(x, z, o); return o; }
  normalTo(x: number, z: number, o: V3): void {
    const e = CELL, gx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e), gz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    const l = 1 / Math.sqrt(1 + gx * gx + gz * gz); o.x = -gx * l; o.y = l; o.z = -gz * l;
  }
  /** Soil index at a vertex and height. */
  kindAt(v: number, y: number): number {
    const l = this.loose[v];
    if (l > 0.004 && y > this.height[v] - l - 1e-4) return this.looseKind[v];
    const depth = this.datum[v] - y;
    if (depth < -0.02) return this.looseKind[v]; // compacted fill above natural ground
    if (depth < this.paintTh[v] - 1e-4) return this.paintKind[v];
    const b = this.layerBot; let i = 0; while (i < b.length - 1 && depth >= b[i]) i++;
    return this.layerKind[i];
  }
  isLoose(v: number, y: number): boolean { return y > this.height[v] - this.loose[v]; }
  soilAt(x: number, z: number, y?: number): Soil { const v = this.idx(x, z); return SOILS[this.kindAt(v, y ?? this.height[v] - 0.002)]; }
  soilIndexAt(index: number): Soil { return SOILS[this.kindAt(index, this.height[index] - 0.002)]; }

  // ---------- mutation ----------
  private touch(i0: number, k0: number, i1: number, k1: number): void {
    if (i0 < 0) i0 = 0; if (k0 < 0) k0 = 0; if (i1 > N - 1) i1 = N - 1; if (k1 > N - 1) k1 = N - 1;
    if (i0 > i1 || k0 > k1) return;
    const r = this.rects;
    let hit = false;
    for (let j = 0; j < r.length; j++) { const q = r[j]; if (i0 <= q.i1 + 6 && i1 >= q.i0 - 6 && k0 <= q.k1 + 6 && k1 >= q.k0 - 6) {
      if (i0 < q.i0) q.i0 = i0; if (k0 < q.k0) q.k0 = k0; if (i1 > q.i1) q.i1 = i1; if (k1 > q.k1) q.k1 = k1; hit = true; break;
    } }
    if (!hit) {
      if (r.length >= 12) { const q = r[0]; q.i0 = Math.min(q.i0, i0); q.k0 = Math.min(q.k0, k0); q.i1 = Math.max(q.i1, i1); q.k1 = Math.max(q.k1, k1); }
      else r.push({ i0, k0, i1, k1 });
    }
    const t0 = Math.max(0, Math.floor((i0 - 1) / TILE)), t1 = Math.min(TILES - 1, Math.floor(i1 / TILE));
    const s0 = Math.max(0, Math.floor((k0 - 1) / TILE)), s1 = Math.min(TILES - 1, Math.floor(k1 / TILE));
    for (let s = s0; s <= s1; s++) for (let t = t0; t <= t1; t++) this.tileDirty[s * TILES + t] = 1;
  }
  private touchV(v: number): void { const i = v % N, k = (v / N) | 0; this.touch(i, k, i, k); }
  drainDirty() { const r = this.rects; this.rects = []; return r; }
  private wake(v: number): void {
    if (v < 0 || v >= N * N || this.inQ[v]) return;
    const nx = (this.qt + 1) & (this.q.length - 1); if (nx === this.qh) return;
    this.inQ[v] = 1; this.q[this.qt] = v; this.qt = nx;
  }
  private wake5(v: number): void { this.wake(v); this.wake(v - 1); this.wake(v + 1); this.wake(v - N); this.wake(v + N); }

  /** Kind of soil that came off in the last take(). */
  lastKind = 0;
  /** Take up to `dh` metres off a vertex. Returns the LOOSE volume obtained. */
  take(v: number, dh: number): number {
    if (!(dh > 0) || !interior(v)) return 0;
    const h = this.height[v], l = Math.min(this.loose[v], dh), bank = dh - l;
    this.lastKind = this.kindAt(v, h - Math.max(0.002, dh * 0.6));
    this.height[v] = h - dh; this.loose[v] -= l; if (bank > 0.0005) this.compact[v] *= 0.5;
    this.wake5(v); this.touchV(v);
    return (l + bank * SWELL) * A;
  }
  /** Add loose volume to one vertex. Callers flag the dirty area. */
  private put(v: number, vol: number, kind: number): void {
    const dh = vol / A;
    if (this.loose[v] < Math.max(dh, 0.03)) this.looseKind[v] = kind;
    this.height[v] += dh; this.loose[v] += dh; this.compact[v] *= 0.6;
    this.wake5(v);
  }
  /** Spread loose volume as a small mound. */
  deposit(x: number, z: number, vol: number, kind: number, r = 0.26): void {
    if (!(vol > 0)) return;
    const m = HALF - 0.8; x = x < -m ? -m : x > m ? m : x; z = z < -m ? -m : z > m ? m : z;
    const i0 = Math.ceil((x - r + HALF) * INV), i1 = Math.floor((x + r + HALF) * INV), k0 = Math.ceil((z - r + HALF) * INV), k1 = Math.floor((z + r + HALF) * INV);
    let s = 0; const r2 = r * r;
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const dx = i * CELL - HALF - x, dz = k * CELL - HALF - z, w = r2 - dx * dx - dz * dz; if (w > 0) s += w; }
    if (s <= 0) { const v = this.idx(x, z); this.put(v, vol, kind); this.touchV(v); return; }
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const dx = i * CELL - HALF - x, dz = k * CELL - HALF - z, w = r2 - dx * dx - dz * dz; if (w > 0) this.put(k * N + i, vol * w / s, kind); }
    this.touch(i0, k0, i1, k1);
  }
  /** Compact loose soil: `dl` metres of loose turn back into bank, lowering the surface. Returns the height lost. */
  press(v: number, dl: number): number {
    dl = Math.min(dl, this.loose[v]); if (!(dl > 0)) return 0;
    const dh = dl * BANK, l0 = this.loose[v], h0 = this.height[v]; this.loose[v] = l0 - dl; this.height[v] = h0 - dh;
    // pressing lifts the top of the solid by dl - dh; inside a broken hard layer that would turn rubble back into rock
    if (SP[this.kindAt(v, h0 - dh - (l0 - dl) - 0.005)].hard) { this.loose[v] = l0; this.height[v] = h0; return 0; }
    this.wake5(v); this.touchV(v); return dh;
  }
  /** Force the ground in an oriented patch down towards y; what cannot compact is squeezed out to the rim. */
  squash(x: number, z: number, ux: number, uz: number, hu: number, hw: number, y: number, maxDh: number): void {
    const e = CELL * 1.1, R = Math.hypot(hu + e, hw + e), i0 = Math.max(2, Math.floor((x - R + HALF) * INV)), i1 = Math.min(N - 3, Math.ceil((x + R + HALF) * INV)), k0 = Math.max(2, Math.floor((z - R + HALF) * INV)), k1 = Math.min(N - 3, Math.ceil((z + R + HALF) * INV));
    let out = 0, kind = 0, rim = 0;
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const dx = i * CELL - HALF - x, dz = k * CELL - HALF - z, a = Math.abs(dx * ux + dz * uz), b = Math.abs(-dx * uz + dz * ux);
      if (a <= hu && b <= hw) {
        const v = k * N + i; let over = Math.min(maxDh, this.height[v] - y); if (over <= 0) continue;
        this.compact[v] = Math.min(1, this.compact[v] + over * 12);
        over -= this.press(v, over / BANK);
        if (over > 1e-5) { out += this.take(v, over); kind = this.lastKind; }
      } else if (a <= hu + e && b <= hw + e) rim++;
    }
    if (!(out > 0)) return;
    if (!rim) { this.deposit(x, z, out, kind, R + 0.2); return; }
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const dx = i * CELL - HALF - x, dz = k * CELL - HALF - z, a = Math.abs(dx * ux + dz * uz), b = Math.abs(-dx * uz + dz * ux);
      if (!(a <= hu && b <= hw) && a <= hu + e && b <= hw + e) this.put(k * N + i, out / rim, kind);
    }
    this.touch(i0, k0, i1, k1);
  }
  /** Break `th` metres of the solid under a vertex into loose rubble, which swells where it lies. Stops at the next layer. Returns loose m3. */
  shatter(v: number, th: number): number {
    if (!interior(v)) return 0;
    const top = this.height[v] - this.loose[v], kind = this.kindAt(v, top - 0.005); let d = 0.02; while (d < th && this.kindAt(v, top - d) === kind) d += 0.01;
    // a thin plate left over softer ground cracks right through: slivers too thin to see would stop a bucket dead
    let e = d; while (e < d + 0.12 && this.kindAt(v, top - e) === kind) e += 0.01; if (e < d + 0.12) d = e;
    if (this.loose[v] < d) this.looseKind[v] = kind;
    this.height[v] += d * (SWELL - 1); this.loose[v] += d * SWELL; this.compact[v] = 0; this.wake5(v); this.touchV(v); return d * SWELL * A;
  }
  markTrack(v: number, amount: number): void {
    const c = this.compact[v]; if (c >= 1) return;
    this.compact[v] = Math.min(1, c + amount); this.touchV(v);
  }

  /** Let over-steep ground run down. Work is bounded by `budget` vertices. */
  slump(budget: number): void {
    const H = this.height, L = this.loose, q = this.q, mask = q.length - 1;
    let i0 = N, i1 = -1, k0 = N, k1 = -1;
    let todo = Math.min(budget, (this.qt - this.qh) & mask);
    while (todo-- > 0) {
      const v = q[this.qh]; this.qh = (this.qh + 1) & mask; this.inQ[v] = 0;
      if (!interior(v)) continue;
      let moved = false;
      for (let d = 0; d < 8; d++) {
        const o = v + (d === 0 ? 1 : d === 1 ? N : d === 2 ? -1 : d === 3 ? -N : d === 4 ? N + 1 : d === 5 ? N - 1 : d === 6 ? -N - 1 : 1 - N);
        const dist = d < 4 ? CELL : CELL * 1.4142, diff = H[v] - H[o];
        if (diff < 0.03) continue;
        const l = L[v];
        if (l > 0.002) {
          const lim = SP[this.looseKind[v]].repose * dist;
          if (diff > lim * 1.06 + 0.004) {
            const m = Math.min(l, (diff - lim) * (d < 4 ? 0.3 : 0.2));
            if (m > 0.0004) { const kind = this.looseKind[v]; H[v] -= m; L[v] -= m; this.put(o, m * A, kind); moved = true; }
            if (l - m > 0.002) continue;
          }
        }
        // undisturbed face: stands until too tall, then a slice breaks off
        const bdiff = H[v] - L[v] - H[o];
        if (bdiff < 0.1) continue;
        const kind = this.kindAt(v, H[v] - L[v] - 0.003), st = SP[kind].stand * (1 - 0.35 * this.wet[v]) * (d < 4 ? 1 : 1.3);
        if (bdiff > st) {
          const m = Math.min((bdiff - st * 0.9) * 0.25, 0.08);
          if (m > 0.0005) { H[v] -= m; this.put(o, m * SWELL * A, kind); moved = true; }
        }
      }
      if (moved) {
        this.wake5(v);
        const i = v % N, k = (v / N) | 0;
        if (i1 >= 0 && (Math.max(i1, i) - Math.min(i0, i) > 40 || Math.max(k1, k) - Math.min(k0, k) > 40)) { this.touch(i0, k0, i1, k1); i0 = k0 = N; i1 = k1 = -1; }
        if (i - 1 < i0) i0 = i - 1; if (i + 1 > i1) i1 = i + 1; if (k - 1 < k0) k0 = k - 1; if (k + 1 > k1) k1 = k + 1;
      }
    }
    if (i1 >= 0) this.touch(i0, k0, i1, k1);
  }
  /** Heights of one collider tile, in Rapier's x-major order. */
  tileHeights(t: number, s: number, out: Float32Array): void {
    const H = this.height; let o = 0;
    for (let i = 0; i <= TILE; i++) for (let k = 0; k <= TILE; k++) out[o++] = H[(s * TILE + k) * N + t * TILE + i];
  }
  /** Bank-equivalent volume above y = -20 m; for conservation checks. */
  bankVolume(): number { let s = 0; for (let i = 0; i < N * N; i++) s += this.height[i] + 20 - this.loose[i] * BANK; return s * A; }
}
