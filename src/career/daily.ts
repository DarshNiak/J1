/** The contract board: work made up from templates whose core layouts come from the hand-made jobs. No DOM, no clock, no Math.random:
 *  the same day, number and level always give the same contract. */
import type { GroundFeature, Marker, PropDef, PropKind, Shape, SiteDef, Soil } from '../contracts';
import { PROPS } from '../contracts';
import { tier, TIERS } from './economy';
import { TALES, type Tale, type Trade } from './tales';
import { inShape, markerOf, toWorld, type JobDef, type Line, type Objective, type Tool } from './types';

const Q = Math.PI / 2;
export type Rng = () => number;
export function rngOf(seed: string): Rng {
  let h = 1779033703; for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const between = (r: Rng, a: number, b: number, step = 0.01) => Math.round((a + r() * (b - a)) / step) * step;
const whole = (r: Rng, a: number, b: number) => a + Math.floor(r() * (b - a + 1));
const pickOf = <T>(r: Rng, a: readonly T[]): T => a[Math.floor(r() * a.length)];
const m2 = (v: number) => Math.round(v * 100) / 100;

/** The player's own calendar day. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const levelFor = (rep: number) => TIERS.indexOf(tier(rep)) + 1;
/** Contracts on the board at once. Finish one and the next goes up, so the day never runs out. */
export const SLOTS = 4;

// ---------- pay ----------
/** A call-out fee and a rate per minute of the time target, by level. */
export const CALL_OUT = [60, 90, 140, 220, 320], RATE = [60, 75, 95, 120, 150];
const feeFor = (level: number, par: number, r: Rng) => Math.round(((CALL_OUT[level - 1] + RATE[level - 1] * (par / 60)) * (0.94 + r() * 0.12)) / 10) * 10;

// ---------- the work itself, laid out round a machine at the origin facing +Z ----------
interface Core { par: number; objectives: Objective[]; markers: Marker[]; ground: GroundFeature[]; props: PropDef[]; /** where nothing else may stand */ keep: Shape[]; tips: string[]; soft?: boolean; wet: [number, number]; words: Record<string, string>; timed?: boolean; tools?: Tool[] }
const rect = (x: number, z: number, hx: number, hz: number, yaw = 0): Shape => ({ type: 'rect', x, z, hx, hz, yaw });
const mark = (id: string, kind: Marker['kind'], shape: Shape, label: string, more: Partial<Marker> = {}): Marker => ({ id, kind, shape, label, ...more });
const prop = (id: string, kind: PropKind, x: number, z: number, yaw = 0): PropDef => ({ id, kind, x, z, yaw });
const say = (v: number) => `${v.toFixed(1)}\u00a0m`;
/** Room to drive up, line up over a dig and swing spoil to either side. */
const DIG_ROOM = rect(0, -1.5, 6, 12);
/** How far behind the machine's middle the far end of a dig lies when she is set up where she starts. */
const FAR = 7.1;

const MAKE: Record<Trade, { from: number; to: number; make: (r: Rng, level: number) => Core }> = {
  trench: { from: 1, to: 5, make: (r, l) => {
    const depth = between(r, 0.45 + l * 0.05, 0.6 + l * 0.06, 0.1), hz = between(r, 1 + l * 0.2, 1.4 + l * 0.24, 0.1);
    return { par: 150 + 95 * (0.7 * 2 * hz * depth), wet: [0.15, 0.3 + l * 0.08], tips: ['spoilBack'], keep: [DIG_ROOM], ground: [], props: [], words: { d: depth.toFixed(1) },
      objectives: [{ id: 't', stage: 1, kind: 'trench', marker: 'tr', depth, text: `Dig the trench, ${say(depth)}` }], markers: [mark('tr', 'dig', rect(0, hz - FAR, 0.35, hz), 'Trench', { depth })] };
  } },
  pair: { from: 2, to: 5, make: (r, l) => {
    const depth = between(r, 0.5, 0.5 + l * 0.07, 0.1), hz = between(r, 1, 1.4, 0.1), x = 2.5, z = hz - 6.6;
    return { par: 240 + 95 * (2 * 0.7 * 2 * hz * depth), wet: [0.15, 0.4], tips: ['staff'], keep: [rect(x, -1.5, 8.6, 12)], ground: [], props: [], words: { d: depth.toFixed(1) },
      objectives: [{ id: 'a', stage: 1, kind: 'trench', marker: 'f1', depth, text: `First strip, ${say(depth)}` }, { id: 'b', stage: 1, kind: 'trench', marker: 'f2', depth, text: `Second strip, ${say(depth)}` }],
      markers: [mark('f1', 'dig', rect(0, z, 0.35, hz), 'Footing', { depth }), mark('f2', 'dig', rect(2 * x, z, 0.35, hz), 'Footing', { depth })] };
  } },
  pit: { from: 2, to: 5, make: (r, l) => {
    const depth = between(r, 0.7, 0.75 + l * 0.09, 0.1), h = between(r, 0.65, 0.7, 0.05);
    return { par: 190 + 98 * (4 * h * h * depth), wet: [0.15, 0.4], tips: ['strips'], keep: [DIG_ROOM], ground: [], props: [], words: { d: depth.toFixed(1) },
      objectives: [{ id: 'p', stage: 1, kind: 'pit', marker: 'pit', depth, frac: 0.78, text: `Dig the pit, ${say(depth)}` }], markers: [mark('pit', 'dig', rect(0, -5.6, h, h), 'Pit', { depth })] };
  } },
  sump: { from: 4, to: 5, make: (r, l) => {
    const depth = between(r, 0.8, 0.7 + l * 0.08, 0.1), ch = 0.5;
    return { par: 370 + 98 * (1.69 * depth) + 95 * 0.84, wet: [0.6, 0.85], tips: ['mud'], keep: [DIG_ROOM], ground: [], props: [], words: { d: depth.toFixed(1) },
      objectives: [{ id: 's', stage: 1, kind: 'pit', marker: 'sump', depth, frac: 0.75, text: `Dig the sump, ${say(depth)}` }, { id: 'c', stage: 1, kind: 'trench', marker: 'ch', depth: ch, text: `Cut the channel, ${say(ch)}` }],
      markers: [mark('sump', 'dig', rect(0, -5.8, 0.65, 0.65), 'Sump', { depth }), mark('ch', 'dig', rect(0, -7.9, 0.35, 1.2), 'Channel', { depth: ch })] };
  } },
  load: { from: 1, to: 5, make: (r, l) => {
    const t = between(r, 2 + l * 0.8, 3 + l, 0.5), big = t > 5, R = big ? 5.5 : 4, x = big ? 9.5 : 9;
    return { par: 150 + 40 * t, wet: [0.1, 0.35], tips: ['truckHigh', 'vee'], keep: [rect(0, 0, 18, 11.5)], soft: true, words: { t: String(t) }, props: [prop('truck', 'truck', x, 10, 0)],
      ground: [{ type: 'pile', shape: { type: 'circle', x: -x, z: 10, r: R }, height: big ? 2.8 : 2, soil: 'gravel' }],
      objectives: [{ id: 'l', stage: 1, kind: 'load', prop: 'truck', tonnes: t, text: `Load ${t} tonnes into the truck` }], markers: [mark('bed', 'dump', rect(x, 8.7, 1.15, 2.5), 'Truck bed')] };
  } },
  clear: { from: 1, to: 3, make: (r, l) => {
    const h = between(r, 0.5 + l * 0.08, 0.64 + l * 0.08, 0.02), v = between(r, 1.2, 1.4 + l * 0.2, 0.2);
    return { par: 130 + 250 * h, wet: [0.2, 0.5], tips: ['loaderScoop'], keep: [rect(0, 13, 3.4, 30), rect(-9.5, 14, 8, 10)], soft: true, props: [], words: {},
      ground: [{ type: 'paint', shape: rect(0, 0, 3.4, 46), soil: 'asphalt', thickness: 0.08 }, { type: 'pile', shape: { type: 'circle', x: 0, z: 13, r: 2.4 }, height: h, soil: 'topsoil' }],
      objectives: [{ id: 'a', stage: 1, kind: 'level', marker: 'mud', level: 0, tol: 0.16, side: 'below', frac: 0.85, text: 'Clear the road' }, { id: 'b', stage: 1, kind: 'heap', marker: 'tip', m3: m2(v), text: 'Tip it on the verge' }],
      markers: [mark('mud', 'grade', rect(0, 13, 2.2, 2.2), 'Spill', { level: 0 }), mark('tip', 'dump', rect(-9.5, 14, 2.6, 4), 'Tip here')] };
  } },
  grade: { from: 2, to: 5, make: (r, l) => {
    const tol = l > 3 ? 0.18 : 0.2;
    return { par: 210, wet: [0.1, 0.3], tips: ['backdrag'], keep: [rect(0, 6, 6.5, 34)], soft: true, props: [], words: {},
      ground: [{ type: 'paint', shape: rect(0, 0, 6, 46), soil: 'asphalt', thickness: 0.08 }, { type: 'hole', shape: rect(0, 15, 1.6, 1.6), depth: 0.35, soft: 0.3 }, { type: 'pile', shape: { type: 'circle', x: 0, z: 10.4, r: 2.4 }, height: 0.95, soil: 'gravel' }],
      objectives: [{ id: 'g', stage: 1, kind: 'level', marker: 'fill', level: 0, tol, side: 'both', frac: 0.65, text: 'Fill level with the road' }], markers: [mark('fill', 'grade', rect(0, 15, 1.6, 1.6), 'Fill level', { level: 0 })] };
  } },
  logs: { from: 1, to: 3, make: (r, l) => {
    const n = whole(r, 2, Math.min(3, l + 1)), at: [number, number][] = [[-6, 14], [0, 17], [6, 15], [-3, 10], [4, 9]], j = () => between(r, -0.6, 0.6, 0.1);
    return { par: 110 + 50 * n, wet: [0.15, 0.45], tips: ['push'], keep: [rect(0, 15, 12, 19)], soft: true, ground: [], words: { n: ['', 'one', 'two', 'three', 'four'][n] },
      props: at.slice(0, n + 1).map(([x, z], i) => prop(`l${i + 1}`, 'log', x + j(), z + j(), between(r, -0.2, 0.2))),
      objectives: [{ id: 'p', stage: 1, kind: 'place', marker: 'patch', props: at.slice(0, n + 1).map((_, i) => `l${i + 1}`), count: n, text: `Push ${['', 'one', 'two', 'three', 'four'][n]} logs to the patch` }], markers: [mark('patch', 'place', rect(0, 29, 7, 4), 'Log patch')] };
  } },
  blocks: { from: 2, to: 5, make: (r, l) => {
    const n = whole(r, 2, Math.min(4, l + 1)), at: [number, number][] = [[-7, 11], [-2.5, 10], [2.5, 11], [7, 10]], start = whole(r, 0, 4 - n);
    const ids = Array.from({ length: n }, (_, i) => `k${i + 1}`);
    return { par: 80 + 30 * n, wet: [0.1, 0.4], tips: ['push'], keep: [rect(0, 13, 13, 19)], soft: true, ground: [], words: { n: ['', 'one', 'two', 'three', 'four'][n] },
      props: at.slice(start, start + n).map(([x, z], i) => prop(ids[i], 'concrete_block', x, z + between(r, -0.5, 0.5, 0.1), between(r, -0.1, 0.1))),
      objectives: [{ id: 'p', stage: 1, kind: 'place', marker: 'line', props: ids, count: n, text: `Push ${['', 'one', 'two', 'three', 'four'][n]} blocks to the line` }], markers: [mark('line', 'place', rect(0, 25, 11, 3), 'Block line')] };
  } },
  rescue: { from: 4, to: 5, make: (r, l) => {
    const t = between(r, 2.5, l === 5 ? 4 : 3, 0.5);
    return { par: 300 + 60 * t, wet: [0.4, 0.8], tips: ['vee'], keep: [rect(0, 9, 4.5, 34), rect(-8.5, 5, 6.5, 12)], soft: true, timed: l === 5, words: { t: String(t) }, props: [prop('truck', 'truck', -8.5, 5, 0)],
      ground: [{ type: 'paint', shape: rect(0, 0, 4, 46), soil: 'asphalt', thickness: 0.08 }, { type: 'pile', shape: { type: 'circle', x: -0.5, z: 18, r: 2.5 }, height: 0.9, soil: 'clay' }],
      objectives: [{ id: 'l', stage: 1, kind: 'load', prop: 'truck', tonnes: t, text: `Load ${t} tonnes into the truck` }, { id: 'c', stage: 1, kind: 'level', marker: 'lane', level: 0, tol: 0.22, side: 'below', frac: 0.7, text: 'Clear the lane' }],
      markers: [mark('lane', 'grade', rect(0, 18, 2, 2.4), 'Lane', { level: 0 }), mark('bed', 'dump', rect(-8.5, 3.7, 1.15, 2.5), 'Truck bed')] };
  } },
  slab: { from: 3, to: 5, make: (r, l) => {
    const hx = between(r, 0.7, 0.75 + l * 0.08, 0.05), hz = between(r, 0.6, 0.8, 0.05), thick = 0.15;
    return { par: 130 + 75 * 4 * hx * hz, wet: [0.1, 0.35], tips: ['breakPress', 'breakMove'], tools: ['breaker'], keep: [DIG_ROOM], props: [], words: {}, ground: [{ type: 'paint', shape: rect(0, -5, hx, hz), soil: 'concrete', thickness: thick }],
      objectives: [{ id: 'b', stage: 1, kind: 'break', marker: 'slab', depth: thick, frac: 0.85, text: 'Break up the slab' }], markers: [mark('slab', 'dig', rect(0, -5, hx + 0.1, hz + 0.1), 'Slab', { depth: thick })] };
  } },
  pallets: { from: 2, to: 5, make: (r, l) => {
    const n = whole(r, 2, l > 3 ? 3 : 2), at: [number, number][] = [[-3, 9], [1.5, 9.5], [-7, 10]], j = () => between(r, -0.5, 0.5, 0.1), ids = at.slice(0, n).map((_, i) => `p${i + 1}`), w = ['', 'one', 'two', 'three'][n];
    return { par: 120 + 75 * n, wet: [0.1, 0.35], tips: ['forksIn', 'forksDown'], tools: ['forks'], soft: true, keep: [rect(3, 3, 14, 10)], words: { n: w }, ground: [{ type: 'paint', shape: rect(3, 3, 17, 13), soil: 'gravel', thickness: 0.15 }], props: at.slice(0, n).map(([x, z], i) => prop(ids[i], 'pallet', x + j(), z + j())),
      objectives: [{ id: 'p', stage: 1, kind: 'place', marker: 'patch', props: ids, count: n, text: `Carry ${w} pallets to the patch` }], markers: [mark('patch', 'place', rect(12, 1, 2.6, 3.4), 'Put them here')] };
  } },
};
export const TRADES = Object.keys(MAKE) as Trade[];

// ---------- putting a core on a site ----------
/** Turn, mirror and shift. Distances and angles inside the core never change, so what worked in the hand-made job works here. */
export interface Frame { turn: number; flip: boolean; x: number; z: number }
const at = (f: Frame, x: number, z: number) => toWorld({ type: 'rect', x: f.x, z: f.z, hx: 1, hz: 1, yaw: f.turn * Q }, f.flip ? -x : x, z);
const spin = (f: Frame, yaw: number) => Math.atan2(Math.sin((f.flip ? -yaw : yaw) + f.turn * Q), Math.cos((f.flip ? -yaw : yaw) + f.turn * Q));
const shapeIn = <S extends Shape>(f: Frame, s: S): S => ({ ...s, ...at(f, s.x, s.z), ...(s.type === 'rect' ? { yaw: spin(f, s.yaw ?? 0) } : {}) });

const SOILS_OF = (biome: SiteDef['biome'], dig: boolean): SiteDef['layers'] =>
  biome === 'quarry' ? (dig ? [{ soil: 'clay', thickness: 2.4 }, { soil: 'rock', thickness: 99 }] : [{ soil: 'gravel', thickness: 2.5 }, { soil: 'rock', thickness: 99 }])
    : biome === 'coast' ? (dig ? [{ soil: 'sand', thickness: 0.3 }, { soil: 'clay', thickness: 99 }] : [{ soil: 'topsoil', thickness: 0.2 }, { soil: 'sand', thickness: 3 }, { soil: 'clay', thickness: 99 }])
      : [{ soil: 'topsoil', thickness: 0.3 }, { soil: 'clay', thickness: 2.2 }, { soil: 'gravel', thickness: 99 }];
/** What stands about in each place: [kind, how many, how close to the work it may come]. */
const SCENERY: Record<SiteDef['biome'], [PropKind, number, number, number][]> = {
  village: [['house', 1, 2, 7], ['tree', 4, 7, 2], ['shed', 0, 1, 3], ['lamp', 0, 1, 2], ['car', 0, 1, 4], ['barrel', 0, 2, 1]],
  farm: [['shed', 1, 2, 4], ['tree', 3, 7, 2], ['log', 0, 2, 2], ['barrel', 0, 3, 1], ['pallet', 0, 2, 2]],
  suburb: [['house', 2, 3, 7], ['tree', 2, 5, 2], ['car', 1, 2, 4], ['lamp', 1, 2, 2], ['portaloo', 0, 1, 2], ['bricks', 0, 2, 2]],
  quarry: [['container', 1, 2, 5], ['boulder', 3, 6, 2], ['portaloo', 0, 1, 2], ['lamp', 1, 2, 2], ['barrier', 0, 3, 2]],
  highway: [['lamp', 2, 4, 2], ['barrier', 2, 4, 2], ['tree', 2, 5, 2], ['sign', 1, 2, 2], ['cone', 2, 5, 1]],
  coast: [['wall', 1, 3, 3], ['container', 0, 1, 5], ['car', 0, 2, 4], ['lamp', 1, 2, 2], ['barrel', 0, 3, 1], ['shed', 0, 1, 4]],
};
const radius = (k: PropKind) => Math.hypot(PROPS[k].half[0], PROPS[k].half[2]);
const shapeR = (s: Shape) => (s.type === 'circle' ? s.r : Math.hypot(s.hx, s.hz));
/** Distance from a point to a shape's edge, negative inside. */
export function edge(s: Shape, x: number, z: number): number {
  if (s.type === 'circle') return Math.hypot(x - s.x, z - s.z) - s.r;
  const c = Math.cos(s.yaw ?? 0), n = Math.sin(s.yaw ?? 0), dx = x - s.x, dz = z - s.z, u = Math.abs(dx * c - dz * n) - s.hx, v = Math.abs(dx * n + dz * c) - s.hz;
  return Math.hypot(Math.max(0, u), Math.max(0, v)) + Math.min(0, Math.max(u, v));
}

const HOURS: [number, number][] = [[8, 17], [7, 18], [6.5, 19], [5.5, 21], [0, 24]];
/** Nobody hires a digger for a village green at three in the morning; the road, the quarry and the sea do not care. */
const ALL_HOURS = ['highway', 'quarry', 'coast'];
function sky(r: Rng, level: number, biome: SiteDef['biome'], wet: [number, number]): Pick<SiteDef, 'hour' | 'weather' | 'wetness'> {
  const [a, b] = HOURS[ALL_HOURS.includes(biome) ? level - 1 : Math.min(2, level - 1)], wetness = m2(between(r, wet[0], wet[1])), roll = r();
  return { hour: between(r, a, b, 0.5) % 24, wetness, weather: wetness > 0.35 && roll < 0.55 ? 'rain' : roll < 0.3 ? 'cloudy' : roll > 0.9 ? 'fog' : roll > 0.8 ? 'cloudy' : 'clear' };
}
const fill = (l: Line, w: Record<string, string>): Line => ({ ...l, text: l.text.replace(/\{(\w)\}/g, (_, k: string) => w[k] ?? '').replace(/^[a-z]/, (q) => q.toUpperCase()) });

export interface Options { /** keep the layout where the template drew it, for testing against the hand-made jobs */ frame?: Frame; trade?: Trade; bare?: boolean }
function build(seed: string, day: string, index: number, level: number, trade: Trade, tale: Tale, o: Options): JobDef {
  const r = rngOf(seed), core = MAKE[trade].make(r, level), par = Math.round(core.par / 10) * 10;
  const cx = core.keep.reduce((a, k) => a + k.x, 0) / core.keep.length, cz = core.keep.reduce((a, k) => a + k.z, 0) / core.keep.length, turn = whole(r, 0, 3), flip = r() < 0.5;
  // put the middle of the work near the middle of the map
  const mid = at({ turn, flip, x: 0, z: 0 }, cx, cz), f = o.frame ?? { turn, flip, x: m2(-mid.x + between(r, -3, 3, 0.5)), z: m2(-mid.z + between(r, -3, 3, 0.5)) };
  const markers = core.markers.map((m) => ({ ...m, shape: shapeIn(f, m.shape) })), keep = core.keep.map((k) => shapeIn(f, k));
  const ground = core.ground.map((g) => ('shape' in g ? { ...g, shape: shapeIn(f, g.shape) } : g) as GroundFeature);
  const props: PropDef[] = core.props.map((p) => ({ ...p, ...at(f, p.x, p.z), yaw: spin(f, p.yaw ?? 0) })), spawn = { ...at(f, 0, 0), yaw: spin(f, 0) };
  const soil: Soil | undefined = trade === 'load' ? pickOf(r, tale.biome === 'coast' ? ['sand'] : tale.biome === 'farm' ? ['topsoil', 'gravel'] : ['gravel']) as Soil : undefined;
  if (soil) for (const g of ground) if (g.type === 'pile') g.soil = soil;
  const roads = core.ground.some((g) => g.type === 'paint');
  if (!roads) ground.unshift({ type: 'noise', amp: between(r, 0.03, 0.06), scale: whole(r, 9, 14) });
  if (!o.bare) {
    const solid: { x: number; z: number; r: number }[] = [...props.map((p) => ({ x: p.x, z: p.z, r: radius(p.kind) }))];
    // one or two sides fenced, well out of the way
    const far = 33, run = whole(r, 0, 3);
    for (const side of [run, (run + 1) % 4].slice(0, whole(r, 1, 2))) for (let i = -10; i <= 10; i++) {
      const u = i * 2.5, v = side < 2 ? far : -far, [x, z] = side % 2 ? [v, u] : [u, v];
      if (keep.every((k) => edge(k, x, z) > 2)) props.push(prop(`f${side}-${i + 10}`, 'fence', x, z, side % 2 ? Q : 0));
    }
    for (const [kind, lo, hi, gap] of SCENERY[tale.biome]) for (let n = whole(r, lo, hi), i = 0; i < n; i++) for (let t = 0; t < 24; t++) {
      const R = radius(kind), lim = Math.min(31, 35 - R), x = between(r, -lim, lim, 0.1), z = between(r, -lim, lim, 0.1);
      if (keep.some((k) => edge(k, x, z) < R + gap) || solid.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + R + 1.5)) continue;
      solid.push({ x, z, r: R }); props.push(prop(`${kind}${i + 1}`, kind, x, z, PROPS[kind].shape === 'box' && kind !== 'tree' ? whole(r, 0, 3) * Q + between(r, -0.15, 0.15) : between(r, -3, 3))); break;
    }
  }
  const words = core.words, chapter = { village: 1, farm: 2, suburb: 3, quarry: 4, highway: 5, coast: 6 }[tale.biome];
  return {
    id: `c-${day}-${index}`, chapter, title: tale.title, client: tale.client, teaches: '', fee: feeFor(level, par, r), par, ...(core.timed ? { timeLimit: Math.round((par * 2.2) / 60) * 60 } : {}),
    brief: tale.brief.map((l) => fill(l, words)), radio: tale.radio ? [{ stage: 1, line: fill(tale.radio, words) }] : [], done: tale.done.map((l) => fill(l, words)),
    tips: core.tips.map((tip) => ({ stage: 1, tip })), objectives: core.objectives, ...(core.tools ? { tools: core.tools } : {}), contract: { day, index, level },
    site: { id: `c-${day}-${index}`, name: tale.place, seed: whole(r, 100, 99999), biome: tale.biome, ...sky(r, level, tale.biome, core.wet), layers: SOILS_OF(tale.biome, !core.soft), ground, props, spawn, markers },
  };
}

