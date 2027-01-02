/**
 * The machine: a tree of rigid links in generalised coordinates (chassis + 9 joints + 4 wheel spins).
 * Joints are exact by construction, so a 170 kg bucket can carry the whole 7.7 t machine without stretch.
 * Each substep solves one implicit velocity problem: hydraulic cylinders with pressure limits (active set),
 * tyres, ground contacts, tool resistance and prop contacts (projected Gauss-Seidel).
 */
import { SOILS, type Bus, type Controls, type Tuning, type V3 } from '../contracts';
import { SPEC, TRANSPORT } from '../spec';
import { feeFactors, NF, SP } from './soil';
import type { TerrainImpl } from './terrain';
import { Contacts, MAXC, qmat, type PropWorld } from './props';

const G = 9.81, NB = 15, N = 19, MAXR = 260, NL = 10;
const { loader: LD, backhoe: BH, front: FR, rear: RE, stabilizer: ST } = SPEC;
const HT = SPEC.halfTrack, WB = FR.z - RE.z;
// dof: 0-2 v, 3-5 w, 6 axle, 7 loader arm, 8 loader bucket, 9 swing, 10 boom, 11 dipper, 12 bucket, 13/14 stabilisers, 15-18 wheels
export const J = { osc: 6, arm: 7, lb: 8, swing: 9, boom: 10, dipper: 11, bucket: 12, stL: 13, stR: 14 };
const PARENT = [-1, 0, 0, 2, 0, 4, 5, 6, 0, 0];
const OFF = [[0, 0, 0], [0, FR.radius, FR.z], [0, LD.pivot.y, LD.pivot.z], [0, 0, LD.armLength], [0, BH.kingpost.y, BH.kingpost.z], [0, 0, -BH.boomOffset], [0, 0, -BH.boomLength], [0, 0, -BH.dipperLength], [ST.x, ST.upY, ST.z], [-ST.x, ST.upY, ST.z]];
/** local joint axis: 0 = x, 1 = y, 2 = z; sign so that + matches the SPEC angle */
const AXD = [0, 2, 0, 0, 1, 0, 0, 0, 1, 1], AXS = [1, 1, -1, -1, -1, 1, 1, 1, -1, -1];
const SWINGM = 250, AXLEM = 450, STABM = 90;
const CH_M = SPEC.mass - (AXLEM + LD.armMass + LD.mass + SWINGM + BH.boomMass + BH.dipperMass + BH.bucketMass + 2 * STABM);
const BK = SPEC.breaker, FK = SPEC.forks;
const MASS = [CH_M, AXLEM, LD.armMass, LD.mass, SWINGM, BH.boomMass, BH.dipperMass, BH.bucketMass, STABM, STABM];
const COM = [[0, 0.92, 0], [0, 0, 0], [0, 0.02, 1.25], [0, 0.28, 0.34], [0, 0.05, -0.1], [0, 0.05, -1.3], [0, 0.05, -0.75], [0, 0.12, -0.5], [0, 0.35, 0], [0, 0.35, 0]];
const INERT = [[4300, 5200, 1500], [25, 130, 125], [290, 480, 200], [55, 230, 210], [12, 8, 12], [245, 245, 10], [62, 62, 6], [18, 20, 9], [8, 3, 8], [8, 3, 8]];
const IW = [22, 22, 60, 60], RAD = [FR.radius, FR.radius, RE.radius, RE.radius], WID = [FR.width, FR.width, RE.width, RE.width];
const KT = [5.5e5, 5.5e5, 7e5, 7e5];

/** Rear bucket: angle between the pin-to-teeth line and the floor plate. */
const BETA = 40 * Math.PI / 180, SB = Math.sin(BETA), CB = Math.cos(BETA), RFL = 0.6;
export interface Tool { link: number; front: boolean; w: number; len: number; tip: [number, number, number]; t: [number, number, number]; n: [number, number, number]; side: number }
/** One bucket's working state, shared with the soil code. World vectors are refreshed every substep. */
export interface ToolState extends Tool { c: Float64Array; tw: Float64Array; nw: Float64Array; sw: Float64Array; v: Float64Array; depth: number; force: number; mass: number; fill: number; soil: number }
type Shape = Omit<Tool, 'link' | 'front'>;
const FRONT: Shape = { w: LD.width, len: LD.depth, tip: [0, 0, LD.depth], t: [0, 0, 1], n: [0, 1, 0], side: 0.55 }, FORKS: Shape = { w: FK.width * 2, len: FK.length, tip: [0, -FK.thickness, FK.length], t: [0, 0, 1], n: [0, 1, 0], side: 0.3 };
const REAR: Shape = { w: BH.width, len: RFL, tip: [0, 0, -BH.bucketLength], t: [0, -SB, -CB], n: [0, -CB, SB], side: 0.4 }, BREAKER: Shape = { w: BK.pointRadius * 2, len: 0.3, tip: [0, 0, -BK.length], t: [0, 0, -1], n: [0, -1, 0], side: 0.5 };
const tool = (t: Tool): ToolState => ({ ...t, c: new Float64Array(3), tw: new Float64Array(3), nw: new Float64Array(3), sw: new Float64Array(3), v: new Float64Array(3), depth: 0, force: 0, mass: 0, fill: 0, soil: 0 });

/** A hydraulic function. fp/fm: max cylinder effort in + / - direction (Nm, or N for stabilisers). */
interface Cyl { dof: number; name: string; fp: number; fm: number; rate: number; min: number; max: number }
const P_RELIEF = 2.3e7, Q_MAX = 2.75e-3; // 230 bar, 165 l/min
const Q_HAMMER = 1.5e-3, P_HAMMER = 1.5e7; // 90 l/min at 150 bar
const LEAN0 = 0.05, LEAN1 = 0.35; // rise of the back end, m, over which the breaker's relief fades out
const ST_TRAVEL = ST.upY - ST.downY;
const CYL: Cyl[] = [
  { dof: J.arm, name: 'loaderArm', fp: 150e3, fm: 95e3, rate: 0.62, min: LD.arm.min, max: LD.arm.max },
  { dof: J.lb, name: 'loaderBucket', fp: 64e3, fm: 48e3, rate: 1.35, min: LD.bucket.min, max: LD.bucket.max },
  { dof: J.swing, name: 'swing', fp: 26e3, fm: 26e3, rate: 0.85, min: BH.swing.min, max: BH.swing.max },
  { dof: J.boom, name: 'boom', fp: 102e3, fm: 80e3, rate: 0.72, min: BH.boom.min, max: BH.boom.max },
  { dof: J.dipper, name: 'dipper', fp: 64e3, fm: 84e3, rate: 0.95, min: BH.dipper.min, max: BH.dipper.max },
  { dof: J.bucket, name: 'bucket', fp: 40e3, fm: 54e3, rate: 1.7, min: BH.bucket.min, max: BH.bucket.max },
  { dof: J.stL, name: 'stabL', fp: 70e3, fm: 45e3, rate: 0.42, min: 0, max: ST_TRAVEL },
  { dof: J.stR, name: 'stabR', fp: 70e3, fm: 45e3, rate: 0.42, min: 0, max: ST_TRAVEL },
];
const NC = CYL.length;
/** Ground contact points that are not tyres or cutting edges. */
interface Pt { link: number; p: [number, number, number]; area: number; mu: number; kind: 'body' | 'pad' | 'chisel' | 'tipF' | 'tipR' | 'heelF' | 'heelR' | 'arm'; hu: number; hw: number }
const C0 = SPEC.chassis, K0 = SPEC.cab;
const pts = (rw: number, breaker = false, forks = false): Pt[] => {
  const o: Pt[] = [];
  const add = (link: number, p: [number, number, number], area: number, kind: Pt['kind'], mu = 0.5, hu = 0, hw = 0) => o.push({ link, p, area, mu, kind, hu, hw });
  for (const s of [1, -1]) {
    add(0, [s * C0.halfWidth, C0.bottom, C0.zMax], 0.12, 'body'); add(0, [s * C0.halfWidth, C0.bottom, C0.zMin], 0.12, 'body');
    add(0, [s * C0.halfWidth, C0.bottom, 0], 0.15, 'body');
    add(0, [s * K0.halfWidth, K0.top, K0.zMax], 0.1, 'body'); add(0, [s * K0.halfWidth, K0.top, K0.zMin], 0.1, 'body');
    add(0, [s * C0.halfWidth, C0.top, C0.zMax], 0.1, 'body');
    add(0, [s * (HT + RE.width / 2), RE.radius + 0.35, RE.z], 0.2, 'body', 0.7); add(0, [s * (HT + FR.width / 2), FR.radius + 0.2, FR.z], 0.15, 'body', 0.7);
    add(8 + (s > 0 ? 0 : 1), [0, 0, 0], ST.padHalf * ST.padHalf * 4, 'pad', 0.75, ST.padHalf, ST.padHalf);
    if (forks) { add(3, [s * FK.spacing / 2, -FK.thickness, FK.length], 0.012, 'tipF', 0.35); add(3, [s * FK.spacing / 2, -FK.thickness, 0.1], 0.1, 'arm', 0.4); add(3, [s * FK.rackWidth / 2, FK.rackHeight, 0], 0.05, 'arm'); }
    else { add(3, [s * LD.width / 2, 0, LD.depth], 0.022, 'tipF', 0.35); add(3, [s * (LD.width / 2 - 0.12), 0, 0.08], 0.28, 'heelF', 0.4, 0.15, 0.2); }
    add(2, [s * 0.62, 0.05, LD.armLength * 0.55], 0.1, 'arm');
    if (!breaker) add(7, [s * rw * 0.47, 0, -BH.bucketLength], 0.0055 * rw / 0.6, 'tipR', 0.4);
  }
  if (breaker) { add(7, [0, 0, -BK.length], Math.PI * BK.pointRadius ** 2, 'chisel', 0.7); for (const s of [1, -1]) add(7, [0, s * BK.bodyRadius, -BK.length * 0.62], 0.04, 'arm', 0.5); }
  else { add(7, [0, SB * RFL, -BH.bucketLength + CB * RFL], 0.13 * rw / 0.6, 'heelR', 0.4, 0.12, rw / 2);
  add(7, [0, 0.33, -0.18], 0.1, 'heelR', 0.4, 0.1, rw / 2); }
  add(6, [0, 0, -BH.dipperLength], 0.05, 'arm'); add(6, [0, -0.1, -0.8], 0.08, 'arm'); add(5, [0, 0.1, -BH.boomLength], 0.08, 'arm');
  add(5, [0, 0, -1.3], 0.1, 'arm'); add(4, [0, -0.35, -0.1], 0.1, 'body');
  return o;
};

export const IDLE = SPEC.idleRpm * Math.PI / 30, WMAX = SPEC.maxRpm * Math.PI / 30;
const TC_C = 0.0083; // pump torque / w^2 at stall

const S = { wheel: 0, drive: 24, pt: 30, tool: 130, prop: 140 }; // warm-start slots

