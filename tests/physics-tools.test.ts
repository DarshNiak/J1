import { beforeAll, describe, expect, it } from 'vitest';
import { createBus } from '../src/bus';
import { PROPS, SOILS, type GameEvents, type PropDef, type SiteDef } from '../src/contracts';
import { createSim } from '../src/physics';
import type { SimImpl } from '../src/physics';
import { SPEC } from '../src/spec';
import { Bot, findBadState } from './bot/bot';
import { backhoeIKNear, toLocal } from './bot/ik';

const D = Math.PI / 180, bus = createBus();
let sim: SimImpl;
beforeAll(async () => { sim = (await createSim(bus)) as SimImpl; });
const site = (o: Partial<SiteDef> = {}): SiteDef => ({ id: 't', name: '', seed: 1, biome: 'farm', hour: 12, weather: 'clear', wetness: 0, layers: [{ soil: 'topsoil', thickness: 0.3 }, { soil: 'clay', thickness: 9 }], ground: [], props: [], spawn: { x: 0, z: 0, yaw: 0 }, markers: [], ...o });
function start(o: Partial<SiteDef> = {}, tools: { rearTool?: 'breaker'; frontTool?: 'forks' } = {}): Bot { sim.setTuning({ rearTool: 'bucket', frontTool: 'bucket', ...tools }); sim.loadSite(site(o)); const b = new Bot(sim); b.c.parkBrake = true; b.wait(1); b.c.parkBrake = false; return b; }
const hard = (soil: 'rock' | 'concrete' | 'asphalt', thickness: number): Partial<SiteDef> => ({ layers: [{ soil, thickness }, { soil: 'clay', thickness: 9 }] });
function blows<T>(f: () => T): { got: GameEvents['hammer'][]; r: T } { const got: GameEvents['hammer'][] = [], off = bus.on('hammer', (e) => got.push({ ...e, pos: { ...e.pos } })); const r = f(); off(); return { got, r }; }
/** Stand the chisel upright on a spot, lean on it and run it. */
function hammer(b: Bot, x: number, z: number, sec: number, o: { push?: number; aux?: number; until?: () => boolean } = {}): void {
  b.c.aux = 0; b.reach({ x, y: sim.terrain.heightAt(x, z) + 0.2, z }, -90 * D); b.c.aux = o.aux ?? 1;
  for (const e = b.time + sec; b.time < e && !o.until?.();) {
    const t = b.tipWorld(), j = backhoeIKNear(toLocal(sim.state, { x, y: t.y - (o.push ?? 0.05), z }), -90 * D), q = b.joints();
    if (j) for (const k of ['swing', 'boom', 'dipper', 'bucket'] as const) b.c[k] = Math.max(-1, Math.min(1, (j[k] - q[k]) * 12 * (k === 'bucket' ? -1 : 1))); b.step();
  }
  b.release(); b.c.aux = 0;
}
const solidAt = (x: number, z: number) => sim.terrain.heightAt(x, z) - sim.terrain.looseAt(x, z);

