/** Sound for the off-road game. Shares the mixer, the baker and the tap handling with the backhoe; everything else is here. */
import type { Bus, Listener } from '../../contracts';
import type { OffAudio, OffBus, OffCamera, OffControls, OffSim, Region } from '../contracts';
import { extendBank, prebake } from '../../audio/bank';
import { clamp } from '../../audio/dsp';
import { DEFAULTS, Mixer, type Volumes } from '../../audio/mixer';
import { Session } from '../../audio/session';
import Baker from './bake.worker?worker&inline';
import { Body } from './body';
import { Ear, Land } from './land';
import { FAMILIES } from './recipes';
import { Score } from './score';
import { engineSet, Truck } from './truck';
import { Valley } from './valley';

const UI = ['tap', 'open', 'close', 'buy', 'error', 'success', 'levelup', 'star', 'radio'], UI_GAIN: Record<string, number> = { tap: 0.16, open: 0.17, close: 0.16, buy: 0.26, error: 0.24, success: 0.27, levelup: 0.32, star: 0.24, radio: 0.17 };
const fam = (n: string) => (FAMILIES[n] ? Array.from({ length: FAMILIES[n] }, (_, i) => n + i) : [n]);
/** What driving needs, in the order it is likely to be heard. Hits and the rest of the backhoe's world arrive when first wanted. */
const DRIVE_SET = ['tyre_gravel', 'tyre_hard', 'tyre_soft', 'crank', 'catch', 'susp', 'trim', 'mud_roll', 'mud_spin', 'mud_spat', 'mud_suck', 'brake', 'frame_creak', 'wade', 'splash', 'rock_roll', 'scrub', 'branches', 'twig', 'susp_stop', 'shackle', 'winch_motor', 'cable', 'strand', 'cable_slack', 'cable_snap', 'tree_crack', 'tree_fall', 'hit_wood0', 'hit_wood1', 'hit_stone0', 'hit_stone1', 'hit_ground0', 'hit_ground1', 'hit_sheet0', 'hit_sheet1', 'shutdown', 'door', 'bubbles', 'drown'].flatMap(fam);
class Rig {
  mixer: Mixer; truck: Truck; body: Body; valley: Valley; score: Score; ear = new Ear(); land = new Land();
  constructor(ctx: BaseAudioContext, off: OffBus, offs: (() => void)[]) { const m = (this.mixer = new Mixer(ctx)); this.truck = new Truck(m); this.body = new Body(m, off, this.ear, this.land, offs); this.valley = new Valley(m); this.score = new Score(m); }
}
/** `offline` lets the tests drive the real graph through an OfflineAudioContext. `setSky` is for a clock or weather that moves while driving. */
export function createOffAudio(bus: Bus, off: OffBus, offline?: BaseAudioContext): OffAudio & { setSky(hour: number, weather: Region['weather']): void } {
  extendBank(() => new Baker(), FAMILIES);
  const vol: Volumes = { ...DEFAULTS }; let scene: 'menu' | 'drive' | 'paused' = 'menu', rig: Rig | null = null, acc = 0, ordered = false, sky: { hour: number; weather: Region['weather'] } | null = null, rigOffs: (() => void)[] = [];
  const drop = () => { for (const f of rigOffs) f(); rigOffs = []; rig = null; }, build = (c: BaseAudioContext) => { drop(); rig = new Rig(c, off, rigOffs); };
  if (offline) build(offline); const session = offline ? null : new Session(build, drop);
  prebake(UI.map((n) => 'ui_' + n));
  const offs = [
    bus.on('ui', (e) => rig?.mixer.play('ui_' + e.sound, 'ui', UI_GAIN[e.sound] ?? 0.2, 0, 1, 20000, 3)),
    off.on('off:gear', (e) => { if (rig?.body.live) rig.truck.shifted(e.gear); }), off.on('off:stall', (e) => { if (rig?.body.live) rig.truck.stall(e.why); }),
  ];
  return {
    unlock() { session?.unlock(); }, setVolumes(v) { Object.assign(vol, v); },
    setScene(s) { scene = s; if (rig) rig.body.live = s === 'drive'; }, setSky(hour, weather) { sky = { hour, weather }; },
    update(dt: number, sim: OffSim, c: OffControls, cam: OffCamera, ears: Listener) {
      const r = sim.region, s = sim.state; if (!r?.n || !s?.spec) return; // nothing loaded yet
      if (!ordered) { ordered = true; prebake([...engineSet(s.spec), ...DRIVE_SET]); }
      if (!rig || (session && !session.running)) return; acc += dt; if (acc < 0.03) return;
      const d = Math.min(acc, 0.1), { mixer: m, ear, land, body, valley, score, truck } = rig, t = m.ctx.currentTime, drive = scene === 'drive', inCab = cam === 'cab' && drive; acc = 0;
      ear.place(ears); if (land.region !== r) { if (land.region) sky = null; land.set(r); } land.scan(d, ear); const near = ear.hear(s.pos), pan = inCab ? 0 : near.pan * 0.6, lp = near.lp, gain = inCab ? 1 : near.gain;
      m.levels(vol, drive ? 1 : 0, scene === 'menu' ? 0.9 : drive ? 1 : 0.4, scene === 'paused' ? 0.7 : 1, t, gain); m.cab(inCab, t);
      valley.sky(sky?.hour ?? r.hour, sky?.weather ?? r.weather); valley.update(d, t, land, inCab, true);
      body.live = drive; if (drive) { truck.update(d, s, c, t, { pan, lp, gain }); body.update(d, sim, c, t, inCab, lp); }
      const still = Math.abs(s.speed) < 0.6, tower = still && r.places.some((p) => p.kind === 'watchtower' && Math.hypot(p.x - s.pos.x, p.z - s.pos.z) < p.r + 22);
      if (scene !== 'paused' || score.playing) { if (scene !== 'paused') score.set(scene === 'menu' ? 'menu' : 'drive', t); score.update(t, drive && (s.stuck > 0.3 || s.winch.on || clamp(s.water) > 0.5), drive && (tower || (still && land.open > 0.7)), valley.night > 0.5 || valley.grey); }
      m.sweep(t);
    },
    dispose() { for (const f of offs) f(); drop(); session?.dispose(); },
  };
}
