/** The ground. Two layers share one look: a fine ring mesh round the truck that reads the live patch, and chunks of the region map for everything further out.
 *  Both lie exactly on the region grid where they meet, so there is no seam. Normals, hollows and ruts of the patch are worked out on the GPU, only where it changed. */
import * as THREE from 'three';
import { SOILS } from '../../contracts';
import { clamp, fbm, lerp, noise2, smooth } from '../../render/geo';
import { LAMP_GLSL, SOIL_HEX, shared } from '../../render/materials';
import type { Patch, Region } from '../contracts';
import { WAYS } from '../region';

const V2 = THREE.Vector2, CH = 32; // region cells per far chunk
const rgb = (h: number) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const PAL = SOILS.map((s) => rgb(s === 'topsoil' ? 0x59432b : s === 'clay' ? 0x7d5838 : s === 'gravel' ? 0x827a6b : SOIL_HEX[s])), LITTER = rgb(0x50391f);

/** Height lookups shared by the ground, tracks, grass and marks. hGround(xz) = what is under a point right now. */
export const LAND_GLSL = /* glsl */`
uniform highp sampler2D tRH, tPH; uniform vec4 uReg; /* size/2, cell, n */ uniform vec4 uPat; /* ox, oz, half, cell */ uniform float uPN;
vec2 rAt(ivec2 g){ return texelFetch(tRH, clamp(g, ivec2(0), ivec2(int(uReg.z)-1)), 0).rg; }
vec2 hReg(vec2 xz){ vec2 f = (xz + uReg.x)/uReg.y; f = clamp(f, vec2(0.), vec2(uReg.z-1.001)); ivec2 g = ivec2(f); f = fract(f); return mix(mix(rAt(g), rAt(g+ivec2(1,0)), f.x), mix(rAt(g+ivec2(0,1)), rAt(g+ivec2(1,1)), f.x), f.y); }
float patK(vec2 xz){ vec2 e = uPat.z - abs(xz - uPat.xy); return smoothstep(.2, 4., min(e.x, e.y)); }
float pAt(ivec2 g){ return texelFetch(tPH, clamp(g, ivec2(0), ivec2(int(uPN)-1)), 0).r; }
float hVert(vec2 xz){ float k = patK(xz); float r = k < 1. ? hReg(xz).x : 0.; return k > 0. ? mix(r, pAt(ivec2(floor((xz - uPat.xy + uPat.z)/uPat.w + .5))), k) : r; }
float hGround(vec2 xz){ float k = patK(xz); float r = k < 1. ? hReg(xz).x : 0.; if(k <= 0.) return r; vec2 f = (xz - uPat.xy + uPat.z)/uPat.w; ivec2 g = ivec2(floor(f)); f = fract(f); return mix(r, mix(mix(pAt(g), pAt(g+ivec2(1,0)), f.x), mix(pAt(g+ivec2(0,1)), pAt(g+ivec2(1,1)), f.x), f.y), k); }
vec2 regUV(vec2 xz){ return ((clamp(xz, -uReg.x, uReg.x) + uReg.x)/uReg.y + .5)/uReg.z; }
vec2 patUV(vec2 xz){ return ((xz - uPat.xy + uPat.z)/uPat.w + .5)/uPN; }
`;
const tex = (d: ArrayBufferView, n: number, f: THREE.PixelFormat, t: THREE.TextureDataType, i?: THREE.PixelFormatGPU) => { const x = new THREE.DataTexture(d as Uint8Array, n, n, f, t); if (i) x.internalFormat = i; if (t === THREE.UnsignedByteType) x.minFilter = x.magFilter = THREE.LinearFilter; x.needsUpdate = true; return x; };

