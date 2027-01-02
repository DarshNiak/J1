import { SOILS, type Soil } from '../contracts';
/** Bulking: 1 m3 in the bank becomes SWELL m3 once dug. One factor for all soils keeps mixing volume-exact. */
export const SWELL = 1.25;
export interface SoilParams {
  rho: number;      // bank density kg/m3
  c: number;        // cohesion undisturbed, Pa
  cl: number;       // cohesion loose, Pa
  phi: number;      // internal friction, rad
  delta: number;    // soil-steel friction, rad
  q: number;        // bearing capacity undisturbed, Pa
  ql: number;       // bearing capacity loose, Pa
  repose: number;   // max slope (tan) of loose material
  stand: number;    // max height difference between neighbouring cells of undisturbed bank, m
  mu: number;       // tyre grip, peak
  rr: number;       // rolling resistance coefficient
  hard: boolean;    // metal scrapes on it
  sticky: number;   // 0..1, how slowly it leaves a bucket
}
const d = Math.PI / 180;
const S = (rho: number, c: number, cl: number, phi: number, q: number, ql: number, repose: number, stand: number, mu: number, rr: number, hard: boolean, sticky: number): SoilParams =>
  ({ rho, c, cl, phi: phi * d, delta: phi * d * 0.65, q, ql, repose: Math.tan(repose * d), stand, mu, rr, hard, sticky });
export const SOIL: Record<Soil, SoilParams> = {
  topsoil: S(1550, 11e3, 900, 30, 260e3, 55e3, 37, 1.8, 0.66, 0.045, false, 0.3),
  clay: S(1850, 27e3, 2500, 24, 340e3, 70e3, 41, 4.0, 0.6, 0.05, false, 0.75),
  sand: S(1700, 1.2e3, 200, 34, 280e3, 90e3, 33, 0.14, 0.5, 0.08, false, 0.05),
  gravel: S(1950, 3e3, 300, 39, 450e3, 150e3, 37, 0.2, 0.62, 0.035, false, 0.02),
  rock: S(2400, 4e6, 600, 42, 2e7, 400e3, 41, 99, 0.75, 0.02, true, 0),
  asphalt: S(2300, 130e3, 500, 40, 2.5e6, 300e3, 40, 99, 0.92, 0.014, true, 0),
  concrete: S(2400, 5e6, 500, 42, 2e7, 400e3, 41, 99, 0.86, 0.014, true, 0),
  mud: S(1650, 2.5e3, 1200, 8, 45e3, 30e3, 14, 0.3, 0.32, 0.16, false, 0.85),
};
export const SP: SoilParams[] = SOILS.map((s) => SOIL[s]);
export const SI = Object.fromEntries(SOILS.map((s, i) => [s, i])) as Record<Soil, number>;

/**
 * Fundamental earthmoving equation (Reece / McKyes, passive wedge at the Rankine angle).
 * Writes N-factors for a blade whose face makes angle `rake` with the soil surface.
 */
export const NF = { g: 0, c: 0 };
export function feeFactors(p: SoilParams, rake: number): void {
  const r = Math.min(1.25, Math.max(0.3, rake)), b = Math.PI / 4 - p.phi / 2;
  const cot = (x: number) => 1 / Math.tan(x);
  const den = Math.max(0.25, Math.cos(r + p.delta) + Math.sin(r + p.delta) * cot(b + p.phi));
  NF.g = (cot(r) + cot(b)) / (2 * den);
  NF.c = (1 + cot(b) * cot(b + p.phi)) / den;
}