describe('breaker', () => {
  it.each(['rock', 'concrete', 'asphalt'] as const)('cracks %s into rubble the bucket can dig, soil conserved', (soil) => {
    const b = start(hard(soil, soil === 'rock' ? 9 : soil === 'concrete' ? 0.25 : 0.12), { rearTool: 'breaker' }); b.stabilise(); b.c.rpm = 1; const v0 = sim.soilTotal(), t0 = b.time, deep = soil === 'asphalt' ? 0.14 : 0.3; let n = 0;
    const { got } = blows(() => { for (const x of [-0.25, 0.1, 0.45]) for (const z of [-4.9, -5.25, -5.6]) { hammer(b, x, z, 4, { until: () => b.tipWorld().y < -deep }); n++; } });
    const broke = got.reduce((s, e) => s + e.broke, 0), first = got.findIndex((e) => e.broke > 0), err = Math.abs(sim.soilTotal() - v0), mins = (b.time - t0) / 60;
    console.log(`${soil}: ${got.length} blows, first crack at blow ${first + 1}, ${broke.toFixed(3)} m3 loose in ${mins.toFixed(1)} min, solid down ${(-solidAt(0.1, -5.25)).toFixed(2)} m, error ${err.toExponential(1)}`);
    expect(first).toBeGreaterThan(5); expect(broke).toBeGreaterThan(soil === 'asphalt' ? 0.08 : 0.15); expect(err).toBeLessThan(1e-5); expect(findBadState(sim)).toBeNull();
    expect(sim.terrain.soilAt(0.1, -5.25)).toBe(soil); expect(sim.terrain.looseAt(0.1, -5.25)).toBeGreaterThan(0.1);
    // back to the bucket: rubble comes up
    b.reach({ x: 0.1, y: 1, z: -5.2 }, -90 * D); sim.setTuning({ rearTool: 'bucket' }); b.wait(0.5); let dug = 0; for (const bottom of [-0.05, -0.12]) { dug += Math.max(0, b.dig({ x: 0.1, z: -5.7, bottom, length: 1 }).volume); b.dump({ x: 3.4, z: -4.6, clear: 1 }); }
    console.log(`  bucket then took ${dug.toFixed(3)} m3`); expect(dug).toBeGreaterThan(0.03); expect(Math.abs(sim.soilTotal() - v0)).toBeLessThan(1e-4);
  });
  it('bites only with weight on the point, and barely works in soil', () => {
    const b = start({}, { rearTool: 'breaker' }); b.stabilise(); b.c.rpm = 1; b.reach({ x: 0, y: 0.5, z: -5.2 }, -90 * D);
    const air = blows(() => { b.c.aux = 1; b.wait(1); b.c.aux = 0; }); expect(air.got.length).toBeGreaterThan(5); expect(air.got.every((e) => e.energy === 0 && e.broke === 0)).toBe(true); expect(sim.state.hammer!.bite).toBeLessThan(0.02);
    let bite = 0; const clay = blows(() => hammer(b, 0, -5.2, 5, { until: () => { bite = Math.max(bite, sim.state.hammer!.bite); return false; } })); expect(clay.got.length).toBeGreaterThan(20); expect(clay.got.reduce((s, e) => s + e.broke, 0)).toBe(0); expect(bite).toBeLessThan(0.35); expect(sim.terrain.heightAt(0, -5.2)).toBeGreaterThan(-0.15);
    b.wait(1); expect(sim.state.hammer!.rate).toBe(0);
  });
  it('blow rate follows the oil it gets, and the recoil shakes the arm', () => {
    const b = start(hard('rock', 9), { rearTool: 'breaker' }); b.stabilise(); const rate = (rpm: number) => { b.c.rpm = rpm; hammer(b, 0, -5.2, 2.5); b.c.aux = 1; b.wait(1); const r = sim.state.hammer!.rate; b.c.aux = 0; return r; };
    const slow = rate(0), fast = rate(1); console.log(`blows a second: idle ${slow.toFixed(1)}, full revs ${fast.toFixed(1)}`); expect(slow).toBeGreaterThan(3); expect(slow).toBeLessThan(0.8 * fast); expect(fast).toBeGreaterThan(8);
    const shake = (aux: number) => { hammer(b, 0.3, -5.2, 1, { aux: 0 }); b.c.aux = aux; b.wait(0.3); let s = 0, was = sim.state.hyd.rates.boom; for (let i = 0; i < 60; i++) { b.step(); s += Math.abs(sim.state.hyd.rates.boom - was) * 60 * 3.5 / 60; was = sim.state.hyd.rates.boom; } b.c.aux = 0; return s * 60; }; // m/s2 at the point
    const quiet = shake(0), loud = shake(1); console.log(`shake ${quiet.toFixed(4)} -> ${loud.toFixed(4)}`); expect(loud).toBeGreaterThan(quiet * 3 + 0.2); expect(loud).toBeLessThan(40);
  });
  it.each(['boulder', 'concrete_block'] as const)('breaks up a %s', (kind) => {
    const b = start({ props: [{ id: 'x', kind, x: 0, z: -5.2 }, { id: 'y', kind: 'cone', x: 5, z: 5 }] }, { rearTool: 'breaker' }); b.stabilise(); b.c.rpm = 1; const v0 = sim.soilTotal(), top = PROPS[kind].half[1] * 2; let done = false;
    const { got } = blows(() => { b.reach({ x: 0, y: top + 0.25, z: -5.2 }, -90 * D); b.c.aux = 1; for (const e = b.time + 20; b.time < e && !done;) { const t = b.tipWorld(), j = backhoeIKNear(toLocal(sim.state, { x: sim.props[0].pos.x, y: t.y - 0.05, z: sim.props[0].pos.z }), -90 * D), q = b.joints(); if (j) for (const k of ['swing', 'boom', 'dipper', 'bucket'] as const) b.c[k] = Math.max(-1, Math.min(1, (j[k] - q[k]) * 12 * (k === 'bucket' ? -1 : 1))); b.step(); done = sim.props[0].pos.y < -20; } b.release(); b.c.aux = 0; });
    const broke = got.reduce((s, e) => s + e.broke, 0); console.log(`${kind}: gone ${done} after ${got.length} blows, ${broke.toFixed(2)} m3 of rubble`); expect(done).toBe(true); b.wait(2);
    expect(broke).toBeCloseTo(PROPS[kind].mass / 2400 * 1.25, 2); expect(Math.abs(sim.soilTotal() - v0)).toBeLessThan(1e-4); expect(sim.props.length).toBe(2); expect(sim.props[1].def.id).toBe('y'); expect(sim.terrain.looseAt(0, -5.2)).toBeGreaterThan(0.05); expect(findBadState(sim)).toBeNull();
  });
});

