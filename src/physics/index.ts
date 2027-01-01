import RAPIER from '@dimforge/rapier3d-compat';
import { PROPS, SOILS, type Bus, type Controls, type MachineState, type PropState, type Seat, type Sim, type SiteDef, type Tuning } from '../contracts';
import { SPEC } from '../spec';
import { CYL, Machine, ST_TRAVEL } from './machine';
import { Breaker } from './breaker';
import { clearPose } from './clear';
import { PropWorld } from './props';
import { Spoil } from './spoil';
import { TerrainImpl } from './terrain';

const H = 1 / 120; // fixed substep
type Rates = MachineState['hyd']['rates'];
const EMPTY: SiteDef = { id: '', name: '', seed: 1, biome: 'farm', hour: 12, weather: 'clear', wetness: 0, layers: [{ soil: 'topsoil', thickness: 9 }], ground: [], props: [], spawn: { x: 0, z: 0, yaw: 0 }, markers: [] };

export class SimImpl implements Sim {
  readonly terrain = new TerrainImpl(); readonly machine: Machine; readonly world: PropWorld; readonly spoil: Spoil; readonly hammer: Breaker; private forks = { ids: [] as string[], mass: 0 }; private blows = { rate: 0, bite: 0 };
  readonly state: MachineState; private site: SiteDef = EMPTY; private acc = 0; private time = 0;
  private safe = { p: new Float64Array(3), yaw: 0, t: 0 }; private down = 0; private rolled = false; private struck = new Map<string, number>(); private sub = 0;
  private utils: PropState[] = [];
  constructor(private bus: Bus) {
    this.machine = new Machine(this.terrain, bus); this.world = new PropWorld(this.terrain, bus); this.spoil = new Spoil(this.terrain, bus, this.machine); this.hammer = new Breaker(this.terrain, bus, this.machine, this.world, this.spoil); this.machine.propInfo = (j) => this.world.propOf(j);
    const v = () => ({ x: 0, y: 0, z: 0 });
    this.state = {
      pos: v(), quat: { x: 0, y: 0, z: 0, w: 1 }, vel: v(), speed: 0,
      wheels: [0, 1, 2, 3].map(() => ({ pos: v(), steer: 0, spin: 0, load: 0, slip: 0, sink: 0, contact: false, surface: 'topsoil' as const })),
      loaderArm: 0, loaderBucket: 0, swing: 0, boom: 0, dipper: 0, bucket: 0, stabL: 0, stabR: 0,
      rpm: SPEC.idleRpm, engineLoad: 0, engineOn: true, gear: 0,
      hyd: { pressure: 0, flow: 0, relief: false, rates: { loaderArm: 0, loaderBucket: 0, swing: 0, boom: 0, dipper: 0, bucket: 0, stabL: 0, stabR: 0 } },
      front: this.spoil.front, rear: this.spoil.rear, digForce: 0, tilt: { pitch: 0, roll: 0 }, tipRisk: 0, seat: 'drive',
    };
    this.loadSite(EMPTY);
  }
  get props(): PropState[] { return this.world.states; }
  get clods() { return this.spoil.clods; }

