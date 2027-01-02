/** Mesh builder: everything in the game is generated through this. One vertex format, so parts merge into few draw calls. */
import * as THREE from 'three';

/** Surface look. c colour (or shade when p = 1), r roughness, m metalness, p = takes the paint colour, e = lamp slot, d = how much dirt sticks. */
export interface Surf { c: number; r: number; m?: number; p?: number; e?: number; d?: number }
const cc = new THREE.Color(), vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3(), vN = new THREE.Vector3();
type P2 = [number, number];

export class Geo {
  pos: number[] = []; nor: number[] = []; col: number[] = []; srf: number[] = []; uv: number[] = []; idx: number[] = [];
  m = new THREE.Matrix4(); private nm = new THREE.Matrix3(); private stack: THREE.Matrix4[] = [];
  /** Distant scenery: leave every chamfer out. */
  plain = false;
  /** Run fn with an extra local transform. */
  in(x: number, y: number, z: number, rx: number, ry: number, rz: number, fn: () => void): this {
    this.stack.push(this.m.clone());
    this.m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
    this.nm.getNormalMatrix(this.m); fn(); this.m = this.stack.pop()!; this.nm.getNormalMatrix(this.m); return this;
  }
  get count() { return this.pos.length / 3; }
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, s: Surf, u = 0.004, v = 0.996): number {
    vA.set(x, y, z).applyMatrix4(this.m); vN.set(nx, ny, nz).applyMatrix3(this.nm).normalize();
    this.pos.push(vA.x, vA.y, vA.z); this.nor.push(vN.x, vN.y, vN.z);
    cc.set(s.c); this.col.push(cc.r, cc.g, cc.b);
    this.srf.push(s.r, s.m ?? 0, (s.p ?? 0) * 0.99 + 0.0001, (s.e ?? 0) + Math.min(0.99, (s.d ?? 1) * 0.5));
    this.uv.push(u, v); return this.count - 1;
  }
  /** Adds a triangle wound to agree with its vertex normals, so mirrored parts come out right. */
  tri(a: number, b: number, c: number) {
    const p = this.pos, n = this.nor;
    vA.set(p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]);
    vB.set(p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]);
    vC.crossVectors(vA, vB); if (vC.lengthSq() < 1e-16) return;
    const d = vC.x * (n[a * 3] + n[b * 3] + n[c * 3]) + vC.y * (n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1]) + vC.z * (n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]);
    if (d >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b);
  }
  quad(a: number, b: number, c: number, d: number) { this.tri(a, b, c); this.tri(a, c, d); }
  /** Box centred at (x,y,z) with chamfered, smoothly shaded edges. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, s: Surf, b = 0.012): this {
    b = this.plain ? 0 : Math.min(b, w * 0.45, h * 0.45, d * 0.45);
    const H = [w / 2, h / 2, d / 2], I: number[][][] = [];
    if (b <= 0.0011) { // plain box, 12 triangles
      for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) {
        const q: number[] = []; const u = (ax + 1) % 3, w2 = (ax + 2) % 3;
        for (const [su, sw] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const c = [0, 0, 0], n = [0, 0, 0]; c[ax] = sg * H[ax]; c[u] = su * H[u]; c[w2] = sw * H[w2]; n[ax] = sg; q.push(this.v(x + c[0], y + c[1], z + c[2], n[0], n[1], n[2], s)); }
        this.quad(q[0], q[1], q[2], q[3]);
      }
      return this;
    }
    for (let o = 0; o < 8; o++) { // per corner: one vertex on each of the 3 faces
      const sg = [o & 1 ? 1 : -1, o & 2 ? 1 : -1, o & 4 ? 1 : -1]; I[o] = [];
      for (let ax = 0; ax < 3; ax++) {
        const c = [0, 1, 2].map((k) => sg[k] * (H[k] - (k === ax ? 0 : b))), n = [0, 0, 0]; n[ax] = sg[ax];
        I[o][ax] = [this.v(x + c[0], y + c[1], z + c[2], n[0], n[1], n[2], s)];
      }
      this.tri(I[o][0][0], I[o][1][0], I[o][2][0]);
    }
    for (let ax = 0; ax < 3; ax++) {
      const u = 1 << ((ax + 1) % 3), w2 = 1 << ((ax + 2) % 3);
      for (const a of [0, 1 << ax]) this.quad(I[a][ax][0], I[a | u][ax][0], I[a | u | w2][ax][0], I[a | w2][ax][0]);
      // edges running along axis ax
      const f = (ax + 1) % 3, g = (ax + 2) % 3;
      for (const a of [0, u, w2, u | w2]) this.quad(I[a][f][0], I[a | (1 << ax)][f][0], I[a | (1 << ax)][g][0], I[a][g][0]);
    }
    return this;
  }
  /** Cylinder/cone between two points. */
  rod(a: number[], b: number[], r: number, s: Surf, seg = 10, r2 = r, caps = true): this {
    const A = new THREE.Vector3(...a as [number, number, number]), B = new THREE.Vector3(...b as [number, number, number]), D = B.clone().sub(A).normalize();
    const U = new THREE.Vector3(Math.abs(D.y) > 0.9 ? 1 : 0, Math.abs(D.y) > 0.9 ? 0 : 1, 0).cross(D).normalize(), W = new THREE.Vector3().crossVectors(D, U);
    let pa = 0, pb = 0, ca = 0, cb = 0; const c0 = caps ? this.v(A.x, A.y, A.z, -D.x, -D.y, -D.z, s) : 0, c1 = caps ? this.v(B.x, B.y, B.z, D.x, D.y, D.z, s) : 0;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg * Math.PI * 2, c = Math.cos(t), q = Math.sin(t), nx = U.x * c + W.x * q, ny = U.y * c + W.y * q, nz = U.z * c + W.z * q;
      const x0 = A.x + nx * r, y0 = A.y + ny * r, z0 = A.z + nz * r, x1 = B.x + nx * r2, y1 = B.y + ny * r2, z1 = B.z + nz * r2;
      const na = this.v(x0, y0, z0, nx, ny, nz, s), nb = this.v(x1, y1, z1, nx, ny, nz, s);
      if (i) this.quad(pa, na, nb, pb); pa = na; pb = nb;
      if (caps) {
        const ea = this.v(x0, y0, z0, -D.x, -D.y, -D.z, s), eb = this.v(x1, y1, z1, D.x, D.y, D.z, s);
        if (i) { this.tri(c0, ca, ea); this.tri(c1, cb, eb); } ca = ea; cb = eb;
      }
    }
    return this;
  }
  /** Surface of revolution about X. pts are [x, radius], faces to the left of the direction of travel (outwards when x rises); flip reverses. */
  lathe(pts: P2[], s: Surf | Surf[], seg = 24, cx = 0, cy = 0, cz = 0, flip = false): this {
    for (let k = 0; k + 1 < pts.length; k++) {
      const [x0, r0] = pts[k], [x1, r1] = pts[k + 1], dx = x1 - x0, dr = r1 - r0, l = Math.hypot(dx, dr) || 1;
      const f = flip ? -1 : 1, nx = -dr / l * f, nr = dx / l * f;
      const sf = Array.isArray(s) ? s[k] : s; let pa = 0, pb = 0;
      for (let i = 0; i <= seg; i++) {
        const t = i / seg * Math.PI * 2, c = Math.cos(t), q = Math.sin(t);
        const a = this.v(cx + x0, cy + c * r0, cz + q * r0, nx, nr * c, nr * q, sf), b = this.v(cx + x1, cy + c * r1, cz + q * r1, nx, nr * c, nr * q, sf);
        if (i) this.quad(pa, a, b, pb); pa = a; pb = b;
      }
    }
    return this;
  }
  /** Extrudes a side-view polygon [a, y] along X, width w centred on x. z = a * dir. Chamfered rims, smooth round corners under ~40 deg. */
  /** Flat-faced solid between two four-cornered ends listed in the same order round. */
  loft(a: number[][], b: number[][], s: Surf): this {
    const mid = [0, 1, 2].map((k) => (a.reduce((t, p) => t + p[k], 0) + b.reduce((t, p) => t + p[k], 0)) / 8);
    const face = (q: number[][]) => { const u = q[2].map((v, k) => v - q[0][k]), w = q[3].map((v, k) => v - q[1][k]); let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; if (n.reduce((t, v, k) => t + v * (q[0][k] + q[2][k] - 2 * mid[k]), 0) < 0) n = n.map((v) => -v); const i = q.map((c) => this.v(c[0], c[1], c[2], n[0], n[1], n[2], s)); this.quad(i[0], i[1], i[2], i[3]); };
    face(a); face(b); for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; face([a[i], a[j], b[j], b[i]]); } return this;
  }
  prism(poly: P2[], x: number, w: number, s: Surf, b = 0.008, dir = 1): this {
    let area = 0; const n = poly.length;
    for (let i = 0; i < n; i++) { const p = poly[i], q = poly[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
    const P = area < 0 ? poly.slice().reverse() : poly; b = this.plain ? 0 : Math.min(b, w * 0.45);
    const en: P2[] = P.map((p, i) => { const q = P[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; });
    const inset: P2[] = P.map((p, i) => { const a = en[(i + n - 1) % n], c = en[i], k = Math.max(0.35, 1 + a[0] * c[0] + a[1] * c[1]); return [p[0] - (a[0] + c[0]) / k * b, p[1] - (a[1] + c[1]) / k * b]; });
    const tris = THREE.ShapeUtils.triangulateShape(P.map((p) => new THREE.Vector2(p[0], p[1])), []);
    const nAt = (i: number, e: number): P2 => { // normal at vertex i for edge e
      const a = en[(i + n - 1) % n], c = en[i]; if (a[0] * c[0] + a[1] * c[1] < 0.76) return en[e];
      const l = Math.hypot(a[0] + c[0], a[1] + c[1]); return [(a[0] + c[0]) / l, (a[1] + c[1]) / l];
    };
    const cap: number[][] = [];
    [-1, 1].forEach((sg, k) => { cap[k] = inset.map((p) => this.v(x + sg * w / 2, p[1], p[0] * dir, sg, 0, 0, s)); for (const t of tris) this.tri(cap[k][t[0]], cap[k][t[1]], cap[k][t[2]]); });
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, n0 = nAt(i, i), n1 = nAt(j, i), h = w / 2 - b;
      const e = [-1, 1].map((sg) => [this.v(x + sg * h, P[i][1], P[i][0] * dir, 0, n0[1], n0[0] * dir, s), this.v(x + sg * h, P[j][1], P[j][0] * dir, 0, n1[1], n1[0] * dir, s)]);
      this.quad(e[0][0], e[0][1], e[1][1], e[1][0]);
      this.quad(e[0][0], e[0][1], cap[0][j], cap[0][i]); this.quad(e[1][0], e[1][1], cap[1][j], cap[1][i]);
    }
    return this;
  }
  /** Bent pipe through points. */
  tube(pts: number[][], r: number, s: Surf, seg = 12, sides = 6): this {
    return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]))), seg, r, sides), s);
  }
  add(g: THREE.BufferGeometry, s: Surf, keepUv = false): this {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, base = this.count;
    for (let i = 0; i < p.count; i++) this.v(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), s, keepUv ? u.getX(i) : undefined, keepUv ? u.getY(i) : undefined);
    const ix = g.index; const c = ix ? ix.count : p.count;
    for (let i = 0; i < c; i += 3) { const f = (k: number) => base + (ix ? ix.getX(i + k) : i + k); this.tri(f(0), f(1), f(2)); }
    g.dispose(); return this;
  }
  /** Flat textured quad. o = centre, u/v = half-extent vectors; rect = [u0,v0,u1,v1] in the decal atlas. */
  decal(o: number[], u: number[], v: number[], rect: readonly number[], s: Surf): this {
    vA.set(u[0], u[1], u[2]); vB.set(v[0], v[1], v[2]); const n = vC.crossVectors(vA, vB).normalize(), q = [n.x, n.y, n.z];
    const at = (a: number, b: number) => this.v(o[0] + a * u[0] + b * v[0], o[1] + a * u[1] + b * v[1], o[2] + a * u[2] + b * v[2], q[0], q[1], q[2], s, a < 0 ? rect[0] : rect[2], b < 0 ? rect[1] : rect[3]);
    this.quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)); return this;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('aSrf', new THREE.Float32BufferAttribute(this.srf, 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1)); g.computeBoundingSphere(); return g;
  }
}

/** Small deterministic random generator. */
export const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const clamp = (v: number, a = 0, b = 1) => v < a ? a : v > b ? b : v;
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (i: number, k: number) => { let h = Math.imul(i, 374761393) + Math.imul(k, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Value noise 0..1. */
export function noise2(x: number, y: number): number {
  const i = Math.floor(x), k = Math.floor(y); let u = x - i, v = y - k; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  return lerp(lerp(hash(i, k), hash(i + 1, k), u), lerp(hash(i, k + 1), hash(i + 1, k + 1), u), v);
}
export const fbm = (x: number, y: number, o = 4) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < o; i++) { s += a * noise2(x, y); t += a; x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; a *= 0.5; } return s / t; };
