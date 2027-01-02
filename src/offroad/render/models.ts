/** The fleet's models, generated to their VehicleSpec. Both designs are our own. Frame as in the spec: origin on the ground, +Z forward, +X left. */
import * as THREE from 'three';
import type { VehicleSpec } from '../contracts';
import { Geo, type Surf } from '../../render/geo';

const S = (c: number, r = 0.8, m = 0, d = 0.8): Surf => ({ c, r, m, d }), E = (c: number, e: number): Surf => ({ c, r: 0.2, m: 0.1, e, d: 0.35 });
const PAINT: Surf = { c: 0xffffff, r: 0.42, m: 0.15, p: 1, d: 1 }, PAINT2: Surf = { c: 0xb4b4b4, r: 0.5, m: 0.1, p: 1, d: 1 }, BLK = S(0x17181a, 0.82, 0, 1), TRIM = S(0x232527, 0.7, 0.1, 1), STEEL = S(0x4b4f53, 0.5, 0.6, 1), IRON = S(0x2b2d2f, 0.65, 0.4, 1.3), ZINC = S(0xa9adb0, 0.35, 0.85, 0.5), RUB = S(0x1b1b1c, 0.95, 0, 1.7), RED = S(0xa5261b, 0.5, 0.1, 0.6), HELM = S(0x1c1d1f, 0.7, 0, 0.1), SEAT = S(0x3a342c, 0.95, 0, 0.15), CABIN = S(0x2c2e31, 0.9, 0, 0.15), LINER = S(0x8b867b, 0.95, 0, 0.1), WOOD = S(0x85663f, 0.95, 0, 0.9), LAMP = E(0xe9eef0, 1), BARL = E(0xdfe6ea, 2), AMB = E(0xe07a12, 3), TAIL = E(0x8c1410, 4), REV = E(0xd8d8d2, 5), DIAL = E(0x1a2024, 6);
/** Off-road lettering atlas: white base at the top, as surfMaterial expects. [u0,v0,u1,v1] */
export const OFF_DECAL = { pike: [0, 0.5, 0.5, 0.66], moose: [0.5, 0.5, 1, 0.66], six: [0, 0.3, 0.25, 0.48], dial: [0.3, 0.27, 0.5, 0.47], plate: [0.55, 0.34, 0.95, 0.47], hazard: [0, 0.1, 1, 0.22] } as const;
export function offDecals(): THREE.Texture {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H * 0.3); const at = (r: readonly number[]) => [r[0] * W + 4, (1 - r[3]) * H + 3, (r[2] - r[0]) * W - 8, (r[3] - r[1]) * H - 6] as const;
  const txt = (r: readonly number[], s: string, col: string) => { const [x, y, w, h] = at(r); g.save(); g.font = '900 90px "Arial Black",Arial,sans-serif'; const m = g.measureText(s).width; g.translate(x, y + h * 0.92); g.scale(Math.min(w / m, h / 62), h / 70); g.fillStyle = col; g.fillText(s, 0, 0); g.restore(); };
  txt(OFF_DECAL.pike, 'PIKE 44', '#ece7da'); txt(OFF_DECAL.moose, 'MOOSE', '#ece7da'); txt(OFF_DECAL.six, '6x6', '#ece7da');
  { const [x, y, w, h] = at(OFF_DECAL.dial), a = x + w / 2, b = y + h / 2, q = Math.min(w, h) / 2; g.fillStyle = '#0d1012'; g.beginPath(); g.arc(a, b, q, 0, 7); g.fill(); g.strokeStyle = '#e6e2d4'; g.lineWidth = 5; for (let i = 0; i < 9; i++) { const t = 2.4 + i * 0.57; g.beginPath(); g.moveTo(a + Math.cos(t) * q * 0.68, b + Math.sin(t) * q * 0.68); g.lineTo(a + Math.cos(t) * q * 0.88, b + Math.sin(t) * q * 0.88); g.stroke(); } g.strokeStyle = '#ff7a30'; g.beginPath(); g.moveTo(a, b); g.lineTo(a - q * 0.5, b + q * 0.45); g.stroke(); }
  { const [x, y, w, h] = at(OFF_DECAL.plate); g.fillStyle = '#e6e3d6'; g.fillRect(x, y, w, h); g.fillStyle = '#22221f'; g.font = 'bold 50px Arial,sans-serif'; g.textAlign = 'center'; g.fillText('HV 07 RD', x + w / 2, y + h * 0.78, w - 20); }
  { const [x, y, w, h] = at(OFF_DECAL.hazard); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = '#d8d3c4'; g.fillRect(x, y, w, h); g.fillStyle = '#a8261a'; for (let i = -2; i < 24; i++) { const o = x + i * 52; g.beginPath(); g.moveTo(o, y + h); g.lineTo(o + 26, y + h); g.lineTo(o + 26 + h, y); g.lineTo(o + h, y); g.fill(); } g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const both = (f: (k: 1 | -1) => void) => { f(1); f(-1); };
/** Square-section strut between two points. */
const bar = (g: Geo, a: number[], b: number[], w: number, d: number, s: Surf) => { const q = (p: number[]) => [[p[0] - w / 2, p[1], p[2] - d / 2], [p[0] + w / 2, p[1], p[2] - d / 2], [p[0] + w / 2, p[1], p[2] + d / 2], [p[0] - w / 2, p[1], p[2] + d / 2]]; g.loft(q(a), q(b), s); };
/** Single window pane, four corners in order round. */
const pane = (g: Geo, q: number[][], s: Surf) => { const a = new THREE.Vector3(...q[0] as [number, number, number]), u = new THREE.Vector3(...q[1] as [number, number, number]).sub(a), v = new THREE.Vector3(...q[3] as [number, number, number]).sub(a), n = u.cross(v).normalize(), mid = q.reduce((t, p) => [t[0] + p[0] / 4, t[1] + p[1] / 4, t[2] + p[2] / 4], [0, 0, 0]); if (n.x * mid[0] + n.z * (mid[2] - g.userMid) < 0) n.negate(); const i = q.map((p) => g.v(p[0], p[1], p[2], n.x, n.y, n.z, s)); g.quad(i[0], i[1], i[2], i[3]); };
declare module '../../render/geo' { interface Geo { userMid: number } }
/** A band of plates round a wheel arch. pts are [z, y] of the opening; the lip stands proud by `out`. */
const flare = (g: Geo, pts: number[][], x0: number, x1: number, lip: number, s: Surf, k: number) => { const c = pts.reduce((t, p) => [t[0] + p[0] / pts.length, t[1] + p[1] / pts.length], [0, 0]); c[1] -= 0.35; const o = pts.map((p) => { const dx = p[0] - c[0], dy = p[1] - c[1], l = Math.hypot(dx, dy); return [p[0] + dx / l * lip, p[1] + dy / l * lip]; }); for (let i = 0; i + 1 < pts.length; i++) { const f = (p: number[], q: number[]) => [[x0 * k, p[1], p[0]], [x1 * k, p[1] - 0.012, p[0]], [x1 * k, q[1] - 0.03, q[0]], [x0 * k, q[1], q[0]]]; g.loft(f(pts[i], o[i]), f(pts[i + 1], o[i + 1]), s); } };
const seatAt = (g: Geo, x: number, y: number, z: number, w = 0.48) => { g.box(x, y, z, w, 0.14, 0.48, SEAT, 0.04); g.in(x, y + 0.36, z - 0.24, -0.16, 0, 0, () => { g.box(0, 0, 0, w, 0.66, 0.13, SEAT, 0.04); g.box(0, 0.42, 0, w * 0.55, 0.17, 0.1, SEAT, 0.03); }); };

export interface Model { body: THREE.BufferGeometry; glass: THREE.BufferGeometry; wheel: THREE.BufferGeometry; axle: THREE.BufferGeometry; driver: THREE.BufferGeometry; helm: THREE.BufferGeometry; helmAt: number[]; helmTilt: number; hood: number[]; exhaust: number[]; lamps: number[][]; paint: number; axleY: number; front: number }

/** Wheel about the X axis, outside towards +X. Chunky open-shoulder tread; deeper on mud tyres. */
function wheelGeo(r: number, w: number, mud: number, heavy: boolean): THREE.BufferGeometry {
  const g = new Geo(), h = w / 2, t = r * (0.045 + 0.04 * mud), R = r - t, rim = r * (heavy ? 0.52 : 0.56), n = heavy ? 18 : 20, seg = 20, side = r * 0.985 - t; g.plain = true;
  g.lathe([[-h * 0.8, rim], [-h, lerpN(rim, side, 0.45)], [-h * 0.97, side * 0.95], [-h * 0.86, R], [h * 0.86, R], [h * 0.97, side * 0.95], [h, lerpN(rim, side, 0.45)], [h * 0.8, rim]], RUB, seg);
  for (let i = 0; i < n; i++) both((k) => { const a = (i + (k > 0 ? 0 : 0.5)) / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), da = Math.PI * 2 / n; const at = (x: number, q: number, rr: number) => { const b = a + q * da; return [x * k, Math.cos(b) * rr, Math.sin(b) * rr]; }; void c; void s;
    // a long shoulder lug that wraps over the side, angled back towards the middle
    g.loft([at(h * 0.08, 0.3, R * 0.985), at(h * 0.08, 0.62, R * 0.985), at(h * 1.02, 0.28, R * 0.97), at(h * 1.02, -0.22, R * 0.97)], [at(h * 0.1, 0.33, r), at(h * 0.1, 0.59, r), at(h * 0.96, 0.24, r * 0.995), at(h * 0.96, -0.18, r * 0.995)], RUB); if (i % 2) g.loft([at(h * 0.9, 0.2, R * 0.97), at(h * 0.9, -0.14, R * 0.97), at(h * 1.035, -0.14, R * 0.95), at(h * 1.035, 0.2, R * 0.95)], [at(h * 0.9, 0.2, R * 0.86), at(h * 0.9, -0.14, R * 0.86), at(h * 1.03, -0.14, R * 0.86), at(h * 1.03, 0.2, R * 0.86)], RUB); });
  const M = heavy ? S(0xa9a89f, 0.55, 0.3, 1.2) : S(0xbdb7a6, 0.5, 0.25, 1.2);
  g.lathe([[h * 0.86, rim * 1.02], [h * 0.8, rim * 0.93], [h * 0.25, rim * 0.86], [h * (heavy ? 0.5 : 0.12), rim * 0.62], [h * (heavy ? 0.62 : 0.3), rim * 0.34], [h * (heavy ? 0.95 : 0.62), rim * 0.28], [h * (heavy ? 1 : 0.66), 0]], heavy ? [M, M, M, M, ZINC, ZINC] : [M, IRON, IRON, IRON, ZINC, ZINC], 16, 0, 0, 0); g.lathe([[-h * 0.84, rim], [-h * 0.3, rim * 0.5], [-h * 0.3, 0]], IRON, 12, 0, 0, 0, true);
  if (!heavy) for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.in(h * 0.3, Math.cos(a) * rim * 0.62, Math.sin(a) * rim * 0.62, a, 0, 0, () => g.box(0, 0, 0, h * 0.26, rim * 0.62, rim * 0.24, M, 0)); }
  for (let i = 0; i < (heavy ? 8 : 5); i++) { const a = i / (heavy ? 8 : 5) * Math.PI * 2, q = rim * (heavy ? 0.48 : 0.2); g.rod([h * (heavy ? 0.5 : 0.6), Math.cos(a) * q, Math.sin(a) * q], [h * (heavy ? 0.72 : 0.7), Math.cos(a) * q, Math.sin(a) * q], r * 0.028, ZINC, 5); }
  // what makes the turning readable from a distance: raised white lettering on one part of the sidewall, and hand holes in the heavy rim
  const ink = S(0xd8d3c4, 0.8, 0, 0.7), lr = lerpN(rim, side, 0.62); for (const [a0, word] of [[0, [1, 0.7, 1.2, 0.8, 1]], [Math.PI * 1.06, [0.8, 1.1, 0.7]]] as [number, number[]][]) { let a = a0; for (const wd of word) { const da = wd * 0.17; a += da / 2; g.in(h * 0.985, Math.cos(a) * lr, Math.sin(a) * lr, a, 0, 0, () => g.box(0, 0, 0, h * 0.06, r * 0.1, lr * da * 0.72, ink, 0)); a += da / 2 + 0.05; } }
  if (heavy) for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.in(h * 0.46, Math.cos(a) * rim * 0.76, Math.sin(a) * rim * 0.76, a, 0, 0, () => g.box(0, 0, 0, h * 0.1, rim * 0.2, rim * 0.3, RUB, 0)); }
  return g.build();
}
const lerpN = (a: number, b: number, t: number) => a + (b - a) * t;
/** Live axle with its springs and dampers, centred on the hub line. */
function axleGeo(half: number, r: number, heavy: boolean): THREE.BufferGeometry {
  const g = new Geo(), t = heavy ? 0.1 : 0.055, sx = half * (heavy ? 0.5 : 0.62); g.rod([-half * 0.86, 0, 0], [half * 0.86, 0, 0], t, IRON, 8); g.lathe([[-t * 2.6, 0], [-t * 1.7, t * 1.7], [0, t * 2.6], [t * 1.7, t * 1.7], [t * 2.6, 0]], IRON, 12, heavy ? 0 : 0.16, 0, 0);
  both((k) => { if (heavy) for (let i = 0; i < 4; i++) g.box(sx * k, t + 0.04 + i * 0.035, 0, 0.1, 0.028, 1.15 - i * 0.24, IRON, 0.004); else { for (let i = 0; i < 6; i++) { const q = new THREE.TorusGeometry(0.062, 0.012, 5, 10); q.rotateX(Math.PI / 2 + 0.1); q.translate(sx * k, 0.08 + i * 0.055, 0); g.add(q, S(0xc4831c, 0.5, 0.2, 1)); } }
    g.rod([sx * k * 1.22, -t, heavy ? 0.3 : 0.16], [sx * k * 1.05, r * 0.95, heavy ? 0.34 : 0.2], t * 0.55, heavy ? IRON : ZINC, 7); g.box(half * 0.8 * k, 0, 0, 0.1, r * 0.5, r * 0.5, IRON, 0.03); });
  return g.build();
}
/** Someone at the wheel: jacket, arms on the rim, cap. Origin at the eye. */
function driverGeo(hands: number[]): THREE.BufferGeometry {
  const g = new Geo(), J = S(0x44543c, 0.95, 0, 0.1), K = S(0xb98562, 0.8, 0, 0), C = S(0x7d3a22, 0.9, 0, 0); const hd = new THREE.SphereGeometry(0.105, 12, 9); hd.scale(0.92, 1.15, 1); hd.translate(0, 0.0, -0.03); g.add(hd, K); const cp = new THREE.SphereGeometry(0.112, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); cp.translate(0, 0.035, -0.03); g.add(cp, C); g.box(0, 0.05, 0.1, 0.16, 0.014, 0.12, C, 0.005); g.rod([0, -0.18, -0.06], [0, -0.06, -0.04], 0.05, K, 8);
  g.box(0, -0.4, -0.1, 0.42, 0.5, 0.24, J, 0.08); both((k) => { const el = [k * 0.27, -0.46, 0.1], ha = [hands[0] + k * 0.16, hands[1], hands[2] - 0.02]; g.rod([k * 0.21, -0.22, -0.08], el, 0.055, J, 8, 0.047); g.rod(el, ha, 0.046, J, 8, 0.034); g.box(ha[0], ha[1], ha[2], 0.07, 0.08, 0.08, K, 0.025); g.rod([k * 0.11, -0.66, -0.05], [k * 0.13, -0.62, 0.4], 0.075, S(0x2b3340, 0.95, 0, 0.1), 7); }); return g.build();
}
function helmGeo(r: number): THREE.BufferGeometry { const g = new Geo(); g.add(new THREE.TorusGeometry(r, 0.015, 7, 26), HELM); g.rod([0, 0, 0.03], [0, 0, -0.02], 0.045, HELM, 10); for (const a of [0.2, Math.PI - 0.2, -Math.PI / 2]) g.rod([0, 0, 0], [Math.cos(a) * r, Math.sin(a) * r, 0], 0.011, HELM, 6); return g.build(); }

