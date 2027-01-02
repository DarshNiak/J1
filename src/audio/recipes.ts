/** Every sampled sound, synthesised in code. Pure maths, no Web Audio, so it runs in a worker. */
import { bed, biquad, buf, burst, clamp, logRange, mix, mul, ping, range, rmsOf, rng, scale, shot, SR, white, wobble, type Rng } from './dsp';
import { bakeCatch, bakeCrank, bakeEngine, bakeShutdown, blockIR, exhaustIR } from './engine-samples';

type Recipe = () => Float32Array | Float32Array[];
export const B: Record<string, Recipe> = {};
export const loopBuf = (sec: number, seed: number) => ({ r: rng(seed), x: buf(sec), n: Math.round(sec * SR) });

// ---------- granular soil textures ----------
/** rate grains/s, f range Hz, decay s range, pow = how rare the big ones are */
export function grains(x: Float32Array, r: Rng, rate: number, f: [number, number], d: [number, number], pow: number, amp: number, noisy = 0.5, glide = 1): void {
  const c = Math.round((x.length / SR) * rate);
  for (let i = 0; i < c; i++) {
    const at = Math.floor(r() * x.length), a = amp * r() ** pow, fr = logRange(r, f[0], f[1]), de = range(r, d[0], d[1]);
    if (r() < noisy) burst(x, at, de, a * 1.6, fr * 1.3, r, true, 0.0004); else ping(x, at, fr, de, a, true, glide);
  }
}
export function layer(x: Float32Array, r: Rng, f: number, q: number, rms: number, lo = 0, hi = 0, floor = 0.3): void {
  const w = biquad(white(x.length, r), 'bp', f, q, true);
  if (hi) mul(w, wobble(x.length, r, lo, hi), floor);
  mix(x, scale(w, rms / rmsOf(w)));
}
B.dig_topsoil = () => { const { r, x } = loopBuf(2.6, 101); layer(x, r, 260, 0.6, 0.1, 3, 14); layer(x, r, 900, 0.6, 0.05, 4, 20); grains(x, r, 160, [250, 1300], [0.01, 0.035], 3, 0.5, 0.85); return bed(x); };
B.dig_clay = () => { // heavy, wet, sticky: suction pops under a low tearing rumble
  const { r, x } = loopBuf(2.8, 102); layer(x, r, 170, 0.7, 0.13, 2, 9, 0.2); layer(x, r, 480, 0.9, 0.06, 5, 17, 0.1);
  grains(x, r, 26, [190, 560], [0.03, 0.08], 2, 0.5, 0.25, 0.45); grains(x, r, 40, [300, 900], [0.012, 0.03], 3, 0.3, 0.8); return bed(x); };
B.dig_sand = () => { const { r, x } = loopBuf(2.4, 103); layer(x, r, 2600, 0.5, 0.1, 3, 12, 0.45); layer(x, r, 700, 0.6, 0.05, 2, 8); return bed(biquad(x, 'lp', 7000, 0.6, true)); };
B.dig_gravel = () => { const { r, x } = loopBuf(3, 104); layer(x, r, 300, 0.6, 0.05, 3, 12); layer(x, r, 1700, 0.5, 0.03, 4, 16); grains(x, r, 420, [1100, 5200], [0.004, 0.014], 3.5, 0.75, 0.45); grains(x, r, 40, [420, 1100], [0.01, 0.03], 2.5, 0.6, 0.6); return bed(x); };
B.dig_rock = () => { // teeth chattering and skidding, big cracks
  const { r, x } = loopBuf(3, 105); layer(x, r, 210, 0.7, 0.07, 3, 10, 0.1); layer(x, r, 1250, 2.2, 0.035, 6, 22, 0);
  grains(x, r, 70, [700, 3400], [0.006, 0.03], 2.5, 0.8, 0.5); grains(x, r, 9, [130, 420], [0.05, 0.12], 1, 0.9, 0.7); grains(x, r, 16, [1500, 2900], [0.05, 0.12], 2, 0.3, 0); return bed(x); };
B.dig_asphalt = () => { const { r, x } = loopBuf(3, 106); layer(x, r, 240, 0.7, 0.08, 3, 12, 0.1); layer(x, r, 820, 0.8, 0.05, 5, 18, 0.1); grains(x, r, 12, [160, 600], [0.05, 0.11], 1.2, 0.9, 0.85); grains(x, r, 120, [600, 2300], [0.006, 0.02], 3, 0.5, 0.8); return bed(x); };
B.scrape = () => { // steel edge on a hard face: band-limited, rough, never a pure tone
  const { r, x, n } = loopBuf(2.6, 107), ch = wobble(n, r, 14, 45);
  for (const [f, q, g] of [[640, 5, 0.06], [1130, 8, 0.07], [1710, 10, 0.05], [2480, 9, 0.03]]) { const w = biquad(white(n, r), 'bp', f, q, true); mix(x, scale(w, g / rmsOf(w))); }
  mul(x, ch, 0.15); layer(x, r, 330, 0.8, 0.04, 8, 30); return bed(x); };
B.pour_soft = () => { const { r, x } = loopBuf(2.4, 111); layer(x, r, 420, 0.5, 0.08, 3, 10, 0.4); layer(x, r, 1300, 0.5, 0.05, 3, 12, 0.4); grains(x, r, 90, [140, 700], [0.015, 0.045], 2.5, 0.6, 0.9); return bed(x); };
B.pour_grain = () => { const { r, x } = loopBuf(2.6, 112); layer(x, r, 2100, 0.5, 0.06, 3, 12, 0.5); grains(x, r, 600, [1300, 5600], [0.003, 0.012], 3, 0.6, 0.5); return bed(x); };
B.pour_rock = () => { const { r, x } = loopBuf(3, 113); layer(x, r, 300, 0.6, 0.04, 2, 9); grains(x, r, 50, [500, 2600], [0.006, 0.025], 2, 0.8, 0.45); grains(x, r, 12, [120, 360], [0.04, 0.09], 1.2, 0.9, 0.8); return bed(x); };
B.pour_truck = () => { // soil on a steel bed: the same fall through the bed's own modes
  const { r, x, n } = loopBuf(3, 114), ex = new Float32Array(n);
  layer(ex, r, 900, 0.5, 0.06, 3, 10); grains(ex, r, 130, [300, 2600], [0.004, 0.02], 2.5, 0.8, 0.8);
  for (const [f, q, g] of [[96, 9, 1.1], [151, 12, 1], [236, 14, 1], [367, 16, 0.8], [548, 18, 0.7], [863, 20, 0.5], [1320, 22, 0.35]]) { const w = biquad(ex.slice(), 'bp', f, q, true); mix(x, w, g * 3); }
  mix(x, ex, 0.3); return bed(x); };

