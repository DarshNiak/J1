/** Deliberate abuse of the real physics. Prints measurements; asserts only what must never happen. */
import { beforeAll, describe, expect, it } from 'vitest';
import { createBus } from '../../src/bus';
import { createSim } from '../../src/physics';
import { JOBS, sandboxSite } from '../../src/career/jobs';
import type { PropDef, Sim, SiteDef } from '../../src/contracts';
import { PROPS } from '../../src/contracts';
import { Bot, findBadState } from '../bot/bot';
import { DEG, rotate } from '../bot/ik';
import { blocksFrom, hits, toAxle } from '../bot/plan';

const site = (props: PropDef[] = [], ground: SiteDef['ground'] = [], more: Partial<SiteDef> = {}): SiteDef => ({
  id: 'attack', name: 'Attack', seed: 3, biome: 'farm', hour: 12, weather: 'clear', wetness: 0.2,
  layers: [{ soil: 'topsoil', thickness: 0.3 }, { soil: 'clay', thickness: 10 }], ground, props, spawn: { x: 0, z: 0, yaw: 0 }, markers: [], ...more,
});
const bus = createBus(); let sim: Sim;
beforeAll(async () => { sim = await createSim(bus); });
const begin = (s: SiteDef, dt = 1 / 60) => { sim.loadSite(s); const b = new Bot(sim, { dt }); b.c.parkBrake = true; b.wait(1.5); b.c.parkBrake = false; return b; };
const up = () => rotate(sim.state.quat, { x: 0, y: 1, z: 0 }).y;
const speed = () => Math.hypot(sim.state.vel.x, sim.state.vel.y, sim.state.vel.z);
const watch = (b: Bot, secs: number, each?: () => void) => { let v = 0, y = -99; for (const e = b.time + secs; b.time < e;) { each?.(); b.step(); v = Math.max(v, speed()); y = Math.max(y, sim.state.pos.y); } return { v, y }; };
const sane = (b: Bot) => { expect(b.bad).toBeNull(); expect(findBadState(sim)).toBeNull(); expect(sim.state.pos.y).toBeGreaterThan(sim.terrain.heightAt(sim.state.pos.x, sim.state.pos.z) - 1.5); };

describe('wedging', () => {
  it.each(['boulder', 'concrete_block', 'log', 'pipe', 'car', 'truck', 'container', 'barrier', 'cone'] as const)('pressing the backhoe bucket down on a %s', (kind) => {
    const b = begin(site([{ id: 'o', kind, x: 0, z: -5.2, yaw: Math.PI / 2 }]));
    b.moveJoints({ dipper: -70 * DEG, bucket: -20 * DEG }, { timeout: 6 });
    const a = watch(b, 6, () => { b.c.boom = -1; }), c = watch(b, 3, () => { b.c.boom = b.c.dipper = -1; b.c.bucket = 1; }), d = watch(b, 4, () => { b.c.boom = 1; b.c.dipper = b.c.bucket = 0; });
    console.log(`press ${kind}: peak speed ${Math.max(a.v, c.v, d.v).toFixed(2)} m/s, lifted ${Math.max(a.y, c.y, d.y).toFixed(2)} m, upright ${up().toFixed(2)}, object at y ${sim.props[0].pos.y.toFixed(2)}`);
    sane(b); expect(Math.max(a.v, c.v, d.v)).toBeLessThan(8); expect(sim.props[0].pos.y).toBeGreaterThan(-3); expect(sim.props[0].pos.y).toBeLessThan(6);
  });
  it.each(['boulder', 'concrete_block', 'log', 'truck', 'house', 'wall', 'tree', 'car'] as const)('ramming a %s at full throttle and holding', (kind) => {
    const b = begin(site([{ id: 'o', kind, x: 0, z: 14 }]));
    Object.assign(b.c, { direction: 1, throttle: 1 }); const a = watch(b, 12);
    const near = PROPS[kind].mass === 0 ? sim.state.pos.z < 14 : true;
    console.log(`ram ${kind}: peak ${a.v.toFixed(1)} m/s, rose ${a.y.toFixed(2)} m, upright ${up().toFixed(2)}, stopped at z ${sim.state.pos.z.toFixed(1)}`);
    sane(b); expect(near, 'went through a fixed object').toBe(true); expect(a.y).toBeLessThan(2.5);
  });
  it('closing the loader on a block against a wall', () => {
    const b = begin(site([{ id: 'k', kind: 'concrete_block', x: 0, z: 5 }, { id: 'w', kind: 'container', x: 0, z: 7.2, yaw: Math.PI / 2 }]));
    b.moveLoader(-42 * DEG, 30 * DEG); const a = watch(b, 15, () => { b.c.direction = 1; b.c.throttle = 1; b.c.loaderArm = Math.sin(b.time * 2); b.c.loaderBucket = Math.cos(b.time * 3); });
    console.log(`crush: peak ${a.v.toFixed(2)} m/s, rose ${a.y.toFixed(2)}, block at ${sim.props[0].pos.x.toFixed(1)},${sim.props[0].pos.y.toFixed(1)},${sim.props[0].pos.z.toFixed(1)}`); sane(b); expect(a.v).toBeLessThan(10);
  });
});

