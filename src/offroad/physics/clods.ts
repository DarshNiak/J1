/** Lumps thrown up by the wheels: only for the eye, they hold no soil. */
import type { PatchImpl } from './patch';
import type { Rig } from './rig';
const MAX = 160;
export class Clods {
  count = 0; readonly max = MAX; readonly pos = new Float32Array(MAX * 3); readonly radius = new Float32Array(MAX); readonly soil = new Uint8Array(MAX); private vel = new Float32Array(MAX * 3); private owe = 0;
  throwFrom(g: Rig, w: number, slip: number, dt: number, rnd: () => number): void {
    this.owe += slip * dt * (g.kind[w] === 7 ? 9 : g.kind[w] < 4 ? 3.5 : 0); const R = g.R, back = Math.sign(g.slip[w]) || 1, h = w * 3;
    while (this.owe > 1) { this.owe--; if (this.count >= MAX) { this.owe = 0; return; } const i = this.count++, k = i * 3, s = Math.min(9, slip) * (0.35 + 0.5 * rnd()), up = Math.min(6, slip) * (0.25 + 0.5 * rnd()), sd = (rnd() - 0.5) * 1.6, r = g.wr[w];
      for (let a = 0; a < 3; a++) { this.pos[k + a] = g.hub[h + a] - R[a * 3 + 2] * back * r * 0.75 - R[a * 3 + 1] * r * 0.65 + R[a * 3] * (rnd() - 0.5) * g.ww[w]; this.vel[k + a] = -R[a * 3 + 2] * back * s + R[a * 3] * sd + (a === 1 ? up : 0); } this.radius[i] = 0.015 + 0.04 * rnd() * rnd(); this.soil[i] = g.kind[w]; }
  }
  step(dt: number, p: PatchImpl): void {
    const { pos, vel, radius, soil } = this; for (let i = 0; i < this.count; i++) { const k = i * 3; vel[k + 1] -= 9.81 * dt; for (let a = 0; a < 3; a++) pos[k + a] += vel[k + a] * dt; if (pos[k + 1] > p.heightAt(pos[k], pos[k + 2])) continue; const l = --this.count, m = l * 3; for (let a = 0; a < 3; a++) { pos[k + a] = pos[m + a]; vel[k + a] = vel[m + a]; } radius[i] = radius[l]; soil[i] = soil[l]; i--; }
  }
}
