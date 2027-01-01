/** The backhoe loader. Every dimension that matters comes from SPEC; each moving part is one mesh. */
import * as THREE from 'three';
import { SPEC } from '../spec';
import type { Controls, MachineState, Payload, Sim, Tuning } from '../contracts';
import { Geo, clamp, lerp, noise2, rng, type Surf } from './geo';
import { DECAL, SOIL_HEX, castInstanced, castPlain, surfMaterial, type SurfMat } from './materials';
import { ANCH, FORK_EAR, RAMS, add, bucketLinkage, rot, tiltLinkage, type P2, type Ram } from './linkage';

const PAINT: Surf = { c: 0xffffff, r: 0.42, p: 1 }, PAINT2: Surf = { c: 0xd8d8d8, r: 0.5, p: 1 }, DARK: Surf = { c: 0x2b2d30, r: 0.62 }, BLACK: Surf = { c: 0x17181a, r: 0.8 }, RUB: Surf = { c: 0x222326, r: 0.93, d: 1.25 },
  STEEL: Surf = { c: 0x77797a, r: 0.42, m: 0.75, d: 0.7 }, WORN: Surf = { c: 0xa9aaa6, r: 0.33, m: 0.85, d: 0.3 }, CHROME: Surf = { c: 0xdfe3e6, r: 0.14, m: 1, d: 0 }, PIN: Surf = { c: 0x8b8d8c, r: 0.4, m: 0.8, d: 0.6 },
  BUCKET: Surf = { c: 0x3a3b3c, r: 0.55, m: 0.45, d: 1 }, INNER: Surf = { c: 0x6f6a62, r: 0.5, m: 0.55, d: 1.2 }, RIM: Surf = { c: 0xd8cfb4, r: 0.55, d: 1.4 }, TRIM: Surf = { c: 0x3b3d40, r: 0.75, d: 0.25 }, TRIM2: Surf = { c: 0x56585a, r: 0.8, d: 0.25 }, SEATF: Surf = { c: 0x26272b, r: 0.9, d: 0.2 },
  HOSE: Surf = { c: 0x141516, r: 0.7, d: 0.5 };
const S = SPEC, KP = S.backhoe.kingpost, ARMX = 0.815, TILTX = 0.6, LIFTX = 0.715;
const TS = S.stabilizer, HINGE = { x: 0.42, y: 0.8, z: -1.865 };

/** Arc strip (mudguard) polygon in side view: a = z, b = y. */
const arcShell = (cz: number, cy: number, r0: number, r1: number, a0: number, a1: number, n: number): P2[] => {
  const o: P2[] = [], i: P2[] = []; for (let k = 0; k <= n; k++) { const t = lerp(a0, a1, k / n); o.push([cz + Math.cos(t) * r1, cy + Math.sin(t) * r1]); i.unshift([cz + Math.cos(t) * r0, cy + Math.sin(t) * r0]); } return o.concat(i);
};
const plate = (p: P2[], x: number, w: number, s: Surf, g: Geo, dir = 1, b = 0.006) => { g.prism(p, x, w, s, b, dir); };
const both = (fn: (s: number) => void) => { fn(1); fn(-1); };
const disc = (a: number, b: number, r: number, n = 12): P2[] => Array.from({ length: n }, (_, i) => [a + Math.cos(i / n * 6.2832) * r, b + Math.sin(i / n * 6.2832) * r]);

// ------------------------------------------------------------------ body
function buildBody(): Geo {
  const g = new Geo();
  // frame
  both((s) => { g.box(s * 0.3, 0.66, -0.05, 0.1, 0.24, 3.3, DARK, 0.015); });
  g.box(0, 0.6, 0.1, 0.5, 0.3, 1.5, BLACK, 0.03); g.box(0, 0.56, -1.085, 0.34, 0.34, 0.42, DARK, 0.07); g.rod([-0.66, 0.72, -1.085], [0.66, 0.72, -1.085], 0.1, DARK, 10);
  g.rod([0, 0.6, -0.6], [0, 0.56, -1], 0.05, STEEL, 8); both((s) => g.lathe([[s * 0.5, 0.18], [s * 0.62, 0.18], [s * 0.64, 0.1]], DARK, 14, 0, S.rear.radius, -1.085, s < 0));
  g.box(0, 0.62, 1.085, 0.3, 0.16, 0.34, DARK, 0.02); // front axle cradle
  g.box(0, 0.72, 1.58, 0.72, 0.34, 0.16, DARK, 0.03); g.box(0, 0.5, 1.6, 0.5, 0.14, 0.14, BLACK, 0.02); both((s) => g.prism([[1.5, 0.5], [1.74, 0.56], [1.74, 0.74], [1.5, 0.74]], s * 0.2, 0.04, DARK)); // nose plate + tow jaws
  // bonnet
  g.prism([[0.34, 0.92], [1.5, 0.86], [1.66, 0.9], [1.68, 1.26], [1.6, 1.39], [1.3, 1.47], [0.34, 1.6]], 0, 0.92, PAINT, 0.045);
  g.box(0, 1.06, 1.672, 0.66, 0.3, 0.03, BLACK, 0.008); for (let i = 0; i < 7; i++) g.box(0, 0.945 + i * 0.039, 1.69, 0.62, 0.012, 0.022, TRIM2, 0.004);
  both((s) => { // headlights, side vents, latches
    g.box(s * 0.36, 1.285, 1.645, 0.15, 0.1, 0.05, BLACK, 0.012); g.box(s * 0.36, 1.285, 1.674, 0.12, 0.072, 0.012, { c: 0xf4f6f4, r: 0.1, e: 1, d: 0.1 }, 0.004);
    for (let i = 0; i < 6; i++) g.box(s * 0.462, 0.99 + i * 0.042, 1.1, 0.014, 0.02, 0.56, BLACK, 0.003);
    g.box(s * 0.462, 1.17, 0.62, 0.012, 0.03, 0.09, BLACK, 0.004);
    g.decal([s * 0.4625, 1.38, 0.86], [0, 0, -s * 0.3], [0, 0.075, 0], DECAL.name, { c: 0xffffff, r: 0.45, d: 0.6 });
    g.decal([s * 0.4625, 1.27, 0.99], [0, 0, -s * 0.17], [0, 0.026, 0], DECAL.sub, { c: 0xffffff, r: 0.45, d: 0.6 });
  });
  g.box(0, 1.546, 0.66, 0.05, 0.012, 0.5, PAINT2, 0.005);
  // exhaust with rain flap, pre-cleaner bowl
  g.rod([-0.3, 1.5, 0.62], [-0.3, 1.66, 0.62], 0.06, BLACK, 12); g.rod([-0.3, 1.66, 0.62], [-0.3, 2.36, 0.62], 0.038, STEEL, 12, 0.038, false); g.rod([-0.3, 1.74, 0.62], [-0.3, 2.14, 0.62], 0.056, TRIM2, 12);
  g.in(-0.3, 2.37, 0.605, -0.5, 0, 0, () => g.rod([0, 0, 0], [0, 0.008, 0], 0.045, STEEL, 12));
  g.rod([0.28, 1.5, 0.62], [0.28, 1.74, 0.62], 0.035, BLACK, 10); g.rod([0.28, 1.74, 0.62], [0.28, 1.84, 0.62], 0.075, TRIM, 14, 0.06); g.rod([0.28, 1.84, 0.62], [0.28, 1.87, 0.62], 0.08, BLACK, 14, 0.05);
  // tanks and steps between the wheels
  g.box(0.5, 0.72, 0.12, 0.3, 0.42, 0.62, DARK, 0.04); g.rod([0.58, 0.93, 0.3], [0.58, 0.97, 0.3], 0.045, { c: 0x2c6fb0, r: 0.5 }, 10); g.box(-0.5, 0.72, 0.12, 0.3, 0.42, 0.62, DARK, 0.04);
  both((s) => { for (const y of [0.5, 0.78]) { g.box(s * 0.68, y, 0.28, 0.12, 0.025, 0.28, STEEL, 0.006); } g.box(s * 0.73, 0.64, 0.41, 0.02, 0.34, 0.03, DARK, 0.004); g.box(s * 0.73, 0.64, 0.15, 0.02, 0.34, 0.03, DARK, 0.004); });
  // loader towers: twin plates round the arm foot, lift ram bases
  both((s) => {
    const t: P2[] = [[-0.235, 1.7], [-0.2, 0.62], [0.08, 0.62], [0.06, 1.72], [0.02, 1.85], [-0.1, 1.87], [-0.2, 1.84]];
    g.prism(t, s * (ARMX - 0.072), 0.022, PAINT2); g.prism([[-0.235, 1.7], [-0.215, 1.1], [0.06, 1.1], [0.06, 1.72], [0.02, 1.85], [-0.1, 1.87], [-0.2, 1.84]], s * (ARMX + 0.072), 0.022, PAINT2); g.box(s * ARMX, 1.18, -0.08, 0.13, 0.18, 0.26, PAINT2, 0.01);
    g.box(s * 0.56, 0.72, -0.07, 0.42, 0.2, 0.26, DARK, 0.02); g.rod([s * (ARMX - 0.11), 1.75, -0.1], [s * (ARMX + 0.11), 1.75, -0.1], 0.042, PIN, 12);
    const lz = S.loader.pivot.z + ANCH.liftBase[0], ly = S.loader.pivot.y + ANCH.liftBase[1];
    both((q) => g.prism([[lz - 0.3, ly - 0.16], [lz + 0.05, ly - 0.09], [lz + 0.05, ly + 0.05], [lz - 0.05, ly + 0.06], [lz - 0.3, ly + 0.02]], s * LIFTX + q * 0.062, 0.02, DARK)); g.rod([s * LIFTX - 0.085, ly, lz], [s * LIFTX + 0.085, ly, lz], 0.03, PIN, 10);
  });
  buildCab(g);
  // mudguards
  both((s) => {
    g.prism(arcShell(S.rear.z, S.rear.radius, 0.815, 0.84, 0.16, 2.95, 14), s * 0.865, 0.5, PAINT, 0.006); g.prism(arcShell(S.rear.z, S.rear.radius, 0.78, 0.84, 0.16, 2.95, 14), s * 1.108, 0.02, PAINT2, 0.004);
    g.box(s * 1.02, 1.28, -1.79, 0.13, 0.08, 0.05, BLACK, 0.01); g.box(s * 1.02, 1.28, -1.818, 0.11, 0.055, 0.01, { c: 0xb51c12, r: 0.25, e: 4, d: 0.3 }, 0.003); g.box(s * 1.02, 1.37, -1.755, 0.09, 0.05, 0.05, { c: 0xe07a12, r: 0.25, e: 5, d: 0.3 }, 0.006);
  });
  // rear frame for backhoe and legs
  g.box(0, 0.8, -1.76, 1.0, 0.34, 0.12, PAINT2, 0.02); both((s) => g.box(s * 0.3, 0.68, -1.62, 0.12, 0.36, 0.3, DARK, 0.02));
  g.prism([[-1.74, 0.36], [-2.03, 0.38], [-2.05, 0.42], [-2.03, 0.45], [-1.74, 0.47]], 0, 0.2, DARK); g.prism([[-1.74, 0.94], [-2.03, 0.97], [-2.05, 1.0], [-2.03, 1.03], [-1.74, 1.04]], 0, 0.22, DARK);
  g.box(0, 0.5, -1.72, 0.3, 0.3, 0.06, DARK, 0.01); g.box(0, 0.99, -1.72, 0.34, 0.14, 0.07, DARK, 0.01);
  both((s) => { // leg hinges, ram tops
    for (const q of [-1, 1]) g.box(s * (HINGE.x + 0.0), HINGE.y, HINGE.z + q * 0.062, 0.2, 0.24, 0.022, PAINT2, 0.006);
    g.rod([s * HINGE.x, HINGE.y, HINGE.z - 0.085], [s * HINGE.x, HINGE.y, HINGE.z + 0.085], 0.03, PIN, 10); g.box(s * 0.34, 1.04, -1.8, 0.1, 0.16, 0.12, DARK, 0.012);
  });
  g.decal([0, 0.86, -1.822], [-0.48, 0, 0], [0, 0.05, 0], DECAL.hazard, { c: 0xffffff, r: 0.5 });
  both((s) => g.decal([s * 0.4, 0.7, -1.822], [-0.07, 0, 0], [0, 0.035, 0], s > 0 ? DECAL.warn : DECAL.plate, { c: 0xffffff, r: 0.5 }));
  return g;
}

