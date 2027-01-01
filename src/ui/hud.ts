import type { Deps, Marker } from '../contracts';
import { CAST } from '../career/story';
import { mmss } from '../career/economy';
import { edgeDepth, heading, originalAt } from '../career/objectives';
import type { JobRun, Row } from '../career/run';
import { NAGS, TIPS, tipText, type Ctx } from '../career/tips';
import type { Save } from '../career/save';
import { markerOf, inShape, type Kit, type Line } from '../career/types';
import { h, text, toggle } from './dom';
import { staffSvg } from './drawings';

const DEG = 180 / Math.PI;
const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14M17 5v14"/></svg>';
interface RowView { row: Row; el: HTMLElement; val: HTMLElement; bar: HTMLElement; arrow: HTMLElement }

/** In-job display. Everything sits along the top so the touch controls own the other three edges. */
export class Hud {
  readonly el: HTMLElement;
  private rows: RowView[] = []; private list = h('div', { class: 'hud-rows' }); private clock = h('span', { class: 'hud-clock' }); private step = h('span', { class: 'hud-step' });
  private head = h('div', { class: 'hud-head' }, this.step, this.clock);
  private sign = h('button', { class: 'b go hud-sign', type: 'button', testid: 'btn-signoff', onclick: () => this.run?.signOff() }, 'Sign it off', h('small', {}, 'or tidy more for accuracy'));
  private plate = h('section', { class: 'hud-plate', 'aria-label': 'Objectives', testid: 'hud-objectives' }, this.head, this.list, this.sign);
  private msg = h('div', { class: 'hud-msg', role: 'status', 'aria-live': 'polite', testid: 'hud-message' });
  // levelling staff
  private staffFill = h('div', { class: 'staff-ground' }); private staffLine = h('div', { class: 'staff-target' }); private staffPtr = h('div', { class: 'staff-ptr', testid: 'hud-depth' });
  private staff = h('div', { class: 'staff' }, h('div', { class: 'staff-rod', html: staffSvg(20) }), this.staffFill, this.staffLine, this.staffPtr);
  // spirit level
  private bubble = h('i'); private tilt = h('b', { testid: 'hud-slope' }); private vial = h('div', { class: 'vial' }, this.bubble);
  private load = h('b', { testid: 'hud-load' }); private loadWhat = h('span'); private speed = h('b', { testid: 'hud-speed' });
  private gauges = h('div', { class: 'hud-gauges' },
    h('div', { class: 'g g-level' }, this.vial, h('div', {}, this.tilt, h('span', {}, 'slope'))),
    h('div', { class: 'g' }, h('div', {}, this.load, this.loadWhat)),
    h('div', { class: 'g g-speed' }, h('div', {}, this.speed, h('span', {}, 'km/h'))));
  private tip = h('div', { class: 'hud-tipover', role: 'alert' }, 'Tipping');
  private acc = 1; private stage = -1; private tipQueue: string[] = []; private tipCtx: { id: string; t: number; m: Record<string, number>; okFor: number } | null = null; private tipGap = 0;
  private radio: { line: Line; left: number }[] = []; private nag: { id: string; left: number } | null = null; private nagHold = new Map<string, number>(); private nagCool = new Map<string, number>();
  private shown = ''; private spotSaid = -1; private spotLeft = 0; private whyFor = 0;

  constructor(private d: Deps, private save: Save, private run: JobRun | null, place: string, onPause: () => void, private kit: () => Kit = () => ({ rear: 'bucket', front: 'bucket' })) {
    this.el = h('div', { class: 'hud', testid: 'hud' }, h('div', { class: 'hud-top' }, this.plate, h('button', { class: 'hud-pause', 'aria-label': 'Pause', testid: 'btn-pause', html: PAUSE, onclick: onPause })), this.gauges, this.staff, this.msg, this.tip);
    if (!run) { this.plate.replaceChildren(h('div', { class: 'hud-head' }, h('span', { class: 'hud-step' }, 'Free dig'), h('span', { class: 'hud-clock' }, place))); }
  }
  say(line: Line) { this.radio.push({ line, left: 3.2 + line.text.length * 0.055 }); this.d.bus.emit('ui', { sound: 'radio' }); }
  private build() {
    const run = this.run!;
    this.stage = run.stage;
    this.rows = run.rows.filter((r) => r.active).map((row) => {
      const val = h('span', { class: 'row-val' }), bar = h('i'), arrow = h('span', { class: 'row-arrow', 'aria-hidden': 'true', html: '<svg viewBox="0 0 20 20"><path d="M10 2l6 14-6-3.6L4 16z"/></svg>' });
      const el = h('div', { class: 'hud-row', testid: `objective-${row.o.id}` }, arrow, h('span', { class: 'row-text' }, row.o.text), val, h('div', { class: 'row-bar' }, bar));
      return { row, el, val, bar, arrow };
    });
    this.list.replaceChildren(...this.rows.map((r) => r.el));
    text(this.step, run.stages > 1 ? `${run.job.title}, step ${run.stage} of ${run.stages}` : run.job.title);
    for (const t of run.job.tips) if (t.stage === run.stage) this.tipQueue.push(t.tip);
    if (this.tipCtx && !this.tipQueue.includes(this.tipCtx.id)) this.tipCtx.okFor = 9;
  }
  private ctx(t: number, m: Record<string, number>): Ctx { return { s: this.d.sim.state, c: this.d.input.controls, run: this.run, kit: this.kit(), input: this.save.settings.input, t, m }; }

