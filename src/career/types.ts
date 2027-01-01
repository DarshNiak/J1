import type { Marker, Shape, SiteDef } from '../contracts';

export type CastId = 'nora' | 'wilk' | 'imani' | 'dev' | 'pell' | 'client';
export interface Line { who: CastId; text: string; name?: string } // name overrides the speaker for one-off clients

interface Base { id: string; /** Stages run in order; everything in a stage must hold at the same time. */ stage: number; text: string }
export type Objective = Base & (
  | { kind: 'drive'; marker: string }
  | { kind: 'park'; marker: string; /** required heading */ yaw?: number }
  | { kind: 'pose'; pose: 'seatDig' | 'seatDrive' | 'stabsDown' | 'stabsUp' }
  /** Centreline of the marker reaches `depth` below the original ground along its length. */
  | { kind: 'trench'; marker: string; depth: number }
  /** Share of the marker's floor at `depth` below original. */
  | { kind: 'pit'; marker: string; depth: number; frac: number }
  /** Ground within tol of `level` (absolute metres) or of the ground as it was at the start. */
  | { kind: 'level'; marker: string; level: number | 'original'; tol: number; side: 'both' | 'below' | 'above'; frac: number }
  /** Loose cubic metres added inside the marker. */
  | { kind: 'heap'; marker: string; m3: number }
  | { kind: 'load'; prop: string; tonnes: number }
  | { kind: 'place'; marker: string; props: string[]; count: number; /** prop base must sit this far below original ground */ below?: number }
  | { kind: 'clear'; marker: string; props: string[] }
);

export interface JobDef {
  id: string; chapter: number; title: string; client: string;
  teaches: string;            // one short phrase for the job sheet
  fee: number;
  par: number;                // seconds, beat it for the time star
  timeLimit?: number;         // seconds, job fails after this
  strikeFails?: boolean;      // hitting a buried service ends the job
  services?: string;          // what is in the ground, shown on the job sheet
  brief: Line[]; radio: { stage: number; line: Line }[]; done: Line[];
  tips: { stage: number; tip: string }[]; // tutorial prompt ids, see tips.ts
  objectives: Objective[];
  site: SiteDef;
}
export interface ChapterDef { n: number; name: string; place: string; biome: SiteDef['biome']; intro: string; licence?: { id: string; name: string; price: number; why: string } }
export const markerOf = (s: SiteDef, id: string): Marker => {
  const m = s.markers.find((q) => q.id === id);
  if (!m) throw new Error(`${s.id}: no marker ${id}`);
  return m;
};
/** World point to shape-local; rect local axes are X across, Z along, rotated by yaw about Y. */
export function toLocal(s: Shape, x: number, z: number): { u: number; v: number } {
  const dx = x - s.x, dz = z - s.z, a = s.type === 'rect' ? s.yaw ?? 0 : 0, c = Math.cos(a), n = Math.sin(a);
  return { u: dx * c - dz * n, v: dx * n + dz * c };
}
export function toWorld(s: Shape, u: number, v: number): { x: number; z: number } {
  const a = s.type === 'rect' ? s.yaw ?? 0 : 0, c = Math.cos(a), n = Math.sin(a);
  return { x: s.x + u * c + v * n, z: s.z - u * n + v * c };
}
export function inShape(s: Shape, x: number, z: number, grow = 0): boolean {
  const { u, v } = toLocal(s, x, z);
  return s.type === 'circle' ? Math.hypot(u, v) <= s.r + grow : Math.abs(u) <= s.hx + grow && Math.abs(v) <= s.hz + grow;
}