const CAB = { w: 0.69, f: 0.34, r: -1.24, lo: 1.1, hi: 2.72 };
const PA: [number, number][] = [[0.34, 1.1], [0.24, 2.74]], PB: [number, number][] = [[-0.38, 1.1], [-0.42, 2.74]], PR: [number, number][] = [[-1.26, 1.5], [-1.22, 2.74]];
function buildCab(g: Geo) {
  const w = CAB.w;
  const post = (s: number, p: [number, number][], t: number) => { const [[z0, y0], [z1, y1]] = p; g.prism([[z0 - t, y0], [z0 + t, y0], [z1 + t, y1], [z1 - t, y1]], s * (w - 0.035), 0.07, TRIM, 0.012); };
  both((s) => {
    post(s, PA, 0.035); post(s, PB, 0.035); post(s, PR, 0.045);
    g.box(s * (w - 0.03), 1.13, -0.02, 0.06, 0.09, 0.74, PAINT, 0.012); // door sill
    g.prism([[-0.38, 1.08], [-0.38, 1.56], [-1.3, 1.56], [-1.3, 1.08]], s * 0.612, 0.05, PAINT, 0.01); g.box(s * 0.655, 1.57, -0.84, 0.09, 0.035, 0.9, TRIM, 0.01);
    g.box(s * (w - 0.032), 2.69, -0.47, 0.055, 0.07, 1.5, TRIM, 0.01);
    g.box(s * (w + 0.008), 1.72, -0.28, 0.02, 0.035, 0.13, BLACK, 0.006); g.tube([[s * (w + 0.005), 1.35, 0.25], [s * (w + 0.05), 1.42, 0.25], [s * (w + 0.05), 1.9, 0.22], [s * (w + 0.005), 1.97, 0.22]], 0.012, TRIM2, 8, 5); // handle and grab rail
    g.tube([[s * (w - 0.02), 2.6, 0.27], [s * (w + 0.16), 2.56, 0.36], [s * (w + 0.2), 2.44, 0.38]], 0.011, BLACK, 6, 5); g.box(s * (w + 0.2), 2.3, 0.38, 0.17, 0.27, 0.035, BLACK, 0.014); g.box(s * (w + 0.2), 2.3, 0.358, 0.14, 0.23, 0.006, CHROME, 0.002);
  });
  g.box(0, 1.14, 0.32, 1.3, 0.1, 0.06, TRIM, 0.012); g.box(0, 2.7, 0.245, 1.34, 0.07, 0.07, TRIM, 0.012); g.box(0, 2.7, -1.22, 1.34, 0.07, 0.08, TRIM, 0.012);
  g.box(0, 1.33, -1.27, 1.25, 0.5, 0.05, PAINT, 0.012); g.box(0, 1.59, -1.27, 1.28, 0.04, 0.06, TRIM, 0.01);
  g.box(0, 1.085, -0.45, 1.34, 0.04, 1.56, TRIM, 0.01); // floor
  // roof with overhang
  g.prism([[-1.42, 2.74], [0.46, 2.74], [0.5, 2.79], [0.42, 2.85], [0.0, 2.875], [-1.0, 2.875], [-1.38, 2.84], [-1.44, 2.79]], 0, 1.5, PAINT, 0.05); g.box(0, 2.735, -0.47, 1.26, 0.02, 1.5, TRIM2, 0.004);
  both((s) => { for (const [z, d, e] of [[0.47, 1, 1], [-1.43, -1, 2]] as const) for (const x of [0.34, 0.58]) { g.box(s * x, 2.715, z, 0.16, 0.11, 0.07, BLACK, 0.015); g.box(s * x, 2.712, z + d * 0.037, 0.13, 0.082, 0.008, { c: 0xf6f6f0, r: 0.1, e, d: 0.05 }, 0.003); } });
  g.rod([0.45, 2.87, -0.95], [0.45, 2.91, -0.95], 0.075, BLACK, 14); // beacon foot; lens is its own part of the lamp slots
  g.rod([0.45, 2.91, -0.95], [0.45, 3.02, -0.95], 0.062, { c: 0xe8710a, r: 0.2, e: 3, d: 0.05 }, 14, 0.05);
  g.tube([[-0.5, 2.86, -0.9], [-0.5, 3.3, -0.98]], 0.005, BLACK, 2, 4); g.box(0, 2.9, -0.45, 0.5, 0.05, 0.4, PAINT2, 0.02);
  // dash and steering column
  g.prism([[0.3, 1.12], [0.3, 1.6], [0.2, 1.66], [0.1, 1.6], [0.14, 1.12]], 0, 0.5, TRIM, 0.02); g.in(0, 1.62, 0.115, 0.6, 0, 0, () => { g.box(0, 0.05, 0, 0.42, 0.18, 0.03, BLACK, 0.01); both((s) => g.decal([s * 0.1, 0.05, -0.0165], [-0.07, 0, 0], [0, 0.07, 0], DECAL.gauge, { c: 0xffffff, r: 0.4, d: 0, e: 6 })); });
  g.rod([0, 1.2, 0.1], [0, 1.74, -0.06], 0.035, BLACK, 8);
  both((s) => { g.box(s * 0.18, 1.16, 0.03, 0.09, 0.02, 0.14, STEEL, 0.004); });
  g.box(-0.5, 1.34, -0.55, 0.2, 0.46, 0.8, TRIM, 0.025); g.box(-0.5, 1.585, -0.5, 0.17, 0.02, 0.5, TRIM2, 0.006); // right console
  for (const z of [-0.28, -0.4]) { g.rod([-0.5, 1.58, z], [-0.48, 1.76, z + 0.02], 0.011, STEEL, 6); g.box(-0.48, 1.78, z + 0.02, 0.036, 0.05, 0.036, BLACK, 0.012); }
  for (let i = 0; i < 4; i++) g.box(-0.55 + i * 0.033, 1.6, -0.66, 0.02, 0.012, 0.03, { c: [0xc0392b, 0xd9a441, 0x3c8a55, 0xd8d8d0][i], r: 0.5, d: 0 }, 0.004);
  // backhoe tower in the rear of the cab
  g.prism([[-1.0, 1.1], [-1.2, 1.1], [-1.2, 1.5], [-1.06, 1.58], [-0.98, 1.5]], 0, 0.5, TRIM, 0.02);
}

function glassGeo(): THREE.BufferGeometry {
  const g = new Geo(), s: Surf = { c: 0xffffff, r: 0.06, d: 0 }, w = CAB.w - 0.02, at = (p: [number, number][], y: number) => lerp(p[0][0], p[1][0], (y - p[0][1]) / (p[1][1] - p[0][1]));
  const q = (a: number[], b: number[], c: number[], d: number[]) => { const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize(), i = [a, b, c, d].map((p) => g.v(p[0], p[1], p[2], n.x, n.y, n.z, s)); g.quad(i[0], i[1], i[2], i[3]); };
  both((k) => { const x = k * w; q([x, 1.17, at(PB, 1.17)], [x, 1.17, at(PA, 1.17)], [x, 2.68, at(PA, 2.68)], [x, 2.68, at(PB, 2.68)]); q([x, 1.58, at(PR, 1.58)], [x, 1.58, at(PB, 1.58)], [x, 2.68, at(PB, 2.68)], [x, 2.68, at(PR, 2.68)]); });
  q([-w, 1.18, at(PA, 1.18)], [w, 1.18, at(PA, 1.18)], [w, 2.68, at(PA, 2.68)], [-w, 2.68, at(PA, 2.68)]); q([-w, 1.6, at(PR, 1.6)], [w, 1.6, at(PR, 1.6)], [w, 2.68, at(PR, 2.68)], [-w, 2.68, at(PR, 2.68)]);
  return g.build();
}