export class Land {
  group = new THREE.Group(); near: THREE.MeshStandardMaterial; farCut: THREE.MeshStandardMaterial; far: THREE.MeshStandardMaterial; depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  u: Record<string, { value: unknown }> = { tRH: { value: null }, tRC: { value: null }, tRN: { value: null }, tRR: { value: null }, tRS: { value: null }, tPH: { value: null }, tB1: { value: null }, tB2: { value: null }, uReg: { value: new THREE.Vector4(320, 2, 321, 0) }, uPat: { value: new THREE.Vector4(0, 0, 40, 0.125) }, uPN: { value: 641 }, uC: { value: new V2() }, uNearR: { value: 80 }, tDet: { value: null }, tDetN: { value: null }, tTS: { value: null }, uBox: { value: new THREE.Vector4(0, 0, 14, 0) }, uWheel: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 1, 0)) } };
  private R!: Region; private P!: Patch; private epoch = -1; private pt: { t: THREE.DataTexture; d: () => Float32Array }[] = []; private rt: THREE.WebGLRenderTarget | null = null; private bq: { s: THREE.Scene; c: THREE.Camera; m: THREE.ShaderMaterial };
  private rings: THREE.Mesh[] = []; private lod: { m: THREE.Mesh; g: THREE.InstancedBufferGeometry; a: THREE.InstancedBufferAttribute }[] = []; private boxes: THREE.Box3[] = []; private rim: THREE.Mesh | null = null; private M = 0; private full = true; private cx = 1e9; private cz = 0;
  constructor(noise: { noise: THREE.Texture; normal: THREE.Texture }) {
    this.u.tDet.value = noise.noise; this.u.tDetN.value = noise.normal; this.near = this.make('NEAR'); this.farCut = this.make('CUT'); this.far = this.make('');
    this.depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, this.u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + LAND_GLSL + NEARV).replace('#include <begin_vertex>', NEARP); };
    const c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), s = new THREE.Scene(), q = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))); q.frustumCulled = false; const m = q.material = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { tH: { value: null }, tO: { value: null }, tL: { value: null }, tW: { value: null }, tK: { value: null }, uCell: { value: 0.125 } }, vertexShader: 'void main(){ gl_Position = vec4(position, 1.); }', fragmentShader: BAKE }); s.add(q); this.bq = { s, c, m };
  }
  private make(def: string) {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.9 }); if (def) m.defines![def] = '';
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u, shared); const n = def === 'NEAR';
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + LAND_GLSL + 'varying vec3 vWP;\n' + (n ? NEARV : FARV)).replace('#include <beginnormal_vertex>', (n ? NEARP : FARP) + '\nvec3 objectNormal = vec3(0.,1.,0.);').replace('#include <begin_vertex>', 'vWP = transformed;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FPAR + LAMP_GLSL).replace('#include <map_fragment>', FCOL).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;')
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize((viewMatrix * vec4(gN, 0.)).xyz); vec3 nonPerturbedNormal = normalize((viewMatrix * vec4(gN0, 0.)).xyz);')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectDiffuse += lampLight(vWP, gN)*diffuseColor.rgb; reflectedLight.indirectSpecular *= mix(gAO*gAO, 1., gPud); reflectedLight.directDiffuse *= mix(1., gAO, .55) * (1. - gTS*.88); reflectedLight.directSpecular *= gAO;');
    };
    m.customProgramCacheKey = () => 'land' + def; return m;
  }
  setLite(on: boolean) { for (const m of [this.near, this.farCut, this.far]) if (('LITE' in m.defines!) !== on) { if (on) m.defines!.LITE = ''; else delete m.defines!.LITE; m.needsUpdate = true; } }
  /** Fine rings: cells of 1/8 m doubling to the region's own 2 m. M = half-width in cells. */
  setDetail(M: number) {
    if (M === this.M) return; this.M = M; for (const r of this.rings) { this.group.remove(r); r.geometry.dispose(); } this.rings = []; this.cx = 1e9; const c0 = 0.125;
    for (let l = 0; l < 5; l++) { const st = 1 << l, last = l === 4; for (let sec = 0; sec < (l ? 4 : 1); sec++) {
      const pos: number[] = [], e: number[] = [], ix: number[] = [], map = new Map<number, number>(); const vert = (i: number, k: number) => { const key = (i + 2048) * 4096 + k + 2048, h = map.get(key); if (h !== undefined) return h; const id = pos.length / 3; pos.push(i * st * c0, 0, k * st * c0); let sx = 0, sz = 0; if (!last) { if (Math.abs(i) === M && k & 1) sz = st * c0; else if (Math.abs(k) === M && i & 1) sx = st * c0; } e.push(sx, sz); map.set(key, id); return id; };
      for (let k = -M; k < M; k++) for (let i = -M; i < M; i++) { if (l) { const a = i + 0.5, b = k + 0.5; if (Math.abs(a) < M / 2 && Math.abs(b) < M / 2) continue; if ((Math.abs(a) > Math.abs(b) ? (a > 0 ? 0 : 1) : b > 0 ? 2 : 3) !== sec) continue; } const a = vert(i, k), b = vert(i + 1, k), c = vert(i, k + 1), d = vert(i + 1, k + 1); if ((i + k) & 1) ix.push(a, c, b, b, c, d); else ix.push(a, c, d, a, d, b); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSt', new THREE.Float32BufferAttribute(e, 2)); g.setIndex(ix); const r = M * st * c0, i0 = l ? r / 2 : 0, B = new THREE.Box3(new THREE.Vector3(-r, 0, -r), new THREE.Vector3(r, 0, r)); if (l) { if (sec === 0) B.min.x = i0; if (sec === 1) B.max.x = -i0; if (sec === 2) B.min.z = i0; if (sec === 3) B.max.z = -i0; }
      g.userData.b = B; g.boundingBox = B.clone(); g.boundingSphere = new THREE.Sphere(); const m = new THREE.Mesh(g, this.near); m.receiveShadow = true; m.castShadow = l === 0; m.customDepthMaterial = this.depth; m.matrixAutoUpdate = false; this.rings.push(m); this.group.add(m);
    } } this.u.uNearR.value = M * 16 * c0;
  }
  /** Move the fine rings. They step in 4 m jumps, so vertices never slide over the ground. */
  focus(x: number, z: number) {
    const H = this.R.size / 2 - 4; x = Math.round(clamp(x, -H, H) / 4) * 4; z = Math.round(clamp(z, -H, H) / 4) * 4; if (x === this.cx && z === this.cz) return; this.cx = x; this.cz = z; (this.u.uC.value as THREE.Vector2).set(x, z);
    for (const r of this.rings) { const g = r.geometry, b = g.boundingBox!.copy(g.userData.b); b.min.x += x; b.max.x += x; b.min.z += z; b.max.z += z; let lo = 1e9, hi = -1e9; const s = Math.max(2, (b.max.x - b.min.x) / 8), t = Math.max(2, (b.max.z - b.min.z) / 8); for (let a = b.min.x; a <= b.max.x; a += s) for (let c = b.min.z; c <= b.max.z; c += t) { const h = this.regionH(a, c); lo = Math.min(lo, h); hi = Math.max(hi, h); } b.min.y = lo - 3; b.max.y = hi + 3; b.getBoundingSphere(g.boundingSphere!); }
  }
  regionH(x: number, z: number): number { const R = this.R, h = R.size / 2, a = clamp((x + h) / R.cell, 0, R.n - 1.001), b = clamp((z + h) / R.cell, 0, R.n - 1.001), i = a | 0, k = b | 0, u = a - i, v = b - k, q = k * R.n + i, H = R.height; return (H[q] * (1 - u) + H[q + 1] * u) * (1 - v) + (H[q + R.n] * (1 - u) + H[q + R.n + 1] * u) * v; }
  load(R: Region, P: Patch) {
    this.R = R; this.P = P; const n = R.n, N2 = n * n, H = new Float32Array(N2 * 2), C = new Uint8Array(N2 * 4), N = new Uint8Array(N2 * 4), D = new Uint8Array(N2 * 4), h = R.height, half = R.size / 2; let wmax = -1e9; for (const w of R.water) if (w > wmax) wmax = w;
    // shade under the trees, splatted from each crown
    const sh = new Float32Array(N2); for (let t = 0; t < R.trees.length; t += 5) { const x = (R.trees[t] + half) / R.cell, z = (R.trees[t + 1] + half) / R.cell, bush = R.trees[t + 4] === 2, dead = R.trees[t + 4] === 3, r = (bush ? 1.3 : 1.6 + R.trees[t + 3] * 0.17) / R.cell, a = bush ? 0.35 : dead ? 0.12 : 0.55; for (let k = Math.max(0, Math.ceil(z - r)); k <= Math.min(n - 1, z + r); k++) for (let i = Math.max(0, Math.ceil(x - r)); i <= Math.min(n - 1, x + r); i++) { const d = Math.hypot(i - x, k - z) / r; if (d < 1) sh[k * n + i] += a * (1 - d * d); } }
    // nearest water level, spread a little way up the banks: damp ground and the river mesh both use it
    const W = new Float32Array(R.water); for (let pass = 0; pass < 3; pass++) { const o = W.slice(); for (let k = 1; k < n - 1; k++) for (let i = 1; i < n - 1; i++) { const q = k * n + i; if (o[q] === o[q]) continue; let s = 0, c = 0; for (const d of [1, -1, n, -n, n + 1, n - 1, 1 - n, -n - 1]) if (o[q + d] === o[q + d]) { s += o[q + d]; c++; } if (c) W[q] = s / c; } } this.level = W;
    const rd = [1, 2, 3].map((t) => { let a = new Float32Array(N2); for (let q = 0; q < N2; q++) a[q] = R.road[q] === t ? 1 : 0; for (let p = 0; p < 2; p++) { const b = a.slice(); for (let k = 1; k < n - 1; k++) for (let i = 1; i < n - 1; i++) { const q = k * n + i; b[q] = (a[q] * 4 + (a[q - 1] + a[q + 1] + a[q - n] + a[q + n]) * 2 + a[q - n - 1] + a[q - n + 1] + a[q + n - 1] + a[q + n + 1]) / 16; } a = b; } return a; });
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
      const q = k * n + i, a = q * 4, xl = i ? q - 1 : q, xr = i < n - 1 ? q + 1 : q, zl = k ? q - n : q, zr = k < n - 1 ? q + n : q, c2 = 2 * R.cell, nx = (h[xl] - h[xr]) / c2, nz = (h[zl] - h[zr]) / c2, l = 1 / Math.sqrt(nx * nx + 1 + nz * nz), dr = R.road[q], s = Math.min(1, sh[q]), so = SOILS[R.soil[q]], w = W[q], dry = w === w ? h[q] - w : 9;
      H[q * 2] = h[q]; H[q * 2 + 1] = w === w ? w : -999; let conc = 0; for (const e of [3, 7]) { let m = 0, c = 0; for (const [u, v] of [[e, 0], [-e, 0], [0, e], [0, -e]]) { const ii = i + u, kk = k + v; if (ii < 0 || kk < 0 || ii >= n || kk >= n) continue; m += h[kk * n + ii]; c++; } conc += Math.max(0, (m / c - h[q]) / (e * R.cell)); }
      const x = i * 0.06, z = k * 0.06, nn = fbm(x + 9, z + 4, 3), lit = clamp(s * 1.25 - 0.12 + (nn - 0.5) * 0.7), base = PAL[R.soil[q]], under = so === 'gravel' && !dr && dry < 0.4; let g = so === 'topsoil' || so === 'clay' && !dr ? 1 : so === 'mud' ? clamp(0.75 - R.mud[q] * 1.5) : 0; g *= 1 - lit * 0.85; g *= smooth(0.55, 0.8, 1 / Math.hypot(nx, 1, nz)) * smooth(0.0, 0.25, dry); if (dr) g = dr === 1 ? 0.55 : 0;
      const v = 0.9 + 0.2 * noise2(i * 0.9, k * 0.9); for (let c = 0; c < 3; c++) C[a + c] = Math.sqrt(clamp(lerp(under ? [0.13, 0.115, 0.085][c] : base[c], LITTER[c], dr ? 0 : lit * 0.9) * v)) * 255; C[a + 3] = g * 255;
      N[a] = (nx * l * 0.5 + 0.5) * 255; N[a + 1] = (nz * l * 0.5 + 0.5) * 255; N[a + 2] = 255 * (1 - s * 0.5) / (1 + conc * 1.4); N[a + 3] = clamp(R.mud[q] / 1.2) * 255; D[a] = rd[2][q] * 255; D[a + 1] = rd[1][q] * 255; D[a + 2] = rd[0][q] * 255; D[a + 3] = smooth(0.9, -0.05, dry) * 255;
    }
    const B = THREE.UnsignedByteType, u = this.u; u.tRS.value = this.lanes(R, rd); for (const t of ['tRH', 'tRC', 'tRN', 'tRR']) (u[t].value as THREE.Texture | null)?.dispose(); u.tRH.value = tex(H, n, THREE.RGFormat, THREE.FloatType, 'RG32F'); u.tRC.value = tex(C, n, THREE.RGBAFormat, B); u.tRN.value = tex(N, n, THREE.RGBAFormat, B); u.tRR.value = tex(D, n, THREE.RGBAFormat, B); (u.uReg.value as THREE.Vector4).set(half, R.cell, n, 0); this.grassMap = C; this.shade = sh;
    // patch textures straight from the simulation's arrays
    for (const p of this.pt) p.t.dispose(); this.rt?.dispose(); const pn = P.n, mk = (d: () => Float32Array) => ({ t: tex(d(), pn, THREE.RedFormat, THREE.FloatType, 'R32F'), d }); this.pt = [mk(() => P.height), mk(() => P.loose), mk(() => P.wet), mk(() => P.compact), mk(() => P.original)];
    this.rt = new THREE.WebGLRenderTarget(pn, pn, { count: 2, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); u.tPH.value = this.pt[0].t; u.tB1.value = this.rt.textures[0]; u.tB2.value = this.rt.textures[1]; u.uPN.value = pn; const bu = this.bq.m.uniforms; bu.tH.value = this.pt[0].t; bu.tL.value = this.pt[1].t; bu.tW.value = this.pt[2].t; bu.tK.value = this.pt[3].t; bu.tO.value = this.pt[4].t; bu.uCell.value = P.cell; this.full = true; this.epoch = -1; this.cx = 1e9;
    this.chunks(); this.horizon(); this.place();
  }
  private sd = new Uint8Array(0); private sn = 640;
  /** Long soft tree shadows over the whole map, for everything outside the sharp shadow box. Redrawn when the sun has moved. */
  shadows(sun: THREE.Vector3, k: number, fallen: ReadonlySet<number>) {
    const R = this.R, n = this.sn, half = R.size / 2, px = n / R.size, F = new Float32Array(n * n), len = Math.min(5, Math.hypot(sun.x, sun.z) / Math.max(0.12, sun.y)), sx = -sun.x / (Math.hypot(sun.x, sun.z) || 1), sz = -sun.z / (Math.hypot(sun.x, sun.z) || 1);
    if (k > 0.03) for (let t = 0, q = 0; t < R.trees.length; t += 5, q++) { if (fallen.has(q)) continue; const kd = R.trees[t + 4], h = R.trees[t + 3], w = h * (kd === 0 ? 0.17 : kd === 1 ? 0.2 : kd === 2 ? 0.7 : 0.07), L = h * len, x0 = R.trees[t], z0 = R.trees[t + 1], a0 = kd === 1 ? 0.3 : 0.05, x1 = x0 + sx * L, z1 = z0 + sz * L, i0 = Math.max(0, Math.floor((Math.min(x0, x1) - w + half) * px)), i1 = Math.min(n - 1, Math.ceil((Math.max(x0, x1) + w + half) * px)), k0 = Math.max(0, Math.floor((Math.min(z0, z1) - w + half) * px)), k1 = Math.min(n - 1, Math.ceil((Math.max(z0, z1) + w + half) * px));
      for (let b = k0; b <= k1; b++) for (let a = i0; a <= i1; a++) { const dx = (a + 0.5) / px - half - x0, dz = (b + 0.5) / px - half - z0, f = (dx * sx + dz * sz) / Math.max(0.5, L), s = Math.abs(dx * sz - dz * sx); if (f < a0 - 0.1 || f > 1.05) continue; const ww = kd === 0 ? w * (1.15 - f) + 0.3 : w * Math.sqrt(Math.max(0.02, 1 - (f * 1.55 - 1) ** 2)) + 0.25, v = (1 - smooth(ww * 0.55, ww * 1.25, s)) * (kd === 3 ? 0.4 : 0.9), o = b * n + a; if (v > F[o]) F[o] = F[o] + v * (1 - F[o] * 0.5); } }
    if (!this.sd.length) { this.sd = new Uint8Array(n * n); const t = new THREE.DataTexture(this.sd, n, n, THREE.RedFormat, THREE.UnsignedByteType); t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; this.u.tTS.value = t; } for (let i = 0; i < F.length; i++) this.sd[i] = Math.min(1, F[i]) * k * 255; (this.u.tTS.value as THREE.Texture).needsUpdate = true;
  }
  /** Signed distance to the middle of the nearest asphalt, gravel and dirt road, and metres along the asphalt. Smooth between grid points, so edges, wheel tracks and lines stay crisp however coarse the map. */
  private lanes(R: Region, rd: Float32Array[]): THREE.DataTexture {
    const n = R.n, N2 = n * n, F = new Float32Array(N2 * 4).fill(9), best = new Float32Array(N2 * 3).fill(1e9), h = R.size / 2, c = R.cell, mine = WAYS.length && R.id === 'first';
    if (mine) for (const way of WAYS) { const ch = way.kind === 3 ? 0 : way.kind === 2 ? 1 : 2, L = way.line; let run = 0; for (let j = 0; j + 1 < L.length; j++) { const [ax, az] = L[j], ux = L[j + 1][0] - ax, uz = L[j + 1][1] - az, l2 = ux * ux + uz * uz, l = Math.sqrt(l2), q = (v: number) => clamp(Math.round((v + h) / c), 0, n - 1);
      for (let k = q(Math.min(az, az + uz) - 11); k <= q(Math.max(az, az + uz) + 11); k++) for (let i = q(Math.min(ax, ax + ux) - 11); i <= q(Math.max(ax, ax + ux) + 11); i++) { const px = i * c - h - ax, pz = k * c - h - az, t = clamp((px * ux + pz * uz) / l2), ex = px - ux * t, ez = pz - uz * t, d = Math.hypot(ex, ez), v = k * n + i; if (d >= 10 || d >= best[v * 3 + ch]) continue; best[v * 3 + ch] = d; F[v * 4 + ch] = Math.min(9, d) * (ux * pz - uz * px < 0 ? -1 : 1); if (!ch) F[v * 4 + 3] = run + t * l; } run += l; } }
    else for (let v = 0; v < N2; v++) { F[v * 4] = lerp(6, 0, rd[2][v]); F[v * 4 + 1] = lerp(6, 0, rd[1][v]); F[v * 4 + 2] = lerp(5, 0, rd[0][v]); }
    const H = new Uint16Array(N2 * 4); for (let i = 0; i < H.length; i++) H[i] = THREE.DataUtils.toHalfFloat(F[i]); (this.u.tRS.value as THREE.Texture | null)?.dispose(); const t = tex(H, n, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; return t;
  }
  level = new Float32Array(0); grassMap = new Uint8Array(0); shade = new Float32Array(0);
  private chunks() {
    for (const l of this.lod) { this.group.remove(l.m); l.g.dispose(); } this.lod = []; this.boxes = []; const R = this.R, K = Math.ceil((R.n - 1) / CH), half = R.size / 2;
    for (let c = 0; c < K; c++) for (let a = 0; a < K; a++) { let lo = 1e9, hi = -1e9; for (let k = c * CH; k <= Math.min(R.n - 1, c * CH + CH); k++) for (let i = a * CH; i <= Math.min(R.n - 1, a * CH + CH); i++) { const h = R.height[k * R.n + i]; if (h < lo) lo = h; if (h > hi) hi = h; } const S = CH * R.cell; this.boxes.push(new THREE.Box3(new THREE.Vector3(-half + a * S, lo - 1, -half + c * S), new THREE.Vector3(-half + a * S + S, hi + 1, -half + c * S + S))); }
    for (let l = 0; l < 4; l++) {
      const st = l < 2 ? 1 : l === 2 ? 2 : 4, m = CH / st, g = new THREE.InstancedBufferGeometry(), pos: number[] = [], ix: number[] = [], w = m + 1; for (let k = 0; k <= m; k++) for (let i = 0; i <= m; i++) pos.push(i * st, 0, k * st); for (let k = 0; k < m; k++) for (let i = 0; i < m; i++) { const a = k * w + i; ix.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
      const edge: number[] = []; for (let i = 0; i < m; i++) edge.push(i); for (let k = 0; k < m; k++) edge.push(k * w + m); for (let i = m; i > 0; i--) edge.push(m * w + i); for (let k = m; k > 0; k--) edge.push(k * w); const b = pos.length / 3; edge.forEach((e) => pos.push(pos[e * 3], 1, pos[e * 3 + 2])); edge.forEach((e, j) => { const q = (j + 1) % edge.length; ix.push(e, edge[q], b + j, edge[q], b + q, b + j); }); // skirts hide the cracks between levels of detail
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); const at = new THREE.InstancedBufferAttribute(new Float32Array(K * K * 2), 2).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute; g.setAttribute('aO', at); g.instanceCount = 0; const me = new THREE.Mesh(g, l ? this.far : this.farCut); me.frustumCulled = false; me.matrixAutoUpdate = false; me.renderOrder = 1; this.lod.push({ m: me, g, a: at }); this.group.add(me);
    }
  }
  /** Pick which far chunks to draw and how finely. */
  cull(fr: THREE.Frustum, cam: THREE.Vector3, far: number) {
    const K = Math.sqrt(this.boxes.length), c = [0, 0, 0, 0], nr = this.u.uNearR.value as number, x = this.cx, z = this.cz; this.boxes.forEach((b, j) => {
      if (b.min.x >= x - nr + 1 && b.max.x <= x + nr - 1 && b.min.z >= z - nr + 1 && b.max.z <= z + nr - 1 || !fr.intersectsBox(b)) return; const cut = b.min.x < x + nr && b.max.x > x - nr && b.min.z < z + nr && b.max.z > z - nr, d = Math.hypot(Math.max(0, b.min.x - cam.x, cam.x - b.max.x), Math.max(0, b.min.z - cam.z, cam.z - b.max.z));
      const l = cut ? 0 : d < 70 * far ? 1 : d < 190 * far ? 2 : 3, a = this.lod[l].a.array as Float32Array; a[c[l] * 2] = j % K * CH; a[c[l] * 2 + 1] = Math.floor(j / K) * CH; c[l]++; }); this.lod.forEach((l, i) => { l.g.instanceCount = c[i]; l.m.visible = c[i] > 0; if (c[i]) { l.a.clearUpdateRanges(); l.a.addUpdateRange(0, c[i] * 2); l.a.needsUpdate = true; } });
  }
  /** Forested hills beyond the map, so the valley does not end at an edge. */
  rimH(x: number, z: number): number { const H = this.R.size / 2, d = Math.max(Math.abs(x), Math.abs(z)) - H, e = this.regionH(x, z); if (d <= 0) return e; const k = smooth(0, 60, d); return lerp(e, e * 0.55 + 20 + 85 * smooth(20, 700, d) * (0.35 + fbm(x * 0.0042 + 5, z * 0.0042 + 2, 3)) + 16 * (fbm(x * 0.014, z * 0.014 + 7, 3) - 0.5), k); }
  private horizon() {
    if (this.rim) { this.group.remove(this.rim); this.rim.geometry.dispose(); } const H = this.R.size / 2, S = this.R.n - 1 >> 2, rows = [0, 6, 14, 26, 44, 70, 105, 150, 210, 290, 400, 560, 800, 1150], pos: number[] = [], ix: number[] = [], per = S * 4; for (const d of rows) for (let i = 0; i < per; i++) { const s = Math.floor(i / S), t = (i % S) / S * 2 - 1, r = H + d, [x, z] = s === 0 ? [t * r, -r] : s === 1 ? [r, t * r] : s === 2 ? [-t * r, r] : [-r, -t * r]; pos.push(x, this.rimH(x, z) - (d ? 0 : 0.02), z); }
    for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i < per; i++) { const a = r * per + i, q = r * per + (i + 1) % per; ix.push(a, q, a + per, q, q + per, a + per); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); const nr = g.attributes.normal; if (nr.getY(per * 5) < 0) { for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } g.setIndex(ix); g.computeVertexNormals(); }
    const m = this.rimMat ??= this.makeRim(); this.rim = new THREE.Mesh(g, m); this.rim.matrixAutoUpdate = false; this.rim.frustumCulled = false; this.rim.renderOrder = 2; this.group.add(this.rim);
  }
  private rimMat: THREE.Material | null = null;
  private makeRim() {
    const m = new THREE.MeshLambertMaterial(); m.onBeforeCompile = (s) => { Object.assign(s.uniforms, this.u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', 'vec3 transformed = position; vWP = position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform sampler2D tDet, tRC; uniform vec4 uReg;').replace('#include <map_fragment>', `float o = max(abs(vWP.x), abs(vWP.z)) - uReg.x; vec4 a = texture2D(tDet, vWP.xz*.0021), b = texture2D(tDet, vWP.zx*.013 + .3), q = texture2D(tDet, vWP.xz*.05); vec3 e = texture2D(tRC, ((clamp(vWP.xz, -uReg.x, uReg.x) + uReg.x)/uReg.y + .5)/uReg.z).rgb; float wood = smoothstep(.36, .56, a.b*.6 + b.b*.4);
      vec3 c = mix(vec3(.13,.155,.05)*(.7+.6*b.b), vec3(.030,.055,.028)*(.55+.9*q.g+.3*b.b), wood); diffuseColor.rgb = mix(e*e*vec3(.8,1.,.55), c, smoothstep(0., 30., o + (b.b-.5)*20.));`); }; return m;
  }
  /** Bring the GPU up to date with the patch: uploads only what changed. */
  sync(r: THREE.WebGLRenderer): boolean {
    const P = this.P, D = P.drainDirty(); if (P.epoch !== this.epoch) { this.epoch = P.epoch; this.full = true; this.place(); }
    if (this.full) { this.full = false; for (const p of this.pt) { (p.t.image as { data: unknown }).data = p.d(); p.t.needsUpdate = true; r.initTexture(p.t); } this.bake(r, 0, 0, P.n, P.n); return true; }
    if (!D.length) return false; let i0 = 1e9, k0 = 1e9, i1 = -1, k1 = -1; for (const d of D) { if (d.i0 < i0) i0 = d.i0; if (d.k0 < k0) k0 = d.k0; if (d.i1 > i1) i1 = d.i1; if (d.k1 > k1) k1 = d.k1; } i0 = Math.max(0, i0 | 0); k0 = Math.max(0, k0 | 0); i1 = Math.min(P.n - 1, Math.ceil(i1)); k1 = Math.min(P.n - 1, Math.ceil(k1)); if (i1 < i0 || k1 < k0) return false;
    const gl = r.getContext() as WebGL2RenderingContext, st = r.state as unknown as { pixelStorei?: (a: number, b: number) => void; bindTexture(a: number, t: WebGLTexture): void; activeTexture(a?: number): void }, ps = (a: number, b: number) => st.pixelStorei ? st.pixelStorei(a, b) : gl.pixelStorei(a, b);
    for (let j = 0; j < 4; j++) { const t = this.pt[j].t, id = (r.properties.get(t) as { __webglTexture?: WebGLTexture }).__webglTexture; if (!id) { this.full = true; return true; } st.activeTexture(gl.TEXTURE0); st.bindTexture(gl.TEXTURE_2D, id); ps(gl.UNPACK_FLIP_Y_WEBGL, 0); ps(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0); ps(gl.UNPACK_ALIGNMENT, 4); ps(gl.UNPACK_ROW_LENGTH, P.n); ps(gl.UNPACK_SKIP_PIXELS, i0); ps(gl.UNPACK_SKIP_ROWS, k0); gl.texSubImage2D(gl.TEXTURE_2D, 0, i0, k0, i1 - i0 + 1, k1 - k0 + 1, gl.RED, gl.FLOAT, this.pt[j].d()); ps(gl.UNPACK_ROW_LENGTH, 0); ps(gl.UNPACK_SKIP_PIXELS, 0); ps(gl.UNPACK_SKIP_ROWS, 0); }
    this.bake(r, i0 - 8, k0 - 8, i1 - i0 + 17, k1 - k0 + 17); return true;
  }
  private place() { const P = this.P; (this.u.uPat.value as THREE.Vector4).set(P.ox, P.oz, P.half, P.cell); }
  private bake(r: THREE.WebGLRenderer, x: number, y: number, w: number, h: number) { const t = this.rt!, n = this.P.n, x0 = Math.max(0, x), y0 = Math.max(0, y); t.scissorTest = true; t.scissor.set(x0, y0, Math.min(n, x + w) - x0, Math.min(n, y + h) - y0); const old = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false; r.setRenderTarget(t); r.render(this.bq.s, this.bq.c); r.setRenderTarget(old); r.autoClear = ac; }
  reupload() { this.full = true; }
}
const BAKE = /* glsl */`precision highp float; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; uniform highp sampler2D tH, tO, tL, tW, tK; uniform float uCell;
float h(ivec2 g){ return texelFetch(tH, clamp(g, ivec2(0), textureSize(tH,0)-1), 0).r; }
void main(){ ivec2 g = ivec2(gl_FragCoord.xy); float y = h(g); vec3 n = normalize(vec3(h(g-ivec2(1,0)) - h(g+ivec2(1,0)), 2.*uCell, h(g-ivec2(0,1)) - h(g+ivec2(0,1)))); float oc = 0.;
  for(int p=0;p<2;p++){ int r = p==0 ? 3 : 8; float d = float(r)*uCell; for(int e=0;e<6;e++){ float a = float(e)*1.0472 + float(p)*.5; float t = (h(g + ivec2(round(vec2(cos(a),sin(a))*float(r)))) - y)/d - .1; oc += clamp(t, 0., 1.6); } }
  float rut = texelFetch(tO, g, 0).r - y; o0 = vec4(n.xz*.5+.5, 1./(1.+oc*.24), clamp(rut*.8+.5, 0., 1.)); o1 = vec4(clamp(texelFetch(tL,g,0).r*6., 0., 1.), texelFetch(tW,g,0).r, texelFetch(tK,g,0).r, 1.); }`;
const NEARV = 'attribute vec2 aSt; uniform vec2 uC;\n';
const NEARP = 'vec2 pq = position.xz + uC; float py = hVert(pq); if(aSt.x + aSt.y > 0.) py = .5*(hVert(pq + aSt) + hVert(pq - aSt)); vec3 transformed = vec3(pq.x, py, pq.y);';
const FARV = 'attribute vec2 aO; uniform vec2 uC; uniform float uNearR;\n';
const FARP = `vec2 fg = position.xz + aO; vec2 fq = fg*uReg.y - uReg.x; vec3 transformed = vec3(fq.x, rAt(ivec2(fg + .5)).x - position.y*2.5, fq.y);
#ifdef CUT
  if(max(abs(fq.x-uC.x), abs(fq.y-uC.y)) < uNearR - .5) transformed.y -= .5;
#endif`;
const FPAR = /* glsl */`varying vec3 vWP; uniform sampler2D tTS; uniform vec4 uBox; float gTS; uniform sampler2D tRC, tRN, tRR, tRS, tB1, tB2, tDet, tDetN; uniform vec4 uReg, uPat; uniform float uPN, uWet, uTime, uNearR; uniform vec2 uC; uniform vec4 uWheel[6]; float gR, gAO, gPud; vec3 gN, gN0;`;
const FCOL = /* glsl */`
#ifdef CUT
  if(max(abs(vWP.x-uC.x), abs(vWP.z-uC.y)) < uNearR - 2.5) discard;
#endif
{ vec3 P = vWP; float dist = length(vViewPosition); vec2 uv = ((clamp(P.xz, -uReg.x, uReg.x) + uReg.x)/uReg.y + .5)/uReg.z; vec4 rc = texture2D(tRC, uv), rn = texture2D(tRN, uv), rr = texture2D(tRR, uv);
  vec3 N0; N0.xz = rn.rg*2.-1.; float ao = rn.b, rut = 0., loose = 0., wet = 0., comp = 0., mud = rn.a*1.2;
  #ifdef NEAR
    vec2 pe = uPat.z - abs(P.xz - uPat.xy); float pk = smoothstep(.2, 4., min(pe.x, pe.y)); if(pk > 0.){ vec2 pu = ((P.xz - uPat.xy + uPat.z)/uPat.w + .5)/uPN; vec4 b1 = textureLod(tB1, pu, 0.), b2 = textureLod(tB2, pu, 0.); N0.xz = mix(N0.xz, b1.rg*2.-1., pk); ao *= mix(1., b1.b, pk); rut = (b1.a-.5)*1.25*pk; loose = b2.r*pk; wet = b2.g*pk; comp = b2.b*pk; }
  #endif
  N0.y = sqrt(max(.02, 1.-dot(N0.xz,N0.xz))); N0 = normalize(N0);
  // detail. Steep faces are textured from the side
  float steep = 1.-smoothstep(.55,.8,N0.y); vec2 dq = steep > .5 ? (abs(N0.x) > abs(N0.z) ? P.zy : P.xy) : P.xz; vec4 m = texture2D(tDet, P.xz*.043), m2 = texture2D(tDet, P.zx*.0113+.2); dq += (vec2(m.b, m2.b)-.5)*1.1*(1.-step(.5,steep));
  #ifdef NEAR
    float nk = smoothstep(26., 4., dist); vec4 a1 = mix(texture2D(tDet, dq*.52), m.barg, smoothstep(8., 26., dist)*.8), a2 = texture2D(tDet, dq*1.9+.37); a2 = mix(a1.brga, a2, smoothstep(18., 5., dist)*.95); vec3 dn = texture2D(tDetN, dq*.52).xyz*2.-1.;
    #ifndef LITE
      dn.xy += (texture2D(tDetN, dq*1.9+.37).xy*2.-1.)*.8;
    #endif
  #else
    float nk = 0.; vec4 a1 = texture2D(tDet, dq*.17), a2 = a1.brga; vec3 dn = vec3(0.,0.,1.);
  #endif
  vec3 base = rc.rgb*rc.rgb; float grass = rc.a, nz = a1.b*.5 + a2.g*.3 + a2.r*.2;
  // roads: blurred masks cut by a wobbling threshold give clean worn edges from a coarse map
  vec4 sd = texture2D(tRS, uv); vec3 ad = abs(sd.xyz); float ed = (a1.b-.5)*.9 + (a2.r-.5)*.35 + (m.b-.5)*.8, asph = smoothstep(.12,-.06, ad.x-3.75+ed*.35)*step(.1,rr.r), grav = smoothstep(.35,-.35, ad.y-3.15+ed)*step(.06,rr.g), trk = smoothstep(.5,-.5, ad.z-1.75+ed)*step(.06,rr.b);
  float wr = max(grav*smoothstep(.55,.0,abs(ad.y-.95)), trk*smoothstep(.5,.0,abs(ad.z-.85)));
  vec3 c = base * (.62 + .6*(a1.r*.5+a2.r*.5) + .22*mix(a1.g,a2.g,.45) + .2*a1.b); c *= .84 + .32*m.b;
  // grass and forest floor
  float gk = smoothstep(.3,.62, grass + (nz-.5)*.75) * (1.-steep); gk *= 1.-smoothstep(.02,.1, abs(rut)) ; gk *= 1.-smoothstep(.05,.35,loose); gk *= 1.-max(asph, grav);
  gk *= mix(1., smoothstep(.5,.15,ad.z)*smoothstep(.32,.55,nz+.08), trk); gk *= 1.-.85*wr; // a strip of grass down the middle of a track
  vec3 gc = mix(vec3(.066,.092,.022), vec3(.19,.17,.06), smoothstep(.2,.85,m.b*.45+m2.b*.55)); gc = mix(gc, vec3(.13,.095,.05), smoothstep(.66,.9,m2.b*.6+a1.b*.4)*.6); gc *= .5 + .95*mix(.5, a2.r*.45+a2.g*.25+a1.g*.3, .45+.55*nk); c = mix(c, gc, gk);
  c = mix(c, mix(vec3(.13,.09,.052), base, .35)*(.6+.55*a2.r+.35*a1.g), trk*(1.-gk)); c *= 1.-.2*wr*trk;
  vec3 gv = mix(vec3(.20,.18,.145), vec3(.30,.275,.23), a2.r)*(.5+.75*a2.g+.2*m.b); c = mix(c, gv*(1.-.24*wr), grav);
  float crack = smoothstep(.014,.0,abs(m.b-.52+(a1.b-.5)*.07))*smoothstep(.42,.6,a1.b*.5+m2.b*.5), patchy = smoothstep(.56,.62,m2.b); vec3 as = vec3(.052,.053,.056)*(.75+.5*a2.r+.3*(m.b-.5))*(1.+.35*patchy)*(1.-.5*crack); float dash = step(.45, fract(sd.w/9.)), lw = .065+dist*.0006, ln = max(smoothstep(lw+.03,lw,abs(ad.x-3.35)), dash*smoothstep(lw+.03,lw,ad.x))*smoothstep(.3,.5,a1.b*.5+a2.r*.6)*step(.5,rr.r); as = mix(as, vec3(.5,.49,.45)*(.8+.3*a2.r), ln*.7); c = mix(c, as, asph);
  // rock shows where it is too steep to hold soil
  float rk = steep*(1.-asph); c = mix(c, vec3(.19,.175,.155)*(.45+.6*a1.b+.4*a2.r), rk*.85);
  // damp banks and river bed
  float damp = rr.a; vec3 peb = mix(vec3(.11,.10,.08), vec3(.24,.22,.18), a2.g)*(.55+.7*a1.g); c = mix(c, peb, smoothstep(.55,.95,damp)*(1.-max(asph,grav)*.5)*.85);
  // mud
  float md = smoothstep(.05,.24, mud + (nz-.5)*.22 + max(0.,rut)*.25) * (1.-asph) * (1.-.6*rk); float churn = max(smoothstep(.03,.12,abs(rut)), comp*.7); md = max(md, churn*smoothstep(.02,.08,mud+uWet*.1)*(1.-asph));
  float w = clamp(max(wet*.8, uWet*.75)*(1.-.5*gk) + damp*.8 + md*(.55+.45*uWet), 0., 1.); c *= 1.-.3*comp*(1.-asph)*(1.-md);
  vec3 mc = mix(vec3(.082,.054,.030), vec3(.040,.026,.015), smoothstep(.0,.3,rut+(a1.g-.4)*.1)) * (.55+.45*a1.b+.35*a2.r) * (1.-.3*uWet); mc = mix(mc, mc*1.9, smoothstep(-.02,-.14,rut)*.6); c = mix(c*mix(1.,.5,w*(1.-.3*asph)), mc, md);
  // standing water: in ruts, in hollows of wet mud, in dips of a wet road
  float pud = md*smoothstep(.50,.60, (mud+.2*uWet)*.16 + max(0.,rut)*1.6 + (.5-m.b)*.6 + (.5-m2.b)*.3 + (.5-a1.b)*.3 + (1.-ao)*.25 + (.5-a2.b)*.22 + .215 + uWet*.13); pud = max(pud, smoothstep(.60,.68, uWet*.5 + (.5-m.b)*.55 + comp*.12 + asph*.05)*(1.-gk)*step(.5,uWet)); pud *= smoothstep(.93,.985,N0.y); gPud = pud;
  gTS = texture2D(tTS, (P.xz + uReg.x)/(2.*uReg.x)).r; gTS *= max(smoothstep(uBox.z-4., uBox.z, length(P.xz - uBox.xy)), .0); gAO = ao; gR = mix(mix(.96,.8,asph), .55, w*.7*(1.-.8*gk)); gR = mix(gR, mix(.36,.20,a1.g), md*(.8+.2*uWet)); gR = mix(gR, .05, pud); c = mix(c, c*.35 + vec3(.030,.021,.012)*.8, pud);
  for(int i=0;i<6;i++){ vec2 wd = P.xz - uWheel[i].xy; gAO *= 1. - uWheel[i].w*exp(-dot(wd,wd)/uWheel[i].z); }
  vec2 bn = dn.xy*(.34+md*(.12+1.1*smoothstep(.3,.72,m.b*.7+a1.b*.3)+.5*churn)+.5*loose*(1.-md)+.3*grav)*mix(1.,.2,asph)*(1.-.5*gk)*(1.-pud)*mix(.06,1.,nk); gN0 = N0;
  if(steep > .5) gN = normalize(N0 + (abs(N0.x) > abs(N0.z) ? vec3(0.,bn.y,bn.x) : vec3(bn.x,bn.y,0.))); else gN = normalize(N0 + vec3(bn.x,0.,bn.y));
  if(pud > .01){ float rp = uWet > .7 ? 1. : .15; vec3 pn = normalize(vec3((texture2D(tDet, P.xz*.9+uTime*.07).r-.5)*.09*rp, 1., (texture2D(tDet, P.zx*.9-uTime*.06).r-.5)*.09*rp)); gN = normalize(mix(gN, pn, pud)); }
  diffuseColor = vec4(c, 1.); }`;
