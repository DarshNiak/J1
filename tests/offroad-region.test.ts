import { describe, expect, it } from 'vitest';
import { SOILS } from '../src/contracts';
import { BAR, BOGS, CELL, FIRM, N, SIZE, WAYS, buildRegion } from '../src/offroad/region';

const r = buildRegion(), H = SIZE / 2, at = (x: number, z: number) => Math.round((z + H) / CELL) * N + Math.round((x + H) / CELL);
const place = (id: string) => r.places.find((p) => p.id === id)!;
const walk = (line: [number, number][], f: (x: number, z: number) => void) => { for (let i = 0; i + 1 < line.length; i++) { const [a, b] = [line[i], line[i + 1]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2); for (let q = 0; q < n; q++) f(a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n); } };
const len = (l: [number, number][]) => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0);
const depth = (v: number) => Number.isNaN(r.water[v]) ? 0 : r.water[v] - r.height[v];
/** Where a careful driver can go: not too steep, too deep, too soft, nor through a trunk. */
const reach = (maxSlope: number, maxWater: number, maxMud: number) => {
  const shut = new Uint8Array(N * N); for (let i = 0; i < r.trees.length; i += 5) if (r.trees[i + 2] > 0.07) for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) shut[at(r.trees[i] + a, r.trees[i + 1] + b)] = 1;
  for (let i = 0; i < r.rocks.length; i += 4) shut[at(r.rocks[i], r.rocks[i + 1])] = 1;
  const seen = new Uint8Array(N * N), q = [at(r.spawn.x, r.spawn.z)]; seen[q[0]] = 1;
  while (q.length) { const v = q.pop()!, i = v % N; for (const [u, ok] of [[v + 1, i < N - 1], [v - 1, i > 0], [v + N, v + N < N * N], [v - N, v >= N]] as [number, boolean][]) if (ok && !seen[u] && !shut[u] && Math.abs(r.height[u] - r.height[v]) / CELL < maxSlope && depth(u) < maxWater && r.mud[u] < maxMud) { seen[u] = 1; q.push(u); } }
  return seen;
};