// ---------- running gear ----------
B.tyre_hard = () => { // bar-lug hum plus hiss; lug rate lands at 46 Hz and its harmonics at unit speed
  const { r, x, n } = loopBuf(2, 121); const h = wobble(n, r, 1, 4);
  for (let k = 1; k <= 9; k++) for (let i = 0; i < n; i++) x[i] += Math.sin((2 * Math.PI * 46 * k * i) / SR + k * k) * 0.05 * (k === 4 || k === 5 ? 1.2 : 1) / k ** 0.6 * (0.6 + 0.4 * h[i]);
  layer(x, r, 850, 0.5, 0.05); return bed(x); };
B.tyre_gravel = () => { const { r, x } = loopBuf(3, 122); layer(x, r, 190, 0.7, 0.05, 2, 9); grains(x, r, 330, [500, 3600], [0.004, 0.016], 3.5, 0.7, 0.6); return bed(x); };
B.tyre_soft = () => { const { r, x } = loopBuf(3, 123); layer(x, r, 130, 0.6, 0.1, 2, 8, 0.3); layer(x, r, 420, 0.6, 0.04, 4, 14, 0.1); grains(x, r, 50, [180, 650], [0.02, 0.05], 2.5, 0.4, 0.9); return bed(x); };
B.brake = () => { // stick-slip: wandering narrow band with partials
  const { r, x, n } = loopBuf(2, 124), w = wobble(n, r, 2, 9); let p = 0, tot = 0; for (const v of w) tot += v;
  const base = 2 * Math.PI * (Math.round((940 * n + tot * 90) / SR) * SR - tot * 90) / n / SR;
  for (let i = 0; i < n; i++) { p += base + (2 * Math.PI * 90 * w[i]) / SR; x[i] = (Math.sin(p) + 0.5 * Math.sin(2 * p) + 0.22 * Math.sin(3 * p)) * (0.5 + 0.5 * w[i]); }
  layer(x, r, 980, 7, 0.35, 10, 40, 0.1); return bed(x); };
B.relief = () => { // oil forced over the relief valve: a hoarse squeal, not a whistle
  const { r, x, n } = loopBuf(2, 125);
  for (const [f, q, g] of [[1480, 16, 0.09], [2210, 20, 0.05], [2960, 14, 0.03]]) { const w = biquad(biquad(white(n, r), 'bp', f, q, true), 'bp', f, q / 2, true); mix(x, scale(w, g / rmsOf(w))); }
  mul(x, wobble(n, r, 18, 60), 0.35); layer(x, r, 3600, 0.7, 0.025); return bed(x, 0.1); };
B.beeper = () => { // 1 s: half on, half off
  const x = buf(1), on = Math.round(0.5 * SR);
  for (let i = 0; i < on; i++) { const e = Math.min(1, i / 160, (on - i) / 160), w = (2 * Math.PI * 1240 * i) / SR; x[i] = e * (Math.sin(w) + 0.25 * Math.sin(3 * w) + 0.1 * Math.sin(2 * w)) * 0.3; }
  return x; };
B.horn = () => { const { x, n, r } = loopBuf(1, 126); for (const f of [392, 494]) for (let h = 1; h < 11; h++) for (let i = 0; i < n; i++) x[i] += Math.sin((2 * Math.PI * f * h * i) / SR + h * 1.7 + f) * (h === 3 || h === 4 ? 0.9 : 0.6) / h ** 0.75; layer(x, r, 1600, 1, 0.05); return bed(x, 0.2); };
B.crank = bakeCrank; B.catch = bakeCatch; B.shutdown = bakeShutdown; B.engine = bakeEngine; B.exhaustIR = exhaustIR; B.blockIR = blockIR;
B.noise = () => bed(white(2 * SR, rng(9)), 0.2);