export class Machine {
  // state
  p = new Float64Array(3); q = new Float64Array([0, 0, 0, 1]); nu = new Float64Array(N); jq = new Float64Array(NL); spin = new Float64Array(4);
  steer = 0; we = IDLE; gear = 2; gearT = 0; engineOn = true; engineLoad = 0;
  // kinematics, world
  R = new Float64Array(NL * 9); O = new Float64Array(NL * 3); private C = new Float64Array(NL * 3); private AX = new Float64Array(NL * 3);
  private W = new Float64Array(NL * 3); private bA = new Float64Array(NL * 3); private bAl = new Float64Array(NL * 3);
  private mass = new Float64Array(MASS); private lcom = new Float64Array(NL * 3);
  // dynamics
  private M = new Float64Array(NB * NB); private A = new Float64Array(NB * NB); private L = new Float64Array(NB * NB);
  private h = new Float64Array(NB); private rhs0 = new Float64Array(N); private v = new Float64Array(N); private jv = new Float64Array(NB * 3); private jw = new Float64Array(NB * 3);
  // rows
  private nr = 0; private JR = new Float64Array(MAXR * N); private BR = new Float64Array(MAXR * N);
  private tgt = new Float64Array(MAXR); private gam = new Float64Array(MAXR); private lo = new Float64Array(MAXR); private hi = new Float64Array(MAXR);
  private mu = new Float64Array(MAXR); private nrow = new Int32Array(MAXR); private pair = new Int32Array(MAXR); private lam = new Float64Array(MAXR); private dg = new Float64Array(MAXR); private slot = new Int32Array(MAXR);
  private pb = new Int32Array(MAXR); private pJ = new Float64Array(MAXR * 6); private pB = new Float64Array(MAXR * 6);
  private warm = new Float64Array(S.prop + 8);
  // cylinders
  spool = new Float64Array(NC); cylT = new Float64Array(NC); rates = new Float64Array(NC); private D = new Float64Array(NB); private tt = new Float64Array(NB); private tlo = new Float64Array(NB); private thi = new Float64Array(NB); private sat = new Int8Array(NB);
  private anchor = new Float64Array(NC).fill(NaN); private qReq = new Float64Array(NC); private qGot = new Float64Array(NC); private stopFlag = new Int8Array(NC); private reliefT = 0;
  hydP = 0; hydQ = 0; relief = false;
  // wheels
  load = new Float64Array(4); slipK = new Float64Array(4); sink = new Float64Array(4); wcon = new Uint8Array(4); wsoil = new Uint8Array(4); hub = new Float64Array(12); steerA = new Float64Array(4);
  private bx = new Float64Array(4); private by = new Float64Array(4); private wl = new Int32Array(4); private wn = new Float64Array(12); private wp = new Float64Array(12); private wf = new Float64Array(12); private kx = new Float64Array(4); private ky = new Float64Array(4);
  // ground points
  pts = pts(BH.width); private ptP = new Float64Array(64 * 3); private plast = new Float64Array(64).fill(1e9); ptN = new Float64Array(64); private ptRow = new Int32Array(64); private ptHit = new Float64Array(64);
  front = tool({ link: 3, front: true, ...FRONT });
  rear = tool({ link: 7, front: false, ...REAR });
  tuning: Tuning = { enginePower: 1, hydFlow: 1, hydPressure: 1, rearBucket: 'standard', tyres: 'industrial' };
  digForce = 0; tipRisk = 0; yawRate = 0; private tn: V3 = { x: 0, y: 1, z: 0 }; private drawT = 0; private time = 0; private quiet = new Float64Array(64); private prevPad = [0, 0]; private cquiet = 0;
  private driveRow = -1; private taxle = 0;

  constructor(private t: TerrainImpl, private bus: Bus) { for (let i = 0; i < NL; i++) for (let k = 0; k < 3; k++) this.lcom[i * 3 + k] = COM[i][k]; }

  setTuning(u: Partial<Tuning>): void {
    Object.assign(this.tuning, u);
    const b = this.breaker = this.tuning.rearTool === 'breaker', k = this.forks = this.tuning.frontTool === 'forks', r = this.rear, f = this.front;
    Object.assign(r, b ? BREAKER : REAR); if (!b) r.w = BH.width * this.widthFactor(); Object.assign(f, k ? FORKS : FRONT);
    this.base[7] = b ? BK.mass : MASS[7]; this.base[3] = k ? FK.mass : MASS[3]; this.com[7] = b ? [0, 0, -0.38] : COM[7]; this.com[3] = k ? [0, 0.2, 0.3] : COM[3]; this.iner[7] = b ? [19, 19, 6] : INERT[7]; this.iner[3] = k ? [48, 62, 46] : INERT[3];
    for (const i of [3, 7]) this.warm.fill(0, S.pt); this.pts = pts(b ? BH.width : r.w, b, k); this.plast.fill(1e9); this.ptN.fill(0); this.ptRow.fill(-1); this.kick = this.hammerFlow = 0; this.chisel = this.pts.findIndex((p) => p.kind === 'chisel');
  }
  /** Fitted tools, and what the breaker needs from the solver. */
  breaker = false; forks = false; hammerFlow = 0; kick = 0; private chisel = -1; private base = [...MASS]; private com = [...COM]; private iner = [...INERT]; private hq = 0;
  /** Push of the ground on the breaker point, N. */
  get chiselLoad(): number { return this.chisel >= 0 ? this.ptN[this.chisel] : 0; }
  widthFactor(): number { return this.tuning.rearBucket === 'narrow' ? 0.5 : this.tuning.rearBucket === 'wide' ? 1.5 : 1; }

  /** Upright at a spot, square to the slope, in the road-travel pose, at rest. */
  place(x: number, z: number, yaw: number): void {
    const lim = this.t.half - 4; x = Math.max(-lim, Math.min(lim, x)); z = Math.max(-lim, Math.min(lim, z));
    const s = Math.sin(yaw), c = Math.cos(yaw), hh = (a: number, b: number) => this.t.heightAt(x + c * a + s * b, z - s * a + c * b);
    const fl = hh(HT, FR.z), fr = hh(-HT, FR.z), rl = hh(HT, RE.z), rr = hh(-HT, RE.z);
    const gz = (fl + fr - rl - rr) / 2 / WB, gx = (fl + rl - fr - rr) / 2 / (2 * HT);
    // columns: X left, Y up, Z forward, squared up to the slope
    let zx = s, zy = gz, zz = c; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = c, xy = gx, xz = -s; const d = xx * zx + xy * zy + xz * zz; xx -= d * zx; xy -= d * zy; xz -= d * zz; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    const R = this.R; R[0] = xx; R[1] = yx; R[2] = zx; R[3] = xy; R[4] = yy; R[5] = zy; R[6] = xz; R[7] = yz; R[8] = zz;
    const o = { x: 0, y: 0, z: 0, w: 1 }; this.linkQuat(0, o); this.q[0] = o.x; this.q[1] = o.y; this.q[2] = o.z; this.q[3] = o.w;
    let up = -1e9; for (const [a, b, h] of [[HT, FR.z, fl], [-HT, FR.z, fr], [HT, RE.z, rl], [-HT, RE.z, rr]]) up = Math.max(up, h - (xy * a + zy * b));
    this.p[0] = x; this.p[1] = up - 0.03; this.p[2] = z;
    this.nu.fill(0); this.warm.fill(0); this.bx.fill(0); this.by.fill(0); this.load.fill(SPEC.mass * G / 4); this.sat.fill(0); this.anchor.fill(NaN); this.spool.fill(0); this.plast.fill(1e9); this.cylT.fill(0);
    this.jq.fill(0); this.jq[2] = TRANSPORT.loaderArm; this.jq[3] = TRANSPORT.loaderBucket; this.jq[4] = TRANSPORT.swing; this.jq[5] = TRANSPORT.boom; this.jq[6] = TRANSPORT.dipper; this.jq[7] = TRANSPORT.bucket;
    this.steer = 0; this.gear = 2; this.we = this.engineOn ? IDLE : 0; this.kin(); this.tools(0);
  }

  // ---------- kinematics ----------
  private kin(): void {
    const { R, O, C, AX, jq, p, q, lcom } = this;
    qmat(q[0], q[1], q[2], q[3], R, 0); O[0] = p[0]; O[1] = p[1]; O[2] = p[2];
    for (let i = 1; i < NL; i++) {
      const a = PARENT[i] * 9, b = i * 9, o = OFF[i], pi = PARENT[i] * 3, ax = AXD[i], s = AXS[i];
      let x = o[0], y = o[1]; const z = o[2];
      AX[i * 3] = R[a + ax] * s; AX[i * 3 + 1] = R[a + 3 + ax] * s; AX[i * 3 + 2] = R[a + 6 + ax] * s;
      if (i >= 8) { y -= jq[i]; x = o[0]; for (let k = 0; k < 9; k++) R[b + k] = R[a + k]; }
      else {
        const th = jq[i] * s, c = Math.cos(th), n = Math.sin(th);
        for (let r = 0; r < 3; r++) {
          const X = R[a + r * 3], Y = R[a + r * 3 + 1], Z = R[a + r * 3 + 2];
          if (ax === 0) { R[b + r * 3] = X; R[b + r * 3 + 1] = Y * c + Z * n; R[b + r * 3 + 2] = Z * c - Y * n; }
          else if (ax === 1) { R[b + r * 3] = X * c - Z * n; R[b + r * 3 + 1] = Y; R[b + r * 3 + 2] = Z * c + X * n; }
          else { R[b + r * 3] = X * c + Y * n; R[b + r * 3 + 1] = Y * c - X * n; R[b + r * 3 + 2] = Z; }
        }
      }
      for (let r = 0; r < 3; r++) O[i * 3 + r] = O[pi + r] + R[a + r * 3] * x + R[a + r * 3 + 1] * y + R[a + r * 3 + 2] * z;
    }
    for (let i = 0; i < NL; i++) { const b = i * 9, x = lcom[i * 3], y = lcom[i * 3 + 1], z = lcom[i * 3 + 2]; for (let r = 0; r < 3; r++) C[i * 3 + r] = O[i * 3 + r] + R[b + r * 3] * x + R[b + r * 3 + 1] * y + R[b + r * 3 + 2] * z; }
  }
  linkQuat(i: number, o: { x: number; y: number; z: number; w: number }): void {
    const R = this.R, a = i * 9, t = R[a] + R[a + 4] + R[a + 8];
    if (t > 0) { const s = Math.sqrt(t + 1) * 2; o.w = s / 4; o.x = (R[a + 7] - R[a + 5]) / s; o.y = (R[a + 2] - R[a + 6]) / s; o.z = (R[a + 3] - R[a + 1]) / s; }
    else if (R[a] > R[a + 4] && R[a] > R[a + 8]) { const s = Math.sqrt(1 + R[a] - R[a + 4] - R[a + 8]) * 2; o.w = (R[a + 7] - R[a + 5]) / s; o.x = s / 4; o.y = (R[a + 1] + R[a + 3]) / s; o.z = (R[a + 2] + R[a + 6]) / s; }
    else if (R[a + 4] > R[a + 8]) { const s = Math.sqrt(1 + R[a + 4] - R[a] - R[a + 8]) * 2; o.w = (R[a + 2] - R[a + 6]) / s; o.x = (R[a + 1] + R[a + 3]) / s; o.y = s / 4; o.z = (R[a + 5] + R[a + 7]) / s; }
    else { const s = Math.sqrt(1 + R[a + 8] - R[a] - R[a + 4]) * 2; o.w = (R[a + 3] - R[a + 1]) / s; o.x = (R[a + 2] + R[a + 6]) / s; o.y = (R[a + 5] + R[a + 7]) / s; o.z = s / 4; }
  }
  /** Link-local point to world. */
  world(link: number, x: number, y: number, z: number, o: Float64Array, a: number): void {
    const R = this.R, b = link * 9, c = link * 3; for (let r = 0; r < 3; r++) o[a + r] = this.O[c + r] + R[b + r * 3] * x + R[b + r * 3 + 1] * y + R[b + r * 3 + 2] * z;
  }
  /** World velocity of a point moving with a link. */
  velAt(link: number, x: number, y: number, z: number, o: Float64Array): void {
    const n = this.nu, O = this.O, rx = x - O[0], ry = y - O[1], rz = z - O[2];
    o[0] = n[0] + n[4] * rz - n[5] * ry; o[1] = n[1] + n[5] * rx - n[3] * rz; o[2] = n[2] + n[3] * ry - n[4] * rx;
    for (let i = link; i > 0; i = PARENT[i]) {
      const d = n[5 + i], a = i * 3, ax = this.AX[a], ay = this.AX[a + 1], az = this.AX[a + 2];
      if (i >= 8) { o[0] += ax * d; o[1] += ay * d; o[2] += az * d; }
      else { const sx = x - O[a], sy = y - O[a + 1], sz = z - O[a + 2]; o[0] += d * (ay * sz - az * sy); o[1] += d * (az * sx - ax * sz); o[2] += d * (ax * sy - ay * sx); }
    }
  }
  private tools(dt: number): void {
    for (const k of [this.front, this.rear]) {
      const b = k.link * 9, R = this.R; this.world(k.link, k.tip[0], k.tip[1], k.tip[2], k.c, 0);
      for (let r = 0; r < 3; r++) { k.tw[r] = R[b + r * 3 + 1] * k.t[1] + R[b + r * 3 + 2] * k.t[2]; k.nw[r] = R[b + r * 3 + 1] * k.n[1] + R[b + r * 3 + 2] * k.n[2]; k.sw[r] = R[b + r * 3]; }
      this.velAt(k.link, k.c[0], k.c[1], k.c[2], k.v);
    }
    void dt;
  }

