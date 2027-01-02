/** Where each touch control of the off-road game sits. Pure maths, checked on many screens without a browser. */
import type { Insets, Rect } from '../../input/layout';
export type { Insets, Rect };
export type Spot = 'wheel' | 'steerL' | 'steerR' | 'shuttle' | 'throttle' | 'brake' | 'low' | 'awd' | 'lock' | 'hand' | 'winch' | 'reelIn' | 'reelOut' | 'action' | 'pause' | 'map' | 'cam';
export type Layout = Partial<Record<Spot, Rect>>;
const PAD = 10, GAP = 8, MIN = 48;

/** `cable` is true while the winch is hooked up: the two reel buttons show only then, in space kept for them. */
export function layout(W: number, H: number, ins: Insets, size: number, lefty: boolean, steering: 'wheel' | 'buttons' | 'tilt', cable = true): Layout {
  const wide = W > H, aw = W - ins.l - ins.r - 2 * PAD, x0 = ins.l + PAD, x1 = W - ins.r - PAD, y0 = H - ins.b - PAD, yt = ins.t + PAD, o: Layout = {};
  const high = y0 - yt, room = Math.min(wide ? Math.min((aw - 64) / 502, (aw - 64 - 5 * MIN) / 252) : Math.min((aw - 24) / 302, (aw - 24 - MIN) / 252), (high - MIN - 2 * GAP) / (wide ? 146 : 290));
  const m = Math.min(W, H), s = Math.max(0.62, Math.min(size * (m > 700 ? 1.3 : m > 480 ? 1.15 : 1.02), room)), B = Math.max(MIN, 50 * s), put = (k: Spot, x: number, y: number, w: number, h: number) => { o[k] = { x, y, w, h }; };
  const D = Math.max(140 * s, steering === 'buttons' ? 2 * MIN + GAP : 0), P = Math.max(MIN, 56 * s), T = Math.max(3 * MIN, 146 * s);
  // one hand steers and picks the direction, the other has the pedals
  if (steering === 'wheel') put('wheel', x0, y0 - D, D, D); else if (steering === 'buttons') { const b = (D - GAP) / 2; put('steerL', x0, y0 - D * 0.72, b, D * 0.72); put('steerR', x0 + b + GAP, y0 - D * 0.72, b, D * 0.72); }
  const sx = steering === 'tilt' ? x0 : x0 + D + GAP; put('shuttle', sx, y0 - T, B, T); put('throttle', x1 - P, y0 - T, P, T); put('brake', x1 - 2 * P - GAP, y0 - T * 0.7, P, T * 0.7);
  // the block in the middle: traction below, winch above
  const four = 4 * B + 3 * GAP, rows = (x: number, ya: number, yb: number, x2: number) => { (['low', 'awd', 'lock', 'hand'] as const).forEach((k, i) => put(k, x + i * (B + GAP), ya, B, B)); (['action', 'winch', 'reelOut', 'reelIn'] as const).forEach((k, i) => put(k, x2 + i * (B + GAP), yb, B, B)); };
  if (wide) { const a = sx + B + GAP, b = x1 - 2 * P - 2 * GAP, x = a + Math.max(0, (b - a - four) / 2); rows(x, y0 - B, y0 - 2 * B - GAP, x); }
  else { const y = y0 - T - 12 - B; rows(x0, y, y - B - GAP, x1 - four); }
  if (lefty) for (const k of Object.keys(o) as Spot[]) { const r = o[k]!; r.x = x0 + x1 - r.x - r.w; }
  if (lefty && o.steerL && o.steerR) { const t = o.steerL; o.steerL = o.steerR; o.steerR = t; } if (lefty) { const t = o.reelIn!; o.reelIn = o.reelOut; o.reelOut = t; }
  const b = Math.min(B, 56); (['pause', 'map', 'cam'] as const).forEach((k, i) => put(k, x1 - b - i * (b + GAP), yt, b, b));
  if (!cable) { delete o.reelIn; delete o.reelOut; } return o;
}
export const KEYS: [keys: string, does: string][] = [['W', 'Forward'], ['S', 'Brake, then reverse'], ['A D', 'Steer'], ['Space', 'Handbrake, hold'], ['B', 'Handbrake on / off'], ['R', 'Low range'], ['F', 'All wheel drive'], ['G', 'Diff lock'], ['T', 'Winch: hook up / let go'], ['Q Z', 'Reel in / pay out'], ['E', 'Load, unload, refuel'], ['M', 'Map'], ['C', 'Camera'], ['H L', 'Horn / lights'], ['I', 'Engine'], ['P', 'Pause'], ['K', 'Hide this card']];
