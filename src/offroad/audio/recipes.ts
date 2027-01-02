/** Off-road sounds, added to the shared recipe table. Pure maths: this file also runs in the off-road bake worker. */
import { bed, biquad, buf, burst, clamp, logRange, mix, mul, ping, range, rmsOf, rng, scale, shot, SR, white, wobble, type Rng } from '../../audio/dsp';
import { B, chirps, grains, hump, layer, loopBuf, modal, string, thwack, voice } from '../../audio/recipes';

// ---------- engines ----------
/** How one engine fires. Same four channels as the backhoe's: light exhaust, loaded exhaust, knock, valve gear. */
interface Cylinders { seed: number; per: number; cycles: number; cyl: number[]; late: number[]; rise: number; decay: number; hp: number; hpHeavy: number; top: number; noise: number; knock: number; tick: number }
function excitation(o: Cylinders): Float32Array[] {
  const r = rng(o.seed), N = o.cyl.length, n = o.per * N * o.cycles, light = new Float32Array(n), heavy = new Float32Array(n), knock = new Float32Array(n), mech = new Float32Array(n);
  const hiss = biquad(white(n, r), 'bp', o.top * 0.4, 0.5, true);
  for (let f = 0; f < N * o.cycles; f++) {
    const c = f % N, at = f * o.per + o.late[c] + Math.round(range(r, -3, 3)) + 12, a = o.cyl[c] * range(r, 0.94, 1.06), b = o.cyl[c] * range(r, 0.89, 1.11);
    for (let i = 0; i < o.per * 1.9; i++) {
      const j = (at + i) % n, t = i / o.per;
      light[j] += a * ((1 - Math.exp(-t * o.rise * 0.3)) * Math.exp(-t * o.decay * 0.75) * 1.6 - 0.22 * Math.exp(-(((t - 0.62) / 0.2) ** 2)) + hiss[j] * 0.35 * Math.exp(-t * 5));
      heavy[j] += b * ((1 - Math.exp(-t * o.rise)) * Math.exp(-t * o.decay) * 1.5 + 0.42 * Math.exp(-(((t - 0.3) / 0.09) ** 2)) - 0.4 * Math.exp(-(((t - 0.68) / 0.16) ** 2)) + hiss[j] * o.noise * Math.exp(-t * 5) * (1 - Math.exp(-t * 60)));
    }
    const k = (f * o.per + Math.round(o.per * 0.7) + Math.round(range(r, -8, 8))) % n, g = range(r, 0.55, 1.15) * o.cyl[(c + 1) % N];
    burst(knock, k, 0.006, g, o.knock, r, true, 0.0002); burst(knock, (k + 22) % n, 0.01, g * 0.5, o.knock / 2, r, true); ping(knock, k, o.knock / 8, 0.016, g * 0.35, true);
    burst(mech, (k + Math.round(o.per * 0.22)) % n, 0.0025, 0.5 * range(r, 0.7, 1.2), o.tick, r, true, 0.0001);
    for (const q of [0.2, 0.58]) burst(mech, (f * o.per + Math.round(q * o.per + range(r, -12, 12)) + n) % n, 0.004, range(r, 0.3, 0.7), o.tick * 0.65, r, true, 0.0002);
  }
  for (const x of [light, heavy]) { let prev = x[n - 1]; for (let i = 0; i < n; i++) { const v = x[i]; x[i] = v - 0.965 * prev; prev = v; } biquad(x, 'hp', x === heavy ? o.hpHeavy : o.hp, 0.7, true); biquad(x, 'lp', o.top, 0.6, true); }
  mix(mech, biquad(white(n, r), 'bp', o.tick * 0.25, 0.8, true), 0.04);
  for (const [x, g] of [[light, 0.2], [heavy, 0.2], [knock, 0.1], [mech, 0.07]] as const) { let m = 0; for (const v of x) m += v; m /= n; for (let i = 0; i < n; i++) x[i] -= m; scale(x, g / rmsOf(x)); }
  return [light, heavy, knock, mech];
}
function resonator(sec: number, direct: number, modes: number[][], echoes: number[][], seed: number, noise: number, lp: number): Float32Array {
  const h = buf(sec); h[0] = direct;
  for (const [f, d, g] of modes) ping(h, 0, f, d, (g * 13.8) / (d * SR));
  for (const [ms, g] of echoes) h[Math.round((ms / 1000) * SR)] += g;
  burst(h, 16, sec * 0.5, noise, lp, rng(seed));
  const f = Math.round(0.01 * SR); for (let i = 0; i < f; i++) h[h.length - 1 - i] *= i / f;
  return h;
}
const O: Record<string, () => Float32Array | Float32Array[]> = {
  // Pike: a small, even four that lives high in the revs. Short pipe, bright rasp, little knock.
  eng_pike: () => excitation({ seed: 801, per: 480, cycles: 28, cyl: [1, 0.9, 1.05, 0.94], late: [0, 3, -2, 1], rise: 90, decay: 8, hp: 130, hpHeavy: 220, top: 3200, noise: 0.9, knock: 4200, tick: 7600 }),
  ir_pike_ex: () => resonator(0.05, 0.5, [[165, 0.03, 1.2], [290, 0.028, 1.7], [455, 0.024, 2], [690, 0.02, 2.1], [1020, 0.015, 1.7], [1540, 0.01, 1.2], [2300, 0.006, 0.7]], [[3.4, -0.3], [7.1, 0.16]], 803, 0.05, 2600),
  ir_pike_bl: () => resonator(0.03, 0.2, [[520, 0.018, 0.9], [890, 0.016, 1.1], [1420, 0.013, 1.2], [2150, 0.009, 0.9], [3100, 0.006, 0.5]], [], 804, 0.04, 3600),
  // Moose: a big slow six. Front and rear three feed one stack a little apart, so it strides rather than hums.
  eng_moose: () => excitation({ seed: 811, per: 492, cycles: 22, cyl: [1, 0.8, 1.08, 0.86, 1.15, 0.9], late: [0, 16, -6, 10, -4, 18], rise: 70, decay: 9, hp: 95, hpHeavy: 210, top: 2600, noise: 1.0, knock: 4600, tick: 6000 }),
  ir_moose_ex: () => resonator(0.1, 0.42, [[66, 0.05, 0.5], [108, 0.045, 0.75], [172, 0.045, 1.6], [262, 0.04, 2.2], [395, 0.032, 2.5], [600, 0.024, 2.3], [910, 0.016, 1.8], [1350, 0.01, 1.2]], [[8.3, -0.3], [17, 0.18], [27, -0.1]], 813, 0.05, 1300),
  ir_moose_bl: () => resonator(0.05, 0.22, [[230, 0.034, 1.1], [415, 0.03, 1.5], [690, 0.026, 1.7], [1080, 0.018, 1.4], [1600, 0.013, 0.9], [2300, 0.008, 0.5]], [], 814, 0.05, 2600),
};
const put = (name: string, n: number, f: (v: number) => Float32Array) => { FAMILIES[name] = n; for (let v = 0; v < n; v++) O[name + v] = () => f(v); };
export const FAMILIES: Record<string, number> = {};
// air, gears, doors
put('air_off', 2, (v) => { const r = rng(820 + v), x = buf(0.75), a = biquad(white(x.length, r), 'bp', 2500 - 300 * v, 0.7), b = biquad(white(x.length, r), 'bp', 900, 0.8); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = (a[i] * (0.5 + 0.5 * Math.exp(-t * 20)) + b[i] * 0.5) * Math.min(1, t * 400) * Math.exp(-t * (7 + 2 * v)); } burst(x, 4, 0.012, 0.5, 2500, r); return shot(x, 0.85, 0.1); });
O.air_dump = () => { const r = rng(823), x = buf(1.5), a = biquad(white(x.length, r), 'bp', 1900, 0.6); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = a[i] * Math.min(1, t * 150) * Math.exp(-t * 2.6) * (0.85 + 0.15 * Math.sin(t * 160)); } const at = Math.round(0.9 * SR); burst(x, at, 0.02, 0.35, 1800, r); ping(x, at, 410, 0.05, 0.25); return shot(x, 0.85, 0.2); };
O.turbo_sigh = () => { const r = rng(824), x = buf(0.55), a = biquad(white(x.length, r), 'bp', 2300, 1.1); let p = 0; for (let i = 0; i < x.length; i++) { const t = i / SR; p += (2 * Math.PI * (2300 - 2200 * t)) / SR; x[i] = (a[i] * (0.6 + 0.4 * Math.sin(2 * Math.PI * (34 * t - 16 * t * t))) + 0.05 * Math.sin(p)) * Math.min(1, t * 90) * Math.exp(-t * 7); } return shot(x, 0.8, 0.1); };
O.gear_light = () => { const r = rng(826), x = buf(0.2); for (const [t, g] of [[0.001, 0.5], [0.06, 1]]) { const at = Math.round(t * SR); burst(x, at, 0.015, g * 0.7, 3200, r); ping(x, at, 265, 0.05, g * 0.5); ping(x, at, 720, 0.03, g * 0.4); } return shot(x); };
O.gear_heavy = () => { const r = rng(827), x = buf(0.5); for (const [t, g] of [[0.001, 0.5], [0.11, 1], [0.17, 0.35]]) { const at = Math.round(t * SR); ping(x, at, 96, 0.12, g * 0.8, false, 0.7); ping(x, at, 228, 0.09, g * 0.6); ping(x, at, 545, 0.06, g * 0.45); ping(x, at, 1160, 0.03, g * 0.2); burst(x, at, 0.025, g * 0.5, 1700, r); } return shot(x); };
O.door = () => { const r = rng(828), x = buf(0.9), hit = (t: number, g: number, f: number) => { const at = Math.round(t * SR); ping(x, at, f, 0.1, g, false, 0.75); ping(x, at, f * 2.3, 0.07, g * 0.5); burst(x, at, 0.05, g * 0.8, 900, r); burst(x, at, 0.01, g * 0.5, 4000, r); }; hit(0.01, 0.3, 330); hit(0.5, 1, 105); hit(0.535, 0.4, 260); return shot(x, 0.85, 0.1); };
O.airhorn = () => { const { r, x, n } = loopBuf(1, 829); for (const [f, a] of [[175, 1], [220, 0.9], [262, 0.8]]) for (let h = 1; h < 14; h++) for (let i = 0; i < n; i++) x[i] += Math.sin((2 * Math.PI * f * h * i) / SR + h * 2.1 + f) * a * (h > 2 && h < 7 ? 0.9 : 0.55) / h ** 0.7; layer(x, r, 1300, 1, 0.3, 3, 9, 0.6); return bed(x, 0.2); };
// water and the engine
O.bubbles = () => { const { r, x, n } = loopBuf(2.4, 830); for (let i = 0; i < 62; i++) ping(x, Math.floor(r() * n), logRange(r, 150, 620), range(r, 0.03, 0.08), range(r, 0.2, 1) ** 2, true, range(r, 1.3, 2)); layer(x, r, 260, 0.9, 0.05, 6, 18, 0.1); return bed(x); };
O.drown = () => { const r = rng(831), x = buf(2.1); for (let i = 0, t = 0.01; i < 7; i++) { const at = Math.round(t * SR), g = 1 - i * 0.11; burst(x, at, 0.09, g, 520, r, false, 0.004); ping(x, at, 88, 0.12, g * 0.7, false, 0.6); ping(x, at, 340, 0.05, g * 0.3); t += 0.085 + i * 0.03; } for (let i = 0; i < 34; i++) ping(x, Math.floor((0.25 + 1.3 * r() ** 0.8) * SR), logRange(r, 170, 800), range(r, 0.03, 0.09), 0.34 * r(), false, 1.7); const st = biquad(white(x.length, r), 'bp', 2600, 0.5); for (let i = 0; i < x.length; i++) { const t = i / SR - 0.55; if (t > 0) x[i] += st[i] * 0.22 * Math.min(1, t * 6) * Math.exp(-t * 2.4); } return shot(x, 0.9, 0.3); };
O.sputter = () => { const r = rng(832), x = buf(1.5); for (const t of [0.01, 0.14, 0.2, 0.46, 0.55, 0.9]) { const at = Math.round(t * SR), g = range(r, 0.5, 1) * (1 - t * 0.5); burst(x, at, 0.07, g, 900, r, false, 0.002); ping(x, at, 118, 0.09, g * 0.6, false, 0.6); ping(x, at, 430, 0.04, g * 0.4); } return shot(x, 0.85, 0.2); };

