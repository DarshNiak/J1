/**
 * Diesel excitation: one 4-channel loop of 32 engine cycles, every channel sharing one timeline.
 *   0 exhaust light load, 1 exhaust loaded, 2 combustion knock, 3 valve gear and injector ticks.
 * The fixed pipe/block resonances live in impulse responses, so they stay put while rpm moves the pulses.
 */
import { biquad, burst, ping, range, rng, rmsOf, scale, shot, SR, white } from './dsp';
const PER_FIRING = 740; // samples per firing
export const ENGINE_BASE_RPM = (SR / PER_FIRING) * 30; // two firings a rev in a four-stroke four
const CYCLES = 32;

export function bakeEngine(): Float32Array[] {
  const r = rng(11), n = PER_FIRING * 4 * CYCLES;
  const light = new Float32Array(n), heavy = new Float32Array(n), knock = new Float32Array(n), mech = new Float32Array(n);
  const cyl = [1, 0.74, 1.14, 0.88], late = [0, 7, -5, 3]; // cylinders are never equal: this is the half-order lope
  const hiss = biquad(white(n, r), 'bp', 900, 0.5, true);
  for (let f = 0; f < 4 * CYCLES; f++) {
    const c = f % 4, at = f * PER_FIRING + late[c] + Math.round(range(r, -4, 4)) + 8;
    const a = cyl[c] * range(r, 0.93, 1.07), b = cyl[c] * range(r, 0.88, 1.12);
    for (let i = 0; i < PER_FIRING * 1.9; i++) {
      const j = (at + i) % n, t = i / PER_FIRING;
      // blowdown, then the piston pushing the rest out, then a small suction dip
      const soft = (1 - Math.exp(-t * 30)) * Math.exp(-t * 7) * 1.6 - 0.22 * Math.exp(-(((t - 0.62) / 0.2) ** 2));
      const hard = (1 - Math.exp(-t * 110)) * Math.exp(-t * 9.5) * 1.5 + 0.42 * Math.exp(-(((t - 0.3) / 0.09) ** 2)) - 0.4 * Math.exp(-(((t - 0.68) / 0.16) ** 2));
      light[j] += a * soft; heavy[j] += b * hard;
      heavy[j] += hiss[j] * b * 1.3 * Math.exp(-t * 5) * (1 - Math.exp(-t * 60));
      light[j] += hiss[j] * a * 0.35 * Math.exp(-t * 5);
    }
    // combustion knock lands just before the next blowdown
    const k = (f * PER_FIRING + 520 + Math.round(range(r, -10, 10))) % n, kg = range(r, 0.55, 1.15) * cyl[(c + 1) % 4];
    burst(knock, k, 0.006, kg, 5200, r, true, 0.0002);
    burst(knock, (k + 26) % n, 0.009, kg * 0.5, 2600, r, true);
    ping(knock, k, 620, 0.016, kg * 0.35, true);
    // injector pump tick and two valve closings a firing
    burst(mech, (k + 690) % n, 0.0025, 0.5 * range(r, 0.7, 1.2), 7000, r, true, 0.0001);
    for (const o of [150, 430]) burst(mech, (f * PER_FIRING + o + Math.round(range(r, -14, 14))) % n, 0.005, range(r, 0.3, 0.7), 4200, r, true, 0.0002);
  }
  // a tailpipe radiates the rate of change of flow, which is what puts the bark above the boom
  for (const x of [light, heavy]) { let prev = x[n - 1]; for (let i = 0; i < n; i++) { const v = x[i]; x[i] = v - 0.965 * prev; prev = v; } biquad(x, 'hp', x === heavy ? 150 : 95, 0.7, true); biquad(x, 'lp', 2600, 0.6, true); }
  const rattle = biquad(white(n, r), 'bp', 1500, 0.8, true); // timing gears
  for (let i = 0; i < n; i++) mech[i] += rattle[i] * 0.035 * (1 + Math.sin((2 * Math.PI * i * 22) / (PER_FIRING * 4)));
  for (const [x, g] of [[light, 0.2], [heavy, 0.2], [knock, 0.1], [mech, 0.07]] as const) {
    let m = 0; for (const v of x) m += v; m /= n;
    for (let i = 0; i < n; i++) x[i] -= m;
    scale(x, g / rmsOf(x));
  }
  return [light, heavy, knock, mech];
}
/** Amplitude that gives a decaying mode the peak gain g. */
const mode = (decay: number, g: number) => (g * 13.8) / (decay * SR);
/** Exhaust pipe + silencer, 90 ms. */
export function exhaustIR(): Float32Array {
  const r = rng(5), h = new Float32Array(Math.round(0.09 * SR));
  h[0] = 0.5;
  for (const [f, d, g] of [[82, 0.05, 1.3], [146, 0.045, 1.9], [228, 0.04, 1.9], [345, 0.032, 1.7], [520, 0.024, 1.5], [790, 0.016, 1.1], [1180, 0.01, 0.8]]) ping(h, 0, f, d, mode(d, g));
  for (const [ms, g] of [[6.1, -0.28], [12.4, 0.16], [19.2, -0.09]]) h[Math.round((ms / 1000) * SR)] += g;
  burst(h, 20, 0.05, 0.05, 1600, r);
  return finish(h);
}
/** Cast-iron block and bonnet, 45 ms. */
export function blockIR(): Float32Array {
  const r = rng(6), h = new Float32Array(Math.round(0.045 * SR));
  h[0] = 0.25;
  for (const [f, d, g] of [[310, 0.03, 1], [560, 0.026, 1.4], [930, 0.022, 1.6], [1380, 0.016, 1.4], [1950, 0.012, 1], [2650, 0.008, 0.7], [3600, 0.006, 0.5]]) ping(h, 0, f, d, mode(d, g));
  burst(h, 10, 0.02, 0.05, 3000, r);
  return finish(h);
}
function finish(h: Float32Array): Float32Array {
  const f = Math.round(0.01 * SR);
  for (let i = 0; i < f; i++) h[h.length - 1 - i] *= i / f;
  return h;
}
/** Starter motor: gear whine dragged down by each compression. Loops. */
export function bakeCrank(): Float32Array {
  const r = rng(21), n = Math.round(1.2 * SR), x = new Float32Array(n), comps = 9;
  let p1 = 0;
  const grit = biquad(white(n, r), 'bp', 1700, 0.7, true);
  const raw = new Float32Array(n); let total = 0;
  for (let i = 0; i < n; i++) { raw[i] = 1 - 0.2 * (0.5 - 0.5 * Math.cos((2 * Math.PI * comps * i) / n)) ** 3; total += raw[i]; }
  const k = (2 * Math.PI * Math.round(310 * 1.2)) / total;
  for (let i = 0; i < n; i++) {
    p1 += raw[i] * k;
    const s = 0.5 - 0.5 * Math.cos((2 * Math.PI * comps * i) / n);
    let v = 0; for (let h = 1; h <= 9; h++) v += Math.sin(p1 * h) / h ** 1.1;
    x[i] = v * (0.18 + 0.16 * s) + grit[i] * 0.3 * s;
  }
  for (let c = 0; c < comps; c++) { const at = Math.floor(((c + 0.6) * n) / comps); burst(x, at, 0.07, 0.8, 420, r, true, 0.006); ping(x, at, 92, 0.08, 0.35, true, 0.7); }
  return scale(x, 0.14 / rmsOf(x));
}
export function bakeCatch(): Float32Array {
  const r = rng(22), x = new Float32Array(Math.round(0.9 * SR));
  let t = 0.01, gap = 0.11;
  for (let i = 0; i < 9 && t < 0.8; i++) { const g = range(r, 0.55, 1); const at = Math.round(t * SR); burst(x, at, 0.11, g, 700, r, false, 0.002); ping(x, at, 105, 0.12, g * 0.8, false, 0.6); ping(x, at, 240, 0.06, g * 0.5, false, 0.8); t += gap; gap *= 0.8; }
  return shot(biquad(x, 'peak', 420, 0.8, false, 6), 0.9, 0.1);
}
export function bakeShutdown(): Float32Array {
  const r = rng(23), x = new Float32Array(Math.round(1.1 * SR));
  for (const [t, g] of [[0.02, 0.5], [0.15, 0.7], [0.31, 1], [0.52, 0.6], [0.7, 0.25]]) { const at = Math.round(t * SR); burst(x, at, 0.1, g * 0.8, 320, r, false, 0.006); ping(x, at, 68, 0.16, g * 0.7, false, 0.7); ping(x, at, 205, 0.09, g * 0.35); }
  const sigh = biquad(white(x.length, r), 'bp', 900, 0.6);
  for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] += sigh[i] * 0.12 * Math.min(1, t * 8) * Math.exp(-t * 4); }
  return shot(x, 0.8, 0.15);
}
