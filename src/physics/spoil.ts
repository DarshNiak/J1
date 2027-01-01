/** Where the soil goes: cutting into the buckets, dozing, spilling, flying clods, and landing on the ground or in a truck. */
import { SOILS, TRUCK_BED, type Bus, type Payload, type PropState, type Soil } from '../contracts';
import { SPEC } from '../spec';
import type { Machine, ToolState } from './machine';
import { SP, SWELL } from './soil';
import type { TerrainImpl } from './terrain';

const MAX = 420, HEAP = 1.15, DEG = Math.PI / 180;
/** Fraction of struck capacity a bucket can hold, by how far it is tipped (see docs in index.ts). */
export function holdFront(floor: number, sticky: number): number { // floor = elevation of the floor plate, + = crowded back
  const a = floor / DEG + sticky * 9;
  if (a > 100) return Math.max(0.3, HEAP - (a - 100) * 0.03);
  return a >= 12 ? HEAP : a >= 0 ? 0.85 + a * 0.025 : a >= -45 ? 0.85 * (1 + a / 45) : 0;
}
export function holdRear(tilt: number, sticky: number): number { // tilt = angle of the mouth away from straight up
  const a = tilt / DEG - sticky * 9;
  return a <= 22 ? HEAP : a >= 85 ? 0 : HEAP * (1 - Math.pow((a - 22) / 63, 1.15));
}

export class Bucket implements Payload {
  by = new Float64Array(SOILS.length); volume = 0; mass = 0; soil: Soil = 'topsoil'; fill = 0; pending = 0;
  constructor(public cap: number) {}
  add(vol: number, kind: number): void { this.by[kind] += vol; this.sum(); }
  /** Removes volume in proportion, returns the kind that makes up most of it. */
  drop(vol: number, rnd: number): number { let k = 0, r = rnd * this.volume; for (k = 0; k < this.by.length - 1; k++) { r -= this.by[k]; if (r <= 0 && this.by[k] > 0) break; } while (k > 0 && this.by[k] <= 0) k--; const d = Math.min(vol, this.by[k]); this.by[k] -= d; this.sum(); this.dropped = d; return k; }
  dropped = 0;
  clear(): void { this.by.fill(0); this.pending = 0; this.sum(); }
  sum(): void { let v = 0, m = 0, b = 0, bi = 0; for (let i = 0; i < this.by.length; i++) { const x = this.by[i]; v += x; m += x * SP[i].rho / SWELL; if (x > b) { b = x; bi = i; } } if (v < 1e-7) { this.by.fill(0); v = m = 0; } this.volume = v; this.mass = m; this.soil = SOILS[bi]; this.fill = v / this.cap; }
}

export class Spoil {
  front = new Bucket(SPEC.loader.capacity); rear = new Bucket(SPEC.backhoe.capacity);
  clods = { count: 0, max: MAX, pos: new Float32Array(MAX * 3), radius: new Float32Array(MAX), soil: new Uint8Array(MAX) };
  private vel = new Float32Array(MAX * 3); vol = new Float64Array(MAX);
  private seed = 12345; private evT = 0; private digV = [0, 0]; private digF = [0, 0]; private digK = [0, 0]; private digP = [new Float64Array(3), new Float64Array(3)];
  private spV = [0, 0]; private landV = [0, 0]; private landK = [0, 0]; private landP = [new Float64Array(3), new Float64Array(3)];
  private prev = [new Float64Array(3), new Float64Array(3)]; private has = [false, false];
  constructor(private t: TerrainImpl, private bus: Bus, private m: Machine) {}
  private rnd(): number { this.seed = Math.imul(this.seed, 1103515245) + 12345 | 0; return ((this.seed >>> 8) & 0xffff) / 65536; }
  reset(): void { this.clods.count = 0; this.front.clear(); this.rear.clear(); this.has[0] = this.has[1] = false; this.digV.fill(0); this.spV.fill(0); this.landV.fill(0); this.sync(); }
  /** Tip everything in the buckets onto the ground where they are. */
  emptyBuckets(which = 3): void {
    [this.front, this.rear].forEach((b, i) => { if (!(which & (1 << i))) return; const c = (i ? this.m.rear : this.m.front).c; for (let k = 0; k < b.by.length; k++) if (b.by[k] > 0) this.t.deposit(c[0], c[2], b.by[k], k, 0.7); b.clear(); });
    this.has[0] = this.has[1] = false; this.sync();
  }
  rebase(): void { this.has[0] = this.has[1] = false; }
  sync(): void { const f = this.m.front, r = this.m.rear; f.mass = this.front.mass; f.fill = this.front.fill; r.mass = this.rear.mass; r.fill = this.rear.fill; }
  airVolume(): number { let s = 0; for (let i = 0; i < this.clods.count; i++) s += this.vol[i]; return s; }

