/** Trees, hedges and grass: leaf cards cut from one generated texture, lit by rounded normals. */
import * as THREE from 'three';
import { Geo, clamp, lerp, rng, type Surf } from './geo';
import { HEIGHT_GLSL, type Ground } from './terrain';
import { LAMP_GLSL, shared } from './materials';

/** Leaf sheet: [0..0.5] broadleaf clump, [0.5..1] needle spray; the top strip is opaque for bark. */
function leafTexture() {
  const S = 512, c = document.createElement('canvas'); c.width = S; c.height = S / 2; const g = c.getContext('2d')!, r = rng(4);
  for (let i = 0; i < 330; i++) { const a = r() * 6.283, d = Math.pow(r(), 0.75) * 112, x = 128 + Math.cos(a) * d, y = 140 + Math.sin(a) * d * 0.92, l = 150 + r() * 105; g.save(); g.translate(x, y); g.rotate(r() * 6.283); g.fillStyle = `rgb(${l | 0},${l | 0},${(l * 0.9) | 0})`; g.beginPath(); g.ellipse(0, 0, 8.5 + r() * 5, 4.2 + r() * 2.6, 0, 0, 6.3); g.fill(); g.restore(); }
  for (let b = 0; b < 15; b++) { const a = b / 15 * 6.283 + r() * 0.3, n = 20; for (let i = 2; i < n; i++) { const d = i / n * 112, x = 384 + Math.cos(a) * d, y = 138 + Math.sin(a) * d * 0.9; for (let k = 0; k < 4; k++) { const t = a + (r() - 0.5) * 2, l = 135 + r() * 110, L = 17; g.strokeStyle = `rgb(${l | 0},${l | 0},${(l * 0.95) | 0})`; g.lineWidth = 3.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(t) * L, y + Math.sin(t) * L); g.stroke(); } } }
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, 18); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2; return t;
}
const BARK: Surf = { c: 0x5a4636, r: 1 }, UVB = [0.5, 0.985];
export class Foliage {
  material: THREE.MeshStandardMaterial; private cache = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }>();
  constructor() {
    this.material = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.38, side: THREE.DoubleSide, vertexColors: true, roughness: 0.9, envMapIntensity: 0.9 });
    this.material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; attribute float aSway; varying vec3 vWP; varying float vLeaf;')
        .replace('#include <color_vertex>', `vColor = vec4(1.); vColor.rgb = color.rgb;
          #ifdef USE_INSTANCING_COLOR
            vColor.rgb *= mix(vec3(1.), instanceColor.rgb * 2., step(.001, aSway));
          #endif
          vLeaf = step(.001, aSway);`)
        .replace('#include <begin_vertex>', `vec3 transformed = position; { vec3 ip = vec3(0.);
          #ifdef USE_INSTANCING
            ip = instanceMatrix[3].xyz;
          #endif
          float w = uTime*1.3 + ip.x*.4 + ip.z*.3; transformed.x += aSway * (sin(w + position.y*.6)*.05 + sin(w*2.7 + position.z*2.)*.022); transformed.z += aSway * cos(w*.9 + position.x)*.04; vWP = ip + position; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; varying float vLeaf; uniform vec3 uSunDir; ${LAMP_GLSL}`).replace('normal *= faceDirection;', '')
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          { float back = pow(max(0., dot(normalize(vViewPosition), -normalize((viewMatrix * vec4(uSunDir, 0.)).xyz))), 3.); reflectedLight.directDiffuse *= 1. + back * vLeaf * 1.4; reflectedLight.indirectDiffuse += lampLight(vWP, vec3(0.,1.,0.)) * diffuseColor.rgb; }`);
    };
  }
  private card(g: Geo, sw: number[], x: number, y: number, z: number, w: number, h: number, r: () => number, needle: boolean, cx: number, cy: number, cz: number, c: number, flat = 0) {
    const a = r() * 6.283, tl = (r() - 0.5) * 1.1 + flat, ro = r() * 6.283, ux = Math.cos(a), uz = Math.sin(a), q = [x - cx, (y - cy) * 0.9 + 0.35, z - cz], l = Math.hypot(...(q as [number, number, number])) || 1, n = q.map((v) => v / l);
    const U = [ux, 0, uz], V = [-uz * Math.sin(tl), Math.cos(tl), ux * Math.sin(tl)], co = Math.cos(ro), si = Math.sin(ro), id: number[] = [], u0 = needle ? 0.51 : 0.01, su: Surf = { c, r: 1 };
    for (const [p, e] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const pp = p * co - e * si, ee = p * si + e * co; id.push(g.v(x + U[0] * pp * w + V[0] * ee * h, y + V[1] * ee * h, z + U[2] * pp * w + V[2] * ee * h, n[0], n[1], n[2], su, u0 + (p * 0.5 + 0.5) * 0.48, 0.02 + (e * 0.5 + 0.5) * 0.86)); sw.push(1); }
    g.idx.push(id[0], id[1], id[2], id[0], id[2], id[3]);
  }
  tree(kind: 'broad' | 'pine' | 'poplar' | 'hedge' | 'bush', near: boolean) {
    const key = kind + near, hit = this.cache.get(key); if (hit) return hit;
    const g = new Geo(), sw: number[] = [], r = rng(kind.length * 7 + 3), bark = (fn: () => void) => { const s = g.count; fn(); for (let i = s; i < g.count; i++) { g.uv[i * 2] = UVB[0]; g.uv[i * 2 + 1] = UVB[1]; sw[i] = 0; } };
    const green = (k: number, base: number) => { const c = new THREE.Color(base); c.multiplyScalar(k); return c.getHex(); };
    if (kind === 'broad') {
      bark(() => { g.rod([0, -0.2, 0], [0.05, 2.6, 0.02], 0.23, BARK, near ? 9 : 5, 0.15, false); const bl = near ? 6 : 3; for (let i = 0; i < bl; i++) { const a = i / bl * 6.28 + 0.4, y = 2 + (i % 3) * 0.4; g.rod([0.04, y, 0.02], [Math.cos(a) * 1.3, y + 1.5, Math.sin(a) * 1.3], 0.09, BARK, 5, 0.03, false); } });
      const lob = [[0, 4.9, 0, 1.75], [1.15, 4.1, 0.3, 1.25], [-1.05, 4.2, 0.5, 1.3], [0.2, 4.0, -1.2, 1.25], [-0.2, 4.2, 1.25, 1.15], [0.5, 5.9, -0.2, 1.05]]; const n = near ? 20 : 5;
      for (const [x, y, z, R] of lob) for (let i = 0; i < n; i++) { const t = r() * 6.283, v = r() * 1.7 - 0.7, q = Math.sqrt(Math.max(0, 1 - v * v)), rr = R * (0.72 + r() * 0.3), py = y + v * rr; const s = near ? 0.62 + r() * 0.25 : 1.25; this.card(g, sw, x + Math.cos(t) * q * rr, py, z + Math.sin(t) * q * rr, s, s, r, false, x * 0.7, y - 0.3, z * 0.7, green(0.55 + 0.5 * clamp((py - 3) / 3.2), 0x8aa84e)); }
    } else if (kind === 'pine') {
      bark(() => g.rod([0, -0.2, 0], [0, 7.2, 0], 0.2, BARK, near ? 8 : 5, 0.03, false)); const lv = near ? 13 : 7; for (let i = 0; i < lv; i++) { const t = i / (lv - 1), y = lerp(1.7, 7.5, t), R = lerp(1.65, 0.18, Math.pow(t, 0.85)), n = near ? Math.max(3, Math.round(9 * (1 - t * 0.6))) : Math.max(2, Math.round(5 * (1 - t * 0.6))); for (let k = 0; k < n; k++) { const a = k / n * 6.283 + i * 1.1, s = lerp(0.85, 0.32, t) * (near ? 1 : 1.3); this.card(g, sw, Math.cos(a) * R * 0.62, y - R * 0.16, Math.sin(a) * R * 0.62, s, s * 0.72, r, true, 0, y - 0.6, 0, green(0.5 + 0.45 * t + r() * 0.15, 0x6f9160), 0.35); } }
    } else if (kind === 'poplar') {
      bark(() => g.rod([0, -0.2, 0], [0, 3, 0], 0.2, BARK, 5, 0.12, false)); for (let i = 0; i < 22; i++) { const t = (i + 0.5) / 22, y = lerp(1.6, 10.5, t), R = Math.sin(Math.PI * Math.pow(t, 0.7)) * 0.95 + 0.1, a = i * 2.4; this.card(g, sw, Math.cos(a) * R * 0.5, y, Math.sin(a) * R * 0.5, 0.95, 1.1, r, false, 0, y - 0.4, 0, green(0.6 + 0.4 * t, 0x86a24c)); }
    } else { // hedge: 4 m run; bush: single clump
      const L = kind === 'hedge' ? 2 : 0.5, n = kind === 'hedge' ? 26 : 12; for (let i = 0; i < n; i++) { const x = (r() * 2 - 1) * L, y = 0.25 + r() * (kind === 'hedge' ? 1.1 : 0.8), z = (r() - 0.5) * 0.9; this.card(g, sw, x, y, z, 0.6, 0.55, r, false, x, 0.4, 0, green(0.5 + 0.45 * y, 0x7f9a4a)); }
    }
    const geometry = g.build(); geometry.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1)); geometry.deleteAttribute('aSrf'); const o = { geometry, material: this.material }; this.cache.set(key, o); return o;
  }
}

/** Grass tufts on a wrapping grid around the camera. The vertex shader reads the ground textures, so dug or driven ground loses its grass at once. */
export class Grass {
  mesh: THREE.InstancedMesh; private u = { uC: { value: new THREE.Vector2() }, uS: { value: 26 }, uSand: { value: 0 } };
  constructor(ground: Ground) {
    const r = rng(12), pos: number[] = [], nor: number[] = [], ix: number[] = [], k: number[] = [];
    for (let b = 0; b < 7; b++) { const a = r() * 6.283, d = r() * 0.1, x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.09 + r() * 0.13, t = r() * 6.283, w = 0.011 + r() * 0.006, lx = Math.cos(a) * h * 0.45, lz = Math.sin(a) * h * 0.45, c = Math.cos(t) * w, s = Math.sin(t) * w, o = pos.length / 3; pos.push(x - c, -0.02, z - s, x + c, -0.02, z + s, x - c * 0.7 + lx * 0.35, h * 0.6, z - s * 0.7 + lz * 0.35, x + c * 0.7 + lx * 0.35, h * 0.6, z + s * 0.7 + lz * 0.35, x + lx, h, z + lz); k.push(0, 0, 0.6, 0.6, 1); for (let i = 0; i < 5; i++) nor.push(0, 1, 0); ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(k, 1)); g.setIndex(ix);
    const M = 9000, off = new Float32Array(M * 4); for (let i = 0; i < M * 4; i++) off[i] = r(); g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85, envMapIntensity: 0.9 }); m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u, ground.u, shared);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${HEIGHT_GLSL} uniform sampler2D tC, tA, tDet; uniform vec3 uGrassA, uGrassB; uniform vec2 uC; uniform float uS, uTime; attribute vec4 aOff; attribute float aK; varying vec3 vGC; varying vec3 vWP;`)
        .replace('#include <begin_vertex>', `vec2 b = aOff.xy * uS; b = uC + mod(b - uC + uS*.5, uS) - uS*.5; vec2 uvg = ((clamp(b, -uHalf, uHalf) + uHalf)/uCell + .5)/uN; float gg = textureLod(tC, uvg, 0.).a; vec4 md = textureLod(tDet, b*.043, 0.);
          float fade = 1. - smoothstep(uS*.3, uS*.49, distance(b, uC)); float inS = step(max(abs(b.x), abs(b.y)), uHalf - .2);
          float sc = smoothstep(.45, .8, gg + (aOff.w-.5)*.35) * fade * inS * (.65 + .8*aOff.z) * (.7 + .8*md.b); float ca = cos(aOff.w*40.), sa = sin(aOff.w*40.);
          vec3 transformed = position * sc; transformed.xz = mat2(ca, sa, -sa, ca) * transformed.xz; float wv = sin(uTime*1.9 + b.x*.5 + b.y*.35) * .5 + sin(uTime*3.7 + b.y*1.3)*.25; transformed.xz += vec2(.05, .03) * wv * aK * aK * sc; vec2 hg = hBi(b); transformed *= 1. - smoothstep(.03, .07, abs(hg.y - hg.x)); transformed += vec3(b.x, hg.x - (1.-step(.01,sc))*5., b.y);
          vWP = transformed; vGC = mix(uGrassA, uGrassB, clamp(md.b*.8 + aOff.z*.5 - .1, 0., 1.)) * (.5 + .62*aK) * (1. - .35*textureLod(tA, uvg, 0.).g);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGC; varying vec3 vWP; ${LAMP_GLSL}`).replace('#include <map_fragment>', 'diffuseColor.rgb = vGC;').replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse += lampLight(vWP, vec3(0.,1.,0.)) * diffuseColor.rgb;');
    };
    this.mesh = new THREE.InstancedMesh(g, m, M); const I = new THREE.Matrix4(); for (let i = 0; i < M; i++) this.mesh.setMatrixAt(i, I); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
  }
  set(count: number, size: number) { this.mesh.count = count; this.mesh.visible = count > 0; this.u.uS.value = size; }
  centre(x: number, z: number) { this.u.uC.value.set(x, z); }
}
