/** Abuse of the breaker, the forks and changing tools. Prints measurements; asserts only what must never happen. */
import { beforeAll, describe, expect, it } from 'vitest';
import { createBus } from '../../src/bus';
import { sandboxSite } from '../../src/career/jobs';
import { PROPS, type PropDef, type PropKind, type SiteDef, type Soil } from '../../src/contracts';
import { createSim } from '../../src/physics';
import { Bot, findBadState } from '../bot/bot';
import { DEG, backhoeIKNear, rotate, toLocal } from '../bot/ik';
import { chiselY, forkPose, hammerAt, pickUp, solidAt, standFor } from '../bot/tools';

const bus = createBus(); let sim: Awaited<ReturnType<typeof createSim>> & { soilTotal?: () => number };
beforeAll(async () => { sim = await createSim(bus); });
type Fit = { rearTool?: 'breaker' | 'bucket'; frontTool?: 'forks' | 'bucket' };
const TOOLS: Fit = { rearTool: 'breaker', frontTool: 'forks' }, BARE: Fit = { rearTool: 'bucket', frontTool: 'bucket' };
const site = (o: Partial<SiteDef> = {}): SiteDef => ({ id: 't', name: '', seed: 5, biome: 'farm', hour: 12, weather: 'clear', wetness: 0.1, layers: [{ soil: 'topsoil', thickness: 0.3 }, { soil: 'clay', thickness: 9 }], ground: [], props: [], spawn: { x: 0, z: 0, yaw: 0 }, markers: [], ...o });
const hard = (soil: Soil): Partial<SiteDef> => ({ layers: [{ soil, thickness: 9 }] });
const begin = (o: Partial<SiteDef>, t: Fit, dt = 1 / 60) => { sim.setTuning({ ...BARE, ...t }); sim.loadSite(site(o)); const b = new Bot(sim, { dt }); b.c.parkBrake = true; b.wait(1); b.c.parkBrake = false; return b; };
const len = (v: { x: number; y: number; z: number }) => Math.hypot(v.x, v.y, v.z), up = () => rotate(sim.state.quat, { x: 0, y: 1, z: 0 }).y;
/** Watches speeds and heights of the machine and everything loose. */
class Eye {
  v = 0; y = -99; pv = 0; py = -99; who = ''; pitch = 0; low = 99; was = sim.props.map((p) => ({ ...p.pos }));
  look(dt = 1 / 60) {
    const s = sim.state; this.v = Math.max(this.v, len(s.vel)); this.y = Math.max(this.y, s.pos.y); this.pitch = Math.max(this.pitch, Math.abs(s.tilt.pitch) / DEG);
    sim.props.forEach((p, i) => { if (PROPS[p.def.kind].mass === 0 || p.pos.y < -20) return; const w = this.was[i], v = Math.hypot(p.pos.x - w.x, p.pos.y - w.y, p.pos.z - w.z) / dt; Object.assign(w, p.pos); if (v > this.pv && Math.max(Math.abs(p.pos.x), Math.abs(p.pos.z)) < 38) { // not things crushed against the edge of the map
 this.pv = v; this.who = p.def.id; } this.py = Math.max(this.py, p.pos.y); this.low = Math.min(this.low, p.pos.y - sim.terrain.heightAt(p.pos.x, p.pos.z)); });
  }
  /** Things may have moved unseen since the last look. */
  restart() { sim.props.forEach((p, i) => Object.assign(this.was[i], p.pos)); }
  text() { return `machine ${this.v.toFixed(1)} m/s, top ${this.y.toFixed(2)} m, pitch ${this.pitch.toFixed(0)}; props ${this.pv.toFixed(1)} m/s (${this.who}), top ${this.py.toFixed(2)} m, lowest ${this.low.toFixed(2)}`; }
}
const run = (b: Bot, sec: number, e: Eye, each: (t: number) => void = () => {}) => { const t0 = b.time; e.restart(); while (b.time < t0 + sec) { each(b.time - t0); b.step(); e.look(); } };
const ok = (b: Bot, e: Eye, machine = 8, props = 12) => { expect(b.bad).toBeNull(); expect(findBadState(sim)).toBeNull(); expect.soft(e.v, 'machine speed').toBeLessThan(machine); expect.soft(e.pv, `${e.who} speed`).toBeLessThan(props); expect.soft(e.low, 'a prop sank').toBeGreaterThan(-1); };
const balance = (v0: number, tol = 2e-3) => { const d = sim.soilTotal!() - v0; expect.soft(Math.abs(d), 'soil balance').toBeLessThan(tol); return d.toExponential(1); };
const heap = { ground: [{ type: 'pile' as const, shape: { type: 'circle' as const, x: 0, z: 7, r: 2.6 }, height: 1.4, soil: 'gravel' as Soil }] };

