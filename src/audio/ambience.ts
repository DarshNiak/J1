/** The place itself: beds that loop and calls that happen now and then, chosen by biome, hour and weather. */
import type { SiteDef } from '../contracts';
import { DIG_LOOP, PLACE_SET, POUR_LOOP, prebake, release, SOIL_SET, soundIfReady } from './bank';
import { clamp } from './dsp';
import { Loop, Mixer } from './mixer';

interface Call { name: string; gain: number; gap: number; lp: number; next: number; lo: number; hi: number }
const BEDS = ['wind', 'leaves', 'crickets', 'traffic', 'surf', 'rain', 'quarry_hum'] as const;
type Bed = (typeof BEDS)[number];
export class Ambience {
  private loops = {} as Record<Bed, Loop>; private roof: Loop;
  private level = {} as Record<Bed, number>; private calls: Call[] = []; private t = 0; private wet = 0;
  constructor(private m: Mixer) { for (const b of BEDS) { this.loops[b] = m.loop(b, 'amb', 0.8); this.level[b] = 0; } this.roof = m.loop('rain_roof', 'ambIn', 0.3); }
  set(site?: SiteDef): void {
    const biome = site?.biome ?? 'village', hr = site?.hour ?? 8, w = site?.weather ?? 'clear', L = this.level;
    const night = hr < 5.5 || hr > 20.5, dawn = hr >= 5 && hr < 9, rain = w === 'rain', fog = w === 'fog', open = biome === 'quarry' || biome === 'coast' || biome === 'farm';
    L.wind = (open ? 0.15 : 0.09) * (fog ? 0.45 : rain ? 1.3 : w === 'cloudy' ? 1.25 : 1);
    L.leaves = biome === 'quarry' || biome === 'highway' ? 0.01 : fog ? 0.015 : 0.045;
    L.crickets = night && !rain && biome !== 'highway' && biome !== 'quarry' ? 0.07 : 0;
    L.traffic = { village: 0.02, farm: 0.012, suburb: 0.07, quarry: 0, highway: 0.26, coast: 0.02 }[biome] * (night ? 0.55 : 1);
    L.surf = biome === 'coast' ? 0.26 : 0; L.rain = rain ? 0.24 : 0; L.quarry_hum = biome === 'quarry' ? (night ? 0.06 : 0.13) : 0;
    this.wet = rain ? 1 : 0;
    const c: Call[] = [], quiet = rain ? 0.35 : fog ? 0.7 : 1;
    const add = (name: string, gain: number, gap: number, lp = 9000, lo = 0.94, hi = 1.06) => c.push({ name, gain, gap: gap / (name.startsWith('bird') || name === 'gull' ? quiet : 1), lp: fog ? lp * 0.5 : lp, next: this.t + 1 + Math.random() * gap, lo, hi });
    if (!night && biome !== 'highway') { const n = (biome === 'quarry' ? 3 : 1) * (dawn ? 0.6 : 1); add('bird0', 0.1, 13 * n); add('bird1', 0.085, 17 * n, 9000, 0.85, 1.15); if (biome !== 'quarry') { add('bird2', 0.1, 19 * n, 5000); add('bird3', 0.07, 31 * n); } }
    if (night && biome !== 'highway') add('owl', 0.09, 38, 3000);
    if (biome === 'farm') { add('cow', 0.15, 48, 1500, 0.85, 1.12); add('crow', 0.07, 40, 3000); if (dawn) add('rooster', 0.11, 30, 3500); }
    if (biome === 'village') { add('dog', 0.06, 60, 1800, 0.85, 1.2); if (!night) add('bell', 0.085, 110, 2500, 1, 1); if (dawn) add('rooster', 0.07, 50, 2600); }
    if (biome === 'suburb') { add('dog', 0.085, 42, 2200, 0.8, 1.25); add('passby', 0.1, 35, 1500, 0.9, 1.1); }
    if (biome === 'highway') { add('passby', 0.3, night ? 13 : 6.5, 5000, 0.85, 1.2); add('passby', 0.24, night ? 21 : 9, 2500, 0.7, 0.9); add('crow', 0.05, 90, 3000); }
    if (biome === 'coast') { add('gull', 0.12, 15, 6000, 0.9, 1.1); add('gull', 0.06, 24, 2500, 0.85, 1); }
    if (biome === 'quarry') { add('far_clank', 0.11, 21, 1600, 0.8, 1.15); if (!night) add('breaker', 0.1, 44, 1300); add('crow', 0.07, 50, 2500); }
    if (rain) { add('thunder', 0.3, 75, 900, 0.8, 1.1); add('drip', 0.06, 3.5, 6000, 0.7, 1.4); }
    this.calls = c;
const want: string[] = [...BEDS.filter((b) => L[b] > 0), ...(rain ? ['rain_roof'] : []), ...c.map((x) => x.name)];
    if (site) { // and the soils the machine will meet here
      const soils = new Set(site.layers.map((l) => l.soil)); for (const g of site.ground) if ('soil' in g) soils.add(g.soil);
      for (const s of soils) want.push(DIG_LOOP[s], POUR_LOOP[s]);
    }
    release([...PLACE_SET, ...SOIL_SET].filter((n) => !want.includes(n))); prebake([...new Set(want)]);
  }
  update(dt: number, t: number, inCab: boolean, audible: boolean): void {
    this.t += dt;
    for (const b of BEDS) { const gust = b === 'wind' ? 0.8 + 0.35 * Math.sin(this.t * 0.11) * Math.sin(this.t * 0.047 + 1) : 1; this.loops[b].set(audible && this.level[b] > 0 ? this.level[b] * gust : 0, t); }
    this.roof.set(audible && this.wet && inCab ? 0.34 * this.wet : 0, t, 1, 6000);
    if (!audible) return;
    for (const c of this.calls) if (this.t >= c.next) {
      c.next = this.t + c.gap * (0.45 + 1.1 * Math.random());
      if (!soundIfReady(c.name)) { c.next = this.t + 1; continue; }
      this.m.play(c.name, 'amb', c.gain * (0.6 + 0.4 * Math.random()), clamp(Math.random() * 1.7 - 0.85, -0.85, 0.85), c.lo + (c.hi - c.lo) * Math.random(), c.lp, 0);
    }
  }
}
