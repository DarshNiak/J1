/** Models for every PropKind (sized from PROPS) and the scenery buildings beyond the site. */
import * as THREE from 'three';
import type { Terrain } from '../contracts';
import { PROPS, TRUCK_BED, type PropKind, type PropState, type Soil } from '../contracts';
import { Geo, clamp, lerp, noise2, rng, type Surf } from './geo';
import { DECAL, SOIL_HEX, castInstanced, surfMaterial } from './materials';
import type { Foliage } from './foliage';

const s = (c: number, r = 0.8, m = 0, d = 0.5): Surf => ({ c, r, m, d }); const T = (c: number, r = 0.6, d = 0.6): Surf => ({ c, r, p: 1, d });
const ORANGE = s(0xe8541a, 0.55), WHITE = s(0xe9e7df, 0.5), BLACK = s(0x1a1b1d, 0.85), GREY = s(0x8a8c8c, 0.5, 0.6), DGREY = s(0x3b3d40, 0.6, 0.2), WOOD = s(0xa07a4a, 0.9), WOOD2 = s(0x8a6538, 0.92), CONC = s(0xa9a69d, 0.95), GLASS = { c: 0x1b2730, r: 0.08, m: 0.1, d: 0.1 } as Surf, PANE = { c: 0x26333c, r: 0.1, m: 0.1, d: 0.05, e: 7 } as Surf, RUB = s(0x1d1e20, 0.95, 0, 1.4), BRICK = s(0xa5563a, 0.92), TILE = s(0x6b4436, 0.85), SLATE = s(0x4d535a, 0.8), CHROME = s(0xd9dde0, 0.15, 1, 0.1);
const both = (fn: (k: number) => void) => { fn(1); fn(-1); };
const sphere = (g: Geo, x: number, y: number, z: number, r: number, su: Surf, sy = 1, ws = 12, hs = 8) => { const q = new THREE.SphereGeometry(r, ws, hs); q.scale(1, sy, 1); q.translate(x, y, z); g.add(q, su); };
const wheel = (g: Geo, x: number, y: number, z: number, r: number, w: number, rim = GREY, seg = 18) => { const h = w / 2, o = Math.sign(x) || 1; g.lathe([[-h, r * 0.55], [-h, r * 0.9], [-h * 0.8, r], [h * 0.8, r], [h, r * 0.9], [h, r * 0.55]], RUB, seg, x, y, z); g.lathe([[o * h * 0.9, r * 0.57], [o * h * 0.55, r * 0.5], [o * h * 0.4, r * 0.2], [o * h * 0.7, r * 0.16], [o * h * 0.7, 0]], rim, 12, x, y, z, o < 0); };

/** Load base on four thin corner legs: nothing else below the deck, so the fork pockets are clear on all sides.
 *  Sizes are those of the colliders (POCKET in physics/props.ts): 0.22 m clear, legs 0.02 thick running 0.06 in along the diagonal, deck edge chamfered 0.03. */