// ---------- ground ----------
O.mud_roll = () => { // tread pressing into and peeling out of wet clay
  const { r, x, n } = loopBuf(3, 840); layer(x, r, 210, 0.7, 0.09, 2, 9, 0.1); layer(x, r, 720, 0.9, 0.055, 5, 16, 0); layer(x, r, 1900, 0.8, 0.018, 7, 22, 0);
  for (let i = 0; i < 46; i++) { const at = Math.floor(r() * n), a = r() ** 1.6; ping(x, at, logRange(r, 240, 760), range(r, 0.02, 0.055), a * 0.5, true, range(r, 1.4, 2.1)); burst(x, at, 0.02, a * 0.4, 1800, r, true); } return bed(x); };
O.mud_spin = () => { // wheel churning soup: fast wet slaps with spray between them
  const { r, x, n } = loopBuf(2, 841); layer(x, r, 1700, 0.5, 0.05, 6, 18, 0.35); layer(x, r, 320, 0.7, 0.06, 6, 14, 0.2);
  for (let k = 0; k < 24; k++) { const at = Math.floor(((k + range(r, -0.18, 0.18) + 1) / 24) * n) % n, a = range(r, 0.45, 1); burst(x, at, 0.045, a, 1500, r, true, 0.002); ping(x, at, range(r, 280, 420), 0.04, a * 0.4, true, 0.6); burst(x, (at + 500) % n, 0.03, a * 0.45, 3200, r, true, 0.004); } return bed(x); };