  // ---------- mass matrix, bias, factorisation ----------
  private inertia(dt: number): void {
    const { M, h, R, O, C, AX, W, bA, bAl, nu, jv, jw } = this;
    M.fill(0); h.fill(0);
    W[0] = nu[3]; W[1] = nu[4]; W[2] = nu[5]; bA[0] = bA[1] = bA[2] = bAl[0] = bAl[1] = bAl[2] = 0;
    const g = dt > 0 ? G : G;
    for (let i = 0; i < NL; i++) {
      const i3 = i * 3;
      if (i > 0) { // velocity-product accelerations
        const p3 = PARENT[i] * 3, wx = W[p3], wy = W[p3 + 1], wz = W[p3 + 2], d = nu[5 + i], ax = AX[i3], ay = AX[i3 + 1], az = AX[i3 + 2];
        const rx = O[i3] - O[p3], ry = O[i3 + 1] - O[p3 + 1], rz = O[i3 + 2] - O[p3 + 2], qx = bAl[p3], qy = bAl[p3 + 1], qz = bAl[p3 + 2];
        const ux = wy * rz - wz * ry, uy = wz * rx - wx * rz, uz = wx * ry - wy * rx;
        bA[i3] = bA[p3] + qy * rz - qz * ry + wy * uz - wz * uy; bA[i3 + 1] = bA[p3 + 1] + qz * rx - qx * rz + wz * ux - wx * uz; bA[i3 + 2] = bA[p3 + 2] + qx * ry - qy * rx + wx * uy - wy * ux;
        if (i >= 8) { bA[i3] += 2 * d * (wy * az - wz * ay); bA[i3 + 1] += 2 * d * (wz * ax - wx * az); bA[i3 + 2] += 2 * d * (wx * ay - wy * ax); W[i3] = wx; W[i3 + 1] = wy; W[i3 + 2] = wz; bAl[i3] = qx; bAl[i3 + 1] = qy; bAl[i3 + 2] = qz; }
        else { W[i3] = wx + ax * d; W[i3 + 1] = wy + ay * d; W[i3 + 2] = wz + az * d; bAl[i3] = qx + d * (wy * az - wz * ay); bAl[i3 + 1] = qy + d * (wz * ax - wx * az); bAl[i3 + 2] = qz + d * (wx * ay - wy * ax); }
      }
      const m = this.mass[i], cx = C[i3], cy = C[i3 + 1], cz = C[i3 + 2], wx = W[i3], wy = W[i3 + 1], wz = W[i3 + 2];
      const rx = cx - O[i3], ry = cy - O[i3 + 1], rz = cz - O[i3 + 2], qx = bAl[i3], qy = bAl[i3 + 1], qz = bAl[i3 + 2];
      const ux = wy * rz - wz * ry, uy = wz * rx - wx * rz, uz = wx * ry - wy * rx;
      const fx = m * (bA[i3] + qy * rz - qz * ry + wy * uz - wz * uy), fy = m * (bA[i3 + 1] + qz * rx - qx * rz + wz * ux - wx * uz + g), fz = m * (bA[i3 + 2] + qx * ry - qy * rx + wx * uy - wy * ux);
      // world inertia
      const In = this.iner[i], b = i * 9, I0 = In[0], I1 = In[1], I2 = In[2], a0 = R[b], a1 = R[b + 1], a2 = R[b + 2], a3 = R[b + 3], a4 = R[b + 4], a5 = R[b + 5], a6 = R[b + 6], a7 = R[b + 7], a8 = R[b + 8];
      const xx = a0 * a0 * I0 + a1 * a1 * I1 + a2 * a2 * I2, xy = a0 * a3 * I0 + a1 * a4 * I1 + a2 * a5 * I2, xz = a0 * a6 * I0 + a1 * a7 * I1 + a2 * a8 * I2, yy = a3 * a3 * I0 + a4 * a4 * I1 + a5 * a5 * I2, yz = a3 * a6 * I0 + a4 * a7 * I1 + a5 * a8 * I2, zz = a6 * a6 * I0 + a7 * a7 * I1 + a8 * a8 * I2;
      const lx = xx * wx + xy * wy + xz * wz, ly = xy * wx + yy * wy + yz * wz, lz = xz * wx + yz * wy + zz * wz;
      const tx = xx * qx + xy * qy + xz * qz + wy * lz - wz * ly, ty = xy * qx + yy * qy + yz * qz + wz * lx - wx * lz, tz = xz * qx + yz * qy + zz * qz + wx * ly - wy * lx;
      // columns: base
      const X = cx - O[0], Y = cy - O[1], Z = cz - O[2];
      let nd = 6; const dofs = DOFS[i];
      jv.fill(0, 0, 18); jw.fill(0, 0, 18); jv[0] = jv[4] = jv[8] = 1;
      jv[10] = -Z; jv[11] = Y; jv[12] = Z; jv[14] = -X; jv[15] = -Y; jv[16] = X; jw[9] = jw[13] = jw[17] = 1;
      for (let k = i; k > 0; k = PARENT[k]) {
        const k3 = k * 3, o = nd * 3, ax = AX[k3], ay = AX[k3 + 1], az = AX[k3 + 2];
        if (k >= 8) { jv[o] = ax; jv[o + 1] = ay; jv[o + 2] = az; jw[o] = jw[o + 1] = jw[o + 2] = 0; }
        else { const sx = cx - O[k3], sy = cy - O[k3 + 1], sz = cz - O[k3 + 2]; jv[o] = ay * sz - az * sy; jv[o + 1] = az * sx - ax * sz; jv[o + 2] = ax * sy - ay * sx; jw[o] = ax; jw[o + 1] = ay; jw[o + 2] = az; }
        nd++;
      }
      for (let a = 0; a < nd; a++) {
        const o = a * 3, da = dofs[a], vx = jv[o] * m, vy = jv[o + 1] * m, vz = jv[o + 2] * m, ox = jw[o], oy = jw[o + 1], oz = jw[o + 2];
        const Ix = xx * ox + xy * oy + xz * oz, Iy = xy * ox + yy * oy + yz * oz, Iz = xz * ox + yz * oy + zz * oz;
        h[da] += jv[o] * fx + jv[o + 1] * fy + jv[o + 2] * fz + ox * tx + oy * ty + oz * tz;
        for (let c = a; c < nd; c++) { const e = c * 3, s = vx * jv[e] + vy * jv[e + 1] + vz * jv[e + 2] + Ix * jw[e] + Iy * jw[e + 1] + Iz * jw[e + 2], dc = dofs[c]; M[da * NB + dc] += s; if (da !== dc) M[dc * NB + da] += s; }
      }
    }
  }
  /** A = (M + dt diag(D))^-1 */
  private invert(dt: number): void {
    const { M, L, A, D, sat } = this;
    for (let i = 0; i < NB; i++) for (let j = 0; j <= i; j++) {
      let s = M[i * NB + j] + (i === j && !sat[i] ? dt * D[i] : 0);
      for (let k = 0; k < j; k++) s -= L[i * NB + k] * L[j * NB + k];
      L[i * NB + j] = i === j ? Math.sqrt(s > 1e-3 ? s : 1e-3) : s / L[j * NB + j];
    }
    for (let c = 0; c < NB; c++) { // invert L in place of A's lower part, then A = L^-T L^-1
      for (let i = c; i < NB; i++) { let s = i === c ? 1 : 0; for (let k = c; k < i; k++) s -= L[i * NB + k] * this.Li[k * NB + c]; this.Li[i * NB + c] = s / L[i * NB + i]; }
    }
    const Li = this.Li;
    for (let i = 0; i < NB; i++) for (let j = i; j < NB; j++) { let s = 0; for (let k = j; k < NB; k++) s += Li[k * NB + i] * Li[k * NB + j]; A[i * NB + j] = A[j * NB + i] = s; }
  }
  private Li = new Float64Array(NB * NB);

