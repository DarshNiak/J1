import { describe, expect, it } from 'vitest';
import { PROPS, type Controls } from '../src/contracts';
import { contractAt, dayKey, faults, levelFor, openSlots, SLOTS, TRADES } from '../src/career/daily';
import { applyResult, boardOpen, CONTRACT_REP, chapterState, hiredFor, invoice, jobOpen, startKit, TIERS, toolFrom, TOOLS, tuningOf, type Outcome } from '../src/career/economy';
import { gauge } from '../src/career/objectives';
import { JOBS } from '../src/career/jobs';
import { ADVICE, device, drive, Frames, RUN, testSite, verdict, WARM } from '../src/career/phonetest';
import { freshSave, parseSave } from '../src/career/save';
import { TALES } from '../src/career/tales';
import { NAGS, TIPS } from '../src/career/tips';
import { markerOf, wrongKit, type JobDef } from '../src/career/types';
import { SPEC } from '../src/spec';
import { lettering } from '../src/ui/lettering';
import { fakeSim } from './career-fakes';

const job = (id: string) => JOBS.find((j) => j.id === id)!;
const good = (j: JobDef): Outcome => ({ seconds: j.par * 0.9, litres: 1, damage: 0, claims: 0, strikes: 0, rollovers: 0, recoveries: 0, accuracy: 1 });
const days = (n: number) => Array.from({ length: n }, (_, i) => dayKey(new Date(2027, 0, 1 + i * 3)));
const many: JobDef[] = days(30).flatMap((d) => [1, 2, 3, 4, 5].flatMap((l) => [0, 1, 2, 3].map((i) => contractAt(d, i, l)))); // 600

