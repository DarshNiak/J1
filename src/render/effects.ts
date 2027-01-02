/** Airborne soil, dust, smoke, splashes, sparks, tyre tracks and the beacon glow. */
import * as THREE from 'three';
import { SOILS, type Bus, type Controls, type Sim, type Soil, type Terrain } from '../contracts';
import { SPEC } from '../spec';
import { clamp, rng } from './geo';
import { SOIL_HEX, castInstanced, shared } from './materials';
import { HEIGHT_GLSL, type Ground } from './terrain';
import type { Machine } from './machine';

const MAX = 420, R = rng(99), DUST: Record<Soil, number> = { topsoil: 0x8a7458, clay: 0xb18660, sand: 0xdcc596, gravel: 0xb5afa4, rock: 0xaaa69f, asphalt: 0x8b8a88, concrete: 0xc4c1ba, mud: 0x5a432c };
const tc = new THREE.Color(), v = new THREE.Vector3(), w = new THREE.Vector3(), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e3 = new THREE.Euler(), s3 = new THREE.Vector3();
export class Particles {
  mesh: THREE.Mesh; light = new THREE.Color(1, 1, 1); private p = new Float32Array(MAX * 4); private c = new Float32Array(MAX * 4); private k = new Float32Array(MAX * 2); private vel = new Float32Array(MAX * 3); private life = new Float32Array(MAX); private max = new Float32Array(MAX); private grow = new Float32Array(MAX); private al = new Float32Array(MAX); private g = new Float32Array(MAX); private head = 0; private geo = new THREE.InstancedBufferGeometry();
  constructor() {
    const g = this.geo; g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = (n: string, d: Float32Array, s: number) => { const b = new THREE.InstancedBufferAttribute(d, s); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); this.bufs.push(b); }; a('aP', this.p, 4); a('aC', this.c, 4); a('aK', this.k, 2); g.instanceCount = MAX;
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uNoise: shared.uNoise, uLight: { value: this.light }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } }, fog: true,
      vertexShader: 'attribute vec4 aP, aC; attribute vec2 aK; varying vec4 vC; varying vec2 vU; varying float vT, vFogDepth; varying vec2 vO; void main(){ vC = aC; vU = position.xy; vT = aK.y; vO = aK.xx*vec2(.37,.71); float c = cos(aK.x), s = sin(aK.x); vec4 mv = viewMatrix * vec4(aP.xyz, 1.); mv.xy += mat2(c,s,-s,c) * position.xy * aP.w; vFogDepth = -mv.z; gl_Position = aC.a > .002 ? projectionMatrix * mv : vec4(2.,2.,2.,1.); }',
      fragmentShader: 'uniform sampler2D uNoise; uniform vec3 uLight, fogColor; uniform float fogDensity; varying vec4 vC; varying vec2 vU, vO; varying float vT, vFogDepth; void main(){ float r = length(vU), a; vec3 c = vC.rgb; if(vT > .5){ a = smoothstep(1., .55, r); } else { float n = texture2D(uNoise, vU*.16 + vO).b; a = smoothstep(1., .1, r + (n-.5)*.75); c *= .8 + .35*n; } if(vT < 1.5) c *= uLight; float f = 1. - exp(-fogDensity*fogDensity*vFogDepth*vFogDepth); gl_FragColor = vec4(mix(c, fogColor, f), vC.a*a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }' });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 55;
  }
  /** type 0 soft puff, 1 droplet or grit, 2 glowing spark. */
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, life: number, hex: number, alpha: number, type = 0, grav = 0) {
    let i = 0; while (i < MAX && this.life[i] > 0) i++; if (i >= MAX) i = this.head = (this.head + 1) % MAX; if (i >= this.top) this.top = i + 1; this.p[i * 4] = x; this.p[i * 4 + 1] = y; this.p[i * 4 + 2] = z; this.p[i * 4 + 3] = size; this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz; this.life[i] = this.max[i] = life; this.grow[i] = grow; this.al[i] = alpha; this.g[i] = grav; tc.set(hex); if (type > 1) tc.multiplyScalar(5); this.c[i * 4] = tc.r; this.c[i * 4 + 1] = tc.g; this.c[i * 4 + 2] = tc.b; this.c[i * 4 + 3] = 0; this.k[i * 2] = R() * 6.28; this.k[i * 2 + 1] = type;
  }
  private top = 0; private bufs: THREE.InstancedBufferAttribute[] = [];
  update(dt: number) {
    let top = 0; for (let i = 0; i < this.top; i++) { if (this.life[i] <= 0) { this.c[i * 4 + 3] = 0; continue; } top = i + 1; this.life[i] -= dt; const t = 1 - Math.max(0, this.life[i]) / this.max[i], dr = this.g[i] ? 1 : Math.exp(-dt * 1.6); this.vel[i * 3] *= dr; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * dr - this.g[i] * dt; this.vel[i * 3 + 2] *= dr; for (let a = 0; a < 3; a++) this.p[i * 4 + a] += this.vel[i * 3 + a] * dt; this.p[i * 4 + 3] += this.grow[i] * dt; this.c[i * 4 + 3] = this.al[i] * Math.min(1, t * 9) * (1 - t) * (this.life[i] > 0 ? 1 : 0); if (!this.g[i]) this.k[i * 2] += dt * 0.25; }
    this.top = top; this.mesh.visible = top > 0; if (!top) return; this.geo.instanceCount = top; for (const b of this.bufs) { b.clearUpdateRanges(); b.addUpdateRange(0, top * b.itemSize); b.needsUpdate = true; } // low slots are reused first, so only the busy front part is drawn and sent
  }
  clear() { this.life.fill(0); this.top = 0; }
}

