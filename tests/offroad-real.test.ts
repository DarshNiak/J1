/** The job flow on the real physics: loading, unloading, changing trucks, and coming back from a save. The truck is set down at each goal; driving itself is tested elsewhere. */
import { beforeAll, describe, expect, it } from 'vitest';
import { createBus } from '../src/bus';
import type { OffBus, OffControls, OffSim } from '../src/offroad/contracts';
import { createOffSim } from '../src/offroad/physics';
import { buildRegion } from '../src/offroad/region';
import { fresh, parse, pack, type OffSave } from '../src/offroad/game/save';
import { MISSIONS } from '../src/offroad/game/story';
import { Work } from '../src/offroad/game/work';

const region = buildRegion(), still: OffControls = { throttle: 0, brake: 1, steer: 0, direction: 0, range: 'auto', awd: true, diffLock: false, handbrake: true, winch: 0, engineOn: true, horn: false, lights: false };
let sim: OffSim; beforeAll(async () => { sim = await createOffSim(createBus(), createBus() as unknown as OffBus); });
const run = (s: number) => { for (let t = 0; t < s; t += 1 / 30) sim.step(1 / 30, still); }, world = (save: OffSave = fresh()) => { const w = new Work(sim, save, { say() {}, done() {}, step() {}, sound() {} }); w.rebuild(undefined, region); run(1); return { w, save }; };
const near = (x: number, z: number) => { sim.recover({ x: x + 3.4, z, yaw: 0 }); run(1.2); };
describe('off-road jobs on real physics', () => {
  it('can be finished in order', () => {
    const { w, save } = world();
    for (const m of MISSIONS) {
      w.take(w.find(m.id)!);
      for (let i = 0; i < 40 && save.job; i++) {
        const s = m.steps[save.job.step], g = w.goal()!; if (s.do === 'free' && save.active !== s.vehicle) { near(g.x, g.z); expect(w.enter(s.vehicle)).toBe(true); } else if (s.do === 'free') sim.recover({ x: s.from.x, z: s.from.z - s.from.r - 8, yaw: 0 }); else near(g.x, g.z);
        const p = w.prompt(); if (p && (p.id !== 'enter' || s.do === 'enter' || /Moose/.test(g.text))) { p.run(); run(0.3); } w.update();
      }
      expect(save.job, m.id).toBeNull(); if (m.id === 'sump') save.owned.push('moose'); if (save.active === 'osei') w.enter('moose');
    }
    expect(save.done.length).toBe(MISSIONS.length); expect(sim.props.length).toBe(region.props.length);
  }, 60000);
  it('keeps a loaded truck loaded through a save, with the player in the other one', () => {
    const { w, save } = world(); save.owned.push('moose'); save.done.push('first', 'look', 'sump'); w.enter('moose'); w.take(w.find('mast')!); const g = w.goal()!; near(g.x, g.z); w.prompt()!.run(); run(0.5); expect(sim.state.cargo.length).toBe(1);
    w.enter('pike'); run(0.5); w.collect(); const before = structuredClone(save.trucks.moose), b = world(parse(JSON.stringify({ ...save, fog: pack(save.fog) }))); expect(b.save.active).toBe('pike'); expect(sim.vehicles.find((v) => v.id === 'moose')!.cargo.length).toBe(1);
    b.w.put('moose', { x: -214, z: -251, yaw: 0 }); b.w.tend('moose', () => { sim.setFuel(99); sim.setDamage(0); }); run(0.5); const m = sim.vehicles.find((v) => v.id === 'moose')!; expect(m.cargo.length).toBe(1); expect(m.fuel).toBeCloseTo(99, 0); expect(m.damage).toBe(0); expect(b.save.trucks.moose.x).toBeCloseTo(-214, 0); expect(b.save.active).toBe('pike'); expect(sim.state.spec.id).toBe('pike'); b.w.put('moose', { x: before.x, z: before.z, yaw: before.yaw });
    const at = b.w.where('moose')!.pos; expect(Math.hypot(at.x - before.x, at.z - before.z)).toBeLessThan(1);
  }, 30000);
  it('offers to load exactly when the crane can reach, and otherwise says to back up', () => {
    const { w, save } = world(); save.owned.push('moose'); save.done.push('first', 'look', 'sump'); w.enter('moose'); w.take(w.find('mast')!); let yes = 0, tip = 0; const c = save.job!.crates;
    for (let a = 0; a < 12; a++) for (const d of [5.5, 6.5, 7.5, 8.5, 9.5]) {
      const p = { x: 90, z: -150 }; for (const q of c) { sim.unstrap(q.id); sim.removeProp(q.id); } sim.recover({ x: p.x, z: p.z, yaw: 0 }); const st = sim.state.pos, h = a * Math.PI / 6;
      sim.addProp({ id: c[0].id, kind: 'pallet', x: st.x + Math.sin(h) * d, z: st.z + Math.cos(h) * d }); sim.addProp({ id: c[1].id, kind: 'pallet', x: -250, z: 250 }); const o = w.prompt(), t = w.tip();
      if (o?.id === 'load') { yes++; expect(t).toBeNull(); expect(sim.strap(c[0].id), `${d} m at ${a * 30} degrees`).toBe(true); } else { tip++; expect(t?.id).toBe('back'); }
    }
    expect(yes).toBeGreaterThan(20); expect(tip).toBeGreaterThan(8);
  }, 30000);
});