describe('contract board', () => {
  it('600 contracts are all possible, by the same checks the hand-made jobs pass', () => {
    for (const j of JOBS) expect(faults(j), j.id).toEqual([]);
    for (const j of many) expect(faults(j), `${j.id} ${j.title} level ${j.contract!.level}`).toEqual([]);
    expect(new Set(many.map((j) => j.objectives.map((o) => o.kind).join())).size).toBeGreaterThanOrEqual(7);
  }, 60000);
  it('is complete: words filled in, tips known, titles drawable, markers there', () => {
    for (const j of many) {
      for (const l of [...j.brief, ...j.done, ...j.radio.map((r) => r.line)]) { expect(l.text, j.title).not.toMatch(/[{}\u2014]|undefined|NaN/); expect(l.text.length, l.text).toBeLessThan(190); }
      for (const t of j.tips) expect(TIPS[t.tip], t.tip).toBeTruthy();
      for (const ch of j.title.toUpperCase().replace(/ /g, '')) expect(lettering(ch).svg, ch).toMatch(/d="M/);
      for (const o of j.objectives) { if ('marker' in o) markerOf(j.site, o.marker); expect(Math.min(...j.objectives.map((q) => q.stage))).toBe(1); if ('props' in o) for (const id of o.props) expect(j.site.props.some((p) => p.id === id)).toBe(true); }
      for (const p of j.site.props) expect(PROPS[p.kind]).toBeTruthy();
      expect(j.brief.length).toBeGreaterThan(0); expect(j.done.length).toBeGreaterThan(0);
    }
  });
  it('the same day, number and level give the same contract; another day does not', () => {
    expect(contractAt('2027-02-03', 2, 3)).toEqual(contractAt('2027-02-03', 2, 3));
    const board = (d: string) => [0, 1, 2, 3].map((i) => contractAt(d, i, 3).title + contractAt(d, i, 3).fee).join();
    expect(new Set(days(20).map(board)).size).toBe(20);
  });
  it('one board mixes trades and stories, and the month covers every trade, biome and sky', () => {
    for (const d of days(20)) for (const l of [1, 3, 5]) { const b = [0, 1, 2, 3].map((i) => contractAt(d, i, l)); expect(new Set(b.map((j) => j.title)).size).toBe(4); expect(new Set(b.map((j) => j.objectives.map((o) => o.kind + o.id).join())).size).toBeGreaterThanOrEqual(3); }
    expect(new Set(many.map((j) => j.site.biome)).size).toBe(6); expect(new Set(many.map((j) => j.site.weather)).size).toBeGreaterThanOrEqual(3);
    const told = new Set(many.map((j) => j.title)); for (const t of TRADES) expect(TALES[t].some((q) => told.has(q.title)), t).toBe(true);
  });
  it('pay rises with level, and is in line with the career for the time it takes', () => {
    const rate = (l: number) => { const a = many.filter((j) => j.contract!.level === l); return a.reduce((s, j) => s + j.fee / (j.par / 60), 0) / a.length; };
    for (let l = 2; l <= 5; l++) expect(rate(l)).toBeGreaterThan(rate(l - 1) * 1.1);
    const career = JOBS.reduce((s, j) => s + j.fee, 0) / JOBS.reduce((s, j) => s + j.par / 60, 0);
    expect(rate(1)).toBeGreaterThan(career * 0.3); expect(rate(5)).toBeLessThan(career * 1.6);
    const s = freshSave(); for (const j of many) expect(invoice(j, good(j), 5, false, 0, hiredFor(s, j)).total, j.title).toBeGreaterThan(80); // even with the tool on hire
  });
  it('higher reputation moves the level up', () => { expect(levelFor(0)).toBe(1); for (let i = 1; i < TIERS.length; i++) expect(levelFor(TIERS[i].at)).toBe(i + 1); });
  it('always four to choose from, however many are finished', () => { expect(openSlots({})).toEqual([0, 1, 2, 3]); expect(openSlots({ 0: 5, 2: 3 })).toEqual([1, 3, 4, 5]); const done: Record<string, number> = {}; for (let n = 0; n < 30; n++) { const o = openSlots(done); expect(o.length).toBe(SLOTS); done[o[0]] = 3; } expect(faults(contractAt('2027-05-05', 33, 5))).toEqual([]); });
  it('a finished contract is recorded on the board, never among the career jobs', () => {
    const s = freshSave(), j = contractAt('2027-02-03', 1, 2); s.board = { day: '2027-02-03', level: 2, done: {}, signed: 0 }; const r = applyResult(s, j, good(j));
    expect(s.jobs).toEqual({}); expect(s.board).toEqual({ day: '2027-02-03', level: 2, done: { 1: 5 }, signed: 1 }); expect(r.repGain).toBe(5 * CONTRACT_REP); expect(parseSave(JSON.stringify(s)).board).toEqual(s.board);
    s.board = { day: '2027-02-04', level: 2, done: {}, signed: 1 }; applyResult(s, j, good(j)); expect(s.board.done).toEqual({}); // finished past midnight: paid, and the new day stays whole
  });
  it('opens when chapter 2 is done', () => { const s = freshSave(); expect(boardOpen(s)).toBe(false); for (const id of ['yard', 'drain', 'ditch']) s.jobs[id] = { stars: 1, best: 1, plays: 1 }; expect(boardOpen(s)).toBe(false); s.jobs.stone = { stars: 1, best: 1, plays: 1 }; expect(boardOpen(s)).toBe(true); });
  it('the checks catch impossible work', () => {
    const base = contractAt('2027-02-03', 0, 3, { trade: 'trench' }), t = base.site.markers[0].shape, twist = (f: (j: JobDef) => void) => { const j = structuredClone(base); f(j); return faults(j).join('; '); };
    expect(twist(() => {})).toBe('');
    expect(twist((j) => { (j.objectives[0] as { depth: number }).depth = 3; })).toMatch(/too deep/);
    expect(twist((j) => { j.site.props.push({ id: 'x', kind: 'shed', x: t.x, z: t.z }); })).toMatch(/stands in/);
    expect(twist((j) => { for (let i = 0; i < 24; i++) j.site.props.push({ id: `w${i}`, kind: 'fence', x: j.site.spawn.x + Math.sin(i * 0.262) * 9, z: j.site.spawn.z + Math.cos(i * 0.262) * 9, yaw: i * 0.262 }); j.site.markers[0].shape = { ...t, x: -t.x + (t.x > 0 ? -18 : 18), z: 20 } as typeof t; })).toMatch(/nowhere to stand/);
    expect(twist((j) => { j.site.markers[0].shape = { ...t, x: 60 }; })).toMatch(/off the map/);
    expect(twist((j) => { j.par = 20; })).toMatch(/par/);
    const l = contractAt('2027-02-03', 0, 3, { trade: 'load' }); l.site.ground = l.site.ground.filter((g) => g.type !== 'pile'); expect(faults(l).join()).toMatch(/too small/);
  });
});

describe('breaker and forks', () => {
  it('a load on its side is explained, and a smashed one is neither counted nor waited for in silence', () => {
    const sim = fakeSim(), j = job('feed'), o = j.objectives[0]; sim.loadSite(j.site); const g = gauge(o, j.site, sim), [a, b] = ['p1', 'p2'].map((id) => sim.props.find((p) => p.def.id === id)!);
    expect(g(sim).why).toBeUndefined(); a.quat = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }; expect(g(sim).why).toMatch(/side its top is facing/); a.quat = { x: 0, y: 0, z: 0, w: 1 };
    const m = markerOf(j.site, 'store').shape; for (const q of [a, b]) { q.pos.x = m.x; q.pos.z = m.z; } expect(g(sim).done).toBe(true);
    b.pos = { x: 500, y: -50, z: 500 }; expect(g(sim)).toMatchObject({ done: false, text: 'Broken' });
  });
  const done = (s: ReturnType<typeof freshSave>, ...ids: string[]) => { for (const id of ids) s.jobs[id] = { stars: 3, best: 200, plays: 1 }; };
  it('the first job for each tool lends it, later ones hire it, and an owner pays nothing', () => {
    for (const t of ['breaker', 'forks'] as const) {
      const all = JOBS.filter((j) => j.tools?.includes(t)); expect(all.length).toBeGreaterThanOrEqual(2); expect(all[0].lend).toContain(t);
      const s = freshSave(); expect(hiredFor(s, all[0])).toEqual([]); expect(hiredFor(s, all[1])).toContain(t);
      for (const j of all) for (const replay of [false, true]) expect(invoice(j, good(j), 5, replay, 0, hiredFor(s, j)).total, j.id).toBeGreaterThan(0);
      s.tools.push(t); expect(toolFrom(s, all[1], t)).toBe('own'); expect(hiredFor(s, all[1])).not.toContain(t); expect(TOOLS[t].price).toBeGreaterThan(TOOLS[t].hire * 5);
    }
  });
  it('no job without a tool line needs one, so a day-one machine still finishes it', () => {
    for (const j of JOBS) for (const o of j.objectives) { const w = wrongKit({ rear: 'bucket', front: 'bucket' }, [o], j); if (Object.keys(w).length) expect(j.tools, `${j.id} ${o.id}`).toBeTruthy(); }
    expect(JOBS.filter((j) => !j.tools).length).toBe(18);
  });
  it('a brought-in tool arrives fitted, and never in place of a bucket that is needed first', () => {
    const s = freshSave(), at = (id: string) => startKit(s, job(id));
    expect(at('patio')).toEqual({ rear: 'breaker', front: 'bucket' }); expect(at('feed')).toEqual({ rear: 'bucket', front: 'forks' }); expect(at('slipway')).toEqual({ rear: 'breaker', front: 'forks' }); expect(at('ditch')).toEqual({ rear: 'bucket', front: 'bucket' });
    for (const j of JOBS) expect(wrongKit(startKit(s, j), j.objectives.filter((o) => o.stage === 1), j), j.id).toEqual({});
    s.tools.push('breaker'); s.kit.rear = 'breaker'; expect(at('ditch').rear).toBe('breaker'); expect(wrongKit(at('ditch'), job('ditch').objectives.filter((o) => o.kind === 'trench'), job('ditch'))).toEqual({ rear: 'bucket' });
    expect(tuningOf(s).rearTool).toBe('breaker'); expect(tuningOf(s, { rear: 'bucket', front: 'forks' })).toMatchObject({ rearTool: 'bucket', frontTool: 'forks' });
  });
  it('the save from the live version carries over whole', () => {
    const old = { v: 2, started: true, cash: 4321, rep: 410, condition: 66, seconds: 5000, jobs: { yard: { stars: 5, best: 90, plays: 2 }, drain: { stars: 3, best: 300, plays: 1 }, ditch: { stars: 4, best: 400, plays: 1 }, stone: { stars: 5, best: 200, plays: 1 } },
      licences: ['services'], upgrades: { engine: 1, flow: 2, pressure: 0 }, buckets: ['standard'], bucket: 'standard', tyresOwned: ['industrial'], tyres: 'industrial', paints: ['biscuit', 'plum'], paint: 'plum', seenTips: ['staff'], seenChapters: [1, 2], settings: freshSave().settings };
    const s = parseSave(JSON.stringify(old)), { v, tools, kit, board, ...rest } = s, { v: _, ...was } = old;
    expect(rest).toEqual(was); expect(v).toBe(3); expect(tools).toEqual([]); expect(kit).toEqual({ rear: 'bucket', front: 'bucket' }); expect(board.done).toEqual({});
    expect(chapterState(s, 3)).toBe('open'); // two of three were enough then, and the new job must not shut it again
    done(s, 'footings'); expect(jobOpen(s, job('footings'))).toBe(true); expect(parseSave(JSON.stringify(s))).toEqual(s);
  });
  it('a kit that is not owned is not believed', () => { const s = parseSave('{"v":3,"kit":{"rear":"breaker","front":"forks"},"tools":["forks","laser"],"board":{"day":"soon","done":{"x":3,"1":9}}}'); expect(s.tools).toEqual(['forks']); expect(s.kit).toEqual({ rear: 'bucket', front: 'forks' }); expect(s.board).toEqual({ day: '', level: 1, done: { 1: 5 }, signed: 0 }); });
});

