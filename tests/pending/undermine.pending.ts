/** Ground cut away from under a parked machine, at once and over six seconds; and how far in the bucket can dig. */
import { expect, it } from 'vitest';
import { createBus } from '../../src/bus';
import { createSim } from '../../src/physics';
import type { SiteDef } from '../../src/contracts';
import { SPEC } from '../../src/spec';
import { Bot, findBadState } from '../bot/bot';
import { DEG, rotate } from '../bot/ik';
const site = (): SiteDef => ({ id: 'u', name: 'u', seed: 3, biome: 'farm', hour: 12, weather: 'clear', wetness: .2, layers: [{ soil: 'topsoil', thickness: .3 }, { soil: 'clay', thickness: 10 }], ground: [], props: [], spawn: { x: 0, z: 0, yaw: 0 }, markers: [] });
it('undermine', async () => {
  const bus = createBus(), sim = await createSim(bus), R = SPEC.rear.z, F = SPEC.front.z, H = SPEC.halfTrack; console.log('U axles', R, F, 'half track', H);
  const cases: [string, number, (x: number, z: number) => boolean, boolean][] = [
    ['both rear wheels 0.5', .5, (x, z) => Math.abs(z - R) < .9 && Math.abs(x) < 1.6, false], ['both rear wheels 1.2', 1.2, (x, z) => Math.abs(z - R) < .9 && Math.abs(x) < 1.6, false],
    ['both rear, legs down', 1.2, (x, z) => Math.abs(z - R) < .9 && Math.abs(x) < 1.6, true],
    ['left rear only 1.0', 1, (x, z) => Math.abs(z - R) < .7 && Math.abs(x - H) < .5, false], ['left rear only 1.0, legs down', 1, (x, z) => Math.abs(z - R) < .7 && Math.abs(x - H) < .5, true],
    ['whole left side 0.8', .8, (x, z) => x > .4 && x < 1.9 && Math.abs(z) < 4, false], ['whole left side 1.5', 1.5, (x, z) => x > .2 && x < 3.5 && Math.abs(z) < 5, false],
    ['front wheels 0.8', .8, (x, z) => Math.abs(z - F) < .7 && Math.abs(x) < 1.6, false], ['all four 1.5 m shaft', 1.5, (x, z) => Math.abs(x) < 2.2 && z > -4 && z < 4, false],
    ['left leg pad 1.0, legs down', 1, (x, z) => x > .6 && x < 3 && z < R - .9 && z > R - 2.6, true],
  ];
  for (const slow of [false, true]) for (const [what, depth, inside, legs] of cases) {
    sim.loadSite(site()); const b = new Bot(sim); let roll = 0; const off = bus.on('rollover', () => { roll++; }); b.c.parkBrake = true; b.wait(1.5); if (legs) b.stabilise(); b.c.parkBrake = true; b.wait(.5);
    const y0 = sim.state.pos.y, t = sim.terrain, h0 = Float32Array.from(t.height); let v = 0, tip = 0, hi = -9;
    const cut = (f: number) => { for (let k = 0; k < t.n; k++) for (let i = 0; i < t.n; i++) if (inside(i * t.cell - t.half, k * t.cell - t.half)) t.height[k * t.n + i] = h0[k * t.n + i] - depth * f; (t as any).rev !== undefined && (t as any).rev++; };
    const n = slow ? 360 : 1; for (let i = 0; i < n; i++) { cut((i + 1) / n); b.step(); v = Math.max(v, Math.hypot(sim.state.vel.x, sim.state.vel.y, sim.state.vel.z)); hi = Math.max(hi, sim.state.pos.y); }
    for (let i = 0; i < 300; i++) { b.step(); v = Math.max(v, Math.hypot(sim.state.vel.x, sim.state.vel.y, sim.state.vel.z)); tip = Math.max(tip, sim.state.tipRisk); hi = Math.max(hi, sim.state.pos.y); }
    const u = rotate(sim.state.quat, { x: 0, y: 1, z: 0 }).y, s = sim.state, end = Math.hypot(s.vel.x, s.vel.y, s.vel.z), a = { ...s.tilt }, y = s.pos.y;
    let out = ''; if (u > .7) { b.stow?.(); const p = { ...s.pos }; const r = b.driveTo({ x: 0, z: 12, speed: 2.5, timeout: 20 }); const q = b.driveTo({ x: 0, z: -12, reverse: true, speed: 2.5, timeout: 20 }); out = `drives out: ahead ${r.ok}, back ${q.ok}`; const w = { ...sim.state.pos }; sim.recover({ x: w.x, z: w.z, yaw: 0 }); b.wait(2); }
    else { sim.recover({ x: s.pos.x, z: s.pos.z, yaw: 0 }); b.wait(3); }
    off(); const u2 = rotate(sim.state.quat, { x: 0, y: 1, z: 0 }).y;
    expect(b.bad).toBeNull(); expect(v).toBeLessThan(8); expect(end).toBeLessThan(0.05); expect(hi - y0).toBeLessThan(1); expect(u2).toBeGreaterThan(0.95);
    console.log(`U ${slow ? 'slow' : 'sudden'} ${what}: dropped ${(y0 - y).toFixed(2)} m, pitch ${(a.pitch / DEG).toFixed(0)} roll ${(a.roll / DEG).toFixed(0)} deg, tip risk ${tip.toFixed(2)}, rollover ${roll}, peak ${v.toFixed(1)} m/s, rose ${(hi - y0).toFixed(2)}, at rest ${end < .05}, ${out}; after recovery upright ${u2.toFixed(2)} ${findBadState(sim) ?? ''}${b.bad ?? ''}`);
  }
}, 280000);
it('how close the bucket digs', async () => {
  const sim = await createSim(createBus()); for (const legs of [true, false]) { sim.loadSite(site()); const b = new Bot(sim); b.c.parkBrake = true; b.wait(1); if (legs) b.stabilise(); 
    for (let n = 0; n < 10; n++) { b.dig({ x: 0, z: -4.3, bottom: -.3 - n * .15, length: 2.2 }); b.dump({ x: 3.6, z: -4.5, clear: 1.25 }); }
    // then curl in hard by hand
    for (let n = 0; n < 6; n++) { b.moveJoints({ dipper: -125 * DEG, bucket: -60 * DEG, boom: 30 * DEG }, { timeout: 6 }); const e = b.time + 4; while (b.time < e) { b.c.boom = -1; b.c.dipper = -1; b.c.bucket = 1; b.step(); } b.c.boom = 1; b.c.dipper = b.c.bucket = 0; b.wait?.(2); b.dump({ x: 3.6, z: -4.5, clear: 1.25 }); }
    let near = -99; const t = sim.terrain, p = sim.state.pos; for (let z = -8; z < 2; z += .05) for (const x of [-.8, 0, .8]) if (-t.heightAt(x, z) > .15) near = Math.max(near, z);
    console.log(`U dug by hand, legs ${legs}: nearest edge of the hole z ${near.toFixed(2)} (rear axle ${(p.z + SPEC.rear.z).toFixed(2)}, tyre back ${(p.z + SPEC.rear.z - SPEC.rear.radius).toFixed(2)}), upright ${rotate(sim.state.quat, { x: 0, y: 1, z: 0 }).y.toFixed(2)}, moved to z ${p.z.toFixed(2)}`); }
}, 100000);