describe('ground', () => {
  it('digging away the ground under its own rear wheels, legs up', () => {
    const b = begin(site()); let n = 0;
    for (; n < 14; n++) { b.dig({ x: 0, z: -4.3, bottom: -0.25 - n * 0.1, length: 1.2 }); b.dump({ x: 3.6, z: -4.5, clear: 1.25 }); if (up() < 0.6) break; }
    b.c.parkBrake = true; b.wait(4); console.log(`undermine without legs: ${n} cuts, pitch ${(sim.state.tilt.pitch / DEG).toFixed(0)} deg, upright ${up().toFixed(2)}, hole ${sim.terrain.heightAt(0, -3.5).toFixed(2)}`); sane(b);
  });
  it('a drop of the ground from under the machine', () => {
    const b = begin(site([], [{ type: 'hole', shape: { type: 'rect', x: 0, z: 9, hx: 6, hz: 3 }, depth: 2.5, soft: 0.2 }]));
    let rolled = 0; const off = bus.on('rollover', () => { rolled++; }); Object.assign(b.c, { direction: 1, throttle: 1 }); const a = watch(b, 10); off();
    console.log(`off a 2.5 m edge: peak ${a.v.toFixed(1)} m/s, upright ${up().toFixed(2)}, rollover events ${rolled}`); sane(b);
  });
  it.each([0, 45, 90, 135, 180, 225, 270, 315])('full speed at the map edge, heading %i', (h) => {
    const b = begin(site([], [], { spawn: { x: 0, z: 0, yaw: h * DEG } })); Object.assign(b.c, { direction: 1, throttle: 1 }); watch(b, 25);
    const p = sim.state.pos; console.log(`edge ${h}: at ${p.x.toFixed(1)}, ${p.z.toFixed(1)} of ${sim.terrain.half}, upright ${up().toFixed(2)}`); sane(b);
    expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeLessThanOrEqual(sim.terrain.half);
    const r = b.driveTo({ x: p.x * 0.6, z: p.z * 0.6, reverse: true, timeout: 40 }); expect(r.ok, `cannot back away from the edge: ${r.why}`).toBe(true);
  });
});

