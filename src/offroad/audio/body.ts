/** Everything that is bolted to, hung under, lashed on or brushing past the truck: springs, frame, load, branches, blows. Winch too. */
import type { V3 } from '../../contracts';
import type { OffBus, OffControls, OffSim, RigState } from '../contracts';
import { clamp, smooth } from '../../audio/dsp';
import { Loop, Mixer } from '../../audio/mixer';
import type { Ear, Land } from './land';

const MAT = { tree: 'hit_wood', rock: 'hit_stone', prop: 'hit_steel', ground: 'hit_ground' } as const;
const CROWN = [0.14, 0.1, 0.55, 0.04]; // how far branches reach, per metre of height
export class Body {
  live = false; /** 0..1 how rough the ride is */ shake = 0;
  private id = ''; private last: V3 = { x: 0, y: 0, z: 0 }; private comp: number[] = []; private vel: number[] = []; private air: number[] = []; private cool: number[] = [];
  private twist = 0; private bend = 0; private lash = 0; private creakT = 0; private strapT = 0; private twigT = 0; private now = 0; private hits = new Map<string, { t: number; g: number }>();
  private trim: Loop; private brush: Loop; private wade: Loop; private motor: Loop; private cable: Loop;
  private brushed = 0; private brushPan = 0; private heavy = 1; private spatT = 0; private soaked = -9;
  private pull = 0; private line = 0; private tick = 0; private slow = 0; private fallenAt: ReadonlySet<number> | null = null; private sim: OffSim | null = null;
  constructor(private m: Mixer, off: OffBus, private ear: Ear, private land: Land, offs: (() => void)[]) {
    this.trim = m.loop('trim', 'machineIn', 0.07); this.brush = m.loop('branches', 'fx', 0.07); this.wade = m.loop('wade', 'fx', 0.14); this.motor = m.loop('winch_motor', 'machine', 0.06); this.cable = m.loop('cable', 'fx', 0.12);
    const on: OffBus['on'] = (k, f) => { const o = off.on(k, (e) => { if (this.live) f(e); }); offs.push(o); return o; }, R = Math.random;
    on('off:hit', (e) => this.hit(e.pos, e.energy, e.what));
    on('off:splash', (e) => { const on = this.now - this.soaked < 1.4, g = smooth(0.4, 7, Math.abs(e.speed)) * (on ? 0.4 : 1), p = ear.hear(e.pos); this.soaked = this.now; /* going in is the event; ploughing on is mostly the wade loop */ if (this.gate('splash', on ? g : 9, on ? 0.6 + 0.5 * R() : 0.2)) m.play('splash', 'fx', (0.14 + 0.7 * g) * p.gain, p.pan, (1.2 - 0.35 * g) * (0.95 + 0.1 * R()), Math.min(p.lp, 3500 + 12000 * g), 3); });
    on('off:mud', (e) => { const g = clamp(e.amount); if (g < 0.02 || this.now < this.spatT) return; this.spatT = this.now + 0.12 + 0.2 * R(); const p = ear.hear(e.pos); m.play('mud_spat', 'fx', (0.06 + 0.3 * g ** 0.6) * p.gain, p.pan, 0.85 + 0.35 * R(), p.lp, 1); });
    on('off:treeSnap', (e) => {
      const p = ear.hear(e.pos), h = land.region?.trees[e.index * 5 + 3] ?? 7, big = clamp(h / 9, 0.3, 1.2), rate = clamp(1.35 - 0.35 * big, 0.85, 1.3) * (0.96 + 0.08 * R()), t = m.ctx.currentTime;
      m.play('tree_crack', 'fx', (0.35 + 0.45 * big) * p.gain, p.pan, rate, p.lp, 4); if (h > 2.5) m.play('tree_fall', 'fx', (0.25 + 0.5 * big) * p.gain, p.pan, rate, p.lp, 3, t + 0.22);
    });
    on('off:winch', (e) => {
      const s = this.sim?.state; if (!s) return; const q = ear.hear(e.what === 'snap' ? s.winch.from : s.winch.to);
      if (e.what === 'snap') { m.play('cable_snap', 'fx', 0.95 * q.gain, q.pan, 1, 20000, 5); this.pull = 0; } else m.play('shackle', 'fx', (e.what === 'attach' ? 0.42 : 0.3) * Math.max(0.45, q.gain), q.pan, e.what === 'attach' ? 1 : 1.15, q.lp, 3);
      if (e.what === 'release') this.pull = 0;
    });
    on('off:cargoLost', () => { const t = m.ctx.currentTime; m.play('strap_snap', 'fx', 0.6, 0.1, 1, 20000, 4); m.play('hit_wood', 'fx', 0.6, 0.15, 0.8, 9000, 3, t + 0.4); });
    on('off:rollover', () => { const t = m.ctx.currentTime; m.play('crash', 'fx', 0.9, 0, 1, 20000, 5); m.play('glass', 'fx', 0.32, 0.2, 1, 20000, 4, t + 0.15); m.play('hit_ground', 'fx', 0.8, -0.1, 0.8, 20000, 4, t + 0.05); });
    on('off:enter', () => m.play('door', 'machineIn', 0.42, -0.2, 1, 9000, 3));
  }
  private gate(k: string, g: number, win: number): boolean { const l = this.hits.get(k); if (l && this.now - l.t < win && g < l.g * 1.6) return false; if (l) { l.t = this.now; l.g = g; } else this.hits.set(k, { t: this.now, g }); return true; }
  private hit(pos: V3, energy: number, what: keyof typeof MAT): void {
    const g = clamp(Math.log10(Math.max(1, energy) / 60) / 3.4) ** 1.6; if (g < 0.02 || !this.gate(what, g, 0.1)) return;
    const m = this.m, p = this.ear.hear(pos), rate = (1.12 - 0.3 * g) * (0.95 + 0.1 * Math.random()), lp = Math.min(p.lp, 1800 + 15000 * g), t = m.ctx.currentTime;
    m.play(MAT[what], 'fx', 1.15 * g * p.gain, p.pan, rate, lp, g > 0.5 ? 4 : 2); if (g < 0.12) return;
    m.play(what === 'ground' ? 'susp_stop' : 'hit_sheet', 'fx', 0.5 * g * p.gain, p.pan, rate * (this.heavy > 1 ? 0.8 : 1), lp, 2); // our own panels and frame answer
    if (g > 0.55) m.play('crash', 'fx', 0.8 * (g - 0.5) * p.gain, p.pan, 1.05, lp, 3); if (g > 0.75) m.play('glass', 'fx', 0.35 * g * p.gain, p.pan, 1, lp, 2, t + 0.05);
  }
  private reset(s: RigState): void { this.id = s.spec.id; this.comp.length = 0; this.vel.length = 0; this.air.length = 0; this.cool.length = 0; this.twist = this.bend = this.lash = this.shake = 0; this.heavy = s.spec.class === 'scout' ? 0.75 : 1.15; this.line = s.winch.length; this.pull = 0; }
  update(dt: number, sim: OffSim, c: OffControls, t: number, inCab: boolean, lp: number): void {
    this.sim = sim; this.now += dt; const s = sim.state, m = this.m, q = s.quat, W = s.wheels, R = Math.random, speed = Math.abs(s.speed), H = this.heavy, near = this.ear.hear(s.pos).gain, mid = this.ear.pan;
    if (s.spec.id !== this.id || Math.hypot(s.pos.x - this.last.x, s.pos.y - this.last.y, s.pos.z - this.last.z) > 2 + 60 * dt) this.reset(s);
    this.last.x = s.pos.x; this.last.y = s.pos.y; this.last.z = s.pos.z;
    const lx = 1 - 2 * (q.y * q.y + q.z * q.z), lz = 2 * (q.x * q.z - q.w * q.y), fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    // ---- springs: each hub's height in the truck's own frame, which is how the Sim gives it
    const rest = (s.spec.mass * 9.81) / Math.max(1, W.length); const edge = H > 1 ? 0.075 : 0.14; let rough = 0, wet = 0, deep = 0; // a step in spring speed big enough to hear: what the real Sim gives on tracks
    for (let i = 0; i < W.length; i++) {
      const w = W[i], y = w.pos.y, first = this.comp[i] === undefined, v = first ? 0 : (y - this.comp[i]) / dt, j = first ? 0 : Math.abs(v - this.vel[i]), air = this.air[i] ?? 0;
      rough += j; this.cool[i] = (this.cool[i] ?? 0) - dt; if (w.water > 0.03) { wet++; deep += w.water; }
      const landed = w.contact && air > 0.09 ? clamp(air / 0.5) : 0, g = Math.max(clamp((j - edge) / (edge * 8)), 0.75 * landed), over = clamp((w.load / rest - 2.6) / 2.2);
      if (this.cool[i] <= 0 && (g > 0.05 || over > 0.05)) {
        const pan = clamp(mid + (i % 2 ? 0.25 : -0.25) * (this.ear.rx * lx + this.ear.rz * lz > 0 ? -1 : 1), -0.9, 0.9); this.cool[i] = 0.16 + 0.12 * R();
        m.play('susp', 'machine', (0.07 + 0.5 * g) * H, pan, (0.9 + 0.2 * R()) * (H > 1 ? 0.84 : 1.12), 2500 + 12000 * g, g > 0.4 ? 3 : 1); if (over > 0.05 && this.gate('stop', over, 0.3)) m.play('susp_stop', 'machine', (0.16 + 0.5 * over) * H, pan, H > 1 ? 0.85 : 1.1, 15000, 3);
      }
      this.air[i] = w.contact ? 0 : air + dt; this.comp[i] = y; this.vel[i] = v;
    }
    rough = clamp(rough / Math.max(1, W.length) / (edge * 1.7)); this.shake += (rough - this.shake) * Math.min(1, dt * (rough > this.shake ? 9 : 3)); const shake = this.shake;
    this.trim.set((inCab ? 0.24 : 0.07 * near) * smooth(0.06, 0.9, shake), t, 0.85 + 0.35 * shake, inCab ? 9000 : 5000, inCab ? 0.1 : mid);
    // ---- the frame twists when front and back axles lean apart
    const n = W.length; if (n >= 4) {
      const tw = (this.comp[0] - this.comp[1]) / (2 * s.spec.axles[0].halfTrack) - (this.comp[n - 2] - this.comp[n - 1]) / (2 * s.spec.axles[s.spec.axles.length - 1].halfTrack), d = Math.abs(tw - this.twist); this.twist = tw;
      if (d < 0.3) { this.bend += d * (0.3 + 3 * Math.min(0.4, Math.abs(tw))); this.lash += d + shake * dt * 0.25; }
      if (this.bend > 0.085 && this.now > this.creakT) { this.bend = 0; this.creakT = this.now + 0.9 + 1.6 * R(); m.play('frame_creak', 'machine', (0.1 + 0.55 * Math.min(0.4, Math.abs(tw))) * H, mid + 0.2 * (R() - 0.5), (0.85 + 0.25 * R()) * (H > 1 ? 0.88 : 1.25), 7000, 2); }
      if (this.lash > 0.28) { this.lash = 0; if (s.cargo.length && this.now > this.strapT) { this.strapT = this.now + 1 + 2 * R(); m.play(R() < 0.55 ? 'strap' : 'timber_creak', 'machine', 0.16 + 0.1 * R(), mid, 0.85 + 0.25 * R(), 7000, 1); } }
    }
    // ---- wading
    wet /= Math.max(1, n); this.wade.set(wet * near * (0.1 + 0.55 * smooth(0.1, 0.9, deep / Math.max(1, n))) * smooth(0.15, 3.5, speed), t, 0.75 + 0.07 * Math.min(6, speed), Math.min(lp, 2200 + 900 * speed), mid);
    // ---- branches along the sides
    let rub = 0, side = 0; const r = this.land.region, hx = s.spec.axles[0].halfTrack + 0.2, hz = Math.abs(s.spec.axles[0].z) + 1;
    if (r && speed > 0.25) this.land.near(s.pos.x, s.pos.z, hz + 3, (i) => {
      const k = i * 5, dx = r.trees[k] - s.pos.x, dz = r.trees[k + 1] - s.pos.z, a = dx * lx + dz * lz, b = dx * fx + dz * fz, gap = Math.hypot(Math.max(0, Math.abs(a) - hx), Math.max(0, Math.abs(b) - hz)), reach = Math.min(2.2, r.trees[k + 3] * CROWN[r.trees[k + 4]]);
      if (gap < reach && !sim.fallen.has(i)) { const o = (1 - gap / reach) ** 0.7; rub += o; side += o * Math.sign(a); }
    });
    this.brushed += (clamp(rub) - this.brushed) * Math.min(1, dt * (rub > this.brushed ? 14 : 6)); if (rub > 0) this.brushPan = clamp(mid + 0.5 * (side / rub) * (this.ear.rx * lx + this.ear.rz * lz), -0.85, 0.85);
    const scrape = this.brushed * smooth(0.25, 5, speed); this.brush.set(0.42 * scrape * near, t, 0.8 + 0.05 * Math.min(8, speed), Math.min(lp, 9000), this.brushPan);
    if (scrape > 0.15 && (this.twigT -= dt * speed) < 0) { this.twigT = 1 + 3.5 * R(); m.play('twig', 'fx', (0.1 + 0.2 * scrape * R()) * near, this.brushPan, 0.8 + 0.5 * R(), lp, 1); }
    // ---- winch
    const w = s.winch, T = w.on && !w.snapped ? clamp(w.tension / s.spec.winch.pull, 0, 1.3) : 0, moved = Math.abs(w.length - this.line) / dt; this.line = w.length;
    this.slow += (clamp(moved / 0.25) - this.slow) * Math.min(1, dt * 5); const run = w.on && s.engineOn && c.winch !== 0 ? 1 : 0, stall = smooth(0.7, 1, T) * (1 - this.slow);
    this.motor.set(run * (0.2 + 0.2 * T), t, (c.winch < 0 ? 1.15 : 1.08 - 0.5 * Math.min(1, T) - 0.14 * stall) * (H > 1 ? 0.8 : 1.1) * (1 + 0.012 * Math.sin(this.now * 19) * T), 2600 + 3500 * (1 - T), mid);
    const a = this.ear.hear(w.from); this.cable.set(w.on ? 0.34 * smooth(0.12, 0.95, T) ** 1.3 * Math.max(0.5, a.gain) : 0, t, 0.5 + 0.85 * Math.sqrt(Math.min(1.2, T)), 1800 + 6000 * T, a.pan);
    const dT = T - this.pull; this.tick += Math.abs(dT) * 1.6 + run * T * dt * 0.7; if (T > 0.25 && this.tick > 0.55) { this.tick = -0.5 * R(); m.play('strand', 'fx', (0.07 + 0.24 * T) * a.gain, a.pan, 0.75 + 0.6 * T * (0.85 + 0.3 * R()), 12000, 2); }
    if (w.on && this.pull > 0.14 && T < 0.03) { if (this.gate('slack', 1, 0.8)) m.play('cable_slack', 'fx', 0.34 * a.gain, a.pan, 0.9 + 0.2 * R(), 9000, 2); this.pull = 0; } else this.pull = Math.max(T, this.pull - dt * 0.5);
  }
}