export function buildModel(sp: VehicleSpec): Model { return sp.class === 'scout' ? pike(sp) : moose(sp); }

function pike(sp: VehicleSpec): Model {
  const g = new Geo(), gl = new Geo(); g.userMid = gl.userMid = -0.6; const A = sp.axles, zf = A[0].z, zr = A[1].z, snork = sp.intake > 1.2;
  const arch = (z: number) => [[z - 0.58, 0.6], [z - 0.5, 0.88], [z - 0.27, 1.11], [z + 0.27, 1.11], [z + 0.5, 0.88], [z + 0.58, 0.62]];
  const aF = arch(zf).reverse(), aR = arch(zr).reverse();
  both((k) => {
    // body side: one pressing with two angular arches and a step under the glass
    g.prism([[zf + 0.64, 0.62], [2.1, 0.76], [2.12, 1.05], [2.06, 1.22], [0.74, 1.33], [-2.06, 1.33], [-2.1, 1.05], [-2.06, 0.66], [zr - 0.6, 0.62], ...arch(zr).slice(1, 5), [zr + 0.58, 0.55], [zf - 0.58, 0.55], ...arch(zf).slice(1, 5)] as [number, number][], 0.81 * k, 0.13, PAINT, 0.022);
    flare(g, aF, 0.86, 0.975, 0.085, BLK, k); flare(g, aR, 0.86, 0.975, 0.085, BLK, k);
    g.prism([[2.0, 1.1], [1.98, 1.16], [-2.04, 1.19], [-2.04, 1.13]], 0.878 * k, 0.014, PAINT2, 0.006); // crease
    for (const z of [0.66, -0.34, -1.02]) g.box(0.877 * k, 0.95, z, 0.006, 0.7, 0.012, BLK, 0); g.box(0.879 * k, 0.6, 0.16, 0.01, 0.09, 1.7, TRIM, 0); for (const z of [-0.2, -0.9]) g.box(0.895 * k, 1.24, z, 0.022, 0.03, 0.15, BLK, 0.008);
    g.tube([[0.84 * k, 0.5, 0.78], [0.93 * k, 0.47, 0.68], [0.93 * k, 0.47, -0.66], [0.84 * k, 0.5, -0.78]], 0.032, IRON, 10, 6); // rock slider
    // pillars
    bar(g, [0.8 * k, 1.32, 0.7], [0.69 * k, 1.9, 0.3], 0.055, 0.075, PAINT); bar(g, [0.81 * k, 1.32, -0.36], [0.7 * k, 1.9, -0.4], 0.05, 0.09, BLK); bar(g, [0.81 * k, 1.32, -1.04], [0.7 * k, 1.9, -1.06], 0.05, 0.1, PAINT); bar(g, [0.81 * k, 1.32, -1.99], [0.7 * k, 1.9, -1.86], 0.06, 0.14, PAINT);
    const w = (z0: number, z1: number, t0: number, t1: number) => pane(gl, [[0.815 * k, 1.33, z0], [0.815 * k, 1.33, z1], [0.705 * k, 1.9, t1], [0.705 * k, 1.9, t0]], S(0x0c1012)); w(0.68, -0.32, 0.29, -0.36); w(-0.4, -1.0, -0.44, -1.02); w(-1.08, -1.94, -1.1, -1.8);
    g.box(0.765 * k, 1.325, -0.66, 0.07, 0.03, 2.7, PAINT2, 0.008); g.box(0.7 * k, 1.92, -0.78, 0.06, 0.05, 2.2, PAINT, 0.015); // belt and gutter
    g.in(0.93 * k, 1.42, 0.56, 0, -0.1 * k, 0, () => { g.box(0, 0.06, 0, 0.17, 0.15, 0.06, BLK, 0.02); g.box(-0.06 * k, -0.05, 0.01, 0.12, 0.03, 0.03, BLK, 0.005); g.box(0, 0.06, -0.032, 0.14, 0.12, 0.004, S(0x8fa0aa, 0.08, 0.9, 0.3), 0); });
    // lamps at the back, tow eyes, mud flaps
    g.box(0.79 * k, 1.1, -2.11, 0.1, 0.26, 0.05, TAIL, 0.012); g.box(0.79 * k, 0.9, -2.11, 0.1, 0.09, 0.05, REV, 0.01); const q = new THREE.TorusGeometry(0.045, 0.014, 6, 12); q.rotateY(Math.PI / 2); const q2 = q.clone(); q.translate(0.42 * k, 0.62, 2.3); g.add(q, RED); q2.translate(0.42 * k, 0.62, -2.28); g.add(q2, RED); g.box(0.8 * k, 0.48, zr - 0.56, 0.27, 0.26, 0.015, BLK, 0);
    g.box(0.8 * k, 1.075, 2.09, 0.14, 0.07, 0.04, AMB, 0.01);
    g.in(0.32 * k, 0, 0, 0, 0, 0, () => seatAt(g, 0.04 * k, 0.98, -0.12, 0.46)); // front seats
  });
  // shell: inner tub, floor, arches, bulkhead, tailgate, roof
  g.box(0, 0.86, zf, 1.22, 0.5, 1.3, BLK, 0.02); g.box(0, 0.6, -0.1, 1.5, 0.1, 3.9, BLK, 0.01); g.box(0, 0.9, zr, 1.24, 0.42, 1.3, CABIN, 0.02); g.box(0, 0.84, -0.9, 1.3, 0.4, 0.5, SEAT, 0.05); g.box(0, 1.2, -1.13, 1.28, 0.5, 0.13, SEAT, 0.05);
  g.box(0, 1.0, -2.06, 1.62, 0.66, 0.1, PAINT, 0.03); pane(gl, [[0.72, 1.35, -2.07], [-0.72, 1.35, -2.07], [-0.64, 1.88, -1.92], [0.64, 1.88, -1.92]], S(0x0c1012)); bar(g, [0, 1.32, -2.03], [0, 1.36, -2.03], 1.5, 0.07, PAINT); pane(gl, [[0.745, 1.36, 0.72], [-0.745, 1.36, 0.72], [-0.655, 1.89, 0.335], [0.655, 1.89, 0.335]], S(0x0c1012));
  g.box(0, 1.95, -0.79, 1.44, 0.07, 2.28, PAINT, 0.03); g.box(0, 1.905, -0.79, 1.34, 0.03, 2.2, LINER, 0); bar(g, [0, 1.31, 0.72], [0, 1.36, 0.71], 1.56, 0.09, TRIM);
  // bonnet: two flanks falling away from a raised spine, vents either side
  g.loft([[-0.79, 1.19, 2.06], [0.79, 1.19, 2.06], [0.3, 1.235, 2.08], [-0.3, 1.235, 2.08]], [[-0.79, 1.3, 0.72], [0.79, 1.3, 0.72], [0.34, 1.35, 0.72], [-0.34, 1.35, 0.72]], PAINT); g.loft([[-0.2, 1.22, 2.0], [0.2, 1.22, 2.0], [0.15, 1.275, 1.95], [-0.15, 1.275, 1.95]], [[-0.3, 1.33, 0.78], [0.3, 1.33, 0.78], [0.24, 1.395, 0.82], [-0.24, 1.395, 0.82]], PAINT); both((k) => { for (let i = 0; i < 4; i++) g.in(0.46 * k, 1.3 - i * 0.008, 1.02 + i * 0.07, 0.3, 0, -0.1 * k, () => g.box(0, 0, 0, 0.2, 0.012, 0.035, BLK, 0)); });
  // face: one dark slot across the full width with the lamps in it, bars below
  g.box(0, 1.0, 2.05, 1.6, 0.4, 0.1, PAINT, 0.03); g.box(0, 1.065, 2.098, 1.34, 0.15, 0.02, BLK, 0.005); both((k) => { g.rod([0.5 * k, 1.065, 2.09], [0.5 * k, 1.065, 2.125], 0.066, ZINC, 16); g.rod([0.5 * k, 1.065, 2.1], [0.5 * k, 1.065, 2.13], 0.056, LAMP, 16); g.box(0.33 * k, 1.065, 2.112, 0.14, 0.035, 0.012, LAMP, 0); }); g.decal([0, 1.065, 2.1095], [0.16, 0, 0], [0, 0.045, 0], OFF_DECAL.pike, { c: 0xffffff, r: 0.5, d: 0.3 });
  g.box(0, 0.88, 2.098, 1.0, 0.16, 0.02, BLK, 0.005); for (let i = -6; i <= 6; i++) g.box(i * 0.072, 0.88, 2.112, 0.026, 0.15, 0.02, PAINT2, 0);
  // steel bumpers, winch, skid plate
  g.prism([[2.12, 0.58], [2.34, 0.62], [2.36, 0.76], [2.3, 0.84], [2.12, 0.84]], 0, 1.16, IRON, 0.02); both((k) => g.loft([[0.58 * k, 0.6, 2.12], [0.58 * k, 0.84, 2.12], [0.58 * k, 0.84, 2.3], [0.58 * k, 0.6, 2.34]], [[0.93 * k, 0.68, 2.02], [0.93 * k, 0.84, 2.02], [0.93 * k, 0.84, 2.08], [0.93 * k, 0.68, 2.1]], IRON)); g.tube([[-0.42, 0.84, 2.25], [-0.36, 1.2, 2.3], [0.36, 1.2, 2.3], [0.42, 0.84, 2.25]], 0.025, IRON, 18, 7);
  g.rod([-0.2, 0.9, 2.22], [0.2, 0.9, 2.22], 0.06, ZINC, 12); both((k) => g.box(0.25 * k, 0.9, 2.22, 0.1, 0.15, 0.15, BLK, 0.02)); g.box(0, 0.72, 2.365, 0.3, 0.07, 0.02, ZINC, 0.01); g.loft([[-0.5, 0.56, 2.3], [0.5, 0.56, 2.3], [0.5, 0.6, 2.3], [-0.5, 0.6, 2.3]], [[-0.5, 0.42, 1.75], [0.5, 0.42, 1.75], [0.5, 0.46, 1.75], [-0.5, 0.46, 1.75]], STEEL);
  g.box(0, 0.68, -2.2, 1.7, 0.17, 0.16, IRON, 0.03); g.decal([-0.45, 0.68, -2.283], [-0.2, 0, 0], [0, 0.05, 0], OFF_DECAL.plate, { c: 0xffffff, r: 0.5, d: 0.6 }); g.box(0, 0.72, -2.29, 0.24, 0.06, 0.02, ZINC, 0.01);
  // running gear: rails, gearbox, shafts, exhaust
  both((k) => g.box(0.42 * k, 0.53, 0, 0.09, 0.13, 3.9, IRON, 0.01)); g.box(0, 0.5, 0.1, 0.4, 0.22, 0.7, IRON, 0.04); g.rod([0.1, 0.48, 0.2], [0.16, 0.45, zf], 0.03, STEEL, 8); g.rod([0.06, 0.48, -0.1], [0.16, 0.45, zr], 0.035, STEEL, 8); g.tube([[-0.25, 0.42, 0.9], [-0.3, 0.4, 0], [-0.55, 0.46, -0.8], [-0.62, 0.62, -1.5], [-0.66, 0.5, -2.2]], 0.03, STEEL, 16, 7); g.rod([-0.34, 0.41, -0.15], [-0.42, 0.42, -0.55], 0.08, STEEL, 10);
  // spare wheel, carried left of centre, and a jerry can beside it
  g.in(0.28, 1.06, -2.2, 0, Math.PI / 2, 0, () => { g.lathe([[-0.11, 0.22], [-0.13, 0.33], [-0.1, 0.415], [0.1, 0.415], [0.13, 0.33], [0.11, 0.22]], RUB, 18); g.lathe([[0.1, 0.24], [0.02, 0.18], [0.04, 0]], TRIM, 14); for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; g.in(0, Math.cos(a) * 0.415, Math.sin(a) * 0.415, a, 0, 0, () => g.box(0, 0, 0, 0.23, 0.03, 0.09, RUB, 0)); } }); g.box(-0.42, 1.0, -2.19, 0.33, 0.44, 0.15, S(0x5f6b3c, 0.7, 0.1), 0.03); g.box(-0.42, 1.24, -2.19, 0.16, 0.04, 0.05, TRIM, 0.01);
  // roof rack with load, and the light bar
  both((k) => { g.rod([0.66 * k, 2.1, 0.16], [0.66 * k, 2.1, -1.82], 0.018, BLK, 6); g.rod([0.66 * k, 2.19, 0.16], [0.66 * k, 2.19, -1.82], 0.016, BLK, 6); for (const z of [0.16, -0.5, -1.16, -1.82]) g.rod([0.68 * k, 1.96, z], [0.66 * k, 2.19, z], 0.014, BLK, 5); }); for (const z of [0.16, -1.82]) g.rod([-0.66, 2.19, z], [0.66, 2.19, z], 0.016, BLK, 6); for (let i = 0; i < 6; i++) g.box(0, 2.09, 0.0 - i * 0.34, 1.32, 0.02, 0.07, BLK, 0);
  g.box(0.3, 2.21, -1.25, 0.55, 0.22, 0.8, S(0x6d5a3a, 0.9, 0.05, 0.6), 0.03); g.box(0.3, 2.33, -1.25, 0.57, 0.03, 0.82, S(0x51432b, 0.9, 0.05, 0.6), 0.01); g.rod([-0.52, 2.2, -0.45], [-0.52, 2.2, -1.65], 0.11, S(0x4f6a6e, 0.95, 0, 0.5), 10); for (const z of [-0.7, -1.4]) g.rod([-0.52, 2.2, z], [-0.52, 2.2, z - 0.05], 0.115, BLK, 10); g.box(-0.05, 2.14, -0.28, 0.9, 0.07, 0.16, S(0xc08a2b, 0.7, 0.1), 0.01);
  g.box(0, 2.14, 0.24, 1.06, 0.09, 0.09, BLK, 0.015); for (let i = -4; i <= 4; i++) g.box(i * 0.113, 2.14, 0.289, 0.088, 0.06, 0.012, BARL, 0);
  if (snork) { g.rod([-0.9, 1.25, 1.0], [-0.9, 1.34, 0.72], 0.05, BLK, 9); g.tube([[-0.9, 1.33, 0.74], [-0.87, 1.42, 0.68], [-0.79, 1.92, 0.33], [-0.78, 2.12, 0.28]], 0.04, BLK, 14, 8); g.box(-0.78, 2.16, 0.3, 0.1, 0.12, 0.12, BLK, 0.03); } g.box(-0.879, 1.2, 1.0, 0.012, 0.1, 0.24, BLK, 0.004);
  // cab
  g.box(0, 1.2, 0.56, 1.5, 0.28, 0.3, CABIN, 0.05); g.box(0, 1.34, 0.6, 1.46, 0.05, 0.26, CABIN, 0.02); g.box(0.38, 1.345, 0.47, 0.34, 0.1, 0.1, CABIN, 0.03); g.in(0.38, 1.35, 0.415, -0.25, 0, 0, () => { both((k) => g.decal([0.075 * k, 0, -0.003], [-0.055, 0, 0], [0, 0.05, 0], OFF_DECAL.dial, { c: 0xffffff, r: 0.3, e: 6, d: 0 })); }); g.box(0, 1.2, 0.405, 0.28, 0.17, 0.02, BLK, 0.01); for (let i = 0; i < 3; i++) g.rod([-0.08 + i * 0.08, 1.15, 0.4], [-0.08 + i * 0.08, 1.15, 0.38], 0.02, ZINC, 8); g.box(0, 0.86, -0.05, 0.22, 0.3, 0.8, CABIN, 0.03); g.rod([0.02, 1.0, 0.16], [0.04, 1.2, 0.1], 0.012, ZINC, 6); g.box(0.04, 1.22, 0.1, 0.045, 0.06, 0.045, BLK, 0.02); g.box(0, 1.83, 0.28, 0.24, 0.06, 0.03, BLK, 0.015); g.rod([0.38, 1.16, 0.5], [0.38, 1.28, 0.36], 0.025, BLK, 7);
  const helmAt = [0.38, 1.3, 0.34], e = sp.cabEye;
  return { body: g.build(), glass: gl.build(), wheel: wheelGeo(A[0].radius, A[0].width, sp.tyre.mud, false), axle: axleGeo(A[0].halfTrack, A[0].radius, false), driver: driverGeo([helmAt[0] - e[0], helmAt[1] - e[1] + 0.02, helmAt[2] - e[2] + 0.02]), helm: helmGeo(0.18), helmAt, helmTilt: -0.55, hood: [0, 1.72, 0.55], exhaust: [-0.68, 0.48, -2.25], lamps: [[0.5, 1.065, 2.16], [-0.5, 1.065, 2.16], [0, 2.14, 0.32]], paint: 0xb5441f, axleY: A[0].radius, front: 2.36 };
}

