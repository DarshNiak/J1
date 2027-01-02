import { describe, expect, it } from 'vitest';
import { createBus } from '../src/bus';
import { PROPS } from '../src/contracts';
import { SPEC } from '../src/spec';
import { BUCKETS, PAINTS, TYRES, UPGRADES, applyResult, chapterState, invoice, jobOpen, jobsIn, nextJob, repairCost, stars, tuningOf, type Outcome, type UpgradeId } from '../src/career/economy';
import { JOBS, MENU_SITE, SANDBOX_BIOMES, sandboxSite } from '../src/career/jobs';
import { bodyOf, gauge, stationsNeeded } from '../src/career/objectives';
import { JobRun } from '../src/career/run';
import { nearestSpot, spotsFor } from '../src/career/spots';
import { SAVE_KEY, SAVE_VERSION, freshSave, loadSave, parseSave, resetSave, writeSave, type Save } from '../src/career/save';
import { CAST, CHAPTERS, TITLE } from '../src/career/story';
import { TIPS, tipText } from '../src/career/tips';
import { inShape, markerOf, toLocal, toWorld, type JobDef, type Objective } from '../src/career/types';
import { lettering } from '../src/ui/lettering';
import { fakeSim, recordBus } from './career-fakes';

const job = (id: string) => JOBS.find((j) => j.id === id)!;
const sites = [...JOBS.map((j) => j.site), MENU_SITE, ...SANDBOX_BIOMES.map((b) => sandboxSite(b.biome))];

