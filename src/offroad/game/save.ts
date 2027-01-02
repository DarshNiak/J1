/** The off-road save. Its own keys: the backhoe career (`backhoe-sim`) is never read or written here. */
import type { InputOptions, PropKind } from '../../contracts';
import { EDGE } from '../physics/edge';
import { MISSIONS, RUNS } from './story';
import { TYRES, UPS, type TyreId, type UpId } from './economy';

export const OFF_KEY = 'offroad-valley', GROUND_KEY = 'offroad-valley-ground', OFF_VERSION = 1, FOG_N = 64;
export interface Truck { x: number; z: number; yaw: number; fuel: number; damage: number; tyres: TyreId; tyresOwned: TyreId[]; ups: UpId[] }
export interface Crate { id: string; kind: PropKind; x: number; z: number; yaw: number; on: string | null }
export interface Settings { input: InputOptions; quality: 'auto' | 'low' | 'medium' | 'high'; tips: boolean; volumes: { master: number; machine: number; effects: number; ambience: number; music: number } }
export interface Job { id: string; step: number; delivered: number; crates: Crate[] }
export interface OffSave {
  v: number; started: boolean; cash: number; hour: number; seconds: number; active: string; owned: string[]; trucks: Record<string, Truck>;
  done: string[]; runs: number; job: Job | null; scouted: string[]; fog: Uint8Array; route: { x: number; z: number }[]; hints: Record<string, number>; settings: Settings;
}
/** Where the three trucks stand on day one. */
export const START: Record<string, { spec: 'pike' | 'moose'; x: number; z: number; yaw: number; fuel: number; damage: number }> = {
  pike: { spec: 'pike', x: -205, z: -238, yaw: 1.4, fuel: 42, damage: 0.08 }, moose: { spec: 'moose', x: 2, z: -69, yaw: 1.5, fuel: 120, damage: 0.18 }, osei: { spec: 'pike', x: 30, z: 276, yaw: -1.5, fuel: 30, damage: 0.1 },
};
const truck = (id: string): Truck => { const s = START[id]; return { x: s.x, z: s.z, yaw: s.yaw, fuel: s.fuel, damage: s.damage, tyres: 'all', tyresOwned: ['all'], ups: [] }; };
export const defaults = (): Settings => ({ input: { pattern: 'excavator', invertBoom: false, leftHanded: false, size: 1, haptics: true, steering: 'wheel' }, quality: 'auto', tips: true, volumes: { master: 0.8, machine: 0.8, effects: 0.9, ambience: 0.6, music: 0.5 } });
export const fresh = (settings = defaults()): OffSave => ({ v: OFF_VERSION, started: false, cash: 200, hour: 9, seconds: 0, active: 'pike', owned: ['pike'], trucks: { pike: truck('pike'), moose: truck('moose'), osei: truck('osei') }, done: [], runs: 0, job: null, scouted: [], fog: new Uint8Array(FOG_N * FOG_N / 8), route: [], hints: {}, settings });

export const pack = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
export const unpack = (s: unknown): Uint8Array | null => { if (typeof s !== 'string' || !s) return null; try { const r = atob(s), o = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; } catch { return null; } };