  loadSite(site: SiteDef): void {
    this.site = site; this.terrain.load(site); this.world.load(site, this.machine.widthFactor()); this.spoil.reset(); this.hammer.reset(); this.forks.ids.length = 0; this.forks.mass = 0; this.struck.clear(); this.acc = 0;
    this.utils = this.world.states.filter((p) => p.def.kind === 'buried_pipe' || p.def.kind === 'buried_cable');
    this.stand(site.spawn); this.safe.yaw = site.spawn.yaw;
  }
  get tuning(): Readonly<Tuning> { return this.machine.tuning; }
  setTuning(t: Partial<Tuning>): void {
    const was = this.machine.tuning, rear = (t.rearTool ?? was.rearTool ?? 'bucket') !== (was.rearTool ?? 'bucket'), front = (t.frontTool ?? was.frontTool ?? 'bucket') !== (was.frontTool ?? 'bucket');
    if (rear || front) { this.spoil.emptyBuckets((front ? 1 : 0) | (rear ? 2 : 0)); this.hammer.stop(); } // the old tool is unpinned with its load tipped where it stands
    this.machine.setTuning(t); this.spoil.rear.cap = SPEC.backhoe.capacity * this.machine.widthFactor(); this.spoil.rear.sum(); this.spoil.sync(); this.world.setTools(this.machine.widthFactor(), this.machine.breaker, this.machine.forks); this.spoil.rebase(); this.fitted();
  }
  /** Stands the machine up at the nearest clear spot to `at`, turning it as little as possible; the spawn is the last resort. */
  recover(at?: { x: number; z: number; yaw: number }): void {
    const home = this.site.spawn, m = this.machine; this.spoil.emptyBuckets(); m.place(home.x, home.z, home.yaw); const e = this.world.extent(m.R, m.O);
    const spot = (at && clearPose(at, e, this.terrain, this.world.states)) ?? clearPose(home, e, this.terrain, this.world.states); this.stand(spot ?? home, !spot);
  }
  private stand(s: { x: number; z: number; yaw: number }, push = true): void {
    this.spoil.emptyBuckets(); if (push) this.world.clearSpot(s.x, s.z); this.machine.place(s.x, s.z, s.yaw); this.spoil.rebase(); this.rolled = false; this.down = 0; this.machine.tipRisk = 0; this.publish();
  }
  /** Tool readings exist only while that tool is fitted. */
  private fitted(): void { const s = this.state, m = this.machine; this.forks.ids.length = 0; this.forks.mass = 0; s.hammer = m.breaker ? this.blows : undefined; s.forks = m.forks ? this.forks : undefined; }
  private linkQuat = (i: number, o: { x: number; y: number; z: number; w: number }): void => this.machine.linkQuat(i, o);

