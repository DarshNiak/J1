/** River and standing water. Depth is read from the live ground per pixel, so gravel bars, ruts and banks show through; the sky is mirrored from its own colours. */
import * as THREE from 'three';
import type { Region } from '../contracts';
import { shared } from '../../render/materials';
import { LAND_GLSL, type Land } from './land';
import { skyU } from './sky';

export class River {
  mesh: THREE.Mesh | null = null; u = { uW: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uMove: { value: new THREE.Vector2() }, uLight: { value: new THREE.Color() }, uSunL: { value: new THREE.Color() }, uRain: { value: 0 } }; private mat: THREE.ShaderMaterial;
  constructor(private land: Land) {
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { ...land.u, ...this.u, ...skyU, uTime: shared.uTime, uSunDir: shared.uSunDir, uNight: shared.uNight }, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      vertexShader: 'attribute vec2 aF; varying vec3 vP; varying vec2 vF; void main(){ vP = position; vF = aF; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: LAND_GLSL + /* glsl */`varying vec3 vP; varying vec2 vF; uniform sampler2D tDet, tDetN; uniform vec4 uW[6]; uniform vec2 uMove; uniform vec3 uTop, uHor, uSunC, uFogC, uSunDir, uLight, uSunL; uniform float uFogD, uTime, uRain, uSunVis, uNight;
        vec2 nrm(vec2 p){ return texture2D(tDetN, p).xy*2.-1.; }
        void main(){ float d = vP.y - hGround(vP.xz); if(d < .0) discard; vec3 V = cameraPosition - vP; float dist = length(V); V /= dist; float sp = length(vF); vec2 dir = sp > .01 ? vF/sp : vec2(.7); 
          float shallow = smoothstep(.75, .12, d), t0 = fract(uTime*.35), t1 = fract(t0+.5), k = abs(t0*2.-1.); vec2 a = vP.xz*.16, b = vP.xz*.47, f = vF*.35;
          vec2 n = mix(nrm(a - f*t0*.9) + nrm(b - f*t0*1.9 + .3)*.9, nrm(a - f*t1*.9 + .5) + nrm(b - f*t1*1.9 + .8)*.9, k); float amp = (.045 + .10*smoothstep(.2,1.8,sp) + .07*shallow*smoothstep(.1,.8,sp)) * mix(1., .25, smoothstep(15., 120., dist));
          float foam = 0.; vec2 al2 = vec2(dot(vP.xz, dir), dot(vP.xz, vec2(-dir.y, dir.x))); vec2 fs = vec2(.10, .42); // streaks drawn out along the current
          float st = mix(texture2D(tDet, (al2 - vec2(sp*t0*2.8,0.))*fs).b*.62 + texture2D(tDet, (al2 - vec2(sp*t0*2.8,0.))*fs*3.1).r*.42, texture2D(tDet, (al2 - vec2(sp*t1*2.8,0.))*fs + .4).b*.62 + texture2D(tDet, (al2 - vec2(sp*t1*2.8,0.))*fs*3.1 + .4).r*.42, k), sr = texture2D(tDet, vP.xz*.5 + uTime*.02).b*.6 + texture2D(tDet, vP.xz*1.7 - uTime*.03).r*.5;
          foam += smoothstep(.62, .92, st + shallow*.22)*smoothstep(.45,1.1,sp)*(.15+.85*shallow)*.65; foam += smoothstep(.07,.01,d)*smoothstep(.45,.75,sr)*.4;
          vec2 rel = uMove - vF; float rs = length(rel); vec2 rd = rs > .05 ? rel/rs : vec2(0.); // water piles up against whatever moves through it
          for(int i=0;i<6;i++){ if(uW[i].w <= 0.) continue; vec2 p = vP.xz - uW[i].xy; float r = length(p), q = uW[i].w, al = -dot(p, rd), la = abs(p.x*rd.y - p.y*rd.x), ring = smoothstep(uW[i].z*1.5, uW[i].z*.8, r); float wk = smoothstep(-.3,.3,al)*exp(-max(al,0.)*.42)*smoothstep(.16+.30*max(al,0.), .04, abs(la - .10 - .2*max(al,0.)))*smoothstep(.3,2.5,rs); foam += q*(ring*(.35+.6*smoothstep(.2,2.,rs)) + wk*.9)*smoothstep(.3,.75,sr+.08); n += q*normalize(p+.001)*cos(r*9. - uTime*9.)*exp(-r*.9)*1.6*smoothstep(.1,1.5,rs); }
          n *= amp; if(uRain > .5){ vec2 c = vP.xz*3.1; vec2 ci = floor(c), cf = fract(c)-.5; float h = fract(sin(dot(ci, vec2(12.98,78.2)))*43758.5), e = fract(uTime*1.4 + h); float rr = length(cf); n += normalize(cf+.001)*cos((rr - e*.5)*40.)*smoothstep(.06,.0,abs(rr-e*.5))*(1.-e)*.35*smoothstep(25.,5.,dist); }
          vec3 N = normalize(vec3(n.x, 1., n.y)), R = reflect(-V, N); R.y = abs(R.y); float F = .02 + .98*pow(1. - max(0., dot(N, V)), 5.); F = min(F, .92);
          vec3 sky = mix(uHor, uTop, pow(smoothstep(0., .75, R.y), .62)); vec3 wood = mix(vec3(.022,.036,.018), uHor*.35, .2) * (.25 + 1.2*dot(uLight, vec3(.33))); sky = mix(wood, sky, smoothstep(.02, .26, R.y + (texture2D(tDet, R.xz*.6).b-.5)*.16)); sky += uSunC * pow(max(0., dot(R, uSunDir)), 420.) * 9. * uSunVis;
          vec3 L = uLight + uSunL*max(0., uSunDir.y)*.3; float ab = 1. - exp(-d*2.1); vec3 body = mix(vec3(.085,.080,.045), vec3(.020,.034,.026), smoothstep(.15, 1.15, d)) * L * 1.5; foam = clamp(foam, 0., 1.);
          float al = ab*.97, A = 1. - (1.-F)*(1.-al); vec3 c = sky*F + body*al*(1.-F); vec3 fc = vec3(.72,.74,.70)*L*.85; c = mix(c, fc, foam*.85); A = mix(A, 1., foam*.85);
          float edge = smoothstep(0., .03, d); c *= edge; A *= edge; float fg = 1. - exp(-uFogD*uFogD*dist*dist); c = mix(c, uFogC*A, fg); gl_FragColor = vec4(c/max(A, .004), A); // curves are for real colours, so cover is applied after them
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb *= A; }` });
  }
  load(R: Region) {
    if (this.mesh) { this.mesh.geometry.dispose(); this.mesh.removeFromParent(); this.mesh = null; } const L = this.land.level, n = R.n, half = R.size / 2, id = new Int32Array(n * n).fill(-1), pos: number[] = [], fl: number[] = [], ix: number[] = []; const wet = (q: number) => R.water[q] === R.water[q];
    const vert = (q: number) => { if (id[q] >= 0) return id[q]; const i = q % n, k = (q - i) / n; pos.push(-half + i * R.cell, L[q], -half + k * R.cell); let fx = R.flow[q * 2], fz = R.flow[q * 2 + 1]; if (!wet(q)) { let c = 0; for (const d of [1, -1, n, -n]) { const o = q + d; if (o >= 0 && o < n * n && wet(o)) { fx += R.flow[o * 2]; fz += R.flow[o * 2 + 1]; c++; } } if (c) { fx *= 0.4 / c; fz *= 0.4 / c; } } fl.push(fx, fz); return (id[q] = pos.length / 3 - 1); };
    for (let k = 0; k < n - 1; k++) for (let i = 0; i < n - 1; i++) { const q = k * n + i, c = [q, q + 1, q + n, q + n + 1]; if (!c.every((v) => L[v] === L[v]) || !c.some((v) => L[v] > R.height[v] - 0.02)) continue; const [a, b, e, f] = c.map(vert); ix.push(a, e, b, b, e, f); }
    if (!ix.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aF', new THREE.Float32BufferAttribute(fl, 2)); g.setIndex(ix); this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 10; this.land.group.add(this.mesh);
  }
}
