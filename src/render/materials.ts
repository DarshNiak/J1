/** Shared textures, the surface material used by the machine and every prop, and the shader pieces they have in common. */
import * as THREE from 'three';
import { rng } from './geo';

export const MAX_LAMPS = 6;
/** Uniforms shared by reference across all materials. */
export const shared = {
  uTime: { value: 0 }, uWet: { value: 0 }, uNoise: { value: null as THREE.Texture | null },
  uLamp: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector4(0, -100, 0, 0)) }, uNight: { value: 0 }, uFogSun: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
};
/** Soil colours, sRGB. Order of SOILS. */
export const SOIL_HEX: Record<string, number> = { topsoil: 0x5d4329, clay: 0x8f603d, sand: 0xcdaa6c, gravel: 0x918b80, rock: 0x77736d, asphalt: 0x3d3e41, concrete: 0xa6a39b, mud: 0x3f2e1d };

const wrapIdx = (v: number, n: number) => ((v % n) + n) % n;
/** Tileable noise. R fine grain, G cellular clods (1 = clod centre), B soft clouds, A streaks. Also a matching normal map from R+G. */
export function makeNoise(size = 256) {
  const r = rng(5), lattice = (p: number) => { const a = new Float32Array(p * p); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
  const layer = (p: number) => { const L = lattice(p); return (x: number, y: number) => { const fx = x * p / size, fy = y * p / size, i = Math.floor(fx), k = Math.floor(fy); let u = fx - i, v = fy - k; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const g = (a: number, b: number) => L[wrapIdx(b, p) * p + wrapIdx(a, p)]; return (g(i, k) * (1 - u) + g(i + 1, k) * u) * (1 - v) + (g(i, k + 1) * (1 - u) + g(i + 1, k + 1) * u) * v; }; };
  const a = [4, 8, 16, 32].map(layer), f = [32, 64, 128].map(layer), cells = 20, pts = Array.from({ length: cells * cells }, () => [r(), r(), 0.45 + r() * 0.55]);
  const sx = layer(64), d = new Uint8Array(size * size * 4), h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const big = a[0](x, y) * 0.5 + a[1](x, y) * 0.27 + a[2](x, y) * 0.15 + a[3](x, y) * 0.08, fine = f[0](x, y) * 0.4 + f[1](x, y) * 0.35 + f[2](x, y) * 0.25;
    const cx = x / size * cells, cy = y / size * cells, ci = Math.floor(cx), ck = Math.floor(cy); let m = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const p = pts[wrapIdx(ck + j, cells) * cells + wrapIdx(ci + i, cells)]; const ax = ci + i + p[0] - cx, ay = ck + j + p[1] - cy; m = Math.min(m, (ax * ax + ay * ay) / (p[2] * p[2])); } m = Math.sqrt(m);
    const clod = Math.max(0, 1 - m * 1.15), streak = sx(x, y * 0.13 + (x * 0.0)) * 0.6 + f[2](x, y * 0.25) * 0.4, o = (y * size + x) * 4;
    d[o] = fine * 255; d[o + 1] = Math.sqrt(clod) * 255; d[o + 2] = Math.min(255, Math.max(0, (big - 0.2) / 0.6 * 255)); d[o + 3] = streak * 255; h[y * size + x] = fine * 0.9 + Math.sqrt(clod) * 1.1;
  }
  const nd = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const H = (i: number, k: number) => h[wrapIdx(k, size) * size + wrapIdx(i, size)], dx = (H(x + 1, y) - H(x - 1, y)) * 1.5, dy = (H(x, y + 1) - H(x, y - 1)) * 1.5, l = Math.hypot(dx, dy, 1), o = (y * size + x) * 4;
    nd[o] = (-dx / l * 0.5 + 0.5) * 255; nd[o + 1] = (-dy / l * 0.5 + 0.5) * 255; nd[o + 2] = h[y * size + x] / 2 * 255; nd[o + 3] = 255;
  }
  const mk = (data: Uint8Array) => { const t = new THREE.DataTexture(data, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t; };
  return { noise: mk(d), normal: mk(nd) };
}

