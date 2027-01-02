/** Path planner for the bot: hybrid A* over forward and reverse arcs, in rear-axle coordinates. */
import { PROPS, type PropState } from '../../src/contracts';
import { SPEC } from '../../src/spec';
import { rotate, wrap, yawOf } from './ik';

export interface Pose { x: number; z: number; yaw: number }
export interface Leg { dir: 1 | -1; pts: Pose[] }
export interface Block { x: number; z: number; yaw: number; hx: number; hz: number }
const REAR = -SPEC.rear.z;
export const toAxle = (p: Pose): Pose => ({ x: p.x - Math.sin(p.yaw) * REAR, z: p.z - Math.cos(p.yaw) * REAR, yaw: p.yaw });
/** Discs covering the machine, [distance ahead of the rear axle, radius]: loader bucket, body, tail. */
const BODY: [number, number][] = [[3.4, 1.2], [1.9, 1.05], [0.5, 1.15], [-1.1, 1.05]];

export function blocksFrom(props: readonly PropState[], skip: string[] = []): Block[] {
  return props.filter((p) => !skip.includes(p.def.id) && !p.def.kind.startsWith('buried')).map((p) => {
    const [hx, hy, hz] = PROPS[p.def.kind].half, a = rotate(p.quat, { x: 1, y: 0, z: 0 }), fallen = Math.abs(a.y) > 0.5;
    return { x: p.pos.x, z: p.pos.z, yaw: fallen ? 0 : yawOf(p.quat), hx: fallen ? Math.max(hx, hy) : hx, hz: fallen ? Math.max(hz, hy) : hz };
  });
}
const gap = (b: Block, x: number, z: number) => {
  const dx = x - b.x, dz = z - b.z, c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - b.hx), Math.max(0, Math.abs(dx * s + dz * c) - b.hz));
};
export function hits(p: Pose, blocks: Block[], margin = 0.1): boolean {
  if (Math.abs(p.x) > 36 || Math.abs(p.z) > 36) return true;
  for (const [d, r] of BODY) { const x = p.x + Math.sin(p.yaw) * d, z = p.z + Math.cos(p.yaw) * d; for (const b of blocks) if (gap(b, x, z) < r + margin) return true; }
  return false;
}
/** Poses are machine origins; the returned legs are rear-axle points. Null if no way is found. */
export function plan(from: Pose, to: Pose, blocks: Block[], limit = 120000): Leg[] | null {
  const a = toAxle(from), b = toAxle(to), STEP = 0.7, K = [-0.3, -0.15, 0, 0.15, 0.3];
  interface N { p: Pose; g: number; f: number; dir: 1 | -1 | 0; up: N | null }
  const h = (p: Pose) => Math.max(Math.hypot(p.x - b.x, p.z - b.z), Math.abs(wrap(p.yaw - b.yaw)) / 0.3);
  const key = (p: Pose, d: number) => `${Math.round(p.x / 0.5)},${Math.round(p.z / 0.5)},${Math.round(wrap(p.yaw) / 0.2)},${d}`;
  const near = blocks;
  if (hits(b, near, 0)) return null; // something stands on the goal
  const heap: N[] = [], best = new Map<string, number>();
  const push = (n: N) => { let i = heap.push(n) - 1; while (i) { const u = (i - 1) >> 1; if (heap[u].f <= n.f) break; heap[i] = heap[u]; i = u; } heap[i] = n; };
  const pop = () => { const t = heap[0], e = heap.pop()!; if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1].f < heap[c].f) c++; if (heap[c].f >= e.f) break; heap[i] = heap[c]; i = c; } heap[i] = e; } return t; };
  push({ p: a, g: 0, f: h(a), dir: 0, up: null });
  for (let n = 0; heap.length && n < limit; n++) {
    const c = pop();
    if (Math.hypot(c.p.x - b.x, c.p.z - b.z) < 0.5 && Math.abs(wrap(c.p.yaw - b.yaw)) < 0.16) {
      const list: N[] = []; for (let q: N | null = c; q; q = q.up) list.unshift(q);
      const legs: Leg[] = [];
      for (let i = 1; i < list.length; i++) {
        const d = list[i].dir as 1 | -1;
        if (!legs.length || legs[legs.length - 1].dir !== d) legs.push({ dir: d, pts: [list[i - 1].p] });
        legs[legs.length - 1].pts.push(list[i].p);
      }
      return legs;
    }
    for (const dir of [1, -1] as const) for (const k of K) {
      const ds = STEP * dir, mid = c.p.yaw + (ds * k) / 2, p = { x: c.p.x + Math.sin(mid) * ds, z: c.p.z + Math.cos(mid) * ds, yaw: wrap(c.p.yaw + ds * k) };
      // may leave a spot that already touches something, but not go deeper in
      if (hits(p, near) && !(c.g < 2.5 && hits(c.p, near, 0))) continue;
      const g = c.g + STEP * (dir < 0 ? 1.3 : 1) + (c.dir && c.dir !== dir ? 2.5 : 0) + Math.abs(k) * 0.3, id = key(p, dir);
      if ((best.get(id) ?? Infinity) <= g) continue;
      best.set(id, g); push({ p, g, f: g + h(p) * 1.05, dir, up: c });
    }
  }
  return null;
}
