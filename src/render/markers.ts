/** Job zones drawn on the ground, a floating pin for each, and a small aiming ring under the rear bucket. */
import * as THREE from 'three';
import type { Marker, SiteDef } from '../contracts';
import { clamp, lerp } from './geo';
import { shared } from './materials';
import { HEIGHT_GLSL, type Ground } from './terrain';

const COL: Record<Marker['kind'], number> = { dig: 0xffa51f, dump: 0x4fc3f7, park: 0x7be07b, place: 0xd59bff, grade: 0xffd84a };
interface Item { m: Marker; mesh: THREE.Mesh; pin: THREE.Sprite; u: Record<string, { value: unknown }>; r: number; lw: number }
export class Markers {
  group = new THREE.Group(); private items: Item[] = []; private ring: THREE.Mesh; private ringU = { uP: { value: new THREE.Vector3() }, uA: { value: 0 } };
  constructor(private ground: Ground) {
    const p: number[] = [], ix: number[] = []; for (let i = 0; i <= 28; i++) { const a = i / 28 * 6.2832; for (const r of [0.2, 0.235]) p.push(Math.cos(a) * r, 0, Math.sin(a) * r); if (i) ix.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
    this.ring = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12, uniforms: { ...ground.u, ...this.ringU }, vertexShader: `${HEIGHT_GLSL} uniform vec3 uP; void main(){ vec2 q = uP.xz + position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(q.x, hBi(q).x + .03, q.y, 1.); }`, fragmentShader: 'uniform float uA; void main(){ gl_FragColor = vec4(1., .95, .8, uA); }' })); this.ring.frustumCulled = false; this.ring.visible = false; this.ring.renderOrder = 4; this.group.add(this.ring);
  }
  load(site: SiteDef) {
    for (const i of this.items) { this.group.remove(i.mesh, i.pin); i.mesh.geometry.dispose(); (i.mesh.material as THREE.Material).dispose(); i.pin.material.map?.dispose(); i.pin.material.dispose(); }
    this.items = site.markers.map((m) => this.make(m)); for (const i of this.items) { i.mesh.visible = i.pin.visible = false; this.group.add(i.mesh, i.pin); }
  }
  private make(m: Marker): Item {
    const s = m.shape, hx = s.type === 'rect' ? s.hx : s.r, hz = s.type === 'rect' ? s.hz : s.r, yaw = s.type === 'rect' ? s.yaw ?? 0 : 0, nx = clamp(Math.ceil(hx * 2 / 0.25), 4, 48), nz = clamp(Math.ceil(hz * 2 / 0.25), 4, 48), p: number[] = [], up: number[] = [], ix: number[] = [];
    for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) { p.push((i / nx * 2 - 1) * hx, 0, (k / nz * 2 - 1) * hz); up.push(0); } for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const a = k * (nx + 1) + i; ix.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2); }
    // low curtain round the edge so the zone reads from a shallow angle
    const per: [number, number][] = []; if (s.type === 'circle') for (let i = 0; i <= 48; i++) per.push([Math.cos(i / 48 * 6.2832) * hx, Math.sin(i / 48 * 6.2832) * hx]); else { const cs: [number, number][] = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz], [-hx, -hz]]; for (let e = 0; e < 4; e++) for (let i = 0; i < 12; i++) per.push([cs[e][0] + (cs[e + 1][0] - cs[e][0]) * i / 12, cs[e][1] + (cs[e + 1][1] - cs[e][1]) * i / 12]); per.push(cs[4]); }
    let b = p.length / 3; per.forEach(([x, z], i) => { p.push(x, 0, z, x, 0, z); up.push(0.001, 1); if (i) { const o = b + i * 2; ix.push(o - 2, o - 1, o, o, o - 1, o + 1); } });
    // outline ribbon, kept at the original ground level for digs so it does not fall down the trench walls
    b = p.length / 3; per.forEach(([x, z], i) => { const ix2 = s.type === 'circle' ? x / hx : Math.abs(Math.abs(x) - hx) < 1e-6 ? Math.sign(x) : 0, iz2 = s.type === 'circle' ? z / hx : Math.abs(Math.abs(z) - hz) < 1e-6 ? Math.sign(z) : 0; p.push(x, ix2, z, x, ix2, z); up.push(-1 - (iz2 + 1) * 0.25, -2 - (iz2 + 1) * 0.25); if (i) { const o = b + i * 2; ix.push(o - 2, o - 1, o, o, o - 1, o + 1); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aUp', new THREE.Float32BufferAttribute(up, 1)); g.setIndex(ix);
    const u = { uM: { value: new THREE.Vector4(s.x, s.z, Math.cos(yaw), Math.sin(yaw)) }, uE: { value: new THREE.Vector3(hx, hz, s.type === 'circle' ? 1 : 0) }, uCol: { value: new THREE.Color(COL[m.kind]) }, uMode: { value: m.kind === 'dig' && m.depth ? 1 : m.kind === 'grade' ? 2 : 0 }, uT: { value: m.kind === 'grade' ? m.level ?? 0 : m.depth ?? 1 }, uTime: shared.uTime, uNight: shared.uNight, uNear: { value: 1 } };
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, uniforms: { ...this.ground.u, ...u },
      vertexShader: `${HEIGHT_GLSL} uniform vec4 uM; attribute float aUp; varying vec2 vL; varying float vUp; varying vec2 vH; varying float vD; uniform float uMode; varying float vR; varying vec3 vP; void main(){ vec2 L = position.xz; vR = step(aUp, -.5); vUp = max(aUp, 0.);
        if(vR > .5){ float outer = step(aUp, -1.75), w = .025 + .0016*distance(cameraPosition.xz, uM.xy); L += vec2(position.y, (fract(-aUp)*4. - 1.) ) * w * (outer*2. - 1.); }
        vL = L; vec2 q = uM.xy + vec2(uM.z*L.x + uM.w*L.y, uM.z*L.y - uM.w*L.x); vH = hBi(q); float y = uMode > .5 && uMode < 1.5 && abs(aUp) > .0005 ? max(vH.x, vH.y) : vH.x; vP = vec3(q.x, vH.x, q.y); vec4 mv = viewMatrix * vec4(q.x, y + .035 + vUp*.42, q.y, 1.); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uCol, uE; uniform float uMode, uT, uTime, uNight, uNear; varying vec2 vL, vH; varying float vUp, vD, vR; varying vec3 vP; void main(){ vec3 pn = normalize(cross(dFdx(vP), dFdy(vP))); float flatK = smoothstep(.55, .85, abs(pn.y)); float d = uE.z > .5 ? uE.x - length(vL) : min(uE.x - abs(vL.x), uE.y - abs(vL.y)); vec3 c = uCol; float a;
        if(vUp > .0005){ a = pow(1.-vUp, 2.)*.34*uNear; } else { float edge = step(.5, vR); float fill = .09;
          if(uMode > .5 && uMode < 1.5){ float k = (vH.y - vH.x) / uT; fill = .16; c = k > 1.25 ? vec3(1.,.28,.18) : k > .9 ? vec3(.35,.95,.4) : mix(uCol, vec3(1.,.9,.3), clamp(k,0.,1.)); fill *= step(.0, d); }
          else if(uMode > 1.5){ float e = vH.x - uT; c = e > .08 ? mix(vec3(1.,.85,.25), vec3(1.,.38,.16), clamp(e*1.6,0.,1.)) : e < -.1 ? vec3(.3,.62,1.) : vec3(.35,.95,.4); fill = .17 * step(0., d); vec2 g = abs(fract(vL*1.) - .5); fill += .12*step(.47, max(g.x,g.y))*step(0.,d); }
          else { float s = fract((uE.z > .5 ? length(vL) : vL.x + vL.y)*.7 - uTime*.35); fill = (.05 + .07*smoothstep(.5,1.,s))*step(0., d); }
          float al = uE.z > .5 ? atan(vL.y, vL.x)*uE.x : (uE.x - abs(vL.x) < uE.y - abs(vL.y) ? vL.y : vL.x); edge *= .55 + .45*step(.35, fract(al*1.1)); a = max(edge*.95, fill * flatK * (.5+.5*uNear) * (1.-step(.001, vR))); if(edge > .4) c = uCol; else if(vR > .001) discard; }
        gl_FragColor = vec4(c * mix(1., .62, uNight), a * smoothstep(140., 90., vD)); \n#include <colorspace_fragment>\n }` });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 3;
    const pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: pinTex(m), transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, toneMapped: false, fog: false })); pin.center.set(0.5, 0); pin.renderOrder = 70; return { m, mesh, pin, u, r: Math.max(hx, hz), lw: pin.material.map!.userData.half as number };
  }
  setActive(ids: string[]) { for (const i of this.items) i.mesh.visible = i.pin.visible = ids.includes(i.m.id); }
  update(cam: THREE.Camera, machine: THREE.Vector3, hide: boolean, w: number, h: number) {
    for (const i of this.items) { if (!i.mesh.visible) continue; const s = i.m.shape, y = this.ground.heightAt(s.x, s.z), d = Math.hypot(machine.x - s.x, machine.z - s.z), cd = cam.position.distanceTo(tv.set(s.x, y, s.z)); i.u.uNear.value = clamp((cd - 4) / 8, 0.35, 1); const f = clamp((d - i.r - 3.5) / 5); i.pin.visible = !hide && f > 0.02; i.pin.material.opacity = f * 0.95; i.pin.position.set(s.x, y + 1.7 + Math.sin(shared.uTime.value * 2) * 0.1, s.z); const k = w / h < 0.8 ? 0.068 : 0.06; i.pin.scale.set(k * 4, k * 2, 1); if (i.pin.visible) this.duck(cam, i, k, w, h); }
  }
  /** Slide a pin so its label stays clear of the HUD: gauges across the top, the job plate and tip card at the left, and the depth staff down the right of a phone held sideways. */
  private duck(cam: THREE.Camera, i: Item, k: number, w: number, h: number) {
    tv.copy(i.pin.position).project(cam); const c = i.pin.center; c.set(0.5, 0); if (tv.z > 1) return; const x = (tv.x + 1) / 2 * w, y = (1 - tv.y) / 2 * h, size = k * cam.projectionMatrix.elements[5] * h, half = i.lw * size;
    const left = h <= 480 && w > h ? Math.max(0, Math.min(x, w) + half - (w - 110)) : 0, clear = w < h ? 254 : w >= 1000 ? 140 : lerp(172, 62, clamp((x - left - half - 312) / 24)); c.set(0.5 + left / (size * 2), Math.max(0, clear - Math.max(y, 0) + size * 0.77) / size);
  }
  aim(on: boolean, x: number, y: number, z: number) { const h = this.ground.heightAt(x, z), g = y - h; this.ring.visible = on && g > 0.12 && g < 5; if (this.ring.visible) { this.ringU.uP.value.set(x, h, z); this.ringU.uA.value = clamp(g * 2, 0, 0.75); } }
}
const tv = new THREE.Vector3();
function pinTex(m: Marker) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d')!, col = '#' + COL[m.kind].toString(16).padStart(6, '0'), t = m.label ?? ''; g.font = '700 60px "Roboto Condensed","Arial Narrow",Arial,sans-serif'; const w = Math.min(490, g.measureText(t).width + 56);
  if (t) { g.fillStyle = 'rgba(20,18,14,.82)'; g.beginPath(); g.roundRect(256 - w / 2, 60, w, 92, 16); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 256, 109, 462); }
  g.fillStyle = col; g.strokeStyle = 'rgba(20,18,14,.85)'; g.lineWidth = 8; g.beginPath(); g.moveTo(256, 246); g.lineTo(218, 172); g.lineTo(294, 172); g.closePath(); g.stroke(); g.fill(); const x = new THREE.CanvasTexture(c); x.colorSpace = THREE.SRGBColorSpace; x.userData.half = (t ? w : 84) / 512; return x; // half label width over sprite height
}