describe('services, rollover and recovery', () => {
  it('reports a utility strike when the teeth reach a buried cable, and not before', () => {
    const b = begin(site([{ id: 'cab', kind: 'buried_cable', x: 0, z: -5.6, y: -0.6 }])); let hit = 0, at = 0; const off = bus.on('utilityStrike', () => { if (!hit++) at = b.tipWorld().y; }); b.stabilise();
    b.dig({ x: 0, z: -6.1, bottom: -0.3 }); const shallow = hit; b.dump({ x: 3.5, z: -5, clear: 1.25 });
    for (let i = 0; i < 4 && !hit; i++) { b.dig({ x: 0, z: -6.1, bottom: -0.75 }); b.dump({ x: 3.5, z: -5, clear: 1.25 }); } off();
    console.log(`strike: after a 0.3 m cut ${shallow}, after deep cuts ${hit}, teeth at ${at.toFixed(2)}`); expect(shallow).toBe(0); expect(hit).toBeGreaterThan(0);
  });
  it('rolls over when it should, says so once, and recovers', () => {
    // high heavy load, full lock, full speed across a slope
    const b = begin(site([], [{ type: 'slope', dirX: 1, dirZ: 0, grade: 0.6 }])); let n = 0; const off = bus.on('rollover', () => { n++; });
    b.moveLoader(36 * DEG, 0); for (const e = b.time + 25; b.time < e && !n;) { Object.assign(b.c, { direction: 1, throttle: 1, steer: Math.sin(b.time) > 0 ? 1 : -1 }); b.step(); }
    b.release(); b.c.parkBrake = true; b.wait(6); const lying = up(), events = n; off();
    console.log(`rollover on a 31 deg side slope: upright ${lying.toFixed(2)}, events ${events}, worst tip risk ${b.maxTip.toFixed(2)}`);
    sane(b); if (lying < 0.3) expect(events).toBe(1);
    const p = { ...sim.state.pos }; sim.recover({ x: p.x, z: p.z, yaw: 0 }); b.wait(4); console.log(`recovered in place: upright ${up().toFixed(2)}`); sane(b); expect(up()).toBeGreaterThan(0.75);
  });
  // what the pause menu's "Recovery truck" does: same place, but turned to the spawn heading
  it.each([['house', 7.2, 0], ['container', 6.2, 0], ['truck', 4.6, Math.PI / 2], ['shed', 4.4, 0], ['wall', 3.3, 0], ['tree', 3.2, 0], ['car', 4.2, 0], ['boulder', 2.6, 0]] as const)('recovery truck when parked nose-on to a %s', (kind, gap, yaw) => {
    let worst = 0, sunk = 0, still = '', fails: string[] = [];
    for (const turn of [90, 45, -90, 180]) {
      const b = begin(site([{ id: 'o', kind, x: 0, z: gap + 1, yaw }])); b.moveLoader(-30 * DEG, 20 * DEG); b.driveTo({ x: 0, z: gap + 1, speed: 1.2, timeout: 10 });
      const q = { ...sim.state.pos }; sim.recover({ x: q.x, z: q.z, yaw: turn * DEG }); const a = watch(b, 4), p = sim.state.pos, low = sim.terrain.heightAt(p.x, p.z) - p.y;
      worst = Math.max(worst, a.v); sunk = Math.max(sunk, low); const r = b.driveTo({ x: p.x + Math.sin(turn * DEG) * 5, z: p.z + Math.cos(turn * DEG) * 5, timeout: 15 });
      if (low > 0.5 || up() < 0.8 || b.bad) fails.push(`turn ${turn}: ${r.why ?? 'drives'}, ${low.toFixed(1)} m under, upright ${up().toFixed(2)}${b.bad ? ', ' + b.bad : ''}`);
    }
    console.log(`recover by a ${kind}: peak ${worst.toFixed(1)} m/s, ${fails.join(' | ') || 'fine'} ${still}`); expect(fails).toEqual([]);
  });
  it('the pause-menu recovery never leaves the machine jammed, in every job', async () => {
    let n = 7; const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647, bad: string[] = []; let tried = 0;
    for (const job of JOBS) {
      const fixed = job.site.props.filter((p) => PROPS[p.kind].mass === 0 && !p.kind.startsWith('buried') && Math.abs(p.x) < 30 && Math.abs(p.z) < 30);
      for (let k = 0; k < 6 && fixed.length; k++) {
        // stand somewhere legal within 5 m of a fixed object
        const f = fixed[Math.floor(rnd() * fixed.length)]; let at = null as { x: number; z: number; yaw: number } | null; sim.loadSite(job.site);
        for (let t = 0; t < 200 && !at; t++) { const a = rnd() * 6.28, d = 2 + rnd() * 5, p = { x: f.x + Math.sin(a) * d, z: f.z + Math.cos(a) * d, yaw: rnd() * 6.28 }; if (!hits(toAxle(p), blocksFrom(sim.props), 0.15)) at = p; }
        if (!at) continue; tried++;
        sim.loadSite({ ...job.site, spawn: at }); const b = new Bot(sim); b.wait(1); const q = { ...sim.state.pos };
        sim.recover({ x: q.x, z: q.z, yaw: job.site.spawn.yaw }); b.wait(2); let best = 0;
        for (const dir of [1, -1] as const) for (const st of [0, 1, -1]) { const c = { ...sim.state.pos }; Object.assign(b.c, { direction: dir, throttle: 1, brake: 0, steer: st, parkBrake: false }); b.wait(3); best = Math.max(best, Math.hypot(sim.state.pos.x - c.x, sim.state.pos.z - c.z)); b.stop(); if (best > 1) break; }
        if (best < 1 || b.bad) bad.push(`${job.id}: standing at ${at.x.toFixed(1)},${at.z.toFixed(1)} heading ${(at.yaw / DEG).toFixed(0)} by the ${f.kind}, moved only ${best.toFixed(1)} m afterwards ${b.bad ?? ''}`);
      }
    }
    console.log(`recovery by fixed objects: ${bad.length} of ${tried} left the machine jammed\n${bad.join('\n')}`); expect(bad).toEqual([]);
  });
  it('backs into its own pit and drives out', () => {
    const b = begin(site([], [{ type: 'hole', shape: { type: 'rect', x: 0, z: -6, hx: 2, hz: 2 }, depth: 1.2, soft: 0.1 }])); b.stow(); const r = b.driveTo({ x: 0, z: -6, reverse: true, speed: 1.5, timeout: 15 }); const pit = sim.state.tilt.pitch / DEG;
    const o = b.driveTo({ x: 0, z: 4, speed: 2.5, timeout: 25 }); console.log(`pit 1.2 m: in ${r.ok} ${r.why ?? ''} pitch ${pit.toFixed(0)} deg; out ${o.ok} ${o.why ?? ''}`); sane(b);
  });
  it('recovers when something stands on the spot', () => {
    const b = begin(site([{ id: 'c', kind: 'container', x: 0, z: 0.5 }, { id: 'b', kind: 'boulder', x: 0.5, z: -1 }], [], { spawn: { x: 10, z: 10, yaw: 0 } })); sim.recover({ x: 0, z: 0, yaw: 0 }); const a = watch(b, 5);
    console.log(`recover inside a container: peak ${a.v.toFixed(1)} m/s, ends at ${sim.state.pos.x.toFixed(1)},${sim.state.pos.y.toFixed(1)},${sim.state.pos.z.toFixed(1)} upright ${up().toFixed(2)}`); sane(b); expect(a.v).toBeLessThan(12);
    const r = b.driveTo({ x: sim.state.pos.x, z: sim.state.pos.z + 5, timeout: 20 }); console.log(`drive away: ${r.ok} ${r.why ?? ''}`);
  });
});