put('mud_suck', 3, (v) => { const r = rng(845 + v), x = buf(0.6); let p = 0; const f0 = 160 + 45 * v, w = biquad(white(x.length, r), 'bp', 620, 1); for (let i = 0; i < x.length; i++) { const t = i / SR, u = t / 0.34; p += (2 * Math.PI * f0 * (1 + 1.7 * Math.min(1, u) ** 2.5)) / SR; x[i] = u < 1 ? (Math.sin(p) + 0.45 * Math.sin(2 * p) + w[i] * 1.6) * u ** 1.5 * 0.45 : 0; } const at = Math.round(0.34 * SR); ping(x, at, f0 * 3, 0.06, 1, false, 1.5); burst(x, at, 0.06, 0.9, 1700, r); thwack(x, r, 0.37, 900, 1, 0.003, 0.12, 0.4); return shot(x, 0.9, 0.05); });
put('mud_spat', 3, (v) => { const r = rng(850 + v), x = buf(0.3); for (let i = 0; i < 4 + v; i++) { const t = i ? 0.16 * r() : 0, a = i ? range(r, 0.3, 0.7) : 1; thwack(x, r, t, logRange(r, 420, 1100), 1, 0.0015, 0.05, a); ping(x, Math.round(t * SR) + 4, range(r, 180, 290), 0.05, a * 0.35, false, 0.7); } return shot(x, 0.9, 0.04); });
O.scrub = () => { // rubber dragged over rock: a low honk that keeps breaking up
  const { r, x, n } = loopBuf(2.2, 855), g = wobble(n, r, 5, 19); for (const [f, q, a] of [[330, 9, 0.07], [512, 11, 0.07], [840, 9, 0.04], [1300, 6, 0.02]]) { const w = biquad(white(n, r), 'bp', f, q, true); mix(x, scale(w, a / rmsOf(w))); } mul(x, g, 0.05); layer(x, r, 1500, 0.6, 0.02, 4, 14, 0.2); return bed(x); };