const LOW = Math.asin((0.07 - SPEC.loader.pivot.y) / SPEC.loader.armLength);
/** Forks flat on the ground, drive in, tilt back, lift. */
function lift(b: Bot, z: number): void {
  b.moveLoader(LOW, -LOW); const m = sim.machine, on = () => m.pts.reduce((s, p, i) => s + (p.link === 3 ? m.ptN[i] : 0), 0); if (PROPS[sim.props[0].def.kind].shape === 'cyl') for (let i = 0; i < 180 && on() < 900; i++) { b.c.loaderArm = -0.15; b.step(); } b.c.loaderArm = 0; b.wait(0.2);
  b.driveTo({ x: 0, z, speed: 0.7, timeout: 15 }); b.stop(); b.moveLoader(LOW, -LOW + 6 * D); b.moveLoader(LOW + 12 * D, -LOW - 4 * D); b.wait(0.6);
}
const inForks = () => { const p = sim.props[0].pos, l = toLocal(sim.state, p); return l; };
describe('forks', () => {
  it.each(['pallet', 'bricks', 'pipe', 'log'] as const)('lifts a %s, carries it steadily and drops it when tipped', (kind) => {
    const b = start({ props: [{ id: 'p', kind, x: 0, z: 6 }] }, { frontTool: 'forks' }); expect(sim.state.forks).toEqual({ ids: [], mass: 0 }); lift(b, 3.5);
    expect(sim.state.forks).toEqual({ ids: ['p'], mass: PROPS[kind].mass }); expect(sim.props[0].pos.y).toBeGreaterThan(0.25); const a = inForks(); let vmax = 0;
    for (let t = 0; t < 9 * 60; t++) { Object.assign(b.c, { direction: -1, throttle: t < 300 ? 0.5 : 0, brake: t < 300 ? 0 : 0.5, steer: Math.sin(t / 60) * 0.5 }); b.step(); vmax = Math.max(vmax, Math.abs(sim.state.speed)); }
    const z = inForks(), side = Math.abs(z.x - a.x), out = z.z - a.z; console.log(`${kind}: carried at ${(vmax * 3.6).toFixed(1)} km/h, moved ${side.toFixed(3)} m sideways and ${(-out).toFixed(3)} m back to the rack`); expect(sim.state.forks!.ids).toEqual(['p']); expect(side).toBeLessThan(0.1); expect(out).toBeLessThan(0.1); expect(vmax).toBeGreaterThan(1.2);
    b.c.brake = 1; b.moveLoader(sim.state.loaderArm, -sim.state.loaderArm - 45 * D, { timeout: 4 }); Object.assign(b.c, { direction: -1, brake: 0, throttle: 0.4 }); b.wait(2.5); b.stop(); b.wait(0.5); expect(sim.state.forks!.ids).toEqual([]); expect(findBadState(sim)).toBeNull();
  });
  const KINDS = ['pallet', 'bricks'] as const, SOILS = ['gravel', 'topsoil', 'asphalt'] as const, ground = (soil: 'gravel' | 'topsoil' | 'asphalt') => [{ soil, thickness: soil === 'asphalt' ? 0.12 : 0.3 }, { soil: 'clay' as const, thickness: 9 }];
  /** Loader arm angle that puts level tines with their underside this high. */
  const arm = (h: number) => Math.asin((h + 0.07 - SPEC.loader.pivot.y) / SPEC.loader.armLength);
  /** Hold the wheel straight and drive in blind at 0.7 m/s, as a phone player would, then tilt back and lift. */
  function blind(b: Bot, h: number, stop: number): boolean {
    b.moveLoader(arm(h), -arm(h)); for (const end = b.time + 12; b.time < end && sim.state.pos.z < stop;) { Object.assign(b.c, { direction: 1, steer: 0, throttle: sim.state.speed < 0.7 ? 0.45 : 0, brake: 0 }); b.step(); }
    b.stop(); b.moveLoader(arm(h), -arm(h) + 6 * D); b.moveLoader(arm(h) + 13 * D, -arm(h) - 5 * D); b.wait(0.8);
    const q = sim.props[0].quat; return sim.state.forks!.ids.length === 1 && sim.props[0].pos.y > 0.2 && 1 - 2 * (q.x * q.x + q.z * q.z) > 0.97;
  }
  it.each(KINDS.flatMap((k) => SOILS.map((g) => [k, g] as const)))('forgives a rough approach to %s on %s', (kind, soil) => {
    const miss: string[] = []; for (const [x, h, yaw] of [[0.25, 0.02, 0], [-0.25, 0.02, 0], [0, 0.12, 0], [0, 0.02, 10], [0, 0.02, -10], [0.15, 0.08, 6], [-0.15, 0.08, 6], [0.2, 0.04, -6], [-0.2, 0.04, -6]]) {
      const b = start({ layers: ground(soil), props: [{ id: 'p', kind, x, z: 6, yaw: yaw * D }] }, { frontTool: 'forks' }); if (!blind(b, h, 3.45)) miss.push(`${x} m aside, tines ${h} m up, ${yaw} deg`);
    } expect(miss).toEqual([]); expect(findBadState(sim)).toBeNull();
  });
  it.each(KINDS.flatMap((k) => SOILS.map((g) => [k, g] as const)))('a tipped load can be pushed upright and picked up: %s on %s', (kind, soil) => {
    const b = start({ layers: ground(soil), props: [{ id: 'p', kind, x: 0, z: 6 }] }, { frontTool: 'forks' }), up = () => { const q = sim.props[0].quat; return 1 - 2 * (q.x * q.x + q.z * q.z); }, rb = sim.world.list[0].rb;
    rb.setTranslation({ x: 0, y: 0.55, z: 6.4 }, true); rb.setRotation({ x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }, true); b.wait(1.5); expect(Math.abs(up())).toBeLessThan(0.1); // on its side, top towards the machine
    b.moveLoader(arm(0.6), -arm(0.6)); for (let i = 0; i < 480 && up() < 0.98; i++) { Object.assign(b.c, { direction: 1, throttle: sim.state.speed < 0.7 ? 0.45 : 0 }); b.step(); } b.stop(); b.wait(1); expect(up()).toBeGreaterThan(0.97);
    b.driveTo({ x: 0, z: sim.props[0].pos.z - 4.3, reverse: true, speed: 0.8, timeout: 10 }); expect(blind(b, 0.02, sim.props[0].pos.z - 2.55)).toBe(true);
  });
  it('sets a pallet down where it is wanted and backs out', () => {
    const b = start({ props: [{ id: 'p', kind: 'pallet', x: 0, z: 6 }] }, { frontTool: 'forks' }); lift(b, 3.5); b.driveTo({ x: 0, z: 0, reverse: true, speed: 1, timeout: 15 }); b.stop(); b.moveLoader(LOW, -LOW); b.wait(0.5); const p = { ...sim.props[0].pos };
    b.driveTo({ x: 0, z: -3, reverse: true, speed: 0.8, timeout: 15 }); expect(Math.hypot(sim.props[0].pos.x - p.x, sim.props[0].pos.z - p.z)).toBeLessThan(0.1); expect(sim.props[0].pos.y).toBeLessThan(0.05); expect(sim.state.forks!.mass).toBe(0);
  });
  it('a load that is too heavy takes the weight off the back wheels', () => {
    const was = PROPS.bricks.mass, rear = () => sim.state.wheels[2].load + sim.state.wheels[3].load; const out: string[] = []; try {
      for (const m of [900, 3000, 6500]) { PROPS.bricks.mass = m; const b = start({ props: [{ id: 'p', kind: 'bricks', x: 0, z: 6 }] }, { frontTool: 'forks' }); const r0 = rear(); lift(b, 3.5); let low = 9e9, air = 0; for (let i = 0; i < 120; i++) { b.c.loaderArm = 0.6; b.step(); low = Math.min(low, rear()); air = Math.max(air, sim.state.tilt.pitch / D * -1); } out.push(`${m} kg: rear axle ${(r0 / 9.81).toFixed(0)} -> ${(low / 9.81).toFixed(0)} kg, nose down ${air.toFixed(1)} deg`); if (m === 900) expect(low).toBeGreaterThan(0.4 * r0); if (m === 6500) { expect(low).toBeLessThan(0.05 * r0); } expect(findBadState(sim)).toBeNull(); }
    } finally { PROPS.bricks.mass = was; console.log(out.join('; ')); }
  });
});

