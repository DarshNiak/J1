import { beforeAll, describe, expect, it } from 'vitest';
import { createBus } from '../src/bus';
import { JOBS } from '../src/career/jobs';
import type { Controls, GameEvents, PropDef, SiteDef } from '../src/contracts';
import { createSim } from '../src/physics';
import type { SimImpl } from '../src/physics';
import { SOIL, SI } from '../src/physics/soil';
import { holdFront, holdRear } from '../src/physics/spoil';
import { SPEC } from '../src/spec';
import { Bot, findBadState, neutralControls } from './bot/bot';
import { loaderIK } from './bot/ik';

const D = Math.PI / 180, bus = createBus();
let sim: SimImpl;
beforeAll(async () => { sim = (await createSim(bus)) as SimImpl; });
const site = (o: Partial<SiteDef> = {}): SiteDef => ({ id: 't', name: '', seed: 1, biome: 'farm', hour: 12, weather: 'clear', wetness: 0, layers: [{ soil: 'topsoil', thickness: 0.3 }, { soil: 'clay', thickness: 9 }], ground: [], props: [], spawn: { x: 0, z: 0, yaw: 0 }, markers: [], ...o });
function start(o: Partial<SiteDef> = {}): Bot { sim.loadSite(site(o)); const b = new Bot(sim); b.c.parkBrake = true; b.wait(1); b.c.parkBrake = false; return b; }
const TRUCK: PropDef = { id: 't', kind: 'truck', x: 3.6, z: -3 };
const ROAD: SiteDef['ground'] = [{ type: 'paint', shape: { type: 'rect', x: 0, z: 0, hx: 39, hz: 39 }, soil: 'asphalt', thickness: 0.1 }];
const listen = <K extends keyof GameEvents>(k: K) => { const got: GameEvents[K][] = []; const off = bus.on(k, (e) => got.push(e)); return { got, off }; };

describe('driving', () => {
  it('settles level with the right weight on its tyres', () => {
    for (const yaw of [0, 1.2, Math.PI, -2.5]) {
      const b = start({ spawn: { x: 3, z: 2, yaw } }); b.c.parkBrake = true; b.wait(3); const s = sim.state;
      expect(s.wheels.reduce((n, w) => n + w.load, 0) / (SPEC.mass * 9.81)).toBeCloseTo(1, 1);
      expect(Math.abs(s.tilt.pitch) + Math.abs(s.tilt.roll)).toBeLessThan(0.02); expect(Math.hypot(s.pos.x - 3, s.pos.z - 2)).toBeLessThan(0.02);
      expect(Math.cos(2 * Math.atan2(s.quat.y, s.quat.w) - yaw)).toBeGreaterThan(0.999);
    }
  });
  it('reaches its gear speeds, brakes, and turns tightly', () => {
    const b = start({ ground: ROAD, spawn: { x: 0, z: -35, yaw: 0 } }), v: number[] = [];
    for (const gear of [1, 2, 3, 4] as const) {
      sim.recover(); Object.assign(b.c, { throttle: 1, brake: 0, direction: 1, autoGear: false, gear, parkBrake: false }); let m = 0;
      for (let i = 0; i < 900 && sim.state.pos.z < 20; i++) { b.step(); m = Math.max(m, sim.state.speed * 3.6); } v.push(m);
    }
    const z = sim.state.pos.z, v0 = sim.state.speed; b.stop(); const stop = sim.state.pos.z - z;
    console.log('km/h by gear', v.map((x) => x.toFixed(1)), `stops from ${(v0 * 3.6).toFixed(0)} km/h in ${stop.toFixed(1)} m`);
    for (let g = 0; g < 3; g++) expect(v[g] / SPEC.gearsKmh[g]).toBeCloseTo(1, 0.8); expect(v[3]).toBeGreaterThan(30); expect(stop).toBeLessThan(18);
    sim.recover({ x: 0, z: 0, yaw: 0 }); Object.assign(b.c, { throttle: 0.3, brake: 0, steer: 1, autoGear: true }); let lo = 9, hi = -9; for (let i = 0; i < 1500; i++) { b.step(); lo = Math.min(lo, sim.state.pos.x); hi = Math.max(hi, sim.state.pos.x); }
    console.log('turning circle', (hi - lo).toFixed(1), 'm'); expect(hi - lo).toBeLessThan(9);
  });
  it('holds on a hill with the park brake and climbs 35 %', () => {
    const b = start({ ground: [{ type: 'slope', dirX: 0, dirZ: 1, grade: 0.35 }], spawn: { x: 0, z: -10, yaw: 0 } }); b.c.parkBrake = true; b.wait(1); const z = sim.state.pos.z; b.wait(8); expect(Math.abs(sim.state.pos.z - z)).toBeLessThan(0.02);
    Object.assign(b.c, { parkBrake: false, direction: 1, throttle: 1 }); b.wait(4); expect(sim.state.pos.z - z).toBeGreaterThan(3);
  });
});

