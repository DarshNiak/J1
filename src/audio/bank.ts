/** Finished AudioBuffers by name. A worker does the synthesis; anything needed before it answers is baked on the spot. */
import type { PropKind, Soil } from '../contracts';
import { B, bakeSound } from './recipes';
import Baker from './bake.worker?worker&inline';

export const DIG_LOOP: Record<Soil, string> = { topsoil: 'dig_topsoil', clay: 'dig_clay', sand: 'dig_sand', gravel: 'dig_gravel', rock: 'dig_rock', asphalt: 'dig_asphalt', concrete: 'dig_rock', mud: 'dig_clay' };
export const POUR_LOOP: Record<Soil, string> = { topsoil: 'pour_soft', clay: 'pour_soft', sand: 'pour_grain', gravel: 'pour_grain', rock: 'pour_rock', asphalt: 'pour_rock', concrete: 'pour_rock', mud: 'pour_soft' };
export const HIT: Record<PropKind, string> = {
  truck: 'hit_sheet', cone: 'hit_plastic', barrier: 'hit_plastic', pipe: 'hit_pipe', pallet: 'hit_wood', boulder: 'hit_stone', barrel: 'hit_sheet', log: 'hit_wood',
  trench_box: 'hit_steel', concrete_block: 'hit_concrete', house: 'hit_brick', shed: 'hit_wood', tree: 'hit_wood', fence: 'hit_wood', portaloo: 'hit_plastic', sign: 'hit_thin',
  lamp: 'hit_thin', hydrant: 'hit_steel', car: 'hit_sheet', buried_pipe: 'hit_pipe', buried_cable: 'hit_plastic', bricks: 'hit_brick', container: 'hit_sheet', wall: 'hit_brick',
};
export const MUSIC_ROOT: Record<string, number> = { m_gtr_lo: 110, m_gtr_hi: 246.94, m_bass: 73.42, m_ep: 293.66, m_pad: 220, m_reed: 440 };
export const SOUND_NAMES = Object.keys(B);
/** Only wanted once the tool is on the machine. */
export const TOOL_SETS = {
  breaker: SOUND_NAMES.filter((n) => /^(blow_|crack)/.test(n)),
  forks: SOUND_NAMES.filter((n) => /^(tine_|timber_|fork_|setdown_|rack_)/.test(n)),
};
/** Place sounds: kept for the current site only. */
export const PLACE_SET = SOUND_NAMES.filter((n) => /^(wind|leaves|crickets|traffic|surf|rain|rain_roof|quarry_hum|bird\d|gull|crow|rooster|cow|dog|owl|bell|passby|thunder|far_clank|breaker|drip)$/.test(n));
/** Soil textures: those of the soils on this site; any other is baked when it first speaks, a few hundredths of a second late. */
export const SOIL_SET = [...new Set([...Object.values(DIG_LOOP), ...Object.values(POUR_LOOP)])];
const RARE = ['water', 'buzz', 'crank'];
/** Wanted on every site, in the order they are likely to be heard. */
export const CORE_SET = SOUND_NAMES.filter((n) => !PLACE_SET.includes(n) && !SOIL_SET.includes(n) && !RARE.includes(n) && !TOOL_SETS.breaker.includes(n) && !TOOL_SETS.forks.includes(n)).sort((a, c) => +c.startsWith('ui_') - +a.startsWith('ui_'));
const VARIANTS: Record<string, number> = {};
let makeWorker = (): Worker => new Baker();
/** Another mode brings its own recipes: they are already in B on this side, and its worker knows them too. `families` are the numbered variants. */
export function extendBank(maker: () => Worker, families: Record<string, number>): void { makeWorker = maker; Object.assign(VARIANTS, families); }
for (const k of SOUND_NAMES) { const m = /^(hit_\w+?|glass|clod|bed_boom|blow_\w+?|crack|timber_creak|setdown_wood|rack_clank)(\d)$/.exec(k); if (m) VARIANTS[m[1]] = Math.max(VARIANTS[m[1]] ?? 0, +m[2] + 1); }

const done = new Map<string, AudioBuffer>();
const asked = new Set<string>(), queue: string[] = [];
let worker: Worker | null | undefined, timer = 0;
export const bakeTimes: Record<string, number> = {};
function keep(name: string, rate: number, ch: Float32Array[]): AudioBuffer {
  const b = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: rate });
  ch.forEach((x, i) => b.copyToChannel(x as Float32Array<ArrayBuffer>, i));
  done.set(name, b);
  return b;
}
function bake(name: string): AudioBuffer {
  const t0 = performance.now(), d = bakeSound(name), b = keep(name, d.rate, d.ch);
  bakeTimes[name] = performance.now() - t0;
  return b;
}
/** Buffer now, whatever it takes. Keep for short sounds. */
export const sound = (name: string): AudioBuffer => done.get(name) ?? bake(name);
/** Buffer if it is ready; otherwise it is ordered and null comes back. */
export function soundIfReady(name: string): AudioBuffer | null {
  const b = done.get(name); if (b) return b;
  if (!asked.has(name)) prebake([name]);
  return null;
}
export const variantOf = (base: string): string => (VARIANTS[base] ? base + Math.floor(Math.random() * VARIANTS[base]) : base);
export function prebake(names: string[]): void {
  if (typeof window === 'undefined') return;
  if (worker === undefined) {
    try {
      const w = (worker = makeWorker());
      w.onmessage = (e: MessageEvent<{ name: string; rate: number; ch: Float32Array[] }>) => { if (asked.has(e.data.name) && !done.has(e.data.name)) keep(e.data.name, e.data.rate, e.data.ch); };
      w.onerror = () => { if (worker !== w) return; worker = null; w.terminate(); for (const n of asked) if (!done.has(n)) queue.push(n); kick(); }; // no workers here: slices on the main thread
    } catch { worker = null; }
  }
  for (const n of names) if (!done.has(n) && !asked.has(n)) { asked.add(n); if (worker) worker.postMessage(n); else queue.push(n); }
  kick();
}
function kick(): void { if (!timer && queue.length) timer = setTimeout(slice, 20) as unknown as number; }
function slice(): void { timer = 0; let q = queue.shift(); while (q && (done.has(q) || !asked.has(q))) q = queue.shift(); if (q) bake(q); kick(); }
/** Forget buffers that are no longer wanted; they are baked again if they ever are. */
export function release(names: string[]): void { for (const n of names) { done.delete(n); asked.delete(n); } }
