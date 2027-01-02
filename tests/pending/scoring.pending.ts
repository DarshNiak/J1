/** Does the scoring pass work that is visibly unfinished? Ground is set by hand, pipes settle in the real physics. */
import { expect, it } from 'vitest';
import { createBus } from '../../src/bus';
import { createSim } from '../../src/physics';
import { JOBS } from '../../src/career/jobs';
import { gauge, bodyOf } from '../../src/career/objectives';
import { spotsFor, nearestSpot } from '../../src/career/spots';
import { markerOf, toLocal } from '../../src/career/types';
import { Bot } from '../bot/bot';
it('longest untouched plug that still passes', async () => {
  const sim = await createSim(createBus());
  for (const job of JOBS) for (const o of job.objectives) if (o.kind === 'trench') {
    const m = markerOf(job.site, o.marker).shape as any;
    const test = (c: number, L: number, ridge: number) => { // ridge: height of the plug above the required floor
      sim.loadSite(job.site); const t = sim.terrain, h = t.height as Float32Array, g = gauge(o, job.site, sim);
      for (let k = 0; k < t.n; k++) for (let i = 0; i < t.n; i++) { const q = toLocal(m, i * t.cell - t.half, k * t.cell - t.half) as any, u = q.u ?? q.x, v = q.v ?? q.z ?? q.y; if (Math.abs(u) > m.hx + .1 || Math.abs(v) > m.hz + .1) continue; const a = k * t.n + i; h[a] = t.original[a] - (Math.abs(v - c) < L / 2 ? Math.max(0, o.depth - ridge) : o.depth); }
      return g(sim);
    };
    const longest = (c: number, r: number) => { let L = 0; while (L < 3 && test(c, L + .1, r).done) L += .1; return L.toFixed(1); };
    const full = test(0, 0, 0), n = Math.max(5, Math.round(m.hz * 2 / .2));
    const r = test(0, 1.2, 9), sp = r.short ? r.short.length : 0;
    expect(full.done).toBe(true); expect(Number(longest(0, 9)), `${job.id}: an untouched plug in the middle passes`).toBeLessThan(0.65); expect(r.done).toBe(false);
    console.log(`TR ${job.id}/${o.id} len ${(m.hz*2).toFixed(1)} stations ${n} full ${full.done}; untouched plug passes: middle ${longest(0, 9)} m, end ${longest(m.hz, 9)} m (half of it outside); 1.2 m plug: ${r.text} short ${sp}`);
  }
}, 200000);
it('pipe in poses', async () => {
  const bus = createBus(), sim = await createSim(bus), job = JOBS.find((j) => j.id === 'culvert')!, o = job.objectives[1], f = job.objectives[2];
  const names = ['pipe', 'pipe2', 'pipe3'];
  for (const name of names) for (const [what, yaw, dx, dz, tr] of [['square in', Math.PI/2, 0, 0, 1], ['one end on the rim, 15 deg', Math.PI/2, 0, .6, 1], ['off the end .8', Math.PI/2, 0, .8, 1], ['off the end 1', Math.PI/2, 0, 1, 1], ['off the end', Math.PI/2, 0, 1.2, 1], ['off the end more', Math.PI/2, 0, 1.7, 1], ['bridging across', 0, 0, 0, 1], ['skew 25 deg', Math.PI/2+.44, 0, 0, 1], ['skew 45 deg', Math.PI/2+.8, 0, 0, 1], ['beside', Math.PI/2, .9, 0, 1], ['no trench', Math.PI/2, 0, 0, 0]] as const) {
    const s = structuredClone(job.site); const p = s.props.find((q) => q.id === name)!; p.x = dx; p.z = -8.2 + dz; p.yaw = yaw; (p as any).y = 0.35;
    if (name !== 'pipe') s.props.find((q) => q.id === 'pipe')!.x = -5.5;
    if (tr) s.ground.push({ type: 'hole', shape: { type: 'rect', x: 0, z: -8.2, hx: 0.45, hz: 2.05 }, depth: .7, soft: .08 } as any);
    sim.loadSite(s); const g = gauge(o, s, sim); const b = new Bot(sim); b.c.parkBrake = true; b.wait(4); if (tr) { const t = sim.terrain; for (let k = 0; k < t.n; k++) for (let i = 0; i < t.n; i++) { const x = i*t.cell-t.half, z = k*t.cell-t.half; if (Math.abs(x) < .8 && Math.abs(z+8.2) < 2.5) (t.original as Float32Array)[k*t.n+i] = 0; } } const q = sim.props.find((x) => x.def.id === name)!, bd = bodyOf(q);
    const R = q.quat, ax = { x: 1-2*(R.y*R.y+R.z*R.z), y: 2*(R.x*R.y+R.w*R.z) }, cy = bd.base + .25, top = cy + 1.5*Math.abs(ax.y) + .25;
    if (what === 'square in') expect(g(sim).done).toBe(true); if (/bridging|skew|beside|no trench/.test(what)) expect(g(sim).done, what).toBe(false);
    console.log(`PIPE ${name} ${what}: ${g(sim).done ? 'COUNTS' : 'no'} centre ${bd.x.toFixed(2)},${bd.z.toFixed(2)} base ${bd.base.toFixed(2)} highest point ${top.toFixed(2)} tilt ${(Math.asin(ax.y)*57.3).toFixed(0)}`);
  }
}, 100000);
it('the ring', async () => {
  const sim = await createSim(createBus());
  for (const job of JOBS) { const s = spotsFor(job); if (s.length) console.log(`RING ${job.id} ${s.length} spots; nearest to centre ${nearestSpot(s, s[s.length >> 1].shape as any)}`); }
});
