/** The hydraulic hammer: blow timing, bite, and what the blows do to hard ground, boulders and blocks. */
import { SOILS, type Bus, type Soil } from '../contracts';
import type { Machine } from './machine';
import { CHISEL } from './tools';
import type { PropWorld } from './props';
import { SP, SWELL } from './soil';
import type { Spoil } from './spoil';
import type { TerrainImpl } from './terrain';

const BLOW = 700, RATE = 9.5; // joules, blows a second at full flow
const REACH = 0.3, SLAB = 0.16; // how far a blow's cracks run, and how thick a piece comes away, m
const PUSH0 = 900, PUSH1 = 8000; // N on the point: below the first it fires blank, above the second it bites fully
/** Energy to turn a cubic metre of bank into rubble, J, by soil. */
const TOUGH: Partial<Record<Soil, number>> = { rock: 8.5e5, concrete: 7.5e5, asphalt: 5e5 };
const NEED = SOILS.map((s) => (TOUGH[s] ?? 0) * SLAB);

export class Breaker {
  rate = 0; bite = 0;
  private phase = 0; private push = 0; private hurt = new Map<number, number>(); private seed = 7;
  private lump = new Map<string, number>();
  constructor(private t: TerrainImpl, private bus: Bus, private m: Machine, private w: PropWorld, private s: Spoil) {}
  reset(): void { this.hurt.clear(); this.lump.clear(); this.phase = this.push = this.rate = this.bite = 0; }
  /** Tool change: stand still, but the ground stays cracked. */
  stop(): void { this.phase = this.push = this.rate = this.bite = 0; }
  private rnd(): number { this.seed = Math.imul(this.seed, 1103515245) + 12345 | 0; return ((this.seed >>> 8) & 0xffff) / 65536; }

  step(dt: number): void {
    const m = this.m, k = m.rear; if (!m.breaker) return;
    // load on the point, along the chisel, averaged over about a tenth of a second
    let f = m.chiselLoad * Math.max(0, -k.tw[1]), prop = -1; const c = this.w.c;
    for (let j = 0; j < c.n; j++) if (c.collider[j] === CHISEL) { const j3 = j * 3, a = c.f[j] * (c.nr[j3] * k.tw[0] + c.nr[j3 + 1] * k.tw[1] + c.nr[j3 + 2] * k.tw[2]); if (a > 0) { f += a; prop = j; } }
    this.push += (f - this.push) * Math.min(1, dt * 12);
    const rate = RATE * m.hammerFlow; this.rate += (rate - this.rate) * Math.min(1, dt * 15); if (this.rate < 0.3) { this.rate = rate > 0.3 ? this.rate : 0; this.bite += (0 - this.bite) * Math.min(1, dt * 8); return; }
    this.phase += this.rate * dt; if (this.phase < 1) return; this.phase -= Math.floor(this.phase);
    const P = k.c, t = this.t, v = t.idx(P[0], P[2]), solid = t.height[v] - t.loose[v], on = t.kindAt(v, solid - 0.01), touch = prop >= 0, hit = touch ? null : P[1] - t.heightAt(P[0], P[2]) < 0.03;
    const hard = touch || (SP[on].hard && P[1] - solid < 0.1), press = Math.max(0, Math.min(1, (this.push - PUSH0) / (PUSH1 - PUSH0))), e = touch || hit ? press : 0;
    this.bite += ((hard ? e : e * 0.3) - this.bite) * 0.4;
    let soil: Soil = touch ? 'rock' : SOILS[hard ? on : t.kindAt(v, t.height[v] - 0.004)], broke = 0;
    if (e > 0.02) {
      if (touch) { const q = this.w.propOf(prop); if (q?.kind === 'boulder' || q?.kind === 'concrete_block') { soil = q.kind === 'boulder' ? 'rock' : 'concrete'; broke = this.smash(q.id, soil, e); } else if (!q) soil = 'concrete'; }
      else if (hard) broke = this.crack(P[0], P[1], P[2], on, e * BLOW);
    }
    m.kick = e > 0.02 ? 45 + 110 * e * (hard ? 1 : 0.4) : 26 * (this.rnd() < 0.5 ? 1 : -1); // recoil, N s along the tool
    this.bus.emit('hammer', { pos: { x: P[0], y: P[1], z: P[2] }, soil, energy: e, broke });
  }

  /** Damage builds up around the point; once the middle gives, everything well cracked comes away with it. Returns loose m3. */
  private crack(x: number, y: number, z: number, kind: number, E: number): number {
    const t = this.t, n = t.n, c = t.cell, h = t.half, D = this.hurt, need = NEED[kind]; let sum = 0, peak = 0, out = 0;
    const i0 = Math.max(2, Math.ceil((x - REACH + h) / c)), i1 = Math.min(n - 3, Math.floor((x + REACH + h) / c)), k0 = Math.max(2, Math.ceil((z - REACH + h) / c)), k1 = Math.min(n - 3, Math.floor((z + REACH + h) / c));
    const wt = (i: number, k: number) => { const a = (i * c - h - x) / REACH, b = (k * c - h - z) / REACH, w = 1 - a * a - b * b; return w > 0 ? w * w : 0; };
    const ok = (v: number) => { const s = t.height[v] - t.loose[v]; return s > y - 0.12 && s < y + 0.35 && SP[t.kindAt(v, s - 0.01)].hard; };
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) if (ok(k * n + i)) sum += wt(i, k);
    if (sum <= 0) return 0;
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const v = k * n + i, w = wt(i, k); if (w > 0 && ok(v)) { const d = (D.get(v) ?? 0) + E * w / sum / (c * c); D.set(v, d); peak = Math.max(peak, d); } }
    if (peak < need) return 0;
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const v = k * n + i, d = D.get(v) ?? 0; if (d > need * 0.4 && ok(v)) { out += t.shatter(v, SLAB * (0.8 + 0.4 * this.rnd())); D.delete(v); } }
    return out;
  }
  private smash(id: string, soil: Soil, e: number): number {
    const need = 2.1e4, d = (this.lump.get(id) ?? 0) + e * BLOW; this.lump.set(id, d); if (d < need) return 0;
    const g = this.w.remove(id); if (!g) return 0; this.lump.delete(id);
    const kind = SOILS.indexOf(soil), vol = g.mass / SP[kind].rho * SWELL, n = 48; this.w.rubble += vol / SWELL;
    for (let i = 0; i < n; i++) { const a = this.rnd() * 6.283, r = Math.sqrt(this.rnd()) * 0.5, up = 0.1 + this.rnd() * 0.6; this.s.throw(g.x + Math.cos(a) * r, g.y + up, g.z + Math.sin(a) * r, Math.cos(a) * r * 1.6, this.rnd() * 0.9, Math.sin(a) * r * 1.6, vol / n, kind); }
    return vol;
  }
}
