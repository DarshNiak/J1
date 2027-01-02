/** Buildings: upright boxes that nothing drives through. */
import type { Region } from '../contracts';
import { placeSolids } from '../render/layout';

export interface Wall { x: number; z: number; y: number; top: number; c: number; s: number; hx: number; hz: number; yaw: number }
export class Walls {
  list: Wall[] = []; near: Wall[] = [];
  /** Result of `inside`: depth to the nearest face and the way out. */
  pen = 0; nx = 0; ny = 0; nz = 0;
  load(r: Region): void { this.near = []; this.list = placeSolids(r).map((b) => ({ x: b.x, z: b.z, y: b.y, top: b.y + b.h, c: Math.cos(b.yaw), s: Math.sin(b.yaw), hx: b.hx, hz: b.hz, yaw: b.yaw })); }
  gather(x: number, z: number, d: number): void { this.near.length = 0; for (const w of this.list) if (Math.hypot(w.x - x, w.z - z) < d + w.hx + w.hz) this.near.push(w); }
  /** Is a point in this one? */
  inside(w: Wall, x: number, y: number, z: number): boolean {
    if (y >= w.top) return false; const dx = x - w.x, dz = z - w.z, a = w.c * dx - w.s * dz, b = w.s * dx + w.c * dz, px = w.hx - Math.abs(a), pz = w.hz - Math.abs(b), py = w.top - y; if (px <= 0 || pz <= 0) return false;
    this.nx = this.ny = this.nz = 0; if (py < px && py < pz) { this.pen = py; this.ny = 1; } else if (px < pz) { const q = a < 0 ? -1 : 1; this.pen = px; this.nx = w.c * q; this.nz = -w.s * q; } else { const q = b < 0 ? -1 : 1; this.pen = pz; this.nx = w.s * q; this.nz = w.c * q; } return true;
  }
  /** Does an upright box at (x, z), heading yaw, reaching hx to the sides, f ahead and r behind, touch a building? */
  hits(x: number, z: number, yaw: number, hx: number, f: number, r: number): boolean {
    const c = Math.cos(yaw), s = Math.sin(yaw), m = (f - r) / 2, hz = (f + r) / 2, cx = x + s * m, cz = z + c * m;
    for (const w of this.list) {
      const dx = cx - w.x, dz = cz - w.z, k = Math.abs(w.c * c + w.s * s), q = Math.abs(w.s * c - w.c * s); // the two frames' axes against each other
      if (Math.abs(w.c * dx - w.s * dz) < w.hx + hx * k + hz * q && Math.abs(w.s * dx + w.c * dz) < w.hz + hx * q + hz * k && Math.abs(c * dx - s * dz) < hx + w.hx * k + w.hz * q && Math.abs(s * dx + c * dz) < hz + w.hx * q + w.hz * k) return true;
    } return false;
  }
  /** Move a round thing out of the buildings, the shortest way. */
  out(p: { x: number; z: number }, r: number): boolean {
    let moved = false; for (let n = 0; n < 3; n++) { let hit = false; for (const w of this.list) { const dx = p.x - w.x, dz = p.z - w.z, a = w.c * dx - w.s * dz, b = w.s * dx + w.c * dz, px = w.hx + r - Math.abs(a), pz = w.hz + r - Math.abs(b); if (px <= 1e-6 || pz <= 1e-6) continue; hit = moved = true; const u = px < pz ? (a < 0 ? -1 : 1) * (w.hx + r + 0.01) : a, v = px < pz ? b : (b < 0 ? -1 : 1) * (w.hz + r + 0.01); p.x = w.x + w.c * u + w.s * v; p.z = w.z - w.s * u + w.c * v; } if (!hit) break; } return moved;
  }
  /** Does a straight cable from a to b run into one? */
  blocks(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    for (const w of this.list) {
      const o = [w.c * (ax - w.x) - w.s * (az - w.z), w.s * (ax - w.x) + w.c * (az - w.z)], d = [w.c * (bx - ax) - w.s * (bz - az), w.s * (bx - ax) + w.c * (bz - az)], h = [w.hx, w.hz]; let t0 = 0, t1 = 1;
      for (let k = 0; k < 2; k++) if (Math.abs(d[k]) < 1e-9) { if (Math.abs(o[k]) > h[k]) t1 = -1; } else { const p = (-h[k] - o[k]) / d[k], q = (h[k] - o[k]) / d[k]; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
      if (t0 < t1 && Math.min(ay + (by - ay) * t0, ay + (by - ay) * t1) < w.top) return true;
    } return false;
  }
}