// ---------- one-shots ----------
export function modal(sec: number, seed: number, modes: number[][], o: { thud?: number; click?: number; grit?: number; lp?: number; spread?: number } = {}): Float32Array {
  const r = rng(seed), x = buf(sec), at = 16;
  for (const [f, d, g] of modes) { const fr = f * range(r, 1 - (o.spread ?? 0.03), 1 + (o.spread ?? 0.03)); ping(x, at, fr, d * range(r, 0.85, 1.15), g * range(r, 0.8, 1.2)); }
  if (o.thud) { ping(x, at, 120, 0.16, o.thud, false, 0.45); ping(x, at, 215, 0.08, o.thud * 0.6, false, 0.6); burst(x, at, 0.09, o.thud * 1.3, 380, r, false, 0.001); }
  if (o.click) burst(x, at, 0.012, o.click, 6000, r, false, 0.0001);
  if (o.grit) for (let i = 0; i < 26; i++) burst(x, at + Math.floor(r() ** 2 * sec * 0.6 * SR), 0.014, o.grit * r() ** 2, logRange(r, 800, 4000), r);
  if (o.lp) biquad(x, 'lp', o.lp);
  return shot(x);
}
const variants = (name: string, f: (v: number) => Float32Array, n = 2) => { for (let v = 0; v < n; v++) B[name + v] = () => f(v); };
variants('hit_steel', (v) => modal(0.8, 200 + v, [[172, 0.3, 0.6], [318, 0.42, 0.55], [527, 0.5, 0.5], [874, 0.42, 0.4], [1432, 0.3, 0.3], [2260, 0.2, 0.2], [3350, 0.12, 0.12]], { thud: 0.35, click: 0.5 }), 3);
/** Band of noise with its own attack and decay: the part of a hit a phone speaker can show. */
export function thwack(x: Float32Array, r: Rng, t: number, f: number, q: number, attack: number, decay: number, g: number): void {
  const n = Math.round((attack + decay) * SR), w = biquad(white(n, r), 'bp', f, q), at = Math.round(t * SR), k = g / (rmsOf(w) || 1) / 3;
  for (let i = 0; i < n && at + i < x.length; i++) { const u = i / SR; x[at + i] += w[i] * k * Math.min(1, u / attack) * Math.exp((-6.9 * Math.max(0, u - attack)) / decay); }
}
// three hits that must not be confused: ground is one dull 500 Hz whump, concrete a bright 2-3 kHz crack, clods a crumbling patter round 1.5 kHz
variants('hit_ground', (v) => { const r = rng(210 + v), x = buf(0.45); ping(x, 8, 105, 0.16, 0.45, false, 0.5); thwack(x, r, 0, 480, 0.9, 0.004, 0.2, 1.1); thwack(x, r, 0.012, 250, 0.8, 0.006, 0.22, 0.6); return shot(biquad(x, 'lp', 850)); }, 3);
variants('hit_wood', (v) => modal(0.4, 220 + v, [[196, 0.13, 0.7], [402, 0.1, 0.6], [688, 0.075, 0.45], [1120, 0.05, 0.3]], { thud: 0.2, click: 0.4 }));
variants('hit_plastic', (v) => modal(0.35, 230 + v, [[150, 0.1, 0.7], [335, 0.09, 0.6], [570, 0.06, 0.4], [980, 0.03, 0.2]], { click: 0.25, lp: 2600 }));
variants('hit_concrete', (v) => { const r = rng(240 + v), x = buf(0.5); ping(x, 8, 150, 0.07, 0.3, false, 0.7); for (const [f, d, g] of [[1180, 0.05, 0.45], [2240, 0.06, 0.55], [3350, 0.045, 0.4]]) ping(x, 8, f * range(r, 0.95, 1.05), d, g); thwack(x, r, 0, 2600, 0.7, 0.0005, 0.06, 0.9); for (let i = 0; i < 9; i++) thwack(x, r, 0.05 + 0.25 * r() ** 1.5, logRange(r, 2000, 4500), 2, 0.0004, 0.02, 0.28 * r()); return shot(x); });
variants('hit_stone', (v) => modal(0.35, 245 + v, [[610, 0.05, 0.45], [1340, 0.04, 0.5], [2380, 0.03, 0.35]], { thud: 0.2, click: 0.7, grit: 0.25 }));
variants('hit_brick', (v) => { const r = rng(250 + v), x = modal(0.6, 250 + v, [[900, 0.03, 0.3]], { thud: 0.6, click: 0.5 }); for (let i = 0; i < 16; i++) { const at = Math.floor(r() ** 1.5 * 0.4 * SR), a = 0.5 * r(); ping(x, at, logRange(r, 1500, 3600), range(r, 0.02, 0.05), a); burst(x, at, 0.01, a, 4000, r); } return shot(x); });
variants('hit_sheet', (v) => modal(0.9, 260 + v, [[88, 0.35, 0.6], [143, 0.4, 0.6], [231, 0.45, 0.5], [352, 0.4, 0.5], [508, 0.35, 0.4], [731, 0.3, 0.35], [1090, 0.24, 0.25], [1660, 0.16, 0.16], [2480, 0.1, 0.1]], { thud: 0.15, click: 0.4, grit: 0.12, spread: 0.07 }));
variants('hit_pipe', (v) => modal(0.9, 270 + v, [[238, 0.5, 0.7], [652, 0.4, 0.5], [1270, 0.25, 0.3], [2080, 0.15, 0.15]], { thud: 0.5, click: 0.35 }));
variants('hit_thin', (v) => modal(1, 280 + v, [[415, 0.5, 0.5], [1135, 0.6, 0.5], [2210, 0.45, 0.3], [3640, 0.3, 0.15]], { click: 0.4, spread: 0.06 }));
variants('glass', (v) => { const r = rng(290 + v), x = buf(1); burst(x, 20, 0.05, 0.9, 7000, r); for (let i = 0; i < 46; i++) { const at = Math.floor(r() ** 2 * 0.75 * SR); ping(x, at, logRange(r, 2300, 8200), range(r, 0.03, 0.14), 0.3 * r() ** 1.5); } return shot(x, 0.9, 0.1); });
B.crash = () => { const r = rng(300), x = buf(2.2); for (let i = 0; i < 9; i++) { const at = Math.floor((i ? r() ** 1.4 * 1.3 : 0) * SR), a = i ? range(r, 0.2, 0.6) : 1; for (const f of [70, 126, 204, 331, 520, 803, 1290]) ping(x, at, f * range(r, 0.9, 1.1), range(r, 0.15, 0.5), a * 0.4); burst(x, at, 0.16, a, 900, r, false, 0.001); } return shot(x, 0.95, 0.3); };
// cab and machine
B.stop_thunk = () => modal(0.35, 310, [[142, 0.09, 0.5], [285, 0.08, 0.5], [610, 0.06, 0.6], [1240, 0.035, 0.4], [1980, 0.02, 0.2]], { thud: 0.6, click: 0.35 });
B.clunk = () => { const r = rng(311), x = buf(0.4); for (const [t, g] of [[0.001, 0.55], [0.052, 1]]) { const at = Math.round(t * SR); ping(x, at, 128, 0.12, g, false, 0.7); ping(x, at, 342, 0.07, g * 0.6); ping(x, at, 905, 0.035, g * 0.25); burst(x, at, 0.03, g * 0.6, 1400, r); } return shot(x); };
B.gear_click = () => { const r = rng(312), x = buf(0.16); for (const [t, g] of [[0.001, 0.8], [0.045, 1]]) { burst(x, Math.round(t * SR), 0.012, g, 3500, r); ping(x, Math.round(t * SR), 520, 0.03, g * 0.5); ping(x, Math.round(t * SR), 1380, 0.015, g * 0.3); } return shot(x); };
B.ratchet = () => { const r = rng(313), x = buf(0.42); for (let i = 0; i < 7; i++) { const at = Math.round((0.01 + i * 0.045) * SR), g = 0.5 + i * 0.07; burst(x, at, 0.01, g, 3000, r); ping(x, at, 780, 0.025, g * 0.5); ping(x, at, 1690, 0.014, g * 0.3); } return shot(x); };
B.seat = () => { const r = rng(314), x = buf(0.9), w = biquad(white(x.length, r), 'bp', 520, 2.5); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = w[i] * 0.5 * Math.min(1, t * 12) * (t < 0.62 ? 1 : Math.exp(-(t - 0.62) * 40)) * (0.6 + 0.4 * Math.sin(t * 62)); } const at = Math.round(0.66 * SR); ping(x, at, 150, 0.12, 0.9, false, 0.7); ping(x, at, 430, 0.06, 0.5); burst(x, at, 0.03, 0.6, 2200, r); return shot(x); };
B.groan = () => { // steel under strain: slow stick-slip through arm modes
  const r = rng(315), x = buf(1.1); let t = 0.02; while (t < 0.95) { const e = Math.sin((t / 1) * Math.PI), at = Math.round(t * SR); for (const f of [118, 246, 391, 655]) ping(x, at, f, 0.06, 0.4 * e * range(r, 0.5, 1)); burst(x, at, 0.008, 0.25 * e, 1500, r); t += range(r, 0.014, 0.03); } return shot(x, 0.8, 0.1); };