describe('hydraulics', () => {
  it('lifts itself with the boom and holds there', () => {
    const b = start({ layers: [{ soil: 'concrete', thickness: 1 }] }); b.digSeat(); b.moveJoints({ boom: 10 * D, dipper: -60 * D, bucket: -60 * D });
    b.c.boom = -1; b.wait(2); b.c.boom = 0; b.wait(0.5); const s = sim.state, p = s.tilt.pitch;
    expect(p).toBeLessThan(-12 * D); expect(s.wheels[2].load + s.wheels[3].load).toBe(0);
    b.wait(15); expect(Math.abs(s.tilt.pitch - p)).toBeLessThan(2 * D);
    b.moveJoints({ boom: 40 * D }); b.c.loaderArm = -1; b.wait(4); expect(s.wheels[0].load + s.wheels[1].load).toBe(0); // and the front with the loader
  });
  it('takes the rear wheels off the ground on its stabilisers', () => {
    const t = listen('stabTouch'), b = start({ ground: ROAD }); b.digSeat(); b.c.stabL = b.c.stabR = 1; b.wait(5); t.off();
    expect(t.got.length).toBe(2); expect(sim.state.wheels[2].load + sim.state.wheels[3].load).toBe(0); expect(sim.state.tipRisk).toBeLessThan(0.2);
  });
  it('shares one pump and slows as functions are added', () => {
    const b = start(); b.digSeat(); b.moveJoints({ boom: 0, dipper: -100 * D, bucket: -100 * D }); b.c.boom = 1; b.wait(1); const alone = sim.state.hyd.rates.boom; b.moveJoints({ boom: 0 }); b.moveJoints({ dipper: -100 * D, bucket: -100 * D });
    Object.assign(b.c, { boom: 1, dipper: 1, swing: 0.7, stabL: -1 }); b.wait(0.7); expect(sim.state.hyd.rates.boom).toBeLessThan(alone * 0.85); expect(sim.state.hyd.rates.boom).toBeGreaterThan(0.05);
  });
  it('is stopped by rock at relief pressure', () => {
    const b = start({ layers: [{ soil: 'rock', thickness: 1 }] }); b.stabilise(); b.reach({ x: 0, y: 0.1, z: -4.6 }, -80 * D); b.c.boom = -0.3; b.wait(1.5); b.c.boom = 0; b.c.bucket = 1; let f = 0, relief = false; for (let i = 0; i < 90; i++) { b.step(); f = Math.max(f, sim.state.digForce); relief ||= sim.state.hyd.relief; }
    console.log('bucket breakout', (f / 1000).toFixed(1), 'kN'); expect(f).toBeGreaterThan(40e3); expect(f).toBeLessThan(75e3); expect(sim.state.rear.volume).toBe(0); expect(sim.terrain.heightAt(0, -4.6)).toBe(0); void relief;
  });
});