type Any = Record<string, unknown>;
const obj = (v: unknown): Any => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Any) : {});
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const pick = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);
const list = <T extends string>(v: unknown, all: readonly T[]): T[] => (Array.isArray(v) ? all.filter((x) => v.includes(x)) : []);
const KINDS: PropKind[] = ['pallet', 'barrel', 'bricks', 'log', 'pipe'];
/** Takes anything and returns a valid save, keeping every field that makes sense. */
export function parse(raw: string | null): OffSave {
  let d: Any = {}; try { d = obj(JSON.parse(raw ?? '{}')); } catch { /* corrupt: start fresh */ }
  const o = fresh(), ids = Object.keys(START), t = obj(d.trucks), g = o.settings, s = obj(d.settings), i = obj(s.input), vol = obj(s.volumes);
  o.started = bool(d.started, false); o.cash = Math.round(num(d.cash, o.cash, 0, 1e8)); o.hour = num(d.hour, 9, 0, 24); o.seconds = num(d.seconds, 0, 0, 1e9); o.runs = Math.round(num(d.runs, 0, 0, 1e6));
  o.owned = [...new Set(['pike', ...list(d.owned, ids)])]; o.active = pick(d.active, ids, 'pike');
  for (const id of ids) { const a = o.trucks[id], b = obj(t[id]); o.trucks[id] = { x: num(b.x, a.x, -EDGE, EDGE), z: num(b.z, a.z, -EDGE, EDGE), yaw: num(b.yaw, a.yaw, -7, 7), fuel: num(b.fuel, a.fuel, 0, 500), damage: num(b.damage, a.damage, 0, 1), tyresOwned: [...new Set<TyreId>(['all', ...list(b.tyresOwned, TYRES.map((x) => x.id))])], tyres: 'all', ups: list(b.ups, UPS.map((x) => x.id)) }; o.trucks[id].tyres = pick(b.tyres, o.trucks[id].tyresOwned, 'all'); }
  o.done = list(d.done, MISSIONS.map((m) => m.id)); o.scouted = list(d.scouted, ['tower-west', 'tower-east', 'tower-top']);
  const fog = unpack(d.fog); if (fog?.length === o.fog.length) o.fog = fog;
  if (Array.isArray(d.route)) o.route = d.route.slice(0, 12).map(obj).filter((p) => typeof p.x === 'number' && typeof p.z === 'number').map((p) => ({ x: num(p.x, 0, -EDGE, EDGE), z: num(p.z, 0, -EDGE, EDGE) }));
  for (const [k, v] of Object.entries(obj(d.hints)).slice(0, 40)) if (typeof v === 'number') o.hints[k] = v;
  const j = obj(d.job); if (typeof j.id === 'string' && (MISSIONS.some((m) => m.id === j.id) || (/^run-\d+$/.test(j.id) && Number(j.id.slice(4)) < RUNS))) {
    const m = MISSIONS.find((x) => x.id === j.id); o.job = { id: j.id, step: Math.round(num(j.step, 0, 0, (m?.steps.length ?? 1) - 1)), delivered: Math.round(num(j.delivered, 0, 0, 20)), crates: [] };
    if (Array.isArray(j.crates)) o.job.crates = j.crates.slice(0, 8).map(obj).filter((c) => typeof c.id === 'string').map((c) => ({ id: String(c.id), kind: pick(c.kind, KINDS, 'pallet'), x: num(c.x, 0, -EDGE, EDGE), z: num(c.z, 0, -EDGE, EDGE), yaw: num(c.yaw, 0, -7, 7), on: typeof c.on === 'string' && ids.includes(c.on) ? c.on : null }));
  }
  o.settings = { input: { pattern: pick(i.pattern, ['excavator', 'backhoe'], 'excavator'), invertBoom: bool(i.invertBoom, false), leftHanded: bool(i.leftHanded, false), size: num(i.size, 1, 0.7, 1.4), haptics: bool(i.haptics, true), steering: pick(i.steering, ['wheel', 'buttons', 'tilt'], 'wheel') }, quality: pick(s.quality, ['auto', 'low', 'medium', 'high'], 'auto'), tips: bool(s.tips, true),
    volumes: { master: num(vol.master, g.volumes.master, 0, 1), machine: num(vol.machine, g.volumes.machine, 0, 1), effects: num(vol.effects, g.volumes.effects, 0, 1), ambience: num(vol.ambience, g.volumes.ambience, 0, 1), music: num(vol.music, g.volumes.music, 0, 1) } };
  return o;
}
export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export const load = (st: Store | undefined): OffSave => { try { return parse(st?.getItem(OFF_KEY) ?? null); } catch { return parse(null); } };
/** When the disk is full the ruts go first, to make room for progress. False means this drive is not being kept. */
export const store = (st: Store | undefined, s: OffSave): boolean => { if (!st) return false; const v = JSON.stringify({ ...s, fog: pack(s.fog) }); try { st.setItem(OFF_KEY, v); return true; } catch { try { st.removeItem(GROUND_KEY); st.setItem(OFF_KEY, v); return true; } catch { return false; } } };
export const loadGround = (st: Store | undefined): Uint8Array | undefined => { try { return unpack(st?.getItem(GROUND_KEY) ?? null) ?? undefined; } catch { return undefined; } };
/** Ruts are kept apart, so a full disk loses ruts and never progress. */
export const storeGround = (st: Store | undefined, g: Uint8Array | null): boolean => { try { if (!g || !g.length) st?.removeItem(GROUND_KEY); else st?.setItem(GROUND_KEY, pack(g)); return !!st; } catch { try { st?.removeItem(GROUND_KEY); } catch { /* nothing to lose */ } return false; } };

// ---------- fog ----------
export const seen = (f: Uint8Array, x: number, z: number, size = 640) => { const i = Math.floor((x / size + 0.5) * FOG_N), k = Math.floor((z / size + 0.5) * FOG_N); if (i < 0 || k < 0 || i >= FOG_N || k >= FOG_N) return false; const b = k * FOG_N + i; return !!(f[b >> 3] & (1 << (b & 7))); };
/** Clears fog in a circle; true if anything new came up. */
export function reveal(f: Uint8Array, x: number, z: number, r: number, size = 640): boolean {
  const c = size / FOG_N; let any = false;
  for (let k = Math.max(0, Math.floor((z - r) / c + FOG_N / 2)); k <= Math.min(FOG_N - 1, Math.floor((z + r) / c + FOG_N / 2)); k++) for (let i = Math.max(0, Math.floor((x - r) / c + FOG_N / 2)); i <= Math.min(FOG_N - 1, Math.floor((x + r) / c + FOG_N / 2)); i++) {
    if (Math.hypot((i + 0.5 - FOG_N / 2) * c - x, (k + 0.5 - FOG_N / 2) * c - z) > r) continue; const b = k * FOG_N + i, m = 1 << (b & 7); if (!(f[b >> 3] & m)) { f[b >> 3] |= m; any = true; }
  }
  return any;
}