  step(dt: number, c: Controls): void {
    if (!(dt > 0)) return;
    if (c.engineOn !== this.state.engineOn) this.bus.emit('engine', { on: c.engineOn });
    if (c.seat !== this.state.seat) this.bus.emit('seat', { seat: c.seat as Seat });
    this.acc = Math.min(this.acc + dt, 0.125); let n = 0; const m = this.machine;
    while (this.acc >= H - 1e-9) {
      this.acc -= H; n++; this.time += H;
      m.step(H, c, this.world);
      if (!m.finite()) { m.nu.fill(0); m.jq.fill(0); m.spin.fill(0); m.place(this.safe.p[0], this.safe.p[2], this.safe.yaw); this.spoil.rebase(); continue; }
      if (m.breaker) this.hammer.step(H); if (m.forks) this.world.carried(H, this.forks);
      this.spoil.step(H, this.world.trucks); this.terrain.slump(500);
      this.world.step(H, m.R, m.O, this.linkQuat);
      if ((this.sub = (this.sub + 1) % 4) === 0) this.utilities();
    }
    this.state.seat = c.seat; if (!n) return;
    m.stability(); this.watch(n * H); this.publish();
  }
  /** Rollover detection, and a safe place to return to. */
  private watch(dt: number): void {
    const m = this.machine, up = m.R[4];
    if (up < 0.5) { this.down += dt; if (!this.rolled && (this.down > 0.7 || up < 0.2)) { this.rolled = true; this.bus.emit('rollover', {}); } } else { this.down = 0; if (up > 0.85) this.rolled = false; }
    if (up > 0.95 && this.time - this.safe.t > 1) { this.safe.t = this.time; this.safe.p.set(m.p); this.safe.yaw = Math.atan2(m.R[2], m.R[8]); }
  }
  /** Teeth against buried services. */
  private utilities(): void {
    for (const u of this.utils) for (const k of [this.machine.rear, this.machine.front]) {
      const [hx, r] = PROPS[u.def.kind].half, c = k.c, dx0 = c[0] - u.pos.x, dz0 = c[2] - u.pos.z; if (dx0 * dx0 + dz0 * dz0 > 20) continue;
      const yaw = u.def.yaw ?? 0, ax = Math.cos(yaw), az = -Math.sin(yaw); let best = 9, bx = 0, by = 0, bz = 0;
      for (let i = 0; i <= 8; i++) { const o = (i / 8 - 0.5) * k.w, x = c[0] + k.sw[0] * o, y = c[1] + k.sw[1] * o, z = c[2] + k.sw[2] * o, dx = x - u.pos.x, dz = z - u.pos.z, s = Math.max(-hx, Math.min(hx, dx * ax + dz * az)), d = Math.hypot(dx - s * ax, y - u.pos.y - r, dz - s * az); if (d < best) { best = d; bx = x; by = y; bz = z; } }
      if (best < r + 0.045) { const last = this.struck.get(u.def.id) ?? -9; if (this.time - last > 1.5) this.bus.emit('utilityStrike', { propId: u.def.id, kind: u.def.kind, pos: { x: bx, y: by, z: bz } }); this.struck.set(u.def.id, this.time); }
    }
  }
  private publish(): void {
    const s = this.state, m = this.machine, R = m.R, j = m.jq;
    s.pos.x = m.p[0]; s.pos.y = m.p[1]; s.pos.z = m.p[2]; s.quat.x = m.q[0]; s.quat.y = m.q[1]; s.quat.z = m.q[2]; s.quat.w = m.q[3]; s.vel.x = m.nu[0]; s.vel.y = m.nu[1]; s.vel.z = m.nu[2];
    s.speed = m.nu[0] * R[2] + m.nu[1] * R[5] + m.nu[2] * R[8];
    for (let w = 0; w < 4; w++) {
      const o = s.wheels[w], x = m.hub[w * 3] - m.p[0], y = m.hub[w * 3 + 1] - m.p[1], z = m.hub[w * 3 + 2] - m.p[2], a = w < 2 ? j[1] : 0, sd = (w % 2 ? -1 : 1) * SPEC.halfTrack; void x; void y; void z;
      o.pos.x = Math.cos(a) * sd; o.pos.y = (w < 2 ? SPEC.front.radius : SPEC.rear.radius) + Math.sin(a) * sd; o.pos.z = w < 2 ? SPEC.front.z : SPEC.rear.z;
      o.steer = m.steerA[w]; o.spin = m.spin[w]; o.load = m.load[w]; o.slip = m.slipK[w]; o.sink = m.sink[w]; o.contact = !!m.wcon[w]; o.surface = SOILS[m.wsoil[w]];
    }
    s.loaderArm = j[2]; s.loaderBucket = j[3]; s.swing = j[4]; s.boom = j[5]; s.dipper = j[6]; s.bucket = j[7]; s.stabL = Math.max(0, Math.min(1, j[8] / ST_TRAVEL)); s.stabR = Math.max(0, Math.min(1, j[9] / ST_TRAVEL));
    s.rpm = m.we * 30 / Math.PI; s.engineLoad = m.engineLoad; s.engineOn = m.engineOn; const g = m.dir * m.gear; if (g !== s.gear) { s.gear = g; this.bus.emit('gear', { gear: g }); }
    s.hyd.pressure = m.hydP; s.hyd.flow = m.hydQ; s.hyd.relief = m.relief; for (let i = 0; i < CYL.length; i++) s.hyd.rates[CYL[i].name as keyof Rates] = m.rates[i];
    this.blows.rate = this.hammer.rate; this.blows.bite = this.hammer.bite; s.digForce = m.digForce; s.tilt.pitch = Math.asin(Math.max(-1, Math.min(1, R[5]))); s.tilt.roll = Math.asin(Math.max(-1, Math.min(1, R[3]))); s.tipRisk = m.tipRisk;
  }
  /** Bank-equivalent soil volume everywhere: ground, buckets, air and trucks. Constant unless trucks are emptied; soil from broken boulders is left out. */
  soilTotal(): number { let v = this.spoil.front.volume + this.spoil.rear.volume + this.spoil.airVolume(); for (const t of this.world.trucks) v += t.loadVolume; return this.terrain.bankVolume() + v / 1.25 - this.world.rubble; }
}
export async function createSim(bus: Bus): Promise<Sim> { await RAPIER.init(); return new SimImpl(bus); }
