/** Needs the real physics module. Not part of `npm test`: see vitest.config.ts here. */
import { beforeAll, describe, expect, it } from 'vitest';
import { createBus } from '../../src/bus';
import { createSim } from '../../src/physics';
import type { Controls, GameEvents, PropDef, Sim, SiteDef } from '../../src/contracts';
import { Bot, findBadState, neutralControls } from '../bot/bot';
import { DEG, rotate, toWorld } from '../bot/ik';

const site = (props: PropDef[] = [], ground: SiteDef['ground'] = []): SiteDef => ({
  id: 'bench', name: 'Test bench', seed: 1, biome: 'farm', hour: 12, weather: 'clear', wetness: 0,
  layers: [{ soil: 'topsoil', thickness: 0.3 }, { soil: 'clay', thickness: 10 }],
  ground, props, spawn: { x: 0, z: 0, yaw: 0 }, markers: [],
});
const TRUCK: PropDef = { id: 't', kind: 'truck', x: 3.6, z: -3 };
const bus = createBus();
let sim: Sim;
beforeAll(async () => { sim = await createSim(bus); });
function start(props: PropDef[] = [], ground: SiteDef['ground'] = []): Bot {
  sim.loadSite(site(props, ground));
  const b = new Bot(sim); b.c.parkBrake = true; b.wait(2); b.c.parkBrake = false;
  return b;
}
const upright = () => rotate(sim.state.quat, { x: 0, y: 1, z: 0 }).y;
/** Ground volume gained (+) or lost (-) since site load. */
const ground = () => {
  const t = sim.terrain; let v = 0;
  for (let i = 0; i < t.height.length; i++) v += t.height[i] - t.original[i];
  return v * t.cell * t.cell;
};

describe('operating', () => {
  it('rests still, level, and weighs what the spec says', () => {
    const b = start(), p = { ...sim.state.pos };
    b.c.parkBrake = true; b.wait(10);
    expect(Math.hypot(sim.state.pos.x - p.x, sim.state.pos.z - p.z)).toBeLessThan(0.05);
    expect(upright()).toBeGreaterThan(0.995);
    const load = sim.state.wheels.reduce((n, w) => n + w.load, 0);
    expect(load / (7700 * 9.81)).toBeGreaterThan(0.9); expect(load / (7700 * 9.81)).toBeLessThan(1.1);
  });
  it('drives to points and onto a heading', () => {
    const b = start();
    for (const t of [{ x: 5, z: 10 }, { x: 5, z: 2, reverse: true }, { x: 10, z: 16, yaw: 0.5 }]) {
      const r = b.driveTo(t); expect(r.ok, `${JSON.stringify(t)}: ${r.why}, ${r.error.toFixed(2)} m`).toBe(true);
    }
    expect(b.bad).toBeNull();
  });
  it('puts the teeth where asked', () => {
    const b = start(); b.stabilise();
    for (const p of [{ x: 0, y: 0.5, z: -5.5 }, { x: 2, y: 0.5, z: -5 }, { x: -2.5, y: 1.2, z: -4 }]) {
      const w = toWorld(sim.state, p), r = b.reach(w, -85 * DEG), t = b.tipWorld();
      expect(r.ok, r.why).toBe(true);
      expect(Math.hypot(t.x - w.x, t.y - w.y, t.z - w.z)).toBeLessThan(0.2);
    }
  });
  it('digs a trench and loads the truck', () => {
    const b = start([TRUCK]); expect(b.stabilise().ok).toBe(true);
    const rows: object[] = [];
    for (let i = 0; i < 6; i++) {
      const d = b.dig({ x: 0, z: -5.8 + 0.1 * (i % 2), bottom: -0.25 - 0.12 * i });
      const t = b.dumpInTruck(sim.props[0]);
      rows.push({ dig: d.volume.toFixed(3), digWhy: d.why ?? '', added: t.added.toFixed(3), dumpWhy: t.why ?? '', tilt: t.carry ? Math.round(t.carry.tilt / DEG) : '-', seconds: Math.round(d.time + t.time) });
    }
    console.table(rows);
    expect(b.bad).toBeNull();
    expect(sim.terrain.heightAt(0, -5.2)).toBeLessThan(-0.3);
    expect(sim.props[0].loadVolume).toBeGreaterThan(0.4);
  });
  it('scoops a heap with the loader', () => {
    const b = start([], [{ type: 'pile', shape: { type: 'circle', x: 0, z: 10, r: 2.5 }, height: 1.5, soil: 'sand' }]);
    const r = b.scoop({ x: 0, z: 8.2, push: 1 });
    console.log('scoop', r);
    expect(r.volume).toBeGreaterThan(0.4); expect(b.bad).toBeNull();
  });
  it('conserves soil through a dig cycle', () => {
    const b = start(); b.stabilise();
    const before = ground();
    const d = b.dig({ x: 0, z: -5.6, bottom: -0.4 });
    b.dump({ ...toWorld(sim.state, { x: 3.5, y: 0, z: -3.5 }), clear: 0.8 }); b.wait(3);
    const net = ground() - before; // loose spoil bulks up, so a small gain is right and a loss is not
    console.log('dug', d.volume, 'ground change', net);
    expect(d.volume).toBeGreaterThan(0.05);
    expect(net).toBeGreaterThan(-0.15 * d.volume); expect(net).toBeLessThan(0.6 * d.volume);
  });
});