O.rock_roll = () => { const { r, x } = loopBuf(3, 856); layer(x, r, 170, 0.7, 0.05, 2, 8, 0.1); grains(x, r, 26, [420, 1700], [0.012, 0.04], 2, 0.7, 0.5); grains(x, r, 70, [1400, 3800], [0.004, 0.012], 3, 0.5, 0.6); grains(x, r, 5, [150, 300], [0.05, 0.1], 1, 0.7, 0.6); return bed(x); };
O.wade = () => { const { r, x, n } = loopBuf(3.2, 858); layer(x, r, 1250, 0.45, 0.08, 1.5, 9, 0.25); layer(x, r, 340, 0.6, 0.06, 1, 6, 0.1); for (let i = 0; i < 70; i++) ping(x, Math.floor(r() * n), logRange(r, 380, 1500), range(r, 0.015, 0.04), 0.35 * r() ** 2, true, 1.6); return bed(x); };
put('splash', 2, (v) => { const r = rng(860 + v), x = buf(1.3), a = biquad(white(x.length, r), 'bp', 1500 - 300 * v, 0.45), b = biquad(white(x.length, r), 'bp', 300, 0.7); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = a[i] * Math.min(1, t * 60) * Math.exp(-t * 4.2) + b[i] * 1.3 * Math.min(1, t * 250) * Math.exp(-t * 11); } for (let i = 0; i < 30; i++) ping(x, Math.floor((0.2 + 0.9 * r()) * SR), logRange(r, 700, 2600), 0.025, 0.12 * r(), false, 1.5); return shot(x, 0.9, 0.2); });
O.river = () => { const { r, x, n } = loopBuf(5, 862); layer(x, r, 260, 0.5, 0.05, 0.4, 3, 0.5); layer(x, r, 850, 0.45, 0.07, 0.6, 5, 0.55); for (let i = 0; i < 230; i++) ping(x, Math.floor(r() * n), logRange(r, 360, 1500), range(r, 0.02, 0.06), 0.3 * r() ** 2.5, true, range(r, 1.1, 1.7)); return bed(x, 0.1); };

