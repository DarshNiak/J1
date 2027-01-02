/** Ground. The heightfield lives in textures, so digging only re-uploads the changed rectangle; one static ring mesh follows the camera and reads it in the vertex shader. */
import * as THREE from 'three';
import type { SiteDef, Soil, Terrain } from '../contracts';
import { clamp, noise2 } from './geo';
import { LAMP_GLSL, SOIL_HEX, shared } from './materials';

export const GRASS: Record<SiteDef['biome'], { a: number; b: number; cover: number }> = {
  village: { a: 0x55702f, b: 0x7d8a3c, cover: 1 }, farm: { a: 0x5d7a2c, b: 0x8f9440, cover: 1 }, suburb: { a: 0x54753a, b: 0x748f4c, cover: 1 },
  quarry: { a: 0x6d7040, b: 0x8a8350, cover: 0.45 }, highway: { a: 0x5b6d33, b: 0x7d8346, cover: 1 }, coast: { a: 0x7b8248, b: 0xa79c5c, cover: 0.6 },
};
const col = (hex: number) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const MAXR = 4; // road strips that continue past the site

export class Ground {
  n = 0; cell = 0; half = 0; group = new THREE.Group(); mat: THREE.MeshStandardMaterial; farMat: THREE.MeshStandardMaterial; depthMat: THREE.MeshDepthMaterial;
  tH!: THREE.DataTexture; tN!: THREE.DataTexture; tA!: THREE.DataTexture; tC!: THREE.DataTexture;
  u: Record<string, { value: unknown }>; roads: THREE.Vector4[] = [];
  private H!: Float32Array; private N!: Uint8Array; private A!: Uint8Array; private C!: Uint8Array; private T!: Terrain; private rings: THREE.Mesh[] = []; private biome: SiteDef['biome'] = 'village'; private full = false; private rect = { i0: 0, k0: 0, i1: 0, k1: 0 };
  constructor(noise: { noise: THREE.Texture; normal: THREE.Texture }) {
    this.u = {
      tH: { value: null }, tN: { value: null }, tA: { value: null }, tC: { value: null }, uN: { value: 641 }, uCell: { value: 0.125 }, uHalf: { value: 40 }, uOrg: { value: new THREE.Vector2() },
      uLayC: { value: Array.from({ length: 4 }, () => new THREE.Vector3()) }, uLayD: { value: new THREE.Vector4(9, 9, 9, 9) }, tDet: { value: noise.noise }, tDetN: { value: noise.normal }, uGrassA: { value: new THREE.Color() }, uGrassB: { value: new THREE.Color() }, uRoad: { value: Array.from({ length: MAXR }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uField: { value: 0 }, uFarBase: { value: new THREE.Color() }, uSnowless: { value: 0 }, uSea: { value: 0 }, uWheel: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 1, 0)) },
    };
    this.mat = this.make(false); this.farMat = this.make(true);
    this.depthMat = new THREE.MeshDepthMaterial(); this.depthMat.side = THREE.DoubleSide; this.depthMat.onBeforeCompile = (s) => { Object.assign(s.uniforms, this.u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VPARS).replace('#include <begin_vertex>', VMAIN); };
  }
  private make(far: boolean) {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.9 }); if (far) m.vertexColors = true;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u, shared);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + (far ? 'varying vec3 vWP; varying vec3 vFarN; varying float vOrig;' : VPARS + 'varying vec3 vWP; varying float vOrig;'))
        .replace('#include <beginnormal_vertex>', far ? '#include <beginnormal_vertex>\n vFarN = normal;' : VMAIN + '\n vec3 objectNormal = vec3(0.,1.,0.);')
        .replace('#include <begin_vertex>', far ? 'vec3 transformed = position; vWP = position; vOrig = position.y;' : 'vWP = transformed; vOrig = hh.y;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FPARS(far)).replace('#include <map_fragment>', FCOLOR(far)).replace('#include <color_fragment>', '')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;').replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize((viewMatrix * vec4(gN, 0.)).xyz); vec3 nonPerturbedNormal = normalize((viewMatrix * vec4(gN0, 0.)).xyz);')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO * gAO; reflectedLight.directDiffuse *= mix(1., gAO, .45); reflectedLight.indirectDiffuse += lampLight(vWP, gN0) * diffuseColor.rgb * gAO;`);
    };
    m.customProgramCacheKey = () => 'ground' + (far ? 1 : 0); return m;
  }
  /** Phones get a shorter ground shader: three fewer texture reads per pixel. */
  setLite(on: boolean) { for (const m of [this.mat, this.farMat]) if (!!m.defines!.LITE !== on) { if (on) m.defines!.LITE = ''; else delete m.defines!.LITE; m.needsUpdate = true; } }
  private built = '';
  /** Concentric grids: cell size doubles each ring. M = half-width in cells of the fine centre. */
  setDetail(M: number) {
    const key = `${M},${this.n},${this.cell}`; if (key === this.built) return; this.built = key;
    for (const r of this.rings) { this.group.remove(r); r.geometry.dispose(); } this.rings = [];
    if (!this.n) return; const need = this.n - 1; let step = 1, lvl = 0;
    for (;;) {
      const inner = lvl ? M / 2 : 0, last = step * M >= need || step >= 32;
      for (let sec = 0; sec < (lvl ? 4 : 1); sec++) {
        const pos: number[] = [], st: number[] = [], ix: number[] = [], map = new Map<number, number>();
        const vert = (i: number, k: number) => { const key = (i + 2048) * 4096 + k + 2048, e = map.get(key); if (e !== undefined) return e; const id = pos.length / 3; pos.push(i * step, 0, k * step); let sx = 0, sz = 0; if (!last) { if (Math.abs(i) === M && k & 1) sz = step; else if (Math.abs(k) === M && i & 1) sx = step; } st.push(sx, sz); map.set(key, id); return id; };
        for (let k = -M; k < M; k++) for (let i = -M; i < M; i++) {
          if (lvl) { const ci = i + 0.5, ck = k + 0.5; if (Math.abs(ci) < inner && Math.abs(ck) < inner) continue; const q = Math.abs(ci) > Math.abs(ck) ? (ci > 0 ? 0 : 1) : ck > 0 ? 2 : 3; if (q !== sec) continue; }
          const a = vert(i, k), b = vert(i + 1, k), c = vert(i, k + 1), d = vert(i + 1, k + 1); if ((i + k) & 1) ix.push(a, c, b, b, c, d); else ix.push(a, c, d, a, d, b);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSt', new THREE.Float32BufferAttribute(st, 2)); g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(ix, 1) : new THREE.Uint16BufferAttribute(ix, 1));
        const r = M * step * this.cell, i0 = inner * step * this.cell; const B = new THREE.Box3(new THREE.Vector3(-r, -4, -r), new THREE.Vector3(r, 5, r));
        if (lvl) { if (sec === 0) B.min.x = i0; if (sec === 1) B.max.x = -i0; if (sec === 2) B.min.z = i0; if (sec === 3) B.max.z = -i0; }
        g.userData.box = B; g.boundingSphere = B.getBoundingSphere(new THREE.Sphere()); g.boundingBox = B.clone(); const m = new THREE.Mesh(g, this.mat); m.receiveShadow = true; m.castShadow = lvl === 0; m.customDepthMaterial = this.depthMat; m.matrixAutoUpdate = false; this.rings.push(m); this.group.add(m);
      }
      if (last) break; step *= 2; lvl++;
    }
    this.snap = step; 
  }
  private snap = 16;
  /** Centre the detail on a world point. */
  focus(x: number, z: number) {
    const s = Math.min(16, this.snap), h = this.n >> 1, i = Math.round(clamp(x, -this.half, this.half) / this.cell / s) * s, k = Math.round(clamp(z, -this.half, this.half) / this.cell / s) * s; (this.u.uOrg.value as THREE.Vector2).set(i + h, k + h);
    const ox = i * this.cell, oz = k * this.cell; if (ox === this.ox && oz === this.oz) return; this.ox = ox; this.oz = oz;
    for (const r of this.rings) { const g = r.geometry, B = g.userData.box as THREE.Box3; g.boundingBox!.copy(B).translate(tv.set(ox, 0, oz)); g.boundingBox!.getBoundingSphere(g.boundingSphere!); }
  }
  private ox = 1e9; private oz = 0;
  load(site: SiteDef, T: Terrain) {
    this.T = T; this.biome = site.biome; const n = T.n, N2 = n * n;
    if (this.n !== n) {
      for (const t of [this.tH, this.tN, this.tA, this.tC]) t?.dispose(); this.H = new Float32Array(N2 * 2); this.N = new Uint8Array(N2 * 4); this.A = new Uint8Array(N2 * 4); this.C = new Uint8Array(N2 * 4);
      this.tH = new THREE.DataTexture(this.H, n, n, THREE.RGFormat, THREE.FloatType); this.tH.internalFormat = 'RG32F'; const mk = (d: Uint8Array) => { const t = new THREE.DataTexture(d, n, n); t.minFilter = t.magFilter = THREE.LinearFilter; return t; };
      this.tN = mk(this.N); this.tA = mk(this.A); this.tC = mk(this.C);
    }
    this.n = n; this.cell = T.cell; this.half = T.half; const u = this.u; u.tH.value = this.tH; u.tN.value = this.tN; u.tA.value = this.tA; u.tC.value = this.tC; u.uN.value = n; u.uCell.value = T.cell; u.uHalf.value = T.half;
    let d = 0; const LC = u.uLayC.value as THREE.Vector3[], LD = u.uLayD.value as THREE.Vector4; LD.set(99, 99, 99, 99); site.layers.slice(0, 4).forEach((l, i) => { d += l.thickness; LC[i].set(...(col(SOIL_HEX[l.soil]) as [number, number, number])); LD.setComponent(i, i === site.layers.length - 1 ? 99 : d); });
    for (let i = site.layers.length; i < 4; i++) LC[i].copy(LC[site.layers.length - 1]);
    (u.uGrassA.value as THREE.Color).set(GRASS[site.biome].a); (u.uGrassB.value as THREE.Color).set(GRASS[site.biome].b);
    u.uField.value = site.biome === 'farm' ? 1 : site.biome === 'village' ? 0.8 : site.biome === 'highway' ? 0.5 : 0; u.uSea.value = site.biome === 'coast' ? 1 : 0;
    // roads that reach the edge carry on to the horizon: (axis 1 = along x / 2 = along z, centre, half width, 1 asphalt / 0.4 gravel)
    this.roads = []; for (const f of site.ground) if (f.type === 'paint' && f.shape.type === 'rect' && !f.shape.yaw) { const s = f.shape, k = f.soil === 'asphalt' || f.soil === 'concrete' ? 1 : 0.4; if (s.hx + Math.abs(s.x) > T.half - 2.5 && s.hz < 12) this.roads.push(new THREE.Vector4(1, s.z, s.hz, k)); else if (s.hz + Math.abs(s.z) > T.half - 2.5 && s.hx < 12) this.roads.push(new THREE.Vector4(2, s.x, s.hx, k)); }
    const R = u.uRoad.value as THREE.Vector4[]; for (let i = 0; i < MAXR; i++) if (this.roads[i]) R[i].copy(this.roads[i]); else R[i].set(0, 0, 0, 0);
    T.drainDirty(); this.bake(0, 0, n - 1, n - 1); this.full = true;
  }
  private occ = new Float32Array(0);
  /** Recompute looks for vertices in a rect from the simulation arrays. */
  private bake(i0: number, k0: number, i1: number, k1: number) {
    const whole = i1 - i0 === this.n - 1 && k1 - k0 === this.n - 1; if (whole && this.occ.length !== this.n * this.n) this.occ = new Float32Array(this.n * this.n); // at load, shade every other vertex and share it: a quarter of the work
    const T = this.T, n = this.n, h = T.height, o = T.original, c2 = 2 * T.cell, { H, N, A, C } = this, cover = GRASS[this.biome].cover, coast = this.biome === 'coast';
    const roads = this.roads, r1 = Math.max(1, Math.round(0.375 / T.cell)), r2 = Math.max(2, Math.round(0.95 / T.cell)), d1 = r1 * T.cell, d2 = r2 * T.cell;
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const q = k * n + i, y = h[q], q2 = q * 2, q4 = q * 4; H[q2] = y; H[q2 + 1] = o[q];
      const xl = i ? q - 1 : q, xr = i < n - 1 ? q + 1 : q, zl = k ? q - n : q, zr = k < n - 1 ? q + n : q; const nx = (h[xl] - h[xr]) / c2, nz = (h[zl] - h[zr]) / c2, l = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
      let occ = 0; if (whole && (i | k) & 1) occ = (i & 1 ? this.occ[q - 1] : this.occ[q - n]); else for (let p = 0; p < 2; p++) { const r = p ? r2 : r1, dd = p ? d2 : d1; for (let e = 0; e < 8; e++) { const ii = i + (OX[e] * r | 0), kk = k + (OZ[e] * r | 0); if (ii < 0 || kk < 0 || ii >= n || kk >= n) continue; const t = (h[kk * n + ii] - y) / dd - 0.12; if (t > 0) occ += t > 1.6 ? 1.6 : t; } } if (whole) this.occ[q] = occ;
      let soil = T.soilIndexAt(q); if (roads.length) { const X = i * T.cell - T.half, Z = k * T.cell - T.half; if (T.half - Math.max(Math.abs(X), Math.abs(Z)) < 2.6 && Math.abs(y - o[q]) < 0.01) for (const f of roads) if (Math.abs((f.x < 1.5 ? Z : X) - f.y) < f.z && T.half - Math.abs(f.x < 1.5 ? X : Z) < 2.6) soil = f.w > 0.8 ? 'asphalt' : 'gravel'; } // carry a road over the strip between its end and the fence
      const rgb = coast && soil === 'topsoil' && Math.abs(y - o[q]) < 0.02 && T.loose[q] < 0.01 ? DUNE : RGB[soil], loose = T.loose[q], stone = soil === 'asphalt' || soil === 'concrete', hard = stone && loose < 0.015, comp = T.compact[q], moved = Math.abs(y - o[q]);
      N[q4] = (nx * l * 0.5 + 0.5) * 255; N[q4 + 1] = (nz * l * 0.5 + 0.5) * 255; N[q4 + 2] = hard ? 255 : 0; N[q4 + 3] = soil === 'gravel' ? 255 : soil === 'rock' || stone ? 190 : soil === 'sand' ? 40 : 110;
      A[q4] = Math.min(255, loose * 900); A[q4 + 1] = T.wet[q] * 255; A[q4 + 2] = comp * 255; A[q4 + 3] = 255 / (1 + occ * 0.17);
      const v = 0.92 + 0.16 * ((Math.imul(Math.imul(i, 374761393) + Math.imul(k, 668265263) ^ 0x5bd1e995, 1274126177) >>> 16 & 255) / 255); C[q4] = Math.sqrt(rgb[0] * v) * 255; C[q4 + 1] = Math.sqrt(rgb[1] * v) * 255; C[q4 + 2] = Math.sqrt(rgb[2] * v) * 255;
      const g = soil === 'topsoil' || soil === 'clay' && moved < 0.01 ? cover : this.biome === 'quarry' || this.biome === 'coast' ? cover * 0.55 : 0; const patch = cover < 0.95 && g ? clamp((noise2(i * 0.035 + 7, k * 0.035) - (1 - cover) * 0.75) * 5) : 1;
      C[q4 + 3] = hard || soil !== 'topsoil' && moved > 0.03 || soil === 'gravel' && this.biome !== 'quarry' ? 0 : g * patch * clamp(1 - loose * 30) * clamp(1.3 - moved * 16) * clamp(1.15 - comp * 1.5) * 255;
    }
  }
  /** Pull dirty rects from the simulation and push just those texels to the GPU. */
  sync(r: THREE.WebGLRenderer): boolean {
    const D = this.T.drainDirty(); if (D.length) {
      const R = this.rect; R.i0 = R.k0 = 1e9; R.i1 = R.k1 = -1; let sum = 0; for (const d of D) { R.i0 = Math.min(R.i0, d.i0); R.k0 = Math.min(R.k0, d.k0); R.i1 = Math.max(R.i1, d.i1); R.k1 = Math.max(R.k1, d.k1); sum += (d.i1 - d.i0 + 1) * (d.k1 - d.k0 + 1); }
      if ((R.i1 - R.i0 + 1) * (R.k1 - R.k0 + 1) > sum * 3 + 2000) for (const d of D) this.push(r, d.i0, d.k0, d.i1, d.k1); else this.push(r, R.i0, R.k0, R.i1, R.k1);
    }
    if (this.full) { this.full = false; for (const t of [this.tH, this.tN, this.tA, this.tC]) t.needsUpdate = true; return true; }
    return D.length > 0;
  }
  private push(r: THREE.WebGLRenderer, i0: number, k0: number, i1: number, k1: number) {
    const m = Math.ceil(1 / this.cell), n = this.n; i0 = Math.max(0, (i0 | 0) - m); k0 = Math.max(0, (k0 | 0) - m); i1 = Math.min(n - 1, Math.ceil(i1) + m); k1 = Math.min(n - 1, Math.ceil(k1) + m); if (i1 < i0 || k1 < k0) return;
    this.bake(i0, k0, i1, k1); if (this.full) return; const gl = r.getContext() as WebGL2RenderingContext, st = r.state as unknown as { pixelStorei?: (a: number, b: number) => void; bindTexture(a: number, t: WebGLTexture): void; activeTexture(a?: number): void }, ps = (a: number, b: number) => st.pixelStorei ? st.pixelStorei(a, b) : gl.pixelStorei(a, b);
    const w = i1 - i0 + 1, h = k1 - k0 + 1; for (const [t, fmt, ty] of [[this.tH, gl.RG, gl.FLOAT], [this.tN, gl.RGBA, gl.UNSIGNED_BYTE], [this.tA, gl.RGBA, gl.UNSIGNED_BYTE], [this.tC, gl.RGBA, gl.UNSIGNED_BYTE]] as const) {
      const id = (r.properties.get(t) as { __webglTexture?: WebGLTexture }).__webglTexture; if (!id) { this.full = true; return; }
      st.activeTexture(gl.TEXTURE0); st.bindTexture(gl.TEXTURE_2D, id); ps(gl.UNPACK_FLIP_Y_WEBGL, 0); ps(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0); ps(gl.UNPACK_ALIGNMENT, 4); ps(gl.UNPACK_ROW_LENGTH, n); ps(gl.UNPACK_SKIP_PIXELS, i0); ps(gl.UNPACK_SKIP_ROWS, k0);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, i0, k0, w, h, fmt, ty, t.image.data as ArrayBufferView); ps(gl.UNPACK_ROW_LENGTH, 0); ps(gl.UNPACK_SKIP_PIXELS, 0); ps(gl.UNPACK_SKIP_ROWS, 0);
    }
  }
  /** After a lost context everything must go up again. */
  reupload() { this.full = true; }
  heightAt(x: number, z: number) { return this.T ? this.T.heightAt(clamp(x, -this.half, this.half), clamp(z, -this.half, this.half)) : 0; }
}
const tv = new THREE.Vector3(), OX = [1, 0.71, 0, -0.71, -1, -0.71, 0, 0.71], OZ = [0, 0.71, 1, 0.71, 0, -0.71, -1, -0.71];
const DUNE = col(0xb79a68), RGB = Object.fromEntries(Object.entries(SOIL_HEX).map(([k, v]) => [k, col(v)])) as Record<Soil, number[]>;