describe('abuse', () => {
  const AXES = ['loaderArm', 'loaderBucket', 'swing', 'boom', 'dipper', 'bucket', 'stabL', 'stabR', 'steer'] as const;
  function fuzz(seed: number, seconds: number, dt: () => number) {
    let n = seed; const rnd = () => ((n = (n * 16807) % 2147483647) / 2147483647);
    sim.loadSite(site([TRUCK, { id: 'b', kind: 'boulder', x: -2, z: -4 }, { id: 'p', kind: 'pipe', x: 0, z: 5 }, { id: 'c', kind: 'cone', x: 1, z: 4 }]));
    const c: Controls = neutralControls();
    for (let t = 0, next = 0; t < seconds;) {
      if (t >= next) {
        next = t + 0.2 + rnd() * 2;
        for (const a of AXES) c[a] = rnd() < 0.4 ? 0 : Math.sign(rnd() - 0.5) * (rnd() < 0.5 ? 1 : rnd());
        c.seat = rnd() < 0.5 ? 'drive' : 'dig'; c.throttle = rnd(); c.brake = rnd() < 0.2 ? 1 : 0; c.rpm = rnd();
        c.direction = ([-1, 0, 1] as const)[Math.floor(rnd() * 3)]; c.parkBrake = rnd() < 0.2; c.engineOn = rnd() > 0.05;
        c.gear = ([1, 2, 3, 4] as const)[Math.floor(rnd() * 4)]; c.autoGear = rnd() < 0.5;
      }
      const d = dt(); sim.step(d, c); t += d;
      const bad = findBadState(sim);
      if (bad) return `seed ${seed}, t=${t.toFixed(2)}: ${bad}`;
      const p = sim.state.pos, h = sim.terrain.half;
      if (Math.abs(p.x) > h || Math.abs(p.z) > h) return `seed ${seed}, t=${t.toFixed(2)}: left the map at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`;
      if (p.y < sim.terrain.heightAt(p.x, p.z) - 1.5) return `seed ${seed}, t=${t.toFixed(2)}: fell through the ground`;
    }
    return null;
  }
  it.each([1, 2, 3, 4, 5, 6])('random input, steady frames, seed %i', (s) => { expect(fuzz(s, 120, () => 1 / 60)).toBeNull(); });
  it.each([11, 12, 13])('random input, ragged frames, seed %i', (s) => {
    let k = s; expect(fuzz(s, 120, () => [1 / 144, 1 / 60, 1 / 30, 0.1, 0.001, 0][(k = (k * 31 + 7) % 6)])).toBeNull();
  });
  it('behaves alike at 30, 60 and 144 fps', () => {
    const z = [30, 60, 144].map((fps) => {
      start(); const b = new Bot(sim, { dt: 1 / fps }); Object.assign(b.c, { throttle: 0.6, direction: 1 }); b.wait(4); return sim.state.pos.z;
    });
    console.log('distance after 4 s at 30/60/144 fps', z);
    expect(Math.max(...z) - Math.min(...z)).toBeLessThan(0.1 * Math.max(...z));
  });
  it('stops at the map edge', () => {
    const b = start(); Object.assign(b.c, { throttle: 1, direction: 1, autoGear: true }); b.wait(40);
    expect(b.bad).toBeNull(); expect(Math.abs(sim.state.pos.z)).toBeLessThanOrEqual(sim.terrain.half);
  });
  it('recovers after any state', () => {
    fuzz(99, 30, () => 1 / 60); sim.recover(); const b = new Bot(sim); b.c.parkBrake = true; b.wait(3);
    expect(upright()).toBeGreaterThan(0.98); expect(b.bad).toBeNull();
  });
  it('reports a rollover when it ends up on its side', () => {
    let fired = 0; const off = bus.on('rollover', () => { fired++; });
    const b = start([], [{ type: 'slope', dirX: 1, dirZ: 0, grade: 1.2 }]); b.c.parkBrake = true; b.wait(8); off();
    console.log('50-degree side slope: upright', upright().toFixed(2), 'rollover events', fired);
    expect(b.bad).toBeNull(); if (upright() < 0.3) expect(fired).toBeGreaterThan(0);
  });
});

describe('cost', () => {
  it('step time and memory over ten minutes of digging', () => {
    const seen: Partial<Record<keyof GameEvents, number>> = {};
    const offs = (['dig', 'spill', 'land', 'impact', 'scrape'] as const).map((k) => bus.on(k, () => { seen[k] = (seen[k] ?? 0) + 1; }));
    const b = start([TRUCK]); b.stabilise();
    const times: number[] = []; const step = sim.step.bind(sim);
    const probe = new Bot(new Proxy(sim, { get: (t, k) => (k === 'step' ? (dt: number, c: Controls) => { const a = performance.now(); step(dt, c); times.push(performance.now() - a); } : Reflect.get(t, k)) }));
    probe.c.seat = 'dig'; probe.c.parkBrake = true; probe.c.rpm = 0.85;
    const heap = () => { (globalThis as { gc?: () => void }).gc?.(); return process.memoryUsage().heapUsed / 1e6; };
    const h0 = heap(); let i = 0;
    while (probe.time < 600) { probe.dig({ x: 0, z: -5.6, bottom: -0.2 - 0.02 * i }); probe.dump({ ...toWorld(sim.state, { x: -3.5, y: 0, z: -3.5 }), clear: 1.2 }); i++; }
    offs.forEach((f) => f());
    times.sort((a, c) => a - c);
    const q = (p: number) => times[Math.floor(p * (times.length - 1))].toFixed(2);
    console.log(`step ms: median ${q(0.5)}, 95% ${q(0.95)}, 99% ${q(0.99)}, max ${q(1)}; heap ${h0.toFixed(0)} -> ${heap().toFixed(0)} MB (exact only with --expose-gc); cycles ${i}; events`, seen);
    expect(probe.bad).toBeNull();
    expect(Number(q(0.95))).toBeLessThan(4);
  });
});