  // ---------- rows ----------
  private row(slot: number, tgt: number, gam: number, lo: number, hi: number): number {
    const r = this.nr < MAXR - 1 ? this.nr++ : this.nr - 1, a = r * N; for (let i = 0; i < N; i++) this.JR[a + i] = 0;
    this.tgt[r] = tgt; this.gam[r] = gam; this.lo[r] = lo; this.hi[r] = hi; this.mu[r] = 0; this.pair[r] = -1; this.nrow[r] = -1; this.pb[r] = -1; this.slot[r] = slot;
    const w = slot >= 0 ? this.warm[slot] * 0.9 : 0; this.lam[r] = w < lo ? lo : w > hi ? hi : w; return r;
  }
  private fric(slot: number, tgt: number, gam: number, mu: number, nrow: number, pair: number): number { const r = this.row(slot, tgt, gam, -1e9, 1e9); this.mu[r] = mu; this.nrow[r] = nrow; this.pair[r] = pair; return r; }
  /** Add the Jacobian of direction u at world point P moving with `link`. */
  private jac(r: number, link: number, px: number, py: number, pz: number, ux: number, uy: number, uz: number): void {
    const a = r * N, Jr = this.JR, O = this.O, AX = this.AX, x = px - O[0], y = py - O[1], z = pz - O[2];
    Jr[a] += ux; Jr[a + 1] += uy; Jr[a + 2] += uz; Jr[a + 3] += y * uz - z * uy; Jr[a + 4] += z * ux - x * uz; Jr[a + 5] += x * uy - y * ux;
    for (let i = link; i > 0; i = PARENT[i]) {
      const k = i * 3, ax = AX[k], ay = AX[k + 1], az = AX[k + 2];
      if (i >= 8) Jr[a + 5 + i] += ax * ux + ay * uy + az * uz;
      else { const sx = px - O[k], sy = py - O[k + 1], sz = pz - O[k + 2]; Jr[a + 5 + i] += ax * (sy * uz - sz * uy) + ay * (sz * ux - sx * uz) + az * (sx * uy - sy * ux); }
    }
  }

  // ---------- hydraulics ----------
  private hydraulics(dt: number, c: Controls): void {
    const cmd = this.cmd; cmd[0] = c.loaderArm; cmd[1] = c.loaderBucket; cmd[2] = c.swing; cmd[3] = c.boom; cmd[4] = c.dipper; cmd[5] = -c.bucket; cmd[6] = c.stabL; cmd[7] = c.stabR;
    const u = this.tuning, press = u.hydPressure, Qp = Q_MAX * u.hydFlow * (this.we / WMAX);
    let sum = 0, sumw = 0;
    for (let i = 0; i < NC; i++) {
      const y = CYL[i]; let x = cmd[i]; x = x > 1 ? 1 : x < -1 ? -1 : x === x ? x : 0; if (Math.abs(x) < 0.03) x = 0;
      const d = x - this.spool[i], sl = (x === 0 || x * this.spool[i] < 0 ? 9 : 5) * dt; this.spool[i] += d > sl ? sl : d < -sl ? -sl : d;
      const s = this.spool[i], f = s > 0 ? y.fp : y.fm, want = Math.abs(s) * y.rate * Math.sqrt(u.hydFlow), load = Math.min(1, Math.abs(this.cylT[i]) / (f * press));
      const helped = this.cylT[i] * s < 0; // gravity does the work: oil regenerates across the ports
      this.qReq[i] = want * f / P_RELIEF * (helped ? 0.35 : 1); sum += this.qReq[i]; sumw += this.qReq[i] * (1.3 - load);
    }
    // the hammer drinks from the same pump, at a steady back-pressure
    const ax = this.breaker && c.aux && c.aux > 0.03 ? Math.min(1, c.aux) : 0, hd = ax - this.hq; this.hq += Math.max(-8 * dt, Math.min(8 * dt, hd));
    const hReq = this.hq * Q_HAMMER; let hGot = hReq; sum += hReq; sumw += hReq * 0.75;
    // shared pump: the easiest load takes the most oil, leftovers go round once more
    let used = 0;
    if (sum <= Qp) { for (let i = 0; i < NC; i++) this.qGot[i] = this.qReq[i]; used = sum; }
    else {
      for (let i = 0; i < NC; i++) { const f = this.spool[i] > 0 ? CYL[i].fp : CYL[i].fm, load = Math.min(1, Math.abs(this.cylT[i]) / (f * press)); this.qGot[i] = Math.min(this.qReq[i], Qp * this.qReq[i] * (1.3 - load) / Math.max(1e-12, sumw)); used += this.qGot[i]; }
      hGot = Math.min(hReq, Qp * hReq * 0.75 / Math.max(1e-12, sumw)); used += hGot;
      const left = Qp - used, short = sum - used; if (left > 0 && short > 1e-9) for (let i = 0; i < NC; i++) this.qGot[i] += left * (this.qReq[i] - this.qGot[i]) / short;
      if (left > 0 && short > 1e-9) hGot += left * (hReq - hGot) / short;
      used = Qp;
    }
    this.hammerFlow = hGot / Q_HAMMER;
    this.hydQ = Qp > 1e-6 ? used / (Q_MAX * u.hydFlow) : 0;
    const lean = this.breaker ? this.lean() : 1;
    this.D.fill(0); this.D[J.osc] = 900; this.tt[J.osc] = 0; this.tlo[J.osc] = -2500; this.thi[J.osc] = 2500;
    const o = this.jq[1], ol = FR.oscillation;
    if (Math.abs(o) > ol) { this.D[J.osc] = 2e6; this.tt[J.osc] = (Math.sign(o) * ol - o) * 12; if (o > 0) this.tlo[J.osc] = -1e7; else this.thi[J.osc] = 1e7; }
    for (let i = 0; i < NC; i++) {
      const y = CYL[i], s = this.spool[i], d = y.dof, q = this.jq[d - 5], qd = this.nu[d], up = y.max - q, dn = q - y.min;
      const ratio = this.qReq[i] > 1e-12 ? this.qGot[i] / this.qReq[i] : 0;
      let tq = s * y.rate * Math.sqrt(u.hydFlow) * ratio, lo = -y.fm * press, hi = y.fp * press;
      // cushions near the ends of the stroke
      const end = tq > 0 ? up : dn, lim = Math.max(0.05 * y.rate, end * 6); if (Math.abs(tq) > lim) tq = Math.sign(tq) * lim;
      const F = Math.max(y.fp, y.fm); let D = F * press / 0.045;
      if (Math.abs(tq) < 1e-4) { // valve shut: trapped oil, slightly springy, slightly leaky
        lo *= 1.35; hi *= 1.35;
        if (!(this.anchor[i] === this.anchor[i])) { if (Math.abs(qd) < 0.04 * y.rate + 0.01) this.anchor[i] = q; tq = 0; }
        if (this.anchor[i] === this.anchor[i]) {
          const K = F * press / 0.012, D0 = D; D = D0 + K * dt; let e = this.anchor[i] - q; if (e > 0.018) { e = 0.018; this.anchor[i] = q + e; } else if (e < -0.018) { e = -0.018; this.anchor[i] = q + e; }
          this.anchor[i] -= 0.0005 * (this.cylT[i] / F) * dt; tq = K * e / D;
        }
      } else this.anchor[i] = NaN;
      if (up <= 1e-4) { if (tq >= 0) tq = Math.min(0, up * 15); lo = -1e7; } else if (dn <= 1e-4) { if (tq <= 0) tq = Math.max(0, -dn * 15); hi = 1e7; }
      if (lean < 1 && Math.abs(s) > 0.02) { if (i === 3) lo = Math.max(lo, -y.fm * press * lean); else if (i === 4 || i === 5) { const k = 0.3 + 0.7 * lean; lo = Math.max(lo, -y.fm * press * k); hi = Math.min(hi, y.fp * press * k); } }
      const atEnd = (up < 0.012 && s > 0.1) || (dn < 0.012 && s < -0.1) ? 1 : 0;
      if (atEnd && !this.stopFlag[i]) this.bus.emit('cylinderStop', { joint: y.name, speed: Math.abs(qd) });
      this.stopFlag[i] = atEnd || (this.stopFlag[i] && (up < 0.05 || dn < 0.05) ? 1 : 0);
      this.D[d] = D; this.tt[d] = tq; this.tlo[d] = lo; this.thi[d] = hi;
    }
  }
  private cmd = new Float64Array(NC);
  /** Breaker circuit: the relief opens as the back of the machine rises off the ground, so leaning on the point lifts it a little and stops there. 1 = full pressure. */
  private lean(): number {
    const P = this.tp; let gap = 9; for (let w = 0; w < 4; w++) { // both rear tyres and both pads have to be off the ground to count
      if (w < 2) this.world(0, w ? -HT : HT, RE.radius, RE.z, P, 0); else this.world(6 + w, 0, 0, 0, P, 0);
      gap = Math.min(gap, P[1] - (w < 2 ? RE.radius : 0) - this.t.heightAt(P[0], P[2]));
    }
    return Math.max(0, Math.min(1, 1 - (gap - LEAN0) / (LEAN1 - LEAN0)));
  }