  update(dt: number, touch: boolean) {
    this.acc += dt;
    if (this.acc < 0.09) return;
    const el = this.acc; this.acc = 0;
    const s = this.d.sim.state, run = this.run;
    if (run) {
      if (this.stage !== run.stage) this.build();
      const left = run.timeLeft;
      text(this.clock, left === null ? mmss(run.seconds) : `${mmss(left)} left`); toggle(this.clock, 'urgent', left !== null && left < 90);
      toggle(this.sign, 'on', run.ready);
      const yaw = heading(this.d.sim);
      for (const r of this.rows) {
        text(r.val, r.row.read.text); toggle(r.el, 'done', r.row.read.done); r.bar.style.transform = `scaleX(${r.row.read.progress.toFixed(3)})`;
        const k = this.markerFor(r.row); let show = false;
        if (k && !r.row.read.done) {
          const dx = k.shape.x - s.pos.x, dz = k.shape.z - s.pos.z;
          if (Math.hypot(dx, dz) > 7) { show = true; r.arrow.style.transform = `rotate(${(-(Math.atan2(dx, dz) - yaw) * DEG).toFixed(0)}deg)`; }
        }
        toggle(r.arrow, 'on', show);
      }
    }
    this.readouts(); this.messages(el, touch);
  }
  private markerFor(r: Row): Marker | null {
    if ('marker' in r.o) return markerOf(this.run!.job.site, r.o.marker);
    return r.o.kind === 'load' ? this.run!.job.site.markers.find((m) => m.kind === 'dump') ?? null : null;
  }
  private readouts() {
    const { sim } = this.d, s = sim.state, dig = s.seat === 'dig';
    const pitch = s.tilt.pitch * DEG, roll = s.tilt.roll * DEG, k = 1.1;
    this.bubble.style.transform = `translate(${Math.max(-13, Math.min(13, roll * k)).toFixed(1)}px,${Math.max(-13, Math.min(13, pitch * k)).toFixed(1)}px)`;
    text(this.tilt, `${Math.round(Math.max(Math.abs(pitch), Math.abs(roll)))}\u00b0`);
    toggle(this.vial, 'warn', s.tipRisk > 0.55); toggle(this.tip, 'on', s.tipRisk > 0.75 );
    const kit = this.kit(), pay = dig ? s.rear : s.front;
    if (dig && kit.rear === 'breaker') { text(this.load, s.hammer && s.hammer.rate > 0.5 ? (s.hammer.bite > 0.15 ? 'Biting' : 'No bite') : 'Ready'); text(this.loadWhat, 'breaker'); }
    else if (!dig && kit.front === 'forks') { text(this.load, `${Math.round((s.forks?.mass ?? 0) / 10) * 10} kg`); text(this.loadWhat, s.forks?.ids.length ? 'on the forks' : 'forks empty'); }
    else { text(this.load, `${Math.round(pay.mass / 10) * 10} kg`); text(this.loadWhat, pay.mass > 15 ? pay.soil : dig ? 'hoe bucket' : 'loader bucket'); }
    text(this.speed, `${Math.round(Math.abs(s.speed) * 3.6)}`);
    // staff: shown when a cutting edge matters
    const level = this.rows.find((r) => r.row.o.kind === 'level' && r.row.o.level !== 'original' && !r.row.read.done), on = dig || !!level;
    toggle(this.staff, 'on', on);
    if (!on) return;
    const e = edgeDepth(sim), at = this.target(e.x, e.z);
    const ref = !dig && level && level.row.o.kind === 'level' && typeof level.row.o.level === 'number' ? level.row.o.level : null;
    const orig = originalAt(sim.terrain, e.x, e.z), zero = ref ?? orig, tipD = ref === null ? e.depth : zero - (orig - e.depth), ground = zero - sim.terrain.heightAt(e.x, e.z);
    const up = dig ? 0.5 : 1.0, down = dig ? Math.max(1.4, (at ?? 0) + 0.6, Math.ceil(ground * 2) / 2 + 0.3) : 0.5, y = (d: number) => Math.max(0, Math.min(100, ((d + up) / (up + down)) * 100));
    this.staffFill.style.top = `${y(ground).toFixed(1)}%`;
    const t = ref !== null ? 0 : at;
    toggle(this.staffLine, 'on', t !== null); if (t !== null) { this.staffLine.style.top = `${y(t).toFixed(1)}%`; this.staffLine.dataset.v = ref !== null ? 'level' : t.toFixed(2); }
    this.staffPtr.style.top = `${y(tipD).toFixed(1)}%`; text(this.staffPtr, tipD < 0 ? `+${(-tipD).toFixed(2)}` : tipD.toFixed(2)); toggle(this.staffPtr, 'over', t !== null && ref === null && tipD > t + 0.1);
  }
  /** Depth wanted where the teeth are now, else the first dig still open. */
  private target(x: number, z: number): number | null {
    let first: number | null = null;
    for (const r of this.rows) if (r.row.o.kind === 'trench' || r.row.o.kind === 'pit' || r.row.o.kind === 'break') {
      if (inShape(markerOf(this.run!.job.site, r.row.o.marker).shape, x, z, 0.5)) return r.row.o.depth;
      if (!r.row.read.done) first ??= r.row.o.depth;
    }
    return first;
  }
  private messages(el: number, touch: boolean) {
    // 1. corrective nags
    const base = this.ctx(0, {});
    const v = Math.abs(base.s.speed);
    for (const n of NAGS) {
      const cool = Math.max(0, (this.nagCool.get(n.id) ?? 0) - el); this.nagCool.set(n.id, cool);
      const held = n.when(base, v) ? (this.nagHold.get(n.id) ?? 0) + el : 0; this.nagHold.set(n.id, held);
      if (held > n.hold && !cool && (this.save.settings.tips || n.level === 'warn') && !this.nag) { this.nag = { id: n.id, left: 4 }; this.nagCool.set(n.id, 25); }
    }
    if (this.nag) { const n = NAGS.find((q) => q.id === this.nag!.id)!; this.nag.left -= el; this.show(`n${n.id}`, n.level, null, n.text); if (this.nag.left <= 0) this.nag = null; return; }
    // 2. radio
    if (this.radio.length) { const r = this.radio[0]; r.left -= el; const c = CAST[r.line.who]; this.show(`r${r.line.text}`, 'radio', r.line.name ?? c.name, r.line.text, c.tape); if (r.left <= 0) this.radio.shift(); return; }
    // 3. a dig that is nearly there: say what the ring means, once a stage
    if (this.run?.spot && this.spotSaid !== this.stage) { this.spotSaid = this.stage; this.spotLeft = 6; }
    if (!this.run?.spot) this.spotLeft = 0;
    if (this.spotLeft > 0) { this.spotLeft -= el; const b = this.run?.rows.some((q) => q.active && q.o.kind === 'break'); this.show('spot', 'tip', b ? 'Nearly there' : 'Nearly at depth', b ? 'The purple ring marks a piece that is still whole. Hit it there.' : 'The purple ring marks a shallow spot. Take a little more there.'); return; }
    // 4. placed, but it does not count: say why, for as long as that is so
    const why = this.rows.find((r) => r.row.read.why)?.row.read.why; this.whyFor = why ? this.whyFor + el : 0;
    if (why && this.whyFor > 1.5) { this.show('why', 'hint', 'Not in yet', why); return; }
    // 5. tutorial
    this.tipGap = Math.max(0, this.tipGap - el);
    if (!this.tipCtx && !this.tipGap && this.save.settings.tips) {
      const id = this.tipQueue.shift();
      if (id && TIPS[id] && (this.run?.job.chapter === 1 || !this.save.seenTips.includes(id))) this.tipCtx = { id, t: 0, m: {}, okFor: 0 };
    }
    if (this.tipCtx) {
      const k = this.tipCtx, tip = TIPS[k.id]; k.t += el;
      if (tip.ok(this.ctx(k.t, k.m)) || k.okFor > 8) k.okFor += el;
      this.show(`t${k.id}`, k.okFor > 0 ? 'tip ok' : 'tip', tip.title, tipText(tip, touch, this.save.settings.input));
      if (k.okFor > 1) { if (!this.save.seenTips.includes(k.id)) this.save.seenTips.push(k.id); this.tipCtx = null; this.tipGap = 1.2; }
      return;
    }
    this.show('', '', null, '');
  }
  private show(key: string, cls: string, who: string | null, body: string, tape = '') {
    const sig = key + cls; if (sig === this.shown) return; this.shown = sig;
    this.msg.className = `hud-msg ${cls}${key ? ' on' : ''}`; this.msg.style.setProperty('--tape', tape || 'var(--spray)');
    if (key) this.msg.replaceChildren(...(who ? [h('b', {}, who)] : []), h('span', {}, body));
  }
}