/** What the n-th contract of a day is about: never the same trade as the three before it, and the level leans round the player's own. */
function topic(day: string, index: number, level: number): { trade: Trade; tale: Tale; level: number } {
  const recent: string[] = [], told: Tale[] = [], from = Math.max(0, index - 40); let out: { trade: Trade; tale: Tale; level: number } | null = null;
  for (let i = from; i <= index; i++) {
    const r = rngOf(`${day}/${i}`), lv = Math.min(5, Math.max(1, level + [-1, 0, 0, 1][i % 4]));
    const open = TRADES.filter((t) => MAKE[t].from <= lv && lv <= MAKE[t].to && !recent.slice(-3).includes(t)), trade = pickOf(r, open);
    const fresh = TALES[trade].filter((t) => !told.slice(-6).includes(t)), tale = pickOf(r, fresh.length ? fresh : TALES[trade]);
    recent.push(trade); told.push(tale); out = { trade, tale, level: lv };
  }
  return out!;
}
/** The contract with this number on this day. Checked before it is handed over; the plain site, with nothing but the work on it, is the last resort. */
export function contractAt(day: string, index: number, level: number, o: Options = {}): JobDef {
  const t = topic(day, index, level);
  if (o.trade) { t.trade = o.trade; t.tale = TALES[o.trade][index % TALES[o.trade].length]; t.level = Math.min(MAKE[o.trade].to, Math.max(MAKE[o.trade].from, t.level)); }
  for (let n = 0; n < 12; n++) { const j = build(`${day}/${index}/${t.level}/${n}`, day, index, t.level, t.trade, t.tale, o); if (!faults(j).length) return j; }
  return build(`${day}/${index}/${t.level}/0`, day, index, t.level, t.trade, t.tale, { ...o, bare: true });
}
/** The four on the board now: the lowest numbers of the day that are not finished. */
export function openSlots(done: Record<string, number>): number[] { const out: number[] = []; for (let i = 0; out.length < SLOTS; i++) if (!done[i]) out.push(i); return out; }

