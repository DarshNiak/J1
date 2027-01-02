import type { InputOptions, Tuning } from '../contracts';
import { BUCKETS, PAINTS, START_CASH, TOOLS, TYRES, UPGRADES, type UpgradeId } from './economy';
import { JOBS } from './jobs';
import { CHAPTERS } from './story';
import type { Kit, Tool } from './types';

export const SAVE_KEY = 'backhoe-sim', SAVE_VERSION = 3;
export interface Settings {
  input: InputOptions; quality: 'auto' | 'low' | 'medium' | 'high'; tips: boolean;
  volumes: { master: number; machine: number; effects: number; ambience: number; music: number };
}
export interface Save {
  v: number; started: boolean; cash: number; rep: number; condition: number; seconds: number;
  jobs: Record<string, { stars: number; best: number; plays: number }>;
  licences: string[]; upgrades: Record<UpgradeId, number>;
  buckets: Tuning['rearBucket'][]; bucket: Tuning['rearBucket']; tyresOwned: Tuning['tyres'][]; tyres: Tuning['tyres'];
  paints: string[]; paint: string; seenTips: string[]; seenChapters: number[]; settings: Settings;
  tools: Tool[]; kit: Kit;
  /** Today's contract board. `level` is fixed when the day's board is first put up, so a contract never changes under the player. `done` is index to stars; `signed` counts every contract ever finished. */
  board: { day: string; level: number; done: Record<string, number>; signed: number };
}
export const defaultSettings = (): Settings => ({
  input: { pattern: 'excavator', invertBoom: false, leftHanded: false, size: 1, haptics: true, steering: 'wheel' },
  quality: 'auto', tips: true, volumes: { master: 0.8, machine: 0.8, effects: 0.9, ambience: 0.6, music: 0.5 },
});
export const freshSave = (settings = defaultSettings()): Save => ({
  v: SAVE_VERSION, started: false, cash: START_CASH, rep: 0, condition: 82, seconds: 0, jobs: {}, licences: [], upgrades: { engine: 0, flow: 0, pressure: 0 },
  buckets: ['standard'], bucket: 'standard', tyresOwned: ['industrial'], tyres: 'industrial', paints: ['biscuit'], paint: 'biscuit', seenTips: [], seenChapters: [], settings,
  tools: [], kit: { rear: 'bucket', front: 'bucket' }, board: { day: '', level: 1, done: {}, signed: 0 },
});

type Any = Record<string, unknown>;
const obj = (v: unknown): Any => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Any) : {});
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const pick = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);
const list = <T extends string>(v: unknown, all: readonly T[]): T[] => (Array.isArray(v) ? all.filter((x) => v.includes(x)) : []);