function seatGeo(): THREE.BufferGeometry {
  const g = new Geo(); g.rod([0, 0, 0], [0, 0.2, 0], 0.09, BLACK, 10); g.box(0, 0.22, 0, 0.3, 0.05, 0.34, TRIM2, 0.01);
  g.box(0, 0.31, 0.02, 0.48, 0.13, 0.48, SEATF, 0.04); g.in(0, 0.36, -0.24, -0.16, 0, 0, () => { g.box(0, 0.3, 0, 0.46, 0.6, 0.11, SEATF, 0.045); g.box(0, 0.68, 0, 0.26, 0.16, 0.09, SEATF, 0.035); });
  both((s) => g.box(s * 0.29, 0.5, 0, 0.06, 0.05, 0.32, SEATF, 0.02)); return g.build();
}
/** Operator in the seat, looking +Z. Hidden when the camera is inside the cab. */
function operatorGeo(): THREE.BufferGeometry {
  const g = new Geo(), vest: Surf = { c: 0xe86a17, r: 0.85, d: 0.3 }, band: Surf = { c: 0xe9e6c4, r: 0.4, d: 0.2 }, jean: Surf = { c: 0x2f3d55, r: 0.9, d: 0.4 }, skin: Surf = { c: 0xa9745a, r: 0.7, d: 0 }, hat: Surf = { c: 0xf0ede2, r: 0.35, d: 0.2 }, boot: Surf = { c: 0x3a2a1c, r: 0.8 };
  g.in(0, 0.42, -0.12, -0.1, 0, 0, () => { g.box(0, 0.26, 0, 0.38, 0.52, 0.23, vest, 0.08); g.box(0, 0.2, 0, 0.387, 0.05, 0.237, band, 0.02); both((s) => g.box(s * 0.11, 0.35, 0, 0.045, 0.34, 0.238, band, 0.01)); g.rod([0, 0.5, 0], [0, 0.6, 0.01], 0.055, skin, 8); });
  const head = new THREE.SphereGeometry(0.105, 12, 9); head.scale(0.9, 1.15, 1); head.translate(0, 1.1, -0.16); g.add(head, skin);
  const dome = new THREE.SphereGeometry(0.135, 14, 6, 0, 6.2832, 0, 1.5708); dome.translate(0, 1.13, -0.165); g.add(dome, hat); g.in(0, 1.13, -0.03, 0.15, 0, 0, () => g.box(0, 0, 0, 0.2, 0.012, 0.1, hat, 0.004));
  both((s) => { g.rod([s * 0.1, 0.45, -0.05], [s * 0.12, 0.47, 0.34], 0.082, jean, 8, 0.065); g.rod([s * 0.12, 0.47, 0.34], [s * 0.12, 0.1, 0.44], 0.062, jean, 8, 0.05); g.box(s * 0.12, 0.05, 0.5, 0.1, 0.1, 0.26, boot, 0.03);
    g.rod([s * 0.22, 0.86, -0.14], [s * 0.29, 0.62, 0.06], 0.058, vest, 8, 0.05); g.rod([s * 0.29, 0.62, 0.06], [s * 0.2, 0.68, 0.34], 0.046, vest, 8, 0.036); const h = new THREE.SphereGeometry(0.045, 8, 6); h.translate(s * 0.19, 0.69, 0.37); g.add(h, boot); });
  return g.build();
}
function wheelGeo(R: number, W: number, lugs: number, rimR: number, seg: number): THREE.BufferGeometry {
  const g = new Geo(), h = W / 2, t = R - 0.045;
  g.lathe([[-h * 0.72, rimR], [-h * 0.98, rimR + 0.05], [-h, (rimR + t) / 2], [-h * 0.93, t - 0.05], [-h * 0.78, t], [h * 0.78, t], [h * 0.93, t - 0.05], [h, (rimR + t) / 2], [h * 0.98, rimR + 0.05], [h * 0.72, rimR]], RUB, seg);
  // chevron lugs
  for (let i = 0; i < lugs; i++) for (const s of [1, -1]) {
    const a0 = (i + (s > 0 ? 0 : 0.5)) / lugs * Math.PI * 2, n = 3, sk = 0.3 * 0.72 / R, wd = Math.PI * 2 / lugs * 0.17, row: number[][] = [];
    for (let k = 0; k <= n; k++) {
      const f = k / n, x = s * lerp(-0.012, h * 0.985, f), rr = f > 0.9 ? R - 0.055 : R - f * f * 0.014, rb = f > 0.9 ? t - 0.07 : t - 0.015, a = a0 - sk * f, wk = wd * (1 - 0.1 * f), P = (an: number, r: number) => [x, Math.cos(an) * r, Math.sin(an) * r];
      const q = [P(a - wk * 1.35, rb), P(a - wk, rr), P(a + wk, rr), P(a + wk * 1.35, rb)], N = [[0, -Math.sin(a), Math.cos(a)], [0, Math.cos(a), Math.sin(a)]];
      row.push([g.v(q[0][0], q[0][1], q[0][2], 0, -N[0][1], -N[0][2], RUB), g.v(q[1][0], q[1][1], q[1][2], 0, -N[0][1], -N[0][2], RUB), g.v(q[1][0], q[1][1], q[1][2], s * (f > 0.9 ? 0.6 : 0.1), N[1][1], N[1][2], RUB), g.v(q[2][0], q[2][1], q[2][2], s * (f > 0.9 ? 0.6 : 0.1), N[1][1], N[1][2], RUB), g.v(q[2][0], q[2][1], q[2][2], 0, N[0][1], N[0][2], RUB), g.v(q[3][0], q[3][1], q[3][2], 0, N[0][1], N[0][2], RUB)]);
    }
    for (let k = 0; k < n; k++) for (const j of [0, 2, 4]) g.quad(row[k][j], row[k][j + 1], row[k + 1][j + 1], row[k + 1][j]);
    { const e = row[n], p = (j: number) => [g.pos[e[j] * 3], g.pos[e[j] * 3 + 1], g.pos[e[j] * 3 + 2]], c = [0, 1, 3, 5].map((j) => { const q = p(j); return g.v(q[0], q[1], q[2], s, 0, 0, RUB); }); g.quad(c[0], c[1], c[2], c[3]); }
  }
  // rim: outside face is +X; both faces dished
  for (const s of [1, -1]) {
    g.lathe([[s * h * 0.74, rimR + 0.012], [s * h * 0.8, rimR - 0.004], [s * h * 0.72, rimR - 0.02], [s * h * 0.5, rimR - 0.035], [s * h * (s > 0 ? 0.28 : 0.1), rimR * 0.66], [s * h * (s > 0 ? 0.34 : 0.1), rimR * 0.34], [s * h * (s > 0 ? 0.55 : 0.1), rimR * 0.3], [s * h * (s > 0 ? 0.6 : 0.1), 0]], RIM, 20, 0, 0, 0, s < 0);
  }
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.2832, r = rimR * 0.5; g.rod([h * 0.3, Math.cos(a) * r, Math.sin(a) * r], [h * 0.4, Math.cos(a) * r, Math.sin(a) * r], 0.017, STEEL, 6); }
  g.rod([h * 0.55, 0, 0], [h * 0.66, 0, 0], rimR * 0.19, DARK, 10);
  return g.build();
}

// ------------------------------------------------------------------ loader
const LB = S.loader, LARM = LB.armLength, E1 = ANCH.elbow;
export const LB_OUT: P2[] = [[0.84, -0.012], [0.3, -0.045], [0.17, -0.02], [0.095, 0.07], [0.105, 0.2], [0.165, 0.4], [0.22, 0.62], [0.29, LB.height]];
const LB_IN: P2[] = [[0.31, LB.height - 0.01], [0.25, 0.62], [0.195, 0.4], [0.137, 0.2], [0.13, 0.09], [0.19, 0.022], [0.3, -0.008], [0.86, 0.01]];
function loaderArmGeo(): THREE.BufferGeometry {
  const g = new Geo(), u1 = E1[0], v1 = E1[1];
  both((s) => {
    const x = s * ARMX;
    g.prism([[-0.12, -0.02], [-0.06, -0.1], [0.05, -0.1], [0.9, 0.2], [u1 - 0.14, v1 - 0.17], [u1 - 0.03, v1 - 0.2], [LARM - 0.5, 0.17], [LARM - 0.09, -0.06], [LARM - 0.02, -0.095], [LARM + 0.06, -0.06], [LARM + 0.08, 0.03], [LARM + 0.02, 0.1], [u1 + 0.19, v1 + 0.03], [u1 + 0.05, v1 + 0.13], [u1 - 0.13, v1 + 0.12], [0.9, 0.44], [0.0, 0.1], [-0.1, 0.06]], x, 0.1, PAINT, 0.016);
    g.prism([[LARM - 0.62, 0.05], [LARM - 0.42, 0.02], [LARM - 0.3, 0.06], [LARM - 0.3, 0.3], [LARM - 0.6, 0.42]], s * (ARMX - 0.058), 0.018, PAINT2); // rocker bracket
    g.prism([[ANCH.tiltBase[0] - 0.09, 0.2], [ANCH.tiltBase[0] + 0.09, 0.26], [ANCH.tiltBase[0] + 0.05, 0.38], [ANCH.tiltBase[0] - 0.05, 0.38]], s * (ARMX - 0.058), 0.018, PAINT2);
    g.rod([s * (TILTX - 0.07), ANCH.tiltBase[1], ANCH.tiltBase[0]], [s * (ARMX - 0.04), ANCH.tiltBase[1], ANCH.tiltBase[0]], 0.028, PIN, 10); g.rod([s * (TILTX - 0.09), ANCH.tiltPivot[1], ANCH.tiltPivot[0]], [s * (ARMX - 0.04), ANCH.tiltPivot[1], ANCH.tiltPivot[0]], 0.034, PIN, 10);
    g.rod([s * (LIFTX - 0.06), ANCH.liftArm[1], ANCH.liftArm[0]], [s * (ARMX + 0.06), ANCH.liftArm[1], ANCH.liftArm[0]], 0.03, PIN, 10); g.rod([x - 0.09, 0, LARM], [x + 0.09, 0, LARM], 0.036, PIN, 12);
    g.decal([s * (ARMX + 0.0505), 0.185, 0.5], [0, -s * 0.085, -s * 0.26], [0, 0.052, -0.017], DECAL.model, { c: 0xffffff, r: 0.45, d: 0.6 });
    g.tube([[s * (ARMX - 0.03), 0.13, 0.05], [s * (ARMX - 0.02), 0.475, 0.92], [s * (ARMX - 0.02), v1 + 0.15, u1 - 0.1], [s * (ARMX - 0.04), v1 - 0.02, u1 + 0.3]], 0.014, HOSE, 14, 5);
  });
  g.rod([-ARMX, 0.2, LARM - 0.44], [ARMX, 0.2, LARM - 0.44], 0.062, PAINT, 14, 0.062, false); // torque tube, ahead of the nose
  return g.build();
}
function loaderBucketGeo(): THREE.BufferGeometry {
  const g = new Geo(), W = LB.width, hw = W / 2, shell = LB_OUT.concat(LB_IN);
  g.prism(shell, 0, W - 0.03, BUCKET, 0.004);
  const side: P2[] = [[0.87, 0.0], [0.3, -0.05], [0.16, -0.025], [0.088, 0.065], [0.098, 0.2], [0.158, 0.4], [0.213, 0.62], [0.284, LB.height + 0.01], [0.34, LB.height], [0.44, 0.6], [0.88, 0.1]];
  both((s) => { g.prism(side, s * (hw - 0.012), 0.024, BUCKET, 0.004); g.prism([[0.44, 0.6], [0.47, 0.62], [0.92, 0.1], [0.9, 0.0], [0.86, 0.0], [0.88, 0.1]], s * (hw - 0.012), 0.032, WORN, 0.005); });
  g.prism([[0.8, -0.018], [0.9, -0.006], [0.9, 0.004], [0.8, 0.02]], 0, W, WORN, 0.003); // cutting edge
  for (let i = 0; i < 8; i++) { const x = lerp(-hw + 0.06, hw - 0.06, i / 7); g.prism([[0.79, -0.032], [0.9, -0.02], [LB.depth, -0.002], [LB.depth, 0.004], [0.88, 0.034], [0.79, 0.034]], x, 0.075, WORN, 0.008); }
  g.prism([[0.285, LB.height - 0.03], [0.36, LB.height + 0.02], [0.37, LB.height + 0.005], [0.31, LB.height - 0.06]], 0, W, BUCKET, 0.003); // spill lip
  for (const x of [-0.37, 0, 0.37]) g.prism([[0.84, -0.012], [0.3, -0.07], [0.15, -0.045], [0.07, 0.06], [0.08, 0.2], [0.12, 0.3], [0.16, 0.38], [0.105, 0.2], [0.095, 0.07], [0.17, -0.02], [0.3, -0.045]], x, 0.05, BUCKET, 0.004);
  both((s) => { // arm lugs and link ears
    for (const q of [-1, 1]) g.prism([[-0.05, -0.05], [0.18, -0.03], [0.14, 0.24], [0.1, 0.24], [-0.05, 0.05]], s * ARMX + q * 0.07, 0.022, BUCKET, 0.005);
    const ex = ANCH.tiltEar[0] * Math.cos(ANCH.tiltEar[1]), ey = ANCH.tiltEar[0] * Math.sin(ANCH.tiltEar[1]);
    for (const q of [-1, 1]) g.prism([[ex - 0.045, ey - 0.04], [ex + 0.02, ey - 0.16], [0.17, ey - 0.16], [0.235, ey + 0.16], [ex + 0.05, ey + 0.14], [ex - 0.04, ey + 0.03]], s * TILTX + q * 0.045, 0.02, BUCKET, 0.005);
    g.rod([s * TILTX - 0.065, ey, ex], [s * TILTX + 0.065, ey, ex], 0.026, PIN, 10);
  });
  return g.build();
}