/** Vertex code that samples ground height; also used by markers, tracks and grass. */
export const HEIGHT_GLSL = /* glsl */`uniform highp sampler2D tH; uniform float uN, uCell, uHalf;
vec2 hAt(ivec2 g){ return texelFetch(tH, clamp(g, ivec2(0), ivec2(int(uN)-1)), 0).rg; }
vec2 hBi(vec2 xz){ vec2 f = clamp((xz + uHalf)/uCell, vec2(0.), vec2(uN-1.001)); ivec2 g = ivec2(f); f = fract(f); return mix(mix(hAt(g), hAt(g+ivec2(1,0)), f.x), mix(hAt(g+ivec2(0,1)), hAt(g+ivec2(1,1)), f.x), f.y); }
`;
const VPARS = HEIGHT_GLSL + 'uniform vec2 uOrg; attribute vec2 aSt;\n';
const VMAIN = /* glsl */`ivec2 gi = clamp(ivec2(position.xz + uOrg), ivec2(0), ivec2(int(uN)-1)); vec2 hh = hAt(gi); if(aSt.x + aSt.y > 0.) hh = .5*(hAt(gi + ivec2(aSt)) + hAt(gi - ivec2(aSt)));
vec3 transformed = vec3(float(gi.x)*uCell - uHalf, hh.x, float(gi.y)*uCell - uHalf);`;
const FPARS = (far: boolean) => /* glsl */`varying vec3 vWP; varying float vOrig; ${far ? 'varying vec3 vFarN;' : ''}
uniform sampler2D tN, tA, tC, tDet, tDetN; uniform float uN, uHalf, uCell, uWet, uTime, uField, uSea; uniform vec3 uLayC[4]; uniform vec4 uLayD; uniform vec3 uGrassA, uGrassB; uniform vec4 uRoad[${MAXR}], uWheel[4];
float gRough, gAO; vec3 gN, gN0; ${LAMP_GLSL}
float h21(vec2 p){ p = fract(p*vec2(.1031,.1237)); p += dot(p, p.yx+33.33); return fract((p.x+p.y)*p.x); }`;
const FCOLOR = (far: boolean) => /* glsl */`
{ vec3 P = vWP; float dist = length(vViewPosition);
  vec2 uv = (clamp(P.xz, -uHalf, uHalf) + uHalf) / uCell; uv = (uv + .5) / uN;
  vec4 tn = texture2D(tN, uv), ta = texture2D(tA, uv), tc = texture2D(tC, uv);
  float outD = max(abs(P.x), abs(P.z)) - uHalf;
  ${far ? 'vec3 N0 = normalize(vFarN); float mixF = smoothstep(0., 9., outD);' : 'vec3 N0; N0.xz = tn.rg*2.-1.; N0.y = sqrt(max(.02, 1.-dot(N0.xz,N0.xz))); N0 = normalize(N0); { vec3 fN = normalize(cross(dFdx(P), dFdy(P))); if(fN.y < 0.) fN = -fN; N0 = normalize(mix(N0, fN, .38 * smoothstep(26., 10., dist) * (1.-smoothstep(.75,.95,N0.y)))); }'}
  float steep = 1. - smoothstep(.45, .8, N0.y);
  // detail, projected from the side on steep faces
  vec2 duv = mix(P.xz, abs(N0.x) > abs(N0.z) ? P.zy : P.xy, step(.72, steep)); float nearK = smoothstep(26., 4., dist);
  vec4 m = texture2D(tDet, P.xz*.043), m2 = texture2D(tDet, P.zx*.0113 + .2); if(steep < .72) duv += (vec2(m.b, m2.b) - .5) * 2.6; // bend the tiling so its rows never line up
  #ifdef LITE
  vec4 a1 = mix(texture2D(tDet, duv*.52), m.garb, smoothstep(6., 18., dist)*.85), a2
  #else
  vec4 a1 = mix(texture2D(tDet, duv*.52), texture2D(tDet, mat2(.8,.6,-.6,.8)*duv*.117 + .11), smoothstep(5., 17., dist)*.92), a2
  #endif
    = mix(texture2D(tDet, duv*1.9 + .37), a1.brga, smoothstep(5., 15., dist)*.95);
  vec3 base = tc.rgb*tc.rgb; float hard = tn.b, coarse = tn.a, loose = ta.r, wet = ta.g, comp = ta.b, grass = tc.a;
  ${far ? `{ vec3 fc = vColor.rgb; 
    if(uField > 0.){ vec2 w = P.xz + (m2.rg-.5)*14.; vec2 q = vec2(w.x*.94 + w.y*.34, w.y*.94 - w.x*.34) / vec2(74., 52.); vec2 id = floor(q), fq = fract(q); float h = h21(id + 3.7); float away = smoothstep(14., 40., outD) * uField;
      vec3 cr = h < .28 ? vec3(.42,.34,.11) : h < .48 ? vec3(.10,.17,.04) : h < .62 ? vec3(.16,.095,.05) : h < .8 ? vec3(.20,.27,.06) : vec3(.13,.2,.05);
      float row = .5+.5*sin(q.x*(h<.62?420.:60.)); row = mix(.5, row, smoothstep(160., 30., dist)); float ed = min(min(fq.x,1.-fq.x)*74., min(fq.y,1.-fq.y)*52.); cr *= .82 + .36*row*(h<.62?1.:.3); cr = mix(vec3(.11,.16,.05), cr, smoothstep(1.5, 3.5, ed));
      fc = mix(fc, cr, away); }
    base = mix(base, fc, mixF); grass = mix(grass, vColor.g > max(vColor.r, vColor.b)*1.02 ? 1. - (uField>0.?smoothstep(14.,40.,outD)*.8:0.) : .0, mixF); hard *= 1.-mixF; loose *= 1.-mixF; coarse = mix(coarse, .5, mixF); wet = mix(wet, uWet*.5, mixF); comp *= 1.-mixF; }` : ''}
  float road = 0., rk = 0., mark = 0.; for(int i=0;i<${MAXR};i++){ vec4 r = uRoad[i]; if(r.x < .5) continue; float al = r.x < 1.5 ? P.x : P.z, ac = (r.x < 1.5 ? P.z : P.x) - r.y; float w = 1.-smoothstep(r.z-.12, r.z+.12, abs(ac) + (a1.b-.5)*.25); float on = ${far ? 'w' : 'w * smoothstep(uHalf-1.4, uHalf-.9, max(abs(P.x),abs(P.z)))'}; road = max(road, on); rk = max(rk, on*r.w);
    if(r.w > .8 ${far ? '' : '&& hard > .5 && loose < .1'}){ float ln = smoothstep(.07,.045,abs(ac)) * step(.5, fract(al/6.)) ; ln = max(ln, smoothstep(.07,.045,abs(abs(ac) - r.z + .28))); mark = max(mark, ln * smoothstep(.32,.5,a1.b*.6+a2.r*.5)); } }
  if(road > 0.){ base = mix(base, rk > .8 ? ${'vec3(.047,.048,.052)'} : vec3(.27,.245,.2), road); hard = max(hard, road*step(.8,rk)); grass *= 1.-road; coarse = mix(coarse, 1., road); loose *= 1.-road; }
  ${far ? '' : `float depth = vOrig - P.y; if(steep > .01 || depth > .05){ float dw = depth + (a1.b-.5)*.09 + (a2.r-.5)*.03; vec3 lc = dw < uLayD.x ? uLayC[0] : dw < uLayD.y ? uLayC[1] : dw < uLayD.z ? uLayC[2] : uLayC[3]; base = mix(base, lc, smoothstep(.02,.07,depth) * max(steep, .0) * (1.-smoothstep(.1,.5,loose)) * (1.-hard)); }`}
  // soil
  float g1 = a1.r*.5 + a2.r*.5, clod = mix(a1.g, a2.g, .45); vec3 c = base;
  float soilK = (1.-hard); c *= mix(1., .62 + .5*g1 + .42*clod, soilK*(.55+.45*max(loose, coarse))); c *= .86 + .3*m.b; c = mix(c, c*vec3(1.1,1.02,.9), (a1.b-.4)*.5);
  c = mix(c, c * vec3(.92,.93,.97) + (a2.g-.3)*.07*coarse, coarse*soilK);
  // broken rock and concrete: pale angular lumps with dark gaps, nothing like soil
  float rub = smoothstep(.62,.7,coarse) * (1.-smoothstep(.8,.9,coarse)) * smoothstep(.05,.35,loose) * (1.-hard); { float fc = smoothstep(.12,.34,a1.g), tone = .55 + .9*fract(a1.b*7.) * .6 + .35*a2.r; c = mix(c, base * mix(.22, 1.25*tone, fc) + vec3(.035)*fc, rub*.92); }
  // hard surfaces: aggregate, patches, cracks
  c = mix(c, base * (.8 + .5*a2.r + .25*(m.b-.5)) * (1. - .42*smoothstep(.012,.0,abs(m.b-.52+(a1.b-.5)*.06)) * smoothstep(.45,.6,a1.b*.5+m2.b*.5)), hard); c = mix(c, vec3(.62,.6,.55)*(.8+.3*a2.r), mark*.85);
  ${far ? 'if(steep > .0){ float bd = texture2D(tDet, vec2((abs(N0.x)>abs(N0.z)?P.z:P.x)*.006, P.y*.085)).b, b2 = texture2D(tDet, vec2((abs(N0.x)>abs(N0.z)?P.z:P.x)*.05, P.y*.021)).b; c = mix(c, c*(.5+.75*bd)*(.72+.5*b2), steep); }' : ''}
  // grass
  #ifdef LITE
  vec4 a3 = a2.barg;
  #else
  vec4 a3 = mix(texture2D(tDet, P.zx*4.3), a2, smoothstep(4., 16., dist)*.9);
  #endif
  float gk = smoothstep(.3, .66, grass + (a1.b*.34 + a2.g*.33 + a3.g*.33 - .5)*.62) * (1.-hard)${far ? '' : ' * (1.-smoothstep(.03, .1, depth)) * (1.-steep)'}; float gs = a3.a*.45 + a2.a*.33 + a1.a*.22;
  ${far ? 'vec3 gc = mix(mix(uGrassA, uGrassB, smoothstep(.12,.95,m.b*.55+m2.b*.5)), vColor.rgb, .0);' : 'vec3 gc = mix(uGrassA, uGrassB, smoothstep(.12,.95,m.b*.55+m2.b*.5));'} gc *= .5 + .95*mix(.5, gs, .35+.65*nearK); c = mix(c, gc, gk);
  // tyre marks and packing
  float cm = smoothstep(.12, .75, comp + (a2.r-.5)*.2) * (1.-hard); c *= 1. - .3*cm;
  // moisture
  float wt = max(wet, uWet*.35) * (1.-.55*gk); c *= mix(1., .48, wt*(1.-hard*.25)); gAO = mix(ta.a, 1., ${far ? 'mixF' : '0.'}); gAO = mix(gAO, 1., .25*gk);${far ? '' : ' for(int i=0;i<4;i++){ vec2 wd = P.xz - uWheel[i].xy; gAO *= 1. - uWheel[i].w * exp(-dot(wd,wd) / uWheel[i].z); }'}
  float pud = smoothstep(.56, .64, wt*.72 + (.5-m.b)*.45 + cm*.14 + (1.-gAO)*.3) * smoothstep(.94,.985,N0.y) * step(.3, wt) * (1.-.8*gk);
  gRough = mix(mix(.97, .88, hard), .42, wt*(1.-.7*gk)); gRough = mix(gRough, .04, pud); c = mix(c, c*.45 + vec3(.012,.010,.007), pud);
  // bump
  vec3 dn = texture2D(tDetN, duv*.52).xyz*2.-1., dn2 =
  #ifdef LITE
    vec3(0.);
  #else
    texture2D(tDetN, duv*1.9+.37).xyz*2.-1.;
  #endif
  vec2 bn = (dn.xy*(.55+.9*loose) + dn2.xy*(.5+.5*coarse)) * (1. + .9*rub) * mix(1.15, .22, hard) * (1.-.55*gk) * (1.-.55*cm) * (1.-pud) * mix(.07, 1., nearK*nearK);
  if(steep > .72) gN = normalize(N0 + (abs(N0.x) > abs(N0.z) ? vec3(0., bn.y, bn.x) : vec3(bn.x, bn.y, 0.))); else gN = normalize(N0 + vec3(bn.x, 0., bn.y));
  ${far ? '' : ''} gN0 = N0; if(pud > .5) gN = normalize(vec3(sin(P.x*9.+uTime*2.)*.012*uWet, 1., cos(P.z*11.+uTime*1.7)*.012*uWet));
  diffuseColor = vec4(c, 1.); }`;