const GAP = 0.22, LEG_T = 0.01, LEG_L = 0.06, CHAM = 0.03, DECK = 0.275;
function palletBase(g: Geo, hx: number, hz: number) {
  const leg = s(0x6f7577, 0.5, 0.6), ring = (x: number, z: number, y: number) => [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z]], d = LEG_L * Math.SQRT1_2, o = LEG_T * Math.SQRT1_2;
  for (const a of [1, -1]) for (const b of [1, -1]) { const X = a * hx, Z = b * hz, at = (y: number) => [[X - a * o, y, Z], [X, y, Z - b * o], [X - a * d, y, Z - b * (d + o)], [X - a * (d + o), y, Z - b * d]]; g.loft(at(0), at(GAP), leg); }
  g.loft(ring(hx - CHAM, hz - CHAM, GAP), ring(hx, hz, GAP + CHAM), WOOD2);
  const n = Math.round(hx * 2 / 0.15); for (let i = 0; i < n; i++) g.box(lerp(-hx + 0.0625, hx - 0.0625, i / (n - 1)), (GAP + CHAM + DECK) / 2, 0, 0.125, DECK - GAP - CHAM, hz * 2, WOOD, 0.003);
}
function rock(g: Geo, r: number, seed: number, c: Surf, sy = 1) {
  const q = new THREE.IcosahedronGeometry(r, 2), p = q.attributes.position, v = new THREE.Vector3(); // flat facets with low-frequency lumps
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = noise2(v.x * 2.6 / r * 0.45 + seed + 9, v.y * 2.6 / r * 0.45 + v.z * 1.3 / r + 20) * 0.34 + 0.8; const d = [[0.8, 0.5, 0.3], [-0.6, 0.6, 0.5], [0.1, -0.4, 0.9], [-0.3, 0.2, -0.93]]; let k = n; for (const a of d) { const t = (v.x * a[0] + v.y * a[1] + v.z * a[2]) / r; if (t * k > 0.72) k = 0.72 / t; } v.multiplyScalar(Math.min(k, 1)); p.setXYZ(i, v.x, v.y * sy, v.z); }
  q.computeVertexNormals(); q.translate(0, r, 0); g.add(q, c);
}
/** Pitched roof with its ridge along X. */
function roof(g: Geo, w: number, y: number, d: number, h: number, over: number, su: Surf, t = 0.14) { const z = d / 2 + over, sl = h / (d / 2); g.prism([[-z, y - over * sl], [0, y + h], [z, y - over * sl], [z, y - over * sl + t], [0, y + h + t], [-z, y - over * sl + t]], 0, w + over * 2, su, 0.02); }
function window_(g: Geo, x: number, y: number, z: number, w: number, h: number, face: 'z' | 'x', sg: number, frame = WHITE, lod = false) {
  const bx = (dx: number, dy: number, o: number, ww: number, hh: number, t: number, su: Surf) => face === 'z' ? g.box(x + dx, y + dy, z + sg * o, ww, hh, t, su, 0.001) : g.box(x + sg * o, y + dy, z + dx, t, hh, ww, su, 0.001);
  if (lod) { bx(0, 0, 0.01, w + 0.12, h + 0.12, 0.05, frame); for (const k of [-1, 1]) { const c = k * (w / 4 + 0.01), a = w / 4 - 0.025, b = h / 2 - 0.025, q = ([dx, dy]: number[]) => face === 'z' ? g.v(x + dx, y + dy, z + sg * 0.05, 0, 0, sg, PANE) : g.v(x + sg * 0.05, y + dy, z + dx, sg, 0, 0, PANE), P = [[c - a, -b], [c + a, -b], [c + a, b], [c - a, b]]; if ((face === 'z') !== (sg > 0)) P.reverse(); const i = P.map(q); g.quad(i[0], i[1], i[2], i[3]); } return; }
  bx(0, 0, 0.0, w, h, 0.06, PANE); for (const k of [-1, 1]) { bx(k * w / 2, 0, 0.03, 0.08, h + 0.08, 0.1, frame); bx(0, k * h / 2, 0.03, w + 0.08, 0.08, 0.1, frame); } bx(0, 0, 0.03, 0.05, h, 0.08, frame); bx(0, h * 0.14, 0.03, w, 0.045, 0.08, frame); bx(0, -h / 2 - 0.07, 0.08, w + 0.25, 0.07, 0.2, CONC);
}
export function houseGeo(v = 0, lod = false): Geo {
  const g = new Geo(); g.plain = lod; const W = 10, D = 8, wall: Surf = T(0xffffff, 0.93, 0.35), E = 4.7;
  g.box(0, 0.2, 0, W + 0.1, 0.5, D + 0.1, v ? CONC : BRICK, 0.001); g.prism([[-D / 2, 0.4], [D / 2, 0.4], [D / 2, E], [0, 6.75], [-D / 2, E]], 0, W, wall, 0.02); roof(g, W, E, D, 2.12, 0.32, v ? SLATE : TILE);

  both((k) => { g.box(0, E - 0.28, k * (D / 2 + 0.33), W + 0.6, 0.1, 0.12, DGREY, 0.001); if (!lod) g.rod([k * (W / 2 - 0.15), 0.3, D / 2 + 0.07], [k * (W / 2 - 0.15), E - 0.25, D / 2 + 0.1], 0.045, DGREY, 6); g.prism([[-D / 2 - 0.3, E - 0.28], [0, 6.84], [D / 2 + 0.3, E - 0.28], [D / 2 + 0.3, E - 0.1], [0, 7.0], [-D / 2 - 0.3, E - 0.1]], k * (W / 2 + 0.33), 0.05, WHITE, 0.004); });
  for (const k of [1, -1]) { for (const x of [-3.2, 3.2]) { window_(g, x, 1.65, k * D / 2, 1.5, 1.25, 'z', k, WHITE, lod); window_(g, x, 3.75, k * D / 2, 1.3, 1.1, 'z', k, WHITE, lod); } window_(g, 0, 3.75, k * D / 2, 1, 1.1, 'z', k, WHITE, lod); window_(g, k * W / 2, 3.7, 0, 1.1, 1.1, 'x', k, WHITE, lod); window_(g, k * W / 2, 1.65, -1.6, 1.2, 1.2, 'x', k, WHITE, lod); }
  g.box(0, 1.42, D / 2 + 0.02, 1.0, 2.05, 0.08, s(v ? 0x2f5d4a : 0x7a2f28, 0.5), 0.01); g.box(0, 2.0, D / 2 + 0.07, 0.5, 0.45, 0.02, PANE, 0.001); g.box(0, 1.42, D / 2, 1.2, 2.2, 0.06, WHITE, 0.001); g.box(0.38, 1.35, D / 2 + 0.09, 0.05, 0.12, 0.05, CHROME, 0.01); g.box(0, 0.28, D / 2 + 0.55, 1.7, 0.2, 1, CONC, 0.01); g.prism([[D / 2, 2.75], [D / 2 + 0.95, 2.6], [D / 2 + 0.95, 2.68], [D / 2, 2.95]], 0, 1.9, v ? SLATE : TILE, 0.01); both((k) => g.box(k * 0.82, 1.45, D / 2 + 0.85, 0.09, 2.35, 0.09, WHITE, 0.005));
  g.box(-3.4, 6.35, -0.6, 0.9, 1.3 - 0.3, 0.6, BRICK, 0.01); if (!lod) both((k) => g.rod([-3.4 + k * 0.2, 6.8, -0.6], [-3.4 + k * 0.2, 7.0, -0.6], 0.11, s(0xb5683f), 8)); return g;
}
function shedGeo(): Geo {
  const g = new Geo(), p = PROPS.shed.half, W = p[0] * 2, D = p[2] * 2; for (let i = 0; i < 12; i++) { const c = i % 2 ? 0x7d6a4e : 0x867255; for (const k of [1, -1]) g.box(lerp(-W / 2 + 0.125, W / 2 - 0.125, i / 11), 0.95, k * (D / 2 - 0.02), 0.245, 1.9, 0.04, s(c, 0.92), 0.008); }
  both((k) => { for (let i = 0; i < 10; i++) { const z = lerp(-D / 2 + 0.125, D / 2 - 0.125, i / 9); g.box(k * (W / 2 - 0.02), 0.95 + 0.22 * (1 - Math.abs(z) / (D / 2)), z, 0.04, 1.9 + 0.44 * (1 - Math.abs(z) / (D / 2)), 0.245, s(i % 2 ? 0x7d6a4e : 0x867255, 0.92), 0.008); } });
  roof(g, W, 1.85, D, 0.48, 0.12, s(0x3f4a44, 0.9), 0.05); g.box(-0.35, 0.92, D / 2 + 0.02, 0.85, 1.75, 0.04, s(0x66553c, 0.9), 0.01); for (const y of [0.35, 1.45]) g.box(-0.35, y, D / 2 + 0.05, 0.8, 0.09, 0.02, WOOD2, 0.005); g.box(-0.03, 0.95, D / 2 + 0.06, 0.05, 0.1, 0.04, GREY, 0.008); window_(g, 0.8, 1.25, D / 2, 0.55, 0.5, 'z', 1, WOOD2); return g;
}
function truckGeo(): Geo {
  const g = new Geo(), B = TRUCK_BED, cab = T(0xffffff, 0.35, 0.8), x = 1.22;
  g.box(0, 0.78, -0.2, 0.9, 0.24, 7.3, BLACK, 0.02); both((k) => { for (const z of [2.75, -1.5, -2.75]) { wheel(g, k * (z > 0 ? 1.04 : 0.98), 0.5, z, 0.5, z > 0 ? 0.3 : 0.5, s(0xc9c6bb, 0.5, 0.2, 1.2)); if (z < 0) g.prism(Array.from({ length: 9 }, (_, i) => [z + Math.cos(i / 8 * 3.14) * 0.6, 0.55 + Math.sin(i / 8 * 3.14) * 0.52] as [number, number]).concat(Array.from({ length: 9 }, (_, i) => [z + Math.cos((8 - i) / 8 * 3.14) * 0.56, 0.55 + Math.sin((8 - i) / 8 * 3.14) * 0.48] as [number, number])), k * 0.98, 0.52, BLACK, 0.004); }
    g.rod([k * 0.95, 0.72, 0.1], [k * 0.95, 0.72, 1.2], 0.27, GREY, 14); g.box(k * 1.0, 0.5, 2.0 - 0.7, 0.3, 0.1, 0.1, BLACK); });
  // cab
  g.prism([[1.45, 0.75], [3.82, 0.75], [3.88, 0.95], [3.88, 1.75], [3.72, 2.8], [3.5, 2.95], [1.6, 2.95], [1.45, 2.85]], 0, 2.4, cab, 0.06); g.prism([[3.885, 1.82], [3.74, 2.72], [3.77, 2.74], [3.915, 1.82]], 0, 2.1, GLASS, 0.005);
  both((k) => { g.prism([[2.1, 1.75], [3.55, 1.75], [3.45, 2.6], [2.1, 2.6]], k * 1.2, 0.02, GLASS, 0.004); g.box(k * 1.212, 1.28, 2.05, 0.012, 1.0, 0.02, BLACK, 0.002); g.box(k * 1.215, 1.5, 2.25, 0.03, 0.05, 0.2, BLACK, 0.008); g.box(k * 1.22 , 2.25, 3.9 - 0.08, 0.1, 0.5, 0.2, BLACK, 0.03); g.box(k * 0.85, 1.0, 3.88, 0.42, 0.2, 0.06, s(0xf2f2ea, 0.1, 0, 0.1), 0.02); g.box(k * 1.12, 1.0, 3.87, 0.1, 0.2, 0.06, s(0xe07a12, 0.3), 0.01); g.box(k * 1.0, 0.95, -3.86, 0.34, 0.14, 0.05, s(0xa01810, 0.3), 0.01);
    g.prism([[2.15, 0.75], [2.25, 1.02], [2.5, 1.16], [3.0, 1.16], [3.25, 1.02], [3.35, 0.75]], k * 1.19, 0.07, BLACK, 0.01); });
  g.box(0, 1.25, 3.9, 1.9, 0.34, 0.03, BLACK, 0.01); for (let i = 0; i < 4; i++) g.box(0, 1.13 + i * 0.08, 3.915, 1.8, 0.02, 0.02, GREY, 0.003); g.box(0, 0.62, 3.86, 2.4, 0.3, 0.12, DGREY, 0.03); g.box(0, 3.0, 3.1, 1.7, 0.1, 0.16, BLACK, 0.02); both((k) => g.rod([k * 0.6, 3.05, 3.1], [k * 0.6, 3.17, 3.1], 0.07, s(0xe8710a, 0.25), 10, 0.06));
  // tipper body, hollow
  const bed = s(0x5d6468, 0.5, 0.35, 1), L = B.z[1] - B.z[0], cz = (B.z[0] + B.z[1]) / 2, hh = B.rim - B.floor; g.box(0, B.floor - 0.06, cz, 2.44, 0.12, L + 0.1, bed, 0.01); both((k) => { g.box(k * (B.x[1] + 0.035), B.floor + hh / 2 - 0.03, cz, 0.07, hh + 0.06, L + 0.1, bed, 0.01); g.box(k * (B.x[1] + 0.04), B.rim - 0.03, cz, 0.12, 0.09, L + 0.12, bed, 0.015); for (let i = 0; i < 6; i++) g.box(k * (x), B.floor + hh / 2 - 0.06, lerp(B.z[0] + 0.3, B.z[1] - 0.3, i / 5), 0.06, hh - 0.06, 0.09, bed, 0.01); });
  g.box(0, B.floor + hh / 2, B.z[1] + 0.04, 2.4, hh + 0.06, 0.07, bed, 0.01); g.prism([[B.z[1], B.rim + 0.02], [B.z[1] + 0.08, B.rim + 0.02], [B.z[1] + 0.08, B.rim + 0.35], [B.z[1] + 0.55, B.rim + 0.62], [B.z[1] + 0.55, B.rim + 0.66], [B.z[1], B.rim + 0.38]], 0, 2.3, bed, 0.008); g.box(0, B.floor + hh / 2 - 0.04, B.z[0] - 0.04, 2.36, hh, 0.07, bed, 0.01); for (const q of [-0.7, 0, 0.7]) g.box(q, B.floor + hh / 2 - 0.04, B.z[0] - 0.08, 0.08, hh - 0.1, 0.05, bed, 0.01);
  g.decal([0, 0.72, -3.9 + 0.02], [-0.26, 0, 0], [0, 0.07, 0], DECAL.plate, s(0xffffff)); g.decal([0, B.floor + 0.2, B.z[0] - 0.108], [-1.0, 0, 0], [0, 0.07, 0], DECAL.hazard, s(0xffffff)); return g;
}
function carGeo(): Geo {
  const g = new Geo(), b = T(0xffffff, 0.28, 0.4); g.prism([[-2.05, 0.3], [2.03, 0.27], [2.08, 0.5], [2.0, 0.72], [1.15, 0.86], [-1.9, 0.9], [-2.07, 0.78], [-2.08, 0.45]], 0, 1.74, b, 0.07); g.prism([[1.05, 0.86], [0.35, 1.38], [-1.15, 1.42], [-1.75, 0.9]], 0, 1.42, GLASS, 0.06); g.prism([[0.38, 1.355], [0.3, 1.4], [-1.1, 1.44], [-1.25, 1.38]], 0, 1.36, b, 0.03);
  both((k) => { for (const z of [1.3, -1.28]) { wheel(g, k * 0.78, 0.33, z, 0.33, 0.21, s(0xb9bcbd, 0.35, 0.7), 16); g.prism(Array.from({ length: 11 }, (_, i) => [z + Math.cos(i * 0.314) * 0.4, 0.32 + Math.sin(i * 0.314) * 0.4] as [number, number]), k * 0.865, 0.025, BLACK, 0.003); } g.prism([[-0.35, 0.9], [-0.42, 1.38], [-0.34, 1.38], [-0.27, 0.9]], k * 0.705, 0.03, b, 0.005); g.box(k * 0.66, 0.62, 2.02, 0.34, 0.13, 0.08, s(0xf1f3f0, 0.08, 0, 0.05), 0.03); g.box(k * 0.66, 0.72, -2.06, 0.32, 0.14, 0.06, s(0xa3150f, 0.2), 0.02); g.box(k * 0.92, 0.95, 0.72, 0.16, 0.11, 0.1, b, 0.03); g.box(k * 0.872, 0.7, -0.15, 0.01, 0.025, 0.16, DGREY, 0.003); });
  g.box(0, 0.42, 2.06, 1.0, 0.16, 0.05, BLACK, 0.01); g.decal([0, 0.5, -2.1], [-0.25, 0, 0], [0, 0.06, 0], DECAL.plate, s(0xffffff)); return g;
}
export function propGeo(k: PropKind): Geo {
  const g = new Geo(), [hx, hy, hz] = PROPS[k].half;
  switch (k) {
    case 'truck': return truckGeo(); case 'car': return carGeo(); case 'house': return houseGeo(0); case 'shed': return shedGeo();
    case 'cone': { g.box(0, 0.02, 0, 0.4, 0.04, 0.4, BLACK, 0.01); const at = (y: number) => lerp(0.14, 0.03, y / 0.74); for (const [a, b, c] of [[0.04, 0.26, ORANGE], [0.26, 0.4, WHITE], [0.4, 0.52, ORANGE], [0.52, 0.62, WHITE], [0.62, 0.74, ORANGE]] as [number, number, Surf][]) g.rod([0, a, 0], [0, b, 0], at(a), c, 14, at(b), b > 0.7); return g; }
    case 'barrier': { for (let i = 0; i < 2; i++) { const y = 0.42 + i * 0.36; for (let j = 0; j < 8; j++) g.box(-0.875 + j * 0.25, y, 0, 0.25, 0.22, 0.05, j % 2 ? ORANGE : WHITE, 0.002); } both((q) => { g.box(q * 0.8, 0.5, 0, 0.07, 0.98, 0.07, DGREY, 0.008); g.box(q * 0.8, 0.05, 0, 0.16, 0.1, 0.5, BLACK, 0.02); }); return g; }
    case 'pipe': { const c = s(0x9c9a92, 0.9); g.lathe([[-hx, hy - 0.05], [-hx, hy], [hx - 0.22, hy], [hx - 0.2, hy], [hx, hy], [hx, hy - 0.05]], c, 24, 0, hy, 0); g.lathe([[hx - 0.18, hy - 0.05], [-hx, hy - 0.05]], s(0x4c4a46, 0.95), 24, 0, hy, 0); for (const x of [-1.2, 1.2]) g.lathe([[x - 0.03, hy - 0.001], [x + 0.03, hy - 0.001]], s(0x3f6f95), 24, 0, hy, 0); return g; }
    case 'pallet': { palletBase(g, hx, hz); const r = rng(3); for (let y = 0; y < 4; y++) for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) g.box(-0.29 + i * 0.58, DECK + 0.076 + y * 0.156, -0.24 + j * 0.48, 0.55, 0.148, 0.46, s([0xcfc6ae, 0xc4bba2, 0xd6cfba][(r() * 3) | 0], 0.95), 0.03); return g; }
    case 'boulder': rock(g, 0.45, 2, s(0x8b867d, 0.95)); return g;
    case 'barrel': { const c = s(0x2e5f8f, 0.45, 0.3); g.lathe([[-hx, 0], [-hx, hy * 0.92], [-hx + 0.02, hy], [-0.16, hy * 0.97], [-0.14, hy], [-0.12, hy * 0.97], [0.12, hy * 0.97], [0.14, hy], [0.16, hy * 0.97], [hx - 0.02, hy], [hx, hy * 0.92], [hx, 0]], c, 20, 0, hy, 0); g.rod([hx - 0.005, hy + 0.17, 0], [hx + 0.01, hy + 0.17, 0], 0.035, GREY, 8); return g; }
    case 'log': { g.lathe([[-hx, 0], [-hx, hy * 0.9]], s(0xcaa06a, 0.9), 14, 0, hy, 0); g.lathe([[-hx, hy * 0.96], [-0.5, hy], [0.6, hy * 0.97], [hx, hy * 0.92]], s(0x5f4a34, 0.98), 14, 0, hy, 0); g.lathe([[hx, hy * 0.9], [hx, 0]], s(0xcaa06a, 0.9), 14, 0, hy, 0); g.rod([0.5, hy + 0.1, 0.1], [0.58, hy + 0.17, 0.24], 0.05, s(0x5f4a34, 0.98), 8, 0.035); return g; }
    case 'trench_box': { const c = s(0xc9a227, 0.55, 0.2, 1); both((q) => { g.box(0, hy, q * (hz - 0.05), hx * 2, hy * 2, 0.08, c, 0.01); for (const y of [0.2, 0.8, 1.4]) g.box(0, y, q * (hz - 0.005) - q * 0.001, hx * 2, 0.1, 0.02, c, 0.004); for (const y of [0.45, 1.2]) g.rod([q * (hx - 0.25), y, -hz + 0.06], [q * (hx - 0.25), y, hz - 0.06], 0.055, GREY, 12); }); return g; }
    case 'concrete_block': { g.box(0, hy, 0, hx * 2, hy * 2, hz * 2, CONC, 0.035); both((q) => g.tube([[q * 0.35 - 0.09, hy * 2 - 0.02, 0], [q * 0.35 - 0.07, hy * 2 + 0.06, 0], [q * 0.35 + 0.07, hy * 2 + 0.06, 0], [q * 0.35 + 0.09, hy * 2 - 0.02, 0]], 0.014, s(0x7b4a2c, 0.8, 0.4), 8, 5)); return g; }
    case 'fence': { both((q) => g.box(q * (hx - 0.05), hy, 0, 0.1, hy * 2, 0.1, WOOD2, 0.001)); for (const y of [0.3, 0.64, 0.98]) g.box(0, y, 0.0, hx * 2, 0.11, 0.035, WOOD, 0.001); return g; }
    case 'portaloo': { const c = s(0x2a7d86, 0.55), e = s(0x1f646c, 0.6); g.box(0, 0.08, 0, 1.1, 0.14, 1.1, BLACK, 0.01); g.box(0, 1.1, 0, 1.04, 1.95, 1.04, c, 0.03); for (const q of [-0.3, 0, 0.3]) { both((k) => g.box(k * 0.525, 1.1, q, 0.02, 1.7, 0.1, e, 0.006)); g.box(q, 1.1, -0.525, 0.1, 1.7, 0.02, e, 0.006); } g.box(0, 1.08, 0.525, 0.8, 1.8, 0.03, e, 0.01); g.box(0.3, 1.1, 0.55, 0.05, 0.16, 0.03, WHITE, 0.01); g.prism([[-0.55, 2.06], [0.55, 2.06], [0.4, 2.25], [-0.4, 2.25]], 0, 1.1, WHITE, 0.03); g.rod([-0.38, 1.9, -0.4], [-0.38, 2.3, -0.4], 0.05, BLACK, 8); return g; }
    case 'sign': { both((q) => g.box(q * 0.3, hy * 0.7, 0, 0.05, hy * 1.4, 0.04, GREY, 0.006)); g.box(0, 1.52, 0.01, 0.8, 0.95, 0.03, s(0xf0a31a, 0.5), 0.004); g.box(0, 1.52, 0.027, 0.72, 0.87, 0.006, BLACK, 0.002); g.box(0, 1.52, 0.032, 0.68, 0.83, 0.006, s(0xf5b022, 0.5), 0.002); g.prism([[0.036, 1.3], [0.04, 1.3], [0.04, 1.44], [0.036, 1.44]], 0, 0.5, BLACK, 0.001); g.rod([0.03, 1.72, 0.03], [0.03, 1.72, 0.042], 0.055, BLACK, 10); g.in(0.0, 1.57, 0.038, 0, 0, 0.5, () => g.box(0, 0, 0, 0.08, 0.28, 0.008, BLACK, 0.001)); return g; }
    case 'lamp': { g.rod([0, 0, 0], [0, 0.35, 0], 0.1, DGREY, 12); g.rod([0, 0.35, 0], [0, 5.9, 0], 0.06, GREY, 12, 0.045); g.tube([[0, 5.8, 0], [0, 6.0, 0.25], [0, 5.98, 0.8]], 0.035, GREY, 8, 7); g.box(0, 5.95, 1.0, 0.24, 0.09, 0.55, DGREY, 0.02); g.box(0, 5.9, 1.02, 0.18, 0.02, 0.42, { c: 0xfff2d8, r: 0.3, e: 1, d: 0 }, 0.004); return g; }
    case 'hydrant': { const c = s(0xb52a20, 0.45); g.rod([0, 0, 0], [0, 0.06, 0], 0.15, c, 14); g.rod([0, 0.06, 0], [0, 0.6, 0], 0.095, c, 14); sphere(g, 0, 0.6, 0, 0.11, c, 1); g.rod([0, 0.68, 0], [0, 0.79, 0], 0.03, GREY, 6); g.rod([-0.15, 0.45, 0], [0.15, 0.45, 0], 0.055, GREY, 10); g.rod([0, 0.42, 0], [0, 0.42, 0.15], 0.065, GREY, 10); return g; }
    case 'buried_pipe': { const c = s(0xd9721f, 0.6); g.lathe([[-hx, 0], [-hx, hy], [hx, hy], [hx, 0]], c, 18, 0, hy, 0); for (const x of [-2, 0, 2]) g.lathe([[x - 0.1, hy + 0.0], [x - 0.1, hy + 0.02], [x + 0.1, hy + 0.02], [x + 0.1, hy]], s(0xb85c14, 0.6), 18, 0, hy, 0); return g; }
    case 'buried_cable': { g.lathe([[-hx, 0], [-hx, hy], [hx, hy], [hx, 0]], s(0xb51e1e, 0.55), 12, 0, hy, 0); for (let i = 0; i < 12; i++) g.lathe([[-2.8 + i * 0.5, hy + 0.002], [-2.72 + i * 0.5, hy + 0.002]], s(0xf0c419), 12, 0, hy, 0); return g; }
    case 'bricks': { const r = rng(8); palletBase(g, hx, hz); for (let y = 0; y < 7; y++) for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) { if (i > 0 && i < 3 && j > 0 && j < 7 && y < 6) continue; const t = y % 2, a = -0.36 + i * 0.24, b = -0.42 + j * 0.12; g.box(t ? b : a, DECK + 0.036 + y * 0.0745, t ? a : b, t ? 0.112 : 0.232, 0.07, t ? 0.232 : 0.112, s([0xa5563a, 0xb0603f, 0x964a33][(r() * 3) | 0], 0.95, 0, 0.3), 0.001); } both((q) => g.box(q * 0.25, DECK + 0.262, 0, 0.02, 0.52, 1.0, s(0x2c6f4a, 0.5), 0.001)); return g; }
    case 'container': { const c = T(0xffffff, 0.55, 0.9), n = 20; both((q) => { const pts: [number, number][] = []; for (let i = 0; i <= n; i++) { const z = lerp(-2.9, 2.9, i / n), o = i % 2 ? 0 : 0.04; pts.push([z - 0.05, o], [z + 0.05, o]); } for (let i = 0; i + 1 < pts.length; i++) { const [z0, o0] = pts[i], [z1, o1] = pts[i + 1], dz = z1 - z0, d = (o1 - o0) * q, l = Math.hypot(dz, d) || 1, X = (o: number) => q * (hx - 0.05 + o); const a = g.v(X(o0), 0.15, z0, q * dz / l, 0, -Math.abs(d) / l * Math.sign(o1 - o0), c), b = g.v(X(o1), 0.15, z1, q * dz / l, 0, -Math.abs(d) / l * Math.sign(o1 - o0), c), e = g.v(X(o1), 2.5, z1, q * dz / l, 0, -Math.abs(d) / l * Math.sign(o1 - o0), c), f = g.v(X(o0), 2.5, z0, q * dz / l, 0, -Math.abs(d) / l * Math.sign(o1 - o0), c); g.quad(a, b, e, f); } for (const z of [-hz + 0.07, hz - 0.07]) g.box(q * (hx - 0.07), hy, z, 0.14, hy * 2, 0.14, c, 0.015); g.box(q * (hx - 0.05), 2.53, 0, 0.1, 0.13, 5.9, c, 0.01); g.box(q * (hx - 0.05), 0.1, 0, 0.1, 0.18, 5.9, c, 0.01); });
      g.box(0, 2.54, 0, 2.3, 0.05, 5.9, c, 0.01); g.box(0, 1.3, -hz + 0.06, 2.2, 2.4, 0.05, c, 0.01); both((q) => { g.box(q * 0.55, 1.3, hz - 0.06, 1.05, 2.35, 0.05, c, 0.015); for (const d of [0.25, 0.8]) g.rod([q * d, 0.15, hz - 0.01], [q * d, 2.45, hz - 0.01], 0.02, GREY, 6); g.box(q * 0.4, 1.15, hz + 0.0, 0.3, 0.05, 0.03, GREY, 0.006); }); g.box(0, 0.08, hz - 0.07, 2.3, 0.16, 0.1, c, 0.01); g.box(0, 2.52, hz - 0.07, 2.3, 0.14, 0.1, c, 0.01); g.box(0, 0.12, 0, 2.3, 0.05, 5.9, DGREY, 0.001); return g; }
    case 'wall': { const r = rng(6); g.box(0, 0.94, 0, 4, 1.88, 0.24, s(0x5e5a53, 0.98), 0.001); for (let y = 0; y < 7; y++) { let x = -2; while (x < 1.98) { const w = Math.min(2 - x, 0.3 + r() * 0.35); if (w > 0.06) g.box(x + w / 2, 0.13 + y * 0.265, 0, w - 0.02, 0.25, 0.3, s([0x8d887c, 0x9a9486, 0x7f7a70, 0xa39a88][(r() * 4) | 0], 0.97), 0.02); x += w; } } g.box(0, 1.94, 0, 4, 0.12, 0.3, CONC, 0.02); return g; }
    default: return g;
  }
}