  step(dt: number, trucks: PropState[]): void {
    if (!this.m.forks) this.cut(this.m.front, this.front, 0); if (!this.m.breaker) this.cut(this.m.rear, this.rear, 1);
    this.spill(dt, this.m.front, this.front, 0); this.spill(dt, this.m.rear, this.rear, 1);
    this.fly(dt, trucks); this.sync(); this.evT += dt;
    if (this.evT > 0.06) this.flush();
  }

  // ---------- cutting ----------
  private cut(k: ToolState, b: Bucket, id: number): void {
    const P = this.prev[id], c = k.c, t = this.t, n = t.n, cell = t.cell, half = t.half;
    if (!this.has[id]) { P.set(c); this.has[id] = true; return; }
    const mx = c[0] - P[0], mz = c[2] - P[2], my = c[1] - P[1], mv = Math.hypot(mx, mz);
    P.set(c); if (mv + Math.abs(my) < 1e-6 || mv > 0.6) return;
    const tw = k.tw, nw = k.nw, sw = k.sw; let hx = tw[0], hz = tw[2], hl = Math.hypot(hx, hz);
    if (hl < 0.12) { hx = -sw[2]; hz = sw[0]; const l = Math.hypot(hx, hz) || 1; hx /= l; hz /= l; if (hx * tw[0] + hz * tw[2] < 0) { hx = -hx; hz = -hz; } hl = Math.max(hl, 0.12); } else { hx /= hl; hz /= hl; }
    if (nw[1] < -0.35 && !k.front) return; // lying on its mouth: cannot scoop
    const px = -hz, pz = hx, sdot = sw[0] * px + sw[2] * pz, sy = sw[1] * (sdot >= 0 ? 1 : -1), back = k.len * Math.min(1, hl), slope = Math.max(-6, Math.min(6, tw[1] / hl));
    const ahead = mx * hx + mz * hz, side = mx * px + mz * pz, W = k.w / 2 + 0.03;
    const R = W + back + 0.3, i0 = Math.max(2, Math.floor((c[0] - R + half) / cell)), i1 = Math.min(n - 3, Math.ceil((c[0] + R + half) / cell)), k0 = Math.max(2, Math.floor((c[2] - R + half) / cell)), k1 = Math.min(n - 3, Math.ceil((c[2] + R + half) / cell));
    // which way the soil goes: into the mouth when moving teeth-first or curling, otherwise pushed along
    const vt = mx * tw[0] + my * tw[1] + mz * tw[2], vn = mx * nw[0] + my * nw[1] + mz * nw[2], curl = vt > 0 || (!k.front && vn > 0);
    const into = curl && Math.abs(side) < 1.5 * (Math.abs(vt) + Math.abs(vn)) + 1e-4;
    if (!into && mv < 2e-4) return;
    let got = 0;
    for (let kk = k0; kk <= k1; kk++) for (let i = i0; i <= i1; i++) {
      const dx = i * cell - half - c[0], dz = kk * cell - half - c[2], w = dx * px + dz * pz; if (w > W || w < -W) continue;
      const u = dx * hx + dz * hz; if (u > cell || u < -back) continue;
      const v = kk * n + i, h = t.height[v]; let y = c[1] + w * sy / (Math.abs(sdot) || 1) + (u < 0 ? u * slope : 0), dh: number;
      if (u > 0) { if (ahead <= 0) continue; y += 0.004; dh = (h - y) * Math.min(1, ahead / (u + ahead)); } else dh = h - y;
      if (!(dh > 0.0008)) continue;
      const s = t.kindAt(v, h - Math.min(dh, 0.02)); if (SP[s].c > 1e6 && !t.isLoose(v, h - 0.004)) continue; // solid: only what lies on top moves
      dh = Math.min(dh, 0.16, SP[t.kindAt(v, h - dh)].c > 1e6 ? Math.max(0, t.loose[v]) : 9); if (dh <= 0) continue;
      const vol = t.take(v, dh), kind = t.lastKind; if (vol <= 0) continue;
      const room = into ? Math.max(0, b.cap * HEAP * 1.02 - b.volume) : 0, a = Math.min(vol, room);
      if (a > 0) { b.add(a, kind); got += a; this.digK[id] = kind; }
      const rest = vol - a; if (rest <= 0) continue;
      // doze it: ahead of the edge, behind the heel, or off to the side, whichever way the tool travels
      const sgn = ahead >= 0 ? 1 : -1, lat = Math.abs(side) > Math.abs(ahead);
      const du = lat ? u : sgn > 0 ? 0.3 + 0.1 * this.rnd() : -back - 0.28, dw = lat ? Math.sign(side) * (W + 0.18) : into ? w * 1.08 : w;
      t.deposit(c[0] + hx * du + px * dw, c[2] + hz * du + pz * dw, rest, kind, 0.2);
    }
    if (got > 0 || (k.depth > 0.02 && mv > 1e-3)) { this.digV[id] += got; this.digF[id] = Math.max(this.digF[id], k.force); this.digP[id].set(c); }
  }

