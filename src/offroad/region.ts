/** Builds the first region. Deterministic: the same code gives every module the same valley. A rough first map; the level designer owns it. */
import { SOILS, type PropDef } from '../contracts';
import type { Place, Region } from './contracts';
const SI = (s: (typeof SOILS)[number]) => SOILS.indexOf(s);
const hash = (x: number, y: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const sm = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const noise = (x: number, y: number) => { const i = Math.floor(x), k = Math.floor(y), u = sm(x - i), v = sm(y - k), a = hash(i, k), b = hash(i + 1, k), c = hash(i, k + 1), e = hash(i + 1, k + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v; };
const fbm = (x: number, y: number, o: number) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < o; i++) { s += a * noise(x, y); t += a; a *= 0.5; x = x * 2.03 + 17; y = y * 2.03 + 9; } return s / t; };
type P = [number, number];
/** Distance to a polyline and how far along it, 0..1 */
function near(line: P[], x: number, z: number): { d: number; t: number } {
  let d = 1e9, t = 0; for (let i = 0; i + 1 < line.length; i++) { const [ax, az] = line[i], [bx, bz] = line[i + 1], ux = bx - ax, uz = bz - az, q = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz))), e = Math.hypot(x - ax - ux * q, z - az - uz * q); if (e < d) { d = e; t = (i + q) / (line.length - 1); } } return { d, t };
}
const smooth = (p: P[], n = 3): P[] => { for (let r = 0; r < n; r++) { const o: P[] = [p[0]]; for (let i = 0; i + 1 < p.length; i++) { const [a, b] = [p[i], p[i + 1]]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } o.push(p[p.length - 1]); p = o; } return p; };

