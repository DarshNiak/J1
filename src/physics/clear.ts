/** Finds a place to stand the machine: clear of every object, on ground it can drive away from. Used by recover(), never per frame. */
import { PROPS, type PropState } from '../contracts';
import { SPEC } from '../spec';
import type { TerrainImpl } from './terrain';
import { qmat } from './props';

/** Footprint of the machine in transport pose, chassis frame, metres. */
export interface Extent { x: number; zMin: number; zMax: number; low: number }
export interface Pose { x: number; z: number; yaw: number }
interface Block { x: number; z: number; /** horizontal parts of the three half axes */ ax: number[]; az: number[]; r: number; top: number; holds: boolean }

const GAP = 0.2, EXIT = 2, REACH = 24, STEP = 0.5, LOOSE_MIN = 300;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function blocks(props: readonly PropState[]): Block[] {
  const m = new Float64Array(9), out: Block[] = [];
  for (const p of props) {
    if (p.def.kind === 'buried_cable') continue;
    const k = PROPS[p.def.kind], h = k.half, q = p.quat; qmat(q.x, q.y, q.z, q.w, m, 0);
    const up = Math.abs(m[3]) * h[0] + Math.abs(m[4]) * h[1] + Math.abs(m[5]) * h[2];
    out.push({ x: p.pos.x + m[1] * h[1], z: p.pos.z + m[7] * h[1], ax: [m[0] * h[0], m[1] * h[1], m[2] * h[2]], az: [m[6] * h[0], m[7] * h[1], m[8] * h[2]], r: Math.hypot(...h), top: p.pos.y + m[4] * h[1] + up, holds: k.mass === 0 || !!p.def.fixed || k.mass >= LOOSE_MIN });
  }
  return out;
}
/** Separating axes on the ground plane; a tilted object counts as its full shadow. */
function touches(b: Block, cx: number, cz: number, s: number, c: number, hx: number, hz: number): boolean {
  const dx = b.x - cx, dz = b.z - cz, far = b.r + Math.hypot(hx, hz); if (dx * dx + dz * dz > far * far) return false;
  const apart = (ux: number, uz: number) => {
    const l = Math.hypot(ux, uz); if (l < 1e-6) return false; let r = hx * Math.abs(c * ux - s * uz) + hz * Math.abs(s * ux + c * uz);
    for (let i = 0; i < 3; i++) r += Math.abs(b.ax[i] * ux + b.az[i] * uz); return Math.abs(dx * ux + dz * uz) > r;
  };
  if (apart(c, -s) || apart(s, c)) return false;
  for (let i = 0; i < 3; i++) if (apart(b.ax[i], b.az[i]) || apart(-b.az[i], b.ax[i])) return false;
  return true;
}

export function clearPose(at: Pose, e: Extent, t: TerrainImpl, props: readonly PropState[]): Pose | null {
  const list = blocks(props), hx = e.x + GAP, F = SPEC.front, R = SPEC.rear, T = SPEC.halfTrack, lim = t.half - 1.5;
  const fits = (x: number, z: number, yaw: number): boolean => {
    const s = Math.sin(yaw), c = Math.cos(yaw), wx = (a: number, b: number) => x + c * a + s * b, wz = (a: number, b: number) => z - s * a + c * b, H = (a: number, b: number) => t.heightAt(wx(a, b), wz(a, b));
    for (const a of [-hx, hx]) for (const b of [e.zMin, e.zMax]) if (Math.abs(wx(a, b)) > lim || Math.abs(wz(a, b)) > lim) return false;
    // ground: the plane through the wheels
    const fl = H(T, F.z), fr = H(-T, F.z), rl = H(T, R.z), rr = H(-T, R.z), gz = (fl + fr - rl - rr) / 2 / (F.z - R.z), gx = (fl + rl - fr - rr) / 4 / T; if (Math.hypot(gx, gz) > 0.4) return false;
    const y0 = (fl + fr + rl + rr) / 4 - gz * (F.z + R.z) / 2, over = (a: number, b: number) => H(a, b) - y0 - gx * a - gz * b;
    const box = (z0: number, z1: number, firm: boolean) => { const mid = (z0 + z1) / 2; for (const b of list) if ((!firm || b.holds) && touches(b, wx(0, mid), wz(0, mid), s, c, hx, (z1 - z0) / 2) && b.top > t.heightAt(b.x, b.z) + 0.03) return true; return false; };
    if (box(e.zMin - GAP, e.zMax + GAP, false)) return false;
    for (const [w, rad] of [[F, F.radius], [R, R.radius]] as const) for (const a of [-T, T]) for (const u of [-0.35, 0, 0.35]) for (const v of [-0.3, 0, 0.3]) { const o = over(a + v, w.z + u * rad); if (o > 0.14 || o < -0.2) return false; }
    for (let b = e.zMin; b <= e.zMax; b += 0.4) for (let a = -hx; a <= hx; a += hx / 3) if (over(a, b) > e.low) return false;
    // not down a hole: dug out below the old ground, or with banks nearly all round
    if (t.heightAt(x, z) < t.original[t.idx(x, z)] - 0.6) return false;
    let banks = 0; for (let i = 0; i < 8; i++) { const a = 7 * Math.sin(i * Math.PI / 4), b = 7 * Math.cos(i * Math.PI / 4); if (Math.abs(wx(a, b)) < t.half && Math.abs(wz(a, b)) < t.half && over(a, b) > 0.8) banks++; } if (banks >= 6) return false;
    // and a way out, forwards or back
    const open = (z0: number, z1: number) => { if (box(z0, z1, true)) return false; for (const a of [-T, 0, T]) for (let b = z0; b <= z1; b += 0.25) if (Math.abs(over(a, b)) > 0.45) return false; return true; };
    return open(e.zMax, e.zMax + EXIT) || open(e.zMin - EXIT, e.zMin);
  };
  for (let r = 0; r <= REACH; r += STEP) {
    const n = r ? Math.max(8, Math.round(2 * Math.PI * r / 0.7)) : 1;
    for (let k = 0; k <= 8; k++) for (const sign of k % 8 ? [1, -1] : [1]) { // nearest spot first, then the smallest turn
      const yaw = at.yaw + sign * k * Math.PI / 8;
      for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI, x = at.x + r * Math.sin(a), z = at.z + r * Math.cos(a); if (fits(x, z, yaw)) return { x, z, yaw: wrap(yaw) }; }
    }
  }
  return null;
}
