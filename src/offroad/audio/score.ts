/**
 * Music for long drives. One short thought on a far-off piano, a bowed note under it, then a minute or two of nothing.
 * Every phrase is written fresh: eight slow bars, a motif, its answer, and an ending that sometimes does not resolve.
 */
import { prebake, soundIfReady } from '../../audio/bank';
import { rng, type Rng } from '../../audio/dsp';
import type { Mixer } from '../../audio/mixer';

export const SCORE_SET = ['o_low', 'o_piano', 'o_harm', 'o_bow'];
const ROOT: Record<string, number> = { o_low: 110, o_piano: 293.66, o_harm: 587.33, o_bow: 220 };
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12), BEAT = 60 / 54;
/** bass, two bowed notes, and the scale the tune walks on */
const DAY = { chords: [[[38, 57, 62], [43, 59, 62], [47, 54, 62], [45, 57, 61]], [[43, 59, 66], [38, 57, 66], [40, 55, 59], [45, 52, 62]], [[47, 54, 62], [43, 55, 62], [38, 54, 57], [38, 57, 62]]], scale: [62, 64, 66, 69, 71, 74, 76, 78, 81] };
const DARK = { chords: [[[38, 57, 65], [46, 53, 62], [41, 57, 60], [48, 52, 60]], [[43, 58, 62], [38, 57, 62], [46, 53, 65], [45, 52, 57]]], scale: [62, 64, 65, 69, 72, 74, 76, 77, 81] };
interface Ev { t: number; inst: string; midi: number; g: number; pan: number }
export class Score {
  private r: Rng = rng(Math.floor(Math.random() * 1e9)); private q: Ev[] = []; private at = 0; private mode: 'menu' | 'drive' | 'off' = 'off'; private rest = 0; private until = 0; private idea: number[] = [];
  get playing(): boolean { return this.q.length > 0; }
  constructor(private m: Mixer) {}
  set(mode: 'menu' | 'drive', t: number): void { if (mode === this.mode) return; this.mode = mode; this.q = []; this.at = 0; this.rest = t; this.until = t + (mode === 'menu' ? 0.6 : 22 + 20 * this.r()); prebake(SCORE_SET); }
  /** hold: hard work going on. view: stopped somewhere worth a look. */
  update(t: number, hold: boolean, view: boolean, dark: boolean): void {
    if (this.mode === 'off') return;
    if (this.at >= this.q.length) {
      if (this.q.length) { const menu = this.mode === 'menu'; this.q = []; this.at = 0; this.rest = t; this.until = t + (menu ? 5 + 4 * this.r() : 65 + 90 * this.r()); }
      if (hold) this.until = Math.max(this.until, t + 12); else if (view && t - this.rest > 24) this.until = Math.min(this.until, t + 1.5);
      if (t < this.until) return; for (const n of SCORE_SET) if (!soundIfReady(n)) { this.until = t + 0.5; return; }
      this.write(t + 0.1, dark);
    }
    while (this.at < this.q.length && this.q[this.at].t < t + 0.25) { const e = this.q[this.at++]; if (e.t > t - 0.3) this.m.play(e.inst, 'music', e.g * (this.mode === 'menu' ? 1.1 : 0.78), e.pan, hz(e.midi) / ROOT[e.inst], 20000, e.inst === 'o_piano' ? 2 : 1, e.t); }
  }
  private write(t0: number, dark: boolean): void {
    const r = this.r, K = dark ? DARK : DAY, ch = K.chords[Math.floor(r() * K.chords.length)], S = K.scale, q = this.q, menu = this.mode === 'menu', lead = r() < 0.7 ? 'o_piano' : 'o_harm', full = menu || r() < 0.65, bars = full ? 8 : 4;
    const put = (beat: number, inst: string, midi: number, g: number, pan: number) => q.push({ t: t0 + beat * BEAT + 0.05 * r(), inst, midi, g: g * (0.88 + 0.24 * r()), pan });
    if (this.idea.length < 2 || r() < 0.6) { this.idea = []; let i = 3 + Math.floor(r() * 3); for (let k = 0; k < 4; k++) { this.idea.push(i); i = Math.max(0, Math.min(S.length - 1, i + [-2, -1, -1, 1, 2, 3][Math.floor(r() * 6)])); } } // an old thought may come back
    const on = [0, 1.5, 2, 3][Math.floor(r() * 2)], beats = [[0, 1, 2, 4.5], [0, 1.5, 3, 4], [1, 2, 3.5, 5], [0, 2, 3, 5]][Math.floor(r() * 4)];
    for (let b = 0; b < bars; b += 2) {
      const c = ch[(b / 2) % 4], at = b * 4, last = b + 2 >= bars;
      if (full || b % 4 === 0) { put(at, 'o_bow', c[1], 0.15, -0.35); put(at + 0.3, 'o_bow', c[2], 0.11, 0.35); }
      put(at, 'o_low', c[0], 0.27, 0); if (r() < 0.45) put(at + 4, 'o_low', c[1] - 12, 0.16, -0.1);
      const shift = [0, -1, 0, -2][(b / 2) % 4];
      if (last) { put(at + on, lead, S[[0, 3, 5][Math.floor(r() * 3)]], 0.26, 0.1); if (r() < 0.5) put(at + 4, 'o_harm', r() < 0.5 ? 81 : 74, 0.1, 0.4); }
      else this.idea.forEach((i, k) => { if (k && r() < 0.18) return; put(at + on + beats[k], lead, S[Math.max(0, Math.min(S.length - 1, i + shift))], (k ? 0.22 : 0.27) * (lead === 'o_harm' ? 0.7 : 1), 0.1 - 0.06 * k); });
      if (full && !last && r() < 0.5) put(at + 6.5, 'o_harm', S[Math.floor(r() * 4) + 5], 0.1, 0.45);
    }
    q.sort((a, b) => a.t - b.t);
    this.until = 0;
  }
}
