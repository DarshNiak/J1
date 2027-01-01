/** Sounds at a place: digging, pouring, impacts, broken utilities. Fed by bus events, gathered once a frame. */
import type { Bus, CameraMode, Listener, MachineState, Sim, Soil, V3 } from '../contracts';
import { DIG_LOOP, HIT, POUR_LOOP } from './bank';
import { clamp, smooth } from './dsp';
import { SPEC } from '../spec';
import { Loop, Mixer } from './mixer';
import { Tools } from './tools';

/** The ears ride on the camera. Until the view supplies one, they sit where that camera normally would. */
export class Ear {
  x = 0; y = 0; z = 0; rx = 1; rz = 0; width = 1;
  pan = 0; gain = 1; lp = 18000; dist = 0;
  place(s: MachineState, cam: CameraMode, seatDig: boolean, at?: Listener): void {
    if (at) {
      const h = Math.hypot(at.right.x, at.right.z); // flat part only: height is not left or right
      this.x = at.pos.x; this.y = at.pos.y; this.z = at.pos.z; this.width = 0.8;
      if (h > 0.01) { this.rx = at.right.x / h; this.rz = at.right.z / h; }
      return;
    }
    const q = s.quat; let fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y); const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    if (seatDig) { fx = -fx; fz = -fz; }
    const back = cam === 'cab' ? 0.3 : cam === 'bucket' ? -2 : 7.5;
    this.x = s.pos.x - fx * back; this.y = s.pos.y; this.z = s.pos.z - fz * back; this.rx = -fz; this.rz = fx; this.width = cam === 'orbit' || cam === 'menu' ? 0.35 : 0.8;
  }
  hear(p: V3): void {
    const dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, p.y - this.y, dz); this.dist = d;
    this.pan = clamp(((dx * this.rx + dz * this.rz) / (d + 2)) * this.width, -0.85, 0.85);
    this.gain = d < 12 ? 1 : (12 / d) ** 1.15; this.lp = 18000 / (1 + (d / 28) ** 1.4);
  }
}
class Follow { // event-fed level: fast up, slower down
  feed = 0; level = 0; pan = 0; lp = 15000; rate = 1;
  constructor(readonly loop: Loop, private up: number, private down: number) {}
  step(dt: number, target: number, t: number): void { this.level += (target - this.level) * Math.min(1, dt * (target > this.level ? this.up : this.down)); this.loop.set(this.level < 0.002 ? 0 : this.level, t, this.rate, this.lp, this.pan); this.feed = 0; }
}
export class World {
  ear = new Ear(); tools: Tools;
  live = false; // false in menus and while a site settles
  private dig = new Map<string, Follow>(); private pour = new Map<string, Follow>(); private digForce = 0;
  private pads: Record<'L' | 'R', V3> = { L: { x: 0, y: 0, z: 0 }, R: { x: 0, y: 0, z: 0 } };
  private bed: Follow; private scrape: Follow; private water: Follow; private buzz: Follow;
  private waterT = 0; private buzzT = 0; private waterAt: V3 = { x: 0, y: 0, z: 0 }; private buzzAt: V3 = { x: 0, y: 0, z: 0 };
  private lastHit = new Map<string, { t: number; g: number }>(); private now = 0; private clodT = 0; private groanT = 0; private bedFill = 0;
  constructor(private m: Mixer, bus: Bus, offs: (() => void)[]) {
    for (const n of new Set(Object.values(DIG_LOOP))) this.dig.set(n, new Follow(m.loop(n, 'fx'), 22, 6));
    for (const n of new Set(Object.values(POUR_LOOP))) this.pour.set(n, new Follow(m.loop(n, 'fx'), 20, 5));
    this.bed = new Follow(m.loop('pour_truck', 'fx'), 20, 5); this.scrape = new Follow(m.loop('scrape', 'fx'), 26, 9);
    this.water = new Follow(m.loop('water', 'fx'), 4, 0.8); this.buzz = new Follow(m.loop('buzz', 'fx'), 30, 6);
    const on: Bus['on'] = (k, f) => { const off = bus.on(k, (e) => { if (this.live) f(e); }); offs.push(off); return off; };
    on('dig', (e) => { const f = this.dig.get(DIG_LOOP[e.soil])!; f.feed += Math.max(1e-6, e.volume); this.digForce = Math.max(this.digForce, e.force); this.aim(f, e.pos); f.rate = e.tool === 'rear' ? 1.04 : 0.93; });
    on('spill', (e) => { const f = this.pour.get(POUR_LOOP[e.soil])!; f.feed += e.volume * 0.45; this.aim(f, e.pos); });
    on('land', (e) => this.land(e.pos, e.soil, e.volume, e.on === 'truck'));
    on('scrape', (e) => { const s = Math.abs(e.speed); this.scrape.feed = Math.max(this.scrape.feed, smooth(0.03, 1.6, s) * (HARD[e.soil] ?? 0.35)); this.scrape.rate = clamp(0.78 + s * 0.22, 0.78, 1.3); this.aim(this.scrape, e.pos); });
    on('impact', (e) => this.impact(e));
    on('stabTouch', (e) => { const p = this.ear; p.hear(this.pads[e.side]); this.m.play('pad', 'fx', 0.5 * p.gain, p.pan, 0.95 + Math.random() * 0.1, p.lp, 2); });
    on('cylinderStop', (e) => { const g = clamp(Math.abs(e.speed) / 0.5) ** 0.6; if (this.gate('stop' + e.joint, g, 0.25)) this.m.play('stop_thunk', 'machine', 0.1 + 0.38 * g, 0, 0.92 + Math.random() * 0.14, 20000, 2); });
    on('utilityStrike', (e) => {
      const p = this.ear; p.hear(e.pos);
      if (e.kind === 'buried_cable' || e.kind === 'lamp') { this.m.play('zap', 'fx', 0.75 * p.gain, p.pan, 1, p.lp, 5); this.buzzT = 4; this.buzzAt = { ...e.pos }; }
      else { this.m.play('hit_pipe', 'fx', 0.6 * p.gain, p.pan, 1, p.lp, 4); this.m.play('water_burst', 'fx', 0.8 * p.gain, p.pan, 1, p.lp, 5); this.waterT = 14; this.waterAt = { ...e.pos }; }
    });
    on('rollover', () => { this.m.play('crash', 'fx', 0.95, 0, 1, 20000, 5); this.m.play('glass', 'fx', 0.35, 0.2, 1, 20000, 4, this.m.ctx.currentTime + 0.12); });
    on('gear', (e) => this.gear(e.gear));
    this.tools = new Tools(m, this.ear, on, (soil, v, at) => { const f = this.pour.get(POUR_LOOP[soil])!; f.feed += v; this.aim(f, at); });
    on('seat', () => this.m.play('seat', 'machineIn', 0.3, 0, 1, 9000, 2));
  }
  private lastGear = 0;
  private gear(g: number): void {
    const shuttle = Math.sign(g) !== Math.sign(this.lastGear); this.lastGear = g;
    this.m.play(shuttle && g !== 0 ? 'clunk' : 'gear_click', 'machine', shuttle && g !== 0 ? 0.34 : 0.14, 0, 0.95 + Math.random() * 0.1, 20000, 2);
  }
  private aim(f: Follow, p: V3): void { const e = this.ear; e.hear(p); f.pan = e.pan; f.lp = Math.min(15000, e.lp); this.att.set(f, e.gain); }
  private att = new Map<Follow, number>();
  /** One of each kind per window, unless the new one is clearly louder. */
  private gate(k: string, g: number, win = 0.07): boolean { const l = this.lastHit.get(k); if (!l) { this.lastHit.set(k, { t: this.now, g }); return true; } if (this.now - l.t < win && g < l.g * 1.6) return false; l.t = this.now; l.g = g; return true; }
  private land(p: V3, soil: Soil, vol: number, truck: boolean): void {
    const f = this.pour.get(POUR_LOOP[soil])!, hollow = truck ? 1 - 0.75 * this.bedFill : 0;
    f.feed += vol * (1 - 0.6 * hollow); this.aim(f, p);
    if (truck) { this.bed.feed += vol * hollow; this.aim(this.bed, p); }
    if (vol > 0.004 && this.now > this.clodT) {
      const g = clamp(vol / 0.12) ** 0.5; this.clodT = this.now + 0.05 + 0.07 * Math.random();
      const e = this.ear; if (truck) this.m.play('bed_boom', 'fx', (0.1 + 0.5 * g) * e.gain * (0.35 + 0.65 * hollow), e.pan, 0.9 + Math.random() * 0.25, e.lp, 1);
      else this.m.play(soil === 'rock' || soil === 'concrete' ? 'hit_stone' : 'clod', 'fx', (0.07 + 0.4 * g) * e.gain, e.pan, 0.85 + Math.random() * 0.35, e.lp, 1);
    }
  }
  private impact(e: { pos: V3; energy: number; a: string; b: string; kind?: keyof typeof HIT }): void {
    const g = clamp(Math.log10(Math.max(1, e.energy) / 3) / 3.5) ** 1.5; if (g < 0.02) return;
    const mat = e.kind ? HIT[e.kind] : e.b === 'ground' ? 'hit_ground' : 'hit_steel';
    if (!this.gate(mat, g)) return;
    const p = this.ear; p.hear(e.pos);
    const out = 'fx' as const, rate = (1.14 - 0.24 * g) * (0.95 + Math.random() * 0.1), lp = Math.min(p.lp, 1800 + 15000 * g), pr = g > 0.5 ? 3 : 2;
    this.m.play(mat, out, 1.25 * g * p.gain, p.pan, rate, lp, pr);
    if (e.a !== 'prop' && e.kind && g > 0.12) this.m.play('hit_steel', out, 0.4 * g * p.gain, p.pan, rate * 1.05, lp, 1); // our own steel answers
    if (e.a === 'machine' && !e.kind && g > 0.3) this.m.play('crash', out, 0.35 * (g - 0.3) * p.gain, p.pan, 1.2, 6000, 2);
    if ((e.kind === 'car' || e.kind === 'house' || e.kind === 'lamp') && g > 0.45) this.m.play('glass', out, 0.5 * g * p.gain, p.pan, rate, p.lp, 2, this.m.ctx.currentTime + 0.04);
  }
  update(dt: number, sim: Sim, cam: CameraMode, t: number, at?: Listener): void {
    const s = sim.state; this.now += dt;
    this.ear.place(s, cam, s.seat === 'dig', at);
    if (this.live) this.tools.update(dt, sim, t);
    const q = s.quat, lx = 1 - 2 * (q.y * q.y + q.z * q.z), lz = 2 * (q.x * q.z - q.w * q.y), L = this.pads.L, R = this.pads.R, st = SPEC.stabilizer; // +X is the machine's left, and +Z runs forward at right angles to it
    const bx = s.pos.x - lz * st.z, bz = s.pos.z + lx * st.z; L.x = bx + lx * st.x; L.z = bz + lz * st.x; R.x = bx - lx * st.x; R.z = bz - lz * st.x; L.y = R.y = s.pos.y;
    this.bedFill = 0; for (const p of sim.props) if (p.def.kind === 'truck') this.bedFill = Math.max(this.bedFill, clamp(p.loadVolume / 5));
    const force = clamp(this.digForce / 45000), inv = 1 / Math.max(dt, 0.008);
    for (const f of this.dig.values()) { const q = f.feed > 0 ? clamp(f.feed * inv / 0.16) ** 0.45 : 0; f.step(dt, (f.feed > 0 ? 1.15 * (0.25 + 0.45 * q + 0.4 * force) : 0) * (this.att.get(f) ?? 1), t); }
    for (const f of this.pour.values()) f.step(dt, (f.feed > 0 ? 0.75 * clamp(f.feed * inv / 0.5) ** 0.45 : 0) * (this.att.get(f) ?? 1), t);
    this.bed.step(dt, (this.bed.feed > 0 ? 0.8 * clamp(this.bed.feed * inv / 0.5) ** 0.45 : 0) * (this.att.get(this.bed) ?? 1), t);
    this.scrape.step(dt, this.scrape.feed * (this.att.get(this.scrape) ?? 1), t);
    this.waterT = Math.max(0, this.waterT - dt); this.buzzT = Math.max(0, this.buzzT - dt);
    if (this.waterT > 0) this.aim(this.water, this.waterAt); if (this.buzzT > 0) this.aim(this.buzz, this.buzzAt);
    this.water.step(dt, this.waterT > 0 ? 0.5 * (this.att.get(this.water) ?? 1) * clamp(this.waterT / 5, 0.25) : 0, t);
    this.buzz.step(dt, this.buzzT > 0 && Math.sin(this.now * 23) + Math.sin(this.now * 7.3) > -0.9 ? 0.36 * (this.att.get(this.buzz) ?? 1) : 0, t);
    // steel complains when the arm is stalled against hard ground
    if (this.live && s.hyd.relief && this.digForce > 18000 && this.now > this.groanT) { this.groanT = this.now + 1.6 + Math.random() * 2.5; this.m.play('groan', 'machine', 0.26, 0, 0.85 + Math.random() * 0.3, 20000, 2); }
    this.digForce *= Math.exp(-dt * 8);
  }
  /** the engine thins out with distance by the same law as everything else */
  machineGain(p: V3): number { this.ear.hear(p); return this.ear.gain; }
  hush(): void { this.tools.hush(); this.waterT = this.buzzT = 0; this.digForce = 0; this.lastGear = 0; }
}
const HARD: Partial<Record<Soil, number>> = { rock: 1, concrete: 1, asphalt: 0.8, gravel: 0.55 };
