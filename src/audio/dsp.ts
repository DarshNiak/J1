/** Small offline DSP kit used to bake every sample buffer. Loops are periodic by construction, so they never click. */
export const SR = 32000;
export type Rng = () => number;
export function rng(seed: number): Rng {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const buf = (sec: number) => new Float32Array(Math.round(sec * SR));
export function white(n: number, r: Rng): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = r() * 2 - 1;
  return x;
}
export type Filt = 'lp' | 'hp' | 'bp' | 'peak';
/** RBJ biquad, in place. loop = run the state once round first so the result is periodic. */
export function biquad(x: Float32Array, type: Filt, f: number, q = 0.707, loop = false, db = 0): Float32Array {
  const w = (2 * Math.PI * Math.min(f, SR * 0.47)) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (db / 40);
  let b0: number, b1: number, b2: number, a0 = 1 + al, a2 = 1 - al;
  const a1 = -2 * c;
  if (type === 'lp') { b0 = b2 = (1 - c) / 2; b1 = 1 - c; }
  else if (type === 'hp') { b0 = b2 = (1 + c) / 2; b1 = -(1 + c); }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; }
  else { b0 = 1 + al * A; b1 = a1; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
  const B0 = b0 / a0, B1 = b1 / a0, B2 = b2 / a0, A1 = a1 / a0, A2 = a2 / a0;
  let s1 = 0, s2 = 0;
  for (let pass = loop ? 0 : 1; pass < 2; pass++)
    for (let i = 0; i < x.length; i++) {
      const v = x[i], y = B0 * v + s1;
      s1 = B1 * v - A1 * y + s2; s2 = B2 * v - A2 * y;
      if (pass) x[i] = y;
    }
  return x;
}
/** Add a damped sine starting at sample `at`; wraps round the buffer when `loop`. decay = time to -60 dB. glide = end/start frequency ratio. */
export function ping(out: Float32Array, at: number, f: number, decay: number, amp: number, loop = false, glide = 1): void {
  const n = out.length, len = Math.min(Math.round(decay * SR), loop ? n : n - at);
  if (len <= 0 || f > SR * 0.47) return;
  const k = Math.exp(-6.9 / (decay * SR));
  let e = amp, ph = 0, w = (2 * Math.PI * f) / SR;
  const g = glide === 1 ? 1 : glide ** (1 / len);
  for (let i = 0, j = at; i < len; i++, j++) {
    if (j >= n) j -= n;
    out[j] += e * (i < 8 ? i / 8 : 1) * Math.sin(ph);
    ph += w; w *= g; e *= k;
  }
}
/** Add a decaying noise burst through a one-pole lowpass at `lp` Hz. */
export function burst(out: Float32Array, at: number, decay: number, amp: number, lp: number, r: Rng, loop = false, attack = 0.0005): void {
  const n = out.length, len = Math.min(Math.round((decay + attack) * SR), loop ? n : n - at);
  const k = Math.exp(-6.9 / (decay * SR)), c = 1 - Math.exp((-2 * Math.PI * lp) / SR), at0 = Math.max(1, attack * SR);
  let e = amp, y = 0;
  for (let i = 0, j = at; i < len; i++, j++) {
    if (j >= n) j -= n;
    y += c * (r() * 2 - 1 - y);
    if (i < at0) out[j] += amp * (i / at0) * y; else { out[j] += e * y; e *= k; }
  }
}
export function mix(out: Float32Array, x: Float32Array, g = 1, at = 0): Float32Array {
  const n = Math.min(x.length, out.length - at);
  for (let i = 0; i < n; i++) out[at + i] += x[i] * g;
  return out;
}
export const rmsOf = (x: Float32Array) => { let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / x.length); };
export const peakOf = (x: Float32Array) => { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); return p; };
export function scale(x: Float32Array, g: number): Float32Array { for (let i = 0; i < x.length; i++) x[i] *= g; return x; }
/** One-shots: unit peak, faded tail so the end never clicks. */
export function shot(x: Float32Array, peak = 0.9, fade = 0.02): Float32Array {
  let m = 0; for (const v of x) m += v; m /= x.length;
  const f = Math.min(x.length, Math.round(fade * SR));
  for (let i = 0; i < x.length; i++) x[i] = (x[i] - m * Math.min(1, i / 64)) * Math.min(1, i / 12, (x.length - 1 - i) / f);
  return scale(x, peak / (peakOf(x) || 1));
}
/** Loops: fixed RMS, soft-limited so crest factor stays usable. */
export function bed(x: Float32Array, rms = 0.12, lim = 0.9): Float32Array {
  let m = 0; for (const v of x) m += v; m /= x.length;
  for (let i = 0; i < x.length; i++) x[i] -= m;
  scale(x, rms / (rmsOf(x) || 1));
  for (let i = 0; i < x.length; i++) x[i] = lim * Math.tanh(x[i] / lim);
  return scale(x, rms / (rmsOf(x) || 1));
}
/** Periodic slow modulation: integer harmonics of the loop, random phase, in 0..1. Worked out at control rate, then interpolated. */
export function wobble(n: number, r: Rng, lo: number, hi: number): Float32Array {
  const sec = n / SR, a = Math.max(1, Math.round(lo * sec)), b = Math.max(a, Math.round(hi * sec)), m = b * 12, c = new Float32Array(m);
  for (let h = a; h <= b; h++) {
    const p = r() * 6.283, g = 1 / Math.sqrt(h - a + 1), w = (2 * Math.PI * h) / m;
    for (let i = 0; i < m; i++) c[i] += g * Math.sin(w * i + p);
  }
  let mn = 1e9, mx = -1e9; for (const v of c) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
  const out = new Float32Array(n), k = m / n, d = 1 / (mx - mn || 1);
  for (let i = 0; i < n; i++) { const q = i * k, j = q | 0, f = q - j; out[i] = (c[j] * (1 - f) + c[j + 1 === m ? 0 : j + 1] * f - mn) * d; }
  return out;
}
export function mul(x: Float32Array, m: Float32Array, floor = 0): Float32Array {
  for (let i = 0; i < x.length; i++) x[i] *= floor + (1 - floor) * m[i];
  return x;
}
export const range = (r: Rng, a: number, b: number) => a + (b - a) * r();
export const logRange = (r: Rng, a: number, b: number) => a * (b / a) ** r();
