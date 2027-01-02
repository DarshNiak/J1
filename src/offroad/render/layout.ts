/** Where the buildings of each place stand. Plain data, no renderer: physics can read placeSolids() to make them solid. */
import type { Place, Region } from '../contracts';
/** Local frame of a place: origin at its centre, +z towards the road it is served from, +x to the left of that. Boxes: x, z, half width, half depth, height. */
export const SOLIDS: Record<string, [number, number, number, number, number][]> = {
  garage: [[0, -11.5, 7, 3.6, 5], [9.6, -7.5, 1.3, 2.6, 2.2]], fuel: [[5.5, -6.5, 2.4, 2, 3], [-2.6, -1, 0.45, 0.45, 4.6], [-2.6, -5, 0.45, 0.45, 4.6]],
  depot: [[0, -10.5, 5, 3.2, 5], [9, -7, 1.25, 3, 2.6]], sawmill: [[0, -12, 7.5, 3, 5], [11, -5, 1.5, 3.2, 1.8], [-11, -6, 1.5, 3.2, 1.8]], camp: [[-11, -5, 2.2, 1.8, 2.3], [1.5, -10.5, 2.2, 1.8, 2.3], [7.5, -7.5, 1.3, 2.9, 2.5]], farm: [[0, -11, 6, 4, 6.5], [9.5, -9, 2, 2, 8.5]],
  watchtower: [[0, -6.5, 1.9, 1.9, 9]], sign: [],
};
export const styleOf = (p: Place) => p.id === 'farm' ? 'farm' : p.id === 'depot' ? 'depot' : p.id === 'camp' ? 'camp' : p.kind === 'pickup' ? 'sawmill' : p.kind === 'dropoff' ? 'camp' : p.kind === 'vehicle' ? 'none' : p.kind;
/** Ground height and the heading that faces the nearest road. */
export function placeFrame(R: Region, p: Place): { y: number; yaw: number } {
  const h = R.size / 2, q = (v: number) => Math.max(0, Math.min(R.n - 1, Math.round((v + h) / R.cell))), y = R.height[q(p.z) * R.n + q(p.x)]; if (p.yaw !== undefined) return { y, yaw: p.yaw }; let best = 1e9, bx = 0, bz = 1, near = 0;
  const far = Math.ceil((p.r + 26) / R.cell); for (let k = q(p.z) - far; k <= q(p.z) + far; k++) for (let i = q(p.x) - far; i <= q(p.x) + far; i++) { if (i < 0 || k < 0 || i >= R.n || k >= R.n || !R.road[k * R.n + i]) continue; const dx = -h + i * R.cell - p.x, dz = -h + k * R.cell - p.z, d = Math.hypot(dx, dz); if (d > best + 14) continue; if (d < best) best = d; } // face the middle of the nearby road, not one bump of its edge
  for (let k = q(p.z) - far; k <= q(p.z) + far; k++) for (let i = q(p.x) - far; i <= q(p.x) + far; i++) { if (i < 0 || k < 0 || i >= R.n || k >= R.n || !R.road[k * R.n + i]) continue; const dx = -h + i * R.cell - p.x, dz = -h + k * R.cell - p.z, d = Math.hypot(dx, dz); if (d > best + 9) continue; bx += dx; bz += dz; near++; }
  return { y, yaw: near ? Math.atan2(bx, bz) : 0 };
}
/** Solid boxes of every place in world metres: centre of the base, heading, half width, height, half depth. */
export function placeSolids(R: Region): { x: number; y: number; z: number; yaw: number; hx: number; h: number; hz: number }[] {
  const out = []; for (const p of R.places) { const f = placeFrame(R, p), c = Math.cos(f.yaw), s = Math.sin(f.yaw); for (const [x, z, hx, hz, h] of SOLIDS[styleOf(p)] ?? []) out.push({ x: p.x + c * x + s * z, y: f.y, z: p.z - s * x + c * z, yaw: f.yaw, hx, h, hz }); } return out;
}