B.pad = () => modal(0.5, 316, [[96, 0.14, 0.6], [228, 0.1, 0.45], [472, 0.08, 0.3], [960, 0.05, 0.15]], { thud: 0.6, click: 0.25, grit: 0.15 });
variants('clod', (v) => { const r = rng(320 + v), x = buf(0.34); ping(x, 8, 130, 0.07, 0.25, false, 0.6); for (let i = 0; i < 7; i++) thwack(x, r, i * 0.03 + 0.014 * r(), logRange(r, 1100, 2100), 1.6, 0.002, range(r, 0.025, 0.05), (i ? 0.75 : 1) * range(r, 0.5, 1) * (1 - i * 0.07)); return shot(x); }, 3);
variants('bed_boom', (v) => modal(1, 330 + v, [[78, 0.4, 0.6], [124, 0.45, 0.7], [197, 0.5, 0.6], [306, 0.4, 0.5], [470, 0.3, 0.35], [742, 0.2, 0.2]], { thud: 0.35, grit: 0.35, spread: 0.05 }));
// ---------- attachments ----------
/** One breaker blow, 0.2 s: piston on chisel (ring), what the chisel stands in (body), and grit. Kept out of 3-5 kHz, where repetition hurts. */
function blow(seed: number, ring: number[][], body: number[][], click: number, grit: number, top: number): Float32Array {
  const r = rng(seed), x = buf(0.2);
  for (const [f, d, g] of ring) ping(x, 6, f * range(r, 0.985, 1.015), d, g * range(r, 0.8, 1.2));
  for (const [f, q, d, g] of body) thwack(x, r, 0, f, q, 0.0012, d, g);
  if (click) burst(x, 4, 0.008, click, 3800, r, false, 0.0002);
  for (let i = 0; i < 6 && grit; i++) thwack(x, r, 0.02 + 0.1 * r(), logRange(r, 1200, 2600), 2, 0.0006, 0.018, grit * r());
  return shot(biquad(x, 'lp', top, 0.6), 0.9, 0.03);
}
variants('blow_rock', (v) => blow(700 + v, [[1120, 0.07, 0.5], [1870, 0.055, 0.42], [2740, 0.035, 0.2]], [[620, 1, 0.06, 0.7], [210, 0.8, 0.07, 0.5]], 0.6, 0.35, 5200), 3);
variants('blow_concrete', (v) => blow(710 + v, [[1420, 0.04, 0.3], [2280, 0.03, 0.25]], [[440, 3.2, 0.13, 1], [830, 3, 0.09, 0.8], [160, 0.9, 0.08, 0.4]], 0.7, 0.45, 5200), 3); // the slab answers, hollow
variants('blow_asphalt', (v) => blow(720 + v, [[980, 0.03, 0.22]], [[530, 1, 0.055, 1], [230, 0.8, 0.07, 0.6]], 0.25, 0.15, 2600), 2);
variants('blow_soil', (v) => blow(730 + v, [[900, 0.025, 0.1]], [[330, 0.8, 0.08, 1], [620, 0.9, 0.05, 0.35]], 0.06, 0, 1500), 2);
variants('blow_blank', (v) => blow(740 + v, [[545, 0.1, 0.75], [1310, 0.085, 0.6], [2120, 0.06, 0.32]], [[1000, 0.8, 0.02, 0.4]], 0.45, 0, 4600), 2); // nothing under the point: the housing rings like a dropped pipe
variants('crack', (v) => { const r = rng(750 + v), x = buf(0.7); for (let i = 0; i < 7; i++) { const t = i ? 0.02 + 0.22 * r() ** 1.3 : 0, a = i ? range(r, 0.25, 0.7) : 1; thwack(x, r, t, logRange(r, 900, 2400), 1, 0.0004, range(r, 0.02, 0.05), a); thwack(x, r, t, 340, 1, 0.001, 0.09, a * 0.6); } for (let i = 0; i < 14; i++) ping(x, Math.round((0.12 + 0.4 * r()) * SR), logRange(r, 700, 2600), 0.03, 0.14 * r()); return shot(x, 0.9, 0.08); });
B.crack_soft = () => { const r = rng(755), x = buf(0.5); for (let i = 0; i < 6; i++) thwack(x, r, 0.035 * i + 0.02 * r(), logRange(r, 380, 950), 1.2, 0.002, 0.07, i ? range(r, 0.3, 0.7) : 1); return shot(x, 0.9, 0.06); };
B.tine_slide = () => { // steel drawn along rough timber: a hollow rasp with a little chatter
  const { r, x, n } = loopBuf(2.2, 760), g = wobble(n, r, 9, 34); layer(x, r, 620, 1.4, 0.07); layer(x, r, 1450, 1.6, 0.06); layer(x, r, 2600, 1.2, 0.025); mul(x, g, 0.25);
  layer(x, r, 300, 2, 0.035, 4, 14, 0.2); grains(x, r, 14, [380, 900], [0.015, 0.04], 1.5, 0.35, 0.5); return bed(x); };