describe('changing tools at the wrong moment', () => {
  it('with both buckets full, driving and swinging', () => {
    const b = begin(heap, BARE), v0 = sim.soilTotal!(); b.scoop({ x: 0, z: 7, push: 1.2 }); const front = sim.state.front.volume; b.stabilise(); b.dig({ x: 0, z: -5.8, bottom: -0.35 }); const rear = sim.state.rear.volume, e = new Eye();
    run(b, 1, e, () => { b.c.swing = 1; }); sim.setTuning(TOOLS); const held = sim.state.front.volume + sim.state.rear.volume; run(b, 3, e, () => { b.c.swing = -1; b.c.aux = 1; });
    b.stow(); run(b, 4, e, (t) => { b.c.direction = 1; b.c.throttle = 1; b.c.steer = Math.sin(t * 2); if (Math.floor(t * 60) % 20 === 0) sim.setTuning(Math.floor(t * 3) % 2 ? TOOLS : BARE); }); b.stop();
    console.log(`swap loaded (${front.toFixed(2)} + ${rear.toFixed(2)} m3, ${held} left after): ${e.text()}, soil ${balance(v0)}`); expect(held).toBe(0); ok(b, e);
  });
  it('every frame for ten seconds, joints working', () => {
    const b = begin({ ...heap, props: [{ id: 'p', kind: 'pallet', x: 0, z: 3.6 }, { id: 'r', kind: 'boulder', x: 0, z: -5 }] }, BARE), v0 = sim.soilTotal!(), e = new Eye(); b.stabilise(); let n = 0;
    run(b, 10, e, (t) => { sim.setTuning({ rearTool: n % 2 ? 'breaker' : 'bucket', frontTool: n++ % 3 ? 'forks' : 'bucket' }); b.c.boom = Math.sin(t * 1.3); b.c.dipper = Math.cos(t); b.c.bucket = Math.sin(t * 2); b.c.swing = Math.sin(t * 0.7); b.c.aux = 1; }); b.release(); run(b, 2, e);
    console.log(`swap every frame: ${e.text()}, soil ${balance(v0, 0.5)} (boulder broken ${sim.props[1].pos.y < -20})`); ok(b, e);
  });
  it('with the teeth buried, and with the point in a hole', () => {
    for (const soil of ['clay', 'rock'] as const) { const b = begin(hard(soil), { rearTool: soil === 'clay' ? 'bucket' : 'breaker' }), v0 = sim.soilTotal!(), e = new Eye(); b.stabilise(); b.c.rpm = 1;
      if (soil === 'clay') for (let i = 0; i < 4; i++) { b.dig({ x: 0, z: -5.6, bottom: -0.3 * (i + 1) }); b.dump({ x: 3.5, z: -4.8, clear: 1.25 }); } else hammerAt(b, { x: 0, z: -5.2 }, -0.4, { timeout: 20 });
      b.reach({ x: 0, y: -0.5, z: -5.2 }, -90 * DEG, { timeout: 4 }); const at = b.tipWorld().y; sim.setTuning({ rearTool: soil === 'clay' ? 'breaker' : 'bucket' }); run(b, 2, e); run(b, 2, e, () => { b.c.boom = -1; b.c.aux = 1; }); run(b, 3, e, () => { b.c.boom = 1; }); b.release();
      console.log(`swap in ${soil} with the tip at ${at.toFixed(2)}: ${e.text()}, soil ${balance(v0)}`); ok(b, e, 3); }
  });
  it('while carrying a load, and with a fixed thing where the forks appear', () => {
    for (const kind of ['bricks', 'pipe'] as const) { const b = begin({ props: [{ id: 'p', kind, x: 0, z: 6 }] }, TOOLS), p = sim.props[0]; const r = pickUp(b, p, 0); const hi = forkPose(1.8, 5 * DEG); b.moveLoader(hi.arm, hi.bucket); const e = new Eye(), y = p.pos.y; sim.setTuning({ frontTool: 'bucket' }); run(b, 1.5, e); sim.setTuning({ frontTool: 'forks' }); run(b, 3, e); console.log(`swap under ${kind} held at ${y.toFixed(2)} m (${r.ok}): ${e.text()}, now at ${p.pos.y.toFixed(2)}`); ok(b, e); }
    for (const [kind, z, yaw] of [['container', 3.9, Math.PI / 2], ['wall', 3.0, 0], ['truck', 3.9, Math.PI / 2], ['car', 3.6, Math.PI / 2]] as const) { const b = begin({ props: [{ id: 'f', kind, x: 0, z, yaw }] }, BARE), e = new Eye(); for (const t of [TOOLS, BARE, TOOLS]) { sim.setTuning(t); run(b, 1.5, e, () => { b.c.loaderArm = 0.5; }); } console.log(`forks appear inside a ${kind}: ${e.text()}, upright ${up().toFixed(2)}`); ok(b, e, 3); }
  });
});