describe('time', () => {
  it('digs the same at 15, 30, 60 and 120 fps', () => {
    const v = [15, 30, 60, 120].map((f) => { const b = begin(site(), 1 / f); b.stabilise(); let sum = 0; for (let i = 0; i < 4; i++) { sum += Math.max(0, b.dig({ x: 0, z: -5.8, bottom: -0.3 - i * 0.1 }).volume); b.dump({ x: 3.6, z: -5, clear: 1.25 }); } sane(b); return +sum.toFixed(3); });
    console.log('soil dug in four cuts at 15/30/60/120 fps', v); expect(Math.max(...v) / Math.min(...v)).toBeLessThan(1.35);
  });
  it('an hour of mixed work in every sandbox leaks nothing and stays fast', () => {
    const t: number[] = [], h0 = process.memoryUsage().heapUsed / 1e6, rows: string[] = [];
    for (const biome of ['village', 'farm', 'suburb', 'quarry', 'highway', 'coast'] as const) {
      const b = begin(sandboxSite(biome)); const step = b.step.bind(b); b.step = () => { const a = performance.now(); step(); t.push(performance.now() - a); }; const from = t.length;
      for (let i = 0; b.time < 600; i++) {
        b.stabilise(); for (let k = 0; k < 4; k++) { const p = sim.state.pos, yaw = Math.atan2(rotate(sim.state.quat, { x: 0, y: 0, z: 1 }).x, rotate(sim.state.quat, { x: 0, y: 0, z: 1 }).z), at = (r: number, a: number) => ({ x: p.x - Math.sin(yaw + a) * r, z: p.z - Math.cos(yaw + a) * r }); const c = at(5.6, 0); b.dig({ ...c, bottom: sim.terrain.heightAt(c.x, c.z) - 0.35 }); b.dump({ ...at(5, 0.8), clear: p.y + 1.25 }); }
        b.stow(); b.driveTo({ x: ((i * 7) % 20) - 10, z: ((i * 11) % 20) - 10, timeout: 25 });
      }
      const s = t.slice(from).sort((x, y) => x - y); rows.push(`${biome}: median ${s[s.length >> 1].toFixed(2)}, 99% ${s[Math.floor(s.length * 0.99)].toFixed(2)}, max ${s[s.length - 1].toFixed(1)} ms, ${b.bad ?? 'clean'}, lowest ground ${sim.terrain.height.reduce((a, c) => Math.min(a, c), 0).toFixed(1)}`); sane(b);
    }
    console.log(rows.join('\n') + `\nheap ${h0.toFixed(0)} to ${(process.memoryUsage().heapUsed / 1e6).toFixed(0)} MB`);
  });
});