variants('timber_creak', (v) => { const r = rng(765 + v), x = buf(0.75); let t = 0.02, gap = 0.03; while (t < 0.6) { const e = Math.sin((t / 0.62) * Math.PI), at = Math.round(t * SR); for (const [f, g] of [[310, 0.5], [585, 0.6], [940, 0.45], [1510, 0.2]]) ping(x, at, f * (1 + 0.25 * t), 0.028, g * e * range(r, 0.5, 1)); gap *= range(r, 0.86, 1.1); t += Math.max(0.007, gap); } return shot(x, 0.85, 0.05); });
B.fork_take = () => modal(0.5, 770, [[205, 0.16, 0.5], [430, 0.16, 0.5], [815, 0.12, 0.45], [1390, 0.08, 0.25]], { thud: 0.3, click: 0.25 });
variants('setdown_wood', (v) => { const r = rng(775 + v), x = buf(0.5); for (const [t, a] of [[0, 1], [0.055 + 0.02 * v, 0.55]]) { const at = Math.round(t * SR) + 6; for (const [f, d, g] of [[118, 0.13, 0.5], [262, 0.1, 0.5], [455, 0.08, 0.5], [790, 0.05, 0.35]]) ping(x, at, f * range(r, 0.95, 1.05), d, g * a); thwack(x, r, t, 560, 1, 0.001, 0.07, a * 0.8); } return shot(x, 0.9, 0.05); });
B.rack_rattle = () => { const { r, x } = loopBuf(3.4, 780); // chain links and a loose carriage: small, irregular, mid-range clinks
  for (let i = 0; i < 74; i++) { const at = Math.floor(r() * x.length), a = r() ** 1.8; for (const f of [logRange(r, 900, 1500), logRange(r, 1900, 2900)]) ping(x, at, f, range(r, 0.02, 0.055), a * 0.5, true); burst(x, at, 0.005, a * 0.5, 4200, r, true); }
  for (let i = 0; i < 11; i++) { const at = Math.floor(r() * x.length), a = range(r, 0.3, 0.8); for (const f of [330, 610, 1040]) ping(x, at, f * range(r, 0.96, 1.04), 0.09, a * 0.4, true); } return bed(x); };
variants('rack_clank', (v) => modal(0.4, 785 + v, [[336, 0.14, 0.55], [640, 0.16, 0.5], [1085, 0.13, 0.4], [1760, 0.08, 0.2]], { click: 0.35, thud: 0.1, spread: 0.05 }));
/** Changing tools: two pins driven out, hose couplings spat and snapped home, pins back in. */
B.ui_swap = () => {
  const r = rng(790), x = buf(1.75), pin = (t: number, g: number, f: number) => { const at = Math.round(t * SR); for (const [k, d] of [[1, 0.13], [2.37, 0.1], [4.1, 0.06]]) ping(x, at, f * k, d, (g * 0.5) / Math.sqrt(k)); burst(x, at, 0.012, g * 0.6, 3200, r); ping(x, at, 150, 0.07, g * 0.5, false, 0.7); };
  pin(0.01, 0.6, 430); pin(0.17, 0.8, 405);
  const hiss = biquad(white(x.length, r), 'bp', 2300, 0.7); for (let i = 0; i < x.length; i++) { const t = i / SR - 0.42, u = t - 0.36; x[i] += hiss[i] * ((t > 0 && t < 0.3 ? Math.min(1, t * 90) * Math.exp(-t * 13) * 0.9 : 0) + (u > 0 && u < 0.2 ? Math.min(1, u * 90) * Math.exp(-u * 22) * 0.5 : 0)); }
  for (const t of [0.7, 0.92]) { const at = Math.round(t * SR); burst(x, at, 0.008, 0.6, 4200, r); ping(x, at, 1250, 0.03, 0.35); ping(x, at, 2050, 0.02, 0.2); }
  pin(1.18, 0.75, 372); pin(1.36, 1, 350); return shot(x, 0.85, 0.15); };
// utilities
B.water_burst = () => { const r = rng(340), x = buf(1.6), a = biquad(white(x.length, r), 'bp', 1100, 0.4), b = biquad(white(x.length, r), 'lp', 300); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = (a[i] * 1.2 + b[i] * 1.5) * Math.min(1, t * 200) * (Math.exp(-t * 2.2) + 0.9 * Math.exp(-t * 18)); } ping(x, 10, 110, 0.2, 1, false, 0.5); return shot(x, 0.9, 0.3); };
B.water = () => { const { r, x } = loopBuf(3, 341); layer(x, r, 1500, 0.4, 0.09, 3, 12, 0.6); layer(x, r, 380, 0.6, 0.05, 3, 14, 0.3); grains(x, r, 120, [420, 1900], [0.01, 0.03], 2.5, 0.25, 0.1, 1.5); return bed(x); };
B.zap = () => { const r = rng(342), x = buf(0.9); burst(x, 10, 0.12, 1.4, 6500, r, false, 0.0001); ping(x, 10, 95, 0.25, 1, false, 0.5); for (let i = 0; i < 34; i++) burst(x, Math.floor(r() ** 1.6 * 0.75 * SR), 0.006, r() ** 1.5, 7000, r, false, 0.0001); return shot(x, 0.95, 0.1); };
B.buzz = () => { const { r, x, n } = loopBuf(2, 343); const g = wobble(n, r, 3, 12); for (let i = 0; i < n; i++) { const p = (i * 100) / SR % 1; x[i] = (p < 0.12 ? 1 : p > 0.5 && p < 0.58 ? -0.8 : 0) * (0.5 + 0.5 * g[i]) * 0.5; } biquad(x, 'bp', 900, 0.4, true); grains(x, r, 45, [2000, 7000], [0.002, 0.006], 2, 0.9, 1); return bed(x); };