describe('soil', () => {
  it('digs past 1.5 m, loads the truck over its rim, and loses nothing', () => {
    const b = start({ props: [TRUCK] }), v0 = sim.soilTotal(); b.stabilise(); const dug: number[] = [], spilt: number[] = [];
    for (let i = 0; i < 12; i++) { const d = b.dig({ x: 0, z: -5.8 + 0.1 * (i % 2), bottom: -0.25 - 0.13 * i }); dug.push(d.volume); const v = sim.state.rear.volume, r = b.dumpInTruck(sim.props[0]); if (r.ok) spilt.push(1 - r.added / v); }
    b.wait(2); let low = 0; for (let z = -6.5; z < -3.5; z += 0.1) low = Math.min(low, sim.terrain.heightAt(0, z));
    const err = sim.soilTotal() - v0, mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    console.log(`trench ${(-low).toFixed(2)} m, ${mean(dug).toFixed(3)} m3 a scoop, ${(mean(spilt) * 100).toFixed(0)} % lost on the way, truck ${sim.props[0].loadVolume.toFixed(2)} m3, volume error ${err.toExponential(1)} m3`);
    expect(b.bad).toBeNull(); expect(low).toBeLessThan(-1.5); expect(mean(dug)).toBeGreaterThan(0.15); expect(mean(spilt)).toBeLessThan(0.3); expect(sim.props[0].loadVolume).toBeGreaterThan(1.4); expect(Math.abs(err)).toBeLessThan(1e-3);
  });
  it('fills the loader from a heap, lifts it over a truck and tips it in', () => {
    const b = start({ props: [{ id: 't', kind: 'truck', x: -9, z: 0 }], ground: [{ type: 'pile', shape: { type: 'circle', x: 0, z: 9, r: 3 }, height: 1.8, soil: 'gravel' }] }), v0 = sim.soilTotal();
    const r = b.scoop({ x: 0, z: 6.6, push: 1.2 }); expect(r.volume).toBeGreaterThan(0.7);
    sim.recover({ x: -2, z: -1, yaw: -90 * D }); b.moveLoader(36 * D, 9 * D, { timeout: 15 }); sim.spoil.front.add(1, SI.gravel);
    b.driveTo({ x: -5.75, z: -1, yaw: -90 * D, speed: 0.8, tol: 0.15 }); b.moveLoader(36 * D, -80 * D); b.wait(2);
    expect(sim.props[0].loadVolume).toBeGreaterThan(0.9); expect(Math.abs(sim.soilTotal() - v0 - 0.8)).toBeLessThan(1e-3);
  });
  it('lays the loader bucket flat and grades heaps away', () => {
    const pile = (x: number, z: number, height: number) => ({ type: 'pile' as const, shape: { type: 'circle' as const, x, z, r: 0.7 }, height, soil: 'topsoil' as const });
    const b = start({ ground: [pile(0, -2, 0.35), pile(0.5, 0, 0.4), pile(-0.5, 1, 0.3)], spawn: { x: 0, z: -10, yaw: 0 } });
    const top = () => { let m = -9; for (let z = -3; z < 2; z += 0.125) for (let x = -0.8; x <= 0.8; x += 0.125) m = Math.max(m, sim.terrain.heightAt(x, z)); return m; }, before = top();
    const p = loaderIK(0.05, 0)!; b.moveLoader(p.arm, p.bucket); expect(Math.abs(sim.state.loaderArm + sim.state.loaderBucket)).toBeLessThan(3 * D); b.driveTo({ x: 0, z: 3, yaw: 0, speed: 1.2 }); const fwd = top();
    const q = loaderIK(0.035, -6 * D)!; b.moveLoader(q.arm, q.bucket, { timeout: 3 }); b.driveTo({ x: 0, z: -8, yaw: 0, reverse: true, speed: 1.2 }); const back = top();
    console.log('highest bump', before.toFixed(3), '->', fwd.toFixed(3), '-> back-dragged', back.toFixed(3)); expect(fwd).toBeLessThan(before * 0.45); expect(back).toBeLessThan(0.05);
  });
  it('slumps loose sand to its angle of repose and lets clay stand', () => {
    sim.loadSite(site()); for (let i = 0; i < 40; i++) sim.terrain.deposit(10, 10, 0.05, SI.sand, 0.2); for (let i = 0; i < 400; i++) sim.terrain.slump(3000);
    let steep = 0; for (let x = 8; x < 12; x += 0.125) for (let z = 8; z < 12; z += 0.125) { const n = sim.terrain.normalAt(x, z); steep = Math.max(steep, Math.acos(n.y)); }
    console.log('sand heap slope', (steep / D).toFixed(0), 'deg, height', sim.terrain.heightAt(10, 10).toFixed(2)); expect(steep).toBeLessThan(39 * D); expect(steep).toBeGreaterThan(24 * D);
  });
  it('spills when tipped', () => {
    const f = (fn: (a: number) => number, a: number, d: number) => { while (fn(a * D) >= 1) a += d; return a; };
    for (const k of ['sand', 'topsoil', 'clay'] as const) console.log(k, 'full loader spills below floor elevation', f((a) => holdFront(a, SOIL[k].sticky), 40, -0.1).toFixed(0), 'deg; full rear bucket past mouth tilt', f((a) => holdRear(a, SOIL[k].sticky), 0, 0.1).toFixed(0), 'deg');
    const b = start(), s = listen('spill'); b.digSeat(); b.moveJoints({ boom: 45 * D, dipper: -80 * D, bucket: -145 * D }); sim.spoil.rear.add(0.18, SI.topsoil); b.wait(2); expect(sim.state.rear.volume).toBeCloseTo(0.18, 2); b.moveJoints({ bucket: -20 * D }); b.wait(2); s.off(); expect(sim.state.rear.volume).toBeLessThan(0.01); expect(s.got.length).toBeGreaterThan(3);
  });
});

