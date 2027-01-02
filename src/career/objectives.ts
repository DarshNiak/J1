import { PROPS, type PropState, type Sim, type SiteDef, type Terrain } from '../contracts';
import { backhoeFK, loaderFK } from '../spec';
import { inShape, markerOf, toLocal, toWorld, type Objective } from './types';

export interface Reading {
  done: boolean;
  progress: number;      // 0..1, honest: 1 only when done
  text: string;          // "2.4 / 6.0 t"
  accuracy: number | null; // 0..1, null when there is nothing to be accurate about
  short?: Short[];       // digs that are nearly done: the places still too shallow
  why?: string;          // something is in place but does not count yet: what to do about it
}
/** A place on a dig floor and how many metres it still has to go. */
export interface Short { x: number; z: number; left: number }
/** Height of the ground as it was at load, bilinear. */
export function originalAt(t: Terrain, x: number, z: number): number {
  const fx = Math.min(t.n - 1.001, Math.max(0, (x + t.half) / t.cell)), fz = Math.min(t.n - 1.001, Math.max(0, (z + t.half) / t.cell));
  const i = fx | 0, k = fz | 0, u = fx - i, v = fz - k, o = t.original, n = t.n, a = k * n + i;
  return (o[a] * (1 - u) + o[a + 1] * u) * (1 - v) + (o[a + n] * (1 - u) + o[a + n + 1] * u) * v;
}
export function toMachineWorld(sim: Sim, l: { x: number; y: number; z: number }) {
  const { pos, quat: q } = sim.state;
  const tx = 2 * (q.y * l.z - q.z * l.y), ty = 2 * (q.z * l.x - q.x * l.z), tz = 2 * (q.x * l.y - q.y * l.x);
  return { x: pos.x + l.x + q.w * tx + q.y * tz - q.z * ty, y: pos.y + l.y + q.w * ty + q.z * tx - q.x * tz, z: pos.z + l.z + q.w * tz + q.x * ty - q.y * tx };
}
/** How far the working cutting edge is below the original ground; negative = above. */
export function edgeDepth(sim: Sim): { depth: number; x: number; z: number } {
  const s = sim.state;
  const w = toMachineWorld(sim, s.seat === 'dig' ? backhoeFK(s).tip : loaderFK(s.loaderArm, s.loaderBucket).lip);
  return { depth: originalAt(sim.terrain, w.x, w.z) - w.y, x: w.x, z: w.z };
}
export const heading = (sim: Sim): number => {
  const q = sim.state.quat;
  return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
};
/** Where a prop really is. Its `pos` is the centre of its base and turns with it, so a pipe that has rolled over
 *  reports a `pos` on its top. Take the centre of the body, and its lowest and highest points from there. `high` is where a
 *  cylinder's upper end is. */