// ---------- body ----------
put('susp', 3, (v) => { const r = rng(870 + v), x = buf(0.32); ping(x, 8, 92 - 8 * v, 0.1, 0.7, false, 0.6); thwack(x, r, 0, 340 + 60 * v, 1.2, 0.0015, 0.08, 0.9); ping(x, 8, 470 + 70 * v, 0.045, 0.4); ping(x, 8, 905, 0.025, 0.2); if (v) thwack(x, r, 0.07, 620, 1.4, 0.001, 0.04, 0.4); return shot(x, 0.9, 0.04); });
O.susp_stop = () => modal(0.55, 874, [[118, 0.16, 0.6], [263, 0.16, 0.6], [442, 0.14, 0.5], [818, 0.1, 0.4], [1370, 0.06, 0.2]], { thud: 0.6, click: 0.35 }); // bump stop: metal found metal
put('frame_creak', 3, (v) => { // long rails twisting: slow stick-slip through low steel modes
  const r = rng(876 + v), x = buf(1.2); let t = 0.02, gap = 0.045 - 0.008 * v; while (t < 0.98) { const e = Math.sin((t / 1) * Math.PI) ** 0.8, at = Math.round(t * SR), bend = 1 + 0.12 * Math.sin(t * 3 + v); for (const [f, g] of [[168, 0.5], [297, 0.6], [451, 0.55], [702, 0.4], [1090, 0.2]]) ping(x, at, f * bend, 0.045, g * e * range(r, 0.4, 1)); gap *= range(r, 0.9, 1.12); t += clamp(gap, 0.012, 0.06); } return shot(x, 0.8, 0.1); });
