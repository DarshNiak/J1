import { describe, expect, it } from 'vitest';
import { createBus } from '../src/bus';
import type { OffBus, OffControls, Region } from '../src/offroad/contracts';
import { createOffSim, type OffSimImpl } from '../src/offroad/physics';
import { even } from '../src/offroad/even';
import { EDGE } from '../src/offroad/physics/edge';
import { BAR, buildRegion, WAYS } from '../src/offroad/region';
import { placeFrame } from '../src/offroad/render/layout';
import { VEHICLES } from '../src/offroad/vehicles';

const REAL = buildRegion();
const C = (o: Partial<OffControls> = {}): OffControls => ({ throttle: 0, brake: 0, steer: 0, direction: 1, range: 'auto', awd: true, diffLock: false, handbrake: false, winch: 0, engineOn: true, horn: false, lights: false, ...o });
const AIDS = { awd: true, diffLock: true, range: 'low' } as const;
type Who = 'pike' | 'moose';
const make = async (kind: Who, x: number, z: number, yaw: number, r: Region = REAL, more: [string, Who, number, number][] = []) => {
  const off = createBus() as unknown as OffBus, s = await createOffSim(createBus(), off) as OffSimImpl, log: [string, unknown][] = []; for (const e of ['off:hit', 'off:treeSnap', 'off:winch', 'off:stall', 'off:rollover', 'off:cargoLost'] as const) off.on(e, (d) => log.push([e, d]));
  s.load(r, [{ id: 'a', spec: VEHICLES[kind], x, z, yaw, fuel: 50, damage: 0 }, ...more.map(([id, k, mx, mz]) => ({ id, spec: VEHICLES[k], x: mx, z: mz, yaw: 0, fuel: 50, damage: 0 }))], 'a'); return { s, log };
};
const run = (s: OffSimImpl, t: number, c: OffControls, f?: () => void) => { for (let i = 0; i < t * 60; i++) { s.step(1 / 60, c); f?.(); } };
const hold = (s: OffSimImpl, v: number, t: number, c: OffControls) => run(s, t, c, () => { c.throttle = Math.max(0, Math.min(1, v - s.state.speed)); });
const follow = (s: OffSimImpl, pts: [number, number][], kmh: number, c: OffControls, tmax: number, f?: () => void): boolean => {
  let i = 0; const p = s.state.pos; for (let t = 0; t < tmax; t += 1 / 60) {
    while (i < pts.length - 1 && Math.hypot(pts[i][0] - p.x, pts[i][1] - p.z) < 5 + Math.abs(s.state.speed) * 0.6) i++; if (i === pts.length - 1 && Math.hypot(pts[i][0] - p.x, pts[i][1] - p.z) < 6) return true;
    const q = s.state.quat, yaw = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)), a = Math.atan2(pts[i][0] - p.x, pts[i][1] - p.z) - yaw, e = Math.atan2(Math.sin(a), Math.cos(a)), d = kmh / 3.6 * (Math.abs(e) > 0.5 ? 0.5 : 1) - s.state.speed;
    c.steer = Math.max(-1, Math.min(1, e * 2)); c.throttle = Math.max(0, Math.min(1, d * 0.6)); c.brake = d < -1 ? Math.min(1, -d * 0.15) : 0; s.step(1 / 60, c); f?.();
  } return false;
};
const along = (kind: Who, pts: [number, number][], r?: Region) => make(kind, pts[0][0], pts[0][1], Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), r);
/** A bare test field: level up to z = 0, then a slope. soil 5 = asphalt, 1 = clay. */
const field = (grade = 0, soil = 5, trees: number[] = []): Region => { const n = REAL.n, h = new Float32Array(n * n); for (let k = 0; k < n; k++) h.fill(Math.max(0, k * 2 - 320) * grade, k * n, k * n + n); return { ...REAL, height: h, soil: new Uint8Array(n * n).fill(soil), mud: new Float32Array(n * n), water: new Float32Array(n * n).fill(NaN), flow: new Float32Array(n * n * 2), road: new Uint8Array(n * n).fill(soil === 5 ? 3 : 0), trees: new Float32Array(trees), rocks: new Float32Array(0), props: [] }; };
const deepest = (s: OffSimImpl) => Math.max(...s.state.wheels.map((w) => w.sink));

