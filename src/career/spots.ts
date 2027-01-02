import type { Marker, SiteDef } from '../contracts';
import { markerOf, toWorld, type JobDef } from './types';

/** Small rings laid along every dig, one of which is lit to show where the floor is still shallow.
 *  Kept out of JOBS so the job sheet and the bots only see the real zones. */
const GAP = 0.4, R = 0.3;
export function spotsFor(job: JobDef): Marker[] {
  const out: Marker[] = [];
  for (const o of job.objectives) if (o.kind === 'trench' || o.kind === 'pit' || o.kind === 'break') {
    const s = markerOf(job.site, o.marker).shape, hx = s.type === 'rect' ? s.hx : s.r, hz = s.type === 'rect' ? s.hz : s.r;
    const nu = o.kind === 'trench' ? 1 : Math.max(1, Math.round((hx * 2) / GAP)), nv = Math.max(1, Math.round((hz * 2) / GAP));
    for (let a = 0; a < nu; a++) for (let b = 0; b < nv; b++) {
      const w = toWorld(s, -hx + ((a + 0.5) / nu) * 2 * hx, -hz + ((b + 0.5) / nv) * 2 * hz);
      out.push({ id: `spot-${o.id}-${a}-${b}`, kind: 'place', label: 'Shallow', shape: { type: 'circle', x: w.x, z: w.z, r: R } });
    }
  }
  return out;
}
export const withSpots = (job: JobDef, spots: Marker[]): SiteDef => ({ ...job.site, markers: [...job.site.markers, ...spots] });
export function nearestSpot(spots: Marker[], p: { x: number; z: number }): string | null {
  let best: string | null = null, d = Infinity;
  for (const s of spots) { const e = Math.hypot(s.shape.x - p.x, s.shape.z - p.z); if (e < d) { d = e; best = s.id; } }
  return best;
}