  // ---------- tyres ----------
  private tyres(dt: number, c: Controls): void {
    const { R, O, t, nu } = this, n = this.tn, mud = this.tuning.tyres, road = mud === 'road', grip = mud === 'mud';
    const v = nu[0] * R[2] + nu[1] * R[5] + nu[2] * R[8];
    // steering: rate-limited, and eased at speed so full lock cannot trip the machine over
    const maxS = Math.min(FR.maxSteer, Math.atan(WB * 3.6 / Math.max(0.5, v * v))), want = Math.max(-1, Math.min(1, c.steer || 0)) * maxS, rate = 1.15 * dt;
    this.steer += Math.max(-rate, Math.min(rate, want - this.steer));
    const ts = Math.tan(this.steer);
    let fdrive = 0;
    for (let w = 0; w < 4; w++) {
      const fr = w < 2, sd = w % 2 ? -1 : 1, link = fr ? 1 : 0, r = RAD[w], W3 = w * 3;
      const sa = fr ? Math.atan(WB * ts / (WB - sd * HT * ts)) : 0; this.steerA[w] = sa;
      this.world(link, sd * HT, fr ? 0 : RE.radius, fr ? 0 : RE.z, this.hub, W3);
      const hx = this.hub[W3], hy = this.hub[W3 + 1], hz = this.hub[W3 + 2], b = link * 9, cs = Math.cos(sa), sn = Math.sin(sa);
      const ax = R[b] * cs - R[b + 2] * sn, ay = R[b + 3] * cs - R[b + 5] * sn, az = R[b + 6] * cs - R[b + 8] * sn;
      // forward in the wheel plane, level with the ground
      let fx = -az, fz = ax; let l = Math.hypot(fx, fz); this.wl[w] = -1; this.wcon[w] = 0;
      if (l < 0.25) { this.load[w] = 0; this.slipK[w] = 0; this.bx[w] = this.by[w] = 0; continue; } // lying on its side: the body points take over
      fx /= l; fz /= l; const lx = fz, lz = -fx; // level direction across the tyre, + = machine left
      let sw = 0, nx = 0, ny = 0, nz = 0, pm = 0, off = 0, soft = 0, sp = 0;
      for (let k = -3; k <= 3; k++) for (let e = -1; e <= 1; e += 2) {
        const s = k * 0.29 * r, o = e * WID[w] * 0.36, px = hx + fx * s + lx * o, pz = hz + fz * s + lz * o, hh = t.heightAt(px, pz), dy = hy - hh + (ay / l) * o; // camber lifts one edge
        if (dy < 0) { // a step taller than the hub: push straight back
          const pen = Math.min(0.12, r - Math.abs(s)), q = pen * pen; if (pen > 0 && k !== 0) { sw += q; sp += q * pen; nx -= q * fx * Math.sign(s); nz -= q * fz * Math.sign(s); ny += q * 0.3; if (pen > pm) pm = pen; off += q * o; } continue;
        }
        const dist = Math.sqrt(s * s + dy * dy), pen = r - dist; if (pen <= 0) continue;
        const q = pen * pen; sw += q; sp += q * pen; nx -= q * fx * s / dist; ny += q * dy / dist; nz -= q * fz * s / dist; off += q * o; if (pen > pm) pm = pen;
      }
      if (sw <= 0) { this.load[w] = 0; this.sink[w] *= 0.9; this.slipK[w] = 0; this.bx[w] *= 0.8; this.by[w] *= 0.8; this.frictionlessWheel(w, dt, c, ax, ay, az, 0); continue; }
      l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l; off /= sw; const pen = Math.min(0.22, sp / sw);
      const px = hx - nx * (r - pen) + lx * off, py = hy - ny * (r - pen), pz = hz - nz * (r - pen) + lz * off;
      const vi = t.idx(px, pz), si = t.kindAt(vi, t.height[vi] - 0.004), soil = SP[si], wet = t.wet[vi]; soft = Math.min(0.3, t.loose[vi]);
      this.wsoil[w] = si; this.wcon[w] = 1; this.wl[w] = vi;
      const K = KT[w] / (1 + soft * 2.5), D = 15000, den = D + K * dt;
      const rn = this.row(S.wheel + w * 6, K * pen / den, 1 / (dt * den), 0, 1e9); this.jac(rn, link, px, py, pz, nx, ny, nz);
      // forward and side directions in the contact plane
      const d = fx * nx + fz * nz; let gx = fx - d * nx, gy = -d * ny, gz = fz - d * nz; l = Math.hypot(gx, gy, gz); gx /= l; gy /= l; gz /= l;
      const sx = ny * gz - nz * gy, sy = nz * gx - nx * gz, sz = nx * gy - ny * gx;
      this.wn[W3] = nx; this.wn[W3 + 1] = ny; this.wn[W3 + 2] = nz; this.wp[W3] = px; this.wp[W3 + 1] = py; this.wp[W3 + 2] = pz; this.wf[W3] = gx; this.wf[W3 + 1] = gy; this.wf[W3 + 2] = gz;
      const earth = !soil.hard;
      let mu = soil.mu * (1 - (earth ? 0.42 : 0.18) * wet * (grip ? 0.5 : 1)) * (1 - 0.8 * soft) * (road ? (earth ? 0.86 : 1.08) : grip ? (earth ? 1.14 : 0.94) : 1);
      const k0 = Math.abs(this.slipK[w]); mu *= 1 - 0.2 * Math.min(1, Math.max(0, (k0 - 0.22) / 0.8)); // past the peak
      // brush tyre: a tread spring that relaxes as it rolls, so it holds at rest and slips smoothly at speed
      const Fz = Math.max(3000, this.load[w]), kx = 9 * Fz / 0.25, ky = 6 * Fz / 0.3, roll = Math.abs(nu[15 + w] * r), cx = 2500;
      const ex = this.bx[w] / (1 + roll * dt / 0.25), ey = this.by[w] / (1 + roll * dt / 0.3); this.bx[w] = ex; this.by[w] = ey; this.kx[w] = kx; this.ky[w] = ky;
      const r1 = this.fric(S.wheel + w * 6 + 1, -kx * ex / (cx + kx * dt), 1 / (dt * (cx + kx * dt)), mu, rn, -1); this.jac(r1, link, hx, hy, hz, gx, gy, gz); this.JR[r1 * N + 15 + w] = -r;
      const r2 = this.fric(S.wheel + w * 6 + 2, -ky * ey / (cx + ky * dt), 1 / (dt * (cx + ky * dt)), mu, rn, r1); this.jac(r2, link, px, py, pz, sx, sy, sz);
      const rr = soil.rr * (1 + (earth ? 1.2 * wet : 0)) + soft * 0.55;
      this.frictionlessWheel(w, dt, c, ax, ay, az, rr * this.load[w] * r);
      fdrive++;
    }
    void fdrive;
    // drag
    const sp = Math.hypot(nu[0], nu[1], nu[2]); for (let i = 0; i < 3; i++) this.rhs0[i] -= dt * 2.7 * sp * nu[i];
  }
  /** Brakes and rolling resistance. */
  private frictionlessWheel(w: number, dt: number, c: Controls, ax: number, ay: number, az: number, rrT: number): void {
    const fr = w < 2, b = Math.max(0, Math.min(1, c.brake || 0)), T = b * (fr ? 4000 : 17000) + (c.parkBrake && !fr ? 14000 : 0) + rrT + 25;
    const r = this.row(S.wheel + w * 6 + 3, 0, 1e-7, -T * dt, T * dt), a = r * N; this.JR[a + 15 + w] = 1; this.JR[a + 3] = -ax; this.JR[a + 4] = -ay; this.JR[a + 5] = -az;
  }

  // ---------- engine and transmission ----------
  private driveline(dt: number, c: Controls): void {
    const { nu, R } = this, u = this.tuning, v = nu[0] * R[2] + nu[1] * R[5] + nu[2] * R[8], wr = (nu[17] + nu[18]) / 2;
    const thr = Math.max(0, Math.min(1, c.throttle || 0)); let dir = c.direction; if (c.seat === 'dig' && c.parkBrake) dir = 0;
    // gearbox
    const top = SPEC.gearsKmh, old = this.gear;
    if (c.autoGear) {
      const s = Math.max(Math.abs(v), Math.abs(wr * RE.radius) * 0.7) * 3.6; this.gearT -= dt;
      if (this.gearT <= 0) {
        const lug = thr > 0.6 && s < 4 && this.load[2] + this.load[3] > 0;
        if (this.gear < 4 && s > top[this.gear - 1] * 0.84 && thr > 0.1) { this.gear++; this.gearT = 0.8; }
        else if (this.gear > 2 && s < top[this.gear - 2] * 0.62) { this.gear--; this.gearT = 0.5; }
        else if (this.gear === 2 && lug) { this.lugT += dt; if (this.lugT > 0.45) { this.gear = 1; this.gearT = 1; this.lugT = 0; } }
        else { this.lugT = 0; }
      }
    } else if (c.gear !== this.gear) { // no downshift that would overspeed the engine
      const want = c.gear; if (want > this.gear || Math.abs(v) * 3.6 < top[want - 1] * 1.15) this.gear = want;
    }
    if (dir * v < -1.5 && this.gear > 2 && c.autoGear) this.gear = 2;
    if (this.gear !== old) this.shiftT = 0.22; this.shiftT = Math.max(0, this.shiftT - dt);
    this.dir = dir;
    this.driveRow = -1; this.taxle = 0; let tp = 0;
    const Gt = WMAX * 0.94 * RE.radius / (top[this.gear - 1] / 3.6);
    if (dir !== 0) {
      const we = Math.max(40, this.we), wt = wr * Gt * dir, conv = (w: number): number => { // turbine torque
        const sr = w / we, C = TC_C * u.enginePower * we * we;
        if (sr < 0.85) { const s = Math.max(-1, sr); return C * (1 - 0.35 * Math.max(0, s) / 0.85) * (2.6 - 1.6 * s / 0.85 * (s > 0 ? 1 : 0.2)); }
        return sr < 1 ? C * 0.65 * (1 - sr) / 0.15 : -C * 0.9 * Math.min(1, (sr - 1) / 0.25);
      };
      let T0 = conv(wt); const sr = wt / we, C = TC_C * u.enginePower * we * we;
      tp = sr < 0.85 ? C * (1 - 0.35 * Math.max(0, sr) / 0.85) : sr < 1 ? C * 0.65 * (1 - sr) / 0.15 : -C * 0.5 * Math.min(1, (sr - 1) / 0.25);
      let slope = Math.max(0.6, (conv(wt - 3) - conv(wt + 3)) / 6);
      const cut = this.shiftT > 0 ? 0.35 : 1, soft = thr < 0.03 && T0 > 0 ? 0 : 1; // feet off the pedal: no creep
      T0 *= cut * soft; tp *= cut * soft; slope *= cut;
      if (soft || T0 !== 0) {
        const ca = slope * Gt * Gt, w0 = wr * dir, r = this.row(S.drive, (w0 + T0 * Gt / ca) * dir, 1 / (dt * ca), -6e4 * dt, 6e4 * dt), a = r * N;
        this.JR[a + 17] = this.JR[a + 18] = 0.5; this.JR[a + 3] = -R[0]; this.JR[a + 4] = -R[3]; this.JR[a + 5] = -R[6]; this.driveRow = r;
      }
    }
    if (c.fourWheelDrive) { const t4 = (c.brake > 0.05 ? 6e3 : 2.2e4) * dt, r = this.row(S.drive + 1, 0, 2e-6, -t4, t4), a = r * N, k = FR.radius / RE.radius; this.JR[a + 15] = this.JR[a + 16] = -0.5 * k; this.JR[a + 17] = this.JR[a + 18] = 0.5; }
    { const r = this.row(S.drive + 2, 0, 2e-6, -(c.diffLock ? 3e4 : 900) * dt, (c.diffLock ? 3e4 : 900) * dt), a = r * N; this.JR[a + 17] = 1; this.JR[a + 18] = -1; }
    { const r = this.row(S.drive + 3, 0, 2e-6, -400 * dt, 400 * dt), a = r * N; this.JR[a + 15] = 1; this.JR[a + 16] = -1; }
    // diesel: governor against pump, converter and accessories
    this.engineOn = c.engineOn;
    let busy = 0; for (let i = 0; i < NC; i++) busy = Math.max(busy, Math.abs(this.spool[i]));
    const hand = c.seat === 'dig' ? Math.max(0, Math.min(1, c.rpm || 0)) : 0.5 * busy; // the loader lever calls for revs from the driving seat
    const set = IDLE + (WMAX - IDLE) * Math.max(c.seat === 'drive' ? thr : 0, hand), x = this.we / WMAX;
    const tmax = u.enginePower * (x < 0.3 ? 250 + 300 * x : 340 + 95 * Math.sin(Math.min(1, (x - 0.3) / 0.7) * 2.6) - 75 * Math.max(0, x - 0.72) / 0.28);
    let hp = 0; for (let i = 0; i < NC; i++) { const y = CYL[i], w = this.nu[y.dof], t = this.cylT[i]; if (Math.abs(this.spool[i]) > 0.02 && t * w > 0) hp += t * w; }
    hp += this.hammerFlow * Q_HAMMER * P_HAMMER;
    if (this.relief) hp = Math.max(hp, P_RELIEF * Q_MAX * u.hydFlow * x * 0.5);
    this.hydTorque += ((hp / 0.85 / Math.max(60, this.we)) - this.hydTorque) * Math.min(1, dt * 12);
    const fr = 28 + 0.12 * this.we;
    if (this.engineOn) {
      if (this.we < IDLE * 0.5) this.we += 90 * dt; // starter
      const te = Math.max(0, Math.min(tmax, (set - this.we) * 14 + fr + tp + this.hydTorque + 12));
      this.we += (te - fr - 12 - tp - this.hydTorque) / 2.6 * dt; this.engineLoad += (te / tmax - this.engineLoad) * Math.min(1, dt * 15);
      if (this.we < IDLE * 0.62) this.we = IDLE * 0.62; // lugs right down but never quite dies
    } else { this.we = Math.max(0, this.we - (fr + Math.max(0, tp)) / 2.6 * dt - 15 * dt); this.engineLoad *= 0.95; }
    this.we = Math.min(this.we, WMAX * 1.12);
  }
  private lugT = 0; private shiftT = 0; private hydTorque = 0; dir = 0;