O.trim = () => { const { r, x, n } = loopBuf(3, 880); for (let i = 0; i < 60; i++) { const at = Math.floor(r() * n), a = r() ** 1.7; ping(x, at, logRange(r, 620, 1900), range(r, 0.008, 0.025), a * 0.5, true); burst(x, at, 0.008, a * 0.5, 3000, r, true); } layer(x, r, 240, 0.8, 0.02, 3, 12, 0.1); return bed(x); }; // dash, door cards and loose tools
put('strap', 2, (v) => { const r = rng(882 + v), x = buf(0.6), w = biquad(white(x.length, r), 'bp', 950 + 250 * v, 5); let t = 0.01; while (t < 0.45) { const at = Math.round(t * SR), e = Math.sin((t / 0.47) * Math.PI); ping(x, at, (640 + 120 * v) * (1 + 0.3 * t), 0.022, 0.5 * e); ping(x, at, (1330 + 90 * v) * (1 + 0.3 * t), 0.014, 0.3 * e); t += range(r, 0.008, 0.017); } for (let i = 0; i < x.length; i++) x[i] += w[i] * 0.3 * Math.sin(Math.min(1, i / SR / 0.47) * Math.PI); return shot(x, 0.8, 0.05); });
O.strap_snap = () => { const r = rng(884), x = buf(1.1); burst(x, 4, 0.03, 1, 5000, r, false, 0.0001); thwack(x, r, 0, 900, 0.9, 0.0005, 0.07, 1); for (let i = 0; i < 8; i++) thwack(x, r, 0.12 + 0.08 * i + 0.03 * r(), range(r, 360, 700), 1.2, 0.002, 0.07, 0.55 * (1 - i * 0.08)); return shot(x, 0.9, 0.1); };
O.branches = () => { const { r, x } = loopBuf(3, 886); layer(x, r, 2300, 0.5, 0.05, 4, 15, 0.1); layer(x, r, 1100, 0.7, 0.035, 5, 17, 0.1); grains(x, r, 34, [700, 2600], [0.006, 0.02], 2, 0.5, 0.6); grains(x, r, 5, [420, 900], [0.02, 0.045], 1.2, 0.5, 0.4); return bed(x); };
put('twig', 2, (v) => { const r = rng(888 + v), x = buf(0.16); for (let i = 0; i < 3; i++) { const t = i * 0.022 * (1 + r()); thwack(x, r, t, logRange(r, 1100, 2300), 1.3, 0.0004, 0.025, 1 - i * 0.25); } return shot(x, 0.9, 0.03); });
O.tree_crack = () => { const r = rng(890), x = buf(0.9); thwack(x, r, 0, 1250, 0.6, 0.0004, 0.06, 1); ping(x, 6, 230, 0.12, 0.6, false, 0.7); ping(x, 6, 510, 0.07, 0.5); for (let i = 0; i < 16; i++) { const t = 0.04 + 0.6 * r() ** 1.4; thwack(x, r, t, logRange(r, 600, 2200), 1.2, 0.0005, 0.03, 0.6 * r()); } return shot(x, 0.95, 0.1); };
O.tree_fall = () => { const r = rng(891), x = buf(2.5), w = biquad(white(x.length, r), 'bp', 2000, 0.5); let t = 0.02, g = 0.06; while (t < 1.1) { const at = Math.round(t * SR); for (const f of [290, 540, 870]) ping(x, at, f * (1 - 0.25 * t), 0.03, 0.2 * range(r, 0.4, 1)); g *= range(r, 0.85, 1.1); t += Math.max(0.01, g); } for (let i = 0; i < x.length; i++) { const u = i / SR; x[i] += w[i] * (u < 1.25 ? 0.5 * (u / 1.25) ** 2.5 : 0.75 * Math.exp(-(u - 1.25) * 5)); } const at = Math.round(1.25 * SR); ping(x, at, 92, 0.24, 1, false, 0.5); thwack(x, r, 1.25, 430, 0.8, 0.002, 0.2, 0.9); for (let i = 0; i < 10; i++) thwack(x, r, 1.28 + 0.5 * r(), logRange(r, 900, 2200), 1.4, 0.0005, 0.025, 0.35 * r()); return shot(x, 0.95, 0.3); };
// ---------- winch ----------
O.winch_motor = () => { // gear train at 88 Hz steps with a pawl ticking over
  const { r, x, n } = loopBuf(1, 895); for (const [f, g] of [[88, 0.35], [176, 0.5], [352, 0.6], [440, 0.3], [704, 0.4], [1056, 0.22], [1408, 0.12]]) for (let i = 0; i < n; i++) x[i] += g * Math.sin((2 * Math.PI * f * i) / SR + f) * (1 + 0.18 * Math.sin((2 * Math.PI * 22 * i) / SR)); scale(x, 0.1); layer(x, r, 1500, 0.8, 0.018, 10, 30, 0.3); for (let k = 0; k < 11; k++) { const at = Math.round((k / 11) * n); burst(x, at, 0.007, 0.28, 2600, r, true); ping(x, at, 930, 0.018, 0.12, true); } return bed(x); };
O.cable = () => { // wire rope singing: inharmonic partials that beat, with strands shifting
  const { r, x, n } = loopBuf(4, 896); for (const [f, g] of [[212, 0.5], [213.5, 0.45], [347, 0.4], [349, 0.35], [561, 0.35], [564.25, 0.3], [906, 0.18], [1291, 0.1]]) { const w = wobble(n, r, 0.5, 3), ph = r() * 6; for (let i = 0; i < n; i++) x[i] += g * Math.sin((2 * Math.PI * f * i) / SR + ph) * (0.25 + 0.75 * w[i]); } scale(x, 0.1); layer(x, r, 720, 2.5, 0.03, 2, 9, 0); return bed(x); };
