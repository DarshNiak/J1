/** Where the ears are, and what lies around them: trees, moving water, open sky. Read from the region map, no allocation per frame. */
import type { Listener, V3 } from '../../contracts';
import type { Region } from '../contracts';
import { clamp, smooth } from '../../audio/dsp';

/** Trucks are watched from further back than the backhoe, so levels are true at 14 m instead of 12. */
export class Ear {
  x = 0; y = 0; z = 0; rx = 1; rz = 0; pan = 0; gain = 1; lp = 18000;
  place(at: Listener): void {
    const h = Math.hypot(at.right.x, at.right.z); this.x = at.pos.x; this.y = at.pos.y; this.z = at.pos.z;
    if (h > 0.01) { this.rx = at.right.x / h; this.rz = at.right.z / h; }
  }
  hear(p: V3): this {
    const dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, p.y - this.y, dz);
    this.pan = clamp(((dx * this.rx + dz * this.rz) / (d + 2)) * 0.8, -0.85, 0.85); this.gain = d < 14 ? 1 : (14 / d) ** 1.15; this.lp = 18000 / (1 + (d / 32) ** 1.4); return this;
  }
}
const CELL = 8;
export class Land {
  /** 0..1 */ woods = 0; open = 0; river = 0; riverPan = 0; /** river heard from far is only its low part */ riverLp = 8000;
  region: Region | null = null;
  private w = 0; private head = new Int32Array(0); private next = new Int32Array(0); private scanT = 0;
  set(r: Region): void {
    this.region = r; const w = (this.w = Math.ceil(r.size / CELL) + 1), n = Math.floor(r.trees.length / 5); this.head = new Int32Array(w * w).fill(-1); this.next = new Int32Array(n); this.scanT = 0;
    for (let i = 0; i < n; i++) { const c = this.cell(r.trees[i * 5], r.trees[i * 5 + 1]); this.next[i] = this.head[c]; this.head[c] = i; }
  }
  private cell(x: number, z: number): number { const h = this.region!.size / 2, w = this.w; return clamp(Math.floor((z + h) / CELL), 0, w - 1) * w + clamp(Math.floor((x + h) / CELL), 0, w - 1); }
  /** Every tree within reach, roughly. */
  near(x: number, z: number, reach: number, f: (i: number) => void): void {
    if (!this.region) return;
    for (let b = z - reach; b < z + reach + CELL; b += CELL) for (let a = x - reach; a < x + reach + CELL; a += CELL) for (let i = this.head[this.cell(Math.min(a, x + reach), Math.min(b, z + reach))]; i >= 0; i = this.next[i]) f(i);
  }
  private at(x: number, z: number): number { const r = this.region!, h = r.size / 2; return clamp(Math.round((z + h) / r.cell), 0, r.n - 1) * r.n + clamp(Math.round((x + h) / r.cell), 0, r.n - 1); }
  /** Twice a second is enough for things this big. */
  scan(dt: number, e: Ear): void {
    const r = this.region; if (!r || (this.scanT -= dt) > 0) return; this.scanT = 0.5;
    let sum = 0, pan = 0, far = 0;
    for (let dz = -72; dz <= 72; dz += 8) for (let dx = -72; dx <= 72; dx += 8) {
      const v = this.at(e.x + dx, e.z + dz), l = r.water[v]; if (!(l === l)) continue;
      const f = Math.hypot(r.flow[2 * v], r.flow[2 * v + 1]); if (f < 0.1) continue;
      const d2 = dx * dx + dz * dz + (l - e.y) ** 2 + 40, g = f ** 1.3 / d2; sum += g; far += g * Math.sqrt(d2); pan += (g * (dx * e.rx + dz * e.rz)) / Math.sqrt(d2 + 60);
    }
    this.river = clamp(sum * 9) ** 0.7; if (sum > 0) { this.riverPan = clamp((pan / sum) * 0.9, -0.75, 0.75); this.riverLp = 9000 / (1 + (far / sum / 22) ** 1.5); }
    let n = 0; this.near(e.x, e.z, 20, (i) => { if (r.trees[i * 5 + 4] !== 2) n += Math.min(1, r.trees[i * 5 + 3] / 9); }); this.woods = clamp(n / 26) ** 0.6;
    let low = 0; for (let k = 0; k < 16; k++) { const a = (k * Math.PI) / 8, d = k % 2 ? 45 : 90; low += r.height[this.at(e.x + Math.cos(a) * d, e.z + Math.sin(a) * d)] / 16; }
    this.open = smooth(3, 15, r.height[this.at(e.x, e.z)] - low);
  }
}
