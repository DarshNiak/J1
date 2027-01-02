/** Stand-ins for the career tests and the UI harness: a static machine on a heightfield that tests edit directly. */
import type { Bus, GroundFeature, MachineState, Payload, Sim, SiteDef, Terrain } from '../src/contracts';
import { SPEC, TRANSPORT as T } from '../src/spec';
import { inShape, markerOf } from '../src/career/types';

const load = (): Payload => ({ volume: 0, mass: 0, soil: 'clay', fill: 0 });
export function machine(): MachineState {
  return {
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, vel: { x: 0, y: 0, z: 0 }, speed: 0,
    wheels: [0, 1, 2, 3].map((i) => ({ pos: { x: i % 2 ? -SPEC.halfTrack : SPEC.halfTrack, y: 0.6, z: i < 2 ? 1.085 : -1.085 }, steer: 0, spin: 0, load: 19000, slip: 0, sink: 0, contact: true, surface: 'topsoil' })),
    loaderArm: T.loaderArm, loaderBucket: T.loaderBucket, swing: T.swing, boom: T.boom, dipper: T.dipper, bucket: T.bucket, stabL: 0, stabR: 0,
    rpm: 850, engineLoad: 0.1, engineOn: true, gear: 0, hyd: { pressure: 0, flow: 0, relief: false, rates: { loaderArm: 0, loaderBucket: 0, swing: 0, boom: 0, dipper: 0, bucket: 0, stabL: 0, stabR: 0 } },
    front: load(), rear: load(), digForce: 0, tilt: { pitch: 0, roll: 0 }, tipRisk: 0, seat: 'drive',
  };
}
function raise(f: GroundFeature, x: number, z: number): number {
  if (f.type === 'slope') return (x * f.dirX + z * f.dirZ) * f.grade;
  if (f.type === 'hole') return inShape(f.shape, x, z) ? -f.depth : 0;
  if (f.type === 'plateau') return inShape(f.shape, x, z) ? f.height : 0;
  if (f.type === 'pile' && f.shape.type === 'circle') return Math.max(0, 1 - Math.hypot(x - f.shape.x, z - f.shape.z) / f.shape.r) * f.height;
  return 0;
}
export interface FakeSim extends Sim { /** set ground inside a marker relative to the original */ dig(marker: string, depth: number, grow?: number): void; tuned: unknown[]; recovered: number }
export function fakeSim(): FakeSim {
  const n = 321, cell = 0.25, half = 40, mk = () => new Float32Array(n * n);
  let site: SiteDef | null = null;
  const t: Terrain = {
    n, cell, half, height: mk(), original: mk(), loose: mk(), wet: mk(), compact: mk(),
    heightAt(x, z) {
      const fx = Math.min(n - 1.001, Math.max(0, (x + half) / cell)), fz = Math.min(n - 1.001, Math.max(0, (z + half) / cell)), i = fx | 0, k = fz | 0, u = fx - i, v = fz - k, a = k * n + i, h = t.height;
      return (h[a] * (1 - u) + h[a + 1] * u) * (1 - v) + (h[a + n] * (1 - u) + h[a + n + 1] * u) * v;
    },
    normalAt: () => ({ x: 0, y: 1, z: 0 }), soilAt: () => 'clay', soilIndexAt: () => 'clay', drainDirty: () => [],
  };
  const sim: FakeSim = {
    state: machine(), terrain: t, props: [], tuned: [], recovered: 0,
    clods: { count: 0, max: 0, pos: new Float32Array(3), radius: new Float32Array(1), soil: new Uint8Array(1) },
    loadSite(s) {
      site = s; Object.assign(sim.state, machine());
      sim.state.pos.x = s.spawn.x; sim.state.pos.z = s.spawn.z; sim.state.quat = { x: 0, y: Math.sin(s.spawn.yaw / 2), z: 0, w: Math.cos(s.spawn.yaw / 2) };
      for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) t.original[k * n + i] = s.ground.reduce((a, f) => a + raise(f, i * cell - half, k * cell - half), 0);
      t.height.set(t.original);
      sim.props.length = 0;
      for (const def of s.props) sim.props.push({ def, pos: { x: def.x, y: def.y ?? t.heightAt(def.x, def.z), z: def.z }, quat: { x: 0, y: 0, z: 0, w: 1 }, loadVolume: 0, loadMass: 0 });
    },
    setTuning(q) { sim.tuned.push(q); }, step() {}, recover() { sim.recovered++; },
    dig(marker, depth, grow = 0.3) {
      const s = markerOf(site!, marker).shape;
      for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) if (inShape(s, i * cell - half, k * cell - half, grow)) t.height[k * n + i] = t.original[k * n + i] - depth;
    },
  } as FakeSim;
  return sim;
}
export function recordBus(make: () => Bus) { const bus = make(), log: string[] = []; const emit = bus.emit; bus.emit = (k, e) => { log.push(k); emit(k, e); }; return { bus, log }; }