// ---------- ambience ----------
B.wind = () => { const { r, x, n } = loopBuf(8, 401); for (const [f, g, a, b] of [[170, 0.1, 0.1, 0.5], [420, 0.06, 0.1, 0.8], [900, 0.03, 0.2, 1.2]]) { const w = biquad(white(n, r), 'bp', f, 0.7, true); mix(x, mul(scale(w, g / rmsOf(w)), wobble(n, r, a, b), 0.15)); } return bed(x); };
B.leaves = () => { const { r, x, n } = loopBuf(5, 402); layer(x, r, 3100, 0.5, 0.06); mul(x, wobble(n, r, 0.15, 1.5), 0.05); return bed(x, 0.1); };
B.crickets = () => { const { r, x } = loopBuf(4, 403); for (const [f, per, g, ph] of [[3900, 0.5, 0.5, 0], [4350, 0.4, 0.35, 0.13], [4700, 0.8, 0.25, 0.3]]) for (let t = ph; t < 4 - 0.01; t += per) for (let k = 0; k < 3; k++) { const at = Math.floor((t + k * 0.042) * SR), len = Math.round(0.03 * SR); for (let i = 0; i < len; i++) { const j = (at + i) % x.length; x[j] += g * Math.sin((2 * Math.PI * f * i) / SR) * Math.sin((Math.PI * i) / len) ** 2; } } layer(x, r, 4300, 3, 0.012); return bed(x, 0.06); };
B.traffic = () => { const { r, x, n } = loopBuf(7, 404); layer(x, r, 140, 0.5, 0.1, 0.1, 0.6, 0.5); layer(x, r, 700, 0.5, 0.05, 0.1, 0.9, 0.35); return bed(biquad(x, 'lp', 1500, 0.6, true)); };
B.surf = () => { const { r, x, n } = loopBuf(13, 405); const a = biquad(white(n, r), 'bp', 420, 0.4, true), b = biquad(white(n, r), 'bp', 2100, 0.4, true); for (let i = 0; i < n; i++) { const t = (i / n) * 2; let e = 0, h = 0; for (const [c, g] of [[0.35, 1], [1.28, 0.75]]) { let d = t - c; if (d < -1) d += 2; if (d > 1) d -= 2; const u = d < 0 ? Math.exp(-((d / 0.16) ** 2)) : Math.exp(-d * 3.2); e += u * g; h += (d < 0 ? Math.exp(-((d / 0.05) ** 2)) : Math.exp(-d * 2.3)) * g; } x[i] = a[i] * (0.15 + e) + b[i] * (0.04 + h * 0.6); } return bed(x); };
B.rain = () => { const { r, x } = loopBuf(4, 406); layer(x, r, 3800, 0.4, 0.06); layer(x, r, 900, 0.5, 0.025); grains(x, r, 260, [1400, 6500], [0.002, 0.007], 3, 0.35, 0.8); return bed(x, 0.1); };
B.rain_roof = () => { const { r, x } = loopBuf(4, 407); layer(x, r, 700, 0.5, 0.03); grains(x, r, 170, [320, 1900], [0.008, 0.03], 2.5, 0.5, 0.35); return bed(x, 0.1); };
B.quarry_hum = () => { const { r, x, n } = loopBuf(6, 408); layer(x, r, 110, 0.8, 0.08, 0.3, 2, 0.5); for (const f of [50, 100, 149, 201, 298]) for (let i = 0; i < n; i++) x[i] += 0.02 * Math.sin((2 * Math.PI * Math.round(f * 6) * i) / n); layer(x, r, 620, 0.7, 0.03, 4, 8, 0.1); return bed(x); };
/** Chirp helper: notes of [start s, length s, f0, f1, amp], sine with soft envelope and optional trill depth/rate. */
export function chirps(sec: number, notes: number[][], h2 = 0.15): Float32Array {
  const x = buf(sec);
  for (const [t, d, f0, f1, a, vd = 0, vr = 0] of notes) { const at = Math.round(t * SR), len = Math.round(d * SR); let p = 0; for (let i = 0; i < len && at + i < x.length; i++) { const u = i / len, f = f0 * (f1 / f0) ** u * (1 + vd * Math.sin(2 * Math.PI * vr * (i / SR))); p += (2 * Math.PI * f) / SR; x[at + i] += a * Math.sin(Math.PI * u) ** 0.7 * (Math.sin(p) + h2 * Math.sin(2 * p)); } }
  return shot(x, 0.8);
}
B.bird0 = () => chirps(1.5, [[0, 0.12, 3200, 2700, 0.8], [0.18, 0.1, 3600, 3000, 0.9], [0.34, 0.14, 2900, 3700, 1], [0.55, 0.5, 3300, 3100, 0.7, 0.06, 26]]);
B.bird1 = () => chirps(1.2, [0, 1, 2, 3, 4].map((i) => [i * 0.2, 0.09, 4400, 3300, 0.5 + i * 0.1]));
B.bird2 = () => chirps(1.6, [[0, 0.28, 2350, 2300, 1], [0.38, 0.3, 1960, 1930, 0.9], [0.9, 0.2, 2600, 2400, 0.6], [1.15, 0.3, 2100, 2000, 0.6]], 0.08);
B.bird3 = () => { const r = rng(415), a: number[][] = []; for (let i = 0; i < 16; i++) a.push([i * 0.11, range(r, 0.05, 0.1), logRange(r, 2600, 5200), logRange(r, 2600, 5200), range(r, 0.4, 1)]); return chirps(2, a); };
export function voice(sec: number, seed: number, f: (t: number) => number, env: (t: number) => number, form: number[][], rough = 0.1): Float32Array {
  const r = rng(seed), src = buf(sec), x = buf(sec); let p = 0;
  for (let i = 0; i < src.length; i++) { const t = i / SR; p += f(t) / SR; p -= Math.floor(p); src[i] = ((1 - p) ** 2.2 - 0.3 + (r() - 0.5) * rough * 2) * env(t); }
  for (const [fr, q, g] of form) mix(x, biquad(src.slice(), 'bp', fr, q), g);
  return shot(x, 0.8, 0.05);
}
export const hump = (a: number, b: number, c: number) => (t: number) => clamp(t / a) * (t > b ? Math.exp(-(t - b) * c) : 1);
B.gull = () => { const y = buf(1.9); for (const [t, l, g] of [[0, 0.42, 1], [0.5, 0.34, 0.9], [0.92, 0.3, 0.8], [1.3, 0.3, 0.6]]) mix(y, voice(l, 421, (s) => 820 + 560 * Math.sin(clamp(s / l) * 2.6) , hump(0.03, l - 0.1, 30), [[1500, 3, 1], [2600, 4, 0.8]], 0.15), g, Math.round(t * SR)); return shot(y, 0.8); };
B.crow = () => { const y = buf(1.5); for (const t of [0, 0.42, 0.84]) mix(y, voice(0.3, 422, (s) => 410 - 190 * s, hump(0.02, 0.17, 28), [[1150, 3, 1], [1900, 4, 0.7]], 0.9), 1, Math.round(t * SR)); return shot(y, 0.8); };
B.rooster = () => { const y = buf(2.2); for (const [t, l, f0, f1] of [[0, 0.2, 560, 680], [0.26, 0.16, 720, 760], [0.48, 0.26, 860, 940], [0.78, 1.15, 1000, 560]]) mix(y, voice(l, 423, (s) => f0 + (f1 - f0) * (s / l) ** 1.6, hump(0.03, l - 0.12, 25), [[1300, 2, 1], [2500, 3, 0.6]], 0.35), 1, Math.round(t * SR)); return shot(y, 0.8); };
B.cow = () => voice(1.9, 424, (t) => 118 + 46 * Math.sin(clamp(t / 1.9) * 2.5), hump(0.25, 1.2, 5), [[310, 4, 1], [680, 5, 0.6], [1900, 4, 0.1]], 0.25);
B.dog = () => { const y = buf(1.3); for (const [t, g] of [[0, 1], [0.3, 0.8], [0.85, 0.9]]) mix(y, voice(0.19, 425, (s) => 420 - 900 * (s - 0.05) ** 2 * 20, hump(0.012, 0.07, 32), [[700, 2.5, 1], [1450, 3, 0.7]], 0.7), g, Math.round(t * SR)); return shot(y, 0.8); };
B.owl = () => chirps(2.6, [[0, 0.5, 395, 380, 0.9], [0.9, 0.18, 390, 395, 0.6], [1.15, 0.2, 395, 390, 0.7], [1.42, 0.9, 410, 375, 1, 0.012, 7]], 0.12);
B.bell = () => { const x = buf(3.4); for (const [f, d, g] of [[196, 3.2, 0.5], [392, 2.8, 0.7], [466, 2.2, 0.5], [588, 2, 0.4], [784, 1.8, 0.45], [1180, 1, 0.25], [1620, 0.6, 0.15]]) { ping(x, 10, f, d, g); ping(x, 10, f * 1.003, d * 0.9, g * 0.5); } return shot(x, 0.8, 0.5); };
B.passby = () => { const r = rng(430), x = buf(4.5), a = biquad(white(x.length, r), 'bp', 750, 0.5), b = biquad(white(x.length, r), 'bp', 160, 0.7); let p = 0; for (let i = 0; i < x.length; i++) { const t = i / SR - 2.1, e = 1 / (1 + (t * 1.9) ** 2), dop = 1 - 0.07 * Math.tanh(t * 2.2); p += (92 * dop) / SR; x[i] = (a[i] * 0.9 + b[i] * 0.9 + ((p % 1) - 0.5) * 0.09) * e ** 1.15 * Math.min(1, i / SR, (x.length - i) / SR); } return shot(x, 0.8, 0.5); };
B.thunder = () => { const r = rng(431), x = buf(5); const a = biquad(white(x.length, r), 'lp', 140), b = biquad(white(x.length, r), 'bp', 380, 0.5), w = wobble(x.length, r, 1, 7); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = (a[i] * 1.5 + b[i] * 0.5 * Math.exp(-t * 1.4)) * clamp(t * 4) * Math.exp(-t * 0.75) * (0.25 + 0.75 * w[i]); } return shot(x, 0.85, 1); };
B.far_clank = () => { const x = biquad(modal(1.2, 432, [[240, 0.5, 0.6], [540, 0.7, 0.6], [910, 0.5, 0.35]], { thud: 0.4 }), 'lp', 1100); const e = x.slice(); mix(x, e, 0.3, Math.round(0.21 * SR)); return shot(x, 0.8, 0.1); };
B.breaker = () => { const r = rng(433), x = buf(2.6); for (let t = 0.05; t < 2.1; t += 0.115) { const at = Math.round(t * SR); burst(x, at, 0.05, range(r, 0.7, 1), 900, r); ping(x, at, 470, 0.06, 0.4); ping(x, at, 150, 0.06, 0.5); } return shot(biquad(x, 'lp', 1300), 0.8, 0.2); };
B.drip = () => chirps(0.1, [[0, 0.05, 900, 1700, 1]], 0);