describe('changing tools on site', () => {
  it('tips what the buckets hold onto the ground and loses nothing', () => {
    const b = start({ ground: [{ type: 'pile', shape: { type: 'circle', x: 0, z: 6, r: 2.6 }, height: 1.5, soil: 'gravel' }] }); const v0 = sim.soilTotal(); b.scoop({ x: 0, z: 6, push: 1.2 }); const had = sim.spoil.front.volume; expect(had).toBeGreaterThan(0.5);
    sim.setTuning({ enginePower: 1 }); expect(sim.spoil.front.volume).toBe(had); // nothing swapped, nothing tipped
    sim.setTuning({ frontTool: 'forks' }); expect(sim.state.front.volume).toBe(0); expect(sim.state.forks).toBeDefined(); b.wait(2); expect(Math.abs(sim.soilTotal() - v0)).toBeLessThan(1e-4);
    sim.setTuning({ rearTool: 'breaker' }); expect(sim.state.hammer).toEqual({ rate: 0, bite: 0 }); sim.setTuning({ rearTool: 'bucket', frontTool: 'bucket' }); expect(sim.state.hammer).toBeUndefined(); expect(sim.state.forks).toBeUndefined(); b.wait(1); expect(Math.abs(sim.soilTotal() - v0)).toBeLessThan(1e-4); expect(findBadState(sim)).toBeNull();
  });
  it('stays calm when something already stands where the new tool goes', () => {
    const P: PropDef[] = [{ id: 'a', kind: 'bricks', x: 0, z: 3.4 }, { id: 'b', kind: 'boulder', x: 0, z: -5 }, { id: 'c', kind: 'pipe', x: 0.3, z: 3.9 }]; let peak = 0, fly = 0;
    for (const arm of [LOW, LOW + 10 * D]) { const b = start({ props: P }); b.moveLoader(arm, -arm, { timeout: 5 }); b.stabilise(); b.reach({ x: 0, y: 0.5, z: -5 }, -90 * D, { timeout: 5 });
      for (const t of [{ frontTool: 'forks', rearTool: 'breaker' }, { frontTool: 'bucket', rearTool: 'bucket' }, { frontTool: 'forks', rearTool: 'breaker' }] as const) { sim.setTuning(t); for (let i = 0; i < 90; i++) { b.step(); peak = Math.max(peak, Math.hypot(...sim.machine.nu.slice(0, 3))); for (const p of sim.props) fly = Math.max(fly, p.pos.y); } } expect(findBadState(sim)).toBeNull(); }
    console.log(`swap overlapping props: machine ${peak.toFixed(2)} m/s, highest prop ${fly.toFixed(2)} m`); expect(peak).toBeLessThan(1); expect(fly).toBeLessThan(1.6);
  });
});

