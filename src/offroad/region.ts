/** The first valley. Deterministic: the same code gives every module the same place. Map north is -Z, east is +X.
 *  How to read it: birches stand on firm ground, dead trees stand in bog. docs/OFFROAD-STORY.md has the plan of the routes. */
import { SOILS, type PropDef } from '../contracts';
import type { Place, Region } from './contracts';
const SI = (s: (typeof SOILS)[number]) => SOILS.indexOf(s);
const TOPSOIL = SI('topsoil'), CLAY = SI('clay'), SAND = SI('sand'), GRAVEL = SI('gravel'), ROCK = SI('rock'), ASPHALT = SI('asphalt'), MUD = SI('mud');
const hash = (x: number, y: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const sm = (t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const noise = (x: number, y: number) => { const i = Math.floor(x), k = Math.floor(y), p = x - i, q = y - k, u = p * p * (3 - 2 * p), v = q * q * (3 - 2 * q), a = hash(i, k), b = hash(i + 1, k), c = hash(i, k + 1), e = hash(i + 1, k + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v; };
const fbm = (x: number, y: number, o: number) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < o; i++) { s += a * noise(x, y); t += a; a *= 0.5; x = x * 2.03 + 17; y = y * 2.03 + 9; } return s / t; };
type P = [number, number];
const smooth = (p: P[], n = 3): P[] => { for (let r = 0; r < n; r++) { const o: P[] = [p[0]]; for (let i = 0; i + 1 < p.length; i++) { const a = p[i], b = p[i + 1]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } o.push(p[p.length - 1]); p = o; } return p; };

export const SIZE = 640, CELL = 2, N = SIZE / CELL + 1;
const H = SIZE / 2, M = N * N;
const RIVER = smooth([[-340, 60], [-200, 20], [-90, 50], [20, 22], [90, 50], [160, 72], [240, 40], [340, 70]]);

/** Every named way through the valley. Later lines join earlier ones at their ends. */
export interface Way { id: string; name: string; kind: 1 | 2 | 3; w: number; line: [number, number][] }
export const WAYS: Way[] = ([
  { id: 'route', name: 'Valley Road', kind: 3, w: 3.8, line: [[-232, -240], [-120, -215], [-10, -190], [90, -200], [222, -226]] },
  { id: 'mill', name: 'Mill Road', kind: 2, w: 3.2, line: [[-120, -214], [-142, -135], [-92, -65], [-92, 10], [-94, 78], [-72, 135], [-128, 220]] },
  { id: 'low', name: 'Low Track', kind: 1, w: 2.8, line: [[88, -199], [132, -115], [84, -45], [98, 20], [98, 92], [142, 126], [158, 166]] },
  { id: 'east', name: 'East Road', kind: 2, w: 3.1, line: [[212, -224], [262, -165], [238, -95], [272, -20], [254, 42], [262, 110], [212, 158], [172, 176]] },
  { id: 'back', name: 'Back Road', kind: 1, w: 2.9, line: [[160, 184], [120, 236], [40, 268], [-50, 262], [-128, 240]] },
  { id: 'climb', name: 'Larch Climb', kind: 1, w: 2.8, line: [[46, 266], [74, 226], [62, 196], [12, 212], [-26, 190], [-22, 158], [14, 146]] },
  { id: 'nose', name: 'The Nose', kind: 1, w: 2.7, line: [[97, 90], [58, 84], [30, 92], [34, 122], [16, 142]] },
  { id: 'cut', name: 'Sump Cut', kind: 1, w: 2.7, line: [[-93, -58], [-50, -84], [0, -72], [44, -88], [92, -62]] },
  { id: 'west', name: 'Tower Track', kind: 1, w: 2.7, line: [[-136, -120], [-178, -100], [-196, -66], [-214, -42]] },
  { id: 'farm', name: 'Farm Lane', kind: 1, w: 2.8, line: [[-126, 222], [-190, 212], [-238, 168], [-232, 118]] },
  { id: 'meadow', name: 'Meadow Line', kind: 1, w: 2.6, line: [[-94, 76], [-150, 92], [-188, 84], [-232, 114]] },
] as Way[]).map((r) => ({ ...r, line: smooth(r.line) }));

const PLACES: Place[] = [
  { id: 'garage', kind: 'garage', name: 'Yard', x: -215, z: -250, r: 14 }, { id: 'fuel', kind: 'fuel', name: 'Fuel stop', x: 205, z: -240, r: 11 },
  { id: 'depot', kind: 'pickup', name: 'Road depot', x: -14, z: -206, r: 12 }, { id: 'sawmill', kind: 'pickup', name: 'Sawmill', x: -138, z: 234, r: 15 },
  { id: 'camp', kind: 'dropoff', name: 'Survey camp', x: 168, z: 178, r: 14 }, { id: 'farm', kind: 'dropoff', name: 'High Farm', x: -234, z: 110, r: 13 },
  { id: 'tower-west', kind: 'watchtower', name: 'West tower', x: -217, z: -38, r: 9 }, { id: 'tower-east', kind: 'watchtower', name: 'East tower', x: 226, z: -84, r: 9 },
  { id: 'tower-top', kind: 'watchtower', name: 'Larch Top', x: 12, z: 146, r: 10 },
  { id: 'sump', kind: 'vehicle', name: 'The Sump', x: 0, z: -72, r: 9, yaw: 1.5 },
  { id: 'ford', kind: 'sign', name: 'Stone Ford', x: -87, z: 30, r: 3 }, { id: 'deepford', kind: 'sign', name: 'Deep Ford', x: 91, z: 30, r: 3 }, { id: 'causeway', kind: 'sign', name: 'Causeway', x: 264, z: 22, r: 3 },
];
/** Soft ground: an ellipse-ish blob with a depth at its heart. Each leaves firm ground on one side of the track. */
export const BOGS: { id: string; x: number; z: number; rx: number; rz: number; depth: number }[] = [
  { id: 'sump', x: 2, z: -68, rx: 25, rz: 13, depth: 1.15 },       // firm line on the north edge
  { id: 'alder', x: 120, z: -96, rx: 19, rz: 17, depth: 0.6 },     // Low Track; firm to the west
  { id: 'reeds', x: 91, z: -8, rx: 13, rz: 20, depth: 0.7 },       // just before the Deep Ford; firm to the east
  { id: 'back', x: 30, z: 273, rx: 24, rz: 12, depth: 0.55 },      // Back Road; firm on the hill side
  { id: 'meadow', x: -168, z: 82, rx: 30, rz: 13, depth: 0.95 },   // Meadow Line; firm to the south
  { id: 'millbend', x: -134, z: -112, rx: 9, rz: 12, depth: 0.3 }, // Mill Road: the first mud anyone meets
  { id: 'lane', x: -226, z: 186, rx: 13, rz: 13, depth: 0.45 },
];
/** The firm way round each bog that lies across a track: kept clear of trunks, never marked. Finding them is the player's reward. */
export const FIRM: { bog: string; line: [number, number][] }[] = [
  { bog: 'sump', line: smooth([[-50, -84], [-32, -90], [0, -93], [30, -91], [48, -87]], 2) }, { bog: 'meadow', line: smooth([[-108, 81], [-135, 98], [-165, 106], [-195, 99], [-214, 101]], 2) }, { bog: 'alder', line: smooth([[122, -132], [104, -112], [93, -88], [85, -60]], 2) },
  { bog: 'reeds', line: smooth([[85, -44], [108, -28], [112, -4], [100, 18]], 2) }, { bog: 'back', line: smooth([[74, 264], [50, 256], [25, 254], [0, 256], [-22, 262]], 2) },
];
/** Gravel bar across the Stone Ford: 0.35 m on it, over a metre off it. It starts left of the road and crosses at a slant. */
export const BAR: P[] = [[-92, 22], [-103, 34], [-107, 48], [-102, 62], [-94, 78]];
/** Winch trees someone had the sense to leave standing, by the places that need them. */
const ANCHORS: P[] = [[-30, -80], [34, -76], [6, -86], [-8, -52], [108, -82], [133, -112], [100, -116], [80, 8], [106, 6], [84, -30], [90, 76], [107, 82], [-84, 74], [-112, 76], [-82, 14], [-106, 12], [0, 260], [58, 272], [24, 256], [-200, 92], [-142, 98], [-168, 100], [-126, -100], [-143, -126], [-216, 176], [-238, 196], [44, 88], [40, 112], [24, 130]];

export function buildRegion(): Region {
  const height = new Float32Array(M), soil = new Uint8Array(M), mud = new Float32Array(M), water = new Float32Array(M).fill(NaN), flow = new Float32Array(M * 2), road = new Uint8Array(M);
  const X = (i: number) => -H + i * CELL, clampI = (v: number) => Math.max(0, Math.min(N - 1, v));
  const box = (x0: number, z0: number, x1: number, z1: number, f: (v: number, x: number, z: number) => void) => {
    const i0 = clampI(Math.ceil((x0 + H) / CELL)), i1 = clampI(Math.floor((x1 + H) / CELL)), k0 = clampI(Math.ceil((z0 + H) / CELL)), k1 = clampI(Math.floor((z1 + H) / CELL));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) f(k * N + i, X(i), X(k));
  };
  /** Distance to a line and how far along it in metres, only near the line. */
  const field = (line: P[], reach: number, d: Float32Array, s: Float32Array) => {
    d.fill(1e6); let run = 0;
    for (let j = 0; j + 1 < line.length; j++) {
      const ax = line[j][0], az = line[j][1], ux = line[j + 1][0] - ax, uz = line[j + 1][1] - az, l2 = ux * ux + uz * uz, l = Math.sqrt(l2);
      box(Math.min(ax, ax + ux) - reach, Math.min(az, az + uz) - reach, Math.max(ax, ax + ux) + reach, Math.max(az, az + uz) + reach, (v, x, z) => {
        let q = ((x - ax) * ux + (z - az) * uz) / l2; q = q < 0 ? 0 : q > 1 ? 1 : q;
        const ex = x - ax - ux * q, ez = z - az - uz * q, e = Math.sqrt(ex * ex + ez * ez); if (e < d[v]) { d[v] = e; s[v] = run + q * l; }
      });
      run += l;
    }
    return run;
  };
  const at = (x: number, z: number) => clampI(Math.round((z + H) / CELL)) * N + clampI(Math.round((x + H) / CELL));

  // 1. the land: rolling ground, a rim round the edge, a hill to climb in the south
  for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) {
    const x = X(i), z = X(k), e = Math.sqrt(Math.sqrt(x * x * x * x + z * z * z * z)) / H, hx = (x - 12) / 62, hz = (z - 150) / 52;
    height[k * N + i] = 3 + 22 * fbm(x / 130 + 40, z / 130 + 7, 3) + 2.6 * fbm(x / 28, z / 28, 2) + 34 * sm((e - 0.84) / 0.3) + 20 * Math.exp(-(hx * hx + hz * hz));
  }
  // 2. the river valley
  const rd = new Float32Array(M), rs = new Float32Array(M), rl = field(RIVER, 60, rd, rs), level = (v: number) => 9 - 3 * rs[v] / rl;
  const nearA = (x: number, z: number) => sm(1 - Math.hypot(x + 95, z - 48) / 42), half = (x: number, z: number) => 6 + 6 * nearA(x, z); // wide and slow at the Stone Ford
  for (let v = 0; v < M; v++) if (rd[v] < 60) { const l = level(v) + 0.7, t = sm((rd[v] - 12) / 46); height[v] = l + (Math.max(height[v], l) - l) * (0.12 + 0.88 * t); }
  // 3. roads: each follows its own smoothed profile, and leaves the surface of better roads alone
  const padY = new Map<string, number>(); // a road that ends on a pad arrives level with it
  const d = new Float32Array(M), s = new Float32Array(M), clear = new Float32Array(M).fill(99), tar = new Float32Array(M).fill(99);
  for (const r of WAYS) {
    const total = field(r.line, 16, d, s), step = 4, n = Math.ceil(total / step) + 1, raw = new Float64Array(n), pin = new Uint8Array(n); let j = 0, run = 0;
    for (let a = 0; a < n; a++) {
      const t = Math.min(total - 1e-6, a * step); let l = Math.hypot(r.line[j + 1][0] - r.line[j][0], r.line[j + 1][1] - r.line[j][1]);
      while (run + l < t && j + 2 < r.line.length) { run += l; j++; l = Math.hypot(r.line[j + 1][0] - r.line[j][0], r.line[j + 1][1] - r.line[j][1]); }
      const q = (t - run) / l, v = at(r.line[j][0] + (r.line[j + 1][0] - r.line[j][0]) * q, r.line[j][1] + (r.line[j + 1][1] - r.line[j][1]) * q);
      raw[a] = height[v]; for (const p of PLACES) if (p.kind !== 'sign' && p.kind !== 'vehicle' && r.kind < 3 && Math.hypot(v % N * CELL - H - p.x, Math.floor(v / N) * CELL - H - p.z) < p.r + 1) { if (!padY.has(p.id)) padY.set(p.id, height[at(p.x, p.z)]); raw[a] = padY.get(p.id)!; pin[a] = 1; }
      if (clear[v] <= 0) pin[a] = 1; if (rd[v] < 15) { raw[a] = level(v) + (r.id === 'east' ? 0.9 : 0.55); pin[a] = 1; }
    }
    pin[0] = pin[n - 1] = 1;
    let p = raw.slice(); for (let it = 0; it < (r.kind > 1 || r.id === 'nose' ? 500 : 90); it++) { const o = p.slice(); for (let a = 1; a < n - 1; a++) if (!pin[a]) o[a] = (p[a - 1] + 2 * p[a] + p[a + 1]) / 4; p = o; }
    const causeway = r.id === 'east';
    box(-H, -H, H, H, (v, x, z) => {
      if (d[v] > 15) return; const free = sm((clear[v] + 0.5) / 4), w = (1 - sm((d[v] - r.w) / (causeway && rd[v] < 20 ? 5 : 10))) * free;
      const a = Math.min(n - 1.001, s[v] / step), i = Math.floor(a), y = p[i] + (p[i + 1] - p[i]) * (a - i);
      height[v] += (y + (r.kind === 1 ? 0.14 * (noise(x / 3.1, z / 3.1) - 0.5) : 0) - height[v]) * w;
      if (d[v] < r.w) { if (r.kind > road[v]) { road[v] = r.kind; soil[v] = r.kind === 3 ? ASPHALT : r.kind === 2 ? GRAVEL : CLAY; } }
    });
    for (let v = 0; v < M; v++) if (d[v] < 90) { clear[v] = Math.min(clear[v], d[v] - r.w); if (r.kind === 3) tar[v] = d[v] - r.w; }
  }
  // 4. level pads for the places
  const pad = new Float32Array(M).fill(99);
  for (const p of PLACES) {
    if (p.kind === 'sign' || p.kind === 'vehicle') { box(p.x - 6, p.z - 6, p.x + 6, p.z + 6, (v, x, z) => { pad[v] = Math.min(pad[v], Math.hypot(x - p.x, z - p.z) - 2); }); continue; }
    const c = height[at(p.x, p.z)]; let near = 1e9, y = c; box(p.x - 26, p.z - 26, p.x + 26, p.z + 26, (v, x, z) => { if (road[v]) { const q = Math.hypot(x - p.x, z - p.z); if (q < near) { near = q; y = height[v]; } } }); y = padY.get(p.id) ?? y;
    box(p.x - p.r - 14, p.z - p.r - 14, p.x + p.r + 14, p.z + p.r + 14, (v, x, z) => { const q = Math.hypot(x - p.x, z - p.z) - p.r, free = sm(tar[v] / 4); pad[v] = Math.min(pad[v], q); height[v] += (y - height[v]) * (1 - sm(q / 12)) * free; if (q < 0 && road[v] !== 3) soil[v] = GRAVEL; });
  }
  // 5. the river bed, its two fords and the causeway
  field(BAR, 14, d, s);
  for (let v = 0; v < M; v++) {
    if (rd[v] > 34) continue; const i = v % N, k = (v - i) / N, x = X(i), z = X(k), w = half(x, z), l = level(v), a = nearA(x, z), cause = Math.abs(x - 256) < 12 ? clear[v] : 99;
    let deep = 1.05 + 0.25 * noise(x / 9, z / 9); const b = Math.max(0, 1 - Math.hypot(x - 98, z - 52) / 30); deep += (0.68 - deep) * sm(b * 2.2);
    deep += (0.35 - deep) * (1 - sm((d[v] - 2.6) / 3.2)) * (a > 0 ? 1 : 0);
    const t = sm((rd[v] - w + 2 + 4 * a) / (9 + 9 * a)), y = l - deep + (height[v] - l + deep) * t; if (cause > 5) height[v] = y; else height[v] += (y - height[v]) * sm((cause - 0.6) / 4.4);
  }
  for (let v = 0; v < M; v++) if (rd[v] < 34) {
    const l = level(v), i = v % N, k = (v - i) / N, x = X(i), z = X(k); if (height[v] < l + 0.25 && soil[v] !== GRAVEL) soil[v] = road[v] ? GRAVEL : height[v] > l - 0.3 ? SAND : GRAVEL;
    if (height[v] >= l) continue; water[v] = l;
    const a = rs[v], f = Math.max(0, 1 - rd[v] / (half(x, z) + 5)) * (1.9 - 1.1 * nearA(x, z)) * sm((Math.abs(x - 256) - 3) / 14); if (f <= 0) continue;
    let j = 0, run = 0; while (j + 2 < RIVER.length) { const q = Math.hypot(RIVER[j + 1][0] - RIVER[j][0], RIVER[j + 1][1] - RIVER[j][1]); if (run + q >= a) break; run += q; j++; }
    const ux = RIVER[j + 1][0] - RIVER[j][0], uz = RIVER[j + 1][1] - RIVER[j][1], q = Math.hypot(ux, uz); flow[v * 2] = ux / q * f; flow[v * 2 + 1] = uz / q * f;
  }
  // 6. ground cover and bogs
  const bog = new Float32Array(M);
  for (const b of BOGS) { let y = 0, c = 0; box(b.x - b.rx, b.z - b.rz, b.x + b.rx, b.z + b.rz, (v) => { y += height[v]; c++; }); y /= c;
    box(b.x - b.rx * 1.5, b.z - b.rz * 1.5, b.x + b.rx * 1.5, b.z + b.rz * 1.5, (v, x, z) => {
      const q = Math.hypot((x - b.x) / b.rx, (z - b.z) / b.rz) + 0.35 * (noise(x / 7 + 5, z / 7) - 0.5), t = 1 - sm((q - 0.45) / 0.55); if (t <= 0 || rd[v] < 15) return;
      height[v] += ((y - b.depth) + (height[v] - y) * 0.45 - height[v]) * t * (road[v] > 1 ? 0.4 : 0.8); bog[v] = Math.max(bog[v], t); mud[v] = Math.min(1.19, Math.max(mud[v], b.depth * t * (0.8 + 0.4 * noise(x / 5, z / 5 + 40)))); });
  }
  for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) {
    const v = k * N + i, x = X(i), z = X(k); if (!Number.isNaN(water[v])) { mud[v] = 0; continue; }
    if (!soil[v] && !road[v]) {
      const gx = height[v + (i < N - 1 ? 1 : 0)] - height[v - (i ? 1 : 0)], gz = height[v + (k < N - 1 ? N : 0)] - height[v - (k ? N : 0)];
      soil[v] = gx * gx + gz * gz > 9 ? ROCK : fbm(x / 40 + 3, z / 40, 2) > 0.62 ? CLAY : TOPSOIL;
    }
    // thin mud on tracks that lie low: slippery, never a trap
    if (road[v] === 1 && mud[v] < 0.1) mud[v] = Math.max(mud[v], 0.14 * sm((17 - height[v]) / 6) * sm((noise(x / 16 + 70, z / 16 + 30) - 0.45) / 0.3));
    if (pad[v] < 0 || road[v] === 3) mud[v] = bog[v] > 0.3 && road[v] !== 3 && pad[v] > -3 ? mud[v] : 0; if (mud[v] > 0.06) soil[v] = MUD; else mud[v] = 0;
  }
  // 7. trees and rocks
  const firmD = new Float32Array(M).fill(99); for (const f of FIRM) { field(f.line, 6, d, s); for (let v = 0; v < M; v++) if (d[v] < firmD[v]) firmD[v] = d[v]; }
  const trees: number[] = [], rocks: number[] = [], G = 110, big = new Set<number>();
  for (const [x, z] of ANCHORS) { const v = at(x, z); if (clear[v] < 1.6 || firmD[v] < 3 || !Number.isNaN(water[v])) continue; trees.push(x, z, 0.3, 17, 1 - (hash(x, z) > 0.6 ? 1 : 0)); big.add(v); }
  for (let k = 0; k < G; k++) for (let i = 0; i < G; i++) {
    const x = -H + (i + hash(i, k)) * SIZE / G, z = -H + (k + hash(k + 500, i)) * SIZE / G, v = at(x, z), q = hash(i + 900, k + 77); if (q > 0.9 && q < 0.985) continue;
    if (!Number.isNaN(water[v]) || pad[v] < 3 || clear[v] < 2.2 || firmD[v] < 4 || Math.abs(x) > H - 2 || Math.abs(z) > H - 2) continue;
    if (big.size && ANCHORS.some((a) => Math.abs(a[0] - x) < 2.5 && Math.abs(a[1] - z) < 2.5)) continue;
    if (bog[v] > 0.25) { if (q < 0.16) trees.push(x, z, 0.08 + 0.07 * hash(i, k + 333), 5 + 4 * hash(i + 3, k), 3); continue; }
    const firm = BOGS.some((b) => Math.hypot((x - b.x) / b.rx, (z - b.z) / b.rz) < 1.9), f = fbm(x / 60 + 11, z / 60 + 5, 2), view = Math.hypot(x - 12, z - 146) < 26;
    if (q < (view ? 0.05 : firm ? 0.3 : (f - 0.4) * 2.3)) { const u = hash(i + 51, k + 19), kind = firm ? 1 : u < 0.66 ? 0 : u < 0.86 ? 1 : 2, r = kind === 2 ? 0.04 : 0.05 + 0.2 * hash(i, k + 333); trees.push(x, z, r, kind === 2 ? 1.4 : 4 + 46 * r, kind); }
    else if (q > 0.985 && clear[v] > 3.2) rocks.push(x, z, 0.4 + 1.2 * hash(i + 41, k), q * 300);
  }
  const props: PropDef[] = [
    { id: 'ford-in', kind: 'sign', x: -98, z: 17, yaw: 0, fixed: true }, { id: 'ford-out', kind: 'sign', x: -99, z: 76, yaw: Math.PI, fixed: true },
    { id: 'logs1', kind: 'log', x: -146, z: 246, yaw: 0.1, fixed: true }, { id: 'logs2', kind: 'log', x: -146, z: 246.5, yaw: 0.05, fixed: true },
  ];
  return { id: 'first', name: 'Hollin Valley', seed: 7, size: SIZE, n: N, cell: CELL, height, soil, mud, water, flow, road, trees: new Float32Array(trees), rocks: new Float32Array(rocks), props, places: PLACES, spawn: { x: -205, z: -238, yaw: 1.4 }, hour: 9, weather: 'clear' };
}
