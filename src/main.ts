import { createBus } from './bus';
import { createSim } from './physics';
import { createInput } from './input';
import { createView } from './render';
import { createAudio } from './audio';
import { createGame } from './career';

async function boot() {
  const bus = createBus();
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const sim = await createSim(bus);
  const input = createInput(document.getElementById('controls')!, bus);
  const view = createView(canvas, bus);
  const audio = createAudio(bus);
  const game = createGame({ bus, sim, input, view, audio, root: document.getElementById('ui')! });
  const unlock = () => audio.unlock();
  addEventListener('pointerdown', unlock); addEventListener('pointerup', unlock); addEventListener('keydown', unlock);
  let last = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = now;
    input.update(dt, sim.state);
    if (!game.paused) sim.step(dt, input.controls);
    game.update(dt);
    view.update(dt, sim, input.controls, input.takeLook());
    audio.update(dt, sim, input.controls, view.camera, view.listener);
  };
  requestAnimationFrame(frame);
  (window as unknown as Record<string, unknown>).__game = { bus, sim, input, view, audio, game }; // for tests
}
boot().catch((e) => {
  console.error(e);
  const p = document.createElement('pre'); p.style.cssText = 'padding:24px;white-space:pre-wrap;position:fixed;inset:0;z-index:99';
  p.textContent = 'The game could not start.\n' + (e?.message ?? e); document.body.append(p);
});