// ------------------------------------------------------------------ backhoe (a = outward, drawn towards -Z)
const BH = S.backhoe;
export const RB_OUT: P2[] = [[0.095, 0.0], [0.07, 0.15], [0.095, 0.3], [0.2, 0.41], [0.38, 0.445], [0.56, 0.4], [0.72, 0.27], [0.83, 0.07]];
const RB_IN: P2[] = [[0.81, 0.055], [0.7, 0.255], [0.55, 0.378], [0.38, 0.421], [0.212, 0.388], [0.116, 0.287], [0.094, 0.15], [0.118, 0.005]];
function kingpostGeo(): THREE.BufferGeometry {
  const g = new Geo(); // local origin on the swing axis at ground level, a outward = -Z
  g.rod([0, 0.37, 0], [0, 1.06, 0], 0.062, PIN, 12); g.rod([0, 0.47, 0], [0, 0.93, 0], 0.1, PAINT2, 14);
  both((s) => g.prism([[-0.02, 0.48], [0.14, 0.48], [0.34, 0.66], [0.335, 0.83], [0.25, 1.06], [0.215, 1.235], [0.14, 1.25], [0.085, 1.2], [0.07, 1.06], [0.06, 0.92], [-0.02, 0.92]], s * 0.135, 0.04, PAINT, 0.008, -1));
  g.box(0, 0.58, -0.1, 0.26, 0.18, 0.1, PAINT2, 0.01); g.box(0, 0.98, -0.13, 0.24, 0.1, 0.06, PAINT2, 0.01);
  g.rod([-0.17, KP.y, -BH.boomOffset], [0.17, KP.y, -BH.boomOffset], 0.045, PIN, 12); const A = ANCH.boomBase; g.rod([-0.17, KP.y + A[1], -(BH.boomOffset + A[0])], [0.17, KP.y + A[1], -(BH.boomOffset + A[0])], 0.032, PIN, 10);
  both((s) => g.in(0, 0.52, 0, 0, 0, 0, () => { g.prism([[-0.16, -0.025], [0.06, -0.025], [0.06, 0.025], [-0.16, 0.025]], s * 0.2, 0.13, DARK, 0.01, -1); g.rod([s * ANCH.swingLug[0], -0.05, ANCH.swingLug[1]], [s * ANCH.swingLug[0], 0.05, ANCH.swingLug[1]], 0.026, PIN, 8); }));
  return g.build();
}
function boomGeo(): THREE.BufferGeometry {
  const g = new Geo(), L = BH.boomLength;
  g.prism([[-0.07, -0.03], [-0.02, -0.075], [0.12, -0.09], [0.7, -0.13], [1.5, -0.1], [2.1, -0.02], [L - 0.28, -0.0], [L - 0.28, 0.14], [2.0, 0.24], [1.62, 0.3], [1.1, 0.19], [0.5, 0.115], [0.05, 0.08], [-0.05, 0.05]], 0, 0.19, PAINT, 0.014, -1);
  both((s) => { g.prism([[1.9, -0.03], [2.3, -0.06], [L - 0.06, -0.085], [L + 0.05, -0.07], [L + 0.085, 0.0], [L + 0.05, 0.07], [L - 0.06, 0.1], [2.3, 0.18], [1.9, 0.22]], s * 0.108, 0.032, PAINT, 0.007, -1); // fork
    g.prism([[1.16, 0.18], [1.5, 0.2], [1.46, 0.46], [1.4, 0.51], [1.31, 0.5], [1.24, 0.33]], s * 0.075, 0.022, PAINT2, 0.006, -1); // ram bracket
    g.decal([s * 0.0955, 0.04, -0.92], [0, 0, -s * 0.42], [0, 0.075, 0], DECAL.name, { c: 0xffffff, r: 0.45, d: 0.6 });
    g.tube([[s * 0.11, 0.0, -0.1], [s * 0.112, -0.06, -0.7], [s * 0.112, -0.02, -1.5], [s * 0.135, 0.09, -2.15]], 0.013, HOSE, 12, 5); g.tube([[s * 0.11, 0.03, -0.1], [s * 0.112, -0.03, -0.7], [s * 0.112, 0.01, -1.5], [s * 0.135, 0.12, -2.15]], 0.013, HOSE, 12, 5);
  });
  g.rod([-0.14, 0, -L], [0.14, 0, -L], 0.042, PIN, 12); for (const p of [ANCH.boomArm, ANCH.dipBase]) g.rod([-0.1, p[1], -p[0]], [0.1, p[1], -p[0]], 0.03, PIN, 10);
  return g.build();
}
function dipperGeo(): THREE.BufferGeometry {
  const g = new Geo(), L = BH.dipperLength, h = ANCH.dipHorn, q = ANCH.bktBase;
  g.prism([[h[0] - 0.05, h[1] - 0.04], [-0.14, -0.1], [0.0, -0.115], [0.25, -0.1], [1.1, -0.065], [L - 0.24, -0.1], [L - 0.14, -0.1], [L - 0.03, -0.062], [L + 0.055, -0.03], [L + 0.06, 0.02], [L, 0.06], [1.1, 0.075], [0.4, 0.115], [0.0, 0.145], [-0.25, 0.18], [h[0] - 0.01, h[1] + 0.06], [h[0] - 0.055, h[1] + 0.03]], 0, 0.15, PAINT, 0.012, -1);
  both((s) => { g.prism([[q[0] - 0.09, 0.08], [q[0] + 0.12, 0.08], [q[0] + 0.045, q[1] + 0.035], [q[0] - 0.04, q[1] + 0.035]], s * 0.06, 0.022, PAINT2, 0.005, -1);
    g.tube([[s * 0.1, 0.06, -0.08], [s * 0.088, 0.02, -0.3], [s * 0.086, 0.09, -0.42]], 0.012, HOSE, 8, 5); g.decal([s * 0.0755, -0.005, -0.75], [0, 0, -s * 0.2], [0, 0.045, 0], DECAL.model, { c: 0xffffff, r: 0.45, d: 0.6 }); });
  g.rod([-0.09, h[1], -h[0]], [0.09, h[1], -h[0]], 0.032, PIN, 10); g.rod([-0.09, q[1], -q[0]], [0.09, q[1], -q[0]], 0.028, PIN, 10); g.rod([-0.11, -0.06, -ANCH.bktPivot[0]], [0.11, -0.06, -ANCH.bktPivot[0]], 0.026, PIN, 10); g.rod([-0.135, 0, -L], [0.135, 0, -L], 0.036, PIN, 12);
  return g.build();
}
function rearBucketGeo(W: number): THREE.BufferGeometry {
  const g = new Geo(), hw = W / 2;
  g.prism(RB_OUT.concat(RB_IN), 0, W - 0.03, BUCKET, 0.004, -1);
  both((s) => { g.prism([[0.088, -0.005], [0.064, 0.15], [0.09, 0.305], [0.197, 0.417], [0.38, 0.452], [0.565, 0.406], [0.726, 0.274], [0.845, 0.05], [0.5, 0.05], [0.2, 0.02]], s * (hw - 0.011), 0.022, BUCKET, 0.004, -1); g.prism([[0.84, 0.035], [0.85, 0.06], [0.5, 0.075], [0.21, 0.045], [0.2, 0.015], [0.5, 0.045]], s * (hw - 0.011), 0.03, WORN, 0.004, -1);
    const ex = ANCH.bktEar[0] * Math.cos(ANCH.bktEar[1]), ey = ANCH.bktEar[0] * Math.sin(ANCH.bktEar[1]);
    g.prism([[-0.04, -0.035], [0.03, -0.045], [0.11, -0.005], [0.085, 0.15], [0.11, 0.3], [0.2, 0.41], [0.12, 0.4], [ex - 0.02, ey + 0.045], [ex - 0.05, ey]], s * 0.108, 0.028, BUCKET, 0.006, -1); });
  const ex = ANCH.bktEar[0] * Math.cos(ANCH.bktEar[1]), ey = ANCH.bktEar[0] * Math.sin(ANCH.bktEar[1]); g.rod([-0.13, ey, -ex], [0.13, ey, -ex], 0.026, PIN, 10);
  g.prism([[0.79, 0.06], [0.845, 0.02], [0.865, 0.035], [0.82, 0.1]], 0, W, WORN, 0.003, -1);
  const n = Math.max(3, Math.round(W / 0.145)); for (let i = 0; i < n; i++) g.prism([[0.77, 0.055], [0.84, 0.005], [BH.bucketLength, -0.004], [BH.bucketLength, 0.006], [0.87, 0.07], [0.8, 0.13]], lerp(-hw + 0.04, hw - 0.04, i / (n - 1)), 0.062, WORN, 0.009, -1);
  for (const x of [-0.5, 0.5]) g.prism([[0.2, 0.41], [0.38, 0.445], [0.56, 0.4], [0.72, 0.27], [0.83, 0.07], [0.84, 0.08], [0.735, 0.29], [0.57, 0.425], [0.38, 0.47], [0.19, 0.43]], x * W * 0.55, 0.05, BUCKET, 0.003, -1);
  return g.build();
}

