/** Kinematic stand-in for Sim: joints move at a fixed rate, the machine is a bicycle on flat ground, soil is a counter.
 *  It exists only to check the bot's signs and sequencing. It proves nothing about the real physics. */
import { SPEC, TRANSPORT, backhoeFK, loaderFK, type V3 } from '../../src/spec';
import { PROPS, TRUCK_BED, type Controls, type MachineState, type Payload, type PropDef, type PropState, type Sim, type Terrain } from '../../src/contracts';
import { DEG, clamp, toLocal, toWorld, yawQuat } from './ik';

const load = (): Payload => ({ volume: 0, mass: 0, soil: 'clay', fill: 0 });
const lim = (v: number, r: { min: number; max: number }) => clamp(v, r.min, r.max);

export function createFakeSim(o: { props?: PropDef[]; x?: number; z?: number; yaw?: number } = {}): Sim {
  let yaw = o.yaw ?? 0;
  const T = TRANSPORT, state: MachineState = {
    pos: { x: o.x ?? 0, y: 0, z: o.z ?? 0 }, quat: yawQuat(yaw), vel: { x: 0, y: 0, z: 0 }, speed: 0,
    wheels: [0, 1, 2, 3].map((i) => ({
      pos: { x: i % 2 ? -SPEC.halfTrack : SPEC.halfTrack, y: 0.6, z: i < 2 ? SPEC.front.z : SPEC.rear.z },
      steer: 0, spin: 0, load: (SPEC.mass * 9.81) / 4, slip: 0, sink: 0, contact: true, surface: 'topsoil' as const,
    })),
    loaderArm: T.loaderArm, loaderBucket: T.loaderBucket, swing: T.swing, boom: T.boom, dipper: T.dipper, bucket: T.bucket,
    stabL: 0, stabR: 0, rpm: 850, engineLoad: 0, engineOn: true, gear: 0,
    hyd: { pressure: 0, flow: 0, relief: false, rates: { loaderArm: 0, loaderBucket: 0, swing: 0, boom: 0, dipper: 0, bucket: 0, stabL: 0, stabR: 0 } },
    front: load(), rear: load(), digForce: 0, tilt: { pitch: 0, roll: 0 }, tipRisk: 0, seat: 'drive',
  };
  const props: PropState[] = (o.props ?? []).map((def) => ({
    def, pos: { x: def.x, y: def.y ?? 0, z: def.z }, quat: yawQuat(def.yaw ?? 0), loadVolume: 0, loadMass: 0,
  }));
  const none = new Float32Array(4);
  const terrain: Terrain = {
    n: 2, cell: 80, half: 40, height: none, original: none, loose: none, wet: none, compact: none,
    heightAt: () => 0, normalAt: () => ({ x: 0, y: 1, z: 0 }), soilAt: () => 'clay', soilIndexAt: () => 'clay', drainDirty: () => [],
  };
  const inBed = (w: V3) => props.find((p) => {
    if (p.def.kind !== 'truck') return false;
    const l = toLocal(p, w);
    return l.x >= TRUCK_BED.x[0] && l.x <= TRUCK_BED.x[1] && l.z > TRUCK_BED.z[0] && l.z < TRUCK_BED.z[1] && l.y > TRUCK_BED.floor;
  });
  /** Bucket parts must not pass through a truck's sides or floor; the bed itself is hollow. */
  const hitsTruck = (w: V3) => props.some((p) => {
    const l = toLocal(p, w), h = PROPS[p.def.kind].half;
    return p.def.kind === 'truck' && Math.abs(l.x) < h[0] && Math.abs(l.z) < h[2] && l.y < TRUCK_BED.rim - 0.01 && !inBed(w);
  });
  const empty = (b: Payload, at: V3) => { const t = inBed(at); if (t) t.loadVolume += b.volume; b.volume = 0; };
  return {
    state, terrain, props, clods: { count: 0, max: 0, pos: none, radius: none, soil: new Uint8Array(1) },
    loadSite() {}, setTuning() {}, recover() {},
    step(dt: number, c: Controls) {
      const s = state, B = SPEC.backhoe, L = SPEC.loader;
      s.seat = c.seat;
      if (c.seat === 'dig') {
        s.swing = lim(s.swing + c.swing * 0.7 * dt, B.swing); s.boom = lim(s.boom + c.boom * 0.5 * dt, B.boom);
        s.dipper = lim(s.dipper + c.dipper * 0.7 * dt, B.dipper); s.bucket = lim(s.bucket - c.bucket * 1.3 * dt, B.bucket);
        s.stabL = clamp(s.stabL + c.stabL * 0.4 * dt, 0, 1); s.stabR = clamp(s.stabR + c.stabR * 0.4 * dt, 0, 1);
      } else {
        s.loaderArm = lim(s.loaderArm + c.loaderArm * 0.4 * dt, L.arm); s.loaderBucket = lim(s.loaderBucket + c.loaderBucket * 0.9 * dt, L.bucket);
      }
      const drive = c.seat === 'drive' && !c.parkBrake ? c.direction * c.throttle * 3 : 0;
      s.speed += clamp(drive - s.speed * 0.5, -3, 3) * dt;
      s.speed -= clamp(s.speed, -5 * dt, 5 * dt) * Math.max(c.brake, c.parkBrake ? 1 : 0);
      yaw += (s.speed * Math.tan(c.steer * SPEC.front.maxSteer) * dt) / (SPEC.front.z - SPEC.rear.z);
      s.pos.x += Math.sin(yaw) * s.speed * dt; s.pos.z += Math.cos(yaw) * s.speed * dt;
      Object.assign(s.quat, yawQuat(yaw));
      const k = backhoeFK(s), tip = toWorld(s, k.tip), a = s.boom + s.dipper + s.bucket;
      if (tip.y < -0.05) s.rear.volume = B.capacity;
      else if (s.rear.volume > 0 && Math.abs(a + Math.PI) > 75 * DEG) empty(s.rear, toWorld(s, { x: (k.wrist.x + k.tip.x) / 2, y: k.tip.y, z: (k.wrist.z + k.tip.z) / 2 }));
      if (hitsTruck(tip) || hitsTruck(toWorld(s, k.wrist))) throw new Error('backhoe bucket went through the truck');
      const l = loaderFK(s.loaderArm, s.loaderBucket), lip = toWorld(s, l.lip), f = s.loaderArm + s.loaderBucket;
      if (lip.y < 0.15 && lip.z > 9 && Math.abs(lip.x) < 2) s.front.volume = L.capacity; // a heap beyond z = 9
      else if (s.front.volume > 0 && f < -20 * DEG) empty(s.front, lip);
      if (hitsTruck(lip)) throw new Error('loader lip went through the truck');
    },
  };
}
