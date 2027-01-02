/**
 * Generative score on a lookahead step sequencer.
 * Menu: an easy country shuffle with fingerpicked guitar, bass, brushes and a reed tune that is re-written every pass.
 * Job: a few sparse electric-piano notes over a pad, eight bars at a time, then a long silence. It must never nag.
 */
import type { SiteDef } from '../contracts';
import { MUSIC_ROOT, prebake, soundIfReady } from './bank';
import { rng, type Rng } from './dsp';
import type { Mixer } from './mixer';

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const CH: Record<string, number[]> = { G: [43, 50, 55, 59, 62], C: [48, 52, 55, 60, 64], D: [50, 57, 62, 66, 69], Em: [40, 47, 55, 59, 64], Am: [45, 52, 57, 60, 64], Bm: [47, 54, 59, 62, 66] };
const SECTIONS = { A: ['G', 'G', 'C', 'G', 'Em', 'C', 'D', 'G'], B: ['C', 'G', 'Am', 'Em', 'C', 'G', 'D', 'D'] };
const FORM: ('A' | 'B')[] = ['A', 'A', 'B', 'A'];
const PENTA = [62, 64, 67, 69, 71, 74, 76, 79]; // G major pentatonic
const MENU_SET = ['m_gtr_lo', 'm_gtr_hi', 'm_bass', 'm_reed', 'm_brush', 'm_shaker', 'm_kick', 'm_pad'];
const JOB_SET = ['m_ep', 'm_pad'];
export class Music {
  private mode: 'off' | 'menu' | 'job' = 'off'; private step = 0; private next = 0; private r: Rng = rng(1); private tune: number[] = []; private minor = false; private seed = 1;
  constructor(private m: Mixer) {}
  set(mode: 'menu' | 'job', site: SiteDef | undefined, t: number): void {
    if (mode === this.mode && mode === 'menu') return;
    this.mode = mode; this.step = 0; this.seed = (site?.seed ?? 7) + 1; this.r = rng(this.seed); this.tune = [];
    this.minor = !!site && (site.hour < 6 || site.hour > 19 || site.weather === 'rain' || site.weather === 'fog');
    this.next = t + (mode === 'menu' ? 0.4 : 9); // let a job open on its own sounds
    prebake(mode === 'menu' ? MENU_SET : JOB_SET);
  }
  private note(inst: string, midi: number, g: number, pan: number, when: number, prio = 1): void { const root = MUSIC_ROOT[inst]; this.m.play(inst, 'music', g * 0.8 * (0.9 + 0.2 * this.r()), pan, root ? hz(midi) / root : 1, 20000, prio, when); }
  update(t: number): void {
    if (this.mode === 'off') return;
    for (const n of this.mode === 'menu' ? MENU_SET : JOB_SET) if (!soundIfReady(n)) { this.next = Math.max(this.next, t + 0.3); return; }
    if (this.next < t - 0.4) this.next = t + 0.05; // tab was asleep: drop what was missed
    while (this.next < t + 0.22) this.mode === 'menu' ? this.menuStep() : this.jobStep();
  }
  /** melody for one 8-bar section: call, answer, call, cadence; eighth-note grid, 0 = rest */
  private writeTune(): void {
    const r = this.r, out: number[] = []; let i = 2 + Math.floor(r() * 3);
    const motif: [number, number][] = []; for (let s = 0; s < 16;) { const d = [1, 2, 2, 3, 4][Math.floor(r() * 5)]; motif.push([s, r() < 0.2 ? 0 : Math.floor(r() * 3) - 1 || 1]); s += d; }
    for (let p = 0; p < 4; p++) {
      const bar = new Array(16).fill(0);
      for (const [s, mv] of motif) { if (s > 11 || (p === 3 && s > 7)) continue; i = Math.max(0, Math.min(PENTA.length - 1, i + (p % 2 ? -mv : mv) + (r() < 0.15 ? 1 : 0))); bar[s] = PENTA[i]; }
      if (p === 1) bar[12] = PENTA[Math.max(1, i - 1)]; if (p === 3) bar[8] = 67;
      out.push(...bar);
    }
    this.tune = out;
  }
  private menuStep(): void { // eighths at 96 bpm with a light shuffle
    const e = 60 / 96 / 2, s = this.step % 8, bar = Math.floor(this.step / 8), sec = Math.floor(bar / 8), part = FORM[sec % 4], pass = Math.floor(sec / 4);
    const t = this.next, ch = CH[SECTIONS[part][bar % 8]], r = this.r;
    if (this.step % 64 === 0) this.writeTune();
    // thumb and fingers
    const pick = [0, 3, 1, 4, 0, 3, 2, 4][s];
    if (pick < 2) this.note('m_gtr_lo', ch[pick], 0.34, -0.25, t); else if (!(s === 5 && r() < 0.3)) this.note('m_gtr_hi', ch[pick], 0.2, 0.22, t + 0.006);
    const full = sec > 0; // the first time round is guitar on its own
    if (full && s === 0) this.note('m_bass', ch[0] - (ch[0] > 45 ? 12 : 0), 0.36, 0, t, 2);
    if (full && s === 4) this.note('m_bass', ch[1] - 12, 0.28, 0, t, 2);
    if (full && (s === 2 || s === 6)) this.note('m_brush', 0, 0.12, 0.1, t);
    if (full && s % 2 === 1) this.note('m_shaker', 0, 0.045, 0.35, t);
    if (full && (s === 0 || (s === 5 && r() < 0.5))) this.note('m_kick', 0, 0.2, 0, t);
    if (part === 'B' && s === 0) this.note('m_pad', ch[2] + 12, 0.06, 0, t);
    const n = this.tune[this.step % 64]; // reed on the B part and alternate A parts, guitar answers on the others
    if (n && full) { if (part === 'B' || (sec + pass) % 2 === 1) this.note('m_reed', n, 0.095, 0.08, t, 2); else this.note('m_gtr_hi', n, 0.2, 0.3, t, 2); }
    this.next += s % 2 === 0 ? e * 1.16 : e * 0.84; this.step++;
  }
  private jobStep(): void { // quarters at 66 bpm
    const q = 60 / 66, r = this.r, t = this.next, beat = this.step % 32, prog = this.minor ? [[52, 59, 67], [48, 55, 64], [45, 57, 64], [47, 54, 62]] : [[55, 62, 71], [48, 64, 67], [52, 59, 67], [50, 62, 69]], c = prog[Math.floor(beat / 8)];
    if (beat % 8 === 0) { this.note('m_pad', c[0] + 12, 0.13, -0.2, t); this.note('m_pad', c[1], 0.1, 0.2, t); this.note('m_ep', c[1], 0.15, 0, t + 0.02); }
    else if (r() < 0.42) this.note('m_ep', r() < 0.5 ? c[2] : PENTA[Math.floor(r() * 6)], 0.08 + 0.07 * r(), (r() - 0.5) * 0.7, t + (r() < 0.25 ? q / 2 : 0));
    this.step++; this.next += q;
    if (this.step % 32 === 0) this.next += 35 + 40 * r(); // then leave them to the diesel
  }
  /** small cadence when a job ends */
  sting(stars: number, t: number): void {
    const k = stars > 0 ? [[55, 59, 62], [57, 60, 64, 66], [55, 62, 67, 71]] : [[52, 55, 59], [48, 52, 57]];
    k.forEach((ch, i) => ch.forEach((n, j) => this.note(j ? 'm_gtr_hi' : 'm_gtr_lo', n, 0.34, (j - 1) * 0.2, t + 0.35 + i * 0.34 + j * 0.028, 3)));
    if (stars > 2) [74, 79, 83].forEach((n, i) => this.note('m_gtr_hi', n, 0.26, 0.2, t + 1.5 + i * 0.13, 3));
  }
}