function moose(sp: VehicleSpec): Model {
  const g = new Geo(), gl = new Geo(); g.userMid = gl.userMid = 2; const A = sp.axles, zf = A[0].z, snork = sp.intake > 1.8;
  const P = (pts: number[][]) => pts as [number, number][], arch = [[zf + 0.84, 1.02], [zf + 0.78, 1.32], [zf + 0.42, 1.64], [zf - 0.42, 1.64], [zf - 0.78, 1.32], [zf - 0.86, 1.02]];
  both((k) => {
    // cab side with the arch taken out, slab door, and a tucked rear corner
    g.prism(P([[1.0, 1.06], [1.0, 2.1], [2.9, 2.1], [2.98, 1.98], [2.98, 1.64], [zf - 0.42, 1.64], [zf - 0.78, 1.32], [zf - 0.86, 1.06]]), 1.1 * k, 0.14, PAINT, 0.03); flare(g, arch, 0.86, 1.27, 0.07, BLK, k); g.box(1.06 * k, 1.5, 1.36, 0.1, 0.6, 0.5, PAINT, 0.02);
    g.box(1.172 * k, 1.72, 1.16, 0.006, 0.75, 0.014, BLK, 0); g.box(1.172 * k, 1.86, 2.42, 0.006, 0.45, 0.014, BLK, 0); g.box(1.175 * k, 1.66, 1.8, 0.012, 0.05, 1.2, PAINT2, 0.004); g.box(1.19 * k, 1.97, 1.32, 0.025, 0.04, 0.2, BLK, 0.01); g.box(1.178 * k, 1.8, 1.72, 0.01, 0.2, 0.5, PAINT2, 0.004);
    g.decal([1.1865 * k, 1.8, 1.72], [0, 0, -0.22 * k], [0, 0.075, 0], OFF_DECAL.moose, { c: 0xffffff, r: 0.5, d: 0.5 });
    // steps and grab rail
    for (const [y, x] of [[0.62, 1.1], [0.94, 1.08]]) { g.box(x * k, y, 1.34, 0.24, 0.035, 0.46, ZINC, 0.01); } both((q) => g.box(1.1 * k, 0.84, 1.34 + q * 0.22, 0.04, 0.5, 0.03, IRON, 0)); g.tube([[1.2 * k, 1.5, 1.06], [1.24 * k, 1.56, 1.05], [1.24 * k, 2.3, 1.05], [1.18 * k, 2.36, 1.06]], 0.016, ZINC, 10, 6);
    // glasshouse
    bar(g, [1.1 * k, 2.08, 2.85], [1.03 * k, 2.82, 2.62], 0.09, 0.11, PAINT); bar(g, [1.1 * k, 2.08, 1.07], [1.03 * k, 2.82, 1.07], 0.1, 0.16, PAINT); bar(g, [1.13 * k, 2.1, 2.42], [1.06 * k, 2.8, 2.4], 0.03, 0.045, BLK); pane(gl, [[1.125 * k, 2.1, 2.8], [1.125 * k, 2.1, 1.14], [1.05 * k, 2.81, 1.14], [1.05 * k, 2.81, 2.58]], S(0x0c1012)); g.box(1.06 * k, 2.1, 1.95, 0.12, 0.05, 1.8, PAINT2, 0.01);
    // mirrors on tube arms, roof markers, work lamps
    g.tube([[1.1 * k, 2.72, 2.72], [1.38 * k, 2.72, 2.82], [1.4 * k, 2.1, 2.84], [1.13 * k, 2.08, 2.8]], 0.014, BLK, 14, 5); g.box(1.4 * k, 2.44, 2.83, 0.24, 0.46, 0.06, BLK, 0.02); g.box(1.4 * k, 2.44, 2.796, 0.2, 0.4, 0.006, S(0x8fa0aa, 0.06, 0.9, 0.3), 0);
    g.box(0.5 * k, 2.99, 2.56, 0.1, 0.05, 0.06, AMB, 0.015); g.box(0.92 * k, 2.99, 2.56, 0.1, 0.05, 0.06, AMB, 0.015); g.rod([0.72 * k, 3.02, 2.5], [0.72 * k, 3.02, 2.6], 0.1, BLK, 14); g.rod([0.72 * k, 3.02, 2.59], [0.72 * k, 3.02, 2.612], 0.085, BARL, 14);
    // bumper lamps behind a steel lip
    g.box(0.88 * k, 0.98, 4.0, 0.34, 0.24, 0.08, BLK, 0.02); g.rod([0.95 * k, 0.98, 4.0], [0.95 * k, 0.98, 4.055], 0.088, LAMP, 16); g.box(0.77 * k, 0.98, 4.045, 0.08, 0.17, 0.02, AMB, 0.005); const q = new THREE.TorusGeometry(0.07, 0.022, 6, 12); q.rotateY(Math.PI / 2); q.translate(0.5 * k, 0.86, 4.06); g.add(q, RED);
    // ladder frame, tail
    g.box(0.43 * k, 1.1, -0.05, 0.1, 0.26, 7.5, IRON, 0.01); g.box(0.98 * k, 1.28, -3.74, 0.34, 0.14, 0.06, BLK, 0.01); g.box(1.06 * k, 1.28, -3.775, 0.14, 0.1, 0.02, TAIL, 0.005); g.box(0.9 * k, 1.28, -3.775, 0.1, 0.1, 0.02, REV, 0.005); g.box(1.02 * k, 0.72, -3.52, 0.46, 0.6, 0.02, RUB, 0);
    for (let i = 0; i < 6; i++) g.box(1.24 * k, 1.7, 0.45 - i * 0.82, 0.05, 0.42, 0.08, IRON, 0.008); g.box(1.24 * k, 1.5, -1.55, 0.06, 0.14, 4.36, PAINT2, 0.012); g.decal([1.272 * k, 1.5, -1.55], [0, 0, -2.1 * k], [0, 0.045, 0], OFF_DECAL.hazard, { c: 0xffffff, r: 0.5, d: 0.9 });
    seatAt(g, 0.5 * k, 1.78, 1.78, 0.52);
  });
  // cab shell
  g.box(0, 1.58, 1.9, 2.1, 0.1, 1.9, CABIN, 0.02); g.box(0, 1.58, 1.03, 2.12, 1.04, 0.1, PAINT, 0.02); both((k) => g.box(0.78 * k, 2.46, 1.03, 0.56, 0.74, 0.09, PAINT, 0.02)); bar(g, [0, 2.1, 1.03], [0, 2.2, 1.03], 1.2, 0.09, PAINT); bar(g, [0, 2.7, 1.03], [0, 2.84, 1.03], 1.2, 0.09, PAINT); pane(gl, [[0.52, 2.2, 1.0], [-0.52, 2.2, 1.0], [-0.52, 2.7, 1.0], [0.52, 2.7, 1.0]], S(0x0c1012));
  g.box(0, 2.87, 1.85, 2.16, 0.12, 1.76, PAINT, 0.05); g.box(0, 2.8, 1.85, 1.98, 0.03, 1.6, LINER, 0); g.prism([[2.68, 2.95], [3.0, 2.84], [3.0, 2.8], [2.66, 2.82]], 0, 2.06, BLK, 0.01); g.box(0, 2.95, 1.9, 1.5, 0.05, 1.1, PAINT2, 0.02); pane(gl, [[1.06, 2.14, 2.93], [-1.06, 2.14, 2.93], [-0.99, 2.8, 2.72], [0.99, 2.8, 2.72]], S(0x0c1012)); g.rod([0, 2.12, 2.92], [0, 2.82, 2.7], 0.018, BLK, 6); both((k) => { g.rod([0.5 * k, 2.14, 2.95], [0.14 * k, 2.3, 2.9], 0.01, BLK, 5); });
  // nose: blunt, tapered bonnet over an upright radiator with heavy cross bars
  const noseS = (k: number) => g.prism(P([[2.9, 1.62], [2.9, 2.04], [3.74, 1.9], [3.86, 1.78], [3.86, 1.14], [zf + 0.84, 1.14], [zf + 0.78, 1.36], [zf + 0.44, 1.62]]), 0.88 * k, 0.1, PAINT, 0.025); noseS(1); noseS(-1); g.loft([[-0.93, 1.86, 3.76], [0.93, 1.86, 3.76], [0.7, 1.93, 3.72], [-0.7, 1.93, 3.72]], [[-0.95, 2.0, 2.88], [0.95, 2.0, 2.88], [0.74, 2.11, 2.88], [-0.74, 2.11, 2.88]], PAINT); g.box(0, 2.07, 2.96, 1.9, 0.05, 0.22, BLK, 0.01); g.loft([[-0.34, 1.88, 3.74], [0.34, 1.88, 3.74], [0.28, 1.97, 3.66], [-0.28, 1.97, 3.66]], [[-0.38, 2.05, 2.96], [0.38, 2.05, 2.96], [0.32, 2.155, 3.0], [-0.32, 2.155, 3.0]], PAINT);
  g.box(0, 1.48, 3.8, 1.7, 0.7, 0.1, BLK, 0.01); for (let i = 0; i < 5; i++) g.box(0, 1.24 + i * 0.125, 3.868, 1.58, 0.06, 0.05, i === 2 ? PAINT : STEEL, 0.015); both((k) => g.box(0.83 * k, 1.49, 3.86, 0.09, 0.72, 0.09, PAINT, 0.025)); g.box(0, 1.84, 3.84, 1.74, 0.09, 0.09, PAINT, 0.03); g.decal([0, 1.84, 3.8855], [0.2, 0, 0], [0, 0.036, 0], OFF_DECAL.moose, { c: 0xffffff, r: 0.5, d: 0.3 }); g.box(0, 1.5, 3.3, 1.5, 0.7, 0.8, IRON, 0.02);
  g.prism([[3.74, 0.8], [3.98, 0.78], [4.06, 0.9], [4.04, 1.12], [3.74, 1.14]], 0, 1.36, IRON, 0.025); both((k) => g.loft([[0.68 * k, 0.8, 3.74], [0.68 * k, 1.13, 3.74], [0.68 * k, 1.12, 4.02], [0.68 * k, 0.8, 4.0]], [[1.2 * k, 0.86, 3.6], [1.2 * k, 1.13, 3.6], [1.2 * k, 1.12, 3.86], [1.2 * k, 0.86, 3.86]], IRON)); g.box(0, 0.95, 4.07, 0.4, 0.09, 0.03, ZINC, 0.012); g.rod([-0.26, 1.2, 3.95], [0.26, 1.2, 3.95], 0.075, ZINC, 12); both((k) => g.box(0.33 * k, 1.2, 3.95, 0.12, 0.19, 0.19, BLK, 0.02)); g.tube([[-0.74, 1.1, 4.02], [-0.72, 1.72, 4.06], [0.72, 1.72, 4.06], [0.74, 1.1, 4.02]], 0.032, IRON, 22, 7);
  // behind the cab: stack, filter drum, batteries
  g.rod([-1.0, 1.05, 0.78], [-1.0, 1.5, 0.78], 0.1, STEEL, 12); g.rod([-1.0, 1.5, 0.78], [-1.0, 2.5, 0.78], 0.105, ZINC, 14); for (let i = 0; i < 6; i++) g.rod([-1.0, 1.62 + i * 0.15, 0.78], [-1.0, 1.65 + i * 0.15, 0.78], 0.116, BLK, 12); g.rod([-1.0, 2.5, 0.78], [-1.0, 3.12, 0.78], 0.062, STEEL, 12); g.in(-1.0, 3.13, 0.72, 0.6, 0, 0, () => g.box(0, 0, 0.05, 0.13, 0.012, 0.14, STEEL, 0)); g.tube([[-0.5, 1.0, 1.5], [-0.8, 1.0, 1.1], [-1.0, 1.02, 0.8]], 0.05, STEEL, 10, 8);
  g.rod([0.94, 1.62, 0.76], [0.94, 2.16, 0.76], 0.17, TRIM, 16); g.rod([0.94, 2.16, 0.76], [0.94, 2.22, 0.76], 0.12, BLK, 14); g.rod([0.94, 1.3, 0.76], [0.94, 1.62, 0.76], 0.07, BLK, 10); if (snork) { g.rod([0.94, 2.2, 0.76], [0.94, 2.95, 0.76], 0.07, BLK, 10); g.rod([0.94, 2.93, 0.76], [0.94, 3.08, 0.76], 0.12, BLK, 12); }
  // tank one side, steel locker the other, spare overhead of the frame
  g.rod([0.86, 0.94, 0.92], [0.86, 0.94, -0.36], 0.3, ZINC, 20); for (const z of [0.66, -0.1]) g.rod([0.86, 0.94, z], [0.86, 0.94, z - 0.07], 0.308, IRON, 18); g.rod([0.95, 1.22, 0.3], [0.97, 1.28, 0.3], 0.05, BLK, 9); g.box(-0.86, 0.96, 0.28, 0.5, 0.54, 1.2, TRIM, 0.03); g.box(-1.115, 0.98, 0.28, 0.01, 0.4, 1.1, PAINT2, 0.004); for (const z of [0.05, 0.5]) g.box(-1.125, 1.12, z, 0.02, 0.05, 0.1, ZINC, 0.005);
  // flatbed
  for (let i = 0; i < 8; i++) g.box(-1.05 + i * 0.3, 1.495, -1.55, 0.285, 0.07, 4.28, i % 3 ? WOOD : S(0x755734, 0.95, 0, 0.9), 0.008); for (let i = 0; i < 7; i++) g.box(0, 1.41, 0.4 - i * 0.65, 2.36, 0.1, 0.1, IRON, 0.008); for (const z of [0.58, -3.7]) g.box(0, 1.5, z, 2.5, 0.16, 0.06, IRON, 0.01);
  both((k) => g.box(1.14 * k, 2.06, 0.55, 0.09, 1.08, 0.08, IRON, 0.01)); g.box(0, 2.56, 0.55, 2.36, 0.09, 0.08, IRON, 0.01); g.box(0, 1.76, 0.55, 2.2, 0.42, 0.04, PAINT2, 0.01); for (let i = -4; i <= 4; i++) g.box(i * 0.235, 2.24, 0.55, 0.035, 0.6, 0.035, IRON, 0);
  for (const z of [1.5, -0.3, -1.95, -3.5]) g.box(0, 1.1, z, 0.8, 0.16, 0.1, IRON, 0.01); g.box(0, 1.05, -3.7, 1.9, 0.14, 0.12, IRON, 0.02); g.box(0, 0.9, -3.78, 0.26, 0.24, 0.1, IRON, 0.02); g.rod([-0.06, 0.9, -3.84], [0.06, 0.9, -3.84], 0.06, ZINC, 10); g.decal([0, 1.28, -3.74], [-0.24, 0, 0], [0, 0.06, 0], OFF_DECAL.plate, { c: 0xffffff, r: 0.5, d: 0.6 }); g.box(0, 1.28, -3.72, 0.54, 0.16, 0.02, BLK, 0);
  // drive line
  g.box(0, 1.43, 2.95, 1.05, 0.46, 1.5, BLK, 0.03); // engine, so daylight does not show through the arches
  g.box(0, 0.98, 2.2, 0.7, 0.55, 1.3, IRON, 0.04); g.box(0, 0.94, 0.5, 0.5, 0.42, 0.7, IRON, 0.05); g.rod([0, 0.9, 0.4], [0, 0.68, -1.1], 0.055, STEEL, 9); g.rod([0, 0.72, -1.4], [0, 0.68, -2.5], 0.05, STEEL, 9); g.rod([0.1, 0.85, 0.7], [0, 0.68, zf - 0.2], 0.045, STEEL, 9);
  // inside
  g.box(0, 1.9, 2.66, 2.06, 0.38, 0.36, CABIN, 0.05); g.box(0, 2.08, 2.74, 2.0, 0.05, 0.3, CABIN, 0.02); g.box(0.5, 2.1, 2.56, 0.5, 0.15, 0.14, CABIN, 0.04); g.in(0.5, 2.115, 2.485, -0.2, 0, 0, () => { both((k) => g.decal([0.11 * k, 0, -0.003], [-0.07, 0, 0], [0, 0.062, 0], OFF_DECAL.dial, { c: 0xffffff, r: 0.3, e: 6, d: 0 })); }); g.box(-0.05, 1.92, 2.47, 0.4, 0.24, 0.02, BLK, 0.01); for (let i = 0; i < 5; i++) g.rod([-0.19 + i * 0.07, 1.96, 2.46], [-0.19 + i * 0.07, 1.96, 2.44], 0.018, i === 1 ? RED : ZINC, 7); g.box(0, 1.76, 1.95, 0.3, 0.3, 0.8, CABIN, 0.04); g.rod([0.06, 1.9, 2.2], [0.1, 2.16, 2.14], 0.014, ZINC, 6); g.box(0.1, 2.18, 2.14, 0.06, 0.07, 0.06, BLK, 0.025); g.rod([0.5, 1.8, 2.55], [0.5, 2.0, 2.44], 0.03, BLK, 7);
  const helmAt = [0.5, 2.05, 2.4], e = sp.cabEye;
  return { body: g.build(), glass: gl.build(), wheel: wheelGeo(A[0].radius, A[0].width, sp.tyre.mud, true), axle: axleGeo(A[0].halfTrack, A[0].radius, true), driver: driverGeo([helmAt[0] - e[0], helmAt[1] - e[1] + 0.02, helmAt[2] - e[2] + 0.03]), helm: helmGeo(0.23), helmAt, helmTilt: -0.75, hood: [0, 2.3, 2.98], exhaust: [-1.0, 3.18, 0.74], lamps: [[0.95, 0.98, 4.09], [-0.95, 0.98, 4.09], [0, 3.02, 2.64]], paint: 0x2f5d78, axleY: A[0].radius, front: 4.06 };
}
