import type { Marker, Shape, SiteDef } from '../contracts';

/** Things the machine can carry instead of a bucket, and what is on each end. */
export type Tool = 'breaker' | 'forks';
export interface Kit { rear: 'bucket' | 'breaker'; front: 'bucket' | 'forks' }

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
  /** Hard ground inside the marker cracked to rubble at least `depth` down. Lifting the rubble out is a separate job. */
  | { kind: 'break'; marker: string; depth: number; frac: number }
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
  /** Attachments the work calls for. Not owned: hired for a fee, or free when also in `lend`. */
  tools?: Tool[]; lend?: Tool[];
  /** Set on generated work, which is paid and recorded apart from the career. */
  contract?: { day: string; index: number; level: number };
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
/** What has to be on the machine for an objective. Empty when anything will do. */
export function needs(o: Objective, job: JobDef): Partial<Kit> {
  switch (o.kind) {
    case 'break': return { rear: 'breaker' };
    case 'trench': case 'pit': return { rear: 'bucket' };
    case 'load': case 'level': case 'heap': return { front: 'bucket' };
    case 'place': return job.tools?.includes('forks') ? { front: 'forks' } : {};
    default: return {};
  }
}
/** The ends that are wrong for every one of these objectives that cares about them, and what should be there. */
export function wrongKit(kit: Kit, os: Objective[], job: JobDef): Partial<Kit> {
  const all = os.map((o) => needs(o, job)), rear = all.flatMap((n) => n.rear ?? []), front = all.flatMap((n) => n.front ?? []);
  return { ...(rear.length && !rear.includes(kit.rear) ? { rear: rear[0] } : {}), ...(front.length && !front.includes(kit.front) ? { front: front[0] } : {}) };
}