describe('broken rock', () => {
  it('a thin crust or a single whole piece still counts as unbroken, and is pointed at', () => {
    const sim = fakeSim(), j = job('rib'), o = j.objectives[0], t = sim.terrain; t.soilIndexAt = () => 'rock'; t.soilAt = (_x, _z, y = 0) => (y > -0.2399 ? 'rock' : 'clay'); sim.loadSite(j.site); const g = gauge(o, j.site, sim);
    sim.dig('rib', 0.22); expect(g(sim).done).toBe(false); // 2 cm of crust
    sim.dig('rib', 0.24); const m = markerOf(j.site, 'rib').shape, i = Math.round((m.z + t.half) / t.cell) * t.n + Math.round((m.x + t.half) / t.cell); t.height[i] = t.original[i];
    const r = g(sim); expect(r.done).toBe(false); expect(r.short).toHaveLength(1); expect(Math.hypot(r.short![0].x - m.x, r.short![0].z - m.z)).toBeLessThan(0.2);
    sim.dig('rib', 0.24); expect(g(sim).done).toBe(true);
  });
  it('the broken patch is clearly wider than the trench through it', () => { const j = job('rib'), w = (id: string) => (markerOf(j.site, id).shape as { hx: number }).hx; expect(w('rib')).toBeGreaterThan(w('tr') * 1.5); });
});