/** Decal atlas: white base in the top-left corner (v near 1), lettering elsewhere on transparent ground. */
export const DECAL = {
  name: [0, 0.5, 1, 0.68], model: [0, 0.3, 0.3, 0.46], hazard: [0.32, 0.3, 0.98, 0.4], sub: [0, 0.18, 0.6, 0.28], warn: [0.62, 0.1, 0.78, 0.28], plate: [0.8, 0.16, 1, 0.28], gauge: [0, 0, 0.14, 0.14], number: [0.16, 0, 0.3, 0.14], star: [0.32, 0, 0.46, 0.14],
} as const;
export function makeDecals(): THREE.Texture {
  const W = 1024, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, 300);
  const box = (r: readonly number[]) => [r[0] * W + 4, (1 - r[3]) * H + 4, (r[2] - r[0]) * W - 8, (r[3] - r[1]) * H - 8] as const;
  const text = (r: readonly number[], t: string, col: string, font = '900 100px "Arial Black","Roboto Condensed",Arial,sans-serif', fill = 1) => {
    const [x, y, w, h] = box(r); g.save(); g.font = font; const m = g.measureText(t), a = m.actualBoundingBoxAscent || 74, dd = Math.max(0, m.actualBoundingBoxDescent || 0), s = h / (a + dd) * fill; g.translate(x, y + h * (0.5 + fill / 2) - dd * s); g.scale(Math.min(w / m.width, s * 1.25), s); g.fillStyle = col; g.fillText(t, 0, 0); g.restore();
  };
  text(DECAL.name, 'QUILL', '#23211d'); text(DECAL.model, 'OB-4', '#23211d'); text(DECAL.sub, 'GROUNDWORKS', '#23211d');
  { const [x, y, w, h] = box(DECAL.hazard); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = '#e9b41e'; g.fillRect(x, y, w, h); g.fillStyle = '#1b1a18'; for (let i = -2; i < 22; i++) { g.beginPath(); const o = x + i * 44; g.moveTo(o, y + h); g.lineTo(o + 22, y + h); g.lineTo(o + 22 + h * 0.7, y); g.lineTo(o + h * 0.7, y); g.fill(); } g.restore(); }
  { const [x, y, w, h] = box(DECAL.warn); g.fillStyle = '#f2c21a'; g.fillRect(x, y, w, h); g.strokeStyle = '#1b1a18'; g.lineWidth = 7; g.beginPath(); g.moveTo(x + w / 2, y + 16); g.lineTo(x + w - 16, y + h * 0.62); g.lineTo(x + 16, y + h * 0.62); g.closePath(); g.stroke(); g.fillStyle = '#1b1a18'; g.fillRect(x + w / 2 - 5, y + 52, 10, 36); g.fillRect(x + w / 2 - 5, y + 94, 10, 9); for (let i = 0; i < 4; i++) g.fillRect(x + 16, y + h * 0.72 + i * 12, w - 32 - (i % 2) * 24, 5); }
  { const [x, y, w, h] = box(DECAL.plate); g.fillStyle = '#e8e6dc'; g.fillRect(x, y, w, h); g.fillStyle = '#20201e'; g.font = 'bold 62px Arial,sans-serif'; g.textAlign = 'center'; g.fillText('HF 29 OB', x + w / 2, y + h * 0.68, w - 16); g.textAlign = 'left'; }
  { const [x, y, w, h] = box(DECAL.gauge); g.fillStyle = '#15171a'; g.beginPath(); g.arc(x + w / 2, y + h / 2, w / 2, 0, 7); g.fill(); g.strokeStyle = '#e8e6dc'; g.lineWidth = 5; for (let i = 0; i < 9; i++) { const t = 2.4 + i * 0.58; g.beginPath(); g.moveTo(x + w / 2 + Math.cos(t) * w * 0.34, y + h / 2 + Math.sin(t) * w * 0.34); g.lineTo(x + w / 2 + Math.cos(t) * w * 0.44, y + h / 2 + Math.sin(t) * w * 0.44); g.stroke(); } g.strokeStyle = '#ff6a2a'; g.lineWidth = 7; g.beginPath(); g.moveTo(x + w / 2, y + h / 2); g.lineTo(x + w * 0.74, y + h * 0.28); g.stroke(); }
  { const [x, y, w, h] = box(DECAL.number); g.fillStyle = '#efe9d8'; g.beginPath(); g.arc(x + w / 2, y + h / 2, w / 2, 0, 7); g.fill(); g.fillStyle = '#23211d'; g.font = '900 100px Arial,sans-serif'; g.textAlign = 'center'; g.fillText('4', x + w / 2, y + h * 0.77); g.textAlign = 'left'; }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/** Cheap extra light from lamp posts, used by terrain and surfaces alike. */
