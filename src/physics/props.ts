import RAPIER from '@dimforge/rapier3d-compat';
import { PROPS, TRUCK_BED, type Bus, type PropKind, type PropState, type SiteDef } from '../contracts';
import { SPEC } from '../spec';
import { CHISEL } from './tools';
import type { Extent } from './clear';
import { shapeDist, TILE, TILES, type TerrainImpl } from './terrain';

/** Contacts between machine links and props, refreshed after every world step and solved by the machine. */
/** Collision groups, member bits << 16 | bits it meets: 1 ground, 2 stands on the ground, 4 props and machine. */
const GROUND = 0x10002, FOOT = 0x20001, THING = 0x40004, BOTH = 0x60005;
/** Fork pockets under pallet and bricks, metres: clear height, half thickness of the four corner blades, and their length along the diagonal from the corner. */
export const POCKET = { height: 0.22, foot: 0.01, flare: 0.06 };
export const MAXC = 40, MAXB = 24;
export class Contacts {
  n = 0;
  link = new Int32Array(MAXC); body = new Int32Array(MAXC); collider = new Int32Array(MAXC);
  lp = new Float64Array(MAXC * 3);  // on the machine, link frame
  lq = new Float64Array(MAXC * 3);  // on the prop, prop frame (world frame when static)
  nr = new Float64Array(MAXC * 3);  // world, machine -> prop
  fresh = new Uint8Array(MAXC);
  r = new Int32Array(MAXC); f = new Float64Array(MAXC); // solver row, and the push found there, N
  // movable bodies touched
  nb = 0;
  bp = new Float64Array(MAXB * 3); br = new Float64Array(MAXB * 9); com = new Float64Array(MAXB * 3);
  im = new Float64Array(MAXB); iI = new Float64Array(MAXB * 9);
  v = new Float64Array(MAXB * 6); v0 = new Float64Array(MAXB * 6);
}
interface P { s: PropState; rb: RAPIER.RigidBody; cols: RAPIER.Collider[]; r: number; mass: number; ii: [number, number, number]; cy: number; dyn: boolean; moving: boolean; lift: number; up: boolean; upT: number; wedge: number; vx: number; vy: number; vz: number; quiet: number; held: number; nx: number[]; nz: number[] }

export function qmat(x: number, y: number, z: number, w: number, o: Float64Array, a: number): void {
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  o[a] = 1 - 2 * (yy + zz); o[a + 1] = 2 * (xy - wz); o[a + 2] = 2 * (xz + wy);
  o[a + 3] = 2 * (xy + wz); o[a + 4] = 1 - 2 * (xx + zz); o[a + 5] = 2 * (yz - wx);
  o[a + 6] = 2 * (xz - wy); o[a + 7] = 2 * (yz + wx); o[a + 8] = 1 - 2 * (xx + yy);
}
type Box = [link: number, hx: number, hy: number, hz: number, x: number, y: number, z: number, pitch?: number, cyl?: boolean];

/** The loose objects on a site, the ground tiles under them, and ghost copies of the machine for collision detection. */
export class PropWorld {
  world: RAPIER.World; list: P[] = []; states: PropState[] = []; trucks: PropState[] = [];
  readonly c = new Contacts();
  private ground: RAPIER.RigidBody; private tiles: (RAPIER.Collider | null)[] = new Array(TILES * TILES).fill(null);
  private tileWas: (Float32Array | null)[] = new Array(TILES * TILES).fill(null); private tileAge = new Float64Array(TILES * TILES); private tmp = new Float32Array((TILE + 1) * (TILE + 1));
  private linkBodies: (RAPIER.RigidBody | null)[] = []; private mcols: { col: RAPIER.Collider; link: number; id: number }[] = [];
  private time = 0; private used: P[] = []; private m = new Float64Array(9);
  private v3 = { x: 0, y: 0, z: 0 }; private q4 = { x: 0, y: 0, z: 0, w: 1 };
  /** Bank volume of boulders and blocks broken into soil, m3. */
  rubble = 0; private fx = 0; private fz = 1; private breaker = false; private forks = false;
  private boxes: Box[] = []; private near = false; private bucketW = 1; private parked = true;

