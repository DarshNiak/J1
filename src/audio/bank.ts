/** Finished AudioBuffers by name. A worker does the synthesis; anything needed before it answers is baked on the spot. */
import type { PropKind, Soil } from '../contracts';
import { SR } from './dsp';
import { B } from './recipes';
import Baker from './bake.worker?worker&inline';

export const DIG_LOOP: Record<Soil, string> = { topsoil: 'dig_topsoil', clay: 'dig_clay', sand: 'dig_sand', gravel: 'dig_gravel', rock: 'dig_rock', asphalt: 'dig_asphalt', concrete: 'dig_rock' };
export const POUR_LOOP: Record<Soil, string> = { topsoil: 'pour_soft', clay: 'pour_soft', sand: 'pour_grain', gravel: 'pour_grain', rock: 'pour_rock', asphalt: 'pour_rock', concrete: 'pour_rock' };
export const HIT: Record<PropKind, string> = {
  truck: 'hit_sheet', cone: 'hit_plastic', barrier: 'hit_plastic', pipe: 'hit_pipe', pallet: 'hit_wood', boulder: 'hit_stone', barrel: 'hit_sheet', log: 'hit_wood',
  trench_box: 'hit_steel', concrete_block: 'hit_concrete', house: 'hit_brick', shed: 'hit_wood', tree: 'hit_wood', fence: 'hit_wood', portaloo: 'hit_plastic', sign: 'hit_thin',
  lamp: 'hit_thin', hydrant: 'hit_steel', car: 'hit_sheet', buried_pipe: 'hit_pipe', buried_cable: 'hit_plastic', bricks: 'hit_brick', container: 'hit_sheet', wall: 'hit_brick',
};
export const MUSIC_ROOT: Record<string, number> = { m_gtr_lo: 110, m_gtr_hi: 246.94, m_bass: 73.42, m_ep: 293.66, m_pad: 220, m_reed: 440 };
export const SOUND_NAMES = Object.keys(B);
const VARIANTS: Record<string, number> = {};
for (const k of SOUND_NAMES) { const m = /^(hit_\w+?|glass|clod|bed_boom)(\d)$/.exec(k); if (m) VARIANTS[m[1]] = Math.max(VARIANTS[m[1]] ?? 0, +m[2] + 1); }

const done = new Map<string, AudioBuffer>();
const asked = new Set<string>(), queue: string[] = [];
let worker: Worker | null | undefined, timer = 0;
export const bakeTimes: Record<string, number> = {};
function keep(name: string, ch: Float32Array[]): AudioBuffer {
  const b = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: SR });
  ch.forEach((x, i) => b.copyToChannel(x as Float32Array<ArrayBuffer>, i));
  done.set(name, b);
  return b;
}
function bake(name: string): AudioBuffer {
  const t0 = performance.now(), d = B[name](), b = keep(name, Array.isArray(d) ? d : [d]);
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
      const w = (worker = new Baker());
      w.onmessage = (e: MessageEvent<{ name: string; ch: Float32Array[] }>) => { if (!done.has(e.data.name)) keep(e.data.name, e.data.ch); };
      w.onerror = () => { worker = null; w.terminate(); for (const n of asked) if (!done.has(n)) queue.push(n); kick(); }; // no workers here: slices on the main thread
    } catch { worker = null; }
  }
  for (const n of names) if (!done.has(n) && !asked.has(n)) { asked.add(n); if (worker) worker.postMessage(n); else queue.push(n); }
  kick();
}
function kick(): void { if (!timer && queue.length) timer = setTimeout(slice, 20) as unknown as number; }
function slice(): void { timer = 0; const q = queue.shift(); if (q && !done.has(q)) bake(q); kick(); }