// ---- scenery
export const SCENERY: Record<string, () => Geo> = {
  houseB: () => houseGeo(1, true), houseA: () => houseGeo(0, true),
  church: () => { const g = new Geo(), st = s(0xa59d8c, 0.95); g.box(0, 3, 0, 18, 6, 9, st, 0.02); roof(g, 18, 6, 9, 4.5, 0.3, SLATE); g.box(-11, 6.5, 0, 5, 13, 5, st, 0.03); g.rod([-11, 13, 0], [-11, 22, 0], 3.3, SLATE, 4, 0.05); for (const k of [-1, 1]) for (let i = 0; i < 5; i++) { g.box(-6 + i * 3.4, 3.2, k * 4.52, 1, 2.8, 0.1, PANE, 0.01); g.box(-4.3 + i * 3.4, 2.2, k * 4.8, 0.6, 4.4, 0.8, st, 0.02); } g.box(-11, 10.5, 0, 5.1, 1.8, 1.2, DGREY, 0.01); g.box(-11, 10.5, 0, 1.2, 1.8, 5.1, DGREY, 0.01); return g; },
  barn: () => { const g = new Geo(), c = T(0xffffff, 0.8, 0.5); g.prism([[-7, 0], [7, 0], [7, 5], [0, 8], [-7, 5]], 0, 20, c, 0.02); roof(g, 20, 5, 14, 3, 0.4, s(0x7c8078, 0.6, 0.3)); for (let i = 0; i < 10; i++) for (const k of [-1, 1]) g.box(-9 + i * 2, 2.5, k * 7.02, 0.12, 5, 0.1, s(0x6b6f68), 0.001); for (const k of [-1, 1]) { g.box(k * 10.02, 2.2, 0, 0.1, 4.4, 5, DGREY, 0.01); g.box(k * 10.06, 2.2, 0, 0.1, 4.4, 0.15, WHITE, 0.01); } return g; },
  silo: () => { const g = new Geo(), c = s(0xb9bdbb, 0.4, 0.5); g.rod([0, 0, 0], [0, 11, 0], 2.2, c, 20); g.rod([0, 11, 0], [0, 12.8, 0], 2.25, c, 20, 0.3); for (let i = 1; i < 9; i++) g.rod([0, i * 1.25, 0], [0, i * 1.25 + 0.08, 0], 2.25, s(0x8f9492, 0.5, 0.5), 20, 2.25, false); g.box(2.3, 5.5, 0, 0.12, 11, 0.5, DGREY, 0.01); return g; },
  bale: () => { const g = new Geo(), c = s(0xc2a457, 0.98); g.lathe([[-0.6, 0], [-0.6, 0.7], [0.6, 0.7], [0.6, 0]], c, 16, 0, 0.7, 0); return g; },
  crusher: () => { const g = new Geo(), c = s(0xb58a2c, 0.7, 0.2, 1.2), d = s(0x6d7274, 0.7, 0.3, 1.2); g.box(0, 7, 0, 7, 6, 6, c, 0.05); g.prism([[-4.2, 13.2], [4.2, 13.2], [2.8, 10], [-2.8, 10]], 0, 7.6, d, 0.03); for (const x of [-3, 3]) for (const z of [-2.5, 2.5]) g.box(x, 2, z, 0.4, 4.2, 0.4, d, 0.02); g.in(0, 2.2, 9, -0.32, 0, 0, () => { g.box(0, 2, 2, 1.4, 0.3, 20, d, 0.02); g.box(0, 2.2, 2, 1.1, 0.12, 20, BLACK, 0.01); both((k) => g.box(k * 0.7, 2.6, 2, 0.06, 0.6, 20, c, 0.01)); }); g.box(0, 3, 15, 0.3, 7, 0.3, d, 0.02); for (let i = 0; i < 4; i++) g.box(3.53, 5.2 + i * 1.3, 0, 0.1, 0.5, 4, PANE, 0.01); g.box(4.4, 4.6, 0, 1.6, 0.1, 6, d, 0.01); both((k) => g.box(5.15, 5.1, k * 2.9, 0.06, 1, 0.06, WHITE, 0.01)); g.box(5.15, 5.6, 0, 0.06, 0.06, 6, WHITE, 0.01); return g; },
  rock: () => { const g = new Geo(); rock(g, 1.6, 5, s(0x8d877b, 0.96), 0.72); return g; },
  lighthouse: () => { const g = new Geo(); for (let i = 0; i < 5; i++) g.rod([0, i * 4, 0], [0, i * 4 + 4, 0], lerp(3.2, 1.9, i / 5), i % 2 ? s(0xb8342a, 0.6) : WHITE, 20, lerp(3.2, 1.9, (i + 1) / 5)); g.rod([0, 20, 0], [0, 20.4, 0], 2.7, DGREY, 20); g.rod([0, 20.4, 0], [0, 22.8, 0], 1.4, { c: 0xfff3cf, r: 0.2, e: 1, d: 0 }, 12); g.rod([0, 22.8, 0], [0, 24.4, 0], 1.8, s(0xb8342a, 0.6), 16, 0.1); return g; },
  boat: () => { const g = new Geo(), c = T(0xffffff, 0.45, 0.4); g.prism([[-4.5, 0], [3.5, 0], [5.5, 1.9], [3, 1.6], [-4.8, 1.5]], 0, 2.9, c, 0.5); g.box(0, 2.3, -1.2, 1.8, 1.8, 2.2, WHITE, 0.08); g.box(0, 2.6, -1.2, 1.85, 0.6, 2.25, GLASS, 0.03); g.rod([0, 2, 1], [0, 6, 1], 0.07, WOOD, 6); return g; },
  pylon: () => { const g = new Geo(), c = s(0x8d9294, 0.5, 0.5); for (const x of [-1, 1]) for (const z of [-1, 1]) g.rod([x * 2.4, 0, z * 2.4], [x * 0.5, 22, z * 0.5], 0.11, c, 4); for (let i = 0; i < 6; i++) { const y = i * 3.6, w = lerp(2.4, 0.5, y / 22), w2 = lerp(2.4, 0.5, (y + 3.6) / 22); both((k) => { g.rod([-w, y, k * w], [w2, y + 3.6, k * w2], 0.06, c, 4); g.rod([k * w, y, -w], [k * w2, y + 3.6, w2], 0.06, c, 4); }); } for (const y of [16.5, 19.5, 22]) { g.box(0, y, 0, 9 - (y - 16) * 0.5, 0.2, 0.25, c, 0.01); both((k) => g.rod([k * 4, y - 0.9, 0], [k * 4, y, 0], 0.08, s(0x6b7a80), 5)); } return g; },
  gantry: () => { const g = new Geo(); both((k) => g.box(k * 8.2, 3.3, 0, 0.3, 6.6, 0.3, GREY, 0.02)); g.box(0, 6.5, 0, 16.6, 0.5, 0.3, GREY, 0.02); both((k) => { g.box(k * 4, 7.1, k * 0.22, 6, 2.3, 0.1, s(0x1f5b3a, 0.5), 0.02); g.box(k * 4, 7.5, k * 0.28, 4.5, 0.22, 0.02, WHITE, 0.002); g.box(k * 4.6, 6.9, k * 0.28, 3.2, 0.22, 0.02, WHITE, 0.002); }); return g; },
  rail: () => { const g = new Geo(), c = s(0xa9adae, 0.4, 0.6); g.plain = true; g.prism([[-0.05, 0.45], [0.0, 0.52], [-0.05, 0.6], [0.0, 0.68], [-0.05, 0.75], [-0.1, 0.6]], 0, 4, c, 0.002); for (const x of [-1, 1]) g.box(x, 0.35, -0.12, 0.1, 0.75, 0.14, c, 0.005); return g; },
  fenceRun: () => propGeo('fence'), lampPost: () => propGeo('lamp'), car: () => carGeo(),
};