// ---------- interface ----------
export function notes(sec: number, list: number[][], bright = 0.3): Float32Array {
  const x = buf(sec);
  for (const [t, f, d, g] of list) { const at = Math.round(t * SR); ping(x, at, f, d, g); ping(x, at, f * 2, d * 0.6, g * bright); ping(x, at, f * 3, d * 0.35, g * bright * 0.5); }
  return shot(x, 0.8, 0.03);
}
const G4 = 392, A4 = 440, B4 = 493.9, D5 = 587.3, E5 = 659.3, G5 = 784, B5 = 987.8, D6 = 1174.7;
B.ui_tap = () => { const x = notes(0.07, [[0, 820, 0.045, 0.7]], 0.2); burst(x, 2, 0.006, 0.5, 4500, rng(501)); return shot(x, 0.8, 0.01); };
B.ui_open = () => notes(0.26, [[0, D5, 0.14, 0.7], [0.055, G5, 0.2, 0.7]]);
B.ui_close = () => notes(0.26, [[0, G5, 0.12, 0.6], [0.055, D5, 0.2, 0.7]]);
B.ui_buy = () => { const r = rng(502), x = notes(0.7, [[0.09, B5, 0.3, 0.6], [0.15, 1568, 0.5, 0.7]], 0.25); burst(x, 20, 0.03, 0.8, 3000, r); ping(x, 20, 330, 0.06, 0.7); for (let i = 0; i < 5; i++) ping(x, Math.round(range(r, 0.15, 0.3) * SR), logRange(r, 2600, 4200), 0.07, 0.15); return shot(x, 0.8, 0.05); };
B.ui_error = () => { const x = notes(0.36, [[0, 233, 0.13, 0.9], [0.15, 196, 0.18, 1]], 0.7); return shot(x, 0.8, 0.02); };
B.ui_success = () => notes(1, [[0, G4, 0.35, 0.7], [0.1, B4, 0.35, 0.7], [0.2, D5, 0.4, 0.7], [0.3, G5, 0.7, 0.8]]);
B.ui_levelup = () => notes(1.8, [[0, G4, 0.3, 0.7], [0.11, B4, 0.3, 0.7], [0.22, D5, 0.3, 0.7], [0.36, G5, 0.5, 0.7], [0.52, B5, 0.6, 0.6], [0.7, D6, 1, 0.6], [0.7, G5, 1, 0.6], [0.7, D5, 1, 0.5]]);
B.ui_star = () => notes(0.8, [[0, E5, 0.25, 0.5], [0.06, B5, 0.7, 0.8], [0.06, 1975, 0.35, 0.2]], 0.2);
B.ui_done = () => notes(0.8, [[0, A4, 0.25, 0.6], [0.11, E5, 0.6, 0.8]], 0.25);
B.ui_fail = () => notes(1.4, [[0, 311, 0.4, 0.7], [0.22, 262, 0.4, 0.7], [0.44, 196, 0.9, 0.9], [0.44, 233, 0.9, 0.5]], 0.5);
B.ui_radio = () => { // squelch tail, two-tone chirp, squelch
  const r = rng(503), x = buf(0.62), w = biquad(white(x.length, r), 'bp', 1700, 0.9);
  for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = w[i] * ((t < 0.07 ? 0.9 : 0) + (t > 0.5 && t < 0.58 ? 0.6 : 0) + 0.06); const f = t > 0.1 && t < 0.24 ? 1150 : t > 0.27 && t < 0.45 ? 1530 : 0; if (f) { const a = t < 0.25 ? 0.1 : 0.27, b = t < 0.25 ? 0.24 : 0.45; x[i] += 0.5 * Math.min(1, (t - a) * 150, (b - t) * 150) * Math.sin(2 * Math.PI * f * (t - a)); } }
  return shot(biquad(x, 'hp', 400), 0.8, 0.02); };

