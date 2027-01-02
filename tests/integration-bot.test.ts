/** Checks the tester's own toolkit: kinematics and bot logic. Real-physics tests live in tests/pending/ until integration. */
import { describe, expect, it } from 'vitest';
import { SPEC, backhoeFK, loaderFK, type BackhoeJoints } from '../src/spec';
import { DEG, attitude, backhoeIK, backhoeIKNear, bucketLowest, carryPose, loaderIK, loaderLow, armPlane, toLocal, toWorld, yawOf, yawQuat } from './bot/ik';
import { Bot, findBadState } from './bot/bot';
import { createFakeSim } from './bot/fake-sim';

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (r: { min: number; max: number }) => r.min + rnd() * (r.max - r.min);

describe('kinematics', () => {
  it('recovers random joint sets from the tip and attitude', () => {
    const B = SPEC.backhoe;
    let n = 0;
    for (let i = 0; i < 2000; i++) {
      const j: BackhoeJoints = { swing: pick(B.swing), boom: pick(B.boom), dipper: pick(B.dipper), bucket: pick(B.bucket) };
      const { foot, wrist, tip } = backhoeFK(j);
      const out = (p: { x: number; z: number }) => p.x * Math.sin(j.swing) - (p.z - B.kingpost.z) * Math.cos(j.swing);
      if (out(tip) < 0.05 || out(wrist) < out(foot) - 10) continue; // behind the swing axis: swing is ambiguous
      const r = backhoeIK(tip, attitude(j));
      expect(r, JSON.stringify(j)).not.toBeNull();
      for (const k of ['swing', 'boom', 'dipper', 'bucket'] as const) expect(r![k]).toBeCloseTo(j[k], 5);
      n++;
    }
    expect(n).toBeGreaterThan(1000);
  });
  it('refuses points out of reach and outside the swing arc', () => {
    expect(backhoeIK(armPlane(0, 9, 0), -Math.PI / 2)).toBeNull();
    expect(backhoeIKNear({ x: 2, y: 0, z: 1 }, -Math.PI / 2)).toBeNull();
  });
  it('swings + toward machine left', () => {
    expect(backhoeIKNear({ x: 2.5, y: 0, z: -4.5 }, -90 * DEG)!.swing).toBeGreaterThan(0);
  });
  it('solves the loader for lip height and floor angle', () => {
    for (const [y, f] of [[0.05, -10 * DEG], [0.3, 0], [1.5, 20 * DEG], [2.8, -40 * DEG]]) {
      const r = loaderIK(y, f)!;
      expect(loaderFK(r.arm, r.bucket).lip.y).toBeCloseTo(y, 6);
      expect(r.arm + r.bucket).toBeCloseTo(f, 6);
    }
    expect(loaderIK(6)).toBeNull();
    const low = loaderLow(0.04)!;
    expect(loaderFK(low.arm, low.bucket).lip.y).toBeCloseTo(0.04, 6);
  });
  it('round-trips frames and yaw', () => {
    const f = { pos: { x: 3, y: 1, z: -2 }, quat: yawQuat(1.1) }, p = { x: 0.4, y: 2, z: -5 };
    const q = toLocal(f, toWorld(f, p));
    for (const k of ['x', 'y', 'z'] as const) expect(q[k]).toBeCloseTo(p[k], 9);
    expect(yawOf(f.quat)).toBeCloseTo(1.1, 9);
    expect(toWorld({ pos: { x: 0, y: 0, z: 0 }, quat: yawQuat(0.3) }, { x: 0, y: 0, z: 1 }).x).toBeGreaterThan(0); // + yaw = left
  });
  it('finds carry poses that really clear the height', () => {
    for (const h of [1, 1.8, 2.45]) expect(bucketLowest(carryPose(0.5, h)!.joints)).toBeGreaterThanOrEqual(h);
    expect(carryPose(0, 6)).toBeNull();
  });
});

describe('bot logic on the kinematic stand-in', () => {
  it('reaches a world point from a turned, offset machine', () => {
    const sim = createFakeSim({ x: 4, z: -3, yaw: 2 }), bot = new Bot(sim);
    const p = toWorld(sim.state, { x: 1, y: 0.3, z: -5 });
    const r = bot.reach(p, -80 * DEG);
    expect(r.ok, r.why).toBe(true);
    const t = bot.tipWorld();
    expect(Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z)).toBeLessThan(0.15);
  });
  it('reports an unreachable point instead of claiming success', () => {
    const r = new Bot(createFakeSim()).reach({ x: 0, y: 0, z: -12 }, -90 * DEG);
    expect(r).toMatchObject({ ok: false, why: 'unreachable' });
  });
  it('digs, loads a truck alongside, and stows', () => {
    const sim = createFakeSim({ props: [{ id: 't', kind: 'truck', x: 3.5, z: -3, yaw: 0 }] }), bot = new Bot(sim);
    expect(bot.stabilise().ok).toBe(true);
    for (let i = 1; i <= 2; i++) {
      const d = bot.dig({ x: 0, z: -5.6, bottom: -0.4 });
      expect(d.ok, d.why).toBe(true);
      expect(d.volume).toBeGreaterThan(0.1);
      const t = bot.dumpInTruck(sim.props[0]);
      expect(t.ok, t.why).toBe(true);
      expect(t.added).toBeGreaterThan(0.1);
    }
    const s = bot.stow();
    expect(s.ok, s.why).toBe(true);
    expect(sim.state.seat).toBe('drive');
  });
  it('drives to points ahead, behind, and onto a heading', () => {
    const sim = createFakeSim(), bot = new Bot(sim);
    for (const t of [{ x: 6, z: 10 }, { x: 6, z: 3, reverse: true }, { x: 12, z: 20, yaw: 0.5 }]) {
      const r = bot.driveTo(t);
      expect(r.ok, `${JSON.stringify(t)} ${r.why}`).toBe(true);
    }
    const r = bot.turnTo(-2);
    expect(r.ok, r.why).toBe(true);
    expect(Math.abs(sim.state.speed)).toBeLessThan(0.05);
  });
  it('scoops with the loader and tips into a truck', () => {
    const sim = createFakeSim({ props: [{ id: 't', kind: 'truck', x: 9, z: 1.3, yaw: 0 }] }), bot = new Bot(sim);
    const s = bot.scoop({ x: 0, z: 10 });
    expect(s.ok, s.why).toBe(true);
    expect(s.volume).toBeGreaterThan(0.9);
    const t = bot.turnTo(Math.PI / 2);
    expect(t.ok, t.why).toBe(true);
    const sq = bot.driveTo({ x: 3, z: 0, yaw: Math.PI / 2, reverse: sim.state.pos.x > 3 });
    const d = bot.loaderDumpInTruck(sim.props[0]);
    expect(d.added, `${d.why} ${sq.why}`).toBeGreaterThan(0.9);
  });
  it('spots corrupt state', () => {
    const sim = createFakeSim();
    expect(findBadState(sim)).toBeNull();
    sim.state.boom = NaN;
    expect(findBadState(sim)).toMatch(/boom/);
  });
});
