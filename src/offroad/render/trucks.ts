/** Trucks on screen: the one being driven, the parked ones, straps over cargo and the winch line. */
import * as THREE from 'three';
import { PROPS } from '../../contracts';
import type { OffControls, OffSim, ParkedVehicle, RigState, VehicleSpec } from '../contracts';
import { clamp, lerp } from '../../render/geo';
import { castInstanced, castPlain, surfMaterial, type SurfMat } from '../../render/materials';
import { buildModel, offDecals, type Model } from './models';

const V = () => new THREE.Vector3(), v = V(), w = V(), u = V(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), eu = new THREE.Euler(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const models = new Map<string, Model>(); let decals: THREE.Texture | null = null;
const keyOf = (s: VehicleSpec) => `${s.id}|${s.intake > 1.2}|${s.intake > 1.8}|${s.tyre.mud}|${s.axles[0].radius}|${s.axles[0].width}`;

/** One vehicle's meshes. */
export class Rig {
  root = new THREE.Group(); inst = new THREE.Group(); mat: SurfMat; md!: Model; key = ''; spec!: VehicleSpec; wheels!: THREE.InstancedMesh; axles!: THREE.InstancedMesh; driver!: THREE.Mesh; helm!: THREE.Mesh; glass!: THREE.Mesh; private glassMat: THREE.MeshStandardMaterial; private matI: THREE.Material; private steer = 0; worldWheels = Array.from({ length: 6 }, V);
  constructor() {
    decals ??= offDecals(); this.mat = surfMaterial({ decals }); this.matI = surfMaterial({ decals, u: this.mat.u }).mat; this.mat.u.uDirtCol.value.setHex(0x4a341f); this.glassMat = new THREE.MeshStandardMaterial({ color: 0x10181c, roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.42, envMapIntensity: 1.6, depthWrite: false }); this.inst.matrixAutoUpdate = false;
  }
  build(sp: VehicleSpec) {
    const k = keyOf(sp); this.spec = sp; if (k === this.key) return; this.key = k; let M = models.get(k); if (!M) models.set(k, (M = buildModel(sp))); this.md = M; this.root.clear(); this.inst.clear(); const n = sp.axles.length;
    const mesh = (g: THREE.BufferGeometry, mt: THREE.Material, cast: boolean) => { const m = new THREE.Mesh(g, mt); m.castShadow = cast; m.receiveShadow = true; m.customDepthMaterial = castPlain; m.renderOrder = -2; return m; };
    const body = mesh(M.body, this.mat.mat, true); this.glass = mesh(M.glass, this.glassMat, false); this.glass.renderOrder = 30; this.driver = mesh(M.driver, this.mat.mat, false); this.driver.position.fromArray(sp.cabEye); this.helm = mesh(M.helm, this.mat.mat, false); this.helm.position.fromArray(M.helmAt); this.root.add(body, this.glass, this.driver, this.helm);
    const im = (g: THREE.BufferGeometry, c: number, cast: boolean) => { const m = new THREE.InstancedMesh(g, this.matI, c); m.castShadow = cast; m.receiveShadow = true; m.customDepthMaterial = castInstanced; m.frustumCulled = false; m.renderOrder = -2; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.matrixAutoUpdate = false; return m; }; this.wheels = im(M.wheel, n * 2, true); this.axles = im(M.axle, n, false); this.inst.add(this.wheels, this.axles); this.mat.u.uPaint.value.setHex(M.paint);
  }
  /** wheels = null: standing on its springs. driver: someone is at the wheel. */
  pose(pos: { x: number; y: number; z: number }, quat: { x: number; y: number; z: number; w: number }, wheels: RigState['wheels'] | null, mud: number, dt: number, cab: boolean, far: boolean, driver = true) {
    const sp = this.spec; q.set(quat.x, quat.y, quat.z, quat.w); this.root.position.set(pos.x, pos.y, pos.z); this.root.quaternion.copy(q); this.driver.visible = !cab && driver; this.mat.u.uBaseY.value = pos.y - (sp.class === 'scout' ? 0.1 : -0.1); this.mat.u.uDirt.value = lerp(0.12, 1.25, mud); this.glassMat.opacity = cab ? 0.1 : 0.42; this.helm.visible = cab || !far;
    for (let a = 0; a < sp.axles.length; a++) { const A = sp.axles[a], y = [0, 0];
      for (let s = 0; s < 2; s++) { const i = a * 2 + s, W = wheels?.[i], sg = s ? -1 : 1; if (W) v.set(W.pos.x, W.pos.y, W.pos.z); else v.set(A.halfTrack * sg, A.radius, A.z); v.applyQuaternion(q).add(pos as THREE.Vector3); // hubs come in the truck's own frame
        if (this.worldWheels[i]) this.worldWheels[i].copy(v); w.copy(v).sub(pos as THREE.Vector3).applyQuaternion(q2.copy(q).invert()); y[s] = w.y; q2.copy(q).multiply(tq.setFromAxisAngle(Y, W?.steer ?? 0)).multiply(tq.setFromAxisAngle(X, W ? W.roll % (Math.PI * 2) : i * 1.3)); if (s) q2.multiply(tq.setFromAxisAngle(Y, Math.PI)); m4.compose(v, q2, one); this.wheels.setMatrixAt(i, m4); }
      eu.set(0, 0, Math.atan2(y[0] - y[1], A.halfTrack * 2)); q2.setFromEuler(eu).premultiply(q); v.set(0, (y[0] + y[1]) / 2, A.z).applyQuaternion(q).add(pos as THREE.Vector3); m4.compose(v, q2, one); this.axles.setMatrixAt(a, m4); }
    this.wheels.instanceMatrix.needsUpdate = this.axles.instanceMatrix.needsUpdate = true; const st = wheels?.[0]?.steer ?? 0; this.steer += (st - this.steer) * Math.min(1, dt * 12); eu.set(this.md.helmTilt, Math.PI, this.steer * 9, 'YXZ'); this.helm.quaternion.setFromEuler(eu); this.helm.rotateX(0);
  }
  show(on: boolean) { this.root.visible = this.inst.visible = on; }
  cast(on: boolean) { this.root.children[0].castShadow = this.wheels.castShadow = on; }
}
const tq = new THREE.Quaternion();

export class Trucks {
  group = new THREE.Group(); main: Rig; private pool: Rig[] = []; private straps: THREE.InstancedMesh; private rope: THREE.Mesh; private rp: Float32Array; private sway = 0; lampK = 0; speedDirt = 0;
  constructor() {
    this.main = this.make(); const S = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xd0611c, roughness: 0.85 }), 36); S.frustumCulled = false; S.count = 0; S.renderOrder = -1; S.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.straps = S;
    const n = 28, sd = 5, g = new THREE.BufferGeometry(); this.rp = new Float32Array((n + 1) * sd * 3); const nr = new Float32Array(this.rp.length), ix: number[] = []; for (let i = 0; i <= n; i++) for (let j = 0; j < sd; j++) { const a = j / sd * 6.2832; nr.set([0, Math.sin(a), Math.cos(a)], (i * sd + j) * 3); if (i < n) { const p = i * sd + j, r = i * sd + (j + 1) % sd; ix.push(p, r, p + sd, r, r + sd, p + sd); } } g.setAttribute('position', new THREE.BufferAttribute(this.rp, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(nr, 3)); g.setIndex(ix); this.rope = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xa8aaa6, roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide })); this.rope.frustumCulled = false; this.rope.visible = false; this.rope.castShadow = true; this.group.add(S, this.rope);
  }
  private make() { const r = new Rig(); this.group.add(r.root, r.inst); return r; }
  update(dt: number, sim: OffSim, c: OffControls, cam: THREE.Vector3, cab: boolean, night: number) {
    const s = sim.state; this.main.build(s.spec); this.main.pose(s.pos, s.quat, s.wheels, s.mudOn, dt, cab, false); this.main.show(true); this.main.cast(true);
    for (let i = 0; i < Math.max(this.pool.length, sim.vehicles.length); i++) { const p: ParkedVehicle | undefined = sim.vehicles[i]; let r = this.pool[i]; if (!p) { r.show(false); continue; } if (!r) this.pool.push((r = this.make())); r.build(p.spec); const d = Math.hypot(p.pos.x - cam.x, p.pos.z - cam.z); r.show(d < 300); r.cast(d < 30); if (d < 300) r.pose(p.pos, p.quat, p.wheels ?? null, p.mudOn ?? 0.35, 0, false, d > 40, false); const e = r.mat.u.uEm.value; for (let k = 1; k < 8; k++) e[k].setRGB(0, 0, 0); }
    const e = this.main.mat.u.uEm.value, on = c.lights && s.engineOn, L = this.lampK = on ? 1 : 0; e[1].setRGB(1, 0.94, 0.82).multiplyScalar(L * lerp(2.2, 5, night)); e[2].setRGB(1, 0.96, 0.9).multiplyScalar(L * lerp(1.8, 4.5, night)); e[3].setRGB(1, 0.42, 0.05).multiplyScalar(L * 0.9); e[4].setRGB(1, 0.015, 0.008).multiplyScalar(c.brake > 0.05 && s.engineOn ? 3.2 : L * 0.7); e[5].setRGB(1, 1, 0.95).multiplyScalar(s.gear < 0 && s.engineOn ? 2.4 : 0); e[6].setRGB(0.9, 0.85, 0.7).multiplyScalar(0.05 + night * 0.35);
    this.strap(sim); this.winch(dt, s, sim, cam);
  }
  /** Two webbing loops over each strapped load. */
  private strap(sim: OffSim) {
    const s = sim.state; let n = 0; const put = (x: number, y: number, z: number, a: number, b: number, c: number) => { v.set(x, y, z).applyQuaternion(q).add(u); m4.compose(v, q, w.set(a, b, c)); this.straps.setMatrixAt(n++, m4); };
    for (const id of s.cargo) { const p = sim.props.find((o) => o.def.id === id); if (!p || n > 29) continue; const h = PROPS[p.def.kind].half; q.set(p.quat.x, p.quat.y, p.quat.z, p.quat.w); u.set(p.pos.x, p.pos.y, p.pos.z); const along = h[2] >= h[0], hx = along ? h[0] : h[2], hl = along ? h[2] : h[0]; for (const k of [-0.55, 0.55]) { const l = hl * k, y = h[1] * 2; if (along) { put(0, y + 0.012, l, hx * 2 + 0.05, 0.02, 0.07); put(hx + 0.02, h[1], l, 0.02, y, 0.07); put(-hx - 0.02, h[1], l, 0.02, y, 0.07); } else { put(l, y + 0.012, 0, 0.07, 0.02, hx * 2 + 0.05); put(l, h[1], hx + 0.02, 0.07, y, 0.02); put(l, h[1], -hx - 0.02, 0.07, y, 0.02); } } }
    this.straps.visible = n > 0; if (n || this.straps.count) { this.straps.count = n; this.straps.instanceMatrix.needsUpdate = true; }
  }
  private winch(dt: number, s: RigState, sim: OffSim, cam: THREE.Vector3) {
    const W = s.winch; this.rope.visible = W.on; if (!W.on) return; const a = v.set(W.from.x, W.from.y, W.from.z), b = w.set(W.to.x, W.to.y, W.to.z), d = a.distanceTo(b), slack = Math.max(0, W.length - d), ten = clamp(W.tension / 9000), sag = Math.min(d * 0.35, Math.sqrt(slack * d * 0.375) + d * 0.02 * (1 - ten)); this.sway += dt * 38; const hum = ten * 0.006 * Math.sin(this.sway), n = 28, sd = 5, r = 0.014 + Math.min(0.03, Math.max(0, cam.distanceTo(a) - 4) * 0.0012); u.subVectors(b, a).normalize(); const sx = -u.z, sz = u.x, sl = Math.hypot(sx, sz) || 1;
    for (let i = 0; i <= n; i++) { const t = i / n, k = 4 * t * (1 - t), x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t); let y = lerp(a.y, b.y, t) - k * sag + k * hum; if (sag > 0.15) y = Math.max(y, sim.patch.heightAt(x, z) + 0.02); for (let j = 0; j < sd; j++) { const g = j / sd * 6.2832, c = Math.cos(g) * r, o = (i * sd + j) * 3; this.rp[o] = x + sx / sl * c; this.rp[o + 1] = y + Math.sin(g) * r; this.rp[o + 2] = z + sz / sl * c; } } this.rope.geometry.attributes.position.needsUpdate = true;
  }
}