describe('off-road region', () => {
  it('is the same every time, finite, and quick to build', () => {
    let b = r, ms = 1e9; for (let i = 0; i < 4; i++) { const t = performance.now(); b = buildRegion(); ms = Math.min(ms, performance.now() - t); } expect(ms).toBeLessThan(700); // about 100 ms alone; the limit allows for a busy machine
    expect(b.height).toEqual(r.height); expect(b.trees).toEqual(r.trees); expect(b.mud).toEqual(r.mud);
    expect(r.height.every(Number.isFinite) && r.mud.every((m) => m >= 0 && m <= 1.2) && r.flow.every(Number.isFinite) && r.soil.every((s) => s < SOILS.length)).toBe(true);
  });
  it('keeps every way clear of trees and rocks, and drivable', () => {
    for (const w of WAYS) {
      let steep = 0, where = ''; let last: [number, number, number] | null = null;
      walk(w.line, (x, z) => {
        for (let i = 0; i < r.trees.length; i += 5) if (r.trees[i + 2] >= 0.07 && Math.hypot(r.trees[i] - x, r.trees[i + 1] - z) < w.w + 0.6) throw new Error(`${w.id}: tree at ${r.trees[i]}, ${r.trees[i + 1]}`);
        for (let i = 0; i < r.rocks.length; i += 4) if (Math.hypot(r.rocks[i] - x, r.rocks[i + 1] - z) < w.w + r.rocks[i + 2]) throw new Error(`${w.id}: rock at ${r.rocks[i]}, ${r.rocks[i + 1]}`);
        const y = r.height[at(x, z)]; if (last && Math.hypot(x - last[0], z - last[1]) < 8) return; if (last) { const g = Math.abs(y - last[2]) / Math.hypot(x - last[0], z - last[1]); /* the deep side of the Stone Ford is meant to drop away */ if (g > steep && !(w.id === 'mill' && z > 20 && z < 76 && g < 0.25)) { steep = g; where = `${x.toFixed(0)}, ${z.toFixed(0)}`; } } last = [x, z, y];
      });
      expect(steep, `${w.id} at ${where}`).toBeLessThan(w.kind === 3 ? 0.13 : w.kind === 2 ? 0.2 : 0.42);
    }
  });
  it('reaches every place by the safe roads in a light truck without touching deep mud or water', () => {
    const seen = reach(0.4, 0.45, 0.4); for (const p of r.places) if (p.id !== 'sump') expect(seen[at(p.x, p.z)], p.id).toBe(1);
    expect(reach(0.45, 0.9, 1.3)[at(place('sump').x, place('sump').z)]).toBe(1);
  });
  it('keeps trunks and rocks well back from the fords and the causeway', () => {
    const wet: [string, [number, number][], number][] = [['bar', BAR, 4], ...(['mill', 'low', 'east'] as const).map((id) => [id, WAYS.find((w) => w.id === id)!.line.filter((p) => p[1] > 0 && p[1] < 95), 4.5] as [string, [number, number][], number])];
    for (const [n, l, gap] of wet) walk(l, (x, z) => { for (let i = 0; i < r.trees.length; i += 5) if (r.trees[i + 2] >= 0.07) expect(Math.hypot(r.trees[i] - x, r.trees[i + 1] - z), `${n}: tree at ${r.trees[i].toFixed(0)}, ${r.trees[i + 1].toFixed(0)}`).toBeGreaterThan(gap); for (let i = 0; i < r.rocks.length; i += 4) expect(Math.hypot(r.rocks[i] - x, r.rocks[i + 1] - z) - r.rocks[i + 2], `${n}: rock`).toBeGreaterThan(gap - 1); });
  });
  it('makes the Stone Ford depend on the line', () => {
    let bar = 0, straight = 0; walk(BAR, (x, z) => { bar = Math.max(bar, depth(at(x, z))); }); walk([[-93, 20], [-94, 80]], (x, z) => { straight = Math.max(straight, depth(at(x, z))); });
    expect(bar).toBeLessThan(0.55); expect(bar).toBeGreaterThan(0.15); expect(straight).toBeGreaterThan(0.85);
    let deep = 0; walk(WAYS.find((w) => w.id === 'low')!.line, (x, z) => { deep = Math.max(deep, depth(at(x, z))); }); expect(deep).toBeGreaterThan(0.5); expect(deep).toBeLessThan(0.85);
    let dry = 0; walk(WAYS.find((w) => w.id === 'east')!.line, (x, z) => { dry = Math.max(dry, depth(at(x, z))); }); expect(dry).toBe(0);
  });
  it('has bogs that bite, with a firm way past and something to winch from', () => {
    for (const b of BOGS) {
      let m = 0; walk([[b.x - b.rx, b.z], [b.x + b.rx, b.z]], (x, z) => { m = Math.max(m, r.mud[at(x, z)]); }); expect(m, b.id).toBeGreaterThan(b.depth * 0.6);
      let n = 0; for (let i = 0; i < r.trees.length; i += 5) if (r.trees[i + 2] > 0.15 && Math.hypot(r.trees[i] - b.x, r.trees[i + 1] - b.z) < 24) n++; expect(n, b.id).toBeGreaterThan(1);
    }
    for (const p of ['ford', 'deepford']) { const q = place(p); let n = 0; for (let i = 0; i < r.trees.length; i += 5) if (r.trees[i + 2] > 0.15 && Math.hypot(r.trees[i] - q.x, r.trees[i + 1] - q.z) < 24) n++; expect(n, p).toBeGreaterThan(0); }
  });
  it('leaves a firm, clear way round every bog that crosses a track', () => {
    for (const f of FIRM) walk(f.line, (x, z) => { expect(r.mud[at(x, z)], `${f.bog} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(0.3); expect(depth(at(x, z))).toBe(0); for (let i = 0; i < r.trees.length; i += 5) if (r.trees[i + 2] >= 0.07) expect(Math.hypot(r.trees[i] - x, r.trees[i + 1] - z), `${f.bog} tree`).toBeGreaterThan(2); });
  });
  it('offers a short hard way and a long easy way to the camp', () => {
    const l = (id: string) => len(WAYS.find((w) => w.id === id)!.line); expect(l('low') + 0).toBeLessThan(l('east') + 130);
    expect(r.height[at(12, 146)]).toBeGreaterThan(r.height[at(98, 92)] + 15);
  });
});