/** Tread prints: one ribbon per wheel, draped on the height texture. */
class Tracks {
  mesh: THREE.Mesh; private N = 150; private p: Float32Array; private a: Float32Array; private head = [0, 0, 0, 0]; private last: THREE.Vector3[] = [0, 1, 2, 3].map(() => new THREE.Vector3(1e9, 0, 0)); private dist = [0, 0, 0, 0]; private seed = [false, false, false, false];
  constructor(ground: Ground) {
    const C = 4, per = this.N * C, n = per * 4; this.p = new Float32Array(n * 3); this.a = new Float32Array(n * 4); const ix: number[] = []; for (let wl = 0; wl < 4; wl++) for (let s = 0; s < this.N; s++) for (let c = 0; c < C - 1; c++) { const o = wl * per, a = o + s * C + c, b = o + ((s + 1) % this.N) * C + c; ix.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aT', new THREE.BufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage)); g.setIndex(ix);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, uniforms: { ...ground.u, uNoise: shared.uNoise, uWet: shared.uWet },
      vertexShader: `${HEIGHT_GLSL} attribute vec4 aT; varying vec4 vT; varying float vD; void main(){ vT = aT; vec2 h = hBi(position.xz); vT.w *= 1. - smoothstep(.05, .14, abs(h.x - position.y)); vec4 mv = viewMatrix * vec4(position.x, h.x + .012, position.z, 1.); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: 'varying vec4 vT; varying float vD; uniform sampler2D uNoise; uniform float uWet; void main(){ float ax = abs(vT.x); float l = fract(vT.y*vT.z*.5 + .5*step(0., vT.x) - ax*.55); float lug = smoothstep(.08,.2,l)*smoothstep(.62,.5,l)*step(.05,ax); float e = smoothstep(1., .9, ax); float n = texture2D(uNoise, vec2(vT.x*.1, vT.y*.35)).b; float a = (.2 + .42*lug) * e * clamp(vT.w,0.,1.) * (.35+.95*n) * smoothstep(60., 12., vD); gl_FragColor = vec4(vec3(.022,.016,.010), a * mix(.75, 1., uWet)); }' });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
  }
  reset() { this.a.fill(0); for (const n of ['position', 'aT']) (this.mesh.geometry.attributes[n] as THREE.BufferAttribute).clearUpdateRanges(); this.last.forEach((l) => l.set(1e9, 0, 0)); this.dirty(); }
  private dirty() { this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.aT.needsUpdate = true; }
  update(sim: Sim) {
    const s = sim.state; let ch = false; q4.set(s.quat.x, s.quat.y, s.quat.z, s.quat.w);
    for (let i = 0; i < 4; i++) {
      const wl = s.wheels[i], sp = i < 2 ? SPEC.front : SPEC.rear; v.set(wl.pos.x, wl.pos.y, wl.pos.z).applyQuaternion(q4); v.x += s.pos.x; v.y += s.pos.y; v.z += s.pos.z; const L = this.last[i], d = Math.hypot(v.x - L.x, v.z - L.z); if (d < 0.22) continue;
      const hard = wl.surface === 'asphalt' || wl.surface === 'concrete' || wl.surface === 'rock', on = wl.contact && d < 1.5 && !hard ? clamp(0.55 + wl.sink * 6 + Math.abs(wl.slip) * 0.3) : 0; const jump = d > 1.5; if (jump) this.dist[i] = 0; else this.dist[i] += d;
      const h = this.head[i], per = this.N * 4; if (jump) { L.copy(v); this.seed[i] = false; continue; } w.set(v.z - L.z, 0, -(v.x - L.x)).normalize().multiplyScalar(sp.width * 0.47); const gy = sim.terrain.heightAt(v.x, v.z);
      for (let c = 0; c < 4; c++) { const t = c / 3 * 2 - 1, o = i * per + h * 4 + c; this.p[o * 3] = v.x + w.x * t; this.p[o * 3 + 1] = gy; this.p[o * 3 + 2] = v.z + w.z * t; this.a[o * 4] = t; this.a[o * 4 + 1] = this.dist[i]; this.a[o * 4 + 2] = i < 2 ? 9 : 8; this.a[o * 4 + 3] = this.seed[i] ? on : 0; }
      // break the loop: the segment after the newest one is hidden
      const nx = (h + 1) % this.N; for (let c = 0; c < 4; c++) { const o = i * per + nx * 4 + c, f = i * per + h * 4 + c; this.p[o * 3] = this.p[f * 3]; this.p[o * 3 + 1] = this.p[f * 3 + 1]; this.p[o * 3 + 2] = this.p[f * 3 + 2]; this.a[o * 4 + 3] = 0; this.a[o * 4 + 1] = this.a[f * 4 + 1]; this.a[o * 4] = this.a[f * 4]; this.a[o * 4 + 2] = this.a[f * 4 + 2]; const o2 = i * per + ((h + 2) % this.N) * 4 + c; this.a[o2 * 4 + 3] = 0; }
      for (let c = 0; c < 4; c++) { const a = i * per + nx * 4 + c, b = i * per + ((h + 2) % this.N) * 4 + c; this.p[b * 3] = this.p[a * 3]; this.p[b * 3 + 2] = this.p[a * 3 + 2]; this.p[b * 3 + 1] = this.p[a * 3 + 1]; }
      this.head[i] = nx; this.seed[i] = true; L.copy(v); ch = true; { const G = this.mesh.geometry.attributes, pp = G.position as THREE.BufferAttribute, pa = G.aT as THREE.BufferAttribute, lo = i * per + h * 4; if (h + 3 <= this.N) { pp.addUpdateRange(lo * 3, 36); pa.addUpdateRange(lo * 4, 48); } else { pp.addUpdateRange(i * per * 3, per * 3); pa.addUpdateRange(i * per * 4, per * 4); } }
    }
    if (ch) this.dirty();
  }
}

const isStone = (s: Soil) => s === 'rock' || s === 'concrete' || s === 'asphalt' || s === 'gravel';
/** Cracks that spread under the chisel before the ground gives way. Patches are draped on the height texture and vanish where it has broken. */
class Cracks {
  mesh: THREE.Mesh; private M = 20; private a: Float32Array; private attr: THREE.InstancedBufferAttribute; private n = 0; private head = 0; private geo = new THREE.InstancedBufferGeometry();
  constructor(ground: Ground) {
    const p: number[] = [], ix: number[] = [], S = 8; for (let k = 0; k <= S; k++) for (let i = 0; i <= S; i++) { p.push(i / S * 2 - 1, 0, k / S * 2 - 1); if (i < S && k < S) { const q = k * (S + 1) + i; ix.push(q, q + S + 1, q + 1, q + 1, q + S + 1, q + S + 2); } }
    this.a = new Float32Array(this.M * 4); this.attr = new THREE.InstancedBufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute; this.geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); this.geo.setAttribute('aC', this.attr); this.geo.setIndex(ix); this.geo.instanceCount = 0;
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, uniforms: { ...ground.u, uNoise: shared.uNoise },
      vertexShader: `${HEIGHT_GLSL} uniform sampler2D tA; attribute vec4 aC; varying vec2 vU; varying float vK, vR, vS; void main(){ vU = position.xz * .95; vR = aC.z; vS = aC.x*7.1 + aC.y*3.7; vec2 q = aC.xy + position.xz * .95; vec2 h = hBi(q); float lo = texture2D(tA, ((q + uHalf)/uCell + .5)/uN).r; vK = aC.w * (1. - smoothstep(.03, .09, abs(h.y - h.x))) * (1. - smoothstep(.1, .3, lo)); gl_Position = projectionMatrix * viewMatrix * vec4(q.x, h.x + .012, q.y, 1.); }`,
      fragmentShader: `uniform sampler2D uNoise; varying vec2 vU; varying float vK, vR, vS; void main(){ float r = length(vU); if(r > vR || vK < .02) discard; float w = (texture2D(uNoise, vU*.3 + vS).b - .5) * 1.5 + (texture2D(uNoise, vU*.11 + vS).r - .5) * .9; float an = atan(vU.y, vU.x) + w * smoothstep(0., .25, r), n = 5. + floor(fract(vS)*3.);
        float f = abs(fract(an/6.2832*n + vS) - .5), d = (.5 - f) * 6.2832 / n * r; float aw = fwidth(r)*.7 + .002, wd = .015 * (1. - r/vR); float c = (1. - smoothstep(wd, wd + aw, d)); float f2 = abs(fract(an/6.2832*n*2. + vS + .25) - .5), d2 = (.5 - f2) * 3.1416 / n * r; c = max(c, (1. - smoothstep(wd*.4, wd*.4 + aw, d2)) * step(.16, r) * .8); float ring = abs(r - vR*.55 - w*.09); c = max(c, (1. - smoothstep(wd*.5, wd*.5 + aw, ring)) * step(.5, fract(an*1.1 + vS)));
        float pit = smoothstep(.085, .03, r), white = smoothstep(.2, .05, r) * .4; gl_FragColor = vec4(mix(vec3(.62,.6,.56), vec3(.012,.011,.01), max(c, pit)), max(max(c*.85*smoothstep(vR, vR*.75, r), pit*.7), white) * vK); \n#include <colorspace_fragment>\n }` });
    this.mesh = new THREE.Mesh(this.geo, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.mesh.visible = false;
  }
  hit(x: number, z: number, e: number) {
    let b = -1, bd = 0.09; for (let i = 0; i < this.n; i++) { const d = (this.a[i * 4] - x) ** 2 + (this.a[i * 4 + 1] - z) ** 2; if (d < bd) { bd = d; b = i; } }
    if (b < 0) { b = this.head; this.head = (b + 1) % this.M; this.n = Math.min(this.M, this.n + 1); this.a[b * 4] = x; this.a[b * 4 + 1] = z; this.a[b * 4 + 2] = 0.14; this.a[b * 4 + 3] = 0.5; }
    const o = b * 4; this.a[o + 2] = Math.min(0.9, this.a[o + 2] + 0.035 * e * (1.1 - this.a[o + 2])); this.a[o + 3] = Math.min(1, this.a[o + 3] + 0.1 * e); this.geo.instanceCount = this.n; this.mesh.visible = true; this.attr.needsUpdate = true;
  }
  reset() { this.n = this.head = 0; this.geo.instanceCount = 0; this.mesh.visible = false; }
}
/** Broken lumps lying on ground that was hard. They ride the surface, and go when that spot is dug out. */
class Rubble {
  mesh: THREE.InstancedMesh; private M: number; private p: Float32Array; private head = 0; private scan = 0; private ch = false; private debt = 0;
  constructor(mat: THREE.Material, max = 220) {
    this.M = max; this.p = new Float32Array(max * 5); const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), a = g.attributes.position, seen = new Map<string, number[]>(); // a box with its corners knocked about: eight flat-faced, sharp-edged lumps' worth of variety comes from scale and turn
    for (let i = 0; i < a.count; i++) { const k = `${a.getX(i)},${a.getY(i)},${a.getZ(i)}`; let o = seen.get(k); if (!o) seen.set(k, (o = [a.getX(i) * (0.62 + R() * 0.55), a.getY(i) * (0.62 + R() * 0.55), a.getZ(i) * (0.62 + R() * 0.55)])); a.setXYZ(i, o[0], o[1], o[2]); } g.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(g, mat, max); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.customDepthMaterial = castInstanced; this.mesh.receiveShadow = true; this.mesh.count = 0; for (let i = 0; i < max; i++) this.mesh.setColorAt(i, tc.set(0x888888)); this.mesh.visible = false;
  }
  add(x: number, z: number, vol: number, soil: Soil, rate: number) {
    this.debt = Math.min(12, this.debt + Math.max(vol * 260, 0.4) * rate); while (this.debt >= 1) {
      this.debt--; const i = this.head; this.head = (i + 1) % this.M; const an = R() * 6.283, d = Math.sqrt(R()) * 0.42, s = 0.05 + R() * R() * 0.13, o = i * 5; this.p[o] = x + Math.cos(an) * d; this.p[o + 1] = z + Math.sin(an) * d; this.p[o + 2] = s; this.p[o + 3] = R() * 6.28; this.p[o + 4] = -99; this.mesh.count = Math.max(this.mesh.count, i + 1);
      this.mesh.setColorAt(i, tc.set(SOIL_HEX[soil]).multiplyScalar(0.95 + R() * 0.55)); this.mesh.instanceColor!.needsUpdate = true; this.mesh.visible = true;
    }
  }
  reset() { this.mesh.count = this.head = 0; this.mesh.visible = false; this.debt = 0; }
  /** Settles a few lumps a frame onto the current ground. */
  update(T: Terrain) {
    const n = this.mesh.count; if (!n) return; for (let q = 0; q < 24 && q < n; q++) {
      const i = this.scan = (this.scan + 1) % n, o = i * 5, s = this.p[o + 2]; if (s <= 0) continue; const x = this.p[o], z = this.p[o + 1], y = T.heightAt(x, z); if (Math.abs(y - this.p[o + 4]) < 0.004) continue;
      const gi = Math.round((x + T.half) / T.cell), gk = Math.round((z + T.half) / T.cell); if (gi < 0 || gk < 0 || gi >= T.n || gk >= T.n || this.p[o + 4] > -90 && (T.loose[gk * T.n + gi] < 0.008 || this.p[o + 4] - y > 0.12)) { this.p[o + 2] = 0; m4.makeScale(0, 0, 0); } else { this.p[o + 4] = y; const t = this.p[o + 3]; m4.compose(v.set(x, y + s * 0.22, z), q4.setFromEuler(e3.set(Math.sin(t * 3) * 0.5, t, Math.cos(t * 5) * 0.5)), s3.set(s * 1.5, s * (0.75 + 0.3 * Math.sin(t * 7)), s * 1.15)); }
      this.mesh.setMatrixAt(i, m4); this.ch = true;
    }
    if (this.ch) { this.ch = false; this.mesh.instanceMatrix.needsUpdate = true; }
  }
}

export class Effects {
  group = new THREE.Group(); parts = new Particles(); tracks: Tracks; cracks: Cracks; rubble: Rubble; private clods: THREE.InstancedMesh; private glow: THREE.Sprite; private ex = 0; private jet: { p: THREE.Vector3; t: number; col: number }[] = []; private dustK = 1; private soilCol = SOILS.map((s) => new THREE.Color(SOIL_HEX[s])); rate = 1;
  constructor(bus: Bus, ground: Ground, soilMat: THREE.MeshStandardMaterial, private landed: (x: number, z: number, s: Soil) => void, max: number) {
    this.tracks = new Tracks(ground); this.cracks = new Cracks(ground); this.rubble = new Rubble(soilMat); const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.82 + 0.3 * Math.abs(Math.sin(p.getX(i) * 5.1 + p.getY(i) * 7.7 + p.getZ(i) * 3.3)); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.85, p.getZ(i) * k); } g.computeVertexNormals();
    this.clods = new THREE.InstancedMesh(g, soilMat, max); this.clods.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.clods.frustumCulled = false; this.clods.castShadow = true; this.clods.customDepthMaterial = castInstanced; this.clods.receiveShadow = true; this.clods.count = 0; for (let i = 0; i < max; i++) this.clods.setColorAt(i, this.soilCol[0]); this.clods.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!, gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.15, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color: 0xff7a1a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); this.glow.visible = false; this.glow.renderOrder = 56; this.group.add(this.tracks.mesh, this.cracks.mesh, this.rubble.mesh, this.clods, this.parts.mesh, this.glow);
    const P = this.parts, puff = (x: number, y: number, z: number, s: Soil, n: number, size: number, sp: number, al: number) => { const k = this.dustK * this.rate; n = Math.min(10, n * k); for (let i = 0; i < n; i++) { if (R() > n - i) break; P.add(x + (R() - 0.5) * 0.5, y + R() * 0.15, z + (R() - 0.5) * 0.5, (R() - 0.5) * sp, R() * sp * 0.55 + 0.1, (R() - 0.5) * sp, size * (0.5 + R()), size * 1.5, 0.9 + R() * 1.5, DUST[s], al * (0.5 + 0.5 * this.dustK)); } };
    const grit = (x: number, y: number, z: number, hex: number, n: number, sp: number, size = 0.018) => { n *= this.rate; for (let i = 0; i < n; i++) P.add(x + (R() - 0.5) * 0.3, y, z + (R() - 0.5) * 0.3, (R() - 0.5) * sp, R() * sp, (R() - 0.5) * sp, size * (0.5 + R()), 0, 0.35 + R() * 0.4, hex, 0.95, 1, 9); };
    let acc = 0; bus.on('dig', (e) => { acc += e.volume; if (acc < 0.004) return; acc = 0; puff(e.pos.x, e.pos.y + 0.1, e.pos.z, e.soil, 0.8, 0.3, 0.9, 0.3); grit(e.pos.x, e.pos.y + 0.08, e.pos.z, SOIL_HEX[e.soil], 2.5, 1.7, 0.022); });
    let la = 0; bus.on('land', (e) => { if (e.on === 'truck') this.landed(e.pos.x, e.pos.z, e.soil); la += e.volume; if (la < 0.006) return; puff(e.pos.x, e.pos.y + 0.08, e.pos.z, e.soil, clamp(la * 40, 0.6, 3), 0.38, 1.5, 0.34); grit(e.pos.x, e.pos.y + 0.05, e.pos.z, SOIL_HEX[e.soil], 2, 1.6); if (shared.uWet.value > 0.75) grit(e.pos.x, e.pos.y + 0.05, e.pos.z, 0x9a8c78, 2, 2.4, 0.014); la = 0; });
    bus.on('spill', (e) => { if (e.volume > 0.002) puff(e.pos.x, e.pos.y, e.pos.z, e.soil, 0.7, 0.3, 0.7, 0.22); });
    bus.on('impact', (e) => { if (e.energy < 40) return; const s = e.b === 'ground' ? 'topsoil' : 'concrete'; puff(e.pos.x, e.pos.y + 0.05, e.pos.z, s, clamp(e.energy / 400, 0.8, 7), 0.45, 1.6, 0.35); if (e.b !== 'ground') this.sparks(e.pos.x, e.pos.y, e.pos.z, clamp(e.energy / 300, 2, 9)); });
    bus.on('hammer', (e) => { // one blow
      const st = isStone(e.soil), x = e.pos.x, y = e.pos.y + 0.04, z = e.pos.z, E = e.energy; if (E < 0.03) return; if (e.soil !== 'gravel' && st) this.cracks.hit(x, z, E);
      puff(x, y, z, e.soil, (st ? 0.75 : 0.4) * E + (e.broke > 0.002 ? 1.2 : 0), 0.24, 0.85, 0.34); grit(x, y, z, SOIL_HEX[e.soil], (st ? 2.2 : 1.2) * E, 3.4, 0.02); if (st && E > 0.4) { grit(x, y, z, 0xd6d2c8, 1.1, 4.2, 0.011); if (e.soil !== 'asphalt' && R() < 0.22) this.sparks(x, y, z, 1.5); }
      if (e.broke > 0 && st) { this.rubble.add(x, z, e.broke, e.soil, this.rate); if (e.broke > 0.002) grit(x, y + 0.05, z, SOIL_HEX[e.soil], 5, 3, 0.034); } });
    bus.on('scrape', (e) => { if (R() < 0.6) this.sparks(e.pos.x, e.pos.y + 0.03, e.pos.z, clamp(Math.abs(e.speed) * 3, 1, 5)); });
    this.stab = (x, y, z) => { puff(x, y + 0.05, z, 'topsoil', 4, 0.35, 1.1, 0.35); };
    bus.on('stabTouch', (e) => { this.pendingStab = e.side; });
    bus.on('utilityStrike', (e) => { if (e.kind === 'buried_cable') { for (let i = 0; i < 3; i++) this.sparks(e.pos.x, e.pos.y + 0.1, e.pos.z, 14); P.add(e.pos.x, e.pos.y + 0.2, e.pos.z, 0, 0.3, 0, 0.5, 3, 0.25, 0xa8d0ff, 0.9, 2); puff(e.pos.x, e.pos.y + 0.2, e.pos.z, 'asphalt', 6, 0.4, 1.4, 0.5); } else if (this.jet.length < 2) this.jet.push({ p: new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z), t: 9, col: 0xd5e2e6 }); });
  }
  private pendingStab: 'L' | 'R' | null = null; private stab: (x: number, y: number, z: number) => void;
  private sparks(x: number, y: number, z: number, n: number) { n *= this.rate; for (let i = 0; i < n; i++) this.parts.add(x, y, z, (R() - 0.5) * 4.5, R() * 3.2, (R() - 0.5) * 4.5, 0.008 + R() * 0.009, -0.008, 0.2 + R() * 0.35, 0xffa03a, 1, 2, 8); }
  reset() { this.tracks.reset(); this.cracks.reset(); this.rubble.reset(); this.parts.clear(); this.jet = []; }
  update(dt: number, sim: Sim, c: Controls, mach: Machine, night: number) {
    const s = sim.state, P = this.parts; this.dustK = clamp(1 - shared.uWet.value * 1.25, 0.04, 1); P.update(dt); this.tracks.update(sim); this.rubble.update(sim.terrain);
    // clods
    const C = sim.clods, n = Math.min(C.count, this.clods.instanceMatrix.count), t = shared.uTime.value; for (let i = 0; i < n; i++) { const r = C.radius[i]; m4.compose(v.set(C.pos[i * 3], C.pos[i * 3 + 1], C.pos[i * 3 + 2]), q4.setFromEuler(e3.set(i * 1.7 + t * (1 + i % 5), i * 2.3, i + t * (i % 3))), s3.set(r * (1 + (i % 3) * 0.12), r, r * (1 - (i % 4) * 0.07))); this.clods.setMatrixAt(i, m4); this.clods.setColorAt(i, this.soilCol[C.soil[i]] ?? this.soilCol[0]); }
    this.clods.count = n; if (n) { this.clods.instanceMatrix.needsUpdate = true; this.clods.instanceColor!.needsUpdate = true; }
    mach.root.updateMatrixWorld(); const M = mach.root.matrixWorld;
    // exhaust: thin haze at idle, dark and fast under load
    if (s.engineOn) { const L = s.engineLoad, rv = clamp((s.rpm - 700) / 1500); this.ex += dt * (5 + 16 * rv + 10 * L) * this.rate; while (this.ex > 1) { this.ex--; v.copy(mach.exhaust).applyMatrix4(M); P.add(v.x, v.y, v.z, s.vel.x * 0.5 + (R() - 0.5) * 0.25 + 0.2, 0.9 + rv * 1.6 + L, s.vel.z * 0.5 + (R() - 0.5) * 0.25, 0.05 + 0.03 * L, 0.35 + 0.35 * L, 0.6 + R() * 0.7, L > 0.6 ? 0x2b2a29 : 0x77787a, 0.08 + 0.3 * L * L); } }
    // wheels: dust when dry, spray when wet
    for (let i = 0; i < 4; i++) { const wl = s.wheels[i], sp = Math.abs(s.speed) + Math.abs(wl.slip) * 2; if (!wl.contact || sp < 1.1 || R() > dt * (2 + sp * 2.2) * this.rate * (i < 2 ? 0.5 : 1)) continue; const rad = i < 2 ? SPEC.front.radius : SPEC.rear.radius; v.set(wl.pos.x, wl.pos.y - rad + 0.06, wl.pos.z - Math.sign(s.speed || 1) * rad * 0.5).applyMatrix4(M); const hard = wl.surface === 'asphalt' || wl.surface === 'concrete'; if (shared.uWet.value > 0.55) { for (let k = 0; k < 3; k++) P.add(v.x + (R() - 0.5) * 0.3, v.y, v.z + (R() - 0.5) * 0.3, s.vel.x * 0.4 + (R() - 0.5) * 1.6, 0.6 + R() * sp * 0.35, s.vel.z * 0.4 + (R() - 0.5) * 1.6, 0.016 + R() * 0.02, 0, 0.5, hard ? 0xa9b2b8 : 0x6b5a45, 0.7, 1, 9); } else if (!hard) P.add(v.x, v.y, v.z, s.vel.x * 0.25 + (R() - 0.5) * 0.5, 0.35 + R() * 0.4, s.vel.z * 0.25 + (R() - 0.5) * 0.5, 0.22 + R() * 0.15, 0.75, 1.1 + R() * 1.4, DUST[wl.surface], 0.3 * this.dustK * clamp(sp / 5, 0.25, 1)); }
    if (this.pendingStab) { const k = this.pendingStab === 'L' ? 1 : -1; this.pendingStab = null; v.set(k * SPEC.stabilizer.x, SPEC.stabilizer.downY * (k > 0 ? s.stabL : s.stabR), SPEC.stabilizer.z).applyMatrix4(M); this.stab(v.x, sim.terrain.heightAt(v.x, v.z), v.z); }
    // rain on the ground near the camera target
    if (shared.uWet.value > 0.5 && this.raining) for (let k = 0; k < 3; k++) if (R() < this.rate) { const x = s.pos.x + (R() - 0.5) * 16, z = s.pos.z + (R() - 0.5) * 16, y = sim.terrain.heightAt(x, z); P.add(x, y + 0.02, z, 0, 0.9, 0, 0.02, 0.12, 0.22, 0xcfd8dd, 0.5, 1, 6); }
    for (let i = this.jet.length - 1; i >= 0; i--) { const j = this.jet[i]; j.t -= dt; if (j.t <= 0) { this.jet.splice(i, 1); continue; } const k = Math.min(1, j.t / 2); for (let a = 0; a < 3; a++) { P.add(j.p.x, j.p.y + 0.1, j.p.z, (R() - 0.5) * 1.5, (5.2 + R() * 1.6) * k, (R() - 0.5) * 1.5, 0.05 + R() * 0.05, 0.22, 1.1, j.col, 0.55, 1, 9); } if (R() < 0.4) P.add(j.p.x, j.p.y + 0.8, j.p.z, (R() - 0.5), 1.6 * k, (R() - 0.5), 0.25, 0.7, 1, j.col, 0.25); }
    const b = mach.beacon; this.glow.visible = c.beacon && b > 0.05; if (this.glow.visible) { this.glow.position.set(0.45, 2.97, -0.95).applyMatrix4(M); const k = (0.9 + night * 2.4) * b; this.glow.scale.set(k, k, 1); this.glow.material.opacity = 0.35 + 0.4 * night; }
  }
  raining = false;
}
