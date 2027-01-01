/** Working the breaker and the pallet forks. Like the rest of the bot: Controls in, public Sim state out. */
import { PROPS, type PropState } from '../../src/contracts';
import { SPEC, loaderFK } from '../../src/spec';
import type { Bot, Result } from './bot';
import { DEG, backhoeIKNear, clamp, rotate, toLocal, wrap, yawOf } from './ik';

const HARD = new Set(['rock', 'concrete', 'asphalt']);
const J = ['swing', 'boom', 'dipper', 'bucket'] as const;
type P2 = { x: number; z: number };

// ---------- breaker ----------
/** Chisel angle of the breaker while it works: near upright. */
const UP = -90 * DEG;
/** Top of the unbroken ground, under any rubble. */
export function solidAt(b: Bot, p: P2): number { const t = b.sim.terrain, i = clamp(Math.round((p.z + t.half) / t.cell), 0, t.n - 1) * t.n + clamp(Math.round((p.x + t.half) / t.cell), 0, t.n - 1); return t.height[i] - t.loose[i]; }
/** Chisel tip: same pin as the bucket, a different length. */
const reachY = (b: Bot, p: P2, y: number, slack = 25 * DEG) => backhoeIKNear(toLocal(b.sim.state, { x: p.x, y: y + (SPEC.breaker.length - SPEC.backhoe.bucketLength), z: p.z }), UP, slack);
export const canHammer = (b: Bot, p: P2): boolean => { const g = b.sim.terrain.heightAt(p.x, p.z); return !!reachY(b, p, g + 0.25) && !!reachY(b, p, solidAt(b, p) - 0.3); };
export interface Blows extends Result { down: number; blows: number }
/** Set the point down on a spot, lean on it, hammer until the solid is `to` (world y) or the spot gives no more. */
export function hammerAt(b: Bot, p: P2, to: number, o: { timeout?: number; push?: number; quit?: number } = {}): Blows {
  b.digSeat(); b.c.aux = 0; const s = b.sim.state, t0 = b.time, y0 = solidAt(b, p), g = b.sim.terrain.heightAt(p.x, p.z), cut = 15 * DEG;
  const end = (ok: boolean, why?: string): Blows => { b.release(); b.c.aux = 0; return { ok, why, error: solidAt(b, p) - to, time: b.time - t0, down: y0 - solidAt(b, p), blows }; };
  let blows = 0;
  const over = reachY(b, p, g + 0.25); if (!over) return end(false, 'out of reach');
  // up first if the point is in a hole, then across, then down
  if (b.tipWorld().y < g + 0.15 || Math.abs(wrap(s.swing - over.swing)) > cut) b.until(() => s.boom > over.boom + 4 * DEG, 3, () => { b.c.boom = 0.8; });
  b.release(); const m = b.moveJoints(over, { tol: 2 * DEG, timeout: 8 }); if (!m.ok) return end(false, `approach: ${m.why}`);
  let low = y0, lowAt = b.time, acc = 0; const sat = s.tilt.pitch;
  const spent = () => b.time - lowAt > (o.quit ?? 5);
  b.until(() => solidAt(b, p) <= to || spent(), o.timeout ?? 12, () => {
    const now = solidAt(b, p); if (now < low - 0.01) { low = now; lowAt = b.time; }
    const q = b.joints(), tip = b.sim.terrain.heightAt(p.x, p.z), 
      // lean on it, but stop short of jacking the back of the machine off its legs
      light = clamp((Math.abs(s.tilt.pitch - sat) / DEG - 0.6) / 1.2, 0, 1.5), want = reachY(b, p, chiselY(b) - (o.push ?? 0.06) * (1 - light), 35 * DEG);
    if (want) for (const k of J) b.c[k] = clamp((want[k] - q[k]) * 12 * (k === 'bucket' ? -1 : 1), -1, 1); else for (const k of J) b.c[k] = 0;
    // squeeze the trigger only once the point has weight on it
    b.c.aux = chiselY(b) < tip + 0.05 ? 1 : 0; acc += (s.hammer?.rate ?? 0) / 60; blows = Math.round(acc);
  });
  const ok = solidAt(b, p) <= to; return end(ok, ok ? undefined : spent() ? 'the spot gives no more' : 'timeout');
}
export function chiselY(b: Bot): number {
  const t = b.tipWorld(), j = b.joints(), a = j.boom + j.dipper + j.bucket;
  return t.y + Math.sin(a) * (SPEC.breaker.length - SPEC.backhoe.bucketLength);
}
/** Break a set of points down to `depth` under their starting height, nearest first, in layers one spot can manage. */
export function breakArea(b: Bot, pts: (P2 & { y: number })[], depth: number, o: { timeout?: number; done?: () => boolean } = {}): { left: number; out: number; time: number; spots: number } {
  const t0 = b.time, tries = new Map<P2, number>(), LAYER = 0.15; let spots = 0;
  const todo = (d: number) => pts.filter((p) => solidAt(b, p) > p.y - d && HARD.has(b.sim.terrain.soilAt(p.x, p.z)) && (tries.get(p) ?? 0) < 4);
  for (let d = Math.min(LAYER, depth); ; d = Math.min(depth, d + LAYER)) {
    for (;;) {
      if (o.done?.() || b.time - t0 > (o.timeout ?? 900)) break;
      const list = todo(d).filter((p) => canHammer(b, p)); if (!list.length) break;
      const tip = b.tipWorld(), near = (p: P2) => Math.hypot(p.x - tip.x, p.z - tip.z) + (tries.get(p) ?? 0) * 3;
      const p = list.reduce((a, q) => (near(q) < near(a) ? q : a)); tries.set(p, (tries.get(p) ?? 0) + 1); spots++;
      hammerAt(b, p, Math.max(p.y - d, solidAt(b, p) - 0.28), { timeout: 8 });
    }
    if (d >= depth - 1e-6 || o.done?.() || b.time - t0 > (o.timeout ?? 900)) break; tries.clear();
  }
  // leave the point clear of the ground
  b.until(() => chiselY(b) > b.sim.terrain.heightAt(b.tipWorld().x, b.tipWorld().z) + 0.5, 4, () => { b.c.boom = 1; }); b.release(); tries.clear();
  const left = todo(depth); return { left: left.length, out: left.filter((p) => !canHammer(b, p)).length, time: b.time - t0, spots };
}

