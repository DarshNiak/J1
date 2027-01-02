/** Stick patterns, response curves and the keyboard map. */
import type { InputOptions, Seat } from '../contracts';
export type DigAxis = 'swing' | 'boom' | 'dipper' | 'bucket';
/** What a stick does when pushed right (x) or away from the operator (y). In the dig seat the view faces the rear,
 *  so screen right is machine left, which is + swing. */
export interface StickMap { x: [DigAxis, 1 | -1]; y: [DigAxis, 1 | -1]; text: { up: string; down: string; left: string; right: string } }
export function sticks(o: Pick<InputOptions, 'pattern' | 'invertBoom'>): { left: StickMap; right: StickMap } {
  const b = o.invertBoom ? 1 : -1; // normal: push away = boom down
  const boom = o.invertBoom ? ['Boom up', 'Boom down'] : ['Boom down', 'Boom up'];
  return o.pattern === 'excavator' // ISO
    ? { left: { x: ['swing', 1], y: ['dipper', 1], text: { up: 'Reach out', down: 'Pull in', left: 'Swing', right: 'Swing' } }, right: { x: ['bucket', -1], y: ['boom', b], text: { up: boom[0], down: boom[1], left: 'Curl', right: 'Dump' } } }
    : { left: { x: ['swing', 1], y: ['boom', b], text: { up: boom[0], down: boom[1], left: 'Swing', right: 'Swing' } }, right: { x: ['bucket', -1], y: ['dipper', 1], text: { up: 'Reach out', down: 'Pull in', left: 'Curl', right: 'Dump' } } }; // SAE
}
/** Loader lever: pull back (down) raises, push forward lowers, left crowds, right dumps. */
export const FORK_TEXT = { up: 'Lower', down: 'Raise', left: 'Tilt up', right: 'Tilt down' };
export const LOADER_TEXT = { up: 'Lower', down: 'Raise', left: 'Crowd', right: 'Dump' };
/** Round stick to a clean two-axis command: dead centre, a fine middle, full travel at the rim, and no bleed into the other axis. */
export function shape(x: number, y: number, dead = 0.1, o = { x: 0, y: 0 }): { x: number; y: number } {
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  const m = Math.max(Math.abs(x), Math.abs(y)); if (m > 0) { const k = Math.min(1, l) / m; x *= k; y *= k; } // a round gate still gives both functions in full on the diagonal
  const ax = Math.abs(x), ay = Math.abs(y), one = (a: number, other: number) => { const d = dead + 0.16 * other; if (a <= d) return 0; const t = Math.min(1, (a - d) / (0.92 - d)); return 0.35 * t + 0.65 * t * t; };
  const sx = one(ax, ay), sy = one(ay, ax); o.x = x < 0 && sx ? -sx : sx; o.y = y < 0 && sy ? -sy : sy; return o;
}
/** Keyboard map, also the text the key card shows. */
export const KEY_CARD: Record<Seat | 'any', [keys: string, does: string][]> = {
  drive: [['W', 'Forward'], ['S', 'Brake, then reverse'], ['A D', 'Steer'], ['Space', 'Brake'], ['\u2191 \u2193', 'Raise / lower loader'], ['\u2190 \u2192', 'Crowd / dump bucket'], ['1 2 3 4', 'Gear'], ['0', 'Automatic gears'], ['F', 'Four wheel drive'], ['G', 'Diff lock']],
  dig: [['W S', 'Dipper out / in'], ['A D', 'Swing left / right'], ['\u2191 \u2193', 'Boom up / down'], ['\u2190 \u2192', 'Curl / dump bucket'], ['Z X', 'Stabilisers down / up'], ['1 2', 'Left leg down / up'], ['3 4', 'Right leg down / up'], ['- =', 'Engine speed']],
  any: [['Q', 'Swap seat'], ['C', 'Camera'], ['B', 'Parking brake'], ['E', 'Engine'], ['H', 'Horn'], ['L K', 'Lights / beacon'], ['P', 'Pause'], ['M', 'Hide this card']],
};
/** What is pinned on, as far as the controls care. */
export interface Fitted { breaker: boolean; forks: boolean }
/** The key card for a seat and the tools fitted. */
export function keyCard(s: Seat, f: Fitted): [string, string][] {
  const k = KEY_CARD[s].map(([a, b]): [string, string] => [a, b === 'Crowd / dump bucket' && f.forks ? 'Tilt forks up / down' : b === 'Raise / lower loader' && f.forks ? 'Raise / lower forks' : b === 'Curl / dump bucket' && f.breaker ? 'Breaker in / out' : b]);
  return s === 'dig' && f.breaker ? [['Space', 'Hold to hammer'], ...k] : k;
}
/** Tilt steering from a deviceorientation event, for the way the phone is being held. + = left. */
export function tiltSteer(beta: number, gamma: number, angle: number): number {
  const a = ((angle % 360) + 360) % 360, d = a === 90 ? beta : a === 270 ? -beta : a === 180 ? -gamma : gamma, m = Math.max(0, Math.abs(d) - 2.5) / 24;
  return -Math.sign(d) * Math.min(1, m);
}