  // ---------- ground contact points ----------
  private points(dt: number): void {
    const { t, ptP, plast, tn } = this, K = 3e6, D = 7e4, den = D + K * dt, V = this.tv;
    for (let i = 0; i < this.pts.length; i++) {
      const p = this.pts[i], a = i * 3; this.ptRow[i] = -1;
      this.world(p.link, p.p[0], p.p[1], p.p[2], ptP, a); const x = ptP[a], y = ptP[a + 1], z = ptP[a + 2], h = t.heightAt(x, z);
      if (y >= h || (p.link === 0 && this.R[4] > 0.9 && y > h)) { plast[i] = 1e9; this.ptN[i] = 0; this.warm[S.pt + i * 3] = 0; continue; }
      const tip = p.kind === 'tipF' || p.kind === 'tipR' || p.kind === 'chisel', vi = t.idx(x, z), depth = h - y, loose = t.isLoose(vi, y + 0.01), si = t.kindAt(vi, y + (loose ? 0 : 0.01)), s = SP[si];
      const first = plast[i] > 1e8; if (plast[i] > h) plast[i] = h;
      const wet = s.hard ? 0 : t.wet[vi] * 0.45;
      // teeth that are also cutting sideways sink far more easily than teeth pushed straight in
      let ease = 1; if (tip) { this.velAt(p.link, x, y, z, V); const hv = Math.hypot(V[0], V[2]); ease = 1 - 0.7 * hv / (hv + Math.abs(V[1]) + 0.06); }
      const cap = Math.max(300, ease * p.area * (loose ? s.ql : s.q) * (1 - wet) * (tip ? 2.6 * (1 + 2.5 * depth) : p.kind === 'pad' ? 1.35 + 9 * Math.min(0.3, depth) : 1 + 3 * Math.min(0.5, depth)));
      let el = plast[i] - y; const ey = cap / K;
      if (el > ey) {
        plast[i] = y + ey; el = ey;
        if (!tip) { // the ground gives way underneath
          const b = p.link * 9, R = this.R; let ux = R[b + 2], uz = R[b + 8]; const l = Math.hypot(ux, uz) || 1; ux /= l; uz /= l;
          t.squash(x, z, ux, uz, p.hu || 0.1, p.hw || 0.1, plast[i], 0.02); if (p.kind === 'heelF' || p.kind === 'heelR') this.tamp(vi, 0.02);
        }
      }
      if (el <= 0) { this.ptN[i] = 0; continue; }
      let nx = 0, ny = 1, nz = 0; if (!tip) { t.normalTo(x, z, tn); if (tn.y > 0.45) { nx = tn.x; ny = tn.y; nz = tn.z; } }
      const r = this.row(S.pt + i * 3, K * el / den, 1 / (dt * den), 0, cap * 1.02 * dt); this.jac(r, p.link, x, y, z, nx, ny, nz); this.ptRow[i] = r;
      const r1 = this.fric(S.pt + i * 3 + 1, 0, 1e-7, p.mu, r, -1); this.jac(r1, p.link, x, y, z, ny, -nx, 0); const l = 1 / Math.hypot(ny, nx); for (let k = 0; k < 15; k++) this.JR[r1 * N + k] *= l;
      const ax = ny * l, ay = -nx * l, r2 = this.fric(S.pt + i * 3 + 2, 0, 1e-7, p.mu, r, r1); this.jac(r2, p.link, x, y, z, -nz * ay, nz * ax, nx * ay - ny * ax);
      // noises
      this.velAt(p.link, x, y, z, V);
      if (first && V[1] < -0.45 && this.time > this.quiet[i]) { this.quiet[i] = this.time + 0.4; this.bus.emit('impact', { pos: { x, y, z }, energy: 0.5 * (p.link === 0 ? 5000 : 500) * V[1] * V[1], a: p.link === 3 || p.link === 7 ? 'bucket' : 'machine', b: 'ground' }); }
      if (s.hard && !loose && p.link !== 0 && this.time > this.ptHit[i]) { const sp = Math.hypot(V[0], V[2]); if (sp > 0.12) { this.ptHit[i] = this.time + 0.06; this.bus.emit('scrape', { pos: { x, y, z }, soil: SOILS[si], speed: sp }); } }
    }
  }
  private tamp(v: number, k: number): void { const n = this.t.n; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const o = v + a * n + b; if (o >= 0 && o < n * n) { this.t.press(o, this.t.loose[o] * k); this.t.markTrack(o, k); } } }
  private tv = new Float64Array(3);

  // ---------- soil resistance on the cutting edges ----------
  private cutting(dt: number): void {
    const t = this.t; this.digForce = 0;
    for (const k of [this.front, this.rear]) {
      const c = k.c, tw = k.tw, nw = k.nw, sw = k.sw, v = k.v; k.depth = 0; k.force = 0;
      let mx = v[0], mz = v[2], l = Math.hypot(mx, mz); if (l < 0.04) { mx = tw[0]; mz = tw[2]; l = Math.hypot(mx, mz) || 1; } mx /= l; mz /= l;
      const ns = k.front ? 7 : 3, skim = this.breaker && !k.front ? 0.05 : 0.004; let Fa = 0, Fs = 0, Fo = 0, dsum = 0, off = 0, dmax = 0; const rake = Math.abs(Math.asin(Math.max(-1, Math.min(1, tw[1]))));
      for (let i = 0; i < ns; i++) {
        const o = ((i + 0.5) / ns - 0.5) * k.w, x = c[0] + sw[0] * o, y = c[1] + sw[1] * o, z = c[2] + sw[2] * o, xs = x + mx * 0.17, zs = z + mz * 0.17;
        const d = Math.min(t.heightAt(xs, zs), t.heightAt(x + mx * 0.3, z + mz * 0.3) + 0.3) - y; if (d <= skim) continue;
        const vi = t.idx(xs, zs), h = t.height[vi];
        let cd = 0, phi = 0, stone = false; for (let j = 0; j < 4; j++) { const yy = y + d * (j + 0.3) / 4, si = t.kindAt(vi, Math.min(yy, h - 0.002)), s = SP[si]; const lo = t.isLoose(vi, yy); if (s.hard && !lo) stone = true; cd += (lo ? s.cl : s.c) * d / 4; if (j === 0) { phi = si; k.soil = si; } }
        const s = SP[phi], sd = k.w / ns; feeFactors(s, rake);
        const f = sd * (s.rho / (t.isLoose(vi, y) ? 1.25 : 1) * G * d * d * NF.g + cd * NF.c); Fa += f; off += f * o;
        // unbroken rock ahead stops the edge, but only what lies on top of it holds it when the boom lifts
        if (stone) { const u = Math.max(0, Math.min(d, t.heightAt(x, z) - y)), vo = t.idx(x, z); let co = 0; for (let j = 0; j < 4 && u > 0; j++) { const yy = y + u * (j + 0.3) / 4, si = t.kindAt(vo, Math.min(yy, t.height[vo] - 0.002)); co += (t.isLoose(vo, yy) ? SP[si].cl : SP[si].c) * u / 4; } Fo += Math.max(0, f - sd * (s.rho * G * u * u * NF.g + co * NF.c)); }
        dsum += d / ns; if (d > dmax) dmax = d;
        if (i === 0 || i === ns - 1) Fs += (s.rho * G * d * d * 1.6 + 2.2 * cd) * k.side;
      }
      if (Fa <= 0) { this.warm[S.tool + (k.front ? 0 : 3)] = this.warm[S.tool + (k.front ? 1 : 4)] = this.warm[S.tool + (k.front ? 2 : 5)] = 0; continue; }
      off /= Fa; const over = 1 - Fo / Fa * (k.front ? 0 : Math.max(0, Math.min(1, this.spool[3] * 2))); Fa *= 1 + 0.35 * Math.min(1.2, k.fill); k.depth = dsum;
      const sp = Math.hypot(v[0], v[1], v[2]) + 0.03, vt = v[0] * tw[0] + v[1] * tw[1] + v[2] * tw[2], vn = v[0] * nw[0] + v[1] * nw[1] + v[2] * nw[2];
      const ct = Math.max(0.45, Math.min(1, Math.abs(vt) / sp + 0.15)), cn = Math.max(0.4, Math.min(1, Math.abs(vn) / sp + 0.1)), x = c[0] + sw[0] * off, y = c[1] + sw[1] * off, z = c[2] + sw[2] * off, b = S.tool + (k.front ? 0 : 3);
      const ax = skim > 0.01 ? 0 : 1, r0 = this.row(b, 0, 1e-7, -Fa * ct * dt * ax, Fa * 0.3 * dt * ax * over); /* the breaker point has its own ground contact along its axis */ this.jac(r0, k.link, x, y, z, tw[0], tw[1], tw[2]);
      const r1 = this.row(b + 1, 0, 1e-7, -Fa * 0.8 * cn * dt * over, 0); this.jac(r1, k.link, x, y, z, nw[0], nw[1], nw[2]);
      const r2 = this.row(b + 2, 0, 1e-7, -Fs * dt * over, Fs * dt * over); this.jac(r2, k.link, x, y, z, sw[0], sw[1], sw[2]); k.force = r0 + 1;
    }
  }

  // ---------- props ----------
  private propRows(dt: number, c: Contacts): void {
    const P = this.tp, V = this.tv;
    for (let j = 0; j < c.n; j++) {
      c.r[j] = -1; const j3 = j * 3, link = c.link[j], b = c.body[j], nx = c.nr[j3], ny = c.nr[j3 + 1], nz = c.nr[j3 + 2];
      this.world(link, c.lp[j3], c.lp[j3 + 1], c.lp[j3 + 2], P, 0);
      let qx = c.lq[j3], qy = c.lq[j3 + 1], qz = c.lq[j3 + 2];
      if (b >= 0) { const R = c.br, o = b * 9, x = qx, y = qy, z = qz; qx = c.bp[b * 3] + R[o] * x + R[o + 1] * y + R[o + 2] * z; qy = c.bp[b * 3 + 1] + R[o + 3] * x + R[o + 4] * y + R[o + 5] * z; qz = c.bp[b * 3 + 2] + R[o + 6] * x + R[o + 7] * y + R[o + 8] * z; }
      const dist = (qx - P[0]) * nx + (qy - P[1]) * ny + (qz - P[2]) * nz; if (dist > 0.06) continue;
      const pen = -dist, tg = dist > 0 ? -dist / dt : Math.min(1.2, Math.max(0, pen - 0.006) * 14);
      const first = this.time > this.cquiet; if (first) this.velAt(link, P[0], P[1], P[2], V);
      const r = this.row(-1, tg, 2e-7, 0, 1e9); c.r[j] = r; this.prow(r, link, b, P, qx, qy, qz, nx, ny, nz, c);
      let ax = Math.abs(nx) < 0.7 ? 0 : 0, ay = -nz, az = ny; if (Math.abs(nx) > 0.7) { ax = nz; ay = 0; az = -nx; } const l = Math.hypot(ax, ay, az); ax /= l; ay /= l; az /= l;
      const mu = link === 1 || (link === 0 && c.collider[j] > 1) ? 0.7 : this.forks && link === 3 ? (c.lp[j3 + 2] > FK.length - 0.4 ? 0.14 : 0.45) : 0.32, r1 = this.fric(-1, 0, 2e-7, mu, r, -1); this.prow(r1, link, b, P, qx, qy, qz, ax, ay, az, c);
      const r2 = this.fric(-1, 0, 2e-7, mu, r, r1); this.prow(r2, link, b, P, qx, qy, qz, ny * az - nz * ay, nz * ax - nx * az, nx * ay - ny * ax, c);
      if (first) {
        let vn = V[0] * nx + V[1] * ny + V[2] * nz; if (b >= 0) vn -= c.v[b * 6] * nx + c.v[b * 6 + 1] * ny + c.v[b * 6 + 2] * nz;
        if (vn > 0.35) { this.cquiet = this.time + 0.25; const w = this.propInfo?.(j); this.bus.emit('impact', { pos: { x: P[0], y: P[1], z: P[2] }, energy: 0.5 * vn * vn / ((b >= 0 ? c.im[b] : 0) + 1 / (link === 0 || link === 1 ? 7000 : 1200)), a: link === 3 || link === 7 ? 'bucket' : 'machine', b: b >= 0 ? 'prop' : 'static', propId: w?.id, kind: w?.kind }); }
      }
    }
  }
  propInfo: PropWorld['propOf'] | null = null;
  private tp = new Float64Array(3);
  /** Relative velocity (prop - machine) along u. */
  private prow(r: number, link: number, b: number, P: Float64Array, qx: number, qy: number, qz: number, ux: number, uy: number, uz: number, c: Contacts): void {
    this.jac(r, link, P[0], P[1], P[2], -ux, -uy, -uz); if (b < 0) return;
    this.pb[r] = b; const x = qx - c.com[b * 3], y = qy - c.com[b * 3 + 1], z = qz - c.com[b * 3 + 2], a = r * 6, J6 = this.pJ, B6 = this.pB, I = c.iI, o = b * 9;
    J6[a] = ux; J6[a + 1] = uy; J6[a + 2] = uz; const tx = J6[a + 3] = y * uz - z * uy, ty = J6[a + 4] = z * ux - x * uz, tz = J6[a + 5] = x * uy - y * ux;
    B6[a] = ux * c.im[b]; B6[a + 1] = uy * c.im[b]; B6[a + 2] = uz * c.im[b]; B6[a + 3] = I[o] * tx + I[o + 1] * ty + I[o + 2] * tz; B6[a + 4] = I[o + 3] * tx + I[o + 4] * ty + I[o + 5] * tz; B6[a + 5] = I[o + 6] * tx + I[o + 7] * ty + I[o + 8] * tz;
  }

  // ---------- solve ----------
  private solve(dt: number, c: Contacts): void {
    const { A, D, tt, tlo, thi, sat, JR, BR, v, rhs0, lam, dg, tgt, gam, lo, hi, mu, nrow, pair, pb, pJ, pB } = this, n = this.nr;
    this.invert(dt);
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < NB; i++) { let s = 0; for (let j = 0; j < NB; j++) { const e = j >= 6 ? (sat[j] ? dt * (sat[j] > 0 ? thi[j] : tlo[j]) : dt * D[j] * tt[j]) : 0; s += A[i * NB + j] * (rhs0[j] + e); } v[i] = s; }
      for (let i = 0; i < 4; i++) v[NB + i] = this.nu[NB + i];
      for (let b = 0; b < c.nb * 6; b++) c.v[b] = c.v0[b];
      for (let r = 0; r < n; r++) {
        const a = r * N; let d = gam[r];
        for (let i = 0; i < NB; i++) { let s = 0; for (let j = 0; j < NB; j++) s += A[i * NB + j] * JR[a + j]; BR[a + i] = s; d += s * JR[a + i]; }
        for (let i = 0; i < 4; i++) { const s = JR[a + NB + i] / IW[i]; BR[a + NB + i] = s; d += s * JR[a + NB + i]; }
        const b = pb[r]; if (b >= 0) for (let i = 0; i < 6; i++) d += pJ[r * 6 + i] * pB[r * 6 + i];
        dg[r] = 1 / Math.max(d, 1e-9);
        const l = lam[r]; if (l !== 0) { for (let i = 0; i < N; i++) v[i] += BR[a + i] * l; if (b >= 0) for (let i = 0; i < 6; i++) c.v[b * 6 + i] += pB[r * 6 + i] * l; }
      }
      const iters = pass === 0 ? 14 : 8;
      for (let it = 0; it < iters; it++) for (let r = 0; r < n; r++) {
        const a = r * N, b = pb[r]; let s = tgt[r] - gam[r] * lam[r];
        for (let i = 0; i < N; i++) s -= JR[a + i] * v[i];
        if (b >= 0) { const k = b * 6, e = r * 6; for (let i = 0; i < 6; i++) s -= pJ[e + i] * c.v[k + i]; }
        const old = lam[r]; let l = old + s * dg[r];
        if (mu[r] > 0) {
          const m = mu[r] * lam[nrow[r]]; if (l > m) l = m; else if (l < -m) l = -m;
          const q = pair[r]; if (q >= 0) { // friction circle
            const o = lam[q], k = Math.sqrt(o * o + l * l); if (k > m && k > 0) { const f = m / k; l *= f; this.bump(q, o * f - o, c); lam[q] = o * f; }
          }
        } else if (l < lo[r]) l = lo[r]; else if (l > hi[r]) l = hi[r];
        const d = l - old; if (d !== 0) { lam[r] = l; this.bump(r, d, c); }
      }
      // cylinders past their pressure limit give way; ones that came back lock again
      let changed = false;
      for (let j = 6; j < NB; j++) {
        if (D[j] === 0) continue;
        const was = sat[j]; let now = was;
        if (was === 0) { const f = D[j] * (tt[j] - v[j]); if (f > thi[j]) now = 1; else if (f < tlo[j]) now = -1; }
        else if (was > 0 ? D[j] * (tt[j] - v[j]) < thi[j] : D[j] * (tt[j] - v[j]) > tlo[j]) now = 0;
        if (now !== was && pass < 3) { sat[j] = now; changed = true; if ((was === 0) !== (now === 0)) this.rank1(j, dt * D[j] * (now === 0 ? 1 : -1)); }
      }
      if (!changed) break;
    }
    for (let r = 0; r < n; r++) if (this.slot[r] >= 0) this.warm[this.slot[r]] = lam[r];
  }
  private bump(r: number, d: number, c: Contacts): void {
    const a = r * N, v = this.v, B = this.BR; for (let i = 0; i < N; i++) v[i] += B[a + i] * d;
    const b = this.pb[r]; if (b >= 0) for (let i = 0; i < 6; i++) c.v[b * 6 + i] += this.pB[r * 6 + i] * d;
  }
  /** Sherman-Morrison update of A for a change `d` on one diagonal of the matrix it inverts. */
  private rank1(j: number, d: number): void {
    const A = this.A, k = d / (1 + d * A[j * NB + j]), c = this.h; for (let i = 0; i < NB; i++) c[i] = A[i * NB + j];
    for (let a = 0; a < NB; a++) { const s = k * c[a]; for (let b = 0; b < NB; b++) A[a * NB + b] -= s * c[b]; }
  }

  // ---------- one substep ----------
  step(dt: number, c: Controls, pw: PropWorld): void {
    const { nu, v, rhs0, R, jq } = this; this.time += dt;
    for (const k of [this.front, this.rear]) { // payload rides in the bucket
      const i = k.link, m = k.mass, B = this.base[i], Cm = this.com[i]; this.mass[i] = B + m;
      const px = 0, py = k.front ? 0.3 + 0.1 * k.fill : 0.05, pz = k.front ? 0.45 : -0.45, T = B + m; this.lcom[i * 3] = px; this.lcom[i * 3 + 1] = (Cm[1] * B + py * m) / T; this.lcom[i * 3 + 2] = (Cm[2] * B + pz * m) / T;
    }
    this.kin(); this.tools(dt); this.inertia(dt); this.nr = 0;
    for (let i = 0; i < NB; i++) { let s = 0; for (let j = 0; j < NB; j++) s += this.M[i * NB + j] * nu[j]; rhs0[i] = s - dt * this.h[i]; }
    if (this.kick !== 0) { const k = this.rear, r = this.row(-1, 0, 0, 0, 0); this.jac(r, k.link, k.c[0], k.c[1], k.c[2], -k.tw[0], -k.tw[1], -k.tw[2]); for (let i = 0; i < NB; i++) rhs0[i] += this.JR[r * N + i] * this.kick; this.kick = 0; this.nr = 0; }
    this.hydraulics(dt, c); this.driveline(dt, c); this.tyres(dt, c); this.points(dt); this.cutting(dt); pw.begin(dt); this.propRows(dt, pw.c);
    const lim = this.t.half - 2.2; // fence at the edge of the map
    for (let a = 0; a < 3; a += 2) if (Math.abs(this.p[a]) > lim) { const s = -Math.sign(this.p[a]), r = this.row(-1, (Math.abs(this.p[a]) - lim) * 3, 1e-7, 0, 1e9); this.JR[r * N + a] = s; }
    this.solve(dt, pw.c); pw.end(dt); { const k = pw.c; for (let j = 0; j < k.n; j++) k.f[j] = k.r[j] >= 0 ? this.lam[k.r[j]] / dt : 0; }
    for (let i = 0; i < N; i++) nu[i] = v[i];
    let s = Math.hypot(nu[0], nu[1], nu[2]); if (s > 18) for (let i = 0; i < 3; i++) nu[i] *= 18 / s;
    s = Math.hypot(nu[3], nu[4], nu[5]); if (s > 5) for (let i = 3; i < 6; i++) nu[i] *= 5 / s;
    for (let i = 6; i < NB; i++) nu[i] = Math.max(-5, Math.min(5, nu[i]));
    for (let i = NB; i < N; i++) nu[i] = Math.max(-60, Math.min(60, nu[i]));
    // integrate
    const p = this.p, q = this.q; p[0] += nu[0] * dt; p[1] += nu[1] * dt; p[2] += nu[2] * dt;
    const hx = nu[3] * dt / 2, hy = nu[4] * dt / 2, hz = nu[5] * dt / 2, x = q[0], y = q[1], z = q[2], w = q[3];
    q[0] = x + hx * w + hy * z - hz * y; q[1] = y + hy * w + hz * x - hx * z; q[2] = z + hz * w + hx * y - hy * x; q[3] = w - hx * x - hy * y - hz * z;
    const l = 1 / Math.hypot(q[0], q[1], q[2], q[3]); for (let i = 0; i < 4; i++) q[i] *= l;
    for (let i = 1; i < NL; i++) jq[i] += nu[5 + i] * dt;
    for (let i = 0; i < 4; i++) { this.spin[i] += nu[15 + i] * dt; if (Math.abs(this.spin[i]) > 1e4) this.spin[i] %= 2 * Math.PI; }
    this.after(dt); void R;
  }
  private after(dt: number): void {
    const { nu, D, tt, tlo, thi, sat, lam, R } = this; let pr = 0, rel = false;
    for (let i = 0; i < NC; i++) {
      const y = CYL[i], d = y.dof, f = sat[d] > 0 ? thi[d] : sat[d] < 0 ? tlo[d] : D[d] * (tt[d] - nu[d]); this.cylT[i] = f; this.rates[i] = nu[d];
      const s = this.spool[i], F = s > 0 ? y.fp : y.fm, P = this.tuning.hydPressure; if (Math.abs(s) > 0.05) { if (f * s > 0) pr = Math.max(pr, Math.min(1, Math.abs(f) / (F * P))); if (f * s > 0 && Math.abs(f) > F * P * 0.97 && Math.abs(nu[d]) < Math.abs(tt[d]) * 0.5) rel = true; if (this.stopFlag[i] && i !== 2) { pr = 1; rel = true; } }
    }
    this.reliefT = rel ? this.reliefT + dt : 0; this.relief = this.reliefT > 0.12; pr = Math.max(0.06, 0.65 * Math.min(1, this.hammerFlow * 1.5), pr) * (this.we > 30 ? 1 : 0); this.hydP += (pr - this.hydP) * Math.min(1, dt * 20);
    for (let w = 0, r = 0; w < 4; w++) {
      if (!this.wcon[w]) continue;
      while (r < this.nr && this.slot[r] !== S.wheel + w * 6) r++;
      const N1 = lam[r] / dt, r1 = r + 1, r2 = r + 2; this.load[w] += (N1 - this.load[w]) * 0.5;
      const Fx = lam[r1] / dt, Fy = lam[r2] / dt, m = this.mu[r1] * N1, a = r1 * N; let vs = 0, vy = 0; for (let i = 0; i < N; i++) { vs += this.JR[a + i] * nu[i]; vy += this.JR[a + N + i] * nu[i]; }
      if (Math.hypot(Fx, Fy) > m * 0.98) { this.bx[w] = -Fx / this.kx[w]; this.by[w] = -Fy / this.ky[w]; } else { this.bx[w] += vs * dt; this.by[w] += vy * dt; }
      const vr = nu[15 + w] * RAD[w], ref = Math.max(0.6, Math.abs(vr), Math.abs(vr + vs)), sl = Math.hypot(vs, vy * 0.7) / ref; this.slipK[w] += ((vs < 0 ? 1 : -1) * Math.min(1, sl) - this.slipK[w]) * 0.3;
      this.rut(w, dt, N1, Math.abs(vs) + 0.5 * Math.abs(vy), Math.abs(vr) + Math.abs(vs));
    }
    for (let i = 0; i < this.pts.length; i++) {
      const r = this.ptRow[i]; this.ptN[i] = r >= 0 ? lam[r] / dt : 0; const p = this.pts[i];
      if ((p.kind === 'heelF' || p.kind === 'heelR') && this.ptN[i] > 4000) { const v = this.t.idx(this.ptP[i * 3], this.ptP[i * 3 + 2]); this.tamp(v, Math.min(0.06, this.ptN[i] * 4e-7)); }
      if (p.kind === 'pad') { const k = p.link - 8, n = this.ptN[i]; if (n > 1500 && !this.prevPad[k]) { this.prevPad[k] = 1; this.bus.emit('stabTouch', { side: k ? 'R' : 'L' }); } else if (n < 50 && this.ptP[i * 3 + 1] > this.t.heightAt(this.ptP[i * 3], this.ptP[i * 3 + 2]) + 0.03) this.prevPad[k] = 0; }
    }
    for (const k of [this.front, this.rear]) { const r = k.force - 1; k.force = r >= 0 ? Math.hypot(lam[r], lam[r + 1], lam[r + 2]) / dt : 0; if (k.force > this.digForce) this.digForce = k.force; }
    this.yawRate = nu[4]; void R; void this.drawT; void this.taxle; void this.driveRow;
  }
  /** Tyres press loose soil down, leave a shallow rut in soft ground and dig in when they spin. */
  private rut(w: number, dt: number, load: number, slip: number, roll: number): void {
    const t = this.t, W3 = w * 3, x = this.wp[W3], z = this.wp[W3 + 2], fx = this.wf[W3], fz = this.wf[W3 + 2], soil = SP[this.wsoil[w]], n = t.n, hw = WID[w] * 0.5, hl = 0.16;
    if (soil.hard && t.loose[this.wl[w]] < 0.004) { this.sink[w] *= 0.95; return; }
    const move = Math.min(1, roll * 4) , k = Math.min(1, load / 2e4) * dt; let s = 0, cnt = 0;
    const i0 = Math.max(2, Math.floor((x - 0.35 + t.half) / t.cell)), i1 = Math.min(n - 3, Math.ceil((x + 0.35 + t.half) / t.cell)), k0 = Math.max(2, Math.floor((z - 0.35 + t.half) / t.cell)), k1 = Math.min(n - 3, Math.ceil((z + 0.35 + t.half) / t.cell));
    for (let kk = k0; kk <= k1; kk++) for (let i = i0; i <= i1; i++) {
      const dx = i * t.cell - t.half - x, dz = kk * t.cell - t.half - z, a = dx * fx + dz * fz, b = dx * fz - dz * fx; if (Math.abs(a) > hl || Math.abs(b) > hw) continue;
      const v = kk * n + i, l = t.loose[v]; cnt++;
      if (l > 0.003) t.press(v, l * k * 5 * (0.25 + move));
      const soft = soil.q < 4e5 ? 0.006 + 0.05 * t.wet[v] : 0.002, c = t.compact[v];
      if (c < 1 && move > 0.05 && l < 0.05) { const dc = Math.min(1 - c, k * 7 * move); t.markTrack(v, dc); const got = t.take(v, soft * dc); if (got > 0) { t.compact[v] = Math.min(1, c + dc); t.deposit(x + dx * 0.2 + fz * Math.sign(b || 1) * (hw + 0.14), z + dz * 0.2 - fx * Math.sign(b || 1) * (hw + 0.14), got, t.lastKind, 0.16); } }
      s += Math.min(0.25, l * 0.5) + soft * 0.8;
    }
    if (slip > 0.5 && !soil.hard && load > 3000) { const g = t.take(this.wl[w], Math.min(0.02, slip * dt * 0.012)); if (g > 0) { const d = -Math.sign(this.nu[15 + w]); t.deposit(x + fx * d * 0.7, z + fz * d * 0.7, g, t.lastKind, 0.3); } }
    this.sink[w] += ((cnt ? s / cnt : 0) - this.sink[w]) * 0.2;
  }

  /** How close the centre of mass is to leaving the support polygon, 0 (safe) to 1 (going over). */
  stability(): void {
    const H = this.hull; let n = 0, x = 0, z = 0, m = 0; const C = this.C;
    for (let i = 0; i < NL; i++) { m += this.mass[i]; x += this.mass[i] * C[i * 3]; z += this.mass[i] * C[i * 3 + 2]; } x /= m; z /= m;
    // anything that would catch the machine within a few centimetres counts as support
    for (let w = 0; w < 4; w++) { const a = w * 3, hx = this.hub[a], hz = this.hub[a + 2]; if (this.hub[a + 1] - RAD[w] - this.t.heightAt(hx, hz) < 0.1) { H[n++] = hx; H[n++] = hz; } }
    for (let i = 0; i < this.pts.length && n < 38; i++) { const k = this.pts[i].kind, a = i * 3; if (k !== 'body' && (this.ptN[i] > 900 || (k === 'pad' && this.ptP[a + 1] - this.t.heightAt(this.ptP[a], this.ptP[a + 2]) < 0.06))) { H[n++] = this.ptP[a]; H[n++] = this.ptP[a + 2]; } }
    let margin = n >= 6 ? 9 : 0.25; if (n < 6 && this.R[4] > 0.97 && Math.abs(this.nu[1]) < 0.3) margin = 0.4;
    for (let i = 0; i < n; i += 2) for (let j = 0; j < n; j += 2) {
      if (i === j) continue; const ex = H[j] - H[i], ez = H[j + 1] - H[i + 1], l = Math.hypot(ex, ez); if (l < 0.3) continue; let ok = true;
      for (let k = 0; k < n; k += 2) if ((H[k] - H[i]) * ez - (H[k + 1] - H[i + 1]) * ex < -0.03 * l) { ok = false; break; }
      if (ok) margin = Math.min(margin, ((x - H[i]) * ez - (z - H[i + 1]) * ex) / l);
    }
    const a = 1 - Math.max(0, margin - 0.04) / 0.45, b = (1 - this.R[4]) * 2.2, r = Math.max(0, Math.min(1, Math.max(a, b))); this.tipRisk += (r - this.tipRisk) * 0.25;
  }
  private hull = new Float64Array(64);
  finite(): boolean { let s = 0; for (let i = 0; i < N; i++) s += this.nu[i]; for (let i = 0; i < NL; i++) s += this.jq[i]; return Number.isFinite(s + this.p[0] + this.p[1] + this.p[2] + this.q[3] + this.we); }
}
const DOFS: number[][] = PARENT.map((_, i) => { const d = [0, 1, 2, 3, 4, 5]; for (let k = i; k > 0; k = PARENT[k]) d.push(5 + k); return d; });
void MAXC;
export { CYL, ST_TRAVEL };