/** Version 1 kept a flat `money` and `stars` map. Version 2 had no attachments and no contract board: both start empty and everything else carries over as it is. */
function migrate(d: Any): Any {
  if (d.v === 1) {
    const jobs: Any = {};
    for (const [k, v] of Object.entries(obj(d.stars))) jobs[k] = { stars: v, best: 9999, plays: 1 };
    return { ...d, v: 2, cash: d.money, jobs };
  }
  return d;
}
/** Takes anything and returns a valid save, keeping every field that makes sense. */
export function parseSave(raw: string | null): Save {
  let data: Any = {};
  try { data = obj(JSON.parse(raw ?? '{}')); } catch { /* corrupt: start fresh */ }
  const f = freshSave(), d = migrate(data), s = obj(d.settings), i = obj(s.input), vol = obj(s.volumes), u = obj(d.upgrades), j = obj(d.jobs), out: Save = { ...f };
  out.started = bool(d.started, false); out.cash = Math.round(num(d.cash, f.cash, 0, 1e8)); out.rep = Math.round(num(d.rep, 0, 0, 1e6));
  out.condition = num(d.condition, f.condition, 0, 100); out.seconds = num(d.seconds, 0, 0, 1e9);
  for (const job of JOBS) {
    const q = obj(j[job.id]);
    if (typeof q.stars === 'number' && q.stars >= 1) out.jobs[job.id] = { stars: Math.round(num(q.stars, 1, 1, 5)), best: num(q.best, 9999, 1, 1e6), plays: Math.round(num(q.plays, 1, 1, 1e6)) };
  }
  out.licences = list(d.licences, CHAPTERS.flatMap((c) => (c.licence ? [c.licence.id] : [])));
  for (const k of Object.keys(UPGRADES) as UpgradeId[]) out.upgrades[k] = Math.round(num(u[k], 0, 0, UPGRADES[k].steps.length));
  out.buckets = [...new Set<Tuning['rearBucket']>(['standard', ...list(d.buckets, BUCKETS.map((b) => b.id))])]; out.bucket = pick(d.bucket, out.buckets, 'standard');
  out.tyresOwned = [...new Set<Tuning['tyres']>(['industrial', ...list(d.tyresOwned, TYRES.map((b) => b.id))])]; out.tyres = pick(d.tyres, out.tyresOwned, 'industrial');
  out.paints = [...new Set(['biscuit', ...list(d.paints, PAINTS.map((b) => b.id))])]; out.paint = pick(d.paint, out.paints, 'biscuit');
  out.seenTips = Array.isArray(d.seenTips) ? d.seenTips.filter((x): x is string => typeof x === 'string').slice(0, 100) : [];
  out.seenChapters = Array.isArray(d.seenChapters) ? d.seenChapters.filter((x): x is number => typeof x === 'number').slice(0, 20) : [];
  out.tools = list(d.tools, Object.keys(TOOLS) as Tool[]);
  const k = obj(d.kit), b = obj(d.board);
  if (k.rear === 'breaker' && out.tools.includes('breaker')) out.kit.rear = 'breaker';
  if (k.front === 'forks' && out.tools.includes('forks')) out.kit.front = 'forks';
  out.board = { day: typeof b.day === 'string' && /^\d{4}-\d\d-\d\d$/.test(b.day) ? b.day : '', level: Math.round(num(b.level, 1, 1, 5)), signed: Math.round(num(b.signed, 0, 0, 1e9)), done: {} };
  for (const [i, v] of Object.entries(obj(b.done)).slice(0, 500)) if (/^\d{1,4}$/.test(i) && typeof v === 'number') out.board.done[i] = Math.round(num(v, 1, 1, 5));
  const g = f.settings;
  out.settings = {
    input: { pattern: pick(i.pattern, ['excavator', 'backhoe'], g.input.pattern), invertBoom: bool(i.invertBoom, false), leftHanded: bool(i.leftHanded, false), size: num(i.size, 1, 0.7, 1.4), haptics: bool(i.haptics, true), steering: pick(i.steering, ['wheel', 'buttons', 'tilt'], 'wheel') },
    quality: pick(s.quality, ['auto', 'low', 'medium', 'high'], 'auto'), tips: bool(s.tips, true),
    volumes: { master: num(vol.master, g.volumes.master, 0, 1), machine: num(vol.machine, g.volumes.machine, 0, 1), effects: num(vol.effects, g.volumes.effects, 0, 1), ambience: num(vol.ambience, g.volumes.ambience, 0, 1), music: num(vol.music, g.volumes.music, 0, 1) },
  };
  return out;
}
export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
/** localStorage can throw (private mode, blocked cookies); the game then simply runs without saving. */
export const loadSave = (st: Store | undefined): Save => { try { return parseSave(st?.getItem(SAVE_KEY) ?? null); } catch { return parseSave(null); } };
export const writeSave = (st: Store | undefined, s: Save): boolean => { try { st?.setItem(SAVE_KEY, JSON.stringify(s)); return !!st; } catch { return false; } };
/** New career; keeps the player's settings. */
export const resetSave = (old: Save): Save => freshSave(old.settings);
