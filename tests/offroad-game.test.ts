import { describe, expect, it } from 'vitest';
import { createBus } from '../src/bus';
import type { OffBus } from '../src/offroad/contracts';
import { buildRegion } from '../src/offroad/region';
import { VEHICLES } from '../src/offroad/vehicles';
import { fill, fuelFor, priceOf, repairCost, specOf } from '../src/offroad/game/economy';
import { GROUND_KEY, OFF_KEY, fresh, load, loadGround, parse, reveal, seen, store, storeGround, type OffSave } from '../src/offroad/game/save';
import { MISSIONS, PEOPLE, RUNS, delivery } from '../src/offroad/game/story';
import { Work } from '../src/offroad/game/work';
import { fakeOffSim } from './offroad-fakes';

const region = buildRegion();
const world = (save: OffSave = fresh()) => { const sim = fakeOffSim(createBus() as unknown as OffBus), log: string[] = [], work = new Work(sim, save, { say: (s) => log.push(s.text), done: (m) => log.push(`done ${m.id}`), step: () => log.push('step'), sound() {} }); work.rebuild(undefined, region); return { sim, work, save, log }; };
const disk = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
/** Follows the goal arrow and presses the action button, as a player who trusts the HUD would. */
function play(w: ReturnType<typeof world>, id: string) {
  const m = w.work.find(id)!; w.work.take(m);
  for (let i = 0; i < 60 && w.save.job; i++) {
    const g = w.work.goal()!; expect(g, id).toBeTruthy(); expect(Number.isFinite(g.x + g.z) && g.text.length > 3).toBe(true);
    if (w.sim.active === 'moose' || !/bog|Sump/.test(g.text)) w.sim.go(g.x, g.z); else w.sim.go(g.x, g.z);
    const s = m.steps[w.save.job.step]; if (s.do === 'free' && w.sim.active !== s.vehicle) w.sim.move(s.vehicle, s.from.x, s.from.z - s.from.r - 3);
    w.work.prompt()?.run(); w.work.update();
  }
  expect(w.save.job, id).toBeNull();
  if (id === 'sump') w.save.owned.push('moose'); if (w.sim.active === 'osei') w.work.enter('moose');
}
describe('off-road work', () => {
  it('can be played from first to last by following the arrow', () => {
    const w = world(); for (const m of MISSIONS) { expect(w.work.next!.id).toBe(m.id); play(w, m.id); } expect(w.work.next).toBeNull(); expect(w.save.cash).toBe(200 + MISSIONS.reduce((a, m) => a + m.pay, 0)); expect(w.save.scouted.length).toBe(3);
    for (let i = 0; i < 8; i++) { const r = w.work.runs; expect(r.length).toBe(4); expect(new Set(r.map((m) => m.id)).size).toBe(4); play(w, r[i % 4].id); } expect(w.save.runs).toBe(8);
    expect(w.sim.props.length).toBe(region.props.length); // no crates left behind
  });
  it('points at real places and speaks briefly', () => {
    const ids = new Set(region.places.map((p) => p.id)); expect(MISSIONS.length).toBeGreaterThanOrEqual(8);
    for (const m of [...MISSIONS, ...Array.from({ length: RUNS }, (_, i) => delivery(i, 300))]) {
      if (m.cargo) expect(ids.has(m.cargo.from) && ids.has(m.cargo.to)).toBe(true); for (const s of m.steps) for (const q of ['at', 'tower', 'to'] as const) { const v = (s as Record<string, unknown>)[q]; if (typeof v === 'string') expect(ids.has(v), v).toBe(true); }
      for (const l of [...m.brief, ...m.done, ...m.steps.flatMap((s) => s.say ?? [])]) { expect(l.text.length, l.text).toBeLessThan(190); expect(l.text).not.toMatch(/[\u2014\u2013]/); expect(PEOPLE[l.who]).toBeTruthy(); }
    }
    expect(delivery(0, 400).pay).toBeGreaterThan(delivery(0, 200).pay);
  });
  it('sends a second load when the first is lost, and lets a job go', () => {
    const w = world(); w.save.done.push('first', 'look', 'sump'); w.save.owned.push('moose'); w.work.take(w.work.find('mast')!); expect(w.work.goal()!.text).toMatch(/Fetch the Moose/);
    w.sim.go(0, -70); w.work.enter('moose'); const g = w.work.goal()!; w.sim.go(g.x, g.z); w.work.prompt()!.run(); expect(w.sim.state.cargo.length).toBe(1); w.sim.go(100, 50); const id = w.sim.state.cargo[0]; w.sim.unstrap(id); expect(w.work.lost().length).toBe(1);
    expect(w.work.goal()).toMatchObject({ x: 100, z: 50 }); w.work.reload(); expect(w.work.lost().length).toBe(0); w.work.drop(); expect(w.sim.props.length).toBe(region.props.length); expect(w.work.goal()).toBeNull();
  });
  it('comes back from a save with trucks, load and job in place', () => {
    const w = world(); w.save.done.push('first', 'look', 'sump'); w.save.owned.push('moose'); w.work.take(w.work.find('mast')!); w.sim.go(0, -70); w.work.enter('moose'); const g = w.work.goal()!; w.sim.go(g.x, g.z); w.work.prompt()!.run(); w.sim.go(50, -60, 0.7); w.work.enter('pike'); w.sim.setFuel(21); w.work.collect();
    const d = disk(); store(d, w.save); const b = world(load(d)); expect(b.save).toEqual(w.save); expect(b.sim.active).toBe('pike'); expect(b.sim.state.fuel).toBeCloseTo(21); const moose = b.sim.vehicles.find((v) => v.id === 'moose')!; expect(moose.cargo.length).toBe(1); expect(moose.pos.x).toBeCloseTo(50); expect(b.work.mission!.id).toBe('mast');
  });
  it('recovers onto firm dry track, clear of other trucks', () => { const w = world(); for (const p of [{ x: 0, z: -70 }, { x: -95, z: 48 }, { x: 98, z: 52 }, { x: 300, z: 300 }]) { const s = w.work.safe(p), v = Math.round((s.z + 320) / 2) * region.n + Math.round((s.x + 320) / 2); expect(Number.isNaN(region.water[v]) && region.mud[v] <= 0.12).toBe(true); expect(Math.hypot(s.x - p.x, s.z - p.z)).toBeLessThan(p.x === 300 ? 180 : 60); } });
});
describe('off-road fuel', () => {
  it('measures the road to the nearest fuel, and recovery covers it without filling the tank', () => {
    const w = world(); const at = (x: number, z: number) => { w.sim.go(x, z); return w.work.toFuel(); }; expect(at(205, -240)).toBeLessThan(25); expect(at(-215, -250)).toBeLessThan(25); const farm = at(-234, 110), camp = at(168, 178), mill = at(-138, 234), top = at(12, 146);
    for (const m of [farm, camp, mill, top]) { expect(m).toBeGreaterThan(380); expect(m).toBeLessThan(1000); expect(fuelFor(VEHICLES.moose, m)).toBeGreaterThan(m * 0.055 + 5); expect(fuelFor(VEHICLES.moose, m)).toBeLessThan(90); expect(fuelFor(VEHICLES.pike, m)).toBeGreaterThan(m * 0.006 + 5); expect(fuelFor(VEHICLES.pike, m)).toBeLessThan(18); }
  });
});
describe('off-road save', () => {
  it('survives rubbish and keeps what makes sense', () => { for (const r of [null, '', '{', '[]', '7', '{"trucks":5,"job":{"id":"nope"},"fog":"!!","cash":-4,"active":"x"}']) { const s = parse(r); expect(s.active).toBe('pike'); expect(s.job).toBeNull(); expect(s.cash).toBeGreaterThanOrEqual(0); } expect(parse('{"cash":77,"done":["first","zzz"]}')).toMatchObject({ cash: 77, done: ['first'] }); });
  it('uses its own keys and never the backhoe save', () => {
    const d = disk(); d.setItem('backhoe-sim', 'precious'); const s = fresh(); s.cash = 5; expect(store(d, s)).toBe(true); storeGround(d, new Uint8Array([9, 8, 7])); expect([...loadGround(d)!]).toEqual([9, 8, 7]); expect([...d.m.keys()].sort()).toEqual(['backhoe-sim', OFF_KEY, GROUND_KEY].sort()); expect(d.m.get('backhoe-sim')).toBe('precious');
    const full = { ...d, setItem: (k: string, v: string) => { if (k === GROUND_KEY) throw new Error('full'); d.setItem(k, v); } }; expect(storeGround(full, new Uint8Array(9))).toBe(false); expect(store(full, s)).toBe(true); expect(load(full).cash).toBe(5);
    // no room for progress: the ruts make way, and only then is it a failure
    const tight = { ...d, setItem: (k: string, v: string) => { if (d.m.has(GROUND_KEY)) throw new Error('full'); d.setItem(k, v); } }; storeGround(d, new Uint8Array(9)); expect(store(tight, { ...s, cash: 6 })).toBe(true); expect(load(tight).cash).toBe(6);
    expect(store({ ...d, setItem: () => { throw new Error('full'); } }, s)).toBe(false); expect(store(undefined, s)).toBe(false); expect(d.m.get('backhoe-sim')).toBe('precious');
  });
  it('lifts fog in a circle and remembers it', () => { const s = fresh(); expect(seen(s.fog, 0, 0)).toBe(false); expect(reveal(s.fog, 0, 0, 40)).toBe(true); expect(reveal(s.fog, 0, 0, 40)).toBe(false); expect(seen(s.fog, 20, -20)).toBe(true); expect(seen(s.fog, 80, 0)).toBe(false); const d = disk(); store(d, s); expect(seen(load(d).fog, 20, -20)).toBe(true); });
});
describe('off-road money', () => {
  it('never leaves a broke player dry or unrepaired', () => { expect(fill(0, 0, 70)).toEqual({ litres: 15, cost: 0 }); expect(fill(0, 0, 210).litres).toBe(42); expect(fill(1e6, 10, 70)).toEqual({ litres: 60, cost: 96 }); expect(fill(16, 20, 70).litres).toBeCloseTo(10); expect(repairCost('moose', 0)).toBe(0); expect(priceOf('moose', 100)).toBe(150); });
  it('turns parts into truck numbers without touching the originals', () => { const t = { ...fresh().trucks.pike, ups: ['snorkel' as const, 'winch' as const, 'tank' as const], tyres: 'mud' as const }, s = specOf('pike', t); expect(s.intake).toBeCloseTo(VEHICLES.pike.intake + 0.35); expect(s.winch.length).toBe(34); expect(s.tank).toBe(105); expect(s.tyre.mud).toBe(1); expect(VEHICLES.pike.intake).toBe(0.95); });
});