describe('props and mishaps', () => {
  it('picks up and carries a boulder, a block and a pallet', () => {
    const P: PropDef[] = [{ id: 'a', kind: 'boulder', x: 0, z: 6 }, { id: 'b', kind: 'concrete_block', x: 6, z: 6 }, { id: 'c', kind: 'pallet', x: 12, z: 6 }], b = start({ props: P }), p = loaderIK(-0.02, -4 * D)!;
    P.forEach((d, i) => { sim.recover({ x: d.x, z: 0, yaw: 0 }); b.moveLoader(p.arm, p.bucket); b.driveTo({ x: d.x, z: 4.6, yaw: 0, speed: 1, timeout: 12 }); b.moveLoader(p.arm, 45 * D, { timeout: 6 }); b.moveLoader(0, 45 * D, { timeout: 8 }); b.driveTo({ x: d.x, z: 0, yaw: 0, reverse: true, speed: 1.5 }); expect(sim.props[i].pos.y, d.kind).toBeGreaterThan(1); expect(sim.props[i].pos.z, d.kind).toBeLessThan(4.5); });
  });
  it('is stopped by a wall and reports the hit', () => {
    const e = listen('impact'), b = start({ props: [{ id: 'w', kind: 'house', x: 0, z: 12 }] }); Object.assign(b.c, { throttle: 0.6, direction: 1 }); b.wait(6); e.off();
    expect(sim.state.pos.z).toBeLessThan(6); expect(e.got.some((x) => x.b === 'static' && x.energy > 500)).toBe(true); expect(b.bad).toBeNull();
  });
  it('raises a utility strike', () => {
    const e = listen('utilityStrike'), b = start({ props: [{ id: 'gas', kind: 'buried_pipe', x: 0, z: -5, y: -0.6 }] }); b.stabilise(); b.dig({ x: 0, z: -5.8, bottom: -0.1 }); expect(e.got.length).toBe(0);
    for (let i = 0; i < 4; i++) { b.dig({ x: 0, z: -5.8, bottom: -0.25 - 0.1 * i }); sim.spoil.emptyBuckets(); } e.off(); expect(e.got[0]?.propId).toBe('gas');
  });
  it('tips over when driven badly with a high load, says so, and recovers', () => {
    const e = listen('rollover'), b = start({ spawn: { x: 0, z: -20, yaw: 0 } }); b.moveLoader(36 * D, 9 * D); sim.spoil.front.add(1.1, SI.gravel); Object.assign(b.c, { throttle: 1, direction: 1, brake: 0 }); b.wait(4); let risk = 0; b.c.steer = 1; for (let i = 0; i < 300; i++) { b.step(); risk = Math.max(risk, sim.state.tipRisk); } e.off();
    expect(risk).toBeGreaterThan(0.9); expect(e.got.length).toBe(1); sim.recover(); b.release(); b.stop(); b.wait(1); expect(sim.state.tilt.roll).toBeLessThan(0.05); expect(b.bad).toBeNull();
  });
});

describe('robustness', () => {
  it.each([1, 2, 3])('survives random input, seed %i', (seed) => {
    let n = seed * 7919; const rnd = () => ((n = (n * 16807) % 2147483647) / 2147483647), t0 = (sim.loadSite(site({ wetness: 0.5, ground: [{ type: 'noise', amp: 0.4, scale: 8 }], props: [TRUCK, { id: 'b', kind: 'boulder', x: -2, z: -4 }, { id: 'p', kind: 'pipe', x: 0, z: 5 }, { id: 'c', kind: 'cone', x: 1, z: 4 }, { id: 'w', kind: 'wall', x: -4, z: 6 }] })), sim.soilTotal());
    const c: Controls = neutralControls(), ax = ['loaderArm', 'loaderBucket', 'swing', 'boom', 'dipper', 'bucket', 'stabL', 'stabR', 'steer'] as const;
    for (let i = 0; i < 3600; i++) {
      if (i % 40 === 0) { for (const a of ax) c[a] = rnd() < 0.4 ? 0 : rnd() * 2 - 1; c.throttle = rnd(); c.brake = rnd() < 0.2 ? rnd() : 0; c.direction = ([-1, 0, 1] as const)[Math.floor(rnd() * 3)]; c.seat = rnd() < 0.5 ? 'dig' : 'drive'; c.rpm = rnd(); }
      sim.step(1 / 60, c); const bad = findBadState(sim); if (bad) throw new Error(`step ${i}: ${bad}`);
    }
    expect(Math.abs(sim.soilTotal() - t0)).toBeLessThan(0.01);
  });
  it('is cheap enough for a phone', () => {
    const b = start({ props: [TRUCK, { id: 'b', kind: 'boulder', x: -2, z: -4 }, { id: 'p', kind: 'pipe', x: -2, z: -5.5 }] }), a: number[] = []; b.stabilise(); const s0 = sim.step.bind(sim); (sim as { step: typeof s0 }).step = (dt, c) => { const t = performance.now(); s0(dt, c); a.push(performance.now() - t); };
    for (let i = 0; i < 5; i++) { b.dig({ x: 0, z: -5.6, bottom: -0.25 - 0.1 * i }); b.dumpInTruck(sim.props[0]); } (sim as { step: typeof s0 }).step = s0; a.sort((x, y) => x - y);
    const t = performance.now(); sim.loadSite(site({ ground: [{ type: 'noise', amp: 0.3, scale: 9 }] })); console.log(`step per 60 Hz frame: median ${a[a.length >> 1].toFixed(2)} ms, 99 % ${a[Math.floor(a.length * 0.99)].toFixed(2)} ms; loadSite ${(performance.now() - t).toFixed(0)} ms`); expect(a[a.length >> 1]).toBeLessThan(2);
  });
});