export const LAMP_GLSL = /* glsl */`
uniform vec4 uLamp[${MAX_LAMPS}]; uniform float uNight;
vec3 lampLight(vec3 wp, vec3 wn){ float s = 0.; if(uNight<.01) return vec3(0.);
  for(int i=0;i<${MAX_LAMPS};i++){ vec3 d = uLamp[i].xyz - wp; float q = dot(d,d); s += uLamp[i].w * max(.12, dot(wn, d)/sqrt(q+.01)) / (1.+q*.035) * step(.01,uLamp[i].w); }
  return vec3(1.,.82,.58) * s * uNight; }
`;
/** Shadow casters. Solid, no texture read, and one each for single and instanced meshes so neither keeps switching programs. */
export const castPlain = new THREE.MeshDepthMaterial(), castInstanced = new THREE.MeshDepthMaterial();
export interface SurfMat { mat: THREE.MeshStandardMaterial; u: { uPaint: { value: THREE.Color }; uDirt: { value: number }; uDirtCol: { value: THREE.Color }; uBaseY: { value: number }; uEm: { value: THREE.Color[] } } }
/** Vertex-colour material with per-vertex roughness/metal, paint tint, procedural dirt, rust and lamp glow. */
export function surfMaterial(opts: { decals?: THREE.Texture; side?: THREE.Side; paintFromInstance?: boolean; envScale?: number; u?: SurfMat['u']; tag?: string } = {}): SurfMat {
  const u = opts.u ?? { uPaint: { value: new THREE.Color(0xd9a441) }, uDirt: { value: 0.25 }, uDirtCol: { value: new THREE.Color(0x6a4d30) }, uBaseY: { value: 0 }, uEm: { value: Array.from({ length: 8 }, () => new THREE.Color(0, 0, 0)) } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: opts.decals ?? null, alphaTest: opts.decals ? 0.5 : 0, side: opts.side ?? THREE.FrontSide, envMapIntensity: opts.envScale ?? 1 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, shared);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aSrf; varying vec4 vSrf; varying vec3 vObj; varying vec3 vWP; varying vec3 vWN; varying vec3 vEm; uniform vec3 uEm[8];`)
      .replace('#include <color_vertex>', `#if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR)
        vColor = vec4(1.); vColor.rgb = color.rgb;
        #if defined(USE_INSTANCING_COLOR)
          vColor.rgb *= mix(vec3(1.), instanceColor.rgb, step(.5, aSrf.z));
        #endif
      #endif
      vSrf = vec4(aSrf.xyz, fract(aSrf.w) * 2.); vEm = uEm[int(floor(aSrf.w))]; vObj = position;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      { vec4 wp4 = vec4(transformed, 1.); vec3 wn3 = objectNormal;
        #ifdef USE_INSTANCING
          wp4 = instanceMatrix * wp4; wn3 = mat3(instanceMatrix) * wn3;
        #endif
        vWP = (modelMatrix * wp4).xyz; vWN = mat3(modelMatrix) * wn3; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vSrf; varying vec3 vObj; varying vec3 vWP; varying vec3 vWN; varying vec3 vEm; uniform vec3 uPaint; uniform float uDirt; uniform vec3 uDirtCol; uniform float uBaseY; uniform float uWet; uniform sampler2D uNoise; float gDirt;
      ${LAMP_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      ${opts.paintFromInstance ? '' : 'diffuseColor.rgb *= mix(vec3(1.), uPaint, vSrf.z);'}
      vec3 wN = normalize(vWN);
      vec4 nz = texture2D(uNoise, vObj.zy * .43 + vObj.x * .31), nf = texture2D(uNoise, vObj.zy * 2.3 + vObj.x * 1.7);
      { float h = clamp((vWP.y - uBaseY) / 2.6, 0., 1.);
        float lvl = uDirt * vSrf.w * (1.12 - .82 * h + .35 * max(0., wN.y));
        gDirt = smoothstep(.62, .98, nz.b * .55 + nf.r * .5 + lvl * .75 - .05) * clamp(lvl * 2.2, 0., .93);
        float film = clamp(uDirt * vSrf.w * .33 * (1.2 - h), 0., .4);
        float chip = smoothstep(.69, .74, nf.r * .6 + nz.r * .5) * vSrf.z * smoothstep(.05, .5, uDirt + .15) * .55;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19, .075, .03), chip);
        diffuseColor.rgb = mix(diffuseColor.rgb * (.94 + .12 * nz.b), uDirtCol * (.75 + .5 * nf.r), max(gDirt, film));
        diffuseColor.rgb *= 1. - .3 * uWet * gDirt; }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(vSrf.x * (.85 + .3 * nz.b), mix(.95, .55, uWet), gDirt); roughnessFactor = mix(roughnessFactor, roughnessFactor * .45, uWet * .7 * max(0., wN.y));`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSrf.y * (1. - gDirt);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vEm;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.indirectDiffuse += (lampLight(vWP, wN) + vec3(.26,.28,.32) * uNight) * diffuseColor.rgb;`);
  };
  mat.customProgramCacheKey = () => `surf${opts.paintFromInstance ? 1 : 0}`;
  return { mat, u };
}
