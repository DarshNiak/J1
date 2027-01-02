/** The job in hand: what to do next, where it is, and when it is done. No screens here, so tests can play it. */
import type { Quat, V3 } from '../../contracts';
import type { OffSim, Place, Region } from '../contracts';
import { WAYS } from '../region';
import { specOf } from './economy';
import { headingOf } from './hud';
import { START, type Crate, type OffSave } from './save';
import { MISSIONS, RUNS, delivery, type Mission, type Say, type Spot } from './story';

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
export interface Goal { x: number; z: number; text: string; title: string }
export interface Prompt { id: string; text: string; note?: string; /** advice, not a button */ tip?: boolean; run(): void }
export interface Notes { say(s: Say): void; done(m: Mission, pay: number): void; step(): void; sound(s: 'success' | 'error' | 'buy' | 'star'): void }

export class Work {
  mission: Mission | null = null;
  constructor(readonly sim: OffSim, public save: OffSave, private n: Notes) {}
  place(id: string): Place { return this.sim.region.places.find((p) => p.id === id)!; }
  spot(s: Spot): { x: number; z: number; r: number; name: string } { return typeof s === 'string' ? this.place(s) : s; }
  find(id: string): Mission | null { const m = /^run-(\d+)$/.exec(id); if (!m) return MISSIONS.find((q) => q.id === id) ?? null; const i = Number(m[1]), q = delivery(i, 0); return delivery(i, dist(this.place(q.cargo!.from), this.place(q.cargo!.to))); }
  get next(): Mission | null { return MISSIONS.find((m) => !this.save.done.includes(m.id)) ?? null; }
  /** Four runs at a time; finishing one moves the board on. */
  get runs(): Mission[] { return this.save.done.includes('mast') ? [0, 1, 2, 3].map((i) => this.find(`run-${(this.save.runs * 3 + i) % RUNS}`)!) : []; }

  // ---------- trucks ----------
  /** Where each truck really is: the sim knows better than the save. */
  where(id: string): { pos: V3; quat: Quat; cargo: string[] } | null { if (id === this.save.active) return this.sim.state; return this.sim.vehicles.find((v) => v.id === id) ?? null; }
  collect() {
    const s = this.save, st = this.sim.state; for (const id of Object.keys(s.trucks)) { const w = this.where(id), t = s.trucks[id]; if (!w) continue; t.x = w.pos.x; t.z = w.pos.z; t.yaw = headingOf(w.quat); const p = id === s.active ? st : this.sim.vehicles.find((v) => v.id === id)!; t.fuel = p.fuel; t.damage = p.damage; }
    for (const c of s.job?.crates ?? []) { const p = this.sim.props.find((q) => q.def.id === c.id); if (p) { c.x = p.pos.x; c.z = p.pos.z; c.yaw = headingOf(p.quat); } c.on = Object.keys(s.trucks).find((id) => this.where(id)?.cargo.includes(c.id)) ?? null; }
  }
  /** Puts the whole valley as the save has it. Loaded trucks come back loaded. */
  rebuild(ground?: Uint8Array, region: Region = this.sim.region) {
    const s = this.save, fleet = Object.keys(s.trucks).map((id) => { const t = s.trucks[id]; return { id, spec: specOf(id, t), x: t.x, z: t.z, yaw: t.yaw, fuel: t.fuel, damage: t.damage }; }), crates = s.job?.crates ?? [];
    this.sim.load(region, fleet, s.active, ground); this.mission = s.job ? this.find(s.job.id) : null;
    for (const c of crates) { this.sim.addProp({ id: c.id, kind: c.kind, x: c.x, z: c.z, yaw: c.yaw }); if (c.on && !this.sim.strap(c.id, c.on)) c.on = null; }
  }
  /** Sets a truck down somewhere else, load and all, whoever is driving it. */
  put(id: string, at: { x: number; z: number; yaw: number }) { this.sim.moveVehicle(id, at); }
  /** Fuel and damage can only be set from the driving seat: hop in, do it, hop back. */
  tend(id: string, f: () => void) { const me = this.save.active; if (id !== me) this.sim.enter(id); f(); if (id !== me) this.sim.enter(me); this.collect(); }
  mayDrive(id: string) { if (this.save.owned.includes(id)) return true; const m = this.mission, st = m && this.save.job ? m.steps[this.save.job.step] : null; return !!st && 'vehicle' in st && st.vehicle === id; }