// ------------------------------------------------------------------ attachments
const BK = S.breaker, FK = S.forks;
const RED: Surf = { c: 0x9c3326, r: 0.5, d: 0.8 }, TOOL: Surf = { c: 0x5f605e, r: 0.34, m: 0.85, d: 0.4 };
/** Hydraulic breaker on the rear bucket's pins: hanger, side plates and power cell. The chisel is its own mesh so it can strike. */
function breakerGeo(): THREE.BufferGeometry {
  const g = new Geo(), ex = ANCH.bktEar[0] * Math.cos(ANCH.bktEar[1]), ey = ANCH.bktEar[0] * Math.sin(ANCH.bktEar[1]), r = BK.bodyRadius, a1 = BK.length - 0.34;
  both((s) => {
    g.prism([[-0.05, -0.035], [0.02, -0.055], [0.14, -r * 0.8], [0.24, -r * 0.8], [0.24, r * 0.95], [0.13, ey + 0.02], [ex + 0.03, ey + 0.05], [ex - 0.045, ey + 0.02], [-0.045, 0.1]], s * 0.108, 0.03, BUCKET, 0.007, -1); // hanger ears
    const sp: P2[] = [[0.17, -r * 0.86], [a1 - 0.12, -r * 0.86], [a1 - 0.02, -r * 0.5], [a1 - 0.02, r * 0.5], [a1 - 0.12, r * 0.86], [0.17, r * 0.86]];
    g.prism(sp, s * (r - 0.014), 0.028, RED, 0.008, -1);
    for (const a of [0.25, a1 - 0.15]) for (const b of [-0.1, 0, 0.1]) g.rod([s * (r - 0.004), b, -a], [s * (r + 0.014), b, -a], 0.019, STEEL, 6);
    for (const b of [-0.118, 0.118]) g.rod([s * 0.098, b, -0.19], [s * 0.098, b, -(a1 - 0.04)], 0.017, STEEL, 7); // tie rods
    g.rod([s * 0.1, -0.04, -0.215], [s * 0.19, -0.04, -0.215], 0.022, STEEL, 8); // hose unions
    g.decal([s * (r + 0.0005), 0.0, -0.4], [0, 0, -s * 0.085], [0, 0.03, 0], DECAL.hazard, { c: 0xffffff, r: 0.5, d: 0.7 });
  });
  g.box(0, 0, -0.2, 0.19, r * 1.66, 0.07, BUCKET, 0.01);
  g.rod([0, 0, -0.21], [0, 0, -(a1 - 0.1)], 0.118, DARK, 16); g.rod([0, 0, -0.3], [0, 0, -0.33], 0.126, STEEL, 16); g.rod([0, 0, -(a1 - 0.1)], [0, 0, -a1], 0.105, BLACK, 16, 0.088); g.rod([0, 0, -a1], [0, 0, -(a1 + 0.035)], 0.082, STEEL, 16, 0.072);
  g.rod([-0.13, ey, -ex], [0.13, ey, -ex], 0.026, PIN, 10); g.rod([-0.135, 0, 0], [0.135, 0, 0], 0.034, PIN, 12);
  return g.build();
}
function chiselGeo(): THREE.BufferGeometry {
  const g = new Geo(), a1 = BK.length - 0.34, R0 = BK.pointRadius; // moil point; tip exactly on the spec length
  g.rod([0, 0, -(a1 - 0.06)], [0, 0, -(BK.length - 0.13)], R0, TOOL, 14); g.rod([0, 0, -(BK.length - 0.13)], [0, 0, -BK.length], R0, WORN, 14, 0.009); g.rod([0, 0, -(a1 + 0.05)], [0, 0, -(a1 + 0.062)], R0 * 1.06, WORN, 14); return g.build();
}
/** Pallet forks on the loader bucket's pins. Same shape as the colliders: blade top at the pin, load face at the pin, rack behind it. */
function forksGeo(): THREE.BufferGeometry {
  const g = new Geo(), t = FK.thickness, L = FK.length, h = FK.rackHeight - t, w = FK.rackWidth / 2, ex = FORK_EAR[0] * Math.cos(FORK_EAR[1]), ey = FORK_EAR[0] * Math.sin(FORK_EAR[1]), B = -0.035;
  both((s) => {
    const x = s * FK.spacing / 2; // tine: shank hooked over the carriage bars, then the blade, thinning to the tip
    g.prism([[-t, 0.5], [-t, -0.02], [-t + 0.014, -t], [L - 0.35, -t], [L - 0.35, 0], [0.03, 0], [0, 0.025], [0, 0.5]], x, FK.width, WORN, 0.005);
    { const e = FK.width / 2, z = L - 0.35, T = -t + 0.008; g.loft([[x - e, 0, z - 0.004], [x + e, 0, z - 0.004], [x + e, -t, z - 0.004], [x - e, -t, z - 0.004]], s > 0 ? [[x - e, T, L], [x - e / 2, T, L], [x - e / 2, -t, L], [x - e, -t, L]] : [[x + e / 2, T, L], [x + e, T, L], [x + e, -t, L], [x + e / 2, -t, L]], WORN); } // narrows towards the middle, like the collider
    g.prism([[-t - 0.025, 0.44], [0.004, 0.44], [0.004, 0.52], [-t - 0.025, 0.52]], x, FK.width * 1.25, DARK, 0.005);
    g.box(s * (w - 0.03), h / 2, B, 0.06, h, 0.05, PAINT, 0.008); g.box(s * 0.2, h * 0.76, B, 0.035, h * 0.46, 0.035, PAINT, 0.005); // frame uprights
    for (const q of [-1, 1]) g.prism([[-0.07, 0.03], [-0.04, -0.045], [0.04, -0.045], [0.05, 0.03], [0.01, 0.2], [-0.07, 0.2]], s * ARMX + q * 0.07, 0.022, BUCKET, 0.005); // arm lugs
    g.box(s * 0.7, 0.14, B, 0.13, 0.11, 0.05, PAINT, 0.01);
    for (const q of [-1, 1]) g.prism([[ex - 0.04, ey - 0.03], [B, 0.08], [B + 0.02, 0.08], [B + 0.02, ey + 0.1], [B, ey + 0.1], [ex - 0.03, ey + 0.035]], s * TILTX + q * 0.045, 0.02, BUCKET, 0.005);
    g.rod([s * TILTX - 0.065, ey, ex], [s * TILTX + 0.065, ey, ex], 0.026, PIN, 10); g.rod([s * ARMX - 0.1, 0, 0], [s * ARMX + 0.1, 0, 0], 0.034, PIN, 12);
  });
  g.box(0, 0.12, B, w * 2, 0.09, 0.055, PAINT, 0.012); g.box(0, 0.42, B, w * 2, 0.08, 0.05, PAINT, 0.01); g.box(0, h - 0.025, B, w * 2, 0.05, 0.05, PAINT, 0.01); // carriage bars and top rail
  for (let i = 0; i < 3; i++) g.box(0, 0.54 + i * 0.09, B, w * 2 - 0.08, 0.014, 0.014, DARK, 0.002); // load guard
  g.decal([0, 0.42, B + 0.0255], [0.2, 0, 0], [0, 0.03, 0], DECAL.hazard, { c: 0xffffff, r: 0.5, d: 0.7 });
  return g.build();
}

