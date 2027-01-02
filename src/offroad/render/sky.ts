/** Sky, sun, moon, weather and the light that comes from them. Everything follows from an hour of the day and a kind of weather, and can change while driving. */
import * as THREE from 'three';
import type { Region } from '../contracts';
import { clamp, lerp, rng, smooth } from '../../render/geo';
import { shared } from '../../render/materials';

const C = (h: number) => new THREE.Color(h), mix = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, t);
/** Colours the water shader needs to mirror the sky without a reflection map. */
export const skyU = { uTop: { value: C(0x2f6cb3) }, uHor: { value: C(0xaecbe0) }, uSunC: { value: C(0xffffff) }, uSunVis: { value: 1 }, uFogC: { value: C(0xffffff) }, uFogD: { value: 0.002 } };

export class Sky {
  group = new THREE.Group(); sun = new THREE.DirectionalLight(0xffffff, 3); hemi = new THREE.HemisphereLight(0xffffff, 0x554433, 0.6); fog = new THREE.FogExp2(0xffffff, 0.002);
  sunDir = new THREE.Vector3(0.4, 0.8, 0.3); night = 0; /** light from the whole sky, for surfaces that do not read the reflection map */ amb = new THREE.Color(); exposure = 1; raining = false; private sky: THREE.Mesh; private rain: THREE.LineSegments; private env: THREE.WebGLRenderTarget | null = null; private pm: THREE.PMREMGenerator | null = null;
  private u = { uTop: skyU.uTop, uHor: skyU.uHor, uSunC: skyU.uSunC, uSunVis: skyU.uSunVis, uCloudC: { value: C(0) }, uCloudD: { value: C(0) }, uCover: { value: 0.4 }, uGround: { value: C(0x4a4232) }, uHaze: { value: 0 }, uFogC: skyU.uFogC, ...shared }; private rainU = { uC: { value: new THREE.Vector3() }, uA: { value: 0.25 } };
  constructor() {
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.u,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; gl_Position.z = p.w * .99999; }',
      fragmentShader: `varying vec3 vD; uniform vec3 uTop, uHor, uSunC, uCloudC, uCloudD, uSunDir, uGround, uFogC; uniform float uHaze, uCover, uTime, uNight, uSunVis; uniform sampler2D uNoise;
        void main(){ vec3 d = normalize(vD); float h = max(d.y, 0.); vec3 c = mix(uHor, uTop, pow(smoothstep(0., .75, h), .62)); float sd = max(0., dot(d, uSunDir));
          c += uSunC * (pow(sd, 6.)*.16 + pow(sd, 48.)*.35) * uSunVis * (1. - .6*h); float disc = smoothstep(.99955, .9998, sd);
          if(d.y > .005){ vec2 p = d.xz / (d.y + .16); float n = textureLod(uNoise, p*.11 + uTime*.0006, 0.).b*.55 + textureLod(uNoise, p*.29 - uTime*.0009 + .3, 0.).b*.3 + textureLod(uNoise, p*.9 + .7, 0.).b*.15, n2 = textureLod(uNoise, (p + uSunDir.xz*.22)*.11 + uTime*.0006, 0.).b;
            float k = smoothstep(1.-uCover, 1.-uCover+.26, n) * smoothstep(.01, .16, d.y); vec3 cc = mix(uCloudC, uCloudD, smoothstep(.25, .85, n2*.6 + n*.5 - .1)); cc += uSunC * pow(sd, 10.)*.35*uSunVis; disc *= 1. - k; c = mix(c, cc, k*.93); }
          if(uNight > .3){ vec2 s = floor(d.xz/(d.y+.3)*150.); float q = fract(sin(dot(s, vec2(12.98,78.2)))*43758.5); c += step(.9965, q) * uNight * smoothstep(.1,.4,d.y) * (1.-uCover) * .8; }
          c += uSunC * disc * 14. * uSunVis; c = mix(c, uFogC, uHaze*smoothstep(.55, .04, d.y)); c = mix(c, uGround, smoothstep(0., -.06, d.y)*(1.-uHaze)); gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` })); this.sky.frustumCulled = false; this.sky.renderOrder = 50;
    this.sun.castShadow = true; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.035; this.sun.shadow.radius = 2.2;
    const N = 2200, r = rng(3), p = new Float32Array(N * 6), e = new Float32Array(N * 2); for (let i = 0; i < N; i++) { const x = r() * 24, y = r() * 14, z = r() * 24; p.set([x, y, z, x, y, z], i * 6); e[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aE', new THREE.BufferAttribute(e, 1));
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...this.rainU, uTime: shared.uTime }, vertexShader: 'uniform vec3 uC; uniform float uTime; attribute float aE; varying float vA; void main(){ vec3 b = position; b.y -= uTime*13.; b.x += uTime*1.5; vec3 s = vec3(24.,14.,24.); b = uC + mod(b - uC + s*.5, s) - s*.5; b += vec3(-.05,.44,0.)*aE; vA = (1.-aE*.7)*smoothstep(12., 7., length(b.xz-uC.xz))*smoothstep(.8,2.5,distance(b,uC)); gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.); }', fragmentShader: 'uniform float uA; varying float vA; void main(){ gl_FragColor = vec4(.78,.84,.9, uA*vA); }' })); this.rain.frustumCulled = false; this.rain.renderOrder = 60; this.rain.visible = false;
    this.group.add(this.sky, this.sun, this.sun.target, this.hemi, this.rain);
  }
  /** Sun up at 5.3, down at 19.6. */
  set(h: number, W: Region['weather'], envLight: boolean) {
    h = ((h % 24) + 24) % 24; const el = Math.sin((h - 5.3) / 14.3 * Math.PI) * 52, e = h < 3 || h > 22.3 ? -25 : Math.max(-25, el), az = lerp(-0.25, Math.PI + 0.25, clamp((h - 5) / 15)) + 0.55;
    const D = smooth(-7, 9, e), G = (1 - smooth(8, 27, e)) * smooth(-7, 1.5, e), N = 1 - smooth(-9, 2, e); this.night = Math.max(N, W === 'rain' || W === 'fog' ? smooth(10, 0, e) * 0.5 : 0);
    const ov = W === 'clear' ? 0 : W === 'cloudy' ? 0.6 : W === 'rain' ? 0.92 : 1, g2 = G * (1 - ov * 0.72), br = lerp(0.045, 1, D) * (1 - 0.35 * G);
    let top = mix(C(0x060a16), C(0x2c66ad), D), hor = mix(C(0x141c2e), C(0xa9c6dc), D); top = mix(top, C(0x4d6797), g2 * 0.75); hor = mix(hor, C(0xf3ad72), g2 * 0.85);
    top.lerp((W === 'rain' ? C(0x6c767f) : W === 'fog' ? C(0xa3abb0) : C(0x8296a8)).multiplyScalar(br), ov); hor.lerp((W === 'rain' ? C(0x8d979d) : W === 'fog' ? C(0xb5bbbd) : C(0xb9c5cc)).multiplyScalar(br), ov * 0.95);
    const u = this.u; u.uTop.value.copy(top); u.uHor.value.copy(hor); u.uSunC.value.copy(mix(C(0xfff0d8), C(0xff8a3c), g2)).multiplyScalar(D); u.uCover.value = W === 'clear' ? 0.45 : W === 'cloudy' ? 0.74 : 1.05; u.uSunVis.value = (1 - ov) * smooth(-4, 2, e) + 0.02;
    u.uCloudC.value.copy(mix(mix(C(0x1a2030), C(0xffffff), D), C(0xffc79a), g2 * 0.8)).multiplyScalar(lerp(1, 0.72, ov) * lerp(0.35, 1, D)); u.uCloudD.value.copy(mix(mix(C(0x0c111c), C(0xa9b6c4), D), C(0xa8788a), g2 * 0.7)).multiplyScalar(lerp(1, 0.7, ov) * lerp(0.35, 1, D)); u.uGround.value.copy(hor).multiplyScalar(0.5).lerp(C(0x2c3524).multiplyScalar(D), 0.5);
    const el2 = Math.max(e, 5) * Math.PI / 180; if (N > 0.6) this.sunDir.set(-0.45, 0.75, 0.38).normalize(); else this.sunDir.set(Math.cos(az) * Math.cos(el2), Math.sin(el2), -Math.sin(az) * Math.cos(el2)).normalize(); shared.uSunDir.value.copy(this.sunDir);
    this.sun.shadow.intensity = W === 'fog' ? 0.35 : W === 'rain' ? 0.5 : W === 'cloudy' ? 0.8 : 1; this.sun.color.copy(N > 0.6 ? C(0x8fb0ea) : mix(C(0xffefd9), C(0xff9a4e), g2)); this.sun.intensity = N > 0.6 ? 1.15 * (1 - ov * 0.45) : 3.7 * smooth(-8, 10, e) * (W === 'clear' ? 1 : W === 'cloudy' ? 0.5 : 0.24);
    this.hemi.color.copy(mix(top, hor, 0.45)).lerp(C(0xfff4e4).multiplyScalar(lerp(0.1, 1, D)), 0.42); this.hemi.groundColor.copy(C(0x5c5a3c)).multiplyScalar(lerp(0.15, 0.9, D)); this.hemi.intensity = envLight ? 0.5 : 1.35; if (N > 0.5) this.hemi.color.lerp(C(0x4a66a6), 0.6);
    this.amb.copy(mix(top, hor, 0.55)).lerp(C(0xfff4e4).multiplyScalar(lerp(0.1, 1, D)), 0.25).multiplyScalar(envLight ? 1.25 : 0.35); if (N > 0.5) this.amb.lerp(C(0x31456e), 0.55);
    this.fog.color.copy(hor).multiplyScalar(W === 'clear' ? 0.9 : 0.97); this.fog.density = W === 'clear' ? 0.00135 + 0.0012 * G : W === 'cloudy' ? 0.0021 : W === 'rain' ? 0.0062 : 0.0165; skyU.uFogC.value.copy(this.fog.color); skyU.uFogD.value = this.fog.density;
    this.exposure = lerp(1.02, 1.6, N) * (W === 'clear' ? 1 + 0.25 * G : 1.16); shared.uNight.value = smooth(0.02, 0.6, this.night); shared.uWet.value = W === 'rain' ? 0.85 : W === 'fog' ? 0.4 : W === 'cloudy' ? 0.2 : 0.08; this.raining = this.rain.visible = W === 'rain'; u.uHaze.value = W === 'fog' ? 1 : W === 'rain' ? 0.75 : 0.15; this.rainU.uA.value = lerp(0.3, 0.16, N);
  }
  bakeEnv(R: THREE.WebGLRenderer, size: number): THREE.Texture { const P = this.pm ??= new THREE.PMREMGenerator(R), sc = new THREE.Scene(), v = this.u.uSunVis.value, old = this.env; this.u.uSunVis.value = v * 0.25; sc.add(this.sky.clone()); this.env = P.fromScene(sc, 0.02, 0.1, 100, { size }); this.u.uSunVis.value = v; old?.dispose(); return this.env.texture; }
  lost() { this.pm = null; this.env = null; }
  /** Shadow box round the truck, snapped to its own texels so edges do not crawl. */
  update(cam: THREE.Vector3, focus: THREE.Vector3, range: number, res: number) {
    this.rainU.uC.value.copy(cam); const s = this.sun, t = s.target.position, tx = range * 2 / res, f = this.sunDir; sA.crossVectors(Math.abs(f.y) > 0.95 ? sX : sY, f).normalize(); sB.crossVectors(f, sA);
    t.set(0, 0, 0).addScaledVector(sA, Math.round(focus.dot(sA) / tx) * tx).addScaledVector(sB, Math.round(focus.dot(sB) / tx) * tx).addScaledVector(f, focus.dot(f)); s.position.copy(t).addScaledVector(f, 45);
  }
}
const sA = new THREE.Vector3(), sB = new THREE.Vector3(), sX = new THREE.Vector3(1, 0, 0), sY = new THREE.Vector3(0, 1, 0);