describe('the tyres drive the truck', () => {
  /** metres each wheel has rolled, and metres the truck has moved, while `c` is held */
  const rolled = async (k: Who, t: number, c: OffControls, soil = 5) => {
    const { s } = await make(k, 0, -200, 0, field(0, soil)); run(s, 1, C({ brake: 1 })); const a = s.state.wheels.map((w) => w.roll), z = s.state.pos.z; run(s, t, c);
    return { m: s.state.pos.z - z, r: s.state.wheels.map((w, i) => (w.roll - a[i]) * s.state.spec.axles[i >> 1].radius), s };
  };
  for (const k of ['pike', 'moose'] as const) it(`${k}: wheels roll as far as it travels, both ways, and turn first`, async () => {
    for (const dir of [1, -1] as const) { const q = await rolled(k, 5, C({ throttle: 0.25, direction: dir })); expect(q.m * dir).toBeGreaterThan(3); for (const r of q.r) expect(Math.abs(r / q.m - 1)).toBeLessThan(0.06); }
    const spin = await rolled(k, 1, C({ throttle: 1, awd: false })); expect(Math.max(...spin.r)).toBeGreaterThan(spin.m * (k === 'pike' ? 1.2 : 1.01)); // flat out from rest: the driven wheels lead, the heavy truck's only just
    const idle = await rolled(k, 3, C({ throttle: 1, direction: 0 })); expect(Math.abs(idle.m)).toBeLessThan(0.05); for (const r of idle.r) expect(Math.abs(r)).toBeLessThan(0.05); // no drive, no turning, no moving
    // no tyre on the ground, no push: wheels race and the truck does not gain speed
    const { s } = await make(k, 0, -200, 0, field()); run(s, 1, C({ brake: 1 })); s.rig.x[1] += 3; let air = true, v = 0; run(s, 0.4, C({ throttle: 1 }), () => { if (s.state.wheels.some((w) => w.contact)) air = false; else v = s.state.speed; }); expect(air).toBe(true); expect(Math.abs(v)).toBeLessThan(0.1); expect(Math.max(...s.state.wheels.map((w) => w.spin))).toBeGreaterThan(3);
  }, 30000);
});
describe('steady at speed', () => {
  const slide = (s: OffSimImpl) => { const q = s.state.quat, v = s.state.vel, y = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)), b = Math.atan2(v.x, v.z) - y; return Math.abs(s.state.speed) < 3 ? 0 : Math.abs(Math.atan2(Math.sin(b), Math.cos(b))) * 57.3; };
  for (const k of ['pike', 'moose'] as const) for (const [ground, soil] of [['asphalt', 5], ['dirt', 0]] as const) it(`${k} on ${ground}: full wheel, then a sudden swerve, without spinning round`, async () => {
    for (const kmh of k === 'pike' ? [50, 80, 105] : [50, 78]) {
      const v = kmh / 3.6;
      const t = await make(k, -250, -290, 0.35, field(0, soil)), d = C({ awd: false }); for (let i = 0; i < 1500 && t.s.state.speed < v; i++) { d.throttle = 1; t.s.step(1 / 60, d); }
      let worst = 0; const go = (sec: number, steer: number) => { d.steer = steer; hold(t.s, v, sec, d); worst = Math.max(worst, slide(t.s)); };
      for (const st of [1, -1, 1, 0]) for (let i = 0; i < 5; i++) go(0.2, st); expect(worst).toBeLessThan(15); go(1, 0); expect(slide(t.s)).toBeLessThan(3);
    }
  }, 30000);
  it('moves the same distance every frame, however unevenly the screen reports its time', async () => {
    for (const hz of [[16, 17, 17], [8, 9, 8], [33, 34, 33]]) { const { s } = await make('pike', -250, -290, 0.35, field()); run(s, 9, C({ throttle: 1 })); const c = C({ throttle: 0.3 }); let z = s.state.pos.z, lo = 1e9, hi = 0; for (let i = 0; i < 60; i++) { s.step(even(hz[i % 3] / 1000), c); const m = s.state.pos.z - z; z = s.state.pos.z; lo = Math.min(lo, m); hi = Math.max(hi, m); } expect(hi / lo).toBeLessThan(1.1); }
  }, 30000);
});
describe('driving', () => {
  for (const [k, top, t50] of [['pike', 120, 6], ['moose', 82, 11]] as const) it(`${k}: top speed, braking, hills`, async () => {
    const { s } = await make(k, -300, -300, Math.PI / 4, field()); let at = 99, t = 0; run(s, k === 'pike' ? 25 : 30, C({ throttle: 1, awd: false }), () => { t += 1 / 60; if (s.state.speed > 50 / 3.6) at = Math.min(at, t); }); expect(s.state.speed * 3.6).toBeGreaterThan(top); expect(s.state.speed * 3.6).toBeLessThan(top * 1.15); expect(at).toBeLessThan(t50);
    const p0 = { ...s.state.pos }; run(s, 9, C({ brake: 1 })); expect(Math.abs(s.state.speed)).toBeLessThan(0.05); expect(Math.hypot(s.state.pos.x - p0.x, s.state.pos.z - p0.z)).toBeLessThan(k === 'pike' ? 100 : 60);
    const climb = async (g: number, c: Partial<OffControls>) => { const q = (await make(k, 0, 12, 0, field(g, 1))).s; run(q, 1, C({ brake: 1 })); const z0 = q.state.pos.z; run(q, 8, C({ throttle: 1, ...c })); return q.state.pos.z - z0 > 5 && q.state.speed > 0.3; };
    expect(await climb(0.2, { awd: false })).toBe(true); expect(await climb(0.4, { awd: false })).toBe(false); expect(await climb(0.45, AIDS)).toBe(true); expect(await climb(0.8, AIDS)).toBe(false);
    const q = (await make(k, 0, 40, Math.PI, field(0.35))).s; run(q, 2, C({ direction: 0, handbrake: true })); const z1 = q.state.pos.z; run(q, 5, C({ direction: 0, handbrake: true })); expect(Math.abs(q.state.pos.z - z1)).toBeLessThan(0.02); run(q, 5, C({ range: 'low' })); expect(q.state.speed * 3.6).toBeLessThan(9); // low range holds her back downhill
  }, 60000);
  it('rides out every named way with the aids on, in both trucks', async () => {
    for (const k of ['pike', 'moose'] as const) for (const w of WAYS) { if (k === 'pike' && w.id === 'mill') continue; const { s, log } = await along(k, w.line); expect(follow(s, w.line, w.kind === 3 ? 55 : 32, C({ awd: true, diffLock: w.kind === 1 }), 90), `${k} on ${w.name}`).toBe(true); expect(s.state.damage, `${k} on ${w.name}`).toBeLessThan(0.05); expect(log.some((l) => l[0] === 'off:rollover')).toBe(false); }
  }, 120000);
});
describe('mud', () => {
  for (const k of ['pike', 'moose'] as const) {
    it(`${k} bogs down in the Sump from rest with every aid on, and the winch gets her out`, async () => {
      const { s, log } = await make(k, 2, -69, Math.PI / 2); let t = 0, at25 = 0; run(s, 16, C({ throttle: 1, ...AIDS }), () => { t += 1 / 60; if (!at25 && deepest(s) > 0.75 * s.rig.wr[0] && s.state.stuck > 0.3) at25 = t; });
      expect(s.state.stuck).toBe(1); expect(deepest(s)).toBeGreaterThan(s.rig.wr[0]); expect(at25).toBeGreaterThan(1.5); // gradual: time to notice
      const a = s.anchors(); expect(a.length).toBeGreaterThan(1); const pick = a.find((q) => q.dist > 10 && q.strength > 50e3)!; const p = { ...s.state.pos }; expect(s.attachWinch(pick.id)).toBe(true); run(s, 45, C({ winch: 1, ...AIDS }), () => { if (s.state.winch.length < 3) s.releaseWinch(); });
      expect(Math.hypot(s.state.pos.x - p.x, s.state.pos.z - p.z)).toBeGreaterThan(8); expect(deepest(s)).toBeLessThan(0.75 * s.rig.wr[0]); expect(log.some((l) => JSON.stringify(l).includes('snap'))).toBe(false);
    }, 30000);
    it(`${k} leaves shallow mud under her own power`, async () => { const { s } = await make(k, -226, 186, 0); const z = { ...s.state.pos }; expect(s.patch.heightAt(-226, 186) - s.patch.floorAt(-226, 186)).toBeGreaterThan(0.3); run(s, 12, C({ throttle: 0.6, ...AIDS })); expect(Math.hypot(s.state.pos.x - z.x, s.state.pos.z - z.z)).toBeGreaterThan(8); });
  }
  it('rewards momentum: the Sump Cut goes at speed, not at a crawl', async () => { const w = WAYS.find((q) => q.id === 'cut')!.line, a = (await along('moose', w)).s, b = (await along('moose', w)).s; expect(follow(a, w, 30, C({ diffLock: true }), 60)).toBe(true); expect(follow(b, w, 7, C({ ...AIDS }), 110)).toBe(false); expect(deepest(b)).toBeGreaterThan(0.6); }, 30000);
  it('remembers ruts when the ground moves away and back, and through a small save', async () => {
    const { s } = await make('moose', -20, -72, Math.PI / 2); run(s, 6, C({ throttle: 0.7 })); const P = s.patch, q = { ...s.state.pos }, pts: [number, number, number][] = []; for (let i = 0; i < 3000; i++) { const x = q.x - 20 + (i % 60) * 0.5, z = q.z - 4 + Math.floor(i / 60) * 0.16; pts.push([x, z, P.heightAt(x, z)]); }
    const off = () => Math.max(...pts.map(([x, z, h]) => Math.abs(P.heightAt(x, z) - h))); const e = P.epoch; s.recover({ x: 200, z: 200, yaw: 0 }); run(s, 0.5, C()); expect(P.epoch).toBeGreaterThan(e); expect(off()).toBeGreaterThan(0.1); const saved = s.packGround(); expect(saved.length).toBeLessThan(40e3);
    s.recover({ x: q.x, z: q.z - 32, yaw: 0 }); expect(off()).toBeLessThan(0.002); s.load(REAL, [{ id: 'a', spec: VEHICLES.moose, x: q.x, z: q.z - 32, yaw: 0, fuel: 50, damage: 0 }], 'a', saved); expect(off()).toBeLessThan(0.011);
  });
});
describe('water', () => {
  const straight: [number, number][] = [[-92, 8], [-94, 40], [-94, 78], [-80, 120]], bar: [number, number][] = [[-93, 8], ...BAR, [-72, 120]];
  it('Stone Ford: the Pike takes the bar and drowns on the straight line, the Moose does both', async () => {
    for (const [k, way, ok] of [['pike', bar, true], ['moose', bar, true], ['moose', straight, true], ['pike', straight, false]] as const) { const { s, log } = await along(k, way); expect(follow(s, way, 12, C(), ok ? 60 : 30), `${k}`).toBe(ok); expect(log.some((l) => l[0] === 'off:stall')).toBe(!ok); if (!ok) { expect(s.state.engineOn).toBe(false); expect(s.state.water).toBeGreaterThan(0.3); } }
  }, 30000);
  it('floats part of the weight, and the river pushes', async () => {
    const n = REAL.n, mk = (v: number) => ({ ...field(0, 3), water: new Float32Array(n * n).fill(0.85), flow: new Float32Array(n * n * 2).map((_, i) => (i % 2 ? 0 : v)) }); const a = (await make('pike', 0, -50, 0, mk(0))).s, b = (await make('pike', 0, -50, 0, mk(3))).s; run(a, 3, C({ direction: 0 })); run(b, 3, C({ direction: 0 }));
    const N = (q: OffSimImpl) => q.state.wheels.reduce((t, w) => t + w.load, 0); expect(N(a)).toBeLessThan(0.75 * 2150 * 9.81); expect(N(a)).toBeGreaterThan(0.3 * 2150 * 9.81); expect(b.state.pos.x - a.state.pos.x).toBeGreaterThan(0.3);
  });
});
describe('trees, cargo and company', () => {
  it('snaps thin trunks and stops at thick ones', async () => {
    for (const k of ['pike', 'moose'] as const) for (const r of [0.06, 0.2]) { const { s, log } = await make(k, 0, 0, 0, field(0, 5, [0.2, 40, r, 9, 0])); const c = C(); hold(s, 7, 12, c); if (r < 0.07) { expect(s.fallen.has(0)).toBe(true); expect(s.state.pos.z).toBeGreaterThan(60); expect(s.state.damage).toBeLessThan(0.05); } else { expect(s.fallen.size).toBe(0); expect(s.state.pos.z).toBeLessThan(40); expect(log.some((l) => l[0] === 'off:hit')).toBe(true); } }
  }, 30000);
  it('straps cargo, feels its weight, keeps it on a fair slope and loses it on a bad one', async () => {
    const { s, log } = await make('moose', -60, -60, Math.PI / 2, field(0, 1)); for (const [id, x] of [['p', -60], ['q', -58]] as const) s.addProp({ id, kind: 'pallet', x, z: -56 }); const y = s.rig.com[1]; expect(s.strap('p')).toBe(true); expect(s.strap('q')).toBe(true); expect(s.strap('p')).toBe(false); expect(s.state.cargo).toEqual(['p', 'q']); expect(s.rig.mass).toBe(10800); expect(s.rig.com[1]).toBeGreaterThan(y);
    run(s, 2, C({ direction: 0 })); s.unstrap('q'); run(s, 1.5, C({ direction: 0, handbrake: true })); expect(s.state.cargo).toEqual(['p']); const q = s.props.find((d) => d.def.id === 'q')!; expect(q.pos.y).toBeLessThan(0.1); expect(Math.hypot(q.pos.x - s.state.pos.x, q.pos.z - s.state.pos.z)).toBeLessThan(6);
    for (const [g, kept] of [[0.25, true], [0.75, false]] as const) { s.load(field(g, 1), [{ id: 'a', spec: VEHICLES.moose, x: -60, z: 60, yaw: Math.PI / 2, fuel: 50, damage: 0 }], 'a'); s.addProp({ id: 'p', kind: 'pallet', x: -60, z: 63 }); expect(s.strap('p')).toBe(true); log.length = 0; run(s, 8, C({ throttle: 0.3, diffLock: true })); if (kept) { expect(s.state.cargoStrain).toBeLessThan(0.5); } expect(s.state.cargo.length, `slope ${g}`).toBe(kept ? 1 : 0); expect(log.some((l) => l[0] === 'off:cargoLost')).toBe(!kept); }
  }, 30000);
  it('leaves the other vehicles parked, drives them, and tows them on the winch', async () => {
    const { s } = await make('moose', 0, 0, 0, field(0, 1), [['b', 'pike', 0, -14]]); const b = s.vehicles[0]; run(s, 3, C({ direction: 0 })); const z = b.pos.z; expect(z).toBeCloseTo(-14, 1); expect(s.anchors()[0].id).toBe('b'); expect(s.attachWinch('b')).toBe(true); const c = C(); hold(s, 5, 8, c); expect(b.pos.z - z).toBeGreaterThan(15); expect(s.state.winch.tension).toBeGreaterThan(2000);
    expect(s.enter('b')).toBe(true); expect(s.state.winch.on).toBe(false); expect(s.state.spec.id).toBe('pike'); expect(s.vehicles[0].id).toBe('a'); run(s, 3, C({ throttle: 0.3, direction: -1 })); expect(s.state.speed).toBeLessThan(-0.5);
  });
  it('pulls a weak tree over instead of the truck', async () => { const { s } = await make('moose', 0, 0, 0, field(0, 1, [0, 20, 0.1, 9, 0])); expect(s.attachWinch('tree:0')).toBe(true); run(s, 8, C({ winch: 1, handbrake: true, direction: 0 })); expect(s.fallen.has(0)).toBe(true); expect(s.state.winch.on).toBe(false); });
});
describe('buildings', () => {
  const o = new Float64Array(3);
  /** How deep the truck's boxes stand in any building. */
  const deep = (s: OffSimImpl, g = s.rig) => { let m = 0; const W = s.ground.walls; for (const b of g.spec.boxes) for (let i = 0; i < 27; i++) { g.world([b.c[0] + (i % 3 - 1) * b.h[0], b.c[1] + ((Math.floor(i / 3) % 3) - 1) * b.h[1], b.c[2] + (Math.floor(i / 9) - 1) * b.h[2]], o); for (const w of W.list) if (W.inside(w, o[0], o[1], o[2])) m = Math.max(m, W.pen); } return m; };
  it('stop both trucks at any speed and angle, and hurt by speed', async () => {
    const s = (await make('pike', -215, -250, 0)).s, w = s.ground.walls.list[0];
    for (const k of ['pike', 'moose'] as const) for (const ang of [0, 0.9]) { let last = -1; for (const v of [3, 12, 30]) {
      const yaw = w.yaw + Math.PI - ang, x = w.x + w.s * w.hz - Math.sin(yaw) * 9, z = w.z + w.c * w.hz - Math.cos(yaw) * 9; s.load(REAL, [{ id: 'a', spec: VEHICLES[k], x, z, yaw, fuel: 50, damage: 0 }], 'a'); const V = s.solver.v, q = s.rig.o; V[q] = Math.sin(yaw) * v; V[q + 2] = Math.cos(yaw) * v; for (let i = 0; i < s.rig.nw; i++) V[q + 14 + i] = v / s.rig.wr[i]; let m = 0;
      run(s, 4, C({ throttle: v < 5 ? 0.15 : 0 }), () => { m = Math.max(m, deep(s)); }); const what = `${k} at ${v} m/s, ${ang} rad`; expect(m, what).toBeLessThan(0.3); expect(s.rig.upright, what).toBeGreaterThan(0.95); expect(s.state.damage, what).toBeGreaterThan(last); if (v === 3) expect(s.state.damage, what).toBeLessThan(0.05); last = s.state.damage;
    } }
  }, 30000);
  it('are never where a truck comes to stand: loaded, moved or recovered', async () => {
    const W = (await make('pike', 0, 0, 0)).s.ground.walls.list, one = async (x: number, z: number, yaw: number) => {
      const { s } = await make('moose', x, z, yaw, REAL, [['b', 'pike', x, z]]); const b = s.rigs[1]; expect(deep(s)).toBe(0); expect(deep(s, b)).toBe(0); expect(Math.hypot(s.state.pos.x - x, s.state.pos.z - z)).toBeLessThan(20);
      s.recover({ x: 0, z: -230, yaw: 0 }); expect(s.moveVehicle('b', { x, z, yaw })).toBe(true); expect(deep(s, b)).toBe(0); s.recover({ x, z, yaw }); expect(deep(s)).toBe(0); expect(Math.hypot(s.state.pos.x - b.x[0], s.state.pos.z - b.x[2])).toBeGreaterThan(3); run(s, 1, C({ direction: 0 })); expect(deep(s)).toBeLessThan(0.02); expect(s.state.damage).toBe(0);
    }; for (const w of W) await one(w.x, w.z, 0.7);
  }, 30000);
  it('keep cargo out and the winch from reaching through', async () => {
    const s = (await make('moose', -205, -240, 0)).s, w = s.ground.walls.list[0], W = s.ground.walls; s.addProp({ id: 'in', kind: 'pallet', x: w.x, z: w.z }); const p = s.props.find((q) => q.def.id === 'in')!; expect(W.list.some((q) => W.inside(q, p.pos.x, p.pos.y, p.pos.z))).toBe(false);
    s.addProp({ id: 'log', kind: 'barrel', x: w.x + w.s * (w.hz + 2), z: w.z + w.c * (w.hz + 2) }); const l = s.props.find((q) => q.def.id === 'log')!, rb = (s.loose as unknown as { list: { s: unknown; rb: { setLinvel(v: unknown, w: boolean): void } }[] }).list.find((q) => q.s === l)!.rb; rb.setLinvel({ x: -w.s * 12, y: 1, z: -w.c * 12 }, true); run(s, 3, C({ direction: 0 }), () => { if (W.inside(w, l.pos.x, l.pos.y + 0.3, l.pos.z)) throw new Error('through the wall'); });
    const far = { x: w.x - w.s * (w.hz + 3), z: w.z - w.c * (w.hz + 3) }; s.addProp({ id: 'far', kind: 'pallet', x: far.x, z: far.z }); s.recover({ x: w.x + w.s * (w.hz + 7), z: w.z + w.c * (w.hz + 7), yaw: w.yaw }); expect(s.attachWinch('far')).toBe(false); expect(s.anchors(50).some((a) => a.id === 'far')).toBe(false); expect(s.anchors(50).length).toBeGreaterThan(0);
  });
  it('leave Back Road open into the Survey camp', async () => { const camp = REAL.places.find((p) => p.id === 'camp')!, l: [number, number][] = [...WAYS.find((w) => w.id === 'back')!.line].reverse(); l.push([camp.x, camp.z]); for (const k of ['pike', 'moose'] as const) { const { s } = await along(k, l); expect(follow(s, l, 30, C({ diffLock: true }), 90), k).toBe(true); expect(s.state.damage, k).toBeLessThan(0.02); } }, 30000);
  it('leave room to drive up to every place, stand there and back out', async () => {
    for (const k of ['pike', 'moose'] as const) for (const p of REAL.places) {
      if (p.kind === 'sign' || p.kind === 'vehicle') continue; let best = 1e9, l = WAYS[0].line, at = 0; for (const w of WAYS) w.line.forEach((q, i) => { const d = Math.hypot(q[0] - p.x, q[1] - p.z); if (d < best) { best = d; l = w.line; at = i; } });
      for (const dir of [1, -1]) {
        let i = at, d = 0; while (l[i - dir] && d < 30) { d += Math.hypot(l[i][0] - l[i - dir][0], l[i][1] - l[i - dir][1]); i -= dir; } if (d < 8) continue; const pts: [number, number][] = []; for (let j = i; j !== at; j += dir) pts.push(l[j]); const f = placeFrame(REAL, p).yaw; pts.push([p.x + Math.sin(f) * 10, p.z + Math.cos(f) * 10], [p.x, p.z]);
        const { s } = await along(k, pts), what = `${k} at ${p.name}`; expect(follow(s, pts, 14, C({ diffLock: true }), 60), what).toBe(true); run(s, 2, C({ brake: 1 })); expect(Math.hypot(s.state.pos.x - p.x, s.state.pos.z - p.z), what).toBeLessThan(p.r); const q = { ...s.state.pos }; run(s, 6, C({ direction: -1, throttle: 0.5 })); expect(Math.hypot(s.state.pos.x - q.x, s.state.pos.z - q.z), what).toBeGreaterThan(8); expect(s.state.damage, what).toBeLessThan(0.05);
      }
    }
  }, 60000);
});
it('shows the dirt and the wheel heights of parked trucks', async () => {
  const { s } = await make('moose', -20, -72, Math.PI / 2, REAL, [['b', 'pike', 150, -60]]), b = s.vehicles[0]; expect(b.wheels!.length).toBe(4); expect(b.mudOn).toBe(0); const r = s.rigs[1]; for (let w = 0; w < 4; w++) expect(Math.abs(r.hub[w * 3 + 1] - r.wr[w] * r.R[4] - s.patch.heightAt(r.hub[w * 3], r.hub[w * 3 + 2]))).toBeLessThan(0.05);
  run(s, 6, C({ throttle: 0.9 })); const dirt = s.state.mudOn, y = s.state.wheels.map((w) => w.pos.y); expect(dirt).toBeGreaterThan(0.01); s.enter('b'); const a = s.vehicles.find((v) => v.id === 'a')!; expect(a.mudOn).toBeCloseTo(dirt, 5); expect(a.wheels!.length).toBe(6); a.wheels!.forEach((w, i) => expect(w.pos.y).toBeCloseTo(y[i], 2));
});
describe('the edge of the valley', () => {
  const ALL = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]], out = (p: { x: number; z: number }) => Math.max(Math.abs(p.x), Math.abs(p.z));
  it('brings both trucks to rest before it, on all sides and corners at any speed, unhurt, and lets them back out', async () => {
    for (const k of ['pike', 'moose'] as const) for (const v of [0, 15, 36]) for (const [a, b] of ALL) {
      const yaw = Math.atan2(a, b), { s } = await make(k, a * 262, b * 262, yaw, field(0, 1)), V = s.solver.v, o = s.rig.o, what = `${k} ${a},${b} at ${v}`; V[o] = Math.sin(yaw) * v; V[o + 2] = Math.cos(yaw) * v; for (let i = 0; i < s.rig.nw; i++) V[o + 14 + i] = v / s.rig.wr[i]; let m = 0, was = v, jolt = 0;
      run(s, 18, C({ throttle: 1, diffLock: true }), () => { m = Math.max(m, out(s.state.pos)); jolt = Math.max(jolt, (was - s.state.speed) * 60); was = s.state.speed; }); expect(m, what).toBeLessThan(EDGE); expect(m, what).toBeGreaterThan(EDGE - 8); expect(Math.abs(s.state.speed), what).toBeLessThan(0.05); expect(s.state.damage, what).toBe(0); expect(jolt, what).toBeLessThan(v > 30 ? 30 : 12); expect(s.state.stuck, what).toBeLessThan(0.1); expect(deepest(s), what).toBeLessThan(0.1);
      const q = { ...s.state.pos }; run(s, 4, C({ direction: -1, throttle: 0.7 })); expect(Math.hypot(s.state.pos.x - q.x, s.state.pos.z - q.z), what).toBeGreaterThan(4);
    }
  }, 60000);
  it('holds on the real hills too, where the tester drove out', async () => {
    const bare = { ...REAL, trees: new Float32Array(0), rocks: new Float32Array(0) }; for (const k of ['pike', 'moose'] as const) for (const [a, b] of ALL.slice(0, 4)) for (const t of [-230, -90, 0, 150]) {
      const { s } = await make(k, a ? a * 298 : t, b ? b * 298 : t, Math.atan2(a, b), bare), what = `${k} ${a},${b} ${t}`; let m = 0; run(s, 40, C({ throttle: 1, diffLock: true }), () => { m = Math.max(m, out(s.state.pos)); }); expect(m, what).toBeLessThan(EDGE); if (!s.state.engineOn) continue; const q = { ...s.state.pos }; run(s, 10, C({ direction: -1, throttle: 1, diffLock: true })); expect(out(s.state.pos), what).toBeLessThan(EDGE); if (!s.state.engineOn) continue; /* the river runs out of the valley */ expect(Math.hypot(s.state.pos.x - q.x, s.state.pos.z - q.z), what).toBeGreaterThan(3);
    }
  }, 60000);
  it('lets no truck load, recover or be moved past it, and leaves one that stopped there where it was', async () => {
    for (const [a, b] of ALL) for (const yaw of [0, 0.8, 2.4]) { const { s } = await make('moose', a * 400, b * 400, yaw, field(0, 1), [['b', 'pike', a * 340, b * 290]]); for (const g of s.rigs) expect(out({ x: g.x[0], z: g.x[2] })).toBeLessThan(EDGE); s.recover({ x: 0, z: 0, yaw }); s.moveVehicle('b', { x: a * 500, z: b * 500, yaw }); expect(out(s.vehicles[0].pos)).toBeLessThan(EDGE); s.recover({ x: a * 330, z: b * 330, yaw }); expect(out(s.state.pos)).toBeLessThan(EDGE); run(s, 1, C({ direction: 0 })); expect(s.state.damage).toBe(0); }
    const { s } = await make('moose', 290, 0, Math.PI / 2, field(0, 1)); run(s, 15, C({ throttle: 1 })); const p = { ...s.state.pos }; s.load(s.region, [{ id: 'a', spec: VEHICLES.moose, x: p.x, z: p.z, yaw: Math.PI / 2, fuel: 50, damage: 0 }], 'a'); expect(Math.hypot(s.state.pos.x - p.x, s.state.pos.z - p.z)).toBeLessThan(0.05);
  }, 30000);
  it('keeps cargo and a towed truck inside', async () => {
    const { s } = await make('moose', 285, 0, Math.PI / 2, field(0, 1), [['b', 'pike', 273, 2]]); (['pallet', 'barrel', 'log'] as const).forEach((kind, i) => s.addProp({ id: kind, kind, x: 300, z: 12 + i * 6 })); for (const q of (s.loose as unknown as { list: { rb: { setLinvel(v: unknown, w: boolean): void } }[] }).list) q.rb.setLinvel({ x: 25, y: 3, z: 0 }, true); s.addProp({ id: 'far', kind: 'pallet', x: 350, z: -330 }); const far = s.props.find((q) => q.def.id === 'far')!; expect(out(far.pos)).toBeLessThan(EDGE); expect(s.attachWinch('b')).toBe(true);
    run(s, 25, C({ throttle: 0.8 }), () => { for (const q of s.props) if (out(q.pos) > EDGE + 0.01) throw new Error(`${q.def.id} is out at ${q.pos.x}`); }); expect(s.state.pos.x).toBeGreaterThan(300); run(s, 20, C({ direction: 0, winch: 1, handbrake: true })); expect(out(s.state.pos)).toBeLessThan(EDGE); expect(out(s.vehicles[0].pos)).toBeLessThan(EDGE); expect(s.state.damage).toBeLessThan(0.05);
  });
});
it('burns fuel, stops without it, and stands up again after a rollover', async () => {
  const { s, log } = await make('pike', 0, 0, 0, field()); hold(s, 20, 10, C()); expect(s.state.fuel).toBeLessThan(50); expect(s.state.fuel).toBeGreaterThan(49); s.setFuel(0); run(s, 1, C({ throttle: 1 })); expect(s.state.engineOn).toBe(false); expect(log.some((l) => JSON.stringify(l).includes('fuel'))).toBe(true);
  s.setFuel(20); s.rig.q.set([0, 0, Math.SQRT1_2, Math.SQRT1_2]); s.rig.x[1] += 1; run(s, 3, C()); expect(log.some((l) => l[0] === 'off:rollover')).toBe(true); s.recover({ x: 5, z: 5, yaw: 1 }); run(s, 1.5, C({ throttle: 0.5 })); expect(s.rig.upright).toBeGreaterThan(0.95); expect(s.state.speed).toBeGreaterThan(0.5);
});
it('survives four minutes of nonsense', async () => {
  const { s } = await make('pike', 0, -50, 0, REAL, [['b', 'moose', 9, -44], ['d', 'pike', -6, -40]]); let x = 7; const rnd = () => { x = (Math.imul(x, 1103515245) + 12345) | 0; return (x >>> 1) / 2147483648; }; for (let i = 0; i < 10; i++) s.addProp({ id: `c${i}`, kind: (['log', 'pallet', 'barrel', 'boulder', 'bricks'] as const)[i % 5], x: -8 + i * 2, z: -52 + rnd() * 9 }); let c = C();
  for (let i = 0; i < 60 * 240; i++) {
    if (i % 50 === 0) c = C({ throttle: rnd() > 0.2 ? rnd() : 0, brake: rnd() > 0.8 ? rnd() : 0, steer: rnd() * 2 - 1, direction: ([1, 1, 1, -1, 0] as const)[Math.floor(rnd() * 5)], range: rnd() > 0.7 ? 'low' : 'auto', awd: rnd() > 0.4, diffLock: rnd() > 0.6, handbrake: rnd() > 0.95, winch: rnd() > 0.7 ? 1 : rnd() > 0.8 ? -1 : 0, engineOn: rnd() > 0.02 });
    if (i % 900 === 0) { const a = s.anchors(); if (a.length) s.attachWinch(a[Math.floor(rnd() * a.length)].id); } if (i % 900 === 300) s.releaseWinch(); if (i % 777 === 0) s.enter('abd'[Math.floor(rnd() * 3)]); if (i % 300 === 0) s.strap(`c${Math.floor(rnd() * 10)}`); if (i % 2500 === 2400) s.recover({ x: rnd() * 500 - 250, z: rnd() * 500 - 250, yaw: rnd() * 6 }); if (i % 2000 === 0) { s.setFuel(50); s.setDamage(0); }
    s.step(i % 7 ? 1 / 60 : 0.08 * rnd(), c); const p = s.state; if (!Number.isFinite(p.pos.x + p.pos.y + p.pos.z + p.speed + p.quat.x + p.winch.tension + p.rpm + p.wheels[0].load) || Math.hypot(p.vel.x, p.vel.y, p.vel.z) > 45 || p.pos.y < s.patch.heightAt(p.pos.x, p.pos.z) - 3) throw new Error(`broke at ${i}: ${JSON.stringify(p.pos)}`);
  }
}, 60000);
it('does not hunt between gears at a steady speed, on rough ground or on a climb', async () => {
  for (const [k, id, v] of [['pike', 'low', 22], ['pike', 'climb', 22], ['moose', 'low', 22], ['moose', 'climb', 20]] as const) { const w = WAYS.find((q) => q.id === id)!.line, { s } = await along(k, w); let gear = 0, n = 0, t = 0; expect(follow(s, w, v, C(), 100, () => { t += 1 / 60; if (s.state.gear !== gear) { gear = s.state.gear; if (t > 10) n++; } })).toBe(true); expect(n / (t - 10) * 60, `${k} on ${id}`).toBeLessThan(4); }
}, 30000);
it('moves parked vehicles and straps cargo to them without driving them', async () => {
  const { s } = await make('pike', 0, 0, 0, field(0, 1), [['b', 'moose', 200, 200]]); s.addProp({ id: 'p', kind: 'pallet', x: 30, z: 0 }); expect(s.strap('p', 'b')).toBe(true); expect(s.vehicles[0].cargo).toEqual(['p']); const p = s.props.find((q) => q.def.id === 'p')!; expect(Math.hypot(p.pos.x - 200, p.pos.z - 200)).toBeLessThan(4);
  expect(s.moveVehicle('b', { x: 10, z: 12, yaw: 1 })).toBe(true); run(s, 3, C({ direction: 0 })); expect(s.vehicles[0].pos.x).toBeCloseTo(10, 1); expect(Math.hypot(p.pos.x - 10, p.pos.z - 12)).toBeLessThan(4); expect(s.moveVehicle('zz', { x: 0, z: 0, yaw: 0 })).toBe(false);
});