// ------------------------------------------------------------------ soil in a bucket
/** Heaped surface inside a bucket profile: finds the level that gives the right filled area, then mounds it. */
class Heap {
  mesh: THREE.Mesh; private nx = 9; private nr = 8; private f = -1; private a = 9; private clip: P2[] = []; private area: number; private pos: Float32Array; private jit: Float32Array;
  constructor(private prof: P2[], private width: number, private dir: number, private opening: number, mat: THREE.Material, private bump: number) {
    this.area = polyArea(prof); const g = new THREE.BufferGeometry(), n = (this.nx + 1) * (this.nr + 1), ix: number[] = []; this.pos = new Float32Array(n * 3); this.jit = new Float32Array(n).map((_, i) => noise2(i * 1.7, 3.1) - 0.5);
    for (let r = 0; r < this.nr; r++) for (let c = 0; c < this.nx; c++) { const a = r * (this.nx + 1) + c, b = a + 1, d = a + this.nx + 1; if (dir > 0) ix.push(a, d, b, b, d, d + 1); else ix.push(a, b, d, b, d + 1, d); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setIndex(ix);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.receiveShadow = true;
  }
  /** up = direction of world up in the bucket's own (a,b) plane, radians. */
  update(fill: number, up: number) {
    this.mesh.visible = fill > 0.015; if (!this.mesh.visible) { this.f = -1; return; }
    let d = this.opening - up; d = Math.atan2(Math.sin(d), Math.cos(d)); const ang = up + clamp(d, -0.55, 0.55);
    if (Math.abs(fill - this.f) < 0.008 && Math.abs(ang - this.a) < 0.02) return; this.f = fill; this.a = ang;
    const nx = Math.cos(ang), ny = Math.sin(ang), want = Math.min(0.99, fill) * this.area; let lo = -2, hi = 2;
    for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (polyArea(this.cut(nx, ny, m)) < want) lo = m; else hi = m; }
    const c = (lo + hi) / 2, tx = ny, ty = -nx; let t0 = 9, t1 = -9; for (const p of this.cut(nx, ny, c)) if (Math.abs(p[0] * nx + p[1] * ny - c) < 1e-4) { const t = p[0] * tx + p[1] * ty; t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
    if (t1 < t0) { this.mesh.visible = false; return; }
    const H = this.bump * (0.25 + 0.75 * clamp(fill)) * (1 + Math.max(0, fill - 1)) * clamp((t1 - t0) * 2.2); let k = 0;
    for (let r = 0; r <= this.nr; r++) for (let q = 0; q <= this.nx; q++) {
      const v = r / this.nr, u = q / this.nx, m = Math.pow(Math.sin(Math.PI * clamp(v, 0.001, 0.999)), 0.8) * Math.pow(Math.sin(Math.PI * clamp(u, 0.001, 0.999)), 0.45), h = H * m + this.jit[k] * 0.05 * Math.min(1, m * 2), t = lerp(t0, t1, v);
      const a = nx * (c + h) + tx * t, b = ny * (c + h) + ty * t; this.pos[k * 3] = (u - 0.5) * this.width; this.pos[k * 3 + 1] = b; this.pos[k * 3 + 2] = a * this.dir; k++;
    }
    const g = this.mesh.geometry; g.attributes.position.needsUpdate = true; g.computeVertexNormals();
    if (g.attributes.normal.getY(0) * ny + g.attributes.normal.getZ(0) * nx * this.dir < 0) { const n = g.attributes.normal.array as Float32Array; for (let i = 0; i < n.length; i++) n[i] = -n[i]; const ix = g.index!.array as Uint16Array; for (let i = 0; i < ix.length; i += 3) { const s = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = s; } g.index!.needsUpdate = true; }
  }
  setWidth(w: number) { this.width = w; this.f = -1; }
  private cut(nx: number, ny: number, c: number): P2[] {
    const o = this.clip; o.length = 0; const P = this.prof;
    for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], a = p[0] * nx + p[1] * ny - c, b = q[0] * nx + q[1] * ny - c; if (a <= 0) o.push(p); if ((a < 0) !== (b < 0)) { const t = a / (a - b); o.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }
    return o;
  }
}
const polyArea = (P: P2[]) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };

// ------------------------------------------------------------------ assembly
const MAXR = 14; const Y = new THREE.Vector3(0, 1, 0), tA = new THREE.Vector3(), tB = new THREE.Vector3(), tD = new THREE.Vector3(), tQ = new THREE.Quaternion(), tM = new THREE.Matrix4(), tS = new THREE.Vector3(), tI = new THREE.Quaternion();
/** All hydraulic rams in three instanced draws: barrels, rods, eyes. */
class Rams {
  barrel: THREE.InstancedMesh; rodm: THREE.InstancedMesh; eye: THREE.InstancedMesh; private n = 0;
  constructor(mat: THREE.Material) {
    const b = new Geo().rod([0, 0, 0], [0, 0.95, 0], 1, DARK, 14).rod([0, 0.93, 0], [0, 1, 0], 1.12, STEEL, 14).build(), r = new Geo().rod([0, 0, 0], [0, 1, 0], 1, CHROME, 12).build(), e = new Geo().rod([-1, 0, 0], [1, 0, 0], 1, DARK, 12).build();
    this.barrel = new THREE.InstancedMesh(b, mat, MAXR); this.rodm = new THREE.InstancedMesh(r, mat, MAXR); this.eye = new THREE.InstancedMesh(e, mat, MAXR * 2);
    for (const m of [this.barrel, this.rodm, this.eye]) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = true; m.customDepthMaterial = castInstanced; m.receiveShadow = true; }
  }
  begin() { this.n = 0; }
  /** Barrel pinned at a, rod pinned at b (root space). tx = axis of the pins. */
  put(ax: number, ay: number, az: number, bx: number, by: number, bz: number, ram: Ram, rb: number, rr: number, pinX = true, yaw = 0) {
    tA.set(ax, ay, az); tB.set(bx, by, bz); tD.subVectors(tB, tA); const L = tD.length(); tD.divideScalar(L); tQ.setFromUnitVectors(Y, tD);
    const gap = rb * 0.9, Lb = ram.min - gap * 1.9, i = this.n++;
    tS.copy(tA).addScaledVector(tD, gap * 0.8); this.barrel.setMatrixAt(i, tM.compose(tS, tQ, tA2.set(rb, Lb, rb)));
    const Lr = L - Lb - gap * 0.8 + 0.03; tS.copy(tB).addScaledVector(tD, -Lr); this.rodm.setMatrixAt(i, tM.compose(tS, tQ, tA2.set(rr, Lr, rr)));
    const qe = pinX ? tI.setFromAxisAngle(Y, -yaw) : tI.setFromAxisAngle(Z1, Math.PI / 2);
    this.eye.setMatrixAt(i * 2, tM.compose(tA, qe, tA2.set(rb * 0.95, rb * 0.98, rb * 0.98))); this.eye.setMatrixAt(i * 2 + 1, tM.compose(tB, qe, tA2.set(rb * 0.95, rb * 0.92, rb * 0.92)));
  }
  end() { this.barrel.count = this.rodm.count = this.n; this.eye.count = this.n * 2; for (const m of [this.barrel, this.rodm, this.eye]) m.instanceMatrix.needsUpdate = true; }
}
const tA2 = new THREE.Vector3(), Z1 = new THREE.Vector3(0, 0, 1);