// ---------- is it possible? ----------
const LIMIT = { trench: 1, pit: 1.25, break: 0.6 };
const body = (p: PropDef): Shape => rect(p.x, p.z, PROPS[p.kind].half[0], PROPS[p.kind].half[2], p.yaw ?? 0);
/** Everything that would stop a day-one machine from finishing this job. Empty is good. Works on hand-made jobs too. */
export function faults(j: JobDef): string[] {
  const out: string[] = [], s = j.site, bad = (t: string) => { out.push(t); }, used = new Set(j.objectives.flatMap((o) => ('props' in o ? o.props : o.kind === 'load' ? [o.prop] : [])));
  const ids = [...s.props, ...s.markers].map((q) => q.id); if (new Set(ids).size !== ids.length) bad('two things share an id');
  for (const p of s.props) if (!(Math.abs(p.x) < 38 && Math.abs(p.z) < 38)) bad(`${p.id} is off the map`);
  for (const m of s.markers) if (Math.abs(m.shape.x) + shapeR(m.shape) > 38 || Math.abs(m.shape.z) + shapeR(m.shape) > 38) bad(`${m.id} is off the map`);
  if (!(j.par >= 120 && j.par <= 720)) bad(`par ${j.par}`);
  if (j.timeLimit && j.timeLimit < j.par * 1.7) bad('limit too tight');
  // things in the way of driving
  const solid = s.props.filter((p) => !p.kind.startsWith('buried') && p.kind !== 'cone' && !used.has(p.id)), trucks = s.props.filter((p) => used.has(p.id) && p.kind === 'truck');
  for (const p of s.props) { if (p.kind.startsWith('buried')) continue; if (edge(body(p), s.spawn.x, s.spawn.z) < 1.9) bad(`${p.id} is on the spawn point`); for (const m of s.markers) if (['dig', 'grade', 'park'].includes(m.kind) && inShape(m.shape, p.x, p.z, 0.3)) bad(`${p.id} stands in ${m.id}`); }
  const G = 0.5, N = 149, O = -37, shut = new Uint8Array(N * N);
  for (const p of [...solid, ...trucks]) { const b = body(p); for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) if (!shut[k * N + i] && Math.abs(O + i * G - p.x) < 7 && Math.abs(O + k * G - p.z) < 7 && edge(b, O + i * G, O + k * G) < 1.35) shut[k * N + i] = 1; }
  const cell = (x: number, z: number) => { const i = Math.round((x - O) / G), k = Math.round((z - O) / G); return i < 0 || k < 0 || i >= N || k >= N ? -1 : k * N + i; };
  const seen = new Uint8Array(N * N), q = [cell(s.spawn.x, s.spawn.z)]; if (q[0] < 0 || shut[q[0]]) bad('spawn is boxed in'); else seen[q[0]] = 1;
  for (let c = q.pop(); c !== undefined; c = q.pop()) for (const d of [1, -1, N, -N]) { const e = c + d; if (e >= 0 && e < N * N && Math.abs((e % N) - (c % N)) < 2 && !shut[e] && !seen[e]) { seen[e] = 1; q.push(e); } }
  /** Can she stand here, pointing this way, having driven here? */
  const stand = (x: number, z: number, yaw: number) => [-2.6, 0, 2].every((v) => { const e = cell(x + Math.sin(yaw) * v, z + Math.cos(yaw) * v); return e >= 0 && !!seen[e]; });
  for (const o of j.objectives) {
    const m = 'marker' in o ? markerOf(s, o.marker).shape : null, yaw = m?.type === 'rect' ? m.yaw ?? 0 : 0, hz = m ? (m.type === 'rect' ? m.hz : m.r) : 0;
    if (o.kind === 'trench' || o.kind === 'pit' || o.kind === 'break') {
      if (o.depth > LIMIT[o.kind]) bad(`${o.id} is too deep`);
      const near = 1.95 + 2.1; // tail to kingpost, and the closest the teeth work well
      if (![0, Math.PI].some((a) => stand(m!.x + Math.sin(yaw + a) * (near + Math.min(hz, 1.3)), m!.z + Math.cos(yaw + a) * (near + Math.min(hz, 1.3)), yaw + a))) bad(`nowhere to stand for ${o.id}`);
      // somewhere beside it for the spoil
      if (![-1, 1].some((d) => { const w = toWorld(m!, d * 3.4, hz * 0.5); return solid.every((p) => edge(body(p), w.x, w.z) > 0.8); })) bad(`no room for spoil at ${o.id}`);
    } else if (o.kind === 'load') {
      const t = s.props.find((p) => p.id === o.prop)!, a = t.yaw ?? 0, kg = s.ground.reduce((v, g) => v + (g.type === 'pile' && g.shape.type === 'circle' ? (Math.PI * g.shape.r ** 2 * g.height) / 3 : 0), 0) * 1400;
      if (kg < o.tonnes * 1200) bad('heap is too small');
      if (o.tonnes > 9) bad('more than the truck holds');
      if (![-1, 1].some((d) => { const w = toWorld(body(t), d * 6, -1.3); return stand(w.x, w.z, a - d * Q); })) bad('no way to the truck');
    } else if (o.kind === 'place') {
      if (o.count > o.props.length) bad(`${o.id} wants more than there is`);
      for (const id of o.props) {
        const p = s.props.find((e) => e.id === id)!, face = Math.atan2(m!.x - p.x, m!.z - p.z); if (!stand(p.x - Math.sin(face) * 5, p.z - Math.cos(face) * 5, face) && !j.tools?.length && !o.below) bad(`cannot get behind ${id}`);
        // forks go in square to a side, or across a pipe or log
        if (j.tools?.includes('forks') && !(PROPS[p.kind].shape === 'cyl' ? [0, 2] : [0, 1, 2, 3]).some((a) => { const w = (p.yaw ?? 0) + a * Q; return stand(p.x - Math.sin(w) * 5, p.z - Math.cos(w) * 5, w); })) bad(`no way to get the forks under ${id}`);
        const L = Math.hypot(m!.x - p.x, m!.z - p.z); if (j.tools?.includes('forks')) { if (![0, 1, 2, 3].some((a) => stand(m!.x - Math.sin(a * Q) * 6, m!.z - Math.cos(a * Q) * 6, a * Q))) bad(`cannot carry ${id} to the line`); }
        else for (const w of solid) for (let v = 0; v < L; v += 0.5) if (edge(body(w), p.x + Math.sin(face) * v, p.z + Math.cos(face) * v) < 1) { bad(`${w.id} is between ${id} and the line`); break; }
      }
    } else if (m && o.kind !== 'heap') { if (!stand(m.x, m.z, yaw) && !stand(m.x, m.z, yaw + Q)) bad(`cannot drive to ${o.id}`); }
    else if (m) { if (![0, 1, 2, 3].some((a) => stand(m.x - Math.sin(a * Q) * (shapeR(m) + 2.6), m.z - Math.cos(a * Q) * (shapeR(m) + 2.6), a * Q))) bad(`cannot drive to ${o.id}`); }
  }
  return out;
}