// ---------- instruments (root pitches in MUSIC_ROOT) ----------
export function string(f: number, sec: number, seed: number, damp: number, bright: number): Float32Array { // Karplus-Strong with fractional tuning
  const r = rng(seed), x = buf(sec), per = SR / f - 0.5, N = Math.floor(per), fr = per - N, d = new Float32Array(N + 1);
  const ex = biquad(white(N + 1, r), 'lp', bright, 0.6); for (let i = 0; i <= N; i++) d[i] = ex[i];
  const pick = Math.floor(N * 0.18); for (let i = N; i >= pick; i--) d[i] -= d[i - pick] * 0.7;
  const line = new Float32Array(x.length + N + 2); line.set(d); let prev = 0;
  for (let i = N + 1; i < line.length; i++) { const v = line[i - N] * (1 - fr) + line[i - N - 1] * fr; line[i] = damp * 0.5 * (v + prev); prev = v; }
  for (let i = 0; i < x.length; i++) x[i] = line[i];
  for (const [b, q, g] of [[105, 1.2, 4], [210, 1.5, 3], [2400, 0.8, -3]]) biquad(x, 'peak', b, q, false, g);
  return shot(x, 0.8, 0.3);
}
B.m_gtr_lo = () => string(110, 2.4, 601, 0.998, 3200);
B.m_gtr_hi = () => string(246.94, 2, 602, 0.998, 4200);
B.m_bass = () => { const x = buf(1.3); for (let h = 1; h < 8; h++) ping(x, 4, 73.42 * h, 1.1 / h ** 0.6, 0.8 / h ** 1.1); burst(x, 2, 0.01, 0.15, 1500, rng(603)); return shot(x, 0.8, 0.1); };
B.m_ep = () => { const x = buf(2.6); let p = 0; const w = (2 * Math.PI * 293.66) / SR; for (let i = 0; i < x.length; i++) { const t = i / SR; p += w; x[i] = Math.sin(p + 1.1 * Math.exp(-t * 4) * Math.sin(p) + 0.25 * Math.exp(-t * 14) * Math.sin(7 * p)) * Math.exp(-t * 1.9) * Math.min(1, t * 300); } return shot(x, 0.8, 0.4); };
B.m_pad = () => { const r = rng(604), x = buf(6); for (const dt of [0.997, 1, 1.0035]) for (let h = 1; h < 9; h++) { const w = (2 * Math.PI * 220 * dt * h) / SR, ph = r() * 6.28, k = 2 * Math.cos(w), g = h ** -1.6; let a = g * Math.sin(ph - w), b = g * Math.sin(ph - 2 * w); for (let i = 0; i < x.length; i++) { const y = k * a - b; b = a; a = y; x[i] += y; } } for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] *= Math.min(1, t / 1.8) ** 1.5 * Math.min(1, (6 - t) / 2.4) ** 1.5; } return shot(x, 0.8, 0.1); };
B.m_reed = () => { const x = buf(1.8); let p = 0; for (let i = 0; i < x.length; i++) { const t = i / SR; p += (2 * Math.PI * 440 * (1 + 0.004 * clamp((t - 0.35) * 3) * Math.sin(t * 34))) / SR; let v = 0; for (let h = 1; h < 10; h++) v += Math.sin(p * h) * [1, 0.5, 0.55, 0.2, 0.25, 0.1, 0.1, 0.05, 0.04][h - 1]; x[i] = v * Math.min(1, t / 0.05) * Math.min(1, (1.8 - t) / 0.5) * (0.8 + 0.2 * Math.sin(t * 34)); } return shot(biquad(x, 'lp', 3200), 0.8, 0.1); };
B.m_kick = () => { const x = buf(0.3); ping(x, 2, 130, 0.22, 1, false, 0.35); ping(x, 2, 260, 0.05, 0.3, false, 0.5); return shot(x); };
B.m_brush = () => { const r = rng(606), x = biquad(white(Math.round(0.22 * SR), r), 'bp', 3000, 0.5); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] *= Math.min(1, t * 120) * Math.exp(-t * 24); } return shot(x); };
B.m_shaker = () => { const r = rng(607), x = biquad(white(Math.round(0.09 * SR), r), 'hp', 4200); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] *= Math.min(1, t * 60) * Math.exp(-t * 55); } return shot(x); };

/**
 * Bake by name, then drop dull sounds to half rate for half the memory. What is lost, and the images that
 * playback interpolation adds, both stay about 38 dB or more below the sound itself.
 */
export function bakeSound(name: string): { rate: number; ch: Float32Array[] } {
  const d = B[name](), ch = Array.isArray(d) ? d : [d], n = ch[0].length;
  if (ch.length > 1 || /IR$|^ir_|^noise$/.test(name) || n % 2) return { rate: SR, ch };
  const over = (f: number) => rmsOf(biquad(biquad(ch[0].slice(), 'hp', f, 0.54), 'hp', f, 1.3)) / (rmsOf(ch[0]) || 1);
  if (over(4000) > 0.06 || over(7000) > 0.012) return { rate: SR, ch };
  const x = ch[0], y = new Float32Array(n / 2), taps = 31, h = new Float32Array(taps); let sum = 0;
  for (let i = 0; i < taps; i++) { const k = i - 15, w = 0.5 + 0.5 * Math.cos((Math.PI * k) / 16); h[i] = (k ? Math.sin(Math.PI * k * 0.48) / (Math.PI * k) : 0.48) * w; sum += h[i]; }
  for (let i = 0; i < y.length; i++) { let v = 0; for (let k = 0; k < taps; k++) { let j = 2 * i + k - 15; if (j < 0) j += n; else if (j >= n) j -= n; v += h[k] * x[j]; } y[i] = v / sum; }
  return { rate: SR / 2, ch: [y] };
}
