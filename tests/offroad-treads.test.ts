import { expect, it } from 'vitest';
import { Treads } from '../src/offroad/render/fx';
import { VEHICLES } from '../src/offroad/vehicles';

it('tyre prints never stretch: not at the start, when the strip wraps round, or after a jump', () => {
  const t = new Treads({ u: {} } as never), spec = VEHICLES.moose, wheels = spec.axles.flatMap(() => [0, 1].map(() => ({ surface: 'mud', contact: true, water: 0, sink: 0.2, slip: 0 })));
  const worldWheels = wheels.map(() => ({ x: 0, y: 0, z: 0, copy() {} })), g = t.mesh.geometry, P = g.attributes.position, A = g.attributes.aT, ix = g.index!.array;
  let seen = 0; const check = () => { for (let i = 0; i < ix.length; i += 3) { const q = [ix[i], ix[i + 1], ix[i + 2]]; if (!q.some((v) => A.getW(v) > 0)) continue; seen++; for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const d = Math.hypot(P.getX(q[a]) - P.getX(q[b]), P.getZ(q[a]) - P.getZ(q[b])); if (d > 2) throw new Error(`a print ${d.toFixed(1)} m long`); } } };
  let x = 150, z = 120; for (let n = 0; n < 900; n++) { if (n === 120 || n === 121 || n === 500 || n === 777) { x -= 90; z += 40; } x += 0.3; wheels.forEach((_, i) => { worldWheels[i].x = x - (i >> 1) * 1.4; worldWheels[i].z = z + (i & 1 ? -1 : 1); }); t.update({ state: { spec, wheels, mudOn: 0 } } as never, { worldWheels } as never); if (n < 8 || n % 20 < 3) check(); }
  expect(seen).toBeGreaterThan(1000);
});