  // ---------- spilling ----------
  private spill(dt: number, k: ToolState, b: Bucket, id: number): void {
    if (b.volume <= 0) return;
    const sticky = SP[SOILS.indexOf(b.soil)].sticky, tw = k.tw, nw = k.nw; let f: number;
    if (k.front) f = nw[1] < 0 && tw[1] < 0 ? 0 : holdFront(nw[1] < 0 ? Math.PI - Math.asin(tw[1]) : Math.asin(Math.max(-1, Math.min(1, tw[1]))), sticky);
    else { const S40 = Math.sin(40 * DEG), C40 = Math.cos(40 * DEG); f = holdRear(Math.acos(Math.max(-1, Math.min(1, tw[1] * S40 + nw[1] * C40))), sticky); } // mouth normal
    if (k.depth > 0.03) f += Math.min(1, k.depth / 0.18); // the face holds it in while cutting
    const ex = b.volume - f * b.cap; if (ex <= 1e-4) { b.pending = 0; return; }
    b.pending = Math.min(ex, b.pending + ex * Math.min(1, dt * (7 - 4.5 * sticky)) + 2e-5);
    const clod = 0.0035 + 0.006 * Math.min(1, ex / 0.3) * (k.front ? 1.6 : 1); let guard = 8;
    while (b.pending >= Math.min(clod, ex * 0.9) && b.pending > 1e-5 && guard-- > 0 && b.volume > 0) {
      const kind = b.drop(Math.min(clod, b.pending), this.rnd()), vol = b.dropped; if (vol <= 0) break; b.pending -= vol;
      const o = (this.rnd() - 0.5) * k.w * 0.92, j = this.rnd() * 0.12, c = k.c; this.spV[id] += vol;
      this.throw(c[0] + k.sw[0] * o - tw[0] * j, c[1] + k.sw[1] * o - tw[1] * j + 0.03, c[2] + k.sw[2] * o - tw[2] * j, k.v[0] + tw[0] * 0.5 + (this.rnd() - 0.5) * 0.4, k.v[1] * 0.5 + tw[1] * 0.4, k.v[2] + tw[2] * 0.5 + (this.rnd() - 0.5) * 0.4, vol, kind);
    }
  }
  throw(x: number, y: number, z: number, vx: number, vy: number, vz: number, vol: number, kind: number): void {
    const C = this.clods; if (C.count >= MAX) { this.t.deposit(x, z, vol, kind, 0.3); return; }
    const i = C.count++, a = i * 3; C.pos[a] = x; C.pos[a + 1] = y; C.pos[a + 2] = z; this.vel[a] = vx; this.vel[a + 1] = vy; this.vel[a + 2] = vz; this.vol[i] = vol; C.soil[i] = kind; C.radius[i] = Math.cbrt(vol * 0.2387) * 0.9;
  }