export const SIZE = 640, CELL = 2, N = SIZE / CELL + 1;
const RIVER = smooth([[-340, 60], [-200, 20], [-90, 70], [30, 30], [140, 80], [230, 30], [340, 70]]);
const ROADS: { line: P[]; kind: 1 | 2 | 3; w: number }[] = [
  { kind: 3, w: 3.6, line: smooth([[-230, -240], [-120, -215], [-10, -190], [90, -200], [220, -225]]) },
  { kind: 2, w: 3, line: smooth([[-120, -215], [-140, -130], [-90, -60], [-95, 20], [-80, 130], [-130, 220]]) },
  { kind: 1, w: 2.6, line: smooth([[90, -200], [130, -110], [90, -30], [135, 75], [150, 160], [60, 230], [-60, 210], [-130, 220]]) },
];
const PLACES: Place[] = [
  { id: 'garage', kind: 'garage', name: 'Yard', x: -215, z: -250, r: 14 }, { id: 'fuel', kind: 'fuel', name: 'Fuel', x: 205, z: -238, r: 10 },
  { id: 'sawmill', kind: 'pickup', name: 'Sawmill', x: -135, z: 232, r: 14 }, { id: 'camp', kind: 'dropoff', name: 'Survey camp', x: 165, z: 175, r: 14 },
  { id: 'tower-west', kind: 'watchtower', name: 'West tower', x: -215, z: -40, r: 9 }, { id: 'tower-east', kind: 'watchtower', name: 'East tower', x: 225, z: -80, r: 9 },
];
export function buildRegion(): Region {
  const n = N, m = n * n, height = new Float32Array(m), soil = new Uint8Array(m), mud = new Float32Array(m), water = new Float32Array(m).fill(NaN), flow = new Float32Array(m * 2), road = new Uint8Array(m);
  const land = (x: number, z: number) => { const e = Math.max(Math.abs(x), Math.abs(z)) / (SIZE / 2); return 26 * fbm(x / 130 + 40, z / 130 + 7, 4) + 3 * fbm(x / 28, z / 28, 3) + 34 * sm((e - 0.78) / 0.3); };
  // roads sit on a softened profile of the land
  const grade = (x: number, z: number) => { let s = 0; for (const [a, b] of [[0, 0], [14, 0], [-14, 0], [0, 14], [0, -14]]) s += land(x + a, z + b); return s / 5; };
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
    const v = k * n + i, x = -SIZE / 2 + i * CELL, z = -SIZE / 2 + k * CELL; let h = land(x, z), s = fbm(x / 40 + 3, z / 40, 2) > 0.62 ? SI('clay') : SI('topsoil');
    for (const r of ROADS) { const q = near(r.line, x, z).d, w = 1 - sm((q - r.w) / 9); if (w > 0) h += (grade(x, z) - h) * w; if (q < r.w) { road[v] = Math.max(road[v], r.kind); s = SI(r.kind === 3 ? 'asphalt' : r.kind === 2 ? 'gravel' : 'clay'); } }
    for (const p of PLACES) { const q = Math.hypot(x - p.x, z - p.z), w = 1 - sm((q - p.r) / 10); if (w > 0) h += (grade(p.x, p.z) - h) * w; if (q < p.r) s = SI('gravel'); }
    const rv = near(RIVER, x, z), level = 9 - 3 * rv.t, bank = sm((rv.d - 7) / 26), bed = level - 0.75; h = bed + (Math.max(h, level + 0.5) - bed) * bank;
    if (h < level) { water[v] = level; s = SI('gravel'); const a = near(RIVER, x - 1, z), t = Math.min(0.999, a.t + 0.01) * (RIVER.length - 1), j = Math.floor(t), ux = RIVER[j + 1][0] - RIVER[j][0], uz = RIVER[j + 1][1] - RIVER[j][1], l = Math.hypot(ux, uz) || 1, f = 1.1 * (1 - rv.d / 14); flow[v * 2] = ux / l * Math.max(0, f); flow[v * 2 + 1] = uz / l * Math.max(0, f); }
    const low = sm((15 - h) / 7), patch = sm((fbm(x / 22 + 70, z / 22 + 30, 2) - 0.5) / 0.2), deep = road[v] === 3 ? 0 : road[v] === 2 ? 0.12 : road[v] === 1 ? 0.75 : 0.45;
    if (s !== SI('gravel') || road[v] === 2) { mud[v] = deep * low * patch * (h < level ? 0.3 : 1); if (mud[v] > 0.06) s = SI('mud'); }
    height[v] = h; soil[v] = s;
  }
  const at = (x: number, z: number) => Math.round((z + SIZE / 2) / CELL) * n + Math.round((x + SIZE / 2) / CELL), trees: number[] = [], rocks: number[] = [];
  for (let k = 0; k < 110; k++) for (let i = 0; i < 110; i++) {
    const x = -SIZE / 2 + (i + hash(i, k)) * SIZE / 110, z = -SIZE / 2 + (k + hash(k + 500, i)) * SIZE / 110, v = at(x, z), f = fbm(x / 60 + 11, z / 60 + 5, 3), q = hash(i + 900, k + 77);
    if (!Number.isNaN(water[v]) || PLACES.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 3) || ROADS.some((r) => near(r.line, x, z).d < r.w + 1.8)) continue;
    if (q < (f - 0.42) * 2.6) { const kind = q * 97 % 1 < 0.68 ? 0 : q * 31 % 1 < 0.7 ? 1 : 2, r = kind === 2 ? 0.04 : 0.05 + 0.2 * hash(i, k + 333); trees.push(x, z, r, kind === 2 ? 1.4 : 4 + 46 * r, kind); } else if (q > 0.985) rocks.push(x, z, 0.4 + 1.2 * hash(i + 41, k), q * 300);
  }
  const props: PropDef[] = [{ id: 'planks1', kind: 'pallet', x: -130, z: 238 }, { id: 'planks2', kind: 'pallet', x: -127, z: 238 }];
  return { id: 'first', name: 'First valley', seed: 7, size: SIZE, n, cell: CELL, height, soil, mud, water, flow, road, trees: new Float32Array(trees), rocks: new Float32Array(rocks), props, places: PLACES, spawn: { x: -205, z: -236, yaw: Math.PI / 2 }, hour: 9, weather: 'clear' };
}