describe('job data', () => {
  it('has at least 15 jobs over all six biomes with unique ids', () => {
    expect(JOBS.length).toBeGreaterThanOrEqual(15);
    expect(new Set(JOBS.map((j) => j.id)).size).toBe(JOBS.length);
    expect(new Set(JOBS.map((j) => j.site.biome)).size).toBe(6);
    for (const c of CHAPTERS) { expect(jobsIn(c.n).length).toBe(c.n === 1 ? 3 : 4); for (const j of jobsIn(c.n)) expect(j.site.biome).toBe(c.biome); }
  });
  it.each(sites.map((s) => [s.id, s] as const))('site %s is valid', (_id, s) => {
    const ids = [...s.props.map((q) => q.id), ...s.markers.map((q) => q.id)];
    expect(ids.filter((q, i) => ids.indexOf(q) !== i)).toEqual([]);
    expect(s.layers.length).toBeGreaterThan(0);
    for (const q of [...s.props, s.spawn, ...s.markers.map((m) => m.shape)]) { expect(Math.abs(q.x)).toBeLessThan(38); expect(Math.abs(q.z)).toBeLessThan(38); }
    for (const q of s.props) {
      const l = toLocal({ type: 'rect', x: q.x, z: q.z, hx: 1, hz: 1, yaw: q.yaw }, s.spawn.x, s.spawn.z), b = PROPS[q.kind].half;
      if (!q.kind.startsWith('buried')) expect(Math.abs(l.u) > b[0] + 1.3 || Math.abs(l.v) > b[2] + 1.3, `${q.id} is on the spawn point`).toBe(true);
      // nothing solid standing in a dig, grade or dump area
      for (const m of s.markers) if (['dig', 'grade', 'park'].includes(m.kind) && !q.kind.startsWith('buried')) expect(inShape(m.shape, q.x, q.z, 0.3), `${q.id} stands in ${m.id}`).toBe(false);
    }
  });
  it.each(JOBS.map((j) => [j.id, j] as const))('job %s is achievable and written up', (_id, j) => {
    expect(j.par).toBeGreaterThanOrEqual(120); expect(j.par).toBeLessThanOrEqual(720);
    if (j.timeLimit) expect(j.timeLimit).toBeGreaterThan(j.par * 1.7);
    const st = [...new Set(j.objectives.map((o) => o.stage))];
    expect(st).toEqual(st.map((_, i) => i + 1));
    for (const o of j.objectives) {
      if ('marker' in o) markerOf(j.site, o.marker);
      if ('depth' in o) { expect(o.depth).toBeLessThan(2); expect(markerOf(j.site, o.marker).depth).toBe(o.depth); }
      if ('props' in o) { for (const q of o.props) expect(j.site.props.some((r) => r.id === q)).toBe(true); if (o.kind === 'place') expect(o.count).toBeLessThanOrEqual(o.props.length); for (const q of o.props) expect(PROPS[j.site.props.find((r) => r.id === q)!.kind].mass).toBeGreaterThan(0); }
      if (o.kind === 'load') expect(j.site.props.find((r) => r.id === o.prop)!.kind).toBe('truck');
    }
    for (const r of j.radio) expect(st).toContain(r.stage);
    for (const t of j.tips) { expect(st).toContain(t.stage); expect(TIPS[t.tip]).toBeTruthy(); }
    for (const l of [...j.brief, ...j.done, ...j.radio.map((r) => r.line)]) { expect(CAST[l.who]).toBeTruthy(); expect(l.text).not.toMatch(/\u2014/); expect(l.text.length).toBeLessThan(190); }
  });
  it('has enough soil in the heaps for every load job', () => {
    for (const j of JOBS) for (const o of j.objectives) if (o.kind === 'load') {
      const kg = j.site.ground.reduce((a, g) => a + (g.type === 'pile' && g.shape.type === 'circle' ? (Math.PI * g.shape.r ** 2 * g.height) / 3 : 0), 0) * 1400;
      expect(kg / 1000, j.id).toBeGreaterThan(o.tonnes * 1.2);
    }
  });
  it('keeps buried services clear of every dig', () => {
    for (const j of JOBS) for (const q of j.site.props) if (q.kind.startsWith('buried')) {
      const [hx, , hz] = PROPS[q.kind].half;
      for (const m of j.site.markers) if (m.kind === 'dig') for (let u = -hx; u <= hx; u += 0.25) {
        const w = toWorld({ type: 'rect', x: q.x, z: q.z, hx, hz, yaw: q.yaw }, u, 0);
        expect(inShape(m.shape, w.x, w.z, 0.3), `${j.id}: ${q.id} under ${m.id}`).toBe(false);
      }
    }
  });
  it('the title can be drawn in the sign lettering', () => { expect(lettering(TITLE).ratio).toBeGreaterThan(3); for (const j of JOBS) for (const ch of j.title.toUpperCase().replace(/ /g, '')) expect(lettering(ch).svg, ch).toMatch(/d="M/); });
});

/** Puts the fake world into the state an objective asks for. */
function satisfy(sim: ReturnType<typeof fakeSim>, j: JobDef, o: Objective) {
  const s = sim.state, t = sim.terrain;
  switch (o.kind) {
    case 'drive': case 'park': { const m = markerOf(j.site, o.marker).shape; s.pos.x = m.x; s.pos.z = m.z; s.speed = 0; if (o.kind === 'park' && o.yaw !== undefined) s.quat = { x: 0, y: Math.sin(o.yaw / 2), z: 0, w: Math.cos(o.yaw / 2) }; break; }
    case 'pose': if (o.pose === 'seatDig') s.seat = 'dig'; else if (o.pose === 'seatDrive') s.seat = 'drive'; else s.stabL = s.stabR = o.pose === 'stabsDown' ? 0.8 : 0; break;
    case 'trench': case 'pit': case 'break': sim.dig(o.marker, o.depth); break;
    case 'level': { const m = markerOf(j.site, o.marker).shape; for (let k = 0; k < t.n; k++) for (let i = 0; i < t.n; i++) if (inShape(m, i * t.cell - t.half, k * t.cell - t.half, 0.3)) t.height[k * t.n + i] = o.level === 'original' ? t.original[k * t.n + i] : o.level; break; }
    case 'heap': sim.dig(o.marker, -0.3, 0); break;
    case 'load': sim.props.find((q) => q.def.id === o.prop)!.loadMass = o.tonnes * 1000; break;
    case 'place': { const m = markerOf(j.site, o.marker).shape; for (const id of o.props) { const q = sim.props.find((r) => r.def.id === id)!; q.pos.x = m.x; q.pos.z = m.z; q.pos.y = o.below ? -o.below - 0.35 : 0; } break; }
    case 'clear': for (const id of o.props) sim.props.find((r) => r.def.id === id)!.pos.x = 39; break;
  }
}
const start = (id: string) => {
  const sim = fakeSim(), { bus, log } = recordBus(createBus), j = job(id), seen: number[] = [];
  sim.loadSite(j.site); const run = new JobRun(j, sim, bus, (s) => seen.push(s));
  const tick = (sec: number) => { for (let i = 0; i < sec * 30; i++) run.update(1 / 30); };
  return { sim, bus, log, j, run, tick, seen };
};

describe('objectives', () => {
  it.each(JOBS.map((j) => j.id))('%s starts unfinished, then completes stage by stage', (id) => {
    const { sim, run, tick, log, j, seen } = start(id);
    tick(2);
    expect(run.state).toBe('running'); expect(run.stage).toBe(1); expect(run.progress).toBeLessThan(0.75);
    expect(run.markers.length + +(j.objectives[0].kind === 'pose')).toBeGreaterThan(0);
    for (let st = 1; st <= run.stages; st++) { expect(run.stage).toBe(st); for (const o of j.objectives) if (o.stage === st) satisfy(sim, j, o); tick(1.5); }
    expect(run.state).toBe('done'); expect(run.progress).toBe(1); expect(seen.length).toBe(run.stages - 1);
    expect(log.filter((l) => l === 'objectiveDone').length).toBe(j.objectives.length);
  });
  it('a shallow, half-length or off-line trench does not pass, and progress says so', () => {
    const { sim, run, tick } = start('ditch');
    sim.dig('tr', 0.5); tick(2);
    expect(run.state).toBe('running'); expect(run.rows[0].read.progress).toBeLessThan(0.4); expect(run.rows[0].read.text).toBe('0% at depth');
    const { terrain: t } = sim;
    for (let k = 0; k < t.n; k++) for (let i = 0; i < t.n; i++) { const x = i * t.cell - t.half, z = k * t.cell - t.half; t.height[k * t.n + i] = Math.abs(x) < 0.5 && z > -8.5 && z < -5 ? -0.95 : 0; }
    tick(2);
    expect(run.state).toBe('running'); expect(run.rows[0].read.progress).toBeGreaterThan(0.3); expect(run.rows[0].read.progress).toBeLessThan(0.7);
  });
  it('a stage must hold: soil sliding back in undoes it', () => {
    const { sim, run, tick } = start('ditch');
    sim.dig('tr', 0.95); tick(0.4); sim.dig('tr', 0.3); tick(2);
    expect(run.state).toBe('running');
  });
  it('overdigging completes but costs accuracy', () => {
    const a = start('footings'), b = start('footings');
    for (const [r, d] of [[a, 0.02], [b, 0.55]] as const) { const want = (r.j.objectives[0] as { depth: number }).depth + d; r.sim.dig('f1', want); r.sim.dig('f2', want); r.tick(2); expect(r.run.state).toBe('done'); }
    expect(a.run.outcome().accuracy).toBe(1); expect(b.run.outcome().accuracy).toBeLessThan(0.5);
  });
  it('parking needs the right way round and a stop', () => {
    const sim = fakeSim(), j = job('yard'); sim.loadSite(j.site);
    const g = gauge(j.objectives[3], j.site, sim); satisfy(sim, j, j.objectives[3]);
    expect(g(sim).done).toBe(true);
    sim.state.speed = -1; expect(g(sim).text).toBe('Now stop'); sim.state.speed = 0;
    sim.state.quat = { x: 0, y: -Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }; expect(g(sim).text).toBe('Wrong way round'); expect(g(sim).done).toBe(false);
  });
  it('a pipe lying beside the trench is not laid', () => {
    const { sim, run, tick, j } = start('culvert');
    satisfy(sim, j, j.objectives[0]); tick(1.5); expect(run.stage).toBe(2);
    const q = sim.props.find((r) => r.def.id === 'pipe')!; q.pos.x = 0; q.pos.y = 0.05; tick(1.5); expect(run.stage).toBe(2);
    q.pos.y = -0.6; tick(1.5); expect(run.stage).toBe(3);
  });
});

describe('tester findings', () => {
  const setup = (id: string) => { const sim = fakeSim(), j = job(id); sim.loadSite(j.site); const run = new JobRun(j, sim, createBus()); return { sim, j, run, tick: (n = 10) => { for (let i = 0; i < n; i++) run.update(0.1); } }; };
  it('every trench forgives one shallow station', () => { for (let n = 5; n < 60; n++) { expect(stationsNeeded(n)).toBeLessThan(n); expect(stationsNeeded(n) / n).toBeGreaterThanOrEqual(0.8); } expect(stationsNeeded(9)).toBe(8); });
  it('a nearly finished dig points at the shallow end, and 100% is only shown when done', () => {
    for (const j of JOBS) for (const o of j.objectives) if (o.kind === 'trench' || o.kind === 'pit') {
      const sim = fakeSim(); sim.loadSite(j.site); const g = gauge(o, j.site, sim), s = markerOf(j.site, o.marker).shape, t = sim.terrain;
      sim.dig(o.marker, o.depth); expect(g(sim), j.id).toMatchObject({ done: true, text: '100% at depth', short: undefined });
      if (s.type !== 'rect') continue;
      for (let k = 0; k < t.n; k++) for (let i = 0; i < t.n; i++) if (toLocal(s, i * t.cell - t.half, k * t.cell - t.half).v > s.hz * 0.4) t.height[k * t.n + i] = t.original[k * t.n + i] - o.depth + 0.2;
      const r = g(sim); expect(r.done, j.id).toBe(false); expect(parseInt(r.text), j.id).toBeLessThan(100);
      expect(r.short!.length, j.id).toBeGreaterThan(0); for (const q of r.short!) { expect(toLocal(s, q.x, q.z).v, j.id).toBeGreaterThan(0); expect(q.left).toBeGreaterThan(0); }
      const spots = spotsFor(j), id = nearestSpot(spots, r.short![0])!, m = spots.find((q) => q.id === id)!; expect(Math.hypot(m.shape.x - r.short![0].x, m.shape.z - r.short![0].z), j.id).toBeLessThan(0.35);
    }
  });
  it('the run keeps one spot until it is dug, and then drops it', () => {
    const { sim, run, tick, j } = setup('main'), s = markerOf(j.site, 'l').shape as { x: number; z: number; hz: number }, t = sim.terrain;
    sim.dig('l', 0.8); sim.dig('r', 0.8); for (let k = 0; k < t.n; k++) for (let i = 0; i < t.n; i++) { const x = i * t.cell - t.half, z = k * t.cell - t.half; if (Math.abs(x - s.x) < 0.6 && z > s.z + 0.4 && z < s.z + 1.5) t.height[k * t.n + i] = t.original[k * t.n + i] - 0.5; }
    tick(); expect(run.state).toBe('running'); expect(run.spot!.z).toBeGreaterThan(s.z); expect(Math.abs(run.spot!.x - s.x)).toBeLessThan(0.3); const at = run.spot; tick(5); expect(run.spot).toBe(at);
    sim.dig('l', 0.8); tick(); expect(run.spot).toBeNull(); expect(run.state).toBe('done');
  });
  it('the culvert trench is clearly longer than the pipe, and any of the pipes counts', () => {
    const { sim, j } = setup('culvert'), s = markerOf(j.site, 'tr').shape as { hz: number; x: number; z: number }, len = PROPS.pipe.half[0] * 2;
    expect(s.hz * 2 - len).toBeGreaterThanOrEqual(0.9);
    const o = j.objectives.find((q) => q.id === 'p')!, g = gauge(o, j.site, sim), pipes = sim.props.filter((q) => q.def.kind === 'pipe'); expect(pipes.length).toBe(3);
    for (const q of pipes) { const was = { ...q.pos }; expect(g(sim).done).toBe(false); Object.assign(q.pos, { x: s.x, z: s.z, y: -0.6 }); expect(g(sim).done, q.def.id).toBe(true); Object.assign(q.pos, was); }
  });
  it('a pipe counts however far it has rolled, and not while it is still on top', () => {
    const { sim, j } = setup('culvert'), s = markerOf(j.site, 'tr').shape, g = gauge(j.objectives.find((q) => q.id === 'p')!, j.site, sim), pipe = sim.props.find((q) => q.def.id === 'pipe')!, r = PROPS.pipe.half[1];
    const lay = (a: number, centre: number) => { // rolled by a about its own axis; pos is the base centre and goes round with it
      pipe.quat = { x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2) }; pipe.pos = { x: s.x, y: centre - Math.cos(a) * r, z: s.z - Math.sin(a) * r };
      const b = bodyOf(pipe); expect(b.base).toBeCloseTo(centre - r, 5); expect(Math.hypot(b.x - s.x, b.z - s.z)).toBeLessThan(1e-6);
    };
    for (let a = 0; a < 6.28; a += 0.4) { lay(a, -0.4); expect(g(sim).done).toBe(true); lay(a, r); expect(g(sim).done).toBe(false); }
  });
  it('a pipe with one end up on the bank does not count, and the reading says why', () => {
    const { sim, j } = setup('culvert'), s = markerOf(j.site, 'tr').shape, g = gauge(j.objectives.find((q) => q.id === 'p')!, j.site, sim), pipe = sim.props.find((q) => q.def.id === 'pipe')!, r = PROPS.pipe.half[1];
    const lay = (tilt: number, centre: number, roll = 0) => { // along world z, tilted up at one end, then rolled about its own axis
      const mul = (a: number[], b: number[]) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
      const H = Math.SQRT1_2, [x, y, z, w] = mul(mul([0, H, 0, H], [0, 0, Math.sin(tilt / 2), Math.cos(tilt / 2)]), [Math.sin(roll / 2), 0, 0, Math.cos(roll / 2)]);
      pipe.quat = { x, y, z, w }; pipe.pos = { x: s.x - 2 * (x * y - w * z) * r, y: centre - (1 - 2 * (x * x + z * z)) * r, z: s.z - 2 * (y * z + w * x) * r };
      expect(bodyOf(pipe).top).toBeCloseTo(centre + 1.5 * Math.abs(Math.sin(tilt)) + r * Math.cos(tilt), 4);
    };
    for (const roll of [0, 1.3, 3.1]) {
      lay(0, -0.4, roll); expect(g(sim)).toMatchObject({ done: true, why: undefined }); lay(0.08, -0.4, roll); expect(g(sim).done).toBe(true); // flat enough, all below ground
      for (const tilt of [0.35, -0.35]) { lay(tilt, -0.1, roll); const q = g(sim); expect(q.done).toBe(false); expect(q.text).toBe('Sticking up'); expect(q.why).toBeTruthy(); }
    }
  });
  it('steps that have not started are never crossed out', () => {
    const { sim, run, tick } = setup('drain'); tick(); expect(run.finished).toEqual([]); expect(run.rows.some((r) => r.read.done)).toBe(false);
    sim.state.seat = 'dig'; tick(); expect(run.stage).toBe(2); expect(run.finished).toEqual(['s']);
  });
});

describe('signing off', () => {
  const rough = (polish: boolean) => {
    const sim = fakeSim(), j = job('reinstate'); sim.loadSite(j.site);
    const run = new JobRun(j, sim, createBus(), () => {}, polish), t = sim.terrain, set = (e: number) => { const m = markerOf(j.site, 'fill').shape; for (let k = 0; k < t.n; k++) for (let i = 0; i < t.n; i++) if (inShape(m, i * t.cell - t.half, k * t.cell - t.half)) t.height[k * t.n + i] = e; };
    return { run, set, tick: () => { for (let i = 0; i < 60; i++) run.update(1 / 30); } };
  };
  it('lets the player keep tidying until the accuracy star, or sign off early', () => {
    const a = rough(true); a.set(0.13); a.tick(); expect(a.run.state).toBe('running'); expect(a.run.ready).toBe(true);
    a.set(0.4); a.tick(); expect(a.run.ready).toBe(false); a.run.signOff(); expect(a.run.state).toBe('running');
    a.set(0.02); a.tick(); expect(a.run.state).toBe('done');
    const b = rough(true); b.set(0.13); b.tick(); b.run.signOff(); expect(b.run.state).toBe('done');
    const c = rough(false); c.set(0.13); c.tick(); expect(c.run.state).toBe('done');
  });
});

describe('failing and scoring', () => {
  it('a service strike fails a strikeFails job and only costs money elsewhere', () => {
    const a = start('cable'); a.bus.emit('utilityStrike', { propId: 'cab1', kind: 'buried_cable', pos: { x: 0, y: 0, z: 0 } });
    expect(a.run.state).toBe('failed'); expect(a.log).toContain('jobFail');
    const b = start('ditch'); b.bus.emit('utilityStrike', { propId: 'x', kind: 'buried_cable', pos: { x: 0, y: 0, z: 0 } });
    expect(b.run.state).toBe('running'); expect(b.run.outcome().strikes).toBe(1);
  });
  it('timed jobs fail at the limit', () => { const a = start('main'), limit = JOBS.find((j) => j.id === 'main')!.timeLimit!; a.tick(limit - 1); expect(a.run.state).toBe('running'); a.tick(2); expect(a.run.state).toBe('failed'); });
  it('a rollover stops the clock until recovered', () => {
    const a = start('haul'); a.bus.emit('rollover', {}); expect(a.run.state).toBe('overturned');
    a.tick(5); expect(a.run.seconds).toBe(0); a.run.recover(); expect(a.run.state).toBe('running'); expect(a.sim.recovered).toBe(1);
    const o = a.run.outcome(); expect(o).toMatchObject({ rollovers: 1, recoveries: 1 });
  });
  it('knocks on walls hurt, digging and pushing logs do not', () => {
    const a = start('storm'), hit = (x: 'machine' | 'bucket', b: 'ground' | 'prop' | 'static', energy: number) => { a.tick(1); a.bus.emit('impact', { pos: { x: 0, y: 0, z: 0 }, energy, a: x, b, kind: b === 'static' ? 'house' : 'log' }); };
    hit('bucket', 'ground', 50000); hit('bucket', 'prop', 50000); expect(a.run.damage).toBe(0);
    hit('machine', 'static', 15000); expect(a.run.damage).toBeGreaterThan(2); expect(a.run.claims).toBeGreaterThan(0);
  });
  it('dispose stops listening', () => { const a = start('ditch'); a.run.dispose(); a.bus.emit('rollover', {}); expect(a.run.state).toBe('running'); });
});

const good = (j: JobDef): Outcome => ({ seconds: j.par * 0.9, litres: 1, damage: 0, claims: 0, strikes: 0, rollovers: 0, recoveries: 0, accuracy: 1 });
const awful = (j: JobDef): Outcome => ({ seconds: j.par * 4, litres: 90, damage: 55, claims: 900, strikes: 4, rollovers: 3, recoveries: 5, accuracy: 0 });

describe('economy', () => {
  it('five stars for clean work, one for a mess', () => { expect(stars(job('ditch'), good(job('ditch'))).filter((l) => l.got).length).toBe(5); expect(stars(job('ditch'), awful(job('ditch'))).filter((l) => l.got).length).toBe(1); });
  it('finished work always pays and the lines add up', () => { for (const j of JOBS) for (const o of [good(j), awful(j)]) for (const replay of [false, true]) { const p = invoice(j, o, 1, replay, 0); expect(p.total).toBeGreaterThan(0); expect(p.lines.reduce((a, l) => a + l.amount, 0)).toBe(p.total); } });
  it('opens chapters with one job skipped, and needs the ticket', () => {
    const s = freshSave(), done = (id: string) => { s.jobs[id] = { stars: 1, best: 1, plays: 1 }; };
    expect(jobOpen(s, job('yard'))).toBe(true); expect(jobOpen(s, job('lane'))).toBe(false); expect(chapterState(s, 2)).toBe('locked');
    done('yard'); expect(jobOpen(s, job('drain'))).toBe(true); done('drain'); expect(chapterState(s, 2)).toBe('open');
    done('ditch'); done('stone'); expect(chapterState(s, 3)).toBe('licence'); expect(jobOpen(s, job('footings'))).toBe(false); s.licences.push('services'); expect(jobOpen(s, job('footings'))).toBe(true);
  });
  /** Plays to the end. `spend` empties the purse at every chance, the worst case for affording a ticket. */
  const career = (play: (j: JobDef) => Outcome, spend: boolean) => {
    const s = freshSave(); let plays = 0, minCash = Infinity;
    const shop = () => {
      for (const u of Object.keys(UPGRADES) as UpgradeId[]) { const n = UPGRADES[u].steps[s.upgrades[u]]; if (n && s.cash >= n.price) { s.cash -= n.price; s.upgrades[u]++; } }
      for (const q of PAINTS) if (!s.paints.includes(q.id) && s.cash >= q.price) { s.cash -= q.price; s.paints.push(q.id); }
    };
    while (Object.keys(s.jobs).length < JOBS.length && plays < 400) {
      for (const c of CHAPTERS) if (chapterState(s, c.n) === 'licence' && s.cash >= c.licence!.price) { s.cash -= c.licence!.price; s.licences.push(c.licence!.id); }
      if (spend) shop();
      const j = nextJob(s) ?? [...JOBS].reverse().find((q) => jobOpen(s, q))!; // replay the best paid when stuck
      expect(j).toBeTruthy(); applyResult(s, j, play(j)); plays++; minCash = Math.min(minCash, s.cash);
      const t = tuningOf(s); expect(t.enginePower).toBeGreaterThanOrEqual(0.82);
    }
    return { s, plays, minCash };
  };
  it('a clean career never needs a repeat and can afford most of the garage', () => {
    const { s, plays } = career(good, false); expect(plays).toBe(JOBS.length);
    const all = (Object.values(UPGRADES).flatMap((u) => u.steps) as { price: number }[]).concat(BUCKETS, TYRES).reduce((a, q) => a + q.price, 0);
    expect(s.cash).toBeGreaterThan(all * 0.6); expect(s.cash).toBeLessThan(all * 2.2); expect(Object.values(s.jobs).every((j) => j.stars === 5)).toBe(true);
  });
  it('the worst operator who spends every penny still finishes', () => { const { s, plays, minCash } = career(awful, true); expect(Object.keys(s.jobs).length).toBe(JOBS.length); expect(minCash).toBeGreaterThanOrEqual(0); expect(plays).toBeLessThan(60); expect(s.condition).toBe(0); expect(repairCost(s)).toBe(900); });
  it('replays pay less and never lower a record', () => {
    const s = freshSave(), j = job('yard'); applyResult(s, j, good(j)); const cash = s.cash, rep = s.rep; const r = applyResult(s, j, awful(j));
    expect(r.first).toBe(false); expect(r.repGain).toBe(0); expect(s.rep).toBe(rep); expect(s.jobs.yard.stars).toBe(5); expect(s.cash - cash).toBeLessThan(j.fee * REPLAY_MAX);
  });
  const REPLAY_MAX = 0.5;
});

describe('tips', () => {
  it('every tip has touch and keyboard wording for both stick patterns', () => {
    for (const [id, t] of Object.entries(TIPS)) for (const touch of [true, false]) for (const pattern of ['excavator', 'backhoe'] as const) { const s = tipText(t, touch, { ...freshSave().settings.input, pattern }); expect(s.length, id).toBeGreaterThan(8); expect(s, id).not.toContain('{'); expect(s.length, id).toBeLessThan(125); }
  });
});

describe('save', () => {
  const store = (init?: string) => { const m = new Map<string, string>(); if (init !== undefined) m.set(SAVE_KEY, init); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
  it('round-trips', () => { const s: Save = freshSave(); applyResult(s, job('yard'), good(job('yard'))); s.licences.push('services'); s.upgrades.flow = 2; s.settings.input.steering = 'tilt'; s.condition = 70; const st = store(); expect(writeSave(st, s)).toBe(true); expect(loadSave(st)).toEqual(s); });
  it.each(['', '{', 'null', '[]', '"x"', '42', '{"v":2,"cash":"lots","jobs":[1],"upgrades":null,"settings":{"input":7,"volumes":{"master":99}}}', '{"v":99,"cash":-5,"condition":1e999}'])('survives %s', (raw) => {
    const s = loadSave(store(raw)); expect(s.v).toBe(SAVE_VERSION); expect(s.cash).toBeGreaterThanOrEqual(0); expect(Object.keys(s.jobs)).toEqual([]); expect(s.settings.volumes.master).toBeLessThanOrEqual(1); expect(tuningOf(s).enginePower).toBeGreaterThan(0.8);
  });
  it('drops unknown ids and clamps', () => {
    const s = parseSave(JSON.stringify({ v: 2, jobs: { yard: { stars: 9 }, hax: { stars: 5 } }, upgrades: { engine: 50 }, bucket: 'wide', paints: ['nope', 'plum'], licences: ['services', 'x'] }));
    expect(s.jobs).toEqual({ yard: { stars: 5, best: 9999, plays: 1 } }); expect(s.upgrades.engine).toBe(3); expect(s.bucket).toBe('standard'); expect(s.paints).toEqual(['biscuit', 'plum']); expect(s.licences).toEqual(['services']);
  });
  it('migrates version 1', () => { const s = parseSave('{"v":1,"money":740,"stars":{"yard":3}}'); expect(s.cash).toBe(740); expect(s.jobs.yard.stars).toBe(3); });
  it('a store that throws does not stop the game', () => { const bad = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() {} }; const s = loadSave(bad); expect(writeSave(bad, s)).toBe(false); });
  it('reset keeps settings only', () => { const s = freshSave(); s.cash = 9; s.settings.tips = false; s.jobs.yard = { stars: 2, best: 9, plays: 1 }; const r = resetSave(s); expect(r.jobs).toEqual({}); expect(r.settings.tips).toBe(false); });
});