  // ---------- flight ----------
  private fly(dt: number, trucks: PropState[]): void {
    const C = this.clods, P = C.pos, V = this.vel, B = TRUCK_BED;
    for (let i = 0; i < C.count; i++) {
      const a = i * 3; V[a + 1] -= 9.81 * dt; P[a] += V[a] * dt; P[a + 1] += V[a + 1] * dt; P[a + 2] += V[a + 2] * dt;
      const x = P[a], y = P[a + 1], z = P[a + 2]; let done = false;
      for (let j = 0; j < trucks.length; j++) {
        const T = trucks[j], dx = x - T.pos.x, dz = z - T.pos.z; if (dx * dx + dz * dz > 20) continue;
        const q = T.quat, s = 2 * (q.w * q.y + q.x * q.z), c = 1 - 2 * (q.y * q.y + q.x * q.x), lx = c * dx - s * dz, lz = s * dx + c * dz, ly = y - T.pos.y;
        if (lx < B.x[0] || lx > B.x[1] || lz < B.z[0] || lz > B.z[1] || ly < B.floor - 0.6) continue;
        const top = B.floor + 0.05 + T.loadVolume / ((B.x[1] - B.x[0]) * (B.z[1] - B.z[0])); if (ly > top) continue;
        if (T.loadVolume + this.vol[i] <= B.capacity) { T.loadVolume += this.vol[i]; T.loadMass += this.vol[i] * SP[C.soil[i]].rho / SWELL; this.note(1, i); done = true; }
        else { const e = lx >= 0 ? 1.55 : -1.55; P[a] = T.pos.x + c * e + s * lz; P[a + 2] = T.pos.z - s * e + c * lz; P[a + 1] = T.pos.y + B.rim; V[a] = c * Math.sign(e) * 0.5; V[a + 2] = -s * Math.sign(e) * 0.5; V[a + 1] = 0; }
        break;
      }
      if (!done && P[a + 1] <= this.t.heightAt(P[a], P[a + 2]) + C.radius[i] * 0.4) { this.t.deposit(P[a], P[a + 2], this.vol[i], C.soil[i], 0.19 + C.radius[i]); this.note(0, i); done = true; }
      if (done) { const l = --C.count; if (i !== l) { const b = l * 3; for (let k = 0; k < 3; k++) { P[a + k] = P[b + k]; V[a + k] = V[b + k]; } this.vol[i] = this.vol[l]; C.radius[i] = C.radius[l]; C.soil[i] = C.soil[l]; } i--; }
    }
  }
  private note(on: number, i: number): void { const P = this.clods.pos, a = i * 3, L = this.landP[on]; this.landV[on] += this.vol[i]; this.landK[on] = this.clods.soil[i]; L[0] = P[a]; L[1] = P[a + 1]; L[2] = P[a + 2]; }
  private flush(): void {
    this.evT = 0;
    for (let i = 0; i < 2; i++) {
      const tool = i ? 'rear' : 'front', c = (i ? this.m.rear : this.m.front).c;
      if (this.digV[i] > 1e-5 || this.digF[i] > 3000) { const p = this.digP[i]; this.bus.emit('dig', { pos: { x: p[0], y: p[1], z: p[2] }, soil: SOILS[this.digV[i] > 1e-5 ? this.digK[i] : (i ? this.m.rear : this.m.front).soil], volume: this.digV[i], force: this.digF[i], tool }); }
      this.digV[i] = this.digF[i] = 0;
      if (this.spV[i] > 1e-5) { this.bus.emit('spill', { pos: { x: c[0], y: c[1], z: c[2] }, soil: SOILS[this.landK[0]], volume: this.spV[i], tool }); this.spV[i] = 0; }
      if (this.landV[i] > 1e-5) { const p = this.landP[i]; this.bus.emit('land', { pos: { x: p[0], y: p[1], z: p[2] }, soil: SOILS[this.landK[i]], volume: this.landV[i], on: i ? 'truck' : 'ground' }); this.landV[i] = 0; }
    }
  }
}
