/**
 * THE single source of truth for machine geometry. Physics and the 3D model both read it.
 * Units: metres, kg, seconds, newtons, radians. Y up.
 * Machine local frame: origin on the ground midway between the axles.
 * +Z = forward (loader end), -Z = rear (backhoe end), +X = machine LEFT.
 */
const d = Math.PI / 180;
export const SPEC = {
  mass: 7700, // whole machine, empty buckets
  halfTrack: 0.87,
  front: { z: 1.085, radius: 0.53, width: 0.34, maxSteer: 40 * d, oscillation: 8 * d },
  rear: { z: -1.085, radius: 0.72, width: 0.45 },
  chassis: { halfWidth: 0.55, bottom: 0.38, top: 1.25, zMin: -1.75, zMax: 1.75 },
  cab: { halfWidth: 0.72, bottom: 1.1, top: 2.85, zMin: -1.25, zMax: 0.35 },
  engineMaxPower: 70000, idleRpm: 850, maxRpm: 2200,
  gearsKmh: [6, 10, 20, 38], // top speeds; same gears in reverse
  loader: {
    pivot: { y: 1.75, z: -0.1 }, armLength: 2.746,
    arm: { min: -42.5 * d, max: 38 * d },      // elevation of pivot->bucket pin above forward horizontal
    bucket: { min: -83 * d, max: 78 * d },   // RELATIVE to arm; floor elevation = arm + bucket. + = crowd, - = dump
    width: 2.24, depth: 0.95, height: 0.85, capacity: 1.0, mass: 430, armMass: 480,
  },
  backhoe: {
    kingpost: { y: 0.75, z: -1.95 }, // swing axis (vertical)
    boomOffset: 0.25,                // boom foot pin is this far outward from the swing axis
    boomLength: 2.6, dipperLength: 1.6, bucketLength: 0.95, // pin-to-pin, pin-to-pin, pin-to-tooth-tip
    swing: { min: -90 * d, max: 90 * d },  // 0 = straight back; + swings the arm toward machine LEFT (+X)
    boom: { min: -60 * d, max: 75 * d },   // elevation above outward horizontal
    dipper: { min: -155 * d, max: -20 * d }, // RELATIVE to boom; more negative = folded in
    bucket: { min: -160 * d, max: 50 * d },  // RELATIVE to dipper; more negative = curled in
    width: 0.6, capacity: 0.18, boomMass: 420, dipperMass: 280, bucketMass: 170,
  },
  /** Breaker hangs from the dipper end pin (same joint as the rear bucket): pin to chisel tip. */
  breaker: { length: 0.95, pointRadius: 0.05, bodyRadius: 0.17, mass: 340 },
  /** Forks hang from the loader bucket pin. Tines lie along the bucket floor direction. Rack stands up behind them. */
  forks: { length: 1.1, spacing: 0.56, width: 0.1, thickness: 0.05, rackWidth: 1.3, rackHeight: 0.9, mass: 290 },
  stabilizer: { z: -1.95, x: 1.0, padHalf: 0.22, upY: 0.55, downY: -0.35 }, // pad height in machine frame, state 0=up..1=down
} as const;

export interface BackhoeJoints { swing: number; boom: number; dipper: number; bucket: number }
export interface V3 { x: number; y: number; z: number }

/** Forward kinematics in machine frame. In the arm plane `out` is horizontal away from the swing axis. */
export function backhoeFK(j: BackhoeJoints): { foot: V3; elbow: V3; wrist: V3; tip: V3 } {
  const b = SPEC.backhoe, s = Math.sin(j.swing), c = Math.cos(j.swing);
  const at = (out: number, y: number): V3 => ({ x: s * out, y, z: b.kingpost.z - c * out });
  const a1 = j.boom, a2 = a1 + j.dipper, a3 = a2 + j.bucket;
  let o = b.boomOffset, y: number = b.kingpost.y;
  const foot = at(o, y);
  o += Math.cos(a1) * b.boomLength; y += Math.sin(a1) * b.boomLength; const elbow = at(o, y);
  o += Math.cos(a2) * b.dipperLength; y += Math.sin(a2) * b.dipperLength; const wrist = at(o, y);
  o += Math.cos(a3) * b.bucketLength; y += Math.sin(a3) * b.bucketLength; const tip = at(o, y);
  return { foot, elbow, wrist, tip };
}
/** Loader bucket pin and cutting-edge centre, machine frame. */
export function loaderFK(arm: number, bucket: number): { pin: V3; lip: V3 } {
  const l = SPEC.loader, a = arm + bucket;
  const pin = { x: 0, y: l.pivot.y + Math.sin(arm) * l.armLength, z: l.pivot.z + Math.cos(arm) * l.armLength };
  return { pin, lip: { x: 0, y: pin.y + Math.sin(a) * l.depth, z: pin.z + Math.cos(a) * l.depth } };
}
/** Road-travel pose. */
export const TRANSPORT = { loaderArm: -24 * d, loaderBucket: 60 * d, swing: 0, boom: 72 * d, dipper: -150 * d, bucket: -60 * d, stab: 0 };
