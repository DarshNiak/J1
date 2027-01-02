/** Velocity solver shared by every awake vehicle: soft rows with limits, projected Gauss-Seidel, warm started by slot. */
const R = 420, SC = 9;
export const NV = 320, SLOTS = 2700;
/** What a row needs to know about a chassis: where its six velocities sit, and how it answers a push. */
export interface Body { o: number; iM: number; iU: number; ux: number; uy: number; uz: number; iI: Float64Array; x: Float64Array }

export class Solver {
  v = new Float64Array(NV); im = new Float64Array(NV);
  n = 0; lam = new Float64Array(R); lo = new Float64Array(R); hi = new Float64Array(R);
  private bias = new Float64Array(R); private gam = new Float64Array(R); private inv = new Float64Array(R);
  private ca = new Int32Array(R); private cb = new Int32Array(R); private J = new Float64Array(R * 12); private W = new Float64Array(R * 12);
  private sn = new Int32Array(R); private si = new Int32Array(R * SC); private sj = new Float64Array(R * SC);
  private kind = new Uint8Array(R); private ref = new Int32Array(R); private mu = new Float64Array(R); private add = new Float64Array(R); private side = new Float64Array(R);
  private slot = new Int32Array(R); private warm = new Float64Array(SLOTS); private seen = new Int32Array(SLOTS).fill(-9); private tick = 0;
  forget(): void { this.warm.fill(0); this.seen.fill(-9); }
  begin(): void { this.n = 0; this.tick++; }
  /** A row pushing its velocity towards -bias. gam is softness, lo/hi limit the impulse. slot < 0: no memory. */
  row(slot: number, bias: number, gam: number, lo: number, hi: number): number {
    const r = this.n < R - 1 ? this.n++ : R - 1, j = r * 12; this.ca[r] = this.cb[r] = -1; this.sn[r] = 0; this.kind[r] = 0; this.bias[r] = bias; this.gam[r] = gam; this.lo[r] = lo; this.hi[r] = hi; this.slot[r] = slot;
    this.J.fill(0, j, j + 12); this.W.fill(0, j, j + 12); this.lam[r] = slot >= 0 && this.seen[slot] === this.tick - 1 ? this.warm[slot] : 0; return r;
  }
  /** Spring k with damper c, stretched by e: force = -(k e + c v). */
  spring(slot: number, dt: number, k: number, c: number, e: number, lo: number, hi: number): number { const s = dt * k + c; return this.row(slot, e * k / s, 1 / (dt * s), lo, hi); }
  /** Push along l at world point p on chassis b; second = the other end of a two-body row. */
  body(r: number, b: Body, lx: number, ly: number, lz: number, px: number, py: number, pz: number, second = false): void {
    const x = px - b.x[0], y = py - b.x[1], z = pz - b.x[2]; this.raw(r, b, lx, ly, lz, y * lz - z * ly, z * lx - x * lz, x * ly - y * lx, second);
  }
  raw(r: number, b: Body, lx: number, ly: number, lz: number, ax: number, ay: number, az: number, second = false): void {
    const j = r * 12 + (second ? 6 : 0), J = this.J, W = this.W, I = b.iI, u = (lx * b.ux + ly * b.uy + lz * b.uz) * (b.iU - b.iM); if (second) this.cb[r] = b.o; else this.ca[r] = b.o;
    J[j] = lx; J[j + 1] = ly; J[j + 2] = lz; J[j + 3] = ax; J[j + 4] = ay; J[j + 5] = az;
    W[j] = lx * b.iM + b.ux * u; W[j + 1] = ly * b.iM + b.uy * u; W[j + 2] = lz * b.iM + b.uz * u;
    W[j + 3] = I[0] * ax + I[1] * ay + I[2] * az; W[j + 4] = I[3] * ax + I[4] * ay + I[5] * az; W[j + 5] = I[6] * ax + I[7] * ay + I[8] * az;
  }
  dof(r: number, i: number, c: number): void { const k = r * SC + this.sn[r]++; this.si[k] = i; this.sj[k] = c; }
  /** Make r and r+1 a friction pair held by row n: |push| <= mu * push of n + add, and the second may go `side` further. */
  pair(r: number, n: number, mu: number, add: number, side = 0): void { this.kind[r] = 1; this.kind[r + 1] = 2; this.ref[r] = this.ref[r + 1] = n; this.mu[r] = mu; this.add[r] = add; this.side[r] = side; }
  solve(iters: number): void {
    const { v, im, J, W, lam, lo, hi, bias, gam, inv, ca, cb, sn, si, sj, kind, n } = this;
    for (let r = 0; r < n; r++) {
      let d = gam[r]; const j = r * 12; for (let k = 0; k < 12; k++) d += J[j + k] * W[j + k]; for (let k = r * SC, e = k + sn[r]; k < e; k++) d += sj[k] * sj[k] * im[si[k]];
      inv[r] = d > 1e-14 ? 1 / d : 0; if (kind[r] === 0) lam[r] = lam[r] < lo[r] ? lo[r] : lam[r] > hi[r] ? hi[r] : lam[r]; if (lam[r]) this.push(r, lam[r]);
    }
    for (let it = 0; it < iters; it++) for (let r = 0; r < n; r++) {
      const j = r * 12, a = ca[r], b = cb[r]; let s = bias[r] + gam[r] * lam[r];
      if (a >= 0) s += J[j] * v[a] + J[j + 1] * v[a + 1] + J[j + 2] * v[a + 2] + J[j + 3] * v[a + 3] + J[j + 4] * v[a + 4] + J[j + 5] * v[a + 5];
      if (b >= 0) s += J[j + 6] * v[b] + J[j + 7] * v[b + 1] + J[j + 8] * v[b + 2] + J[j + 9] * v[b + 3] + J[j + 10] * v[b + 4] + J[j + 11] * v[b + 5];
      for (let k = r * SC, e = k + sn[r]; k < e; k++) s += sj[k] * v[si[k]];
      const was = lam[r]; let l = was - s * inv[r];
      if (kind[r] === 2) {
        const p = r - 1, m = Math.max(0, lam[this.ref[r]]) * this.mu[p] + this.add[p], x = lam[p], y = l, q = Math.sqrt(x * x + y * y);
        if (q > m) { const f = m / q, x2 = x * f, e = this.side[p]; l = Math.abs(y) <= e ? y : Math.sign(y) * Math.min(Math.abs(y), Math.abs(y * f) + e); if (x2 !== x) { this.push(p, x2 - x); lam[p] = x2; } }
      } else if (kind[r] === 0) l = l < lo[r] ? lo[r] : l > hi[r] ? hi[r] : l;
      const d = l - was; if (d === 0) continue; lam[r] = l;
      if (a >= 0) { v[a] += W[j] * d; v[a + 1] += W[j + 1] * d; v[a + 2] += W[j + 2] * d; v[a + 3] += W[j + 3] * d; v[a + 4] += W[j + 4] * d; v[a + 5] += W[j + 5] * d; }
      if (b >= 0) { v[b] += W[j + 6] * d; v[b + 1] += W[j + 7] * d; v[b + 2] += W[j + 8] * d; v[b + 3] += W[j + 9] * d; v[b + 4] += W[j + 10] * d; v[b + 5] += W[j + 11] * d; }
      for (let k = r * SC, e = k + sn[r]; k < e; k++) v[si[k]] += sj[k] * im[si[k]] * d;
    }
    for (let r = 0; r < n; r++) { const s = this.slot[r]; if (s >= 0) { this.warm[s] = lam[r]; this.seen[s] = this.tick; } }
  }
  private push(r: number, d: number): void {
    const { v, W } = this, j = r * 12, a = this.ca[r], b = this.cb[r]; if (a >= 0) for (let k = 0; k < 6; k++) v[a + k] += W[j + k] * d; if (b >= 0) for (let k = 0; k < 6; k++) v[b + k] += W[j + 6 + k] * d;
    for (let k = r * SC, e = k + this.sn[r]; k < e; k++) v[this.si[k]] += this.sj[k] * this.im[this.si[k]] * d;
  }
}
