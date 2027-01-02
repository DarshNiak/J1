/** The valley on its own: wind in the needles, water somewhere, a bird now and then. Chosen by hour, weather and what is near the ears. */
import type { Region } from '../contracts';
import { prebake, release, soundIfReady } from '../../audio/bank';
import { clamp, smooth } from '../../audio/dsp';
import { Loop, Mixer } from '../../audio/mixer';
import type { Land } from './land';

type Weather = Region['weather'];
interface Call { name: string; gain: number; gap: number; lp: number; next: number; lo: number; hi: number; where: 'any' | 'woods' | 'water' }
const BEDS = ['pines', 'ridge', 'insects', 'crickets', 'rain', 'river'] as const;
type Bed = (typeof BEDS)[number];
const CALLS = ['bird0', 'bird1', 'bird2', 'thrush', 'woodpecker', 'crow', 'owl', 'wolf', 'loon', 'thunder', 'drip'];
export class Valley {
  /** 0 day .. 1 night */ night = 0; grey = false; private key = ''; private t = 0; private calls: Call[] = []; private loops = {} as Record<Bed, Loop>; private level = {} as Record<Bed, number>; private roof: Loop; private wet = 0; private last = '';
  constructor(private m: Mixer) { for (const b of BEDS) { this.loops[b] = m.loop(b, 'amb', 0.7, b !== 'river'); this.level[b] = 0; } this.roof = m.loop('rain_roof', 'ambIn', 0.25, true); }
  sky(hour: number, w: Weather): void {
    const k = Math.floor(hour * 2) + w; if (k === this.key) return; this.key = k;
    const night = hour < 5 || hour > 21, dusk = !night && (hour > 18.5 || hour < 6.5), dawn = hour >= 4.5 && hour < 9, rain = w === 'rain', fog = w === 'fog', L = this.level, c: Call[] = [], hush = rain ? 2.6 : fog ? 1.5 : 1;
    this.night = night ? 1 : dusk ? 0.6 : 0; this.grey = rain || fog; this.wet = rain ? 1 : 0;
    L.pines = 0.19 * (fog ? 0.5 : rain ? 1.2 : w === 'cloudy' ? 1.25 : 1) * (night ? 0.75 : 1); L.ridge = 0.3 * (fog ? 0.6 : w === 'clear' ? 1 : 1.25);
    L.insects = !night && !dusk && !rain && !fog && hour > 10 ? 0.016 : 0; L.crickets = (night || dusk) && !rain && hour > 12 ? 0.035 : night && !rain ? 0.025 : 0; L.rain = rain ? 0.22 : 0; L.river = 0.6;
    const add = (name: string, gain: number, gap: number, where: Call['where'] = 'any', lp = 8000, lo = 0.94, hi = 1.06) => c.push({ name, gain, gap: gap * (where === 'any' && name === 'thunder' ? 1 : hush), lp: fog ? lp * 0.6 : lp, next: this.t + 2 + Math.random() * gap, lo, hi, where });
    if (!night) { const n = dawn ? 0.55 : 1; add('thrush', 0.085, 34 * n, 'woods', 6500, 0.86, 1.06); add('bird0', 0.055, 26 * n, 'woods', 6000); add('bird2', 0.05, 41 * n, 'any', 4500); if (!dusk) { add('woodpecker', 0.1, 75, 'woods', 3000, 0.9, 1.1); add('crow', 0.055, 85, 'any', 2600); add('bird1', 0.04, 48, 'woods', 6000, 0.85, 1.1); } }
    if (night || dusk) { add('owl', 0.08, 55, 'woods', 2600); add('loon', 0.1, 80, 'water', 3200, 0.92, 1.04); }
    if (night) add('wolf', 0.085, 190, 'any', 1500, 0.88, 1.08);
    if (rain) { add('thunder', 0.3, 95, 'any', 900, 0.75, 1.05); add('drip', 0.05, 5, 'woods', 5500, 0.7, 1.4); }
    this.calls = c; const want = [...BEDS.filter((b) => L[b] > 0), ...(rain ? ['rain_roof'] : []), ...c.map((x) => x.name)]; release([...BEDS, 'rain_roof', ...CALLS].filter((n) => !want.includes(n))); prebake(want);
  }
  update(dt: number, t: number, land: Land, inCab: boolean, audible: boolean): void {
    this.t += dt; const T = this.t, L = this.level, l = this.loops, on = audible ? 1 : 0, gust = 0.68 + 0.34 * Math.sin(T * 0.13 + 2) * Math.sin(T * 0.051 + 1) + 0.16 * Math.sin(T * 0.43) * Math.sin(T * 0.19);
    l.pines.set(on * L.pines * gust * (0.3 + 0.7 * land.woods), t); l.ridge.set(on * L.ridge * land.open * (1.3 * gust - 0.25) * (1 - 0.5 * land.woods), t, 0.9 + 0.25 * land.open * gust);
    l.insects.set(on * L.insects * (0.4 + 0.6 * (1 - land.open)), t); l.crickets.set(on * L.crickets * (1 - 0.6 * land.open), t); l.rain.set(on * L.rain, t);
    l.river.set(on * L.river * land.river, t, 1, land.riverLp, land.riverPan); this.roof.set(on && inCab ? 0.34 * this.wet : 0, t);
    if (!audible) return;
    for (const c of this.calls) if (T >= c.next) {
      const here = c.where === 'any' ? 1 : c.where === 'woods' ? smooth(0.1, 0.5, land.woods) : smooth(0.02, 0.2, land.river);
      if (here < 0.15 || c.name === this.last || !soundIfReady(c.name)) { c.next = T + 3 + 4 * Math.random(); if (c.name === this.last) this.last = ''; continue; }
      this.last = c.name; c.next = T + c.gap * (0.5 + 1.1 * Math.random()); const far = Math.random();
      this.m.play(c.name, 'amb', c.gain * (1 - 0.55 * far) * here ** 0.5, clamp(Math.random() * 1.7 - 0.85, -0.85, 0.85), c.lo + (c.hi - c.lo) * Math.random(), c.lp * (1 - 0.5 * far), 0);
    }
  }
}