describe('breaker', () => {
  it('breaks the ground under its own pads and wheels', () => {
    const b = begin(hard('rock'), { rearTool: 'breaker' }), v0 = sim.soilTotal!(), e = new Eye(); b.stabilise(); b.c.rpm = 1; let got = 0, tried = 0, near = -9; const y0 = sim.state.pos.y;
    for (const x of [1.3, 0.9, -0.9, -1.3, 0, 1.6, -1.6]) for (const z of [-3.9, -3.5, -3.1, -2.8, -2.5]) { const w = { x: sim.state.pos.x + x, z: sim.state.pos.z + z }; tried++; const r = hammerAt(b, w, solidAt(b, w) - 0.25, { timeout: 8 }); if (r.down > 0.1) { got++; near = Math.max(near, z); } }
    b.release(); run(b, 3, e); console.log(`under itself: ${got} of ${tried} spots broken, nearest ${near} m (rear axle -1.09): sank ${(y0 - sim.state.pos.y).toFixed(2)} m, tilt ${(sim.state.tilt.pitch / DEG).toFixed(0)}/${(sim.state.tilt.roll / DEG).toFixed(0)}, ${e.text()}, soil ${balance(v0)}`); ok(b, e, 4);
  });
  it('ground gives way all round the pads at once', () => {
    const b = begin(hard('rock'), { rearTool: 'breaker' }), e = new Eye(); b.stabilise(); const t = sim.terrain; for (let k = 0; k < t.n; k++) for (let i = 0; i < t.n; i++) { const x = i * t.cell - t.half, z = k * t.cell - t.half; if (z < -1.6 && z > -4 && Math.abs(x) < 2.2) t.height[k * t.n + i] -= 0.5; } run(b, 3, e); run(b, 6, e, () => { b.c.aux = 1; b.c.boom = -1; });
    console.log(`pads over a 0.5 m pit, then leaning on the breaker: ${e.text()}, upright ${up().toFixed(2)}`); ok(b, e, 5);
  });
  it.each(['rock', 'clay'] as const)('ten minutes of holding everything down on %s', (soil) => {
    const b = begin(hard(soil), { rearTool: 'breaker' }), v0 = sim.soilTotal!(); b.stabilise(); b.c.rpm = 1; b.moveJoints({ swing: 0, dipper: -95 * DEG, bucket: -25 * DEG, boom: 30 * DEG }); let rolls = 0, n = 0; const off = bus.on('rollover', () => { rolls++; }), of2 = bus.on('hammer', () => { n++; }), e = new Eye(), a = { ...sim.state.pos };
    run(b, 600, e, () => { b.c.boom = -1; b.c.aux = 1; }); off(); of2(); const s = sim.state; console.log(`10 min flat out on ${soil}: ${n} blows, crept ${Math.hypot(s.pos.x - a.x, s.pos.z - a.z).toFixed(2)} m, resting at pitch ${(s.tilt.pitch / DEG).toFixed(0)} deg, rear up ${(s.pos.y - a.y).toFixed(2)} m, rollovers ${rolls}, ${e.text()}, soil ${balance(v0)}`); ok(b, e, 4);
    b.release(); b.c.aux = 0; b.c.boom = 1; run(b, 3, e); b.release(); run(b, 3, e); console.log(`  let go: pitch ${(s.tilt.pitch / DEG).toFixed(0)} deg, upright ${up().toFixed(2)}`); expect(up()).toBeGreaterThan(0.95);
  });
  it('ten minutes of walking the point over rock like a player', () => {
    const b = begin(hard('rock'), { rearTool: 'breaker' }), v0 = sim.soilTotal!(), e = new Eye(); b.stabilise(); b.c.rpm = 1; let i = 0, low = 0; while (b.time < 600) { const a = (i * 2.4) % 1.9 - 0.95, r = 2.6 + ((i++ * 0.37) % 1.6), p = { x: sim.state.pos.x + Math.sin(a) * r, z: sim.state.pos.z - 1.75 - Math.cos(a) * r }; hammerAt(b, p, solidAt(b, p) - 0.25, { timeout: 7 }); e.v = Math.max(e.v, len(sim.state.vel)); low = Math.min(low, solidAt(b, p)); }
    console.log(`10 min over an arc: ${i} spots, deepest solid ${low.toFixed(2)} m, ${e.text()}, soil ${balance(v0)}`); ok(b, e, 4);
  });
  it.each(['container', 'truck', 'car', 'concrete_block', 'pallet', 'log', 'pipe', 'buried_pipe', 'house'] as const)('hammering a %s', (kind) => {
    const fixedFar = kind === 'house' ? -9 : -5.2, b = begin({ props: [{ id: 'o', kind, x: 0, z: fixedFar, yaw: Math.PI / 2, ...(kind === 'buried_pipe' ? { y: -0.35 } : {}) }] }, { rearTool: 'breaker' }), e = new Eye(); let strikes = 0, broke = 0; const o1 = bus.on('utilityStrike', () => { strikes++; }), o2 = bus.on('hammer', (h) => { broke += h.broke; }), v0 = sim.soilTotal!(); b.stabilise(); b.c.rpm = 1; b.moveJoints({ boom: 50 * DEG, dipper: kind === 'house' ? -50 * DEG : -95 * DEG, bucket: -45 * DEG });
    run(b, 25, e, () => { const t = b.tipWorld(), j = backhoeIKNear(toLocal(sim.state, { x: sim.props[0].pos.y < -20 ? 0 : sim.props[0].pos.x, y: t.y - 0.05, z: -5.2 }), -90 * DEG), q = b.joints(); if (j) for (const k of ['swing', 'boom', 'dipper', 'bucket'] as const) b.c[k] = Math.max(-1, Math.min(1, (j[k] - q[k]) * 12 * (k === 'bucket' ? -1 : 1))); b.c.aux = 1; }); o1(); o2(); b.release(); b.c.aux = 0; run(b, 2, e);
    console.log(`hammer ${kind}: strikes ${strikes}, rubble ${broke.toFixed(2)} m3, point at ${chiselY(b).toFixed(2)}, ${e.text()}, soil ${balance(v0)}`); ok(b, e, 5);
  });
});

