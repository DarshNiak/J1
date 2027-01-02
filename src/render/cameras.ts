/** Camera modes. Each proposes a position, a look point and a lens; one smoother follows them and keeps the lens out of the ground and out of walls. */
import * as THREE from 'three';
import { PROPS, type CameraMode, type PropState, type Sim } from '../contracts';
import { backhoeFK, loaderFK, SPEC } from '../spec';
import { clamp, lerp, smooth } from './geo';
import type { Ground } from './terrain';

const P = new THREE.Vector3(), T = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), qa = new THREE.Quaternion();
const BLOCK = new Set(['truck', 'house', 'shed', 'container', 'wall', 'portaloo', 'car']);
const DEF = { yaw: 0, pitch: 0, zoom: 1 };
export class Cameras {
  cam = new THREE.PerspectiveCamera(50, 1, 0.12, 1600); mode: CameraMode = 'chase'; private pos = new THREE.Vector3(0, 5, -10); private tgt = new THREE.Vector3(); private snap = true; private look: Record<CameraMode, typeof DEF> = { chase: { ...DEF }, cab: { ...DEF }, bucket: { ...DEF }, orbit: { yaw: 0.7, pitch: 0.28, zoom: 1 }, menu: { ...DEF } };
  private head = 0; private fov = 50; private seat = ''; private idle = 0; private menuT = 0; private dig = 0; private sw = 0; private occ = 1; private upv = new THREE.Vector3(0, 1, 0); private bl = 0; private bp = new THREE.Vector3(); private bt = new THREE.Vector3(); private bf = 50; shake = 0;
  set(m: CameraMode) { if (m === this.mode) return; this.startBlend(); this.mode = m; }
  private startBlend() { this.bl = this.snap ? 0 : 1; this.bp.copy(this.cam.position); this.bt.copy(this.tgt); this.bf = this.cam.fov; }
  cut() { this.snap = true; this.look.chase.yaw = this.look.chase.pitch = 0; }
  cycle() { const o: CameraMode[] = ['chase', 'cab', 'bucket', 'orbit']; this.set(o[(o.indexOf(this.mode) + 1) % o.length]); }
  resize(w: number, h: number) { const c = this.cam; c.aspect = w / h; this.w = w; this.h = h; this.shift(); c.updateProjectionMatrix(); }
  w = 1; h = 1; private inset = 0; private insetWant = 0; private side = 0; private sideWant = 0;
  /** Shares of the screen (0..0.8) a menu sheet covers: of the height from below on upright screens, of the width from the right on wide ones. The machine moves into what is left. */
  setMenuInset(bottom: number, right = 0) { this.insetWant = clamp(bottom, 0, 0.8); this.sideWant = clamp(right, 0, 0.8); }
  private shift() { const c = this.cam; if (c.aspect < 1) c.setViewOffset(this.w, this.h, 0, this.h * Math.max(0.07, this.inset / 2), this.w, this.h); else if (this.side > 0) c.setViewOffset(this.w, this.h, this.w * this.side / 2, 0, this.w, this.h); else c.clearViewOffset(); }
  /** Vertical lens for a wanted landscape lens, opened up on tall screens so the width still holds the machine. */
  private lens(v: number, minH: number) { const a = this.cam.aspect; return clamp(Math.max(v, 2 * Math.atan(Math.tan(minH * Math.PI / 360) / a) * 180 / Math.PI), v, 74); }
  update(dt: number, sim: Sim, ground: Ground, props: readonly PropState[], look: { dx: number; dy: number; zoom: number; cycleCamera: boolean }) {
    { const want = this.mode === 'menu' ? this.insetWant : 0; if (Math.abs(want - this.inset) > 1e-3) { this.inset = this.snap ? want : this.inset + (want - this.inset) * (1 - Math.exp(-dt * 6)); if (Math.abs(want - this.inset) < 2e-3) this.inset = want; this.shift(); }
      const sw = this.mode === 'menu' && this.cam.aspect >= 1 ? this.sideWant : 0; if (sw !== this.side) { this.side = this.snap ? sw : this.side + (sw - this.side) * (1 - Math.exp(-dt * 6)); if (Math.abs(sw - this.side) < 2e-3) this.side = sw; this.shift(); } }
    if (look.cycleCamera && this.mode !== 'menu') this.cycle();
    const s = sim.state, m = this.mode, L = this.look[m], tall = clamp((1.15 - this.cam.aspect) / 0.65); if (s.seat !== this.seat) { if (this.seat) { this.startBlend(); this.look.chase.yaw = this.look.chase.pitch = this.look.cab.yaw = this.look.cab.pitch = this.look.bucket.yaw = this.look.bucket.pitch = 0; } this.seat = s.seat; }
    if (look.dx || look.dy) this.idle = 0; else this.idle += dt; const k = m === 'cab' ? 0.0032 : 0.0052; L.yaw -= look.dx * k; L.pitch = clamp(L.pitch + look.dy * k * 0.8, m === 'cab' ? -0.9 : -0.5, m === 'cab' ? 0.8 : 1.05); L.zoom = clamp(L.zoom * Math.exp(-look.zoom * 0.12), 0.5, 2.4); if (m === 'cab') L.yaw = clamp(L.yaw, -1.9, 1.9);
    if (m === 'chase' && s.seat === 'drive' && this.idle > 2.5 && Math.abs(s.speed) > 0.8) { L.yaw *= Math.exp(-dt * 0.9); L.pitch *= Math.exp(-dt * 0.9); }
    Q.set(s.quat.x, s.quat.y, s.quat.z, s.quat.w); P.set(s.pos.x, s.pos.y, s.pos.z); A.set(0, 0, 1).applyQuaternion(Q); const hd = Math.atan2(A.x, A.z); let dh = hd - this.head; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); this.head += this.snap ? dh : dh * (1 - Math.exp(-dt * 3.2));
    this.sw += (s.swing - this.sw) * (this.snap ? 1 : 1 - Math.exp(-dt * 2.2)); this.dig += ((s.seat === 'dig' ? 1 : 0) - this.dig) * (this.snap ? 1 : 1 - Math.exp(-dt * 4));
    const yawPt = (x: number, y: number, z: number, h: number, o: THREE.Vector3) => o.set(x, y, z).applyAxisAngle(Y, h).add(P); let fov = 50, stiff = 7, rigid = false; const pos = A, tgt = T;
    if (m === 'chase' && s.seat === 'drive') {
      const d = lerp(10.2, 12.2, tall) / L.zoom, yw = this.head + Math.PI + 0.42 + L.yaw, pt = 0.36 + L.pitch; tgt.set(P.x, P.y + lerp(1.25, 1.5, tall), P.z).addScaledVector(B.set(Math.sin(this.head), 0, Math.cos(this.head)), 1.3); pos.set(Math.sin(yw) * Math.cos(pt), Math.sin(pt), Math.cos(yw) * Math.cos(pt)).multiplyScalar(d).add(tgt); fov = this.lens(48, 40);
    } else if (m === 'chase') { // dig seat: over the operator's shoulder, looking down the boom into the trench
      const fk = backhoeFK(s), ty = clamp(fk.tip.y, -3, 1.2), out = clamp(Math.hypot(fk.tip.x, fk.tip.z - SPEC.backhoe.kingpost.z), 2.2, 4.6), sn = Math.sin(this.sw), cs = Math.cos(this.sw), fx = sn * out * 0.82, fz = SPEC.backhoe.kingpost.z - cs * out * 0.82;
      yawPt(fx, lerp(0.15, ty * 0.5 + 0.1, 0.8), fz, this.head, tgt); const side = this.sw > 0.25 ? -1 : this.sw < -0.25 ? 1 : this.sideK || 1; this.sideK = side; this.sideS += (side - this.sideS) * (1 - Math.exp(-dt * 1.6)); const r = this.sw * 0.55, px = this.sideS * lerp(1.85, 1.5, tall), pz = lerp(0.6, 0.9, tall); // spot above the cab's rear corner, circling the kingpost with the boom
      yawPt(px * Math.cos(r) - pz * Math.sin(r), lerp(4.3, 5.6, tall), SPEC.backhoe.kingpost.z + pz * Math.cos(r) + px * Math.sin(r), this.head, pos).sub(tgt); const d = pos.length() / L.zoom, yw = Math.atan2(pos.x, pos.z) + L.yaw, pt = clamp(Math.asin(clamp(pos.y / pos.length(), -1, 1)) + L.pitch, 0.1, 1.5); pos.set(Math.sin(yw) * Math.cos(pt), Math.sin(pt), Math.cos(yw) * Math.cos(pt)).multiplyScalar(d).add(tgt); fov = this.lens(50, 38);
    } else if (m === 'cab') {
      rigid = true; const back = this.dig > 0.5, e = back ? B.set(0, 2.3, -0.52) : B.set(0, 2.2, -0.52); const fk = back ? backhoeFK(s) : null, baseYaw = back ? Math.PI - clamp(this.sw, -1.2, 1.2) * 0.75 : 0, basePitch = back ? clamp(-0.62 - (1 - clamp(Math.hypot(fk!.tip.x, fk!.tip.z + 1.95) / 4)) * 0.35, -1, 0) : -0.24; const yw = baseYaw + L.yaw, pt = basePitch - L.pitch; B.set(Math.sin(yw) * Math.cos(pt), Math.sin(pt), Math.cos(yw) * Math.cos(pt)).applyQuaternion(Q); pos.copy(e.set(0, back ? 2.3 : 2.2, back ? -0.66 : -0.52)).applyQuaternion(Q).add(P); tgt.set(Math.sin(yw) * Math.cos(pt), Math.sin(pt), Math.cos(yw) * Math.cos(pt)).applyQuaternion(Q).multiplyScalar(3).add(pos); fov = clamp(this.lens(62, 44) / L.zoom, 30, 80); stiff = 30;
    } else if (m === 'bucket') {
      if (s.seat === 'drive') { const f = loaderFK(s.loaderArm, s.loaderBucket); B.set(0, f.lip.y * 0.6 + 0.25, f.lip.z); tgt.copy(B).applyQuaternion(Q).add(P); const yw = this.head + Math.PI - 0.95 + L.yaw, pt = 0.5 + L.pitch, d = lerp(4.6, 5.8, tall) / L.zoom; pos.set(Math.sin(yw) * Math.cos(pt), Math.sin(pt), Math.cos(yw) * Math.cos(pt)).multiplyScalar(d).add(tgt); pos.y = Math.max(pos.y, P.y + 2); fov = this.lens(50, 38); }
      else { const f = backhoeFK(s); B.set((f.tip.x * 2 + f.wrist.x) / 3, (f.tip.y * 2 + f.wrist.y) / 3, (f.tip.z * 2 + f.wrist.z) / 3); tgt.copy(B).applyQuaternion(Q).add(P); tgt.y = Math.max(tgt.y, P.y - 0.9); this.deep += ((f.tip.y < 0.2 ? 1 : 0) - this.deep) * (1 - Math.exp(-dt * 2)); const yw = this.head + 0.55 - this.sw + L.yaw, pt = Math.min(1.5, lerp(0.55, 1.08, this.deep) + L.pitch), d = lerp(4, 5, tall) / L.zoom; pos.set(Math.sin(yw) * Math.cos(pt), Math.sin(pt), Math.cos(yw) * Math.cos(pt)).multiplyScalar(d).add(tgt); fov = this.lens(50, 38); stiff = 6; }
    } else if (m === 'orbit') { const d = lerp(10.5, 14, tall) / L.zoom, pt = clamp(L.pitch, 0.03, 1.45); tgt.set(P.x, P.y + 1.3, P.z).addScaledVector(B.set(Math.sin(this.head), 0, Math.cos(this.head)), s.seat === 'dig' ? -1.6 : 0); pos.set(Math.sin(L.yaw) * Math.cos(pt), Math.sin(pt), Math.cos(L.yaw) * Math.cos(pt)).multiplyScalar(d).add(tgt); fov = this.lens(45, 38); stiff = 10; }
    else { this.menuT += dt; const room = (1 - this.inset) * (this.cam.aspect < 1 ? 1 : 1 / (1 - this.inset)), vf = Math.tan(this.lens(38, lerp(30, 39, tall)) * Math.PI / 360); const up = tall > 0.5, sq = smooth(0, 0.3, this.side), yw = hd + 0.78 + Math.sin(this.menuT * 0.07) * lerp(up ? 0.22 : 0.42, 0.22, sq), /* stay on this side of the yard's truck */ d = Math.max(lerp(9.2, 10, tall), 4.7 / (2 * vf * room)), pt = (up ? 0.17 : 0.11) + 0.03 * Math.sin(this.menuT * 0.11); tgt.set(P.x, P.y + 1.35, P.z); B.set(Math.cos(yw), 0, -Math.sin(yw)).multiplyScalar(lerp(up ? -0.3 : 1.9, -0.3, sq)); pos.set(Math.sin(yw) * Math.cos(pt), Math.sin(pt), Math.cos(yw) * Math.cos(pt)).multiplyScalar(d).add(tgt); tgt.add(B); fov = Math.max(this.lens(38, lerp(30, 39, tall)), Math.atan(7.6 / (2 * d * this.cam.aspect * (1 - this.side))) * 360 / Math.PI * sq); stiff = 4; }
    if (!rigid) { const want = this.occlude(tgt, pos, props); this.occ += (want - this.occ) * (want < this.occ || this.snap ? (this.snap ? 1 : 1 - Math.exp(-dt * 9)) : 1 - Math.exp(-dt * 1.5)); if (this.occ < 0.999) pos.lerp(tgt, 1 - this.occ); const gy = ground.heightAt(pos.x, pos.z) + 0.55; if (pos.y < gy) pos.y = gy; } else this.occ = 1;
    const r = this.snap ? 1 : rigid ? 1 : 1 - Math.exp(-dt * stiff); this.pos.lerp(pos, r); this.tgt.lerp(tgt, r); this.fov += (fov - this.fov) * (this.snap ? 1 : 1 - Math.exp(-dt * 6)); const c = this.cam; c.position.copy(this.pos); T.copy(this.tgt); let f = this.fov;
    if (this.bl > 0) { this.bl = Math.max(0, this.bl - dt / 0.75); const e = this.bl * this.bl * (3 - 2 * this.bl); c.position.lerp(this.bp, e); T.lerp(this.bt, e); f = lerp(f, this.bf, e); }
    if (!rigid || this.bl > 0) { const gy = ground.heightAt(c.position.x, c.position.z) + 0.4; if (c.position.y < gy) c.position.y = gy; }
    if (this.shake > 0.001) { this.shake *= Math.exp(-dt * 7); const q = this.shake * 0.05 * CALM; c.position.x += (Math.random() - 0.5) * q; c.position.y += (Math.random() - 0.5) * q; }
    this.upv.set(0, 1, 0); if (rigid) this.upv.applyQuaternion(qa.identity().slerp(Q, 0.8)); M.lookAt(c.position, T, this.upv); c.quaternion.setFromRotationMatrix(M); if (Math.abs(c.fov - f) > 0.01) { c.fov = f; c.updateProjectionMatrix(); } c.updateMatrixWorld(); this.snap = false;
  }
  private sideK = 1; private deep = 0; private sideS = 1;
  /** Fraction of the arm from target to camera that is clear of big props. */
  private occlude(t: THREE.Vector3, p: THREE.Vector3, props: readonly PropState[]): number {
    let f = 1; for (const q of props) { const k = q.def.kind; if (!BLOCK.has(k)) continue; const h = PROPS[k].half, rx = t.x - q.pos.x, rz = t.z - q.pos.z; if (rx * rx + rz * rz > 900) continue; qa.set(-q.quat.x, -q.quat.y, -q.quat.z, q.quat.w); oA.set(rx, t.y - q.pos.y - h[1], rz).applyQuaternion(qa); oB.set(p.x - t.x, p.y - t.y, p.z - t.z).applyQuaternion(qa); let a = 0, b = 1, ok = true; for (let i = 0; i < 3; i++) { const o = oA.getComponent(i), d = oB.getComponent(i), e = h[i] + 0.3; if (Math.abs(d) < 1e-6) { if (Math.abs(o) > e) ok = false; continue; } let u = (-e - o) / d, v = (e - o) / d; if (u > v) { const w = u; u = v; v = w; } a = Math.max(a, u); b = Math.min(b, v); if (a > b) ok = false; } if (ok && a > 0.02) f = Math.min(f, Math.max(0.28, a - 0.02)); } return f;
  }
}
/** People who ask their device for less motion get no shake. */
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1;
const oA = new THREE.Vector3(), oB = new THREE.Vector3();
