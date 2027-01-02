/** Driving cameras. Each mode proposes an eye and a target; one smoother follows, and the eye is kept out of the ground, out of trunks and above what lies between it and the truck. */
import * as THREE from 'three';
import type { OffCamera, OffSim, Region } from '../contracts';
import { clamp, lerp } from '../../render/geo';
import { placeSolids } from './layout';

const V = () => new THREE.Vector3(), P = V(), F = V(), A = V(), T = V(), B = V(), UP = V(), Y = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), q1 = new THREE.Quaternion(), M = new THREE.Matrix4();
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1, G = 8;
export class OffCams {
  cam = new THREE.PerspectiveCamera(50, 1, 0.15, 3200); mode: OffCamera = 'chase'; shake = 0; private snap = true; private pos = V(); private tgt = V(); private base = V(); private look: Record<OffCamera, { yaw: number; pitch: number; zoom: number }>;
  private head = 0; private rise = 0; private idle = 9; private t = 0; private fov = 50; private bl = 0; private bp = V(); private bt = V(); private bf = 50; private lift = 0; private cells: (number[] | undefined)[] = []; private nc = 1; private half = 320; private R: Region | null = null; fallen: ReadonlySet<number> = new Set();
  constructor() { const d = () => ({ yaw: 0, pitch: 0, zoom: 1 }); this.look = { chase: d(), cab: d(), hood: d(), orbit: { yaw: 0.8, pitch: 0.16, zoom: 1 }, menu: d() }; }
  private solids: ReturnType<typeof placeSolids> = [];
  load(R: Region) { this.R = R; this.solids = placeSolids(R); this.half = R.size / 2; this.nc = Math.ceil(R.size / G); this.cells = []; for (let i = 0; i < R.trees.length; i += 5) { if (R.trees[i + 4] === 2) continue; const c = this.cell(R.trees[i], R.trees[i + 1]); (this.cells[c] ??= []).push(i); } this.cut(); }
  private cell(x: number, z: number) { const c = (v: number) => clamp(Math.floor((v + this.half) / G), 0, this.nc - 1); return c(z) * this.nc + c(x); }
  set(m: OffCamera) { if (m === this.mode) return; this.bl = this.snap ? 0 : 1; this.bp.copy(this.cam.position); this.bt.copy(this.tgt); this.bf = this.cam.fov; this.mode = m; }
  cut() { this.snap = true; this.bl = 0; this.look.chase.yaw = this.look.chase.pitch = 0; }
  cycle() { const o: OffCamera[] = ['chase', 'hood', 'cab', 'orbit']; this.set(o[(o.indexOf(this.mode) + 1) % o.length]); }
  resize(w: number, h: number) { const c = this.cam; c.aspect = w / h; if (w < h) c.setViewOffset(w, h, 0, h * 0.06, w, h); else c.clearViewOffset(); c.updateProjectionMatrix(); }
  private lens(v: number, minH: number) { return clamp(Math.max(v, 2 * Math.atan(Math.tan(minH * Math.PI / 360) / this.cam.aspect) * 180 / Math.PI), v, 76); }
  /** Push a point out of any trunk near it. */
  private clear(p: THREE.Vector3) {
    const R = this.R; if (!R) return; for (const b of this.solids) { const dx = p.x - b.x, dz = p.z - b.z; if (dx * dx + dz * dz > 120) continue; const c = Math.cos(b.yaw), s = Math.sin(b.yaw); let lx = c * dx - s * dz, lz = s * dx + c * dz; const ax = b.hx + 0.5 - Math.abs(lx), az = b.hz + 0.5 - Math.abs(lz); if (ax <= 0 || az <= 0 || p.y > b.y + b.h + 0.6) continue; if (ax < az) lx += lx < 0 ? -ax : ax; else lz += lz < 0 ? -az : az; p.x = b.x + c * lx + s * lz; p.z = b.z - s * lx + c * lz; }
    for (let pass = 0; pass < 2; pass++) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = this.cells[this.cell(p.x + a * G, p.z + b * G)]; if (!l) continue; for (const i of l) { if (this.fallen.has(i / 5)) continue; const dx = p.x - R.trees[i], dz = p.z - R.trees[i + 1], r = R.trees[i + 2] + 0.55, d = Math.hypot(dx, dz); if (d < r && d > 1e-4) { p.x = R.trees[i] + dx / d * r; p.z = R.trees[i + 1] + dz / d * r; } } }
  }
  update(dt: number, sim: OffSim, hood: readonly number[], look: { dx: number; dy: number; zoom: number; cycleCamera: boolean }) {
    if (look.cycleCamera && this.mode !== 'menu') this.cycle(); this.t += dt; this.fallen = sim.fallen;
    const s = sim.state, sp = s.spec, m = this.mode, L = this.look[m], tall = clamp((1.15 - this.cam.aspect) / 0.65), inside = m === 'cab' || m === 'hood', big = clamp((sp.mass - 2000) / 7000);
    if (look.dx || look.dy) this.idle = 0; else this.idle += dt; const k = inside ? 0.0032 : 0.005; L.yaw -= look.dx * k; L.pitch = clamp(L.pitch + look.dy * k * 0.8, inside ? -0.8 : -0.32, inside ? 0.7 : 1); L.zoom = clamp(L.zoom * Math.exp(-look.zoom * 0.12), 0.55, 2.2); if (inside) L.yaw = clamp(L.yaw, -2.2, 2.2);
    const moving = Math.abs(s.speed); if (m !== 'orbit' && this.idle > 2.2 && moving > 1) { const e = Math.exp(-dt * 1.1); L.yaw = Math.atan2(Math.sin(L.yaw), Math.cos(L.yaw)) * e; L.pitch *= e; }
    Q.set(s.quat.x, s.quat.y, s.quat.z, s.quat.w); P.set(s.pos.x, s.pos.y, s.pos.z); if (this.base.distanceToSquared(P) > 400) this.cut(); /* moved by the game, not driven */ F.set(0, 0, 1).applyQuaternion(Q); const hd = Math.atan2(F.x, F.z); let dh = Math.atan2(Math.sin(hd - this.head), Math.cos(hd - this.head)); this.head += this.snap ? dh : dh * (1 - Math.exp(-dt * (1.5 + Math.min(1.7, moving * 0.25)))); this.rise += (F.y - this.rise) * (this.snap ? 1 : 1 - Math.exp(-dt * 1.6));
    // the body bounces, the camera does not: height is followed more softly than the plan position
    if (this.snap) this.base.copy(P); else { this.base.x = P.x; this.base.z = P.z; this.base.y += (P.y - this.base.y) * (1 - Math.exp(-dt * 6)); }
    let fov = 50; const p = A, t = T;
    if (m === 'cab') { const e = sp.cabEye; p.set(e[0], e[1], e[2]).applyQuaternion(Q).add(P); const a = L.yaw, b = -0.1 - L.pitch; t.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)).applyQuaternion(Q).multiplyScalar(6).add(p); fov = this.lens(62, 46); }
    else if (m === 'hood') { p.set(hood[0], hood[1], hood[2]).applyQuaternion(Q).add(P); const a = L.yaw, b = -0.1 - L.pitch; t.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)).applyQuaternion(Q).multiplyScalar(6).add(p); fov = this.lens(60, 44); }
    else {
      let d: number, yw: number, pt: number; const ty = lerp(1.15, 1.75, big);
      if (m === 'chase') { d = lerp(lerp(7.4, 12.2, big), lerp(8.6, 13.4, big), tall) / L.zoom + Math.min(1.6, moving * 0.07); yw = this.head + Math.PI + 0.14 + L.yaw; pt = lerp(0.235, 0.3, tall) - clamp(this.rise, -0.35, 0.35) * 0.45 + L.pitch; fov = this.lens(50 + Math.min(7, moving * 0.35), 41); t.copy(this.base); t.y += ty + lerp(0.15, 0.35, tall); t.addScaledVector(B.set(Math.sin(this.head), 0, Math.cos(this.head)), lerp(0.9, 1.5, big)); }
      else if (m === 'orbit') { d = lerp(lerp(7.5, 12.5, big), lerp(10, 16, big), tall) / L.zoom; yw = L.yaw; pt = L.pitch; fov = this.lens(44, 36); t.copy(this.base); t.y += ty * 0.8; }
      else { d = lerp(lerp(7.2, 11.5, big), lerp(8.6, 14.2, big), tall); yw = hd + 0.66 + Math.sin(this.t * 0.06) * 0.3; pt = 0.13 + Math.sin(this.t * 0.045) * 0.05; fov = this.lens(40, 35); t.copy(this.base); t.y += ty * 0.85; }
      p.set(Math.sin(yw) * Math.cos(pt), Math.sin(pt), Math.cos(yw) * Math.cos(pt)).multiplyScalar(d).add(t); this.clear(p);
      // raise the eye until the line to the truck passes over the ground
      let need = sim.patch.heightAt(p.x, p.z) + 0.75 - p.y; for (let i = 1; i < 6; i++) { const u = i / 6; B.lerpVectors(t, p, u); need = Math.max(need, (sim.patch.heightAt(B.x, B.z) + 0.4 - B.y) / u); } need = clamp(need, 0, d * 0.9); this.lift += (need - this.lift) * (this.snap ? 1 : 1 - Math.exp(-dt * (need > this.lift ? 9 : 2))); p.y += this.lift;
    }
    const r = this.snap || inside ? 1 : 1 - Math.exp(-dt * (m === 'chase' ? 7 : 9)); if (!this.snap && !inside) { this.pos.x += s.vel.x * dt; this.pos.z += s.vel.z * dt; this.tgt.x += s.vel.x * dt; this.tgt.z += s.vel.z * dt; } // carried along with the truck, so speed does not stretch the lag
    this.pos.lerp(p, r); this.tgt.lerp(t, r); this.fov += (fov - this.fov) * (this.snap ? 1 : 1 - Math.exp(-dt * 4)); const c = this.cam; c.position.copy(this.pos); T.copy(this.tgt); let f = this.fov;
    if (this.bl > 0) { this.bl = Math.max(0, this.bl - dt / 0.7); const e = this.bl * this.bl * (3 - 2 * this.bl); c.position.lerp(this.bp, e); T.lerp(this.bt, e); f = lerp(f, this.bf, e); }
    if (!inside || this.bl > 0) { this.clear(c.position); const gy = Math.max(sim.patch.heightAt(c.position.x, c.position.z) + 0.45, this.water(c.position.x, c.position.z) + 0.35); if (c.position.y < gy) c.position.y = gy; }
    if (this.shake > 0.001) { this.shake *= Math.exp(-dt * 6); const q = this.shake * 0.05 * CALM * (inside ? 0.5 : 1); c.position.x += (Math.random() - 0.5) * q; c.position.y += (Math.random() - 0.5) * q; }
    UP.copy(Y); if (inside) UP.applyQuaternion(q1.identity().slerp(Q, 0.85)); M.lookAt(c.position, T, UP); c.quaternion.setFromRotationMatrix(M); if (Math.abs(c.fov - f) > 0.01) { c.fov = f; c.updateProjectionMatrix(); } c.updateMatrixWorld(); this.snap = false;
  }
  private water(x: number, z: number) { const R = this.R; if (!R) return -1e9; const i = clamp(Math.round((x + this.half) / R.cell), 0, R.n - 1), k = clamp(Math.round((z + this.half) / R.cell), 0, R.n - 1), w = R.water[k * R.n + i]; return w === w ? w : -1e9; }
}