  // ---------- jobs ----------
  take(m: Mission) {
    this.drop(); this.mission = m; const crates: Crate[] = [];
    if (m.cargo) for (let i = 0; i < m.cargo.n; i++) { const p = this.stack(m.cargo.from, i); crates.push({ id: `${m.id}-${this.save.runs}-${i}`, kind: m.cargo.kind, x: p.x, z: p.z, yaw: 0, on: null }); this.sim.addProp({ id: crates[i].id, kind: m.cargo.kind, x: p.x, z: p.z, yaw: 0 }); }
    this.save.job = { id: m.id, step: 0, delivered: 0, crates }; this.save.route = []; for (const q of m.brief) this.n.say(q);
  }
  /** Crates wait in a row on the far side of the pad, clear of the gate. */
  private stack(from: string, i: number) { const p = this.place(from), k = from === 'sawmill' ? 1 : -1; return { x: p.x - 5 + i * 3.2, z: p.z + k * 4 }; }
  /** Gives the job up. Nothing is owed. */
  drop() { for (const c of this.save.job?.crates ?? []) { if (this.sim.state.cargo.includes(c.id)) this.sim.unstrap(c.id); this.sim.removeProp(c.id); } this.save.job = null; this.mission = null; }
  /** Crates that are neither on a truck nor anywhere near where they started. */
  lost(): Crate[] { const m = this.mission; if (!m?.cargo) return []; const from = this.place(m.cargo.from); return this.save.job!.crates.filter((c) => !Object.keys(this.save.trucks).some((id) => this.where(id)?.cargo.includes(c.id)) && dist(this.crateAt(c), from) > from.r + 6); }
  reload() { const m = this.mission!; for (const c of this.lost()) { this.sim.removeProp(c.id); const p = this.stack(m.cargo!.from, this.save.job!.crates.indexOf(c)); c.x = p.x; c.z = p.z; c.yaw = 0; this.sim.addProp({ id: c.id, kind: c.kind, x: p.x, z: p.z, yaw: 0 }); } }
  private crateAt(c: Crate) { return this.sim.props.find((p) => p.def.id === c.id)?.pos ?? c; }
  private loose() { const on = this.sim.state.cargo; return (this.save.job?.crates ?? []).filter((c) => !on.includes(c.id)).map((c) => ({ c, at: this.crateAt(c) })).sort((a, b) => dist(a.at, this.sim.state.pos) - dist(b.at, this.sim.state.pos)); }
  private get beds() { return this.sim.state.spec.bed?.slots ?? 0; }

  goal(): Goal | null {
    const j = this.save.job, m = this.mission; if (!j || !m) return null; const s = m.steps[j.step], title = m.title, to = (q: { x: number; z: number }, text: string): Goal => ({ x: q.x, z: q.z, text, title });
    if (s.do === 'reach') return to(this.spot(s.at), s.text); if (s.do === 'scout') return to(this.place(s.tower), s.text); if (s.do === 'enter') return to(this.where(s.vehicle)!.pos, s.text);
    if (s.do === 'free') return to(s.vehicle === this.save.active ? this.exit(s.from) : this.where(s.vehicle)!.pos, s.text);
    if (s.do === 'bring') return s.vehicle === this.save.active ? to(this.place(s.to), s.text) : to(this.where(s.vehicle)!.pos, 'Get back in the Moose');
    if (!this.beds) { const id = this.save.owned.find((q) => START[q].spec === 'moose') ?? 'moose'; return to(this.where(id)!.pos, 'Fetch the Moose. This needs a flat bed'); }
    const l = this.loose(), on = this.sim.state.cargo.length, near = l[0] && dist(l[0].at, this.sim.state.pos) < 60; if (l.length && on < this.beds && (!on || near)) return to(l[0].at, on ? `Load the next one, ${on} on board` : `Load ${m.cargo!.name.toLowerCase()} at the ${this.place(m.cargo!.from).name}`);
    return to(this.place(m.cargo!.to), `Take ${m.cargo!.name.toLowerCase()} to ${this.place(m.cargo!.to).name}`);
  }
  /** The nearest named way just outside a bog, as something to aim the winch at. */
  private exit(c: { x: number; z: number; r: number }) { const p = this.sim.state.pos; let b = { x: c.x, z: c.z - c.r }, d = 1e9; for (const w of WAYS) for (const q of w.line) { const e = Math.hypot(q[0] - c.x, q[1] - c.z); if (e > c.r + 2 && e < c.r + 14) { const k = Math.hypot(q[0] - p.x, q[1] - p.z); if (k < d) { d = k; b = { x: q[0], z: q[1] }; } } } return b; }

