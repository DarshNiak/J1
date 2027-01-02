import { createBus } from './bus';
import { createPerf } from './perf';
import { createSim } from './physics';
import { createInput } from './input';
import { createView } from './render';
import { createAudio } from './audio';
import { createGame } from './career';

const offroad = () => location.hash.startsWith('#offroad'), mode = offroad();
addEventListener('hashchange', () => { if (offroad() !== mode) location.reload(); }); // the browser's Back button changes games too
const ready = () => document.getElementById('load')?.remove();

async function boot() {
  if (mode) return (await import('./offroad/boot')).bootOffroad(document.getElementById('view') as HTMLCanvasElement, document.getElementById('controls')!, document.getElementById('ui')!);
  const bus = createBus();
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const sim = await createSim(bus);
  const input = createInput(document.getElementById('controls')!, bus);
  const view = createView(canvas, bus);
  const audio = createAudio(bus);
  const perf = createPerf();
  const game = createGame({ bus, sim, input, view, audio, perf, root: document.getElementById('ui')! });
  const unlock = () => audio.unlock();
  addEventListener('pointerdown', unlock); addEventListener('pointerup', unlock); addEventListener('keydown', unlock);
  let last = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const gap = now - last, dt = Math.max(0, Math.min(0.1, gap / 1000)); last = now;
    const t0 = performance.now();
    input.update(dt, sim.state);
    const t1 = performance.now();
    if (!game.paused) sim.step(dt, input.controls);
    const t2 = performance.now();
    game.update(dt);
    const t3 = performance.now();
    view.update(dt, sim, input.controls, input.takeLook());
    const t4 = performance.now();
    audio.update(dt, sim, input.controls, view.camera, view.listener);
    if (!document.hidden) perf.record(gap, t2 - t1, t4 - t3, performance.now() - t4 + t3 - t2 + t1 - t0);
  };
  requestAnimationFrame(frame);
  (window as unknown as Record<string, unknown>).__game = { bus, sim, input, view, audio, game, perf }; // for tests
}
boot().then(() => requestAnimationFrame(() => requestAnimationFrame(ready))).catch((e) => {
  ready();
  console.error(e);
  const p = document.createElement('pre'); p.style.cssText = 'padding:24px;white-space:pre-wrap;position:fixed;inset:0;z-index:99';
  p.textContent = 'The game could not start.\n' + (e?.message ?? e); document.body.append(p);
});
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
