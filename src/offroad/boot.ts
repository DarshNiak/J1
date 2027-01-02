/** Starts the off-road game. Loaded on demand, so the backhoe game does not pay for it. Open with #offroad. */
import { createBus } from '../bus';
import { createPerf } from '../perf';
import { even } from './even';
import type { OffBus } from './contracts';
import { createOffAudio } from './audio';
import { createOffGame } from './game';
import { createOffInput } from './input';
import { createOffSim } from './physics';
import { createOffView } from './render';

export async function bootOffroad(canvas: HTMLCanvasElement, controls: HTMLElement, ui: HTMLElement) {
  const bus = createBus(), off = createBus() as unknown as OffBus, perf = createPerf();
  const sim = await createOffSim(bus, off), input = createOffInput(controls, off), view = createOffView(canvas, off), audio = createOffAudio(bus, off);
  const leave = () => { location.hash = ''; location.reload(); };
  const game = createOffGame({ bus, off, sim, input, view, audio, perf, root: ui, leave });
  const unlock = () => audio.unlock(); for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, unlock);
  let last = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const gap = now - last, dt = even(Math.max(0, Math.min(0.1, gap / 1000))); last = now; const t0 = performance.now();
    input.update(dt, sim.state); const t1 = performance.now(); if (!game.paused) sim.step(dt, input.controls);
    const t2 = performance.now(); game.update(dt); const t3 = performance.now(); view.update(dt, sim, input.controls, input.takeLook());
    const t4 = performance.now(); audio.update(dt, sim, input.controls, view.camera, view.listener);
    if (!document.hidden) perf.record(gap, t2 - t1, t4 - t3, performance.now() - t4 + t3 - t2 + t1 - t0);
  };
  requestAnimationFrame(frame);
  (window as unknown as Record<string, unknown>).__off = { bus, off, sim, input, view, audio, game, perf }; // for tests
}