  /** What the action button does here, most wanted first. */
  prompt(): Prompt | null {
    const st = this.sim.state, m = this.mission, j = this.save.job; if (Math.abs(st.speed) > 0.9) return null;
    if (m?.cargo && j) {
      const to = this.place(m.cargo.to), on = st.cargo.filter((id) => j.crates.some((c) => c.id === id)); if (on.length && dist(to, st.pos) < to.r + 4) return { id: 'unload', text: `Unload ${m.cargo.name.toLowerCase()}`, run: () => { for (const id of on) { this.sim.unstrap(id); this.sim.removeProp(id); j.delivered++; } j.crates = j.crates.filter((c) => !on.includes(c.id)); this.n.sound('success'); } };
      const l = this.loose()[0]; if (l && this.beds > st.cargo.length && this.reach(l.at) < 7.2) return { id: 'load', text: `Load ${m.cargo.name.toLowerCase()}`, note: `${st.cargo.length} of ${this.beds} on the bed`, run: () => { const ok = this.sim.strap(l.c.id); this.n.sound(ok ? 'buy' : 'error'); if (!ok) this.n.say({ who: 'wilk', text: 'The crane cannot reach it from there. Pull up alongside.' }); } };
    }
    const v = this.sim.vehicles.filter((q) => this.mayDrive(q.id)).sort((a, b) => dist(a.pos, st.pos) - dist(b.pos, st.pos))[0];
    if (v && dist(v.pos, st.pos) < 15) return { id: 'enter', text: `Climb into the ${v.spec.name}`, run: () => this.enter(v.id) };
    const t = this.sim.region.places.find((p) => p.kind === 'watchtower' && dist(p, st.pos) < p.r + 4 && !this.save.scouted.includes(p.id)); if (t) return { id: 'scout', text: `Climb the ${t.name}`, note: 'Uncovers the map around it', run: () => { this.save.scouted.push(t.id); this.n.sound('star'); this.scouted?.(t); } };
    return null;
  }
  /** How far the crane has to reach: from the middle of the bed, as the sim measures it (it gives up at 7.5 m). */
  reach(p: { x: number; z: number }): number { const st = this.sim.state, c = st.spec.bed?.c; if (!c) return Infinity; const { x, y, z, w } = st.quat; return dist(p, { x: st.pos.x + c[0] * (1 - 2 * (y * y + z * z)) + c[1] * 2 * (x * y - w * z) + c[2] * 2 * (x * z + w * y), z: st.pos.z + c[0] * 2 * (x * z - w * y) + c[1] * 2 * (y * z + w * x) + c[2] * (1 - 2 * (x * x + y * y)) }); }
  /** Near the load but with the wrong end towards it. */
  tip(): Prompt | null {
    const st = this.sim.state, l = this.mission?.cargo ? this.loose()[0] : undefined; if (!l || !this.beds || st.cargo.length >= this.beds || Math.abs(st.speed) > 0.9 || this.reach(l.at) < 7.2 || this.reach(l.at) > 16) return null;
    return { id: 'back', text: 'Back up to the load', note: 'The crane is on the bed', tip: true, run() {} };
  }
  /** Metres of road from here to the nearest fuel, the pump or the Yard, by the named ways. */
  toFuel(): number {
    const pts: [number, number][] = [], link: [number, number][][] = [], join = (a: number, b: number) => { const d = Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]); link[a].push([b, d]); link[b].push([a, d]); };
    for (const w of WAYS) w.line.forEach((p, i) => { pts.push(p); link.push([]); if (i) join(pts.length - 1, pts.length - 2); }); let n = 0;
    for (const w of WAYS) { for (const e of [n, n + w.line.length - 1]) for (let j = 0; j < pts.length; j++) if ((j < n || j >= n + w.line.length) && Math.hypot(pts[j][0] - pts[e][0], pts[j][1] - pts[e][1]) < 22) join(e, j); n += w.line.length; }
    const near = (p: { x: number; z: number }) => { let b = 0, d = 1e9; pts.forEach((q, i) => { const e = Math.hypot(q[0] - p.x, q[1] - p.z); if (e < d) { d = e; b = i; } }); return b; };
    const D = pts.map(() => 1e9), open = new Set([near(this.place('fuel')), near(this.place('garage'))]); for (const i of open) D[i] = 0;
    while (open.size) { let b = -1; for (const i of open) if (b < 0 || D[i] < D[b]) b = i; open.delete(b); for (const [j, d] of link[b]) if (D[b] + d < D[j]) { D[j] = D[b] + d; open.add(j); } }
    const here = this.sim.state.pos, i = near(here); return D[i] + Math.hypot(pts[i][0] - here.x, pts[i][1] - here.z);
  }
  scouted: ((t: Place) => void) | null = null;
  enter(id: string): boolean { if (!this.sim.enter(id)) { this.n.sound('error'); this.n.say({ who: 'dev', text: 'Too far to jump. Park closer.' }); return false; } this.save.active = id; return true; }

  update() {
    const j = this.save.job, m = this.mission; if (!j || !m) return; const s = m.steps[j.step], p = this.sim.state.pos; let ok = false;
    if (s.do === 'reach') { const q = this.spot(s.at); ok = dist(q, p) < q.r + 2; } else if (s.do === 'scout') ok = this.save.scouted.includes(s.tower) && dist(this.place(s.tower), p) < this.place(s.tower).r + 12;
    else if (s.do === 'enter') ok = this.save.active === s.vehicle; else if (s.do === 'free') ok = dist(s.from, this.where(s.vehicle)!.pos) > s.from.r; else if (s.do === 'bring') { const q = this.place(s.to); ok = this.save.active === s.vehicle && dist(q, p) < q.r + 2; } else ok = j.delivered >= m.cargo!.n;
    if (!ok) return; for (const q of s.say ?? []) this.n.say(q); if (++j.step < m.steps.length) { this.n.step(); return; }
    const before = this.save.done.includes(m.id); this.save.cash += m.pay; if (m.delivery) this.save.runs++; else if (!before) this.save.done.push(m.id); this.save.job = null; this.mission = null; this.save.route = []; for (const q of m.done) this.n.say(q); this.n.done(m, m.pay);
  }
  /** Somewhere sound to stand near here: on a named way, dry and firm. */
  safe(p: { x: number; z: number }): { x: number; z: number; yaw: number } {
    const r = this.sim.region; let b = { x: r.spawn.x, z: r.spawn.z, yaw: r.spawn.yaw }, d = 1e9;
    for (const w of WAYS) for (let i = 0; i + 1 < w.line.length; i++) { const [x, z] = w.line[i], e = Math.hypot(x - p.x, z - p.z); if (e >= d) continue; const v = Math.round((z + r.size / 2) / r.cell) * r.n + Math.round((x + r.size / 2) / r.cell); if (!Number.isNaN(r.water[v]) || r.mud[v] > 0.12 || this.sim.vehicles.some((q) => dist(q.pos, { x, z }) < 9)) continue; d = e; b = { x, z, yaw: Math.atan2(w.line[i + 1][0] - x, w.line[i + 1][1] - z) }; }
    return b;
  }
}
