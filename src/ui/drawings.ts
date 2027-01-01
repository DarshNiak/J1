import type { PropKind, Shape, SiteDef } from '../contracts';
import { PROPS } from '../contracts';
import { toWorld, type JobDef } from '../career/types';

const f = (n: number) => n.toFixed(1);
const poly = (s: Shape): string => {
  if (s.type === 'circle') return `<circle cx="${f(-s.x)}" cy="${f(-s.z)}" r="${f(s.r)}"`;
  const c = [[-s.hx, -s.hz], [s.hx, -s.hz], [s.hx, s.hz], [-s.hx, s.hz]].map(([u, v]) => { const w = toWorld(s, u, v); return `${f(-w.x)},${f(-w.z)}`; });
  return `<polygon points="${c.join(' ')}"`;
};
const SHOW: Partial<Record<PropKind, string>> = { house: 'bld', shed: 'bld', container: 'bld', truck: 'trk', tree: 'tree', fence: 'line', wall: 'wall', pipe: 'item', log: 'item', boulder: 'item', concrete_block: 'item', buried_cable: 'cab', buried_pipe: 'main', car: 'trk', barrier: 'wall', pallet: 'bld', bricks: 'bld' };
/** Plan view of a site, drawn from the same data the simulation loads. Up is +Z, left is +X, as seen from the machine. */
export function sitePlan(job: JobDef): string {
  const s: SiteDef = job.site, xs = [s.spawn.x], zs = [s.spawn.z];
  for (const m of s.markers) { const r = m.shape.type === 'circle' ? m.shape.r : Math.max(m.shape.hx, m.shape.hz); xs.push(m.shape.x - r, m.shape.x + r); zs.push(m.shape.z - r, m.shape.z + r); }
  for (const g of s.ground) if (g.type === 'pile') { xs.push(g.shape.x); zs.push(g.shape.z); }
  for (const p of s.props) if (p.kind === 'truck') { xs.push(p.x); zs.push(p.z); }
  let x0 = Math.min(...xs) - 5, x1 = Math.max(...xs) + 5, z0 = Math.min(...zs) - 5, z1 = Math.max(...zs) + 5;
  const want = 1.7, w = x1 - x0, d = z1 - z0; // keep a steady frame shape
  if (w / d < want) { const e = (d * want - w) / 2; x0 -= e; x1 += e; } else { const e = (w / want - d) / 2; z0 -= e; z1 += e; }
  let o = '';
  for (const g of s.ground) {
    if (g.type === 'paint') o += `${poly(g.shape)} class="pl-road"/>`;
    if (g.type === 'pile') o += `${poly(g.shape)} class="pl-pile"/>`;
    if (g.type === 'hole') o += `${poly(g.shape)} class="pl-hole"/>`;
  }
  for (const p of s.props) {
    const c = SHOW[p.kind]; if (!c) continue;
    const [hx, , hz] = PROPS[p.kind].half;
    o += c === 'tree' ? `<circle cx="${f(-p.x)}" cy="${f(-p.z)}" r="1.6" class="pl-tree"/>` : `${poly({ type: 'rect', x: p.x, z: p.z, hx: Math.max(hx, 0.18), hz: Math.max(hz, 0.18), yaw: p.yaw })} class="pl-${c}"/>`;
  }
  for (const m of s.markers) o += `${poly(m.shape)} class="pl-mark"/>`;
  const a = s.spawn, tri = [[0, 2.2], [1.3, -2], [-1.3, -2]].map(([u, v]) => { const q = toWorld({ type: 'rect', x: a.x, z: a.z, hx: 1, hz: 1, yaw: a.yaw }, u, v); return `${f(-q.x)},${f(-q.z)}`; });
  o += `<polygon points="${tri.join(' ')}" class="pl-you"/>`;
  return `<svg class="plan" style="--h:${f(z1 - z0)}" viewBox="${f(-x1)} ${f(-z1)} ${f(x1 - x0)} ${f(z1 - z0)}" role="img" aria-label="Site plan">${o}<g transform="translate(${f(-x1 + 2)} ${f(-z0 - 2)})"><path d="M0 0h10M0 -.8v1.6M10 -.8v1.6" class="pl-scale"/><text x="11" y="0" dominant-baseline="central" class="pl-text">10 m</text></g></svg>`;
}