describe('fixes from the milestone 2 test report', () => {
  const lean = (rearTool: 'breaker' | 'bucket', soil: 'rock' | 'concrete', z: number, legs: boolean) => {
    const b = start({ layers: [{ soil, thickness: soil === 'rock' ? 9 : 0.14 }, { soil: 'clay', thickness: 9 }] }); sim.setTuning({ rearTool }); if (legs) b.stabilise(); b.c.rpm = 1; b.reach({ x: 0, y: 0.25, z }, -90 * D);
    let tilt = 0; b.c.aux = 1; for (let i = 0; i < 600; i++) { b.c.boom = -1; b.step(); tilt = Math.max(tilt, Math.abs(sim.state.tilt.pitch) / D); } b.c.aux = 0; expect(findBadState(sim)).toBeNull(); return tilt;
  };
  it('leaning hard on the breaker lifts the back a little and stops there, a bucket still lifts all the way', () => {
    const out: number[] = []; for (const soil of ['rock', 'concrete'] as const) for (const z of [-4.3, -5.2]) for (const legs of [true, false]) out.push(lean('breaker', soil, z, legs));
    const bucket = lean('bucket', 'rock', -4.3, true); console.log(`lean on the breaker: ${out.map((v) => v.toFixed(1)).join(' ')} deg; bucket ${bucket.toFixed(1)}`);
    expect(Math.max(...out)).toBeLessThan(12); expect(Math.min(...out)).toBeGreaterThan(3); expect(bucket).toBeGreaterThan(20);
  });
  it.each(['house', 'container', 'shed', 'truck', 'wall', 'fence'] as const)('a %s stops the tines at any height', (kind) => {
    for (const h of [0, 0.1, 0.3]) { const b = start({ props: [{ id: 'w', kind, x: 0, z: 12 }] }, { frontTool: 'forks' }), a = Math.asin((h + 0.07 - SPEC.loader.pivot.y) / SPEC.loader.armLength); b.moveLoader(a, -a); let far = -99; for (let i = 0; i < 840; i++) { Object.assign(b.c, { direction: 1, throttle: sim.state.speed < 1 ? 0.5 : 0 }); b.step(); far = Math.max(far, sim.machine.front.c[2]); } expect(far - (12 - PROPS[kind].half[2]), `${h} m up`).toBeLessThan(0.06); expect(far - (12 - PROPS[kind].half[2])).toBeGreaterThan(-0.1); }
  });
  it('weighs everything stacked on the forks', () => {
    for (const st of [['pallet', 'bricks'], ['pallet', 'pallet', 'bricks']] as const) { let y = 0; const props: PropDef[] = st.map((kind, i) => { const o = { id: 's' + i, kind, x: 0, z: 6, y: y + 0.01 }; y += PROPS[kind].half[1] * 2 + 0.005; return o; }); props.push({ id: 'near', kind: 'cone', x: 1.6, z: 6 }); const b = start({ props }, { frontTool: 'forks' }); lift(b, 3.45); expect(sim.state.forks!.ids).toEqual(st.map((_, i) => 's' + i)); expect(sim.state.forks!.mass).toBe(st.reduce((m, k) => m + PROPS[k].mass, 0)); }
  });
  it('a rock wall ahead of the teeth does not hold the bucket down when the boom lifts', () => {
    const t = sim.terrain, out: number[] = []; for (const [near, z, deep] of [[-4.6, -4.85, 0.4], [-4.6, -4.85, 0.5], [-4.85, -5.1, 0.4], [-4.85, -5.1, 0.5]]) { // curled up against the unbroken edge of a rock slab over clay
      const b = start({ layers: [{ soil: 'clay', thickness: 9 }], ground: [{ type: 'paint', shape: { type: 'rect', x: 0, z: -5.2, hx: 1, hz: 0.75 }, soil: 'rock', thickness: 0.28 }] }); b.stabilise(); b.c.rpm = 1; for (let x = -0.9; x <= 0.9; x += 0.125) for (let v = -5.95; v <= near; v += 0.125) t.shatter(t.idx(x, v), 0.28);
      for (const bottom of [-0.2, -0.35, -0.5]) for (let k = 0; k < 2; k++) { b.dig({ x: 0, z: -5.9, bottom, length: 5.9 + near }); sim.spoil.emptyBuckets(2); }
      b.reach({ x: 0, y: 0.5, z }, -90 * D); b.reach({ x: 0, y: -deep, z }, -95 * D, { timeout: 4 }); for (let i = 0; i < 180 && b.tipWorld().y < -0.2; i++) { b.c.bucket = 1; b.step(); } b.release(); b.wait(0.3);
      const y = b.tipWorld().y; for (let i = 0; i < 300; i++) { b.c.boom = 1; b.step(); } out.push(b.tipWorld().y - y);
    } console.log(`curled against rock, boom raised it ${out.map((v) => v.toFixed(2)).join(' ')} m`); expect(Math.min(...out)).toBeGreaterThan(0.8);
  });
  it('tamped rubble stays rubble, and loose soil still packs', () => {
    start(hard('rock', 9)); const t = sim.terrain, v = t.idx(0, -6); t.shatter(v, 0.3); const top = t.height[v] - t.loose[v], v0 = sim.soilTotal(); expect(t.loose[v]).toBeGreaterThan(0.2);
    for (let i = 0; i < 40; i++) t.press(v, t.loose[v] * 0.3);
    expect(t.height[v] - t.loose[v]).toBeLessThan(top + 0.001); expect(t.loose[v]).toBeGreaterThan(0.2); expect(Math.abs(sim.soilTotal() - v0)).toBeLessThan(1e-5);
    start({ ground: [{ type: 'pile', shape: { type: 'circle', x: 0, z: -6, r: 2 }, height: 0.5, soil: 'topsoil' }] }); const w = t.idx(0, -6), l = t.loose[w]; expect(l).toBeGreaterThan(0.2); t.press(w, l * 0.5); expect(t.loose[w]).toBeCloseTo(l * 0.5, 4);
  });
  it('a thin plate of rock over clay cracks right through, volume kept', () => {
    start({ layers: [{ soil: 'rock', thickness: 0.28 }, { soil: 'clay', thickness: 9 }] }); const t = sim.terrain, v = t.idx(0, -5), v0 = sim.soilTotal(); t.shatter(v, 0.18); expect(SOILS[t.kindAt(v, t.height[v] - t.loose[v] - 0.005)]).toBe('clay'); expect(Math.abs(sim.soilTotal() - v0)).toBeLessThan(1e-6);
  });
});