  constructor(private t: TerrainImpl, private bus: Bus) { this.world = this.make(); this.ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed()); }
  private make(): RAPIER.World { const w = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); w.timestep = 1 / 120; w.integrationParameters.normalizedPredictionDistance = 0.02; return w; }

  load(site: SiteDef, bucketW: number): void {
    this.world.free(); this.world = this.make(); this.ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.tiles.fill(null); this.tileAge.fill(-1); this.list = []; this.states = []; this.trucks = []; this.time = 0; this.c.n = this.c.nb = 0; this.rubble = 0;
    for (const def of site.props) this.add(def);
    this.bucketW = bucketW; this.buildMachine();
  }
  private add(def: SiteDef['props'][number]): void {
    const k = PROPS[def.kind], [hx, hy, hz] = k.half, dyn = k.mass > 0 && !def.fixed;
    const yaw = def.yaw ?? 0, c = Math.cos(yaw), s = Math.sin(yaw);
    let y = def.y;
    if (y === undefined) { // rest on the highest ground under the footprint for movables, the mean for buildings
      let hi = -1e9, sum = 0;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const lx = hx * a / 2, lz = hz * b / 2, h = this.t.heightAt(def.x + c * lx + s * lz, def.z - s * lx + c * lz); hi = Math.max(hi, h); sum += h; }
      y = dyn ? hi + 0.01 : sum / 25;
    }
    const quat = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    const st: PropState = { def, pos: { x: def.x, y, z: def.z }, quat, loadVolume: 0, loadMass: 0 };
    const rb = this.world.createRigidBody((dyn ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed()).setTranslation(def.x, y, def.z).setRotation(quat).setLinearDamping(0.05).setAngularDamping(k.shape === 'box' ? 0.15 : k.shape === 'cyl' ? 12 : 1.6));
    const cols = this.shapes(def, dyn, rb); if (dyn) this.feet(def, rb); if (def.kind === 'truck') this.trucks.push(st);
    const m = k.mass, cy = def.kind === 'cone' ? 0.15 : def.kind === 'car' ? 0.5 : def.kind === 'sign' ? hy * 0.5 : hy;
    const ii: [number, number, number] = k.shape === 'cyl' ? [m * hy * hy / 2, m * (hx * hx / 3 + hy * hy / 4), m * (hx * hx / 3 + hy * hy / 4)] : k.shape === 'ball' ? [0.4 * m * hx * hx, 0.4 * m * hx * hx, 0.4 * m * hx * hx] : [m * (hy * hy + hz * hz) / 3, m * (hx * hx + hz * hz) / 3, m * (hx * hx + hy * hy) / 3];
    if (dyn) { rb.setAdditionalMassProperties(m, { x: 0, y: cy, z: 0 }, { x: ii[0], y: ii[1], z: ii[2] }, { x: 0, y: 0, z: 0, w: 1 }, true); }
    this.states.push(st); this.list.push({ s: st, rb, cols, r: Math.hypot(hx, hy, hz) + 0.1, mass: m, ii, cy, dyn, moving: dyn, lift: 0, up: false, upT: 0, wedge: -9, vx: 0, vy: 0, vz: 0, quiet: 0, held: -9, nx: [0, 0], nz: [0, 0] });
  }

  /** Long cylinders against a fine ground mesh are slow, so they meet it through a row of balls: three times faster, same rolling. */
  private feet(def: SiteDef['props'][number], rb: RAPIER.RigidBody): void {
    const k = PROPS[def.kind], [hx, hy] = k.half, put = (d: RAPIER.ColliderDesc) => this.world.createCollider(d.setFriction(0.65).setRestitution(0.02).setDensity(0).setCollisionGroups(FOOT), rb);
    if (k.shape === 'cyl') { const n = hx > 1 ? 5 : 3; for (let i = 0; i < n; i++) put(RAPIER.ColliderDesc.ball(hy).setTranslation((hx - hy) * (i / (n - 1) * 2 - 1), hy, 0)); }
  }
  /** Collision shapes of one prop. */
  private shapes(def: SiteDef['props'][number], dyn: boolean, rb: RAPIER.RigidBody): RAPIER.Collider[] {
    const k = PROPS[def.kind], [hx, hy, hz] = k.half, cols: RAPIER.Collider[] = [];
    const pockets = this.forks && dyn && (def.kind === 'pallet' || def.kind === 'bricks');
    const put = (d: RAPIER.ColliderDesc) => cols.push(this.world.createCollider(d.setFriction(0.65).setRestitution(0.02).setDensity(0).setCollisionGroups(dyn && (k.shape === 'cyl' || pockets) ? THING : BOTH), rb));
    const box = (x: number, yy: number, z: number, bx: number, by: number, bz: number) => put(RAPIER.ColliderDesc.cuboid(bx, by, bz).setTranslation(x, yy, z));
    if (!dyn && k.shape === 'box') box(0, def.kind === 'truck' ? 0.1 : -0.3, 0, hx, def.kind === 'truck' ? 0.35 : 0.3, hz); // footings, and skirts along a truck: nothing slides in under them
    const rootHalf = Math.SQRT1_2;
    if (def.kind === 'truck') {
      const B = TRUCK_BED, zc = (B.z[0] + B.z[1]) / 2, zh = (B.z[1] - B.z[0]) / 2, wy = (B.floor + B.rim) / 2, wh = (B.rim - B.floor) / 2;
      box(0, B.floor - 0.1, zc, hx, 0.1, zh + 0.1); box(0, 0.75, 0, 0.5, 0.3, hz);
      for (const e of [-1, 1]) { box(e * (B.x[1] + 0.05), wy, zc, 0.05, wh, zh + 0.1); for (const z of [-2.9, -1.6, 2.7]) put(RAPIER.ColliderDesc.cylinder(0.15, 0.5).setRotation({ x: 0, y: 0, z: rootHalf, w: rootHalf }).setTranslation(e * 1.05, 0.5, z)); }
      box(0, wy, B.z[0] - 0.05, B.x[1], wh, 0.05); box(0, wy, B.z[1] + 0.05, B.x[1], wh, 0.05);
      box(0, hy + 0.25, (B.z[1] + 0.2 + hz) / 2, hx, hy - 0.25, (hz - B.z[1] - 0.2) / 2);
    } else if (def.kind === 'trench_box') { // open box: two walls and spreaders
      for (const e of [-1, 1]) { box(0, hy, e * (hz - 0.05), hx, hy, 0.05); box(e * (hx - 0.1), hy * 1.6, 0, 0.06, 0.06, hz - 0.1); box(e * (hx - 0.1), hy * 0.4, 0, 0.06, 0.06, hz - 0.1); }
    } else if (def.kind === 'buried_cable') { /* no body: cut it and it is gone */ }
    else if (k.shape === 'cyl') put(RAPIER.ColliderDesc.cylinder(hx, hy).setRotation({ x: 0, y: 0, z: rootHalf, w: rootHalf }).setTranslation(0, hy, 0));
    else if (k.shape === 'ball') put(RAPIER.ColliderDesc.roundCuboid(hx * 0.5, hy * 0.5, hz * 0.5, hx * 0.42).setTranslation(0, hy * 0.92, 0));
    else if (def.kind === 'car') { box(0, 0.5, 0, hx, 0.32, hz); box(0, 1.1, -0.2, hx * 0.8, 0.32, hz * 0.5); }
    else if (def.kind === 'cone') { box(0, 0.03, 0, hx, 0.03, hz); put(RAPIER.ColliderDesc.cone(hy - 0.03, hx * 0.7).setTranslation(0, hy, 0)); }
    else if (pockets) { // load on feet: fork pockets from all four sides
      const P = POCKET.height, f = POCKET.foot, g = POCKET.flare, e = 0.03, pts: number[] = [];
      for (const x of [-hx, hx]) for (const z of [-hz, hz]) { const i = x - Math.sign(x) * e, k = z - Math.sign(z) * e; pts.push(x, hy * 2, z, x, P + e, z, i, P, k); } // the deck's lower edge is chamfered: a tine nose rides in under it
      put(RAPIER.ColliderDesc.convexHull(new Float32Array(pts))!);
      for (const a of [-1, 1]) for (const b of [-1, 1]) { // a thin blade from each corner pointing at the middle: whichever side the tines come from, it nudges the load into line
        const X = (d: number, n: number) => a * (hx - d * Math.SQRT1_2 - n * Math.SQRT1_2), Z = (d: number, n: number) => b * (hz - d * Math.SQRT1_2 + n * Math.SQRT1_2), h: number[] = [];
        for (const y of [0, P]) h.push(a * hx, y, b * hz, X(f, f), y, Z(f, f), X(f, -f), y, Z(f, -f), X(g, f), y, Z(g, f), X(g, -f), y, Z(g, -f));
        put(RAPIER.ColliderDesc.convexHull(new Float32Array(h))!);
      }
      put(RAPIER.ColliderDesc.roundCuboid(hx - 0.05, hy - 0.05, hz - 0.05, 0.05).setTranslation(0, hy, 0)); cols[cols.length - 1].setCollisionGroups(FOOT); // one plain block for the ground
    }
    else if (k.mass >= 500 && dyn) put(RAPIER.ColliderDesc.roundCuboid(hx - 0.05, hy - 0.05, hz - 0.05, 0.05).setTranslation(0, hy, 0)); // chamfered, so a cutting edge can wedge underneath
    else box(0, hy, 0, hx, hy, hz);
    return cols;
  }

  /** Ghosts: full contact manifolds, no forces from Rapier (solver group 0). The machine solver applies both sides. */
  private buildMachine(): void {
    const C = SPEC.chassis, K = SPEC.cab, L = SPEC.loader, B = SPEC.backhoe, w = B.width / 2 * this.bucketW, F = SPEC.front, R = SPEC.rear, T = SPEC.halfTrack, K2 = SPEC.forks, H2 = SPEC.breaker;
    const mid = (a: number, b: number) => (a + b) / 2, hf = (a: number, b: number) => (b - a) / 2;
    const boxes: Box[] = [
      [0, C.halfWidth, hf(C.bottom, C.top), hf(C.zMin, C.zMax), 0, mid(C.bottom, C.top), mid(C.zMin, C.zMax)],
      [0, K.halfWidth, hf(K.bottom, K.top), hf(K.zMin, K.zMax), 0, mid(K.bottom, K.top), mid(K.zMin, K.zMax)],
      [0, R.width / 2, 0, R.radius, T, R.radius, R.z, 0, true], [0, R.width / 2, 0, R.radius, -T, R.radius, R.z, 0, true],
      [1, F.width / 2, 0, F.radius, T, 0, 0, 0, true], [1, F.width / 2, 0, F.radius, -T, 0, 0, 0, true],
      [2, 0.07, 0.11, L.armLength / 2 - 0.15, 0.62, 0, L.armLength / 2], [2, 0.07, 0.11, L.armLength / 2 - 0.15, -0.62, 0, L.armLength / 2],
      ...(this.forks ? [
        [3, K2.width / 2, K2.thickness / 2, K2.length / 2, K2.spacing / 2, -K2.thickness / 2, K2.length / 2], [3, K2.width / 2, K2.thickness / 2, K2.length / 2, -K2.spacing / 2, -K2.thickness / 2, K2.length / 2],
        [3, K2.rackWidth / 2, K2.rackHeight / 2, 0.03, 0, K2.rackHeight / 2 - K2.thickness, -0.03],
      ] as Box[] : [
        [3, L.width / 2, 0.025, L.depth / 2, 0, 0, 0], [3, L.width / 2, L.height / 2, 0.03, 0, L.height / 2, 0],
        [3, 0.025, L.height * 0.36, L.depth * 0.38, L.width / 2, L.height * 0.36, L.depth * 0.38], [3, 0.025, L.height * 0.36, L.depth * 0.38, -L.width / 2, L.height * 0.36, L.depth * 0.38],
      ] as Box[]),
      [5, 0.11, 0.14, B.boomLength / 2, 0, 0, -B.boomLength / 2], [6, 0.1, 0.12, B.dipperLength / 2, 0, 0, -B.dipperLength / 2],
      ...(this.breaker ? [[7, H2.pointRadius * 0.9, H2.pointRadius * 0.9, 0.19, 0, 0, 0.19 - H2.length], [7, H2.bodyRadius, H2.bodyRadius, H2.length * 0.29, 0, 0, -H2.length * 0.33]] as Box[] : [
        // rear bucket in its link frame: mouth faces -Y, shell on +Y, teeth at -Z
        [7, w, 0.02, 0.28, 0, 0.19, -0.74, -0.7], [7, w, 0.02, 0.27, 0, 0.33, -0.3, 0.35],
        [7, 0.015, 0.14, 0.3, w, 0.15, -0.5], [7, 0.015, 0.14, 0.3, -w, 0.15, -0.5],
      ] as Box[]),
      [8, 0.22, 0.05, 0.22, 0, 0.05, 0], [9, 0.22, 0.05, 0.22, 0, 0.05, 0],
    ];
    this.boxes = boxes; this.mcols = []; this.linkBodies = [];
    for (let i = 0; i < 10; i++) this.linkBodies.push(i === 4 ? null : this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 500, 0)));
    const lw = L.width / 2, wedge = new Float32Array([lw, 0, 0, -lw, 0, 0, lw, -0.05, 0, -lw, -0.05, 0, lw, -0.05, L.depth - 0.25, -lw, -0.05, L.depth - 0.25, lw, 0, L.depth, -lw, 0, L.depth, lw, -0.006, L.depth, -lw, -0.006, L.depth]);
    // tines taper to a low, narrow nose, more on the outside, so they find the pocket and centre the load
    const fw = K2.width / 2, th = K2.thickness, tl = K2.length, tine = (o: number) => new Float32Array([fw, 0, 0, -fw, 0, 0, fw, -th, 0, -fw, -th, 0, fw, 0, tl - 0.35, -fw, 0, tl - 0.35, fw, -th, tl - 0.35, -fw, -th, tl - 0.35, -o * fw, 0.008 - th, tl, -o * fw, -th, tl, -o * fw * 0.5, 0.008 - th, tl, -o * fw * 0.5, -th, tl]);
    const firstRear = boxes.findIndex((b) => b[0] === 7);
    boxes.forEach((b, i) => {
      const id = this.breaker && i === firstRear ? CHISEL : i, tip = this.forks && (i === 8 || i === 9), d = tip ? RAPIER.ColliderDesc.convexHull(tine(Math.sign(b[4])))! : i === 8 ? RAPIER.ColliderDesc.convexHull(wedge)! : b[8] ? RAPIER.ColliderDesc.cylinder(b[1], b[3]).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }) : RAPIER.ColliderDesc.cuboid(b[1], b[2], b[3]).setRotation({ x: Math.sin((b[7] ?? 0) / 2), y: 0, z: 0, w: Math.cos((b[7] ?? 0) / 2) });
      d.setCollisionGroups(THING); (tip ? d.setTranslation(b[4], 0, 0) : d.setTranslation(b[4], b[5], b[6])).setSolverGroups(0).setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.ALL).setDensity(0);
      this.mcols.push({ col: this.world.createCollider(d, this.linkBodies[b[0]]!), link: b[0], id });
    });
    this.parked = true;
  }
  /** Bounds of the machine in its chassis frame for the link frames given, and the lowest clearance between the wheels. */
  extent(R: Float64Array, O: Float64Array): Extent {
    const e: Extent = { x: 0, zMin: 9, zMax: -9, low: 0.25 };
    for (const [l, hx, hy, hz, x, y, z, pitch = 0, cyl] of this.boxes) for (let i = 0; i < 8; i++) {
      const a = x + (i & 1 ? hx : -hx), v = i & 2 ? 1 : -1, w = i & 4 ? 1 : -1, b = (cyl ? hz : hy) * v, d = hz * w, c = Math.cos(pitch), s = Math.sin(pitch), py = y + c * b - s * d, pz = z + s * b + c * d, k = l * 9;
      const g = [0, 3, 6].map((r) => R[k + r] * a + R[k + r + 1] * py + R[k + r + 2] * pz + O[l * 3 + r / 3] - O[r / 3]);
      const lx = g[0] * R[0] + g[1] * R[3] + g[2] * R[6], lz = g[0] * R[2] + g[1] * R[5] + g[2] * R[8]; e.x = Math.max(e.x, Math.abs(lx)); e.zMin = Math.min(e.zMin, lz); e.zMax = Math.max(e.zMax, lz);
    }
    return e;
  }
  /** Refit the ghost machine, and give or take the fork pockets under palletised loads. */
  setTools(w: number, breaker: boolean, forks: boolean): void {
    if (w === this.bucketW && breaker === this.breaker && forks === this.forks) return;
    const pockets = forks !== this.forks; this.bucketW = w; this.breaker = breaker; this.forks = forks; if (!this.mcols.length) return;
    this.c.n = this.c.nb = 0; this.cache.clear();
    if (pockets) for (const p of this.list) if (p.dyn && (p.s.def.kind === 'pallet' || p.s.def.kind === 'bricks')) { for (const o of p.cols) this.world.removeCollider(o, true); p.cols = this.shapes(p.s.def, true, p.rb); p.rb.wakeUp(); }
    for (const b of this.linkBodies) if (b) this.world.removeRigidBody(b); this.buildMachine();
  }

  private syncTiles(): void {
    const T = TILE * this.t.cell, H = this.t.half;
    for (const p of this.list) {
      if (!p.dyn) continue;
      const q = p.s.pos, r = p.r + 0.4;
      const a0 = Math.max(0, Math.floor((q.x - r + H) / T)), a1 = Math.min(TILES - 1, Math.floor((q.x + r + H) / T)), b0 = Math.max(0, Math.floor((q.z - r + H) / T)), b1 = Math.min(TILES - 1, Math.floor((q.z + r + H) / T));
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
        const i = b * TILES + a;
        const old = this.tiles[i]; if (old && (!this.t.tileDirty[i] || this.time - this.tileAge[i] < 0.08)) continue;
        this.t.tileHeights(a, b, this.tmp);
        if (old) { // rebuild only for ground that really moved under something loose; tyre marks and digging elsewhere must not wake a stack
          this.tileAge[i] = this.time; const was = this.tileWas[i]!, h = this.tmp, n = TILE + 1; let x0 = n, x1 = -1, z0 = n, z1 = -1;
          for (let u = 0, o = 0; u < n; u++) for (let w = 0; w < n; w++, o++) if (Math.abs(h[o] - was[o]) > 0.0015) { if (u < x0) x0 = u; if (u > x1) x1 = u; if (w < z0) z0 = w; if (w > z1) z1 = w; }
          if (x1 < 0) { this.t.tileDirty[i] = 0; continue; }
          const ox = -H + a * T, oz = -H + b * T, c = this.t.cell; let hit = false;
          for (const o of this.list) if (o.dyn) { const e = o.r + 0.15, px = o.s.pos.x - ox, pz = o.s.pos.z - oz; if (px + e > x0 * c && px - e < x1 * c && pz + e > z0 * c && pz - e < z1 * c) { hit = true; o.rb.wakeUp(); } }
          if (!hit) continue;
          was.set(h); this.t.tileDirty[i] = 0; old.setShape(new RAPIER.Heightfield(TILE, TILE, h, { x: T, y: 1, z: T }, RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES)); continue;
        }
        this.tileWas[i] = this.tmp.slice();
        this.tiles[i] = this.world.createCollider(RAPIER.ColliderDesc.heightfield(TILE, TILE, this.tmp, { x: T, y: 1, z: T }, RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES).setTranslation(-H + (a + 0.5) * T, 0, -H + (b + 0.5) * T).setFriction(0.8).setCollisionGroups(GROUND), this.ground);
        this.t.tileDirty[i] = 0; this.tileAge[i] = this.time;
      }
    }
  }

  /** Read the velocities of touched bodies (gravity for this step included). */
  begin(dt: number): void {
    const c = this.c;
    for (let b = 0; b < c.nb; b++) {
      const p = this.used[b]; p.held = this.time;
      const t = p.rb.translation(), q = p.rb.rotation(), v = p.rb.linvel(), w = p.rb.angvel();
      c.bp[b * 3] = t.x; c.bp[b * 3 + 1] = t.y; c.bp[b * 3 + 2] = t.z; qmat(q.x, q.y, q.z, q.w, c.br, b * 9);
      const R = c.br, o = b * 9;
      c.com[b * 3] = t.x + R[o + 1] * p.cy; c.com[b * 3 + 1] = t.y + R[o + 4] * p.cy; c.com[b * 3 + 2] = t.z + R[o + 7] * p.cy;
      c.im[b] = 1 / p.mass;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) c.iI[o + i * 3 + j] = R[o + i * 3] * R[o + j * 3] / p.ii[0] + R[o + i * 3 + 1] * R[o + j * 3 + 1] / p.ii[1] + R[o + i * 3 + 2] * R[o + j * 3 + 2] / p.ii[2];
      const k = b * 6; c.v[k] = v.x; c.v[k + 1] = v.y - 9.81 * dt; c.v[k + 2] = v.z; c.v[k + 3] = w.x; c.v[k + 4] = w.y; c.v[k + 5] = w.z;
      for (let i = 0; i < 6; i++) c.v0[k + i] = c.v[k + i];
    }
  }
  /** Hand the machine's reaction back to the touched bodies. */
  end(dt: number): void {
    const c = this.c, v = this.v3;
    for (let b = 0; b < c.nb; b++) {
      const k = b * 6, p = this.used[b];
      // a pipe or log lying on the ground beds in a little, so tines pushed under it slide in instead of rolling it along
      if (this.forks && this.time - p.wedge < 0.12 && PROPS[p.s.def.kind].shape === 'cyl' && c.v[k] * this.fx + c.v[k + 2] * this.fz > 0 && c.com[b * 3 + 1] - p.cy - this.t.heightAt(c.com[b * 3], c.com[b * 3 + 2]) < 0.09) {
        const s = Math.hypot(c.v[k], c.v[k + 2]), cut = s > 0 ? Math.max(0, 1 - 1.6 * 9.81 * dt / s) : 0; c.v[k] *= cut; c.v[k + 2] *= cut; for (let i = 3; i < 6; i++) c.v[k + i] *= cut;
      } let ch = 0; for (let i = 0; i < 6; i++) ch += Math.abs(c.v[k + i] - c.v0[k + i]);
      if (ch < 1e-6) continue;
      let s = Math.hypot(c.v[k], c.v[k + 1], c.v[k + 2]); s = s > 15 ? 15 / s : 1;
      let w = Math.hypot(c.v[k + 3], c.v[k + 4], c.v[k + 5]); w = w > 12 ? 12 / w : 1;
      v.x = c.v[k] * s; v.y = c.v[k + 1] * s + 9.81 * dt; v.z = c.v[k + 2] * s; this.used[b].rb.setLinvel(v, true);
      v.x = c.v[k + 3] * w; v.y = c.v[k + 4] * w; v.z = c.v[k + 5] * w; this.used[b].rb.setAngvel(v, true);
    }
  }

  /** Advance the props one step and refresh the contact list. R/P are the machine's link frames. */
  step(dt: number, R: Float64Array, P: Float64Array, Q: (i: number, o: { x: number; y: number; z: number; w: number }) => void): void {
    this.time += dt;
    this.fx = R[2]; this.fz = R[8]; const mx = P[0], mz = P[2]; let any = false; this.near = false;
    for (const p of this.list) {
      if (p.dyn && this.time - p.held < 1 && p.rb.isSleeping()) p.rb.wakeUp(); // whatever the machine holds must not doze off in mid-air
      if (p.dyn && p.cols.length && p.rb.isSleeping()) for (let l = 3; l < 8; l += 4) { const x = P[l * 3] - p.s.pos.x, z = P[l * 3 + 2] - p.s.pos.z, n = p.r + 1.3; if (x * x + z * z < n * n && (x - p.nx[l >> 2]) ** 2 + (z - p.nz[l >> 2]) ** 2 > 1e-4) { p.nx[l >> 2] = x; p.nz[l >> 2] = z; p.rb.wakeUp(); } } // settled again by the time a moving tool gets there
      if (p.dyn && !p.rb.isSleeping()) any = true;
      const dx = p.s.pos.x - mx, dz = p.s.pos.z - mz, r = p.r + 7.2; if (p.cols.length && dx * dx + dz * dz < r * r) this.near = true;
    }
    this.c.n = 0; this.c.nb = 0;
    if (!any && !this.near) { let dirty = false; for (let i = 0; i < this.tiles.length; i++) if (this.tiles[i] && this.t.tileDirty[i]) dirty = true; if (!dirty) return; }
    this.syncTiles();
    const v = this.v3, q = this.q4;
    if (this.near) for (let i = 0; i < 10; i++) {
      const b = this.linkBodies[i]; if (!b) continue;
      v.x = P[i * 3]; v.y = P[i * 3 + 1]; v.z = P[i * 3 + 2]; Q(i, q);
      if (this.parked) { b.setTranslation(v, false); b.setRotation(q, false); } else { b.setNextKinematicTranslation(v); b.setNextKinematicRotation(q); }
    }
    if (this.near) { if (this.parked) { this.parked = false; } } else if (!this.parked) { this.parked = true; for (const b of this.linkBodies) if (b) { v.x = 0; v.y = 500; v.z = 0; b.setTranslation(v, false); } }
    this.world.step();
    for (const p of this.list) {
      if (!p.dyn) continue;
      if (p.rb.isSleeping()) { p.moving = false; continue; }
      p.moving = true;
      const t = p.rb.translation(), r = p.rb.rotation(), s = p.s, l = p.rb.linvel();
      const ok = Number.isFinite(t.x + t.y + t.z + r.w + l.x + l.y + l.z), lim = this.t.half - 1;
      const g = ok ? this.t.heightAt(t.x, t.z) : 0;
      if (!ok || Math.abs(t.x) > lim || Math.abs(t.z) > lim || t.y + R0(r) * p.cy * 2 < g - p.r * 0.6 - 0.25) { // lost under or off the ground: put it back on top
        const x = ok ? Math.max(-lim, Math.min(lim, t.x)) : s.def.x, z = ok ? Math.max(-lim, Math.min(lim, t.z)) : s.def.z;
        v.x = x; v.z = z; v.y = ok && t.y > g - 0.2 ? t.y : this.t.heightAt(x, z) + 0.1; p.rb.setTranslation(v, true); v.x = v.y = v.z = 0; p.rb.setLinvel(v, true); p.rb.setAngvel(v, true);
        q.x = s.def.yaw === undefined ? 0 : 0; q.y = Math.sin((s.def.yaw ?? 0) / 2); q.z = 0; q.w = Math.cos((s.def.yaw ?? 0) / 2); p.rb.setRotation(q, true); continue;
      }
      s.pos.x = t.x; s.pos.y = t.y; s.pos.z = t.z; s.quat.x = r.x; s.quat.y = r.y; s.quat.z = r.z; s.quat.w = r.w;
      const dv = Math.hypot(l.x - p.vx, l.y - p.vy + 9.81 * dt, l.z - p.vz);
      if (dv > 0.9 && this.time > p.quiet) { p.quiet = this.time + 0.15; this.bus.emit('impact', { pos: { ...s.pos }, energy: 0.5 * p.mass * dv * dv, a: 'prop', b: 'ground', propId: s.def.id, kind: s.def.kind }); }
      p.vx = l.x; p.vy = l.y; p.vz = l.z;
    }
    if (this.near) this.collect(R, P);
  }
  private collect(R: Float64Array, P: Float64Array): void {
    const c = this.c, m = this.m, mx = P[0], mz = P[2];
    for (const p of this.list) {
      const dx = p.s.pos.x - mx, dz = p.s.pos.z - mz, rr = p.r + 7.2; if (!p.cols.length || dx * dx + dz * dz > rr * rr) continue;
      let body = -2; const buried = p.s.def.kind === 'buried_pipe';
      for (const g of this.mcols) {
        const o = g.link * 3, hx = P[o] - p.s.pos.x, hy = P[o + 1] - p.s.pos.y, hz = P[o + 2] - p.s.pos.z, lim = p.r + 3.2; if (hx * hx + hy * hy + hz * hz > lim * lim) continue;
        for (const pc of p.cols) this.world.contactPair(g.col, pc, (man, flip) => {
          const k = man.numContacts(); if (!k) return;
          const nn = man.normal(), sg = flip ? -1 : 1;
          for (let i = 0; i < k && i < 4; i++) {
            if (c.n >= MAXC || man.contactDist(i) > 0.04 || (buried && nn.y * sg > 0.1)) continue; // a pipe carries the bucket but never traps it from above
            const a = flip ? man.localContactPoint2(i) : man.localContactPoint1(i), b = flip ? man.localContactPoint1(i) : man.localContactPoint2(i); if (!a || !b) continue;
            if (body === -2) { body = p.dyn && c.nb < MAXB ? c.nb++ : -1; if (body >= 0) this.used[body] = p; }
            const j = c.n++, j3 = j * 3; c.link[j] = g.link; c.body[j] = body; c.collider[j] = g.id;
            this.toBody(g.col, a, c.lp, j3); // collider frame -> link frame
            this.toBody(pc, b, c.lq, j3);
            if (body < 0) { const q = p.s.quat; qmat(q.x, q.y, q.z, q.w, m, 0); const x = c.lq[j3], y = c.lq[j3 + 1], z = c.lq[j3 + 2]; c.lq[j3] = m[0] * x + m[1] * y + m[2] * z + p.s.pos.x; c.lq[j3 + 1] = m[3] * x + m[4] * y + m[5] * z + p.s.pos.y; c.lq[j3 + 2] = m[6] * x + m[7] * y + m[8] * z + p.s.pos.z; }
            c.nr[j3] = nn.x * sg; c.nr[j3 + 1] = nn.y * sg; c.nr[j3 + 2] = nn.z * sg;
          }
        });
      }
    }
    void R;
  }
  private cache = new Map<number, Float64Array>();
  private toBody(col: RAPIER.Collider, p: { x: number; y: number; z: number }, o: Float64Array, a: number): void {
    let m = this.cache.get(col.handle); // local pose of a collider never changes
    if (!m || m[12] !== this.worldId()) {
      const t = col.translationWrtParent(), q = col.rotationWrtParent(); m = new Float64Array(13); m[12] = this.worldId();
      if (t && q) { qmat(q.x, q.y, q.z, q.w, m, 0); m[9] = t.x; m[10] = t.y; m[11] = t.z; } else m[0] = m[4] = m[8] = 1;
      this.cache.set(col.handle, m);
    }
    o[a] = m[0] * p.x + m[1] * p.y + m[2] * p.z + m[9]; o[a + 1] = m[3] * p.x + m[4] * p.y + m[5] * p.z + m[10]; o[a + 2] = m[6] * p.x + m[7] * p.y + m[8] * p.z + m[11];
  }
  private wid = 0; private wref: RAPIER.World | null = null; private bwref = 0;
  private worldId(): number { if (this.wref !== this.world || this.bwref !== this.bucketW) { this.wref = this.world; this.bwref = this.bucketW; this.wid++; } return this.wid; }

  /** Kind and id of whatever contact j touches, for impact events. */
  propOf(j: number): { id: string; kind: PropKind } | null { const b = this.c.body[j]; return b >= 0 ? { id: this.used[b].s.def.id, kind: this.used[b].s.def.kind } : null; }
  /** Take a prop out of the world for good. Its entry stays in the list, far below ground, so indices keep their meaning. Returns where it was. */
  remove(id: string): { x: number; y: number; z: number; mass: number } | null {
    const p = this.list.find((q) => q.s.def.id === id && q.cols.length); if (!p) return null; const g = { ...p.s.pos, mass: p.mass };
    this.world.removeRigidBody(p.rb); p.cols = []; p.dyn = p.moving = p.up = false; p.s.pos.x = p.s.pos.z = 500; p.s.pos.y = -50; this.c.n = this.c.nb = 0; this.cache.clear(); return g;
  }
  /** What the forks are carrying: props whose weight is mostly on them. Call after the machine has solved this step's contacts. */
  carried(dt: number, o: { ids: string[]; mass: number }): void {
    const c = this.c; let was = '', now = ''; for (const p of this.list) p.lift = 0;
    for (let j = 0; j < c.n; j++) if (c.link[j] === 3 && c.body[j] >= 0 && c.nr[j * 3 + 1] > 0.3) this.used[c.body[j]].lift += c.f[j] * c.nr[j * 3 + 1];
    for (const p of this.list) { if (!p.dyn) continue; const g = p.mass * 9.81, on = p.lift > (p.up ? 0.3 : 0.7) * g || (this.forks && p.lift < 50 && this.stacked(p)); if (p.lift > 50) p.wedge = this.time; if (p.up) was += p.s.def.id; if (on === p.up) p.upT = 0; else if ((p.upT += dt) > 0.15) { p.up = on; p.upT = 0; } if (p.up) now += p.s.def.id; }
    if (was === now && (o.ids.length > 0) === (now !== '')) return; o.ids.length = 0; o.mass = 0; for (const p of this.list) if (p.up) { o.ids.push(p.s.def.id); o.mass += p.mass; }
  }
  /** True if p stands on a prop the forks are carrying, directly or on top of another. */
  private stacked(p: P): boolean {
    let hit = false; for (const q of this.list) if (q.up && q !== p && p.s.pos.y > q.s.pos.y + 0.1 && Math.hypot(p.s.pos.x - q.s.pos.x, p.s.pos.y - q.s.pos.y, p.s.pos.z - q.s.pos.z) < p.r + q.r) {
      for (const a of p.cols) for (const b of q.cols) if (!hit) this.world.contactPair(a, b, (m) => { if (m.numContacts() && m.contactDist(0) < 0.01 && Math.abs(m.normal().y) > 0.6) hit = true; }); if (hit) return true;
    } return false;
  }
  /** Nudge props out of a spot where the machine is about to appear. */
  clearSpot(x: number, z: number): void {
    for (const p of this.list) if (p.dyn && shapeDist({ type: 'circle', x, z, r: 3.2 }, p.s.pos.x, p.s.pos.z) < 0) {
      const a = Math.atan2(p.s.pos.x - x, p.s.pos.z - z), nx = x + Math.sin(a) * 4.5, nz = z + Math.cos(a) * 4.5; p.rb.setTranslation({ x: nx, y: this.t.heightAt(nx, nz) + 0.2, z: nz }, true); p.rb.setLinvel({ x: 0, y: 0, z: 0 }, true); p.s.pos.x = nx; p.s.pos.z = nz;
    }
  }
}
const R0 = (q: { x: number; z: number }) => Math.max(0, 1 - 2 * (q.x * q.x + q.z * q.z));