describe('forks', () => {
  it.each([['container', 0], ['truck', Math.PI / 2], ['wall', 0], ['house', 0], ['car', Math.PI / 2], ['shed', 0], ['barrier', 0], ['concrete_block', 0], ['boulder', 0]] as const)('tines jammed under a %s and lifted with all it has', (kind, yaw) => {
    const [hx, , hz] = PROPS[kind].half, near = yaw ? hx : hz; for (const h of [0.02, 0.3]) { const b = begin({ props: [{ id: 'o', kind, x: 0, z: 5 + near, yaw }] }, TOOLS), lo = forkPose(h), e = new Eye(); b.moveLoader(lo.arm, lo.bucket); run(b, 8, e, () => { b.c.direction = 1; b.c.throttle = 1; }); const z = sim.state.pos.z;
      run(b, 8, e, (t) => { b.c.loaderArm = 1; b.c.loaderBucket = t > 3 ? 1 : -1; b.c.throttle = 1; }); run(b, 4, e, () => { b.c.loaderArm = -1; b.c.loaderBucket = -1; }); b.release(); b.stop(); const x = { ...sim.state.pos }; const z0 = sim.state.pos.z, back = (sec: number) => { run(b, sec, e, () => b.pedals(-1, 1.5)); b.stop(); return z0 - sim.state.pos.z > 2; };
      let free = back(6) ? 'reversing' : ''; if (!free) { run(b, 5, e, () => { b.c.loaderArm = -1; b.c.loaderBucket = -1; }); b.release(); if (back(6)) free = 'tipping down and reversing'; } if (!free) { run(b, 5, e, () => { b.c.loaderArm = 1; b.c.loaderBucket = 1; }); b.release(); if (back(6)) free = 'curling up and reversing'; } if (!free) { sim.recover(); b.wait(2); if (back(8)) free = 'the recovery truck'; } const r = { ok: !!free, why: free };
      console.log(`jam ${kind} at ${h}: stopped at z ${z.toFixed(1)}, ${e.text()}, rear axle min, backs away ${r.ok} ${r.why ?? ''} from ${x.z.toFixed(1)}, upright ${up().toFixed(2)}`); ok(b, e, 8, 12); expect.soft(r.ok, 'stuck under it').toBe(true); }
  });
  it('tines rammed into the ground, and a load squeezed against a wall', () => {
    const b = begin(hard('clay'), TOOLS), e = new Eye(), v0 = sim.soilTotal!(); run(b, 10, e, (t) => { b.c.loaderArm = -1; b.c.loaderBucket = -1; b.c.direction = t % 4 < 2 ? 1 : -1; b.c.throttle = 1; }); console.log(`tines down hard while driving: ${e.text()}, soil ${balance(v0)}`); ok(b, e);
    for (const kind of ['pallet', 'bricks', 'pipe', 'boulder'] as const) { const c = begin({ props: [{ id: 'p', kind, x: 0, z: 5 }, { id: 'w', kind: 'container', x: 0, z: 7.5, yaw: Math.PI / 2 }] }, TOOLS), lo = forkPose(0.02), f = new Eye(); c.moveLoader(lo.arm, lo.bucket); run(c, 15, f, (t) => { c.c.direction = 1; c.c.throttle = 1; c.c.loaderArm = Math.sin(t * 2); c.c.loaderBucket = Math.cos(t * 3); }); c.stop(); c.release(); run(c, 2, f); console.log(`squeeze ${kind} on a container: ${f.text()}`); ok(c, f, 8, 12); }
  });
  it('recovery, hard braking and the map edge with a load up', () => {
    const b = begin({ props: [{ id: 'p', kind: 'bricks', x: 0, z: 6 }] }, TOOLS), p = sim.props[0]; pickUp(b, p, 0); const hi = forkPose(2, 6 * DEG); b.moveLoader(hi.arm, hi.bucket); const e = new Eye(); run(b, 5, e, () => { b.c.direction = -1; b.c.throttle = 1; }); run(b, 2, e, () => { b.c.throttle = 0; b.c.brake = 1; }); console.log(`full speed back and brake, load at ${p.pos.y.toFixed(2)}: ${e.text()}, still held ${sim.state.forks!.ids.length}`); ok(b, e);
    pickUp(b, p, 0); const f = new Eye(); sim.recover({ x: 3, z: 0, yaw: 1 }); run(b, 3, f); console.log(`recovery with a load: ${f.text()}, forks say ${JSON.stringify(sim.state.forks)}`); ok(b, f, 8, 15);
  });
  it('lifts a stack of two, and a load already held by something else', () => {
    const b = begin({ props: [{ id: 'a', kind: 'pallet', x: 0, z: 6 }, { id: 'b', kind: 'bricks', x: 0, z: 6, y: 0.92 } as PropDef] }, TOOLS); const r = pickUp(b, sim.props[0], 0), e = new Eye(); run(b, 4, e, () => { b.c.direction = -1; b.c.throttle = 0.3; }); console.log(`stack of two: ${r.ok} ${JSON.stringify(sim.state.forks)}, second at ${sim.props[1].pos.y.toFixed(2)}, ${e.text()}`); ok(b, e);
  });
});