const ORDER: PropKind[] = Object.keys(PROPS) as PropKind[]; const PAINTS: Partial<Record<PropKind, number[]>> = { truck: [0xb23a2c, 0x2f6ea5, 0xe0dccf], car: [0x7f9aa8, 0xa8413a, 0xd8d6cf, 0x46604a, 0x2e3a4a], house: [0xe6dcc4, 0xd8c7a8, 0xeee9dd, 0xc9b9a0], container: [0x2f6a7e, 0xa84a2c, 0x6a7a3c] };
const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), tc = new THREE.Color();
interface Batch { kind: PropKind; idx: number[]; meshes: THREE.InstancedMesh[]; last: Float32Array }
export class Props {
  group = new THREE.Group(); surf; private cache = new Map<PropKind, THREE.BufferGeometry>(); private batches: Batch[] = []; private loads: { i: number; mesh: THREE.Mesh; vol: number; col: THREE.Color; want: THREE.Color }[] = []; lamps: THREE.Vector3[] = [];
  constructor(decals: THREE.Texture, private fol: Foliage, private soilMat: () => THREE.MeshStandardMaterial) { this.surf = surfMaterial({ decals, paintFromInstance: true }); this.surf.u.uDirt.value = 0.28; }
  /** Soft contact darkening under anything box-like, so props sit on the ground beyond the sun-shadow box too. */
  private blobs: THREE.InstancedMesh | null = null; private blobOf: { i: number; b: THREE.Box3 }[] = [];
  private blobMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    vertexShader: 'varying vec2 vU; varying vec2 vS; varying float vA; void main(){ vU = position.xz * 2.; vA = instanceMatrix[1].y; vS = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz)); gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position.x, 0., position.z, 1.); gl_Position.z -= .00002 * gl_Position.w; }',
    fragmentShader: 'varying vec2 vU; varying vec2 vS; varying float vA; void main(){ vec2 e = (1. - abs(vU)) * vS * .5 / .55; e = clamp(e, 0., 1.); e = e*e*(3.-2.*e); gl_FragColor = vec4(0., 0., 0., e.x * e.y * .55 * vA); }' });
  private loadBlobs(props: readonly PropState[]) {
    if (this.blobs) { this.group.remove(this.blobs); this.blobs.geometry.dispose(); this.blobs.dispose(); this.blobs = null; } this.blobOf = [];
    props.forEach((p, i) => { const k = p.def.kind; if (k === 'tree' || k === 'lamp' || k === 'buried_cable' || k === 'buried_pipe') return; const g = this.geometry(k); if (!g.boundingBox) g.computeBoundingBox(); this.blobOf.push({ i, b: g.boundingBox! }); });
    if (!this.blobOf.length) return; const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); const m = new THREE.InstancedMesh(g, this.blobMat, this.blobOf.length); m.frustumCulled = false; m.renderOrder = 1; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); this.blobs = m;
  }
  private moveBlobs(props: readonly PropState[], T: Terrain) {
    const m = this.blobs; if (!m) return; this.blobOf.forEach(({ i, b }, j) => {
      const p = props[i]; q4.set(p.quat.x, p.quat.y, p.quat.z, p.quat.w); v3.set(0, 1, 0).applyQuaternion(q4); const up = Math.abs(v3.y), y = T.heightAt(p.pos.x, p.pos.z), lift = p.pos.y + (v3.y > 0 ? b.min.y : -b.max.y) - y, a = up > 0.94 ? clamp(1 - Math.max(0, lift) / 0.7) : 0;
      const sx = b.max.x - b.min.x + 0.5, sz = b.max.z - b.min.z + 0.5; v3.set((b.max.x + b.min.x) / 2, 0, (b.max.z + b.min.z) / 2).applyQuaternion(q4); const nx = T.heightAt(p.pos.x + 0.3, p.pos.z) - T.heightAt(p.pos.x - 0.3, p.pos.z);
      m4.makeRotationFromQuaternion(q4); const e = m4.elements; for (let c = 0; c < 3; c++) { e[c] *= sx; e[8 + c] *= sz; e[4 + c] = 0; } e[5] = a; e[12] = p.pos.x + v3.x; e[13] = y + 0.02 + Math.abs(nx) * 0.1; e[14] = p.pos.z + v3.z; if (a <= 0) { e[0] = e[1] = e[2] = 0; } m.setMatrixAt(j, m4);
    }); m.instanceMatrix.needsUpdate = true;
  }
  geometry(k: PropKind) { let g = this.cache.get(k); if (!g) this.cache.set(k, (g = propGeo(k).build())); return g; }
  load(props: readonly PropState[], biome: string, T: Terrain) {
    for (const b of this.batches) for (const m of b.meshes) { this.group.remove(m); m.dispose(); } for (const l of this.loads) { this.group.remove(l.mesh); l.mesh.geometry.dispose(); (l.mesh.material as THREE.Material).dispose(); } this.batches = []; this.loads = []; this.lamps = [];
    const by = new Map<PropKind, number[]>(); props.forEach((p, i) => { const l = by.get(p.def.kind); if (l) l.push(i); else by.set(p.def.kind, [i]); });
    for (const k of ORDER) {
      const idx = by.get(k); if (!idx) continue; const meshes: THREE.InstancedMesh[] = [];
      if (k === 'tree') { const t = this.fol.tree(biome === 'quarry' || biome === 'coast' ? 'pine' : 'broad', true); meshes.push(new THREE.InstancedMesh(t.geometry, t.material, idx.length)); }
      else meshes.push(new THREE.InstancedMesh(this.geometry(k), this.surf.mat, idx.length));
      for (const m of meshes) { m.frustumCulled = false; m.castShadow = k !== 'buried_cable' && k !== 'buried_pipe'; if (k !== 'tree') { m.customDepthMaterial = castInstanced; m.renderOrder = -1; } m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); const P = PAINTS[k]; idx.forEach((pi, j) => { let h = 0; for (const ch of props[pi].def.id) h = (h * 31 + ch.charCodeAt(0)) | 0; h = Math.abs(h); if (k === 'tree') tc.setRGB(0.42 + (h % 7) * 0.03, 0.44 + (h % 5) * 0.03, 0.42 + (h % 3) * 0.03); else tc.set(P ? P[h % P.length] : 0xffffff); m.setColorAt(j, tc); }); this.group.add(m); }
      this.batches.push({ kind: k, idx, meshes, last: new Float32Array(idx.length * 7).fill(1e9) });
      if (k === 'truck') for (const i of idx) { const g = new THREE.PlaneGeometry(1, 1, 9, 16); g.rotateX(-Math.PI / 2); const mesh = new THREE.Mesh(g, this.soilMat()); mesh.visible = false; mesh.receiveShadow = true; this.group.add(mesh); this.loads.push({ i, mesh, vol: -1, col: new THREE.Color(SOIL_HEX.topsoil), want: new THREE.Color(SOIL_HEX.topsoil) }); }
      if (k === 'lamp') for (const i of idx) { const p = props[i]; q4.set(p.quat.x, p.quat.y, p.quat.z, p.quat.w); this.lamps.push(v3.set(0, 5.7, 1).applyQuaternion(q4).add(p.pos as THREE.Vector3).clone()); }
    }
    this.loadBlobs(props); this.update(props, 0, T);
  }
  /** Tell the nearest truck what colour just landed in it. */
  landed(x: number, z: number, soil: Soil, props: readonly PropState[]) { let b = null as (typeof this.loads)[0] | null, bd = 1e9; for (const l of this.loads) { const p = props[l.i].pos, d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; b = l; } } b?.want.set(SOIL_HEX[soil]); }
  /** True if anything was moved. */
  update(props: readonly PropState[], dt: number, T: Terrain): boolean {
    let moved = false;
    for (const b of this.batches) {
      let ch = false; for (let j = 0; j < b.idx.length; j++) {
        const p = props[b.idx[j]], l = b.last, o = j * 7; if (!p) continue; const P = p.pos, Q = p.quat; if (Math.abs(l[o] - P.x) + Math.abs(l[o + 1] - P.y) + Math.abs(l[o + 2] - P.z) + Math.abs(l[o + 3] - Q.x) + Math.abs(l[o + 4] - Q.y) + Math.abs(l[o + 5] - Q.z) + Math.abs(l[o + 6] - Q.w) < 1e-4) continue;
        l[o] = P.x; l[o + 1] = P.y; l[o + 2] = P.z; l[o + 3] = Q.x; l[o + 4] = Q.y; l[o + 5] = Q.z; l[o + 6] = Q.w; ch = true; m4.compose(v3.set(P.x, P.y, P.z), q4.set(Q.x, Q.y, Q.z, Q.w), one); for (const m of b.meshes) m.setMatrixAt(j, m4);
      }
      moved ||= ch; if (ch) for (const m of b.meshes) m.instanceMatrix.needsUpdate = true;
    }
    if (moved) this.moveBlobs(props, T);
    for (const l of this.loads) {
      const p = props[l.i]; if (!p) continue; l.mesh.visible = p.loadVolume > 0.01; if (!l.mesh.visible) { l.vol = -1; l.col.copy(l.want); continue; }
      l.mesh.position.set(p.pos.x, p.pos.y, p.pos.z); l.mesh.quaternion.set(p.quat.x, p.quat.y, p.quat.z, p.quat.w); l.col.lerp(l.want, 1 - Math.exp(-dt * 2)); (l.mesh.material as THREE.MeshStandardMaterial).color.copy(l.col);
      if (Math.abs(p.loadVolume - l.vol) < 0.01) continue; l.vol = p.loadVolume;
      const B = TRUCK_BED, L = B.z[1] - B.z[0], W = B.x[1] - B.x[0], f = clamp(p.loadVolume / B.capacity, 0, 1.25), mound = 0.15 + 0.5 * Math.min(1, f), base = Math.min(B.rim - B.floor - 0.06, Math.max(0.01, p.loadVolume / (L * W) - mound * 0.42)), a = l.mesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) { const u = (i % 10) / 9, v = Math.floor(i / 10) / 16, m = Math.pow(Math.sin(Math.PI * u), 0.7) * Math.pow(Math.sin(Math.PI * clamp(v, 0, 1)), 0.6) || 0; a.setXYZ(i, lerp(B.x[0], B.x[1], u), B.floor + base + mound * m * (0.75 + 0.5 * noise2(v * 5, u * 3)) + (noise2(i * 3.3, 1) - 0.5) * 0.05, lerp(B.z[0], B.z[1], v)); }
      a.needsUpdate = true; l.mesh.geometry.computeVertexNormals(); l.mesh.geometry.computeBoundingSphere();
    }
    return moved;
  }
}
