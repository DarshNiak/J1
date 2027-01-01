/** Hydraulic ram anchors and four-bar linkages. Anchors were solved numerically so each ram's longest length stays under twice its
 *  shortest over the joint range in SPEC, which is what lets a one-stage ram reach both ends. Planar: a = outward/forward, b = up. */
import { SPEC } from '../spec';
export type P2 = [number, number];
export const rot = (p: P2, a: number): P2 => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
export const add = (p: P2, q: P2): P2 => [p[0] + q[0], p[1] + q[1]];
const len = (p: P2, q: P2) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const L = SPEC.loader, B = SPEC.backhoe;

/** Ear on the fork carriage, behind the rack so the load can sit flat against it. Stays inside the same linkage and ram travel. */
export const FORK_EAR: P2 = [0.36, 1.75];
export const ANCH = {
  // loader, arm frame: origin pivot, a along pivot -> bucket pin
  liftBase: [0.327, -0.902] as P2, liftArm: [1.55, 0.6] as P2, elbow: [1.72, 0.68] as P2,
  tiltBase: [L.armLength - 1.848, 0.328] as P2, tiltPivot: [L.armLength - 0.422, 0.121] as P2, tiltRocker: 0.472, tiltLink: 0.519, tiltEar: [0.41, 1.222] as P2,
  // backhoe. boomBase relative to the boom foot, kingpost frame
  boomBase: [-0.099, 0.415] as P2, boomArm: [1.3, 0.297] as P2, dipBase: [1.35, 0.449] as P2, dipHorn: [-0.41, 0.112] as P2,
  bktBase: [B.dipperLength - 1.421, 0.163] as P2, bktPivot: [B.dipperLength - 0.183, -0.06] as P2, bktRocker: 0.407, bktLink: 0.335, bktEar: [0.26, 1.659] as P2,
  // swing rams, top view: a = across (x), b = forward of the swing axis
  swingBase: [0.405, 0.75] as P2, swingLug: [0.25, 0.11] as P2,
};
/** Rocker/link joint of a four-bar: P rocker pivot, H bucket ear. */
function fourBar(P: P2, H: P2, r: number, l: number): P2 {
  const D = Math.min(r + l - 1e-4, Math.max(Math.abs(r - l) + 1e-4, len(P, H))), a = (r * r - l * l + D * D) / (2 * D), h = Math.sqrt(Math.max(0, r * r - a * a)), ex = (H[0] - P[0]) / D, ey = (H[1] - P[1]) / D;
  return [P[0] + ex * a - ey * h, P[1] + ey * a + ex * h];
}
const ear = (e: P2, ang: number): P2 => [e[0] * Math.cos(e[1] + ang), e[0] * Math.sin(e[1] + ang)];
/** Loader linkage in the arm frame. */
export function tiltLinkage(bucket: number, at: P2 = ANCH.tiltEar) {
  const H = add([L.armLength, 0], ear(at, bucket));
  return { K: fourBar(ANCH.tiltPivot, H, ANCH.tiltRocker, ANCH.tiltLink), H };
}
/** Backhoe bucket linkage in the dipper frame. */
export function bucketLinkage(bucket: number) {
  const H = add([B.dipperLength, 0], ear(ANCH.bktEar, bucket));
  return { K: fourBar(ANCH.bktPivot, H, ANCH.bktRocker, ANCH.bktLink), H };
}
export interface Ram { min: number; max: number }
const range = (lo: number, hi: number, f: (t: number) => number): Ram => { let min = 9, max = 0; for (let i = 0; i <= 60; i++) { const v = f(lo + (hi - lo) * i / 60); min = Math.min(min, v); max = Math.max(max, v); } return { min, max }; };
export const RAMS = {
  lift: range(L.arm.min, L.arm.max, (t) => len(ANCH.liftBase, rot(ANCH.liftArm, t))),
  tilt: range(L.bucket.min, L.bucket.max, (t) => len(ANCH.tiltBase, tiltLinkage(t).K)),
  boom: range(B.boom.min, B.boom.max, (t) => len(ANCH.boomBase, rot(ANCH.boomArm, t))),
  dipper: range(B.dipper.min, B.dipper.max, (t) => len([ANCH.dipBase[0] - B.boomLength, ANCH.dipBase[1]], rot(ANCH.dipHorn, t))),
  bucket: range(B.bucket.min, B.bucket.max, (t) => len(ANCH.bktBase, bucketLinkage(t).K)),
  swing: range(B.swing.min, B.swing.max, (t) => len(ANCH.swingBase, rot(ANCH.swingLug, t))),
};
