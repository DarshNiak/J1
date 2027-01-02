/** Inverse kinematics and frame helpers for the test bot. Pure maths on spec.ts, no physics. */
import { SPEC, backhoeFK, type BackhoeJoints, type V3 } from '../../src/spec';
import type { Quat } from '../../src/contracts';

export const DEG = Math.PI / 180;
const B = SPEC.backhoe, L = SPEC.loader;
const EPS = 1e-9;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const within = (v: number, r: { min: number; max: number }) => v >= r.min - EPS && v <= r.max + EPS;

// ---------- frames ----------
export function rotate(q: Quat, v: V3): V3 {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + q.y * tz - q.z * ty,
    y: v.y + q.w * ty + q.z * tx - q.x * tz,
    z: v.z + q.w * tz + q.x * ty - q.y * tx,
  };
}
export interface Frame { pos: V3; quat: Quat }
export function toWorld(f: Frame, p: V3): V3 {
  const r = rotate(f.quat, p);
  return { x: r.x + f.pos.x, y: r.y + f.pos.y, z: r.z + f.pos.z };
}
export function toLocal(f: Frame, p: V3): V3 {
  const { x, y, z, w } = f.quat;
  return rotate({ x: -x, y: -y, z: -z, w }, { x: p.x - f.pos.x, y: p.y - f.pos.y, z: p.z - f.pos.z });
}
/** Heading of local +Z. + = turned toward machine left. */
export function yawOf(q: Quat): number { const f = rotate(q, { x: 0, y: 0, z: 1 }); return Math.atan2(f.x, f.z); }
export const yawQuat = (yaw: number): Quat => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

// ---------- backhoe ----------
/** Bucket attitude = elevation of wrist->tooth tip in the arm plane.
 *  -90 deg: teeth straight down, mouth toward the machine. -180: level, mouth up. 0: mouth down. */
export const attitude = (j: BackhoeJoints) => j.boom + j.dipper + j.bucket;

/** Exact solution for a tooth-tip position (machine frame) and bucket attitude, or null if a limit forbids it. */
export function backhoeIK(tip: V3, att: number): BackhoeJoints | null {
  const dx = tip.x, dz = tip.z - B.kingpost.z;
  const out = Math.hypot(dx, dz);
  const swing = out < 1e-6 ? 0 : Math.atan2(dx, -dz);
  const wo = out - Math.cos(att) * B.bucketLength - B.boomOffset;
  const wy = tip.y - Math.sin(att) * B.bucketLength - B.kingpost.y;
  const r = Math.hypot(wo, wy), a = B.boomLength, b = B.dipperLength;
  if (r > a + b || r < a - b) return null;
  // The dipper always folds downward (negative), so the elbow-up branch is the only one.
  const boom = Math.atan2(wy, wo) + Math.acos(clamp((a * a + r * r - b * b) / (2 * a * r), -1, 1));
  const dipper = Math.acos(clamp((a * a + b * b - r * r) / (2 * a * b), -1, 1)) - Math.PI;
  let bucket = att - boom - dipper;
  while (bucket < B.bucket.min - EPS) bucket += 2 * Math.PI;
  while (bucket > B.bucket.max + EPS) bucket -= 2 * Math.PI;
  const ok = within(swing, B.swing) && within(boom, B.boom) && within(dipper, B.dipper) && within(bucket, B.bucket);
  return ok ? { swing, boom, dipper, bucket } : null;
}
/** Same, but may depart from the wanted attitude by up to `slack` rad to become reachable. */
export function backhoeIKNear(tip: V3, att: number, slack = 40 * DEG): BackhoeJoints | null {
  for (let e = 0; e <= slack + EPS; e += 2 * DEG) {
    const j = backhoeIK(tip, att + e) ?? (e > 0 ? backhoeIK(tip, att - e) : null);
    if (j) return j;
  }
  return null;
}
/** Tooth-tip point in the arm plane: `out` from the swing axis, height y, at a swing angle. */
export const armPlane = (swing: number, out: number, y: number): V3 =>
  ({ x: Math.sin(swing) * out, y, z: B.kingpost.z - Math.cos(swing) * out });

/** ASSUMED depth of the rear bucket shell behind its mouth line; spec.ts does not give one. */
export const BUCKET_SHELL = 0.4;
/** Lowest point of the bucket, machine frame. */
export function bucketLowest(j: BackhoeJoints): number {
  const { wrist, tip } = backhoeFK(j), a = attitude(j);
  // shell lies opposite the mouth normal; mouth normal = attitude - 90 deg
  const mid = (wrist.y + tip.y) / 2 + Math.cos(a) * BUCKET_SHELL;
  return Math.min(wrist.y, tip.y, mid);
}
/** Joints that keep the whole bucket above `clear` while tilting the load as little as possible.
 *  `out` asks for the wrist at that distance from the swing axis; `hold` is how hard (rad of tilt traded per metre).
 *  tilt = how far the mouth leans from straight up. */
export function carryPose(swing: number, clear: number, out?: number, hold = 0.2): { joints: BackhoeJoints; tilt: number } | null {
  let best: { joints: BackhoeJoints; tilt: number } | null = null, cost = Infinity;
  for (let bm = B.boom.min; bm <= B.boom.max + EPS; bm += 2.5 * DEG)
    for (let dp = B.dipper.min; dp <= B.dipper.max + EPS; dp += 2.5 * DEG) {
      const bucket = clamp(-Math.PI - bm - dp, B.bucket.min, B.bucket.max);
      const joints = { swing, boom: bm, dipper: dp, bucket };
      if (bucketLowest(joints) < clear) continue;
      const tilt = Math.abs(attitude(joints) + Math.PI);
      const w = backhoeFK(joints).wrist, o = Math.hypot(w.x, w.z - B.kingpost.z);
      const c = tilt + (out === undefined ? 0 : hold * Math.abs(o - out));
      if (c < cost) { cost = c; best = { joints, tilt }; }
    }
  return best;
}

// ---------- loader ----------
/** Lip at a height with the floor as near level as the limits allow, tipping it nose-down if it must. */
export function loaderLow(lipY: number): { arm: number; bucket: number; floor: number } | null {
  for (let f = 0; f >= -40 * DEG; f -= DEG / 2) { const r = loaderIK(lipY, f); if (r) return { ...r, floor: f }; }
  return null;
}
/** Arm and bucket joints that put the cutting edge at `lipY` (machine frame) with the floor at `floor` elevation. */
export function loaderIK(lipY: number, floor = 0): { arm: number; bucket: number } | null {
  const s = (lipY - Math.sin(floor) * L.depth - L.pivot.y) / L.armLength;
  if (Math.abs(s) > 1) return null;
  const arm = Math.asin(s), bucket = floor - arm;
  return within(arm, L.arm) && within(bucket, L.bucket) ? { arm, bucket } : null;
}