export function bodyOf(p: PropState): { x: number; z: number; base: number; top: number; high: { x: number; z: number } } {
  const k = PROPS[p.def.kind], [hx, hy, hz] = k.half, q = p.quat, up = { x: 2 * (q.x * q.y - q.w * q.z), y: 1 - 2 * (q.x * q.x + q.z * q.z), z: 2 * (q.y * q.z + q.w * q.x) };
  const along = { x: 1 - 2 * (q.y * q.y + q.z * q.z), y: 2 * (q.x * q.y + q.w * q.z), z: 2 * (q.x * q.z - q.w * q.y) }, ax = Math.abs(along.y), az = Math.abs(2 * (q.y * q.z - q.w * q.x));
  const down = k.shape === 'box' ? hx * ax + hy * Math.abs(up.y) + hz * az : hy; // round things: the middle of a pipe, so a little tilt does not matter
  const x = p.pos.x + up.x * hy, y = p.pos.y + up.y * hy, z = p.pos.z + up.z * hy, e = k.shape === 'cyl' ? Math.sign(along.y) * hx : 0;
  return { x, z, base: y - down, top: y + (k.shape === 'cyl' ? hx * ax + hy * Math.sqrt(Math.max(0, 1 - ax * ax)) : down), high: { x: x + along.x * e, z: z + along.z * e } };
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const m = (v: number) => `${v.toFixed(2)} m`;

/** A trench station counts when it is this close to the target depth. */
export const DEPTH_TOL = 0.06;
/** The breaker can smash a block or a boulder. The physics keeps it in the list, parked far below the map. */
const broken = (q: PropState) => q.pos.y < -20;
const fork = (q: PropState) => q.def.kind === 'pallet' || q.def.kind === 'bricks';
const HARD = new Set(['rock', 'concrete', 'asphalt']);
/** Slack on how deep ground must be cracked. */
export const BREAK_TOL = 0.03;
const TRENCH_FRAC = 0.9;
/** Stations that must be deep enough. One short one is always forgiven, however short the trench. */
export const stationsNeeded = (n: number) => Math.min(n - 1, Math.ceil(n * TRENCH_FRAC - 1e-9));
/** Show where it is shallow once this share of the needed floor is down. */
const NEARLY = 0.6;
const atDepth = (share: number, done: boolean) => `${done ? 100 : Math.min(99, Math.floor(share * 100))}% at depth`;

export type Gauge = (sim: Sim) => Reading;

/** Builds a live measurement for one objective. Precomputes sample points so a reading is a few hundred lookups. */
export function gauge(o: Objective, site: SiteDef, sim: Sim): Gauge {
  const t = sim.terrain;
  const shape = 'marker' in o ? markerOf(site, o.marker).shape : null;
  const cells = (shrink: number): Int32Array => {
    const out: number[] = [], s = shape!, r = s.type === 'circle' ? s.r : Math.hypot(s.hx, s.hz);
    const i0 = Math.max(0, Math.floor((s.x - r + t.half) / t.cell)), i1 = Math.min(t.n - 1, Math.ceil((s.x + r + t.half) / t.cell));
    const k0 = Math.max(0, Math.floor((s.z - r + t.half) / t.cell)), k1 = Math.min(t.n - 1, Math.ceil((s.z + r + t.half) / t.cell));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) if (inShape(s, i * t.cell - t.half, k * t.cell - t.half, -shrink)) out.push(k * t.n + i);
    return Int32Array.from(out);
  };
  switch (o.kind) {
    case 'drive': return (sim) => {
      const s = shape!, d = Math.hypot(sim.state.pos.x - s.x, sim.state.pos.z - s.z), done = inShape(s, sim.state.pos.x, sim.state.pos.z);
      return { done, progress: done ? 1 : clamp(1 - d / 40, 0, 0.95), text: done ? 'There' : `${Math.round(d)} m`, accuracy: null };
    };
    case 'park': return (sim) => {
      const s = shape!, st = sim.state, { u, v } = toLocal(s, st.pos.x, st.pos.z), hz = s.type === 'rect' ? s.hz : s.r, hx = s.type === 'rect' ? s.hx : s.r;
      const inside = Math.abs(u) < hx * 0.6 && Math.abs(v) < hz * 0.55, off = o.yaw === undefined ? 0 : Math.abs(wrap(heading(sim) - o.yaw));
      const facing = off < 0.35, still = Math.abs(st.speed) < 0.15, done = inside && facing && still, d = Math.hypot(u, v);
      return {
        done, progress: done ? 1 : inside ? (facing ? 0.9 : 0.7) : clamp(0.6 - d / 50), accuracy: clamp(1 - Math.abs(u) / (hx * 1.2) - off),
        text: done ? 'Parked' : !inside ? `${Math.max(1, Math.round(d))} m` : !facing ? 'Wrong way round' : 'Now stop',
      };
    };
    case 'pose': return (sim) => {
      const s = sim.state;
      const pr = o.pose === 'seatDig' ? +(s.seat === 'dig') : o.pose === 'seatDrive' ? +(s.seat === 'drive')
        : o.pose === 'stabsDown' ? clamp((Math.min(s.stabL, 0.6) + Math.min(s.stabR, 0.6)) / 1.2) : 1 - clamp((s.stabL + s.stabR) / 2);
      const planted = o.pose !== 'stabsDown' || (s.stabL > 0.5 && s.stabR > 0.5), done = planted && pr > 0.88;
      return { done, progress: done ? 1 : Math.min(0.95, pr), text: done ? 'Done' : '', accuracy: null };
    };
    case 'trench': {
      const s = shape!, len = s.type === 'rect' ? s.hz : s.r, half = s.type === 'rect' ? s.hx : s.r, across = Math.max(3, Math.round((half * 2) / 0.12)), n = Math.max(5, Math.round((len * 2) / 0.2));
      // Deepest point across the width at each station along the line: a V-shaped trench still has an invert.
      const need = stationsNeeded(n), px = new Float64Array(n * across), pz = new Float64Array(n * across), po = new Float64Array(n * across);
      for (let a = 0; a < n; a++) for (let b = 0; b < across; b++) {
        const w = toWorld(s, -half + ((b + 0.5) / across) * 2 * half, -len + ((a + 0.5) / n) * 2 * len), i = a * across + b;
        px[i] = w.x; pz[i] = w.z; po[i] = originalAt(t, w.x, w.z);
      }
      return () => {
        let ok = 0, over = 0, sum = 0; const short: Short[] = [];
        for (let a = 0; a < n; a++) {
          const at = a * across + (across >> 1); let d = 0;
          for (let b = 0; b < across; b++) { const i = a * across + b; const e = po[i] - t.heightAt(px[i], pz[i]); if (e > d) d = e; }
          if (d >= o.depth - DEPTH_TOL) ok++; else short.push({ x: px[at], z: pz[at], left: o.depth - DEPTH_TOL - d });
          over += Math.max(0, d - o.depth - DEPTH_TOL); sum += clamp(d / (o.depth - DEPTH_TOL));
        }
        const share = ok / need, done = ok >= need;
        return { done, progress: done ? 1 : Math.min(0.99, (sum / n) * 0.5 + share * 0.5), text: atDepth(share, done), accuracy: clamp(1 - over / n / 0.4), short: !done && share >= NEARLY ? short : undefined };
      };
    }
    case 'pit': {
      const idx = cells(0.1);
      return () => {
        let ok = 0, over = 0, sum = 0; const short: Short[] = [];
        for (const i of idx) { const d = t.original[i] - t.height[i]; if (d >= o.depth - DEPTH_TOL) ok++; else short.push({ x: (i % t.n) * t.cell - t.half, z: Math.floor(i / t.n) * t.cell - t.half, left: o.depth - DEPTH_TOL - d }); over += Math.max(0, d - o.depth - DEPTH_TOL); sum += clamp(d / o.depth); }
        const n = idx.length || 1, frac = ok / n, done = frac >= o.frac;
        return { done, progress: done ? 1 : Math.min(0.99, (sum / n) * 0.5 + (frac / o.frac) * 0.5), text: atDepth(frac / o.frac, done), accuracy: clamp(1 - over / n / 0.5), short: !done && frac / o.frac >= NEARLY ? short : undefined };
      };
    }
    case 'break': {
      // Whole until nothing hard is left above the depth asked for: a thin crust or a sliver would still catch the bucket. Once cracked it stays cracked, even if the machine packs the rubble down
      const all = cells(0), hard = all.filter((i) => HARD.has(t.soilIndexAt(i))), idx = hard.length ? hard : all, cracked = new Uint8Array(idx.length);
      const X = (i: number) => (i % t.n) * t.cell - t.half, Z = (i: number) => Math.floor(i / t.n) * t.cell - t.half, hardAt = (i: number, y: number) => HARD.has(t.soilAt(X(i), Z(i), y));
      const plate = Array.from(idx, (i) => hard.length > 0 && !hardAt(i, t.original[i] - o.depth - 0.06));
      return () => {
        let ok = 0, sum = 0; const short: Short[] = [];
        for (let n = 0; n < idx.length; n++) {
          const i = idx[n], top = t.height[i] - t.loose[i], d = t.original[i] - top;
          if (!cracked[n] && (plate[n] && d > 0.02 ? !hardAt(i, top - 0.01) : d >= o.depth - BREAK_TOL)) cracked[n] = 1;
          if (cracked[n]) { ok++; sum++; continue; }
          short.push({ x: X(i), z: Z(i), left: Math.max(0.01, o.depth - d) }); sum += clamp(d / o.depth);
        }
        const n = idx.length || 1, frac = ok / n, done = frac >= o.frac;
        return { done, progress: done ? 1 : Math.min(0.99, (sum / n) * 0.5 + (frac / o.frac) * 0.5), text: `${done ? 100 : Math.min(99, Math.floor((frac / o.frac) * 100))}% broken`, accuracy: null, short: !done && frac / o.frac >= NEARLY ? short : undefined };
      };
    }
    case 'level': {
      const idx = cells(0);
      return () => {
        let ok = 0, err = 0, start = 0;
        for (const i of idx) {
          const target = o.level === 'original' ? t.original[i] : o.level, e = t.height[i] - target, e0 = t.original[i] - target;
          const bad = o.side === 'below' ? Math.max(0, e) : o.side === 'above' ? Math.max(0, -e) : Math.abs(e);
          if (bad <= o.tol) ok++;
          const bad0 = o.side === 'below' ? Math.max(0, e0) : o.side === 'above' ? Math.max(0, -e0) : Math.abs(e0);
          if (bad0 <= o.tol) start++;
          err += o.side === 'below' ? bad + Math.max(0, -e - 0.15) : o.side === 'above' ? bad + Math.max(0, e - 0.35) : bad; // gouging the road or heaping it too high also counts
        }
        const n = idx.length || 1, frac = ok / n, done = frac >= o.frac, f0 = Math.min(start / n, o.frac - 0.01);
        // mean error of twice the tolerance scores nothing; half the tolerance scores 0.75
        return { done, progress: done ? 1 : clamp((frac - (o.level === 'original' ? 0 : f0)) / (o.frac - (o.level === 'original' ? 0 : f0)), 0, 0.99), text: `${Math.round(frac * 100)}% of ${Math.round(o.frac * 100)}%`, accuracy: clamp(1 - err / n / (o.tol * 2)) };
      };
    }
    case 'heap': {
      const idx = cells(0);
      return () => {
        let v = 0;
        for (const i of idx) v += Math.max(0, t.height[i] - t.original[i]);
        v *= t.cell * t.cell;
        return { done: v >= o.m3, progress: clamp(v / o.m3), text: `${v.toFixed(1)} / ${o.m3.toFixed(1)} m\u00b3`, accuracy: null };
      };
    }
    case 'load': return (sim) => {
      const tt = (sim.props.find((q) => q.def.id === o.prop)?.loadMass ?? 0) / 1000;
      return { done: tt >= o.tonnes, progress: clamp(tt / o.tonnes), text: `${tt.toFixed(1)} / ${o.tonnes.toFixed(1)} t`, accuracy: clamp(1 - Math.max(0, tt / o.tonnes - 1.15) * 1.5) };
    };
    case 'place': return (sim) => {
      let c = 0, text = '', why: string | undefined, left = 0;
      for (const q of sim.props) if (o.props.includes(q.def.id) && !broken(q)) {
        left++;
        // off its feet, the tines cannot get under it
        if (fork(q) && 1 - 2 * (q.quat.x ** 2 + q.quat.z ** 2) < 0.5) why = 'That load has gone over. Push it high up, from the side its top is facing, and it stands again. Pushing at the bottom only rolls it further.';
        const b = bodyOf(q); if (!inShape(shape!, b.x, b.z)) continue;
        if (sim.state.forks?.ids.includes(q.def.id)) { text = 'Set it down'; continue; }
        if (o.below === undefined) { c++; continue; }
        // buried means all of it: deep enough in the middle, and no end left up on the bank
        const mid = originalAt(t, b.x, b.z) - b.base, proud = b.top - originalAt(t, b.high.x, b.high.z);
        if (mid >= o.below && proud <= 0) c++;
        else if (mid >= 0.1) { text = proud > 0 ? 'Sticking up' : 'Not down yet'; why = 'Part of it is above the ground. Push the high end along the trench, or dig that end out, until it lies flat in the bottom.'; }
      }
      const done = c >= o.count; if (left < o.count) { text = 'Broken'; why = 'Too many are in pieces to finish this. Pause and start again.'; }
      return { done, progress: clamp(c / o.count), text: done || !text ? `${c} / ${o.count}` : text, accuracy: null, why: done ? undefined : why };
    };
    case 'clear': return (sim) => {
      let c = 0;
      for (const q of sim.props) if (o.props.includes(q.def.id) && !broken(q) && !inShape(shape!, bodyOf(q).x, bodyOf(q).z)) c++;
      return { done: c >= o.props.length, progress: c / o.props.length, text: `${c} / ${o.props.length}`, accuracy: null };
    };
  }
}
export { m as metres };