put('strand', 2, (v) => { const r = rng(897 + v), x = buf(0.5); for (const [f, d, g] of [[640 + 90 * v, 0.28, 0.5], [1130 + 70 * v, 0.22, 0.45], [1870, 0.14, 0.25]]) { ping(x, 6, f, d, g); ping(x, 6, f * 1.006, d, g * 0.7); } burst(x, 4, 0.006, 0.6, 4000, r); return shot(x, 0.85, 0.08); });
O.cable_snap = () => { const r = rng(900), x = buf(1.6); burst(x, 3, 0.05, 1.2, 6000, r, false, 0.0001); thwack(x, r, 0, 1000, 0.6, 0.0003, 0.09, 1); let p = 0; const w = biquad(white(x.length, r), 'bp', 1500, 0.9); for (let i = 0; i < x.length; i++) { const t = i / SR; p += (2 * Math.PI * (240 + 700 * Math.exp(-t * 6))) / SR; x[i] += 0.5 * (Math.sin(p) + 0.5 * Math.sin(2.76 * p) + 0.3 * Math.sin(5.4 * p)) * Math.exp(-t * 4.5) + w[i] * 0.7 * Math.exp(-(((t - 0.2) / 0.07) ** 2)); } for (const f of [320, 610, 1180]) ping(x, Math.round(0.34 * SR), f, 0.3, 0.4); burst(x, Math.round(0.34 * SR), 0.03, 0.7, 3000, r); return shot(x, 0.95, 0.3); };
O.cable_slack = () => { const r = rng(901), x = buf(0.7); for (let i = 0; i < 6; i++) { const t = 0.01 + i * 0.07 + 0.03 * r(), a = 1 - i * 0.13; thwack(x, r, t, range(r, 420, 800), 1.3, 0.001, 0.045, a); ping(x, Math.round(t * SR), range(r, 800, 1400), 0.06, a * 0.25); } return shot(x, 0.85, 0.06); };
O.shackle = () => { const r = rng(902), x = buf(0.7); for (const [t, g] of [[0.01, 0.6], [0.16, 1], [0.21, 0.4]]) { const at = Math.round(t * SR); for (const [f, d] of [[690, 0.16], [1480, 0.14], [2290, 0.09]]) ping(x, at, f * range(r, 0.96, 1.04), d, g * 0.45); burst(x, at, 0.01, g * 0.6, 3600, r); ping(x, at, 210, 0.05, g * 0.3); } return shot(x, 0.85, 0.08); };

// ---------- the valley ----------
O.pines = () => { // the long sigh of needles: two soft bands breathing out of step
  const { r, x, n } = loopBuf(9, 910); for (const [f, q, g, a, b] of [[520, 0.5, 0.06, 0.1, 0.5], [1450, 0.55, 0.05, 0.1, 0.7], [2700, 0.7, 0.014, 0.2, 1]]) { const w = biquad(white(n, r), 'bp', f, q, true); mix(x, mul(scale(w, g / rmsOf(w)), wobble(n, r, a * 2, b * 1.6), 0.62)); } return bed(x, 0.1); }; // kept even: the slow gusts are added live, so the loop never shows
O.ridge = () => { // open hilltop: low buffeting and a faint hollow whistle that comes and goes
  const { r, x, n } = loopBuf(8, 911), w = biquad(white(n, r), 'bp', 120, 0.6, true); mix(x, mul(scale(w, 0.09 / rmsOf(w)), wobble(n, r, 0.3, 2.4), 0.1)); for (const [f, q, g] of [[430, 14, 0.022], [655, 18, 0.014]]) { const b = biquad(white(n, r), 'bp', f, q, true); mix(x, mul(scale(b, g / rmsOf(b)), wobble(n, r, 0.12, 0.6), 0)); } layer(x, r, 900, 0.5, 0.02, 0.2, 1.4, 0.1); return bed(x, 0.1); };
