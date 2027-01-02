/** Where each touch control sits. Pure maths, so it can be checked on any screen size without a browser. */
import type { Seat } from '../contracts';
export interface Rect { x: number; y: number; w: number; h: number }
export interface Insets { t: number; r: number; b: number; l: number }
export type Spot = 'wheel' | 'steerL' | 'steerR' | 'shuttle' | 'throttle' | 'brake' | 'loader' | 'stickL' | 'stickR' | 'rpm' | 'stabLD' | 'stabLU' | 'stabRD' | 'stabRU' | 'hammer' | 'seat' | 'cam' | 'more' | 'tray';
export type Layout = Partial<Record<Spot, Rect>>;
const PAD = 10, GAP = 8, MIN = 48;

export function layout(W: number, H: number, ins: Insets, size: number, lefty: boolean, seat: Seat, steering: 'wheel' | 'buttons' | 'tilt', hammer = false): Layout {
  const wide = W > H, aw = W - ins.l - ins.r - 2 * PAD, x0 = ins.l + PAD, x1 = W - ins.r - PAD, y0 = H - ins.b - PAD, o: Layout = {};
  const room = wide ? Math.min(seat === 'dig' ? (aw - 58) / 592 : (aw - 68) / 584, (H - ins.b - PAD - 172) / 146) : aw / (seat === 'dig' ? 350 : 334);
  const s = Math.max(0.7, Math.min(size * (Math.min(W, H) > 700 ? 1.3 : Math.min(W, H) > 480 ? 1.15 : 1.02), room));
  const B = Math.max(MIN, 50 * s), put = (k: Spot, x: number, y: number, w: number, h: number) => { o[k] = { x, y, w, h }; };
  const utils = (x: number, y: number) => { put('seat', x, y, B, B); put('cam', x + B + GAP, y, B, B); put('more', x + 2 * (B + GAP), y, B, B); };
  const utilW = 3 * B + 2 * GAP; let top = y0;
  if (seat === 'drive') {
    const D = steering === 'buttons' ? Math.max(140 * s, 2 * MIN + GAP) : 140 * s, P = Math.max(MIN, 56 * s), T = 146 * s;
    if (steering === 'wheel') put('wheel', x0, y0 - D, D, D);
    else if (steering === 'buttons') { const b = (D - GAP) / 2; put('steerL', x0, y0 - D * 0.72, b, D * 0.72); put('steerR', x0 + b + GAP, y0 - D * 0.72, b, D * 0.72); }
    const sh = Math.max(T, 3 * MIN), shx = steering === 'tilt' ? x0 : x0 + D + GAP; put('shuttle', shx, y0 - sh, B, sh);
    put('throttle', x1 - P, y0 - T, P, T); put('brake', x1 - 2 * P - GAP, y0 - T * 0.7, P, T * 0.7);
    const L = Math.max(114, 132 * s); // below this the side labels would slide under the knob
   
    if (wide) { const lx = x1 - 2 * P - 2 * GAP - L - 4; put('loader', lx, y0 - L, L, L); const a = shx + B + GAP; utils(a + Math.max(0, (lx - GAP - a - utilW) / 2), y0 - B); top = y0 - sh; }
    else { const y = y0 - sh - 12; put('loader', x1 - L, y - L, L, L); utils(x0, y - B); top = y - L; }
    if (lefty) for (const k of Object.keys(o) as Spot[]) { const r = o[k]!; r.x = x0 + x1 - r.x - r.w; }
    if (lefty && o.steerL && o.steerR) { const t = o.steerL; o.steerL = o.steerR; o.steerR = t; }
  } else {
    const D = Math.min(146 * s, wide ? 1e3 : (aw - MIN - 2 * GAP) / 2); put('stickL', x0, y0 - D, D, D); put('stickR', x1 - D, y0 - D, D, D);
    if (wide) {
      const c = y0 - 2 * B - GAP, a = x0 + D + GAP, b = x1 - D - GAP - B; put('stabLU', a, c, B, B); put('stabLD', a, y0 - B, B, B); put('stabRU', b, c, B, B); put('stabRD', b, y0 - B, B, B);
      const gw = B + GAP + utilW, gx = (a + B + b - gw) / 2; put('rpm', gx, c, B, 2 * B + GAP); utils(gx + B + GAP, y0 - B); top = y0 - D; if (hammer) { top -= B + GAP; put('hammer', x0, top, 2 * B, B); }
    } else {
      put('rpm', (x0 + x1 - B) / 2, y0 - D, B, D); let y = y0 - D - 12 - B;
      put('stabLD', x0, y, B, B); put('stabLU', x0 + B + 4, y, B, B); put('stabRU', x1 - 2 * B - 4, y, B, B); put('stabRD', x1 - B, y, B, B);
      if (aw < 4 * B + 8 + utilW + 2 * GAP) y -= B + GAP; const up = hammer && y > y0 - D - 12 - B - 1; if (up) { top = y - B - GAP; put('hammer', x0, top, 2 * B + 4, B); } else top = y;
      if (hammer && !up) put('hammer', x0, y, 2 * B + 4, B); utils(hammer && !up ? x1 - utilW : (x0 + x1 - utilW) / 2, y);
    }
  }
  // eight buttons: two rows of four upright, one row sideways where height is short
  const tw = Math.min(aw, wide ? 560 : 344), th = wide ? MIN + 16 : 2 * MIN + 22; 
  // sideways the hammer button is high on the left, so the tray goes beside it, level with it
  const h = wide ? o.hammer : undefined, tx = h ? h.x + h.w + GAP : x0, w = Math.min(tw, x1 - tx); put('tray', h ? tx + (x1 - tx - w) / 2 : (x0 + x1 - tw) / 2, h ? h.y + h.h - th : top - th - GAP, w, th);
  return o;
}