describe('random play and cost', () => {
  const KINDS: PropKind[] = ['pallet', 'bricks', 'pipe', 'log', 'boulder', 'concrete_block', 'barrel', 'cone'];
  const crowd = (n: number, kinds = KINDS): PropDef[] => Array.from({ length: n }, (_, i) => ({ id: `k${i}`, kind: kinds[i % kinds.length], x: -7.5 + (i % 6) * 3, z: 5 + Math.floor(i / 6) * 2.4, yaw: i * 0.7 }));
  it('random levers with both tools, swapping now and then, on every free-dig site', () => {
    const rows: string[] = []; for (const biome of ['village', 'farm', 'suburb', 'quarry', 'highway', 'coast'] as const) { sim.setTuning({ ...TOOLS }); const s = sandboxSite(biome); s.props = [...s.props, { id: 'zz1', kind: 'pallet', x: s.spawn.x + 1, z: s.spawn.z + 5 }, { id: 'zz2', kind: 'bricks', x: s.spawn.x, z: s.spawn.z - 6 }]; sim.loadSite(s); const b = new Bot(sim), e = new Eye(); let n = 11; const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647 * 2 - 1; let next = 0;
      run(b, 180, e, (t) => { if (t < next) return; next = t + 0.5 + Math.abs(rnd()) * 2; const c = b.c; c.seat = rnd() > 0 ? 'dig' : 'drive'; c.direction = rnd() > 0 ? 1 : -1; c.throttle = Math.abs(rnd()); c.steer = rnd(); c.brake = rnd() > 0.7 ? 1 : 0; for (const k of ['loaderArm', 'loaderBucket', 'swing', 'boom', 'dipper', 'bucket', 'stabL', 'stabR'] as const) c[k] = rnd(); c.aux = rnd() > -0.3 ? 1 : 0; if (rnd() > 0.8) sim.setTuning({ rearTool: rnd() > -0.5 ? 'breaker' : 'bucket', frontTool: rnd() > -0.5 ? 'forks' : 'bucket' }); if (up() < 0.3) sim.recover({ x: sim.state.pos.x, z: sim.state.pos.z, yaw: 0 }); });
      rows.push(`${biome}: ${e.text()} ${b.bad ?? ''}`); ok(b, e, 15, 20); } console.log(rows.join('\n'));
  });
  it('step time with 24 loose things', () => {
    const rows: string[] = []; const time = (what: string, props: PropDef[], tools: Fit, work: (b: Bot, t: number) => void, sec = 40, soil: Soil = 'topsoil') => {
      const b = begin({ ...hard(soil), props }, tools), ts: number[] = [], e = new Eye(), t0 = b.time; while (b.time < t0 + sec) { work(b, b.time - t0); const a = performance.now(); b.step(); ts.push(performance.now() - a); e.look(); } const w = ts.slice(60).sort((x, y) => x - y), q = (f: number) => w[Math.min(w.length - 1, Math.floor(w.length * f))].toFixed(2); rows.push(`${what.padEnd(44)} median ${q(0.5)} p95 ${q(0.95)} p99 ${q(0.99)} worst ${q(1)} ms; over 4 ms: ${w.filter((v) => v > 4).length} of ${w.length}`); ok(b, e, 15, 20);
    };
    const plough = (b: Bot, t: number) => { const p = forkPose(0.05); if (t < 2) { b.c.loaderArm = Math.max(-1, Math.min(1, (p.arm - sim.state.loaderArm) * 5)); b.c.loaderBucket = Math.max(-1, Math.min(1, (p.bucket - sim.state.loaderBucket) * 5)); return; } b.c.loaderArm = b.c.loaderBucket = 0; b.c.direction = t % 16 < 9 ? 1 : -1; b.c.throttle = 0.7; b.c.steer = Math.sin(t * 0.7) * 0.5; };
    const break_ = (b: Bot, t: number) => { b.c.seat = 'dig'; b.c.rpm = 1; b.c.parkBrake = true; b.c.aux = 1; b.c.boom = t % 6 < 4 ? -0.6 : 0.6; b.c.swing = Math.sin(t) * 0.5; };
    time('nothing loose, parked', [], BARE, () => {}); time('nothing loose, driving', [], BARE, plough);
    time('24 mixed, parked', crowd(24), TOOLS, () => {}); time('24 mixed, ploughing with forks', crowd(24), TOOLS, plough); time('24 mixed, ploughing with the bucket', crowd(24), BARE, plough);
    time('24 pallets and bricks, ploughing with forks', crowd(24, ['pallet', 'bricks']), TOOLS, plough); time('24 pipes and logs, ploughing with forks', crowd(24, ['pipe', 'log']), TOOLS, plough);
    time('24 mixed, breaking rock', crowd(24), TOOLS, break_, 40, 'rock'); time('24 boulders and blocks round the breaker', crowd(24, ['boulder', 'concrete_block']).map((p, i) => ({ ...p, x: -2.5 + (i % 6), z: -4.2 - Math.floor(i / 6) * 1.1 })), TOOLS, break_, 40, 'rock');
    const wall = Array.from({ length: 24 }, (_, i): PropDef => ({ id: `s${i}`, kind: 'pallet', x: -3 + (i % 6) * 1.25, z: 6, y: Math.floor(i / 6) * 0.92 })); time('24 pallets stacked four high, rammed', wall, TOOLS, plough);
    console.log(rows.join('\n'));
  });
});