/** Hoses that bend with the joints. Each is a cubic curve between two moving fittings. */
class Hoses {
  mesh: THREE.Mesh; private seg = 9; private sd = 5; private pos: Float32Array; private nor: Float32Array; private k = 0;
  constructor(n: number, mat: THREE.Material) {
    const per = (this.seg + 1) * this.sd, g = new THREE.BufferGeometry(), N = n * per, ix: number[] = []; this.pos = new Float32Array(N * 3); this.nor = new Float32Array(N * 3); const col = new Float32Array(N * 3).fill(0.008), srf = new Float32Array(N * 4), uv = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { srf.set([0.7, 0, 0, 0.3], i * 4); uv.set([0.004, 0.996], i * 2); }
    for (let h = 0; h < n; h++) for (let s = 0; s < this.seg; s++) for (let j = 0; j < this.sd; j++) { const a = h * per + s * this.sd + j, b = h * per + s * this.sd + (j + 1) % this.sd; ix.push(a, b, a + this.sd, b, b + this.sd, a + this.sd); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aSrf', new THREE.BufferAttribute(srf, 4)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(ix);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.customDepthMaterial = castPlain;
  }
  begin() { this.k = 0; }
  put(p0: THREE.Vector3, t0: THREE.Vector3, p1: THREE.Vector3, t1: THREE.Vector3, r: number) {
    for (let s = 0; s <= this.seg; s++) {
      const t = s / this.seg, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
      const X = a * p0.x + b * (p0.x + t0.x) + c * (p1.x + t1.x) + d * p1.x, Yy = a * p0.y + b * (p0.y + t0.y) + c * (p1.y + t1.y) + d * p1.y, Zz = a * p0.z + b * (p0.z + t0.z) + c * (p1.z + t1.z) + d * p1.z;
      const da = 3 * u * u, db = 6 * u * t, dc = 3 * t * t; tD.set(da * t0.x + db * (p1.x + t1.x - p0.x - t0.x) - dc * t1.x, da * t0.y + db * (p1.y + t1.y - p0.y - t0.y) - dc * t1.y, da * t0.z + db * (p1.z + t1.z - p0.z - t0.z) - dc * t1.z).normalize();
      tS.set(1, 0, 0).addScaledVector(tD, -tD.x); if (tS.lengthSq() < 0.05) tS.set(0, 1, 0).addScaledVector(tD, -tD.y); tS.normalize(); tA2.crossVectors(tD, tS);
      for (let j = 0; j < this.sd; j++) { const q = j / this.sd * 6.2832, cs = Math.cos(q), sn = Math.sin(q), nx = tS.x * cs + tA2.x * sn, ny = tS.y * cs + tA2.y * sn, nz = tS.z * cs + tA2.z * sn, o = this.k * 3; this.pos[o] = X + nx * r; this.pos[o + 1] = Yy + ny * r; this.pos[o + 2] = Zz + nz * r; this.nor[o] = nx; this.nor[o + 1] = ny; this.nor[o + 2] = nz; this.k++; }
    }
  }
  end() { const g = this.mesh.geometry; g.setDrawRange(0, this.k / ((this.seg + 1) * this.sd) * this.seg * this.sd * 6); this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.normal.needsUpdate = true; }
}

export class Machine {
  root = new THREE.Group(); surf: SurfMat; glass: THREE.Mesh; operator: THREE.Mesh; eye = new THREE.Object3D(); exhaust = new THREE.Vector3(-0.3, 2.42, 0.62);
  swing = new THREE.Group(); boom = new THREE.Group(); dipper = new THREE.Group(); bucket = new THREE.Group(); arm = new THREE.Group(); lbucket = new THREE.Group();
  private seat = new THREE.Group(); private axle: THREE.Mesh; private wheels: THREE.Mesh[] = []; private steer: THREE.Mesh; private levers: THREE.Mesh[] = []; private legs: { outer: THREE.Mesh; inner: THREE.Mesh; pad: THREE.Mesh }[] = [];
  private rocker: THREE.Mesh; private link: THREE.Mesh; private tilt: { rocker: THREE.Mesh; link: THREE.Mesh }[] = []; private rams: Rams; private hoses: Hoses; private heapF: Heap; private heapR: Heap; private rearMesh: THREE.Mesh; private frontMesh: THREE.Mesh; private chisel: THREE.Mesh; private rearKind = ''; private frontKind = 'bucket'; private geos = new Map<string, THREE.BufferGeometry>(); private blow = 0;
  private seatA = 0; private beaconT = 0; private tint = { f: new THREE.Color(SOIL_HEX.topsoil), r: new THREE.Color(SOIL_HEX.topsoil) }; soilF: THREE.MeshStandardMaterial; soilR: THREE.MeshStandardMaterial;
  constructor(decals: THREE.Texture, soilMat: () => THREE.MeshStandardMaterial) {
    this.surf = surfMaterial({ decals }); const M = this.surf.mat, MI = surfMaterial({ decals, u: this.surf.u, tag: 'i' }).mat; // instanced twin: one material used both ways makes three.js look its program up again every frame
    const mesh = (g: THREE.BufferGeometry | Geo, parent: THREE.Object3D, shadow = true) => { const m = new THREE.Mesh(g instanceof Geo ? g.build() : g, M); m.castShadow = shadow; m.customDepthMaterial = castPlain; m.receiveShadow = true; parent.add(m); return m; };
    const R = this.root; mesh(buildBody(), R);
    this.glass = new THREE.Mesh(glassGeo(), new THREE.MeshStandardMaterial({ color: 0x1a2a2a, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0, envMapIntensity: 2.2, side: THREE.DoubleSide, depthWrite: false })); this.glass.renderOrder = 4; R.add(this.glass);
    this.seat.position.set(0, 1.1, -0.66); R.add(this.seat); mesh(seatGeo(), this.seat, false); this.operator = mesh(operatorGeo(), this.seat, false);
    const sw = new Geo(); sw.add(new THREE.TorusGeometry(0.18, 0.016, 7, 22).rotateX(Math.PI / 2), BLACK); for (let i = 0; i < 3; i++) { const a = i * 2.094 + 1.57; sw.rod([0, -0.02, 0], [Math.cos(a) * 0.175, 0, Math.sin(a) * 0.175], 0.011, TRIM2, 5); } sw.rod([0, -0.035, 0], [0, 0.012, 0], 0.045, BLACK, 10); sw.rod([0.14, 0.01, 0.08], [0.14, 0.05, 0.08], 0.018, BLACK, 7);
    const col = new THREE.Group(); col.position.set(0, 1.755, -0.065); col.rotation.x = -0.29; R.add(col); this.steer = mesh(sw, col, false);
    for (const x of [-0.14, 0.14]) { const l = new Geo().rod([0, 0, 0], [0, 0.24, 0], 0.011, STEEL, 6).box(0, 0.27, 0, 0.042, 0.075, 0.042, BLACK, 0.016).rod([0, -0.01, 0], [0, 0.05, 0], 0.035, BLACK, 8, 0.014); const m = mesh(l, R, false); m.position.set(x, 1.56, -1.06); this.levers.push(m); }
    // wheels and steering axle
    const ax = new Geo().box(0, 0, 0, 1.1, 0.13, 0.13, DARK, 0.025).box(0, -0.02, 0.05, 0.3, 0.2, 0.2, DARK, 0.05).rod([-0.5, 0.01, -0.13], [0.5, 0.01, -0.13], 0.018, STEEL, 7); both((s) => ax.box(s * 0.6, 0, 0, 0.12, 0.2, 0.14, DARK, 0.03)); this.axle = mesh(ax, R);
    const wf = wheelGeo(S.front.radius, S.front.width, 15, 0.27, 28), wr = wheelGeo(S.rear.radius, S.rear.width, 18, 0.36, 32);
    for (let i = 0; i < 4; i++) { const p = new THREE.Group(); R.add(p); const m = mesh(i < 2 ? wf : wr, p); this.wheels.push(m); }
    // loader
    this.arm.position.set(0, LB.pivot.y, LB.pivot.z); R.add(this.arm); mesh(loaderArmGeo(), this.arm); this.lbucket.position.z = LARM; this.arm.add(this.lbucket); this.frontMesh = mesh(loaderBucketGeo(), this.lbucket); this.geos.set('f-bucket', this.frontMesh.geometry);
    const lk = (L: number, w: number, t: number, off: number, s: Surf) => { const g = new Geo(); both((k) => g.prism([[-0.055, -0.02], [0, -w], [L, -w], [L + 0.055, -0.02], [L + 0.055, 0.02], [L, w], [0, w], [-0.055, 0.02]], k * off, t, s, 0.005)); g.rod([-off - 0.02, 0, L], [off + 0.02, 0, L], 0.026, PIN, 10); return g; };
    const rk = lk(ANCH.tiltRocker, 0.05, 0.022, 0.058, PAINT2).build(), ll = lk(ANCH.tiltLink, 0.04, 0.02, 0.022 + 0.0, DARK).build();
    both((s) => { const r = mesh(rk, this.arm), l = mesh(ll, this.arm); r.position.x = l.position.x = s * TILTX; this.tilt.push({ rocker: r, link: l }); });
    // backhoe
    this.swing.position.z = KP.z; R.add(this.swing); mesh(kingpostGeo(), this.swing); this.boom.position.set(0, KP.y, -BH.boomOffset); this.swing.add(this.boom); mesh(boomGeo(), this.boom);
    this.dipper.position.z = -BH.boomLength; this.boom.add(this.dipper); mesh(dipperGeo(), this.dipper); this.bucket.position.z = -BH.dipperLength; this.dipper.add(this.bucket); this.rearMesh = mesh(rearBucketGeo(BH.width), this.bucket); this.rearKind = 'standard'; this.geos.set('r-standard', this.rearMesh.geometry); this.chisel = mesh(chiselGeo(), this.bucket); this.chisel.visible = false;
    this.rocker = mesh(lk(ANCH.bktRocker, 0.036, 0.018, 0.092, PAINT2), this.dipper); this.link = mesh(lk(ANCH.bktLink, 0.036, 0.018, 0.066, DARK), this.dipper);
    // stabilisers
    both((s) => {
      const o = new Geo().box(0, 0, 0.26, 0.1, 0.12, 0.62, PAINT, 0.012), i = new Geo().box(0, 0, 0.35, 0.075, 0.092, 0.7, STEEL, 0.008), p = new Geo().box(0, 0.02, 0, TS.padHalf * 2, 0.04, TS.padHalf * 1.9, STEEL, 0.012); both((q) => p.prism([[-0.07, 0.03], [0.07, 0.03], [0.045, 0.13], [-0.045, 0.13]], q * 0.06, 0.02, PAINT2, 0.005)); for (const z of [-0.12, 0, 0.12]) p.box(0, -0.008, z, TS.padHalf * 1.8, 0.02, 0.025, STEEL, 0.004);
      this.legs.push({ outer: mesh(o, R), inner: mesh(i, R), pad: mesh(p, R) });
    });
    this.rams = new Rams(MI); R.add(this.rams.barrel, this.rams.rodm, this.rams.eye); this.hoses = new Hoses(8, M); R.add(this.hoses.mesh);
    this.soilF = soilMat(); this.soilR = soilMat();
    this.heapF = new Heap(LB_IN.slice(0, 7).concat([[0.84, 0.01]]), LB.width - 0.06, 1, Math.atan2(0.53, 0.82), this.soilF, 0.24); this.lbucket.add(this.heapF.mesh);
    this.heapR = new Heap(RB_IN.slice(), BH.width - 0.05, -1, -Math.PI / 2, this.soilR, 0.13); this.bucket.add(this.heapR.mesh);
  }
  /** Fit what the tuning says. Models are built on first use and kept, so swapping back is instant. */
  setTools(t: Readonly<Tuning>) {
    const rear = t.rearTool === 'breaker' ? 'breaker' : t.rearBucket, front = t.frontTool ?? 'bucket';
    if (rear !== this.rearKind) { this.rearKind = rear; const w = BH.width * (rear === 'narrow' ? 0.5 : rear === 'wide' ? 1.5 : 1); this.rearMesh.geometry = this.geo('r-' + rear, () => rear === 'breaker' ? breakerGeo() : rearBucketGeo(w)); this.chisel.visible = rear === 'breaker'; this.heapR.setWidth(w - 0.05); }
    if (front !== this.frontKind) { this.frontKind = front; this.frontMesh.geometry = this.geo('f-' + front, () => front === 'forks' ? forksGeo() : loaderBucketGeo()); }
  }
  private geo(k: string, f: () => THREE.BufferGeometry) { let g = this.geos.get(k); if (!g) this.geos.set(k, (g = f())); return g; }
  setPaint(hex: string) { this.surf.u.uPaint.value.set(hex); }
  /** Blue-black exhaust tip etc. are static; everything that moves is set here. */
  update(dt: number, sim: Sim, c: Controls, inCab: boolean) {
    const s: MachineState = sim.state, R = this.root; R.position.set(s.pos.x, s.pos.y, s.pos.z); R.quaternion.set(s.quat.x, s.quat.y, s.quat.z, s.quat.w);
    // joints
    this.arm.rotation.x = -s.loaderArm; this.lbucket.rotation.x = -s.loaderBucket; this.swing.rotation.y = -s.swing; this.boom.rotation.x = s.boom; this.dipper.rotation.x = s.dipper; this.bucket.rotation.x = s.bucket;
    // wheels
    for (let i = 0; i < 4; i++) { const w = s.wheels[i], m = this.wheels[i], p = m.parent!; p.position.set(w.pos.x, w.pos.y, w.pos.z); p.rotation.y = (i < 2 ? w.steer : 0) + (i % 2 ? Math.PI : 0); m.rotation.x = i % 2 ? -w.spin : w.spin; }
    const a = s.wheels[0].pos, b = s.wheels[1].pos; this.axle.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); this.axle.rotation.z = Math.atan2(a.y - b.y, a.x - b.x);
    // cab
    const want = s.seat === 'dig' ? Math.PI : 0; this.seatA += (want - this.seatA) * (1 - Math.exp(-dt * 5)); this.seat.rotation.y = this.seatA; this.seat.position.z = lerp(-0.66, -0.5, this.seatA / Math.PI);
    this.steer.rotation.y = s.wheels[0].steer * 4.5; this.levers[0].rotation.set(-c.boom * 0.3, 0, -c.swing * 0.3); this.levers[1].rotation.set(-c.dipper * 0.3, 0, -c.bucket * 0.3); this.operator.visible = !inCab; this.glass.visible = !inCab;
    // stabilisers
    for (let i = 0; i < 2; i++) {
      const sg = i ? -1 : 1, t = i ? s.stabR : s.stabL, L = this.legs[i], py = lerp(TS.upY, TS.downY, t) + 0.09, dx = TS.x - HINGE.x, dy = py - HINGE.y, ln = Math.hypot(dx, dy);
      // leg meshes run along +Z; turn them to point outwards and down
      L.outer.position.set(sg * HINGE.x, HINGE.y, HINGE.z); tD.set(sg * dx / ln, dy / ln, 0); tQ.setFromUnitVectors(Z1, tD); L.outer.quaternion.copy(tQ); L.inner.quaternion.copy(tQ); L.inner.position.set(sg * (TS.x - dx / ln * 0.7), py - dy / ln * 0.7, HINGE.z); L.pad.position.set(sg * TS.x, py - 0.09, TS.z);
    }
    // linkages
    const tl = tiltLinkage(s.loaderBucket, this.frontKind === 'forks' ? FORK_EAR : ANCH.tiltEar); for (const t of this.tilt) { setBar(t.rocker, ANCH.tiltPivot, tl.K, 1); setBar(t.link, tl.K, tl.H, 1); }
    const bl = bucketLinkage(s.bucket); setBar(this.rocker, ANCH.bktPivot, bl.K, -1); setBar(this.link, bl.K, bl.H, -1);
    this.updateRams(s, tl.K, bl.K); this.updateHoses(s);
    // breaker: quick down-stroke, slower return; the whole tool jumps a little against the ground
    if (this.rearKind === 'breaker') { const h = s.hammer, bite = h?.bite ?? 0; if (h && h.rate > 0) { this.blow = (this.blow + Math.min(dt * h.rate, 0.45)) % 1; const f = this.blow, up = f < 0.25 ? 1 - f * 4 : (f - 0.25) / 0.75; this.chisel.position.z = 0.055 * up; this.rearMesh.position.set((Math.random() - 0.5) * 0.004, 0, (0.004 + 0.01 * bite) * (1 - up)); } else { this.chisel.position.z += (0 - this.chisel.position.z) * Math.min(1, dt * 12); this.rearMesh.position.set(0, 0, 0); } }
    else if (this.rearMesh.position.z) this.rearMesh.position.set(0, 0, 0);
    // soil
    const up = tA.set(0, 1, 0).applyQuaternion(tQ.copy(R.quaternion).invert()), ca = s.loaderArm + s.loaderBucket, upF = Math.atan2(up.y, up.z) - ca; this.heapF.update(this.frontKind === 'bucket' ? s.front.fill : 0, upF);
    const so = -up.z * Math.cos(s.swing) + up.x * Math.sin(s.swing); this.heapR.update(this.rearKind === 'breaker' ? 0 : s.rear.fill, Math.atan2(up.y, so) - (s.boom + s.dipper + s.bucket));
    this.soilTint(s.front, this.soilF, this.tint.f, dt); this.soilTint(s.rear, this.soilR, this.tint.r, dt);
    // lamps
    const e = this.surf.u.uEm.value, on = c.lights, run = s.engineOn; e[1].setRGB(1, 0.95, 0.82).multiplyScalar(on ? 6 : 0.0); e[2].copy(e[1]); this.beaconT += dt; const fl = c.beacon ? Math.pow(Math.max(0, Math.sin(this.beaconT * 7)), 4) : 0; e[3].setRGB(1, 0.35, 0.02).multiplyScalar(c.beacon ? 0.7 + fl * 9 : 0);
    e[4].setRGB(1, 0.05, 0.02).multiplyScalar(c.brake > 0.1 || c.parkBrake && run ? 1.3 : on ? 0.5 : 0); e[5].setRGB(1, 0.4, 0.02).multiplyScalar(0); e[6].setRGB(0.5, 0.55, 0.5).multiplyScalar(on ? 0.5 : 0.1); this.beacon = fl;
  }
  beacon = 0;
  private soilTint(p: Payload, m: THREE.MeshStandardMaterial, c: THREE.Color, dt: number) { if (p.fill <= 0.01) c.set(SOIL_HEX[p.soil] ?? SOIL_HEX.topsoil); m.color.lerp(tC.set(SOIL_HEX[p.soil] ?? SOIL_HEX.topsoil), 1 - Math.exp(-dt * 4)); }
  private updateRams(s: MachineState, kT: P2, kB: P2) {
    const r = this.rams, pz = LB.pivot.z, py = LB.pivot.y; r.begin();
    const la = rot(ANCH.liftArm, s.loaderArm), tb = rot(ANCH.tiltBase, s.loaderArm), tk = rot(kT, s.loaderArm);
    for (const k of [1, -1]) { r.put(k * LIFTX, py + ANCH.liftBase[1], pz + ANCH.liftBase[0], k * LIFTX, py + la[1], pz + la[0], RAMS.lift, 0.05, 0.026); r.put(k * TILTX, py + tb[1], pz + tb[0], k * TILTX, py + tk[1], pz + tk[0], RAMS.tilt, 0.036, 0.02); }
    const sn = Math.sin(s.swing), cs = Math.cos(s.swing), foot: P2 = [BH.boomOffset, KP.y]; // plane (out, y) -> root
    const pt = (p: P2, x: number, o: THREE.Vector3) => o.set(sn * p[0] + cs * x, p[1], KP.z - cs * p[0] + sn * x);
    const pair = (a: P2, b: P2, ram: Ram, rb: number, rr: number) => { pt(a, 0, pA); pt(b, 0, pB); r.put(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z, ram, rb, rr, true, s.swing); };
    pair(add(foot, ANCH.boomBase), add(foot, rot(ANCH.boomArm, s.boom)), RAMS.boom, 0.06, 0.032);
    const el = add(foot, rot([BH.boomLength, 0], s.boom)), a2 = s.boom + s.dipper; pair(add(foot, rot(ANCH.dipBase, s.boom)), add(el, rot(ANCH.dipHorn, a2)), RAMS.dipper, 0.052, 0.029); pair(add(el, rot(ANCH.bktBase, a2)), add(el, rot(kB, a2)), RAMS.bucket, 0.042, 0.023);
    for (const k of [1, -1]) { const x = k * ANCH.swingLug[0], b = ANCH.swingLug[1]; r.put(k * ANCH.swingBase[0], 0.52, KP.z + ANCH.swingBase[1], cs * x - sn * b, 0.52, KP.z + sn * x + cs * b, RAMS.swing, 0.042, 0.024, false); }
    for (let i = 0; i < 2; i++) { const k = i ? -1 : 1, L = this.legs[i]; tA.set(0, 0.075, 0.5).applyQuaternion(L.outer.quaternion); const sx = L.outer.position; r.put(k * 0.34, 1.07, HINGE.z + 0.005, sx.x + tA.x, sx.y + tA.y, HINGE.z, LEG, 0.034, 0.019, false); }
    r.end();
  }
  private updateHoses(s: MachineState) {
    const h = this.hoses; h.begin(); this.swing.updateMatrix(); this.boom.updateMatrix(); this.dipper.updateMatrix(); m1.multiplyMatrices(this.swing.matrix, this.boom.matrix); m2.multiplyMatrices(m1, this.dipper.matrix);
    for (const k of [1, -1]) { // elbow loops
      for (const q of [0, 0.03]) { pA.set(k * 0.135, 0.09 + q, -2.15).applyMatrix4(m1); qA.set(k * 0.05, 0.05 + q, -0.32).transformDirection(m1).multiplyScalar(0.3); pB.set(k * 0.1, 0.06 + q * 0.6, -0.08).applyMatrix4(m2); qB.set(k * 0.35, 0.9, 0.25).transformDirection(m2).multiplyScalar(0.3); h.put(pA, qA, pB, qB, 0.0125); }
      pA.set(k * 0.14, 0.9, -1.8); qA.set(k * 0.12, 0.28, -0.12); pB.set(k * 0.11, 0.02, -0.1).applyMatrix4(m1); qB.set(k * 0.2, 0.3, 0.9).transformDirection(m1).multiplyScalar(0.28); h.put(pA, qA, pB, qB, 0.015);
    }
    if (this.rearKind === 'breaker') { this.bucket.updateMatrix(); m3.multiplyMatrices(m2, this.bucket.matrix); for (const k of [1, -1]) { pA.set(k * 0.09, 0.05, -BH.dipperLength + 0.62).applyMatrix4(m2); qA.set(k * 0.35, 0.35, -0.5).transformDirection(m2).multiplyScalar(0.3); pB.set(k * 0.19, -0.04, -0.215).applyMatrix4(m3); qB.set(k * 0.9, 0.25, 0.3).transformDirection(m3).multiplyScalar(0.26); h.put(pA, qA, pB, qB, 0.0135); } }
    h.end();
  }
}
const tC = new THREE.Color(), pA = new THREE.Vector3(), pB = new THREE.Vector3(), qA = new THREE.Vector3(), qB = new THREE.Vector3(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4(), m3 = new THREE.Matrix4();
const LEG: Ram = (() => { let min = 9, max = 0; for (let i = 0; i <= 10; i++) { const py = lerp(TS.upY, TS.downY, i / 10) + 0.09, dx = TS.x - HINGE.x, dy = py - HINGE.y, l = Math.hypot(dx, dy), D = Math.hypot(HINGE.x + dx / l * 0.5 + 0.06 - 0.34, HINGE.y + dy / l * 0.5 + 0.05 - 1.07); min = Math.min(min, D); max = Math.max(max, D); } return { min: min - 0.03, max }; })();
/** Lays a bar mesh (built along +a) between two planar joints. */
function setBar(m: THREE.Mesh, p: P2, q: P2, dir: number) { m.position.y = p[1]; m.position.z = p[0] * dir; const a = Math.atan2(q[1] - p[1], q[0] - p[0]); m.rotation.x = -a; if (dir < 0) { m.rotation.set(a + Math.PI, 0, 0); } }