describe('caught bucket', () => {
  const nag = (id: string) => NAGS.find((n) => n.id === id)!, s = fakeSim().state, still = s.hyd.rates, c = (x: Partial<Controls>) => ({ loaderArm: 0, loaderBucket: 0, boom: 0, dipper: 0, bucket: 0, swing: 0, ...x }) as Controls;
  const at = (id: string, x: Partial<Controls>, seat: 'dig' | 'drive', more = {}) => nag(id).when({ s: { ...s, seat, loaderArm: -0.6, loaderBucket: 0.5, boom: 0.1, dipper: -1.5, bucket: -1, ...more }, c: c(x), run: null, kit: { rear: 'bucket', front: 'bucket' }, input: freshSave().settings.input, t: 0, m: {} }, 0);
  it('speaks up when lifting or curling moves nothing, and not otherwise', () => {
    for (const x of [{ boom: 1 }, { bucket: 1 }]) expect(at('caught', x, 'dig')).toBe(true);
    for (const x of [{ loaderArm: 1 }, { loaderBucket: 1 }]) expect(at('caughtFront', x, 'drive')).toBe(true);
    expect(at('caught', {}, 'dig')).toBe(false); expect(at('caught', { boom: -1 }, 'dig')).toBe(false); expect(at('caught', { boom: 1 }, 'dig', { hyd: { ...s.hyd, rates: { ...still, boom: 0.2 } } })).toBe(false);
    expect(at('caught', { boom: 1 }, 'dig', { boom: SPEC.backhoe.boom.max })).toBe(false); expect(at('caughtFront', { loaderArm: 1 }, 'drive', { loaderArm: SPEC.loader.arm.max })).toBe(false); expect(at('caught', { boom: 1 }, 'dig', { engineOn: false })).toBe(false);
    for (const id of ['caught', 'caughtFront']) { expect(nag(id).text).toMatch(/recovery truck/); expect(nag(id).text.length).toBeLessThan(150); }
  });
});

