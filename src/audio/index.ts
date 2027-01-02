import type { AudioSys, Bus, CameraMode, Controls, Listener, Sim, SiteDef } from '../contracts';
import { Ambience } from './ambience';
import { CORE_SET, prebake } from './bank';
import { Machine } from './machine';
import { DEFAULTS, Mixer, type Volumes } from './mixer';
import { Music } from './music';
import { Session } from './session';
import { World } from './world';

const UI_GAIN: Record<string, number> = { tap: 0.16, open: 0.17, close: 0.16, buy: 0.26, error: 0.24, success: 0.27, levelup: 0.32, star: 0.24, radio: 0.17, swap: 0.34 };
/** Ready before the first tap; the rest follows in idle slices. */
const FIRST = ['ui_tap', 'engine', 'exhaustIR', 'blockIR', 'noise'];

/** Everything tied to one AudioContext, so the lot can be thrown away and rebuilt if iOS kills the context. */
class Rig {
  mixer: Mixer; machine: Machine; world: World; ambience: Ambience; music: Music; offs: (() => void)[] = [];
  constructor(ctx: BaseAudioContext, bus: Bus) {
    this.mixer = new Mixer(ctx); this.machine = new Machine(this.mixer); this.world = new World(this.mixer, bus, this.offs);
    this.ambience = new Ambience(this.mixer); this.music = new Music(this.mixer);
  }
  drop(): void { for (const f of this.offs) f(); }
}

/** `offline` lets the tests drive the real graph through an OfflineAudioContext. */
export function createAudio(bus: Bus, offline?: BaseAudioContext): AudioSys {
  const vol: Volumes = { ...DEFAULTS };
  let scene: 'menu' | 'job' | 'paused' = 'menu', site: SiteDef | undefined, rig: Rig | null = null;
  let place = '', acc = 0, grace = 0, fresh = false, lastSuccess = -9, clock = 0;
  const playing = () => !!rig && (!!offline || session!.running);

  function build(ctx: BaseAudioContext): void {
    rig?.drop(); rig = new Rig(ctx, bus); fresh = true;
    rig.ambience.set(site); rig.music.set(scene === 'menu' ? 'menu' : 'job', site, ctx.currentTime);
  }
  /** Pins and hoses whenever the fitted tools change, garage or site. A 'swap' UI event, if one is ever sent, counts as the same swap. */
  let fitted = '', swapAt = -9;
  const swap = () => { if (clock - swapAt > 1.5) { swapAt = clock; ui('ui_swap', UI_GAIN.swap, 4); } };
  const ui = (name: string, g: number, prio = 2) => { if (playing()) rig!.mixer.play(name, 'ui', g, 0, 1, 20000, prio); };
  bus.on('ui', (e) => {
    if ((e.sound as string) === 'swap') { swap(); return; }
    if (e.sound === 'success') { if (clock - lastSuccess < 0.3) return; lastSuccess = clock; }
    ui('ui_' + e.sound, UI_GAIN[e.sound] ?? 0.2, e.sound === 'tap' ? 1 : 3);
  });
  bus.on('objectiveDone', () => { if (clock - lastSuccess < 0.3) return; lastSuccess = clock; ui('ui_done', 0.24, 3); });
  bus.on('jobDone', (e) => { if (playing()) rig!.music.sting(e.stars, rig!.mixer.ctx.currentTime); });
  bus.on('jobFail', () => ui('ui_fail', 0.3, 4));
  /** A machine dropped on a fresh site should not announce itself with a crash. */
  function settle(): void { grace = 0.7; fresh = true; rig?.world.hush(); }
  bus.on('jobStart', settle);
  prebake(FIRST);

  const session = offline ? null : new Session((c) => { build(c); prebake(CORE_SET); }, () => { rig = null; });
  if (offline) build(offline);

  return {
    unlock() { session?.unlock(); },
    update(dt: number, sim: Sim, c: Controls, camera: CameraMode, listener?: Listener) {
      clock += dt; grace -= dt;
      if (!playing()) return;
      acc += dt; if (acc < 0.03) return; // 30 Hz is plenty: every parameter glides
      const r = rig!, m = r.mixer, t = m.ctx.currentTime, d = Math.min(acc, 0.1), job = scene === 'job'; acc = 0;
      const now = (sim.state.hammer ? 'b' : '-') + (sim.state.forks ? 'f' : '-'); if (now !== fitted) { if (fitted && grace <= 0) swap(); fitted = now; }
      if (fresh) { fresh = false; r.machine.sync(sim.state, c); }
      r.world.live = job && grace <= 0;
      m.levels(vol, job ? 1 : 0, scene === 'menu' ? 0.45 : job ? 1 : 0.12, scene === 'menu' ? 1 : job ? 0.8 : 0.6, t, job ? r.world.machineGain(sim.state.pos) : 1);
      m.cab(camera === 'cab' && scene !== 'menu', t);
      if (job) { r.machine.update(d, sim.state, c, t, r.world.tools.work); r.world.update(d, sim, camera, t, listener); }
      r.ambience.update(d, t, camera === 'cab' && job, true); r.music.update(t); m.sweep(t);
    },
    setVolumes(v) { Object.assign(vol, v); },
    setScene(s, def) {
      const was = place, next = def ?? (s === 'menu' ? undefined : site), kind = s === 'menu' ? 'menu' : 'job';
      site = next; scene = s; place = kind + (next?.id ?? '') + (next?.seed ?? '');
      if (was === place) return; // pause and resume leave the place alone
      if (kind === 'job') settle();
      if (rig) { rig.ambience.set(site); rig.music.set(kind, site, rig.mixer.ctx.currentTime); }
    },
  };
}