O.insects = () => { const { r, x, n } = loopBuf(5, 912); for (const [f, g, rate] of [[3350, 0.5, 52], [3900, 0.35, 61]]) { const e = wobble(n, r, 0.2, 0.9); const R = Math.round(rate * 5) / 5; for (let i = 0; i < n; i++) x[i] += g * Math.sin((2 * Math.PI * f * i) / SR) * Math.max(0, Math.sin((2 * Math.PI * R * i) / SR)) ** 2 * Math.max(0, e[i] - 0.35); } scale(x, 0.1); layer(x, r, 3600, 2, 0.004, 0.3, 2, 0.1); return bed(x, 0.05); };
O.loon = () => chirps(3.6, [[0, 0.55, 640, 655, 0.6], [0.6, 0.9, 870, 1010, 1, 0.006, 6], [1.55, 1.2, 1000, 760, 0.8, 0.008, 6]], 0.14); // one long rising wail across water
O.wolf = () => { const x = voice(4.2, 916, (t) => 300 + 190 * clamp(t / 0.7) - 20 * Math.sin(t * 2) - 110 * clamp((t - 2.6) / 1.4), hump(0.5, 2.5, 1.9), [[520, 2, 1], [980, 3, 0.35]], 0.06); return shot(biquad(x, 'lp', 1400), 0.8, 0.5); };
O.woodpecker = () => { const r = rng(917), x = buf(1.1); for (let i = 0, t = 0.01; i < 15; i++) { const at = Math.round(t * SR), g = Math.sin(((i + 1) / 16) * Math.PI); ping(x, at, 940, 0.03, g); ping(x, at, 1620, 0.02, g * 0.6); burst(x, at, 0.005, g * 0.5, 3500, r); t += 0.052 + i * 0.0006; } return shot(x, 0.8, 0.1); };
O.thrush = () => chirps(2.2, [[0, 0.3, 2050, 2050, 0.7], [0.32, 0.16, 2950, 3600, 0.6, 0.05, 32], [0.5, 0.3, 3300, 2500, 0.5, 0.09, 40], [1.1, 0.34, 1720, 1720, 0.7], [1.46, 0.5, 2700, 3200, 0.5, 0.08, 36]], 0.06);

// ---------- instruments: each carries its own long room, so the mixer needs no reverb ----------
/** dry note -> dense decaying echoes, darker as they go */
function room(x: Float32Array, seed: number, sec: number, wet: number, lp: number): Float32Array {
  const r = rng(seed), y = x.slice(); let src = biquad(x.slice(), 'lp', lp); const taps = 46;
  for (let k = 0; k < taps; k++) { if (k === 16 || k === 32) src = biquad(src.slice(), 'lp', lp * (k === 16 ? 0.6 : 0.4)); const t = 0.018 + sec * (k / taps) ** 1.35 + 0.02 * r(); mix(y, src, (r() < 0.5 ? -1 : 1) * wet * Math.exp(-3 * t / sec) * range(r, 0.6, 1), Math.round(t * SR)); }
  return y;
}
O.o_piano = () => { const x = buf(5), r = rng(920); for (let h = 1; h < 9; h++) for (const d of [0.9992, 1.0007]) ping(x, 30, 293.66 * h * d * Math.sqrt(1 + 0.0004 * h * h), 3.2 / h ** 0.75, (0.5 * Math.exp(-h * 0.55)) * (h === 1 ? 1 : 1.25)); burst(x, 20, 0.03, 0.05, 700, r); return shot(room(x, 921, 2.6, 0.2, 1900), 0.8, 1); };
O.o_low = () => { const x = buf(5.5); for (let h = 1; h < 12; h++) for (const d of [0.9994, 1.0006]) ping(x, 30, 110 * h * d * Math.sqrt(1 + 0.0002 * h * h), 4 / h ** 0.7, 0.5 * Math.exp(-h * 0.36)); return shot(room(x, 922, 2.8, 0.18, 1400), 0.8, 1); };
O.o_harm = () => { const x = buf(4.4), g = string(293.66, 2.6, 923, 0.9985, 3600); mix(x, g, 0.25); for (const [f, d, a] of [[587.33, 2.6, 0.6], [1174.7, 1.4, 0.16], [1762, 0.8, 0.07]]) ping(x, 20, f, d, a); return shot(room(x, 924, 2.4, 0.24, 2400), 0.8, 1); };
O.o_bow = () => { // three players barely moving the bow
  const x = buf(8), r = rng(925); for (const d of [0.9968, 1, 1.0029]) { const ph = r() * 6, vib = range(r, 4.4, 5.2); for (let h = 1; h < 8; h++) { const a = h ** -1.5 * (h === 3 ? 1.3 : 1); let p = r() * 6.28; for (let i = 0; i < x.length; i++) { const t = i / SR; p += (2 * Math.PI * 220 * h * d * (1 + 0.0016 * Math.sin(vib * t * 6.28 + ph) * clamp(t - 2))) / SR; x[i] += a * Math.sin(p); } } } const w = biquad(white(x.length, r), 'bp', 900, 0.8); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = (x[i] + w[i] * 0.1) * Math.sin(clamp(t / 2.8) * 1.5708) ** 2 * Math.sin(clamp((8 - t) / 3.2) * 1.5708) ** 2; } return shot(biquad(x, 'lp', 1700), 0.8, 0.1); };
Object.assign(B, O);
export const OFF_NAMES = Object.keys(O);