describe('phone test', () => {
  const run = (f: (i: number) => number, n: number) => { const a = new Frames(); let t = 0; for (let i = 0; i < n; i++) { a.add(t); t += f(i); } return a; };
  it('measures a steady run and finds the worst second', () => {
    const a = run(() => 1000 / 60, 1200); expect(a.average).toBeCloseTo(60, 0); expect(a.worst).toBeGreaterThan(58);
    const b = run((i) => (i > 600 && i < 620 ? 100 : 1000 / 60), 1200); expect(b.worst).toBeLessThan(11); expect(b.average).toBeGreaterThan(50);
    expect(new Frames().average).toBe(0); expect(new Frames().worst).toBe(0);
  });
  it('gives a plain verdict', () => { expect(verdict(60, 55)).toBe('Smooth'); expect(verdict(60, 20)).toBe('Playable'); expect(verdict(30, 25)).toBe('Playable'); expect(verdict(30, 10)).toBe('Struggling'); expect(verdict(20, 18)).toBe('Struggling'); for (const v of ['Smooth', 'Playable', 'Struggling'] as const) expect(ADVICE[v].length).toBeGreaterThan(10); });
  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', 'Safari 17', 'iOS 17.5.1'],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36', 'Chrome 126', 'Android 14'],
    ['Mozilla/5.0 (Linux; Android 13; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36', 'Samsung Internet 25', 'Android 13'],
    ['Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0', 'Firefox 127', 'Android 14'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.1 Mobile/15E148 Safari/604.1', 'Chrome 130', 'iOS 18.0'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0', 'Edge 126', 'Windows 10 or 11'],
    ['something else', 'Unknown', 'Unknown'],
  ])('reads %s', (ua, browser, system) => { const d = device(ua); expect(d.browser).toContain(browser); expect(d.system).toBe(system); });
  it('drives, digs and turns the camera, with legal controls throughout', () => {
    const sim = fakeSim(), c = {} as Controls, s = testSite(), seen = new Set<string>(); sim.loadSite(s); expect(new Set(s.props.map((p) => p.id)).size).toBe(s.props.length);
    for (let t = -WARM; t < RUN; t += 1 / 30) {
      const q = drive(t, 1 / 30, c, sim.state); for (const k of ['throttle', 'brake', 'steer', 'loaderArm', 'loaderBucket', 'swing', 'boom', 'dipper', 'bucket'] as const) expect(Math.abs(c[k]), k).toBeLessThanOrEqual(1);
      if (t > 0) { if (c.throttle) seen.add('drive'); if (c.seat === 'dig' && c.boom) seen.add('dig'); if (q.turn) seen.add('turn'); }
    }
    expect([...seen].sort()).toEqual(['dig', 'drive', 'turn']);
  });
});