// ---------- forks ----------
/** Joints for tines with their underside `h` above the tyres' ground, `tilt` back. */
export function forkPose(h: number, tilt = 0): { arm: number; bucket: number } {
  const arm = Math.asin(clamp((h + SPEC.forks.thickness - SPEC.loader.pivot.y) / SPEC.loader.armLength, -1, 1));
  return { arm: clamp(arm, SPEC.loader.arm.min, SPEC.loader.arm.max), bucket: clamp(tilt - arm, SPEC.loader.bucket.min, SPEC.loader.bucket.max) };
}
/** Machine origin to the face of the rack, with the forks at `h`. */
export const rackAt = (h: number): number => { const p = forkPose(h); return loaderFK(p.arm, p.bucket).pin.z; };
const round = (p: PropState) => PROPS[p.def.kind].shape === 'cyl';
/** How far the load reaches toward someone coming at it along `yaw`. */
export function depthAlong(p: PropState, yaw: number): number { const [hx, , hz] = PROPS[p.def.kind].half, a = yaw - yawOf(p.quat); return round(p) ? hz : Math.abs(Math.cos(a)) * hz + Math.abs(Math.sin(a)) * hx; }
/** Headings the forks can go in on: any of four sides of a pallet, square across a pipe or log. */
export function entries(p: PropState): number[] {
  if (round(p)) { const a = rotate(p.quat, { x: 1, y: 0, z: 0 }), y = Math.atan2(-a.z, a.x); return [y, wrap(y + Math.PI)]; }
  const y = yawOf(p.quat); return [0, 1, 2, 3].map((k) => wrap(y + (k * Math.PI) / 2));
}
export const upright = (p: PropState): number => rotate(p.quat, { x: 0, y: 1, z: 0 }).y;
/** Where the machine should stand to start on a load: `run` metres short of having it on the rack. */
export const standFor = (p: PropState, yaw: number, run: number, h = 0.02) => { const d = rackAt(h) + depthAlong(p, yaw) + run; return { x: p.pos.x - Math.sin(yaw) * d, z: p.pos.z - Math.cos(yaw) * d, yaw }; };
const held = (b: Bot, id: string) => !!b.sim.state.forks?.ids.includes(id);
/** From a few metres away on the line: lower, drive in, tilt back, lift to carrying height. */
export function pickUp(b: Bot, p: PropState, yaw: number, o: { h?: number; carry?: number } = {}): Result {
  b.driveSeat(); const t0 = b.time, h = o.h ?? 0.02, lo = forkPose(h), id = p.def.id;
  const end = (ok: boolean, why?: string): Result => { b.release(); return { ok, why, error: 0, time: b.time - t0 }; };
  let r = b.moveLoader(lo.arm, lo.bucket, { tol: 0.7 * DEG }); if (!r.ok) return end(false, `lower: ${r.why}`);
  if (round(p)) b.until(() => false, 1.2, () => { b.c.loaderArm = -0.15; }); // tines right on the ground, or they roll it away
  b.release(); const at = standFor(p, yaw, -0.03, h);
  r = b.driveTo({ ...at, speed: 0.7, tol: 0.06, timeout: 20 }); // being stopped by the load is normal
  b.moveLoader(lo.arm, lo.bucket + 7 * DEG, { timeout: 4 }); const up = forkPose(o.carry ?? 0.45, round(p) ? 16 * DEG : 8 * DEG); b.moveLoader(up.arm, up.bucket, { timeout: 8 }); b.wait(0.5);
  return end(held(b, id), held(b, id) ? undefined : `not on the forks after driving in (${r.why ?? 'arrived'})`);
}
/** Lower the load to the ground where the machine stands, then back out from under it. */
export function setDown(b: Bot, p: PropState, o: { back?: number; h?: number } = {}): Result {
  b.driveSeat(); const t0 = b.time, s = b.sim.state, id = p.def.id, lo = forkPose(o.h ?? 0.0), yaw = yawOf(s.quat);
  b.stop(); b.moveLoader(lo.arm + 6 * DEG, lo.bucket - 2 * DEG, { timeout: 8 }); b.moveLoader(lo.arm, lo.bucket, { timeout: 5, tol: 0.7 * DEG });
  if (round(p)) b.moveLoader(lo.arm + 2 * DEG, lo.bucket - 10 * DEG, { timeout: 3 }); // let it roll off the tips
  b.until(() => !held(b, id), 2, () => { b.c.loaderArm = -0.1; }); b.release();
  const from = { ...p.pos }, k = o.back ?? 2, r = b.driveTo({ x: s.pos.x - Math.sin(yaw) * k, z: s.pos.z - Math.cos(yaw) * k, yaw, reverse: true, speed: 0.8, timeout: 15 });
  const drag = Math.hypot(p.pos.x - from.x, p.pos.z - from.z), free = !held(b, id), ok = r.ok && free && drag < 0.5;
  return { ok, why: ok ? undefined : !free ? 'still on the forks' : drag >= 0.5 ? `moved ${drag.toFixed(2)} m while backing out` : r.why, error: drag, time: b.time - t0 };
}
/** Where to stand to push a tipped load upright: on the side its top faces. Null if it is not on its side. */
export function rightingStand(p: PropState, run = 1.5): { x: number; z: number; yaw: number } | null {
  const u = rotate(p.quat, { x: 0, y: 1, z: 0 }), n = Math.hypot(u.x, u.z); if (n < 0.7) return null;
  const d = rackAt(0.6) + SPEC.forks.length + PROPS[p.def.kind].half[1] + run, c = { x: p.pos.x + u.x * PROPS[p.def.kind].half[1], z: p.pos.z + u.z * PROPS[p.def.kind].half[1] };
  return { x: c.x + (u.x / n) * d, z: c.z + (u.z / n) * d, yaw: Math.atan2(-u.x, -u.z) };
}
/** From that stand: tines at chest height, push until it stands, back off. */
export function right(b: Bot, p: PropState): Result {
  const t0 = b.time, hi = forkPose(0.6), yaw = yawOf(b.sim.state.quat); b.driveSeat(); b.moveLoader(hi.arm, hi.bucket);
  const ok = b.until(() => upright(p) > 0.98, 12, () => { const s = b.sim.state.pos; b.steerAt(s.x + Math.sin(yaw) * 4, s.z + Math.cos(yaw) * 4); b.pedals(1, 0.6); }); b.stop(); b.release(); b.wait(0.5);
  const s = b.sim.state.pos; b.driveTo({ x: s.x - Math.sin(yaw) * 2.5, z: s.z - Math.cos(yaw) * 2.5, yaw, reverse: true, speed: 0.8, timeout: 12 });
  const up = upright(p); return { ok: ok && up > 0.95, why: up > 0.95 ? undefined : `still leaning, upright ${up.toFixed(2)}`, error: 1 - up, time: b.time - t0 };
}
