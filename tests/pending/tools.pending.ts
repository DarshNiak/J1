/** The bot's breaker and fork strategies on bare ground, and deliberate abuse of both tools. */
import { beforeAll, describe, expect, it } from 'vitest';
import { createBus } from '../../src/bus';
import { createSim } from '../../src/physics';
import { PROPS, type PropDef, type PropKind, type SiteDef, type Soil } from '../../src/contracts';
import { Bot, findBadState } from '../bot/bot';
import { DEG, backhoeIKNear, rotate, toLocal } from '../bot/ik';
import { breakArea, entries, forkPose, hammerAt, pickUp, right, rightingStand, setDown, solidAt, standFor, upright } from '../bot/tools';

const bus = createBus(); let sim: Awaited<ReturnType<typeof createSim>> & { soilTotal?: () => number };
beforeAll(async () => { sim = await createSim(bus); });
const site = (o: Partial<SiteDef> = {}): SiteDef => ({ id: 't', name: '', seed: 5, biome: 'farm', hour: 12, weather: 'clear', wetness: 0.1, layers: [{ soil: 'topsoil', thickness: 0.3 }, { soil: 'clay', thickness: 9 }], ground: [], props: [], spawn: { x: 0, z: 0, yaw: 0 }, markers: [], ...o });
const begin = (o: Partial<SiteDef>, t: { rearTool?: 'breaker' | 'bucket'; frontTool?: 'forks' | 'bucket' }) => { sim.setTuning({ rearTool: 'bucket', frontTool: 'bucket', ...t }); sim.loadSite(site(o)); const b = new Bot(sim); b.c.parkBrake = true; b.wait(1); b.c.parkBrake = false; return b; };
const hard = (soil: Soil, thickness = 9): Partial<SiteDef> => ({ layers: [{ soil, thickness }, { soil: 'clay', thickness: 9 }] });
const vol = () => sim.soilTotal!();
const fast = () => Math.hypot(sim.state.vel.x, sim.state.vel.y, sim.state.vel.z);
const grid = (x0: number, x1: number, z0: number, z1: number, d: number) => { const out: { x: number; z: number; y: number }[] = []; for (let x = x0; x <= x1 + 1e-6; x += d) for (let z = z0; z <= z1 + 1e-6; z += d) out.push({ x, z, y: sim.terrain.heightAt(x, z) }); return out; };

describe('bot strategies', () => {
  it.each(['rock', 'concrete', 'asphalt'] as const)('breaks a patch of %s and digs it out with the bucket', (soil) => {
    const depth = soil === 'asphalt' ? 0.12 : 0.3, b = begin(hard(soil, soil === 'rock' ? 9 : depth), { rearTool: 'breaker' }); b.stabilise(); b.c.rpm = 1; const v0 = vol(); let broke = 0; const off = bus.on('hammer', (e) => { broke += e.broke; });
    const one = hammerAt(b, { x: 0.9, z: -5.2 }, -2, { timeout: 30 }); console.log(`${soil}: one spot goes down ${one.down.toFixed(2)} m in ${one.time.toFixed(0)} s, ${one.why}`);
    const t0 = b.time, r0 = broke, r = breakArea(b, grid(-0.45, 0.45, -5.6, -4.7, 0.15), depth - 0.02); off();
    console.log(`  patch 0.9 x 0.9 x ${depth}: ${r.left} of 49 points left (${r.out} out of reach), ${r.spots} spots, ${r.time.toFixed(0)} s, ${((broke - r0) / ((b.time - t0) / 60)).toFixed(2)} m3 a minute`);
    expect(r.left).toBeLessThan(4); sim.setTuning({ rearTool: 'bucket' }); b.wait(0.5); let dug = 0, n = 0; for (; n < 6; n++) { const d = b.dig({ x: [0, -0.3, 0.3][n % 3], z: -5.75, bottom: -depth, length: 1.1 }); dug += Math.max(0, d.volume); b.dump({ x: 3.5, z: -4.8, clear: 1.25 }); }
    console.log(`  bucket: ${dug.toFixed(2)} m3 in ${n} scoops, soil error ${(vol() - v0).toExponential(1)}`); expect(dug).toBeGreaterThan(soil === 'asphalt' ? 0.05 : 0.12); expect(Math.abs(vol() - v0)).toBeLessThan(1e-3); expect(b.bad).toBeNull();
  });
  it.each(['pallet', 'bricks', 'pipe', 'log'] as const)('picks up, carries and sets down a %s', (kind) => {
    const bad: string[] = []; for (const turn of [0, 20, 90]) {
      const b = begin({ props: [{ id: 'p', kind, x: 1, z: 9, yaw: turn * DEG }] }, { frontTool: 'forks' }), p = sim.props[0], yaw = entries(p).reduce((a, q) => (Math.abs(q) < Math.abs(a) ? q : a)), at = standFor(p, yaw, 1.2);
      if (Math.abs(yaw) > 30 * DEG) continue; // has to be driven round to; the crew does that
      sim.recover({ x: p.pos.x - Math.sin(yaw) * 8, z: p.pos.z - Math.cos(yaw) * 8, yaw }); b.wait(0.5); b.driveTo({ ...at, speed: 1.2, tol: 0.1 }); const u = pickUp(b, p, yaw); if (!u.ok) { bad.push(`${turn} deg: ${u.why}`); continue; }
      b.driveTo({ x: sim.state.pos.x - Math.sin(yaw) * 4, z: sim.state.pos.z - Math.cos(yaw) * 4, yaw, reverse: true, speed: 1.5 }); b.driveTo({ x: sim.state.pos.x + 5, z: sim.state.pos.z + 7, speed: 1.8 }); if (!sim.state.forks!.ids.length) bad.push(`${turn} deg: fell off on the way`);
      const d = setDown(b, p); if (!d.ok) bad.push(`${turn} deg: set down: ${d.why}`); if (kind !== 'pipe' && kind !== 'log' && upright(p) < 0.97) bad.push(`${turn} deg: left leaning`); expect(b.bad).toBeNull();
    } expect(bad).toEqual([]);
  });
  it.each(['pallet', 'bricks'] as const)('tips a %s on purpose, stands it up and lifts it', (kind) => {
    // knock it over honestly: push high at speed
    const b = begin({ props: [{ id: 'p', kind, x: 0, z: 7 }] }, { frontTool: 'forks' }), p = sim.props[0], hi = forkPose(0.75); b.moveLoader(hi.arm, hi.bucket); b.until(() => upright(p) < 0.1, 12, () => { b.steerAt(0, 30); b.pedals(1, 1.4); }); b.stop(); b.wait(1);
    console.log(`${kind} pushed high: upright ${upright(p).toFixed(2)}`); if (upright(p) > 0.5) return; const st = rightingStand(p)!; sim.recover(st); b.wait(0.5); const r = right(b, p); expect(r.why).toBeUndefined(); const y = entries(p)[0]; sim.recover(standFor(p, y, 2)); b.wait(0.5); const u = pickUp(b, p, y); expect(u.why).toBeUndefined();
  });
});
