/** Real timings, measured around the game loop. Ring of the last 10 s or so; no allocation while recording. */
import type { Perf, PerfReport } from './contracts';
const N = 600;
export function createPerf() {
  const frame = new Float32Array(N), sim = new Float32Array(N), view = new Float32Array(N), rest = new Float32Array(N); let n = 0;
  const q = (a: Float32Array, p: number) => { const m = Math.min(n, N); if (!m) return 0; const s = a.slice(0, m).sort(); return s[Math.min(m - 1, Math.floor(p * m))]; };
  const api: Perf & { record(f: number, s: number, v: number, r: number): void } = {
    record(f, s, v, r) { const i = n++ % N; frame[i] = f; sim[i] = s; view[i] = v; rest[i] = r; },
    reset() { n = 0; },
    report(): PerfReport { const mid = q(frame, 0.5); return { frames: Math.min(n, N), fps: mid ? 1000 / mid : 0, frameP95: q(frame, 0.95), simMs: q(sim, 0.5), simP95: q(sim, 0.95), viewMs: q(view, 0.5), viewP95: q(view, 0.95), restMs: q(rest, 0.5) }; },
  };
  return api;
}