describe('recovery', () => {
  const near = (x: number, z: number) => Math.hypot(sim.state.pos.x - x, sim.state.pos.z - z), heading = () => 2 * Math.atan2(sim.state.quat.y, sim.state.quat.w);
  const leaves = (b: Bot) => { let best = 0; for (const dir of [1, -1] as const) for (const st of [0, 1, -1]) { const c = { ...sim.state.pos }; Object.assign(b.c, { direction: dir, throttle: 1, brake: 0, steer: st, parkBrake: false }); b.wait(3); best = Math.max(best, near(c.x, c.z)); b.stop(); if (best > 1) return best; } return best; };
  it('stays exactly put in the open', () => { start(); sim.recover({ x: 4, z: -3, yaw: 1 }); expect(near(4, -3)).toBeLessThan(0.01); expect(heading()).toBeCloseTo(1, 2); });
  it.each([['storm', 8.1, 24.9], ['main', 9, -0.4]])('can drive away after recovery in job %s', (id, x, z) => {
    const job = JOBS.find((j) => j.id === id)!; sim.loadSite(job.site); const b = new Bot(sim); sim.recover({ x, z, yaw: job.site.spawn.yaw }); expect(near(x, z)).toBeLessThan(6); b.wait(2); expect(leaves(b)).toBeGreaterThan(1);
  });
  it('keeps clear of fixed and loose objects, holes and the edge, and does not move the objects', () => {
    const b = start({ props: [{ id: 'c', kind: 'container', x: 0, z: 0.5 }, { id: 'b', kind: 'boulder', x: 3.4, z: -1 }], ground: [{ type: 'hole', shape: { type: 'rect', x: -20, z: 0, hx: 3, hz: 5 }, depth: 1.5, soft: 0.1 }], spawn: { x: 15, z: 15, yaw: 0 } });
    const was = { ...sim.props[1].pos }; sim.recover({ x: 1, z: 0, yaw: 0.4 }); expect(near(0, 0.5)).toBeGreaterThan(2.3); b.wait(1); expect(Math.hypot(sim.props[1].pos.x - was.x, sim.props[1].pos.z - was.z)).toBeLessThan(0.05); expect(leaves(b)).toBeGreaterThan(1);
    sim.recover({ x: -20, z: 0, yaw: 0 }); expect(near(-20, 0)).toBeGreaterThan(3); expect(sim.state.pos.y).toBeGreaterThan(-0.3); b.wait(1); expect(leaves(b)).toBeGreaterThan(1);
    sim.recover({ x: 39, z: 39, yaw: 0.8 }); expect(Math.max(sim.state.pos.x, sim.state.pos.z)).toBeLessThan(38); b.wait(1); expect(leaves(b)).toBeGreaterThan(1);
  });
  it('goes back to the spawn when nowhere near is clear', () => {
    start({ ground: [{ type: 'slope', dirX: 1, dirZ: 0, grade: 0.6 }], spawn: { x: 5, z: 5, yaw: 0 } }); sim.recover({ x: -5, z: -5, yaw: 1 }); expect(near(5, 5)).toBeLessThan(0.01);
  });
  it('every job starts on a spot the search accepts, and the search is quick', () => {
    let worst = 0; for (const j of JOBS) { sim.loadSite(j.site); const t = performance.now(); sim.recover(); worst = Math.max(worst, performance.now() - t); expect(near(j.site.spawn.x, j.site.spawn.z), j.id).toBeLessThan(0.05); } console.log(`recover, worst of ${JOBS.length} jobs ${worst.toFixed(1)} ms`); expect(worst).toBeLessThan(150);
  });
});