// ---------- career long section ----------
export const PEG = 118, LEAD = 96, CHAP_GAP = 84;
export interface Peg { x: number; y: number; chapter: number; index: number }
/** Ground height (0 top .. 1 bottom of the drawing band) along each chapter, hand shaped. */
const RELIEF: number[][] = [[.52, .5, .5, .49], [.53, .6, .62, .55], [.5, .47, .47, .46], [.38, .62, .78, .6], [.5, .44, .44, .5], [.56, .62, .66, .8]];
export function section(counts: number[], height: number): { width: number; pegs: Peg[]; svg: string; starts: number[] } {
  const cws = counts.map((n) => (n - 1) * PEG + LEAD + CHAP_GAP), from = counts.map((_, c) => cws.slice(0, c).reduce((a, b) => a + b, 0)), width = cws.reduce((a, b) => a + b, 40), top = height * 0.16, band = height * 0.68;
  const pts: [number, number][] = [[0, top + band * .52]];
  RELIEF.forEach((r, c) => r.forEach((v, i) => pts.push([from[c] + ((i + 0.5) / r.length) * cws[c], top + band * v])));
  pts.push([width, top + band * 0.84]);
  const at = (x: number): number => { let i = 0; while (i < pts.length - 2 && pts[i + 1][0] < x) i++; const [a, b] = [pts[i], pts[i + 1]], t = Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0]))), e = t * t * (3 - 2 * t); return a[1] + (b[1] - a[1]) * e; };
  const line = (off: number) => { let d = ''; for (let x = 0; x <= width; x += 8) d += `${x ? 'L' : 'M'}${x} ${(at(x) + off + (off ? Math.sin(x / 53 + off) * 4 : 0)).toFixed(1)}`; return d; };
  const fill = (off: number, cls: string) => `<path d="${line(off)}L${width} ${height}L0 ${height}Z" class="${cls}"/>`;
  const pegs: Peg[] = [], starts: number[] = [];
  let art = '';
  for (let c = 0; c < RELIEF.length; c++) {
    starts.push(from[c]);
    for (let i = 0; i < counts[c]; i++) { const x = from[c] + LEAD + i * PEG; pegs.push({ x, y: at(x), chapter: c + 1, index: i }); }
    const g = (x: number, s: string, scale = 1) => { art += `<g transform="translate(${x} ${at(x).toFixed(1)}) scale(${scale})">${s}</g>`; }, m = from[c];
    const house = '<path d="M-17 1v-22L0 -37 17 -21V1M-5 1v-12H5V1M9 -32v-9h5v13"/>', ash = '<path d="M0 1v-20M0 -12l-7 -7M0 -19a11 12 0 1 1 .1 0"/>';
    if (c === 0) { g(m + 36, house); g(m + LEAD + PEG * .5, ash); g(m + LEAD + PEG * 1.5, '<path d="M-13 1v-20h26V1M-13 -19L0 -30l13 11M0 -30v-22M-4 -46h8"/>'); }
    if (c === 1) { g(m + 38, '<path d="M-22 1v-20l8 -11h28l8 11V1M-7 1v-13H7V1M-7 -12L7 1M7 -12L-7 1"/>'); g(m + LEAD + PEG * .5, '<path d="M-28 0c2 -9 4 -9 5 0M-16 0c2 -9 4 -9 5 0M-4 0c2 -9 4 -9 5 0M8 0c2 -9 4 -9 5 0M20 0c2 -9 4 -9 5 0"/>'); g(m + LEAD + PEG * 1.5, ash, 1.2); }
    if (c === 2) { g(m + 36, house, .9); g(m + LEAD + PEG * .5, house, .9); g(m + LEAD + PEG * 1.5, house, .9); }
    if (c === 3) { g(m + LEAD + PEG * .5, '<path d="M-20 1v-9l6 -5h13v14M-1 -10h19l5 -8M-14 1a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M6 1a4 4 0 1 0 8 0a4 4 0 1 0 -8 0"/>'); g(m + LEAD + PEG * 1.5, '<path d="M-14 1l5 -9 9 -3 9 5 5 7M-4 -10l3 7"/>'); }
    if (c === 4) { g(m + 40, '<path d="M0 1v-46h12M12 -45v4"/>'); g(m + LEAD + PEG * .5, '<path d="M-24 1v-13M24 1v-13M-32 -12H32M-32 -17H32"/>'); g(m + LEAD + PEG * 1.5, '<path d="M0 1v-46h12M12 -45v4"/>'); }
    if (c === 5) { g(m + 40, '<path d="M-8 1l3 -42H5L8 1M-7 -41H7M-4 -41v-9h8v9M-6 -14H6M-7 -28H7"/>'); g(m + LEAD + PEG * .5, '<path d="M-24 1v-8h48v8M-8 1v-8M8 1v-8"/>'); }
  }
  // what the ground is made of: dashes for clay, angular chips for stone
  let clay = '', chips = '', r = 41;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let x = 12; x < width; x += 26) { const y = at(x) + 24 + rnd() * 26, l = 5 + rnd() * 7; clay += `M${x.toFixed(0)} ${y.toFixed(0)}h${l.toFixed(0)}`; }
  for (let x = 10; x < width; x += 17) for (let y = at(x) + 80 + rnd() * 22; y < height - 8; y += 30 + rnd() * 26) { const q = 3 + rnd() * 5, u = x + rnd() * 10; chips += `M${u.toFixed(0)} ${y.toFixed(0)}l${q.toFixed(1)} ${(-q * 1.1).toFixed(1)} ${q.toFixed(1)} ${(q * 0.8).toFixed(1)} ${(-q * 0.8).toFixed(1)} ${(q * 0.7).toFixed(1)}z`; }
  const sea = width - 120, sy = top + band * 0.72;
  return {
    width, pegs, starts,
    svg: `<svg class="section" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">${fill(0, 's-top')}${fill(13, 's-clay')}${fill(62, 's-stone')}<path d="${clay}" class="s-dash"/><path d="${chips}" class="s-chip"/><path d="${Array.from({ length: 12 }, (_, i) => `M${sea - 10 + i * 12} ${sy}q3 -4 6 0t6 0`).join('')}" class="s-sea"/><path d="${line(0)}" class="s-line"/><g class="s-art">${art}</g></svg>`,
  };
}
/** A length of levelling staff, the E pattern surveyors read heights from. */
export function staffSvg(cells: number): string {
  let d = '';
  for (let i = 0; i < cells; i++) d += i % 2 ? `M8 ${i * 10}h8v10h-8z` : `M0 ${i * 10}h16v2h-10v2h10v2h-10v2h10v2H0z`;
  return `<svg class="staff-art" viewBox="0 0 16 ${cells * 10}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
}
export const STAR = 'M12 1.8l3 6.6 7.2.8-5.4 4.8 1.5 7.1L12 17.5l-6.3 3.6 1.5-7.1L1.8 9.2 9 8.4z';
export const starRow = (got: number, of = 5) => `<span class="stars" role="img" aria-label="${got} of ${of} stars">${Array.from({ length: of }, (_, i) => `<svg viewBox="0 0 24 24" class="${i < got ? 'on' : ''}"><path d="${STAR}"/></svg>`).join('')}</span>`;
