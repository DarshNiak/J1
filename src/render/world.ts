/** Everything past the site fence: sky, sun, weather, land out to the horizon and the scenery on it. */
import * as THREE from 'three';
import type { SiteDef } from '../contracts';
import { clamp, fbm, lerp, noise2, rng, smooth } from './geo';
import type { Foliage } from './foliage';
import { SCENERY, type Props } from './props';
import { GRASS, type Ground } from './terrain';
import { shared } from './materials';

const C = (h: number) => new THREE.Color(h), mix = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, t);
export class World {
  group = new THREE.Group(); sun = new THREE.DirectionalLight(0xffffff, 3); hemi = new THREE.HemisphereLight(0xffffff, 0x554433, 0.6); sky: THREE.Mesh; fog = new THREE.FogExp2(0xffffff, 0.002); night = 0; exposure = 1; sunDir = new THREE.Vector3(0.4, 0.8, 0.3); rain: THREE.Mesh; rainAmt = 0; flash = 0;
  private far: THREE.Mesh | null = null; private stuff: THREE.InstancedMesh[] = []; private water: THREE.Mesh[] = []; private waterMat: THREE.MeshStandardMaterial; private env: THREE.WebGLRenderTarget | null = null; private su; private wu = { uFoam: { value: 0 }, uDeep: { value: new THREE.Color(0x1c3f45) } }; private rainU = { uC: { value: new THREE.Vector3() }, uA: { value: 0.25 } };
  constructor() {
    this.su = { uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunC: { value: new THREE.Color() }, uCloudC: { value: new THREE.Color() }, uCloudD: { value: new THREE.Color() }, uCover: { value: 0.4 }, uGround: { value: new THREE.Color(0x4a4232) }, uSunVis: { value: 1 }, ...shared };
    const sm = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.su, vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; gl_Position.z = p.w * .99999; }`,
      fragmentShader: `varying vec3 vD; uniform vec3 uTop, uHor, uSunC, uCloudC, uCloudD, uSunDir, uGround; uniform float uCover, uTime, uNight, uSunVis; uniform sampler2D uNoise;
        void main(){ vec3 d = normalize(vD); float h = max(d.y, 0.); vec3 c = mix(uHor, uTop, pow(smoothstep(0., .75, h), .62)); float sd = max(0., dot(d, uSunDir));
          c += uSunC * (pow(sd, 6.)*.16 + pow(sd, 48.)*.35) * uSunVis * (1. - .6*h); float disc = smoothstep(.99955, .9998, sd);
          if(d.y > .005){ vec2 p = d.xz / (d.y + .16); float n = textureLod(uNoise, p*.11 + uTime*.0006, 0.).b*.55 + textureLod(uNoise, p*.29 - uTime*.0009 + .3, 0.).b*.3 + textureLod(uNoise, p*.9 + .7, 0.).b*.15; float n2 = textureLod(uNoise, (p + uSunDir.xz*.22)*.11 + uTime*.0006, 0.).b;
            float k = smoothstep(1.-uCover, 1.-uCover+.26, n) * smoothstep(.01, .16, d.y); vec3 cc = mix(uCloudC, uCloudD, smoothstep(.25, .85, n2*.6 + n*.5 - .1)); cc += uSunC * pow(sd, 10.)*.35*uSunVis; disc *= 1. - k; c = mix(c, cc, k*.93); }
          if(uNight > .3){ vec2 s = floor(d.xz/(d.y+.3)*150.); float q = fract(sin(dot(s, vec2(12.98,78.2)))*43758.5); c += step(.9965, q) * uNight * smoothstep(.1,.4,d.y) * (1.-uCover) * .8; }
          c += uSunC * disc * 14. * uSunVis; c = mix(c, uGround, smoothstep(0., -.06, d.y)); gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), sm); this.sky.frustumCulled = false; this.sky.renderOrder = 50;
    this.sun.castShadow = true; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = 2.2; this.group.add(this.sky, this.sun, this.sun.target, this.hemi);
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x24474a, roughness: 0.07, metalness: 0, transparent: true, opacity: 0.9, envMapIntensity: 1.15 });
    this.waterMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.wu, shared); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', 'vec3 transformed = position; vWP = (modelMatrix * vec4(position, 1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform sampler2D uNoise; uniform float uTime, uFoam; uniform vec3 uDeep;')
        .replace('#include <color_fragment>', `float wd = length(vViewPosition); vec2 wp = vWP.xz; vec4 w1 = texture2D(uNoise, wp*.021 + vec2(.01,.014)*uTime), w2 = texture2D(uNoise, wp.yx*.065 - vec2(.017,.011)*uTime), w3 = texture2D(uNoise, wp*.24 + vec2(.03,-.04)*uTime);
          if(uFoam > .5){ float sh = ${SHORE}; float off = vWP.z - sh; diffuseColor.rgb = mix(vec3(.16,.27,.23), uDeep, smoothstep(0., 38., off)); float wv = sin(off*.42 - uTime*.75 + w1.b*7.); float f = smoothstep(.74, 1., wv*.5+.5) * smoothstep(26., 2., off) * smoothstep(.38,.62,w2.b*.6+w3.r*.5); f = max(f, smoothstep(2.6, .2, off + w2.b*1.8 - .8 + sin(uTime*.6)*.7)*.85); f = max(f, smoothstep(.73,.8,w1.b*.5+w2.b*.55)*.35*smoothstep(160.,40.,wd)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8,.84,.84), clamp(f,0.,1.)); diffuseColor.a = smoothstep(-1.6, 3., off)*.96; }`)
        .replace('#include <normal_fragment_begin>', `float faceDirection = 1.; float wa = mix(.22, .02, smoothstep(10., 260., wd)) * mix(.25, 1., uFoam); vec3 wn = normalize(vec3((w2.b-.5 + (w3.r-.5)*.7)*wa*2.4, 1., (w1.b-.5 + (w3.g-.5)*.3)*wa*2.4)); vec3 normal = normalize((viewMatrix * vec4(wn, 0.)).xyz); vec3 nonPerturbedNormal = normal;`);
    };
    // rain: one instanced-by-index line field that wraps round the camera
    const N = 2600, r = rng(3), p = new Float32Array(N * 6), e = new Float32Array(N * 2); for (let i = 0; i < N; i++) { const x = r() * 24, y = r() * 14, z = r() * 24; p.set([x, y, z, x, y, z], i * 6); e[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aE', new THREE.BufferAttribute(e, 1));
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...this.rainU, uTime: shared.uTime }, vertexShader: `uniform vec3 uC; uniform float uTime; attribute float aE; varying float vA; void main(){ vec3 b = position; b.y -= uTime*13.; b.x += uTime*1.5; vec3 s = vec3(24.,14.,24.); b = uC + mod(b - uC + s*.5, s) - s*.5; b += vec3(-.05,.44,0.)*aE; vA = (1.-aE*.7)*smoothstep(12., 7., length(b.xz-uC.xz)); gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.); }`, fragmentShader: 'uniform float uA; varying float vA; void main(){ gl_FragColor = vec4(.78,.84,.9, uA*vA); }' })) as unknown as THREE.Mesh; this.rain.frustumCulled = false; this.rain.renderOrder = 60; this.rain.visible = false; this.group.add(this.rain);
  }
  /** Sun height by hour, for a long summer day: up at 5.3, down at 19.6. */
  private atmosphere(site: SiteDef) {
    const h = site.hour, W = site.weather, el = Math.sin((h - 5.3) / 14.3 * Math.PI) * 58, e = h < 3 || h > 22.3 ? -25 : Math.max(-25, el), az = lerp(-0.25, Math.PI + 0.25, clamp((h - 5) / 15)) + 0.55;
    const D = smooth(-7, 9, e), G = (1 - smooth(8, 27, e)) * smooth(-7, 1.5, e), N = 1 - smooth(-9, 2, e); this.night = Math.max(N, W === 'rain' || W === 'fog' ? smooth(10, 0, e) * 0.5 : 0);
    const ov = W === 'clear' ? 0 : W === 'cloudy' ? 0.6 : W === 'rain' ? 0.92 : 1, g2 = G * (1 - ov * 0.72);
    let top = mix(C(0x060a16), C(0x2f6cb3), D), hor = mix(C(0x141c2e), C(0xaecbe0), D); top = mix(top, C(0x4d6797), g2 * 0.75); hor = mix(hor, C(0xf3ad72), g2 * 0.85); const gT = W === 'rain' ? C(0x737d86) : W === 'fog' ? C(0xaab1b5) : C(0x8296a8), gH = W === 'rain' ? C(0x98a1a6) : W === 'fog' ? C(0xbcc1c2) : C(0xbcc8cf), br = lerp(0.045, 1, D) * (1 - 0.35 * G); top.lerp(gT.multiplyScalar(br), ov); hor.lerp(gH.multiplyScalar(br), ov * 0.95);
    const u = this.su; u.uTop.value.copy(top); u.uHor.value.copy(hor); u.uSunC.value.copy(mix(C(0xfff0d8), C(0xff8a3c), g2)).multiplyScalar(D); u.uCover.value = W === 'clear' ? 0.44 : W === 'cloudy' ? 0.72 : 1.05; u.uSunVis.value = (1 - ov) * smooth(-4, 2, e) + 0.02;
    u.uCloudC.value.copy(mix(mix(C(0x1a2030), C(0xffffff), D), C(0xffc79a), g2 * 0.8)).multiplyScalar(lerp(1, 0.72, ov) * lerp(0.35, 1, D)); u.uCloudD.value.copy(mix(mix(C(0x0c111c), C(0xa9b6c4), D), C(0xa8788a), g2 * 0.7)).multiplyScalar(lerp(1, 0.7, ov) * lerp(0.35, 1, D)); u.uGround.value.copy(hor).multiplyScalar(0.55).lerp(C(0x3c3527).multiplyScalar(D), 0.5);
    const el2 = Math.max(e, 5) * Math.PI / 180; if (N > 0.6) this.sunDir.set(-0.45, 0.75, 0.38).normalize(); else this.sunDir.set(Math.cos(az) * Math.cos(el2), Math.sin(el2), -Math.sin(az) * Math.cos(el2)).normalize();
    shared.uSunDir.value.copy(this.sunDir); this.sun.shadow.intensity = W === 'fog' ? 0.35 : W === 'rain' ? 0.5 : W === 'cloudy' ? 0.8 : 1; this.sun.color.copy(N > 0.6 ? C(0x8fb0ea) : mix(C(0xffefd9), C(0xff9a4e), g2)); this.sun.intensity = N > 0.6 ? 0.75 * (1 - ov * 0.45) : 3.7 * smooth(-8, 10, e) * (W === 'clear' ? 1 : W === 'cloudy' ? 0.5 : 0.24);
    this.hemi.color.copy(mix(top, hor, 0.45)).lerp(C(0xfff4e4).multiplyScalar(lerp(0.1, 1, D)), 0.42); this.hemi.groundColor.copy(C(0x6a5638)).multiplyScalar(lerp(0.15, 0.9, D)); this.hemi.intensity = 0.55; if (N > 0.5) this.hemi.color.lerp(C(0x3a5288), 0.55);
    this.fog.color.copy(hor).multiplyScalar(W === 'clear' ? 0.94 : 0.97); this.fog.density = W === 'clear' ? 0.0017 : W === 'cloudy' ? 0.0024 : W === 'rain' ? 0.0058 : 0.0155;
    this.exposure = lerp(1.02, 1.55, N) * (W === 'clear' ? 1 : 1.16); shared.uNight.value = smooth(0.02, 0.6, this.night) * 1; this.rainAmt = W === 'rain' ? 1 : 0; shared.uWet.value = clamp(site.wetness * (W === 'rain' ? 1.15 : 1) + (W === 'rain' ? 0.15 : 0)); this.rain.visible = W === 'rain'; this.rainU.uA.value = lerp(0.3, 0.16, N);
  }
  /** Ground height outside the site. d = distance past the edge. */
  private farH(b: SiteDef['biome'], x: number, z: number, d: number, roads: THREE.Vector4[]): number {
    let h = 0; const n = fbm(x * 0.006 + 3, z * 0.006 + 8, 3) - 0.5, n2 = noise2(x * 0.02 + 40, z * 0.02) - 0.5;
    if (b === 'village') h = n * Math.min(d, 420) * 0.34 + n2 * Math.min(4, d * 0.05) + smooth(150, 520, d) * 26; else if (b === 'farm') h = n * Math.min(d, 400) * 0.22 + n2 * Math.min(3, d * 0.04) + smooth(260, 600, d) * 20; else if (b === 'suburb') h = n * Math.min(d, 400) * 0.1 + smooth(220, 600, d) * 24 * (0.5 + n); else if (b === 'highway') h = n2 * Math.min(3, d * 0.05) + n * Math.min(d, 500) * 0.22 + smooth(240, 600, d) * 22;
    else if (b === 'quarry') { const a = Math.atan2(z, x), open = smooth(0.5, 0.95, Math.cos(a + 1.2)), w = d + (noise2(x * 0.05, z * 0.05) - 0.5) * 3, st = (o: number) => smooth(o, o + 3.2, w); h = (st(9) * 7.5 + st(25) * 8 + st(44) * 8.5 + st(66) * 6) * (1 - open * 0.92) * (1 + n * 0.5) + n2 * 1.6 * smooth(3, 10, d) + n * Math.min(d, 400) * 0.2; }
    else { const sh = shore(x), land = smooth(8, 70, d) * (z < 0 ? 1 : smooth(60, -10, z - 20)); h = land * (9 + n * 34 + noise2(x * 0.03, z * 0.03) * 5) * smooth(50, -40, z); if (z > sh - 16) h = Math.min(h, lerp(h, -1.25 - (z - sh) * 0.09, smooth(-16, 0, z - sh))); h += n2 * 0.8 * smooth(0, 10, d) * (z < sh ? 1 : 0.2); }
    let k = 1; for (const r of roads) { const ac = Math.abs((r.x < 1.5 ? z : x) - r.y), along = r.x < 1.5 ? Math.abs(x) > 39 : Math.abs(z) > 39; if (along) k = Math.min(k, lerp(smooth(r.z + 1, r.z + 24, ac), 1, smooth(260, 420, d) * 0.6)); } return h * k;
  }
  private grid = { rows: [0], S: 1, pos: [0] };
  /** Height of the drawn far mesh, so scenery sits on the triangles and not on the ideal curve. */
  private meshH(x: number, z: number, H: number): number {
    const { rows, S, pos } = this.grid, R = Math.max(Math.abs(x), Math.abs(z)), d = R - H; let r = 1; while (r + 2 < rows.length && rows[r + 1] < d) r++; const f = clamp((d - rows[r]) / (rows[r + 1] - rows[r])), [s, t] = Math.abs(z) >= Math.abs(x) ? (z < 0 ? [0, x / R] : [2, -x / R]) : x > 0 ? [1, z / R] : [3, -z / R], a = (t + 1) / 2 * S + s * S, i = Math.floor(a) % (S * 4), j = (i + 1) % (S * 4), u = a - Math.floor(a), y = (rr: number) => lerp(pos[(rr * S * 4 + i) * 3 + 1], pos[(rr * S * 4 + j) * 3 + 1], u); return lerp(y(r), y(r + 1), f);
  }
  private build(site: SiteDef, ground: Ground, dense: number) {
    const H = ground.half, S = dense >= 1 ? 80 : 40, rows = site.biome === 'quarry' ? [-1, 0, 0.6, 2, 4, 6.5, 8, 9.3, 10.6, 12, 14.5, 18, 22, 24.5, 26, 27.5, 29.5, 34, 40, 43.5, 45, 46.5, 49, 55, 62, 65.5, 67, 69, 76, 90, 110, 140, 185, 250, 350, 480, 640] : [-1, 0, 0.6, 1.6, 3.2, 5.5, 8.5, 12, 16, 21, 27, 34, 43, 54, 68, 86, 110, 140, 180, 230, 300, 390, 500, 640], b = site.biome, pos: number[] = [], colr: number[] = [], ix: number[] = [], per = S * 4; const ga = C(GRASS[b].a), gb = C(GRASS[b].b), dirt = C(0x6d5436), sand = C(0xcbb07c), rock = C(0x8d877b), grav = C(0x8f897c), c = new THREE.Color();
    rows.forEach((d0) => { const d = Math.max(0, d0); for (let i = 0; i < per; i++) { const s = Math.floor(i / S), t = (i % S) / S * 2 - 1, R = H + d, [x, z] = s === 0 ? [t * R, -R] : s === 1 ? [R, t * R] : s === 2 ? [-t * R, R] : [-R, -t * R]; const e = ground.heightAt(x, z), k = smooth(0, 14, d), y = d0 < 0 ? e - 0.6 : lerp(e, this.farH(b, x, z, d, ground.roads), k); pos.push(x, y, z); } });
    for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i < per; i++) { const a = r * per + i, q = r * per + (i + 1) % per, e = a + per, f = q + per; ix.push(a, q, e, q, f, e); }
    this.grid = { rows, S, pos }; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); const nr = g.attributes.normal;
    if (nr.getY(per * 4) < 0) { for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } g.setIndex(ix); g.computeVertexNormals(); }
    for (let i = 0; i < pos.length / 3; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], ny = g.attributes.normal.getY(i), n = fbm(x * 0.02, z * 0.02, 3); c.copy(ga).lerp(gb, n); if (b === 'quarry') { c.copy(grav).lerp(rock, n).multiplyScalar(0.8 + 0.3 * n); if (ny > 0.9 && y > 20) c.lerp(ga, 0.8); } else if (b === 'coast') { c.lerp(sand, smooth(3.5, 0.8, y) * 0.95); c.lerp(rock, smooth(0.86, 0.7, ny)); } else c.lerp(dirt, smooth(0.8, 0.6, ny)); colr.push(c.r, c.g, c.b); }
    for (let i = 0; i < per; i++) g.attributes.normal.setXYZ(i, 0, 1, 0), g.attributes.normal.setXYZ(i + per, 0, 1, 0); g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); this.far = new THREE.Mesh(g, ground.farMat); this.far.receiveShadow = false; this.far.matrixAutoUpdate = false; this.group.add(this.far);
  }
  private place(geo: THREE.BufferGeometry, mat: THREE.Material, at: { x: number; z: number; y: number; yaw: number; s: number; tint?: number; v?: number }[], ) {
    if (!at.length) return; const m = new THREE.InstancedMesh(geo, mat, at.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color(); at.forEach((a, i) => { m.setMatrixAt(i, M.compose(new THREE.Vector3(a.x, a.y, a.z), q.setFromAxisAngle(Y, a.yaw), new THREE.Vector3(a.s, a.s, a.s))); if (a.tint !== undefined) c.set(a.tint); else c.setRGB(0.5 * (a.v ?? 1), 0.5 * (a.v ?? 1), 0.48 * (a.v ?? 1)); m.setColorAt(i, c); }); m.receiveShadow = false; m.matrixAutoUpdate = false; this.group.add(m); this.stuff.push(m);
  }
  load(site: SiteDef, ground: Ground, props: Props, fol: Foliage, dense: number) {
    if (this.far) { this.group.remove(this.far); this.far.geometry.dispose(); } for (const m of this.stuff) { this.group.remove(m); m.dispose(); } for (const w of this.water) { this.group.remove(w); w.geometry.dispose(); } this.stuff = []; this.water = [];
    this.atmosphere(site); this.build(site, ground, dense); const r = rng(site.seed * 31 + 5), b = site.biome, H = ground.half, roads = ground.roads; const hy = (x: number, z: number) => this.meshH(x, z, H) - 0.08;
    const offRoad = (x: number, z: number, m: number) => roads.every((q) => Math.abs((q.x < 1.5 ? z : x) - q.y) > q.z + m), sea = (x: number, z: number) => b === 'coast' && z > shore(x) - 12;
    const ring = (n: number, d0: number, d1: number, m: number, pw = 1.5) => { const o: { x: number; z: number; y: number; yaw: number; s: number; v: number }[] = []; for (let i = 0; i < n * 6 && o.length < n; i++) { const R = H + lerp(d0, d1, Math.pow(r(), pw)), a = r() * 6.283, t = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))), x = Math.cos(a) * t * R, z = Math.sin(a) * t * R; if (!offRoad(x, z, m) || sea(x, z)) continue; const y = hy(x, z); o.push({ x, z, y, yaw: r() * 6.283, s: 0.8 + r() * 0.5, v: 0.8 + r() * 0.45 }); } return o; };
    const T = (k: Parameters<Foliage['tree']>[0], at: ReturnType<typeof ring>) => { const t = fol.tree(k, false); this.place(t.geometry, t.material, at); }; const D = dense;
    const G = (k: string, at: { x: number; z: number; yaw: number; s?: number; tint?: number }[], noY = false) => { const key = 'sc_' + k; let g = geoCache.get(key); if (!g) geoCache.set(key, (g = SCENERY[k]().build())); this.place(g, props.surf.mat, at.map((a) => ({ s: 1, tint: 0xffffff, ...a, y: noY ? 0 : hy(a.x, a.z) }))); };
    const walls = [0xe6dcc4, 0xd8c7a8, 0xeee9dd, 0xc7b79d, 0xd9cfc0], pick = (a: number[]) => a[(r() * a.length) | 0]; const near = ring((34 * D) | 0, 4, 40, 4, 1), far = ring((120 * D) | 0, 30, 330, 6, 1.4);
    /** Houses along a road strip or a made-up street. */
    const street = (n: number, off: number, gap: number, skip: number) => { const A: { x: number; z: number; yaw: number; tint: number }[] = [], B: typeof A = [], R = roads[0]; for (let i = 0; i < n; i++) for (const sd of [1, -1]) { const al = (i - n / 2 + 0.5) * gap + (r() - 0.5) * 4, ac = (R ? R.y : 0) + sd * (R ? R.z + off : H + 14 + off), ax = R ? R.x < 1.5 : true, x = ax ? al : ac, z = ax ? ac : al; if (Math.max(Math.abs(x), Math.abs(z)) < H + 9 || r() < skip || sea(x, z)) continue; (r() < 0.5 ? A : B).push({ x, z, yaw: (ax ? (sd > 0 ? Math.PI : 0) : (sd > 0 ? -Math.PI / 2 : Math.PI / 2)) + (r() - 0.5) * 0.08, tint: pick(walls) }); } G('houseA', A); G('houseB', B); };
    if (b === 'village') {
      T('broad', near.concat(far)); T('poplar', ring((16 * D) | 0, 50, 260, 6)); street(14, 9, 19, 0.35); const c = { x: -64, z: -78, yaw: 0.3 }; G('church', [c]); G('fenceRun', this.line(r, H + 2.2, 2.5, 46, offRoad));
      T('hedge', this.hedges(r, H, hy, offRoad, (70 * D) | 0, 74));
    } else if (b === 'farm') {
      T('broad', ring((16 * D) | 0, 5, 40, 4, 1).concat(ring((90 * D) | 0, 40, 380, 6, 1.2))); T('poplar', ring((14 * D) | 0, 60, 280, 6)); G('barn', [{ x: 66, z: 58, yaw: 0.4, tint: 0x8c3a2c }, { x: 92, z: 40, yaw: 1.9, tint: 0x6d7468 }, { x: -130, z: -70, yaw: 1, tint: 0x8c3a2c }]); G('silo', [{ x: 78, z: 72, yaw: 0 }, { x: 84, z: 72, yaw: 0 }]); G('houseA', [{ x: 62, z: 86, yaw: 3.5, tint: walls[0] }, { x: -90, z: 120, yaw: 2, tint: walls[2] }]); G('bale', ring((26 * D) | 0, 16, 120, 8).map((a) => ({ ...a, tint: 0xffffff, s: 1 }))); T('hedge', this.hedges(r, H, hy, offRoad, (110 * D) | 0, 74));
      G('pylon', [-3, -2, -1, 0, 1, 2, 3].map((i) => ({ x: i * 95, z: -150 - i * 12, yaw: 0.13 })));
    } else if (b === 'suburb') {
      street(18, 9, 15, 0.08); T('broad', near.concat(ring((70 * D) | 0, 30, 260, 8))); const A: { x: number; z: number; yaw: number; tint: number }[] = [], B: typeof A = []; for (let i = -8; i <= 8; i++) for (const z of [-62, -94, 78, 112]) if (r() > 0.1) (r() < 0.5 ? A : B).push({ x: i * 16 + (r() - 0.5) * 3, z: z + (r() - 0.5) * 2, yaw: z < 0 ? 0 : Math.PI, tint: pick(walls) }); G('houseA', A); G('houseB', B); T('hedge', ring((60 * D) | 0, 5, 60, 5).map((a) => ({ ...a, yaw: Math.round(a.yaw) * 1.5708 }))); G('car', ring(10, 8, 70, 1).map((a) => ({ x: a.x, z: a.z, yaw: a.yaw, tint: pick([0x7f9aa8, 0xa8413a, 0xd8d6cf, 0x46604a]) })));
    } else if (b === 'quarry') {
      G('crusher', [{ x: 62, z: -46, yaw: -0.7 }]); G('rock', ring((90 * D) | 0, 3, 70, 3, 1).map((a) => ({ ...a, tint: 0xffffff, s: 0.3 + r() * r() * 1.9 }))); T('pine', ring((70 * D) | 0, 78, 330, 6, 1.3)); T('bush', ring((40 * D) | 0, 6, 80, 4, 1));
    } else if (b === 'highway') {
      T('broad', ring((70 * D) | 0, 14, 300, 16, 1.3)); T('pine', ring((40 * D) | 0, 30, 300, 16, 1.3)); T('bush', ring((36 * D) | 0, 4, 60, 9, 1)); const R = roads[0], A: { x: number; z: number; yaw: number }[] = [], L: typeof A = [], K: { x: number; z: number; yaw: number; tint: number }[] = [], at = (al: number, ac: number, yaw: number) => R.x < 1.5 ? { x: al, z: ac, yaw } : { x: ac, z: al, yaw: yaw + Math.PI / 2 };
      if (R) { for (const sg of [1, -1]) { for (let i = 0; i < 40; i++) for (const e of [1, -1]) A.push(at(e * (H + 4 + i * 4), R.y + sg * (R.z + 1.1), sg > 0 ? Math.PI : 0)); for (let i = 0; i < 7; i++) for (const e of [1, -1]) L.push(at(e * (H + 10 + i * 30), R.y + sg * (R.z + 2), sg > 0 ? Math.PI : 0)); } for (let i = 0; i < 12; i++) { const e = r() < 0.5 ? 1 : -1, sg = r() < 0.5 ? 1 : -1; K.push({ ...at(e * (H + 12 + r() * 190), R.y + sg * R.z * 0.5, (sg > 0 ? -1.5708 : 1.5708)), tint: pick([0x7f9aa8, 0xa8413a, 0xd8d6cf, 0x2e3a4a]) }); } G('rail', A); G('lampPost', L); G('car', K); G('gantry', [at(H + 46, R.y, Math.PI / 2), at(-H - 90, R.y, Math.PI / 2)]); }
      G('pylon', [-3, -2, -1, 0, 1, 2, 3].map((i) => ({ x: -120 - i * 9, z: i * 95, yaw: 1.5 }))); G('houseB', ring(8, 90, 260, 20).map((a) => ({ x: a.x, z: a.z, yaw: a.yaw, tint: pick(walls) })));
    } else {
      T('pine', ring((60 * D) | 0, 12, 220, 6, 1.2)); T('bush', ring((70 * D) | 0, 3, 90, 4, 1)); G('lighthouse', [{ x: 128, z: 44, yaw: 0 }]); G('rock', ring((40 * D) | 0, 6, 90, 4, 1).map((a) => ({ ...a, tint: 0xffffff, s: 0.3 + r() * 1.2 })).concat(Array.from({ length: 16 }, (_, i) => ({ x: 112 + (i % 6) * 6 + r() * 4, z: 42 + (i % 4) * 6 + r() * 4, yaw: r() * 6, s: 1 + r() * 2, tint: 0xffffff, y: 0, v: 1 })))); street(10, 10, 20, 0.45); const B2 = Array.from({ length: 5 }, (_, i) => ({ x: -90 + i * 46 + r() * 18, z: 86 + r() * 70, yaw: r() * 6.28, tint: pick([0x2f6ea5, 0xd8d6cf, 0xa8413a]), y: -1.9, s: 1 })); { let g = geoCache.get('sc_boat'); if (!g) geoCache.set('sc_boat', (g = SCENERY.boat().build())); this.place(g, props.surf.mat, B2); }
      const sea_ = new THREE.Mesh(new THREE.PlaneGeometry(1800, 900, 1, 1).rotateX(-Math.PI / 2), this.waterMat); sea_.position.set(0, -1.15, 450 + 44); this.water.push(sea_); this.group.add(sea_);
    }
    this.wu.uFoam.value = b === 'coast' ? 1 : 0;
    for (const f of site.ground) if (f.type === 'hole' && f.shape.type === 'circle' && site.wetness >= 0.6) { const s = f.shape, m = b === 'coast' ? this.pond : this.waterMat, w = new THREE.Mesh(new THREE.CircleGeometry(s.r * 1.02 + (f.soft ?? 0) * 0.4, 40).rotateX(-Math.PI / 2), m); w.position.set(s.x, ground.heightAt(s.x, s.z) + f.depth * 0.55, s.z); this.water.push(w); this.group.add(w); }
  }
  /** Still water for hollows on sites that also have a sea. */
  private pond = new THREE.MeshStandardMaterial({ color: 0x3a3f33, roughness: 0.08, transparent: true, opacity: 0.86, envMapIntensity: 1.1 });
  private line(r: () => number, R: number, step: number, n: number, ok: (x: number, z: number, m: number) => boolean) { const o: { x: number; z: number; yaw: number }[] = []; for (let s = 0; s < 4; s++) for (let i = 0; i < n; i++) { const t = -R + (i + 0.5) * step; if (t > R) break; const x = s === 0 ? t : s === 1 ? t : s === 2 ? R : -R, z = s === 0 ? R : s === 1 ? -R : t; if (ok(x, z, 0.8)) o.push({ x, z, yaw: s < 2 ? 0 : Math.PI / 2 }); } void r; return o; }
  /** Hedges on the field boundaries the ground shader draws. */
  private hedges(r: () => number, H: number, hy: (x: number, z: number) => number, ok: (x: number, z: number, m: number) => boolean, n: number, span: number) {
    const o: { x: number; z: number; y: number; yaw: number; s: number; v: number }[] = []; for (let t = 0; t < n * 8 && o.length < n; t++) { const ax = r() < 0.5, a = Math.round((r() - 0.5) * 8), q = (r() - 0.5) * 8, qx = ax ? a : q, qz = ax ? q : a, px = qx * span, pz = qz * 52; /* inverse of the shader's rotation */ const det = 0.94 * 0.94 + 0.34 * 0.34, x = (px * 0.94 - pz * 0.34) / det, z = (px * 0.34 + pz * 0.94) / det, d = Math.max(Math.abs(x), Math.abs(z)) - H; if (d < 30 || d > 260 || !ok(x, z, 5)) continue; const dir = ax ? Math.atan2(-0.94, -0.34) : Math.atan2(-0.34, 0.94); o.push({ x, z, y: hy(x, z) - 0.05, yaw: dir, s: 1.25 + r() * 0.5, v: 0.8 + r() * 0.3 }); } return o;
  }
  /** Reflections and ambient light come from the sky itself. */
  private pm: THREE.PMREMGenerator | null = null;
  bakeEnv(renderer: THREE.WebGLRenderer, size = 256): THREE.Texture {
    const P = this.pm ??= new THREE.PMREMGenerator(renderer), sc = new THREE.Scene(), m = this.sky.clone(); const u = this.su.uSunVis.value; this.su.uSunVis.value = u * 0.25; sc.add(m); this.env?.dispose(); this.env = P.fromScene(sc, 0.02, 0.1, 100, { size }); this.su.uSunVis.value = u; return this.env.texture;
  }
  lostContext() { this.pm = null; this.env = null; }
  update(cam: THREE.Vector3, focus: THREE.Vector3, range: number, res: number) {
    this.rainU.uC.value.copy(cam); const s = this.sun, t = s.target.position, tx = range * 2 / res; // snap the shadow box to texels so edges do not crawl
    const f = this.sunDir; sA.crossVectors(Math.abs(f.y) > 0.95 ? sX : sY, f).normalize(); sB.crossVectors(f, sA); const a = Math.round(focus.dot(sA) / tx) * tx, b = Math.round(focus.dot(sB) / tx) * tx, c = focus.dot(f); t.set(0, 0, 0).addScaledVector(sA, a).addScaledVector(sB, b).addScaledVector(f, c); s.position.copy(t).addScaledVector(f, 45);
  }
}
const sA = new THREE.Vector3(), sB = new THREE.Vector3(), sX = new THREE.Vector3(1, 0, 0), sY = new THREE.Vector3(0, 1, 0);
const geoCache = new Map<string, THREE.BufferGeometry>();
const shore = (x: number) => 56 + Math.sin(x * 0.03) * 5 + Math.sin(x * 0.011 + 1) * 7;
const SHORE = '(56. + sin(vWP.x*.03)*5. + sin(vWP.x*.011+1.)*7.)';
