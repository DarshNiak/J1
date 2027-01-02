/** In-drive display. It keeps to the top edge: the driving controls own the other three. */
import { h, text, toggle } from '../../ui/dom';
import type { Anchor, RigState } from '../contracts';
import { PEOPLE, type Say } from './story';

const DEG = 180 / Math.PI, ARROW = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1l7 17-7-4.5L3 18z"/></svg>';
export interface HudState { rig: RigState; goal: { x: number; z: number; text: string; title: string } | null; prompt: { text: string; note?: string; tip?: boolean } | null; mud: number; low: boolean; awd: boolean; lock: boolean; /** how near a strap is to letting go, 0 when there is nothing to say */ strain: number }
export const headingOf = (q: { x: number; y: number; z: number; w: number }) => Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
export class OffHud {
  readonly el: HTMLElement;
  private arrow = h('span', { class: 'oh-arrow', html: ARROW }); private title = h('span', { class: 'oh-title' }); private step = h('b', { class: 'oh-step' }); private far = h('span', { class: 'oh-far', testid: 'hud-distance' });
  private plate: HTMLElement; private speed = h('b', { testid: 'hud-speed' }); private gear = h('b', { class: 'oh-gear', testid: 'hud-gear' }); private modes = h('span', { class: 'oh-modes' });
  private fuel = h('i'); private dmg = h('i'); private fuelBox = h('div', { class: 'oh-bar', testid: 'hud-fuel' }, h('span', {}, 'Fuel'), h('div', {}, this.fuel)); private dmgBox = h('div', { class: 'oh-bar', testid: 'hud-damage' }, h('span', {}, 'Truck'), h('div', {}, this.dmg));
  private tilt = h('div', { class: 'oh-chip', testid: 'hud-tilt', hidden: true }); private wet = h('div', { class: 'oh-chip', testid: 'hud-ground', hidden: true });
  private strapBar = h('i'); private strapText = h('b'); private strap = h('div', { class: 'oh-strap', role: 'alert', testid: 'hud-strain', hidden: true }, this.strapText, h('div', {}, this.strapBar));
  private msg = h('div', { class: 'oh-msg', role: 'status', 'aria-live': 'polite', testid: 'hud-message' }); private act = h('button', { class: 'b go oh-act', type: 'button', testid: 'btn-action', hidden: true });
  private pick = h('div', { class: 'oh-pick', testid: 'winch-picker', hidden: true, role: 'group', 'aria-label': 'Winch targets' });
  private queue: { s: Say; left: number }[] = []; private acc = 1; private shown: Say | null = null;
  constructor(private d: { action(): void; map(): void; hook(id: string): void; over(id: string): void; cancel(): void; radio(): void }) {
    this.plate = h('button', { class: 'oh-plate', type: 'button', testid: 'hud-goal', 'aria-label': 'Open the map', onclick: () => d.map() }, this.arrow, h('span', { class: 'oh-words' }, this.title, this.step), this.far);
    this.act.addEventListener('click', () => d.action());
    this.el = h('div', { class: 'hud offhud', testid: 'hud' }, h('div', { class: 'oh-top' }, this.plate, h('div', { class: 'oh-dash' }, h('div', { class: 'oh-speed' }, this.speed, h('span', {}, 'km/h')), h('div', { class: 'oh-g' }, this.gear, this.modes), h('div', { class: 'oh-bars' }, this.fuelBox, this.dmgBox))), this.strap, h('div', { class: 'oh-chips' }, this.tilt, this.wet), this.msg, this.act, this.pick);
  }
  say(s: Say, urgent = false) { const e = { s, left: 3.4 + s.text.length * 0.055 }; if (urgent) this.queue.unshift(e); else this.queue.push(e); }
  get talking() { return this.queue.length > 0; }
  hush() { this.queue = []; this.acc = 1; }
  /** Offers the winch targets, best first. Null closes it. */
  winch(list: Anchor[] | null, rig: RigState) {
    this.pick.hidden = !list; if (!list) { this.pick.replaceChildren(); return; }
    const yaw = headingOf(rig.quat), what = { tree: 'Tree', rock: 'Rock', prop: 'Load', vehicle: 'Truck' };
    this.pick.replaceChildren(h('div', { class: 'oh-pick-head' }, h('b', {}, list.length ? 'Hook the winch to' : 'Nothing to hook in reach'), h('button', { type: 'button', class: 'oh-x', testid: 'winch-cancel', onclick: () => this.d.cancel() }, 'Cancel')),
      h('div', { class: 'oh-list' }, list.map((a, i) => { const turn = yaw - Math.atan2(a.pos.x - rig.pos.x, a.pos.z - rig.pos.z), strong = a.strength > rig.spec.winch.pull; return h('button', { type: 'button', class: `oh-target${i ? '' : ' best'}`, testid: `winch-${i}`, 'data-anchor': a.id, onpointerenter: () => this.d.over(a.id), onclick: () => this.d.hook(a.id) }, h('span', { class: 'oh-arrow', html: ARROW, style: `transform:rotate(${turn.toFixed(2)}rad)` }), h('span', {}, h('b', {}, `${what[a.kind]}, ${Math.round(a.dist)} m`), h('small', {}, strong ? 'Solid' : a.strength > rig.spec.winch.pull * 0.5 ? 'May give' : 'Weak'))); })));
  }
  get picking() { return !this.pick.hidden; }
  update(dt: number, s: HudState) {
    this.acc += dt; const q = this.queue[0];
    if (q) { q.left -= dt; if (this.shown !== q.s) { this.shown = q.s; const p = PEOPLE[q.s.who]; this.msg.style.setProperty('--tape', p.tape); this.msg.replaceChildren(h('b', {}, `${p.name}. `), q.s.text); toggle(this.msg, 'on', true); this.d.radio(); } if (q.left <= 0) this.queue.shift(); } else if (this.shown) { this.shown = null; toggle(this.msg, 'on', false); }
    const loose = s.strain > 0; if (this.strap.hidden === loose) this.strap.hidden = !loose; if (loose) { text(this.strapText, s.strain > 0.6 ? 'Losing the load. Stop' : 'Load slipping. Slow down'); this.strapBar.style.transform = `scaleX(${Math.min(1, s.strain).toFixed(2)})`; toggle(this.strap, 'bad', s.strain > 0.6); }
    if (this.acc < 0.1) return; this.acc = 0; const r = s.rig, g = s.goal;
    toggle(this.plate, 'none', !g); text(this.title, g ? g.title : 'Free roam'); text(this.step, g ? g.text : 'Open the map for work'); let far = '';
    if (g) { const dx = g.x - r.pos.x, dz = g.z - r.pos.z, m = Math.hypot(dx, dz); this.arrow.style.transform = `rotate(${(headingOf(r.quat) - Math.atan2(dx, dz)).toFixed(2)}rad)`; far = m < 10 ? 'Here' : `${Math.round(m / 5) * 5} m`; } text(this.far, far);
    text(this.speed, String(Math.round(Math.abs(r.speed) * 3.6))); text(this.gear, r.gear < 0 ? 'R' : r.gear === 0 ? 'N' : s.low ? 'L' : String(r.gear)); text(this.modes, [s.awd ? 'AWD' : '', s.lock ? 'LOCK' : ''].filter(Boolean).join(' '));
    const f = Math.min(1, r.fuel / r.spec.tank); this.fuel.style.transform = `scaleX(${f.toFixed(3)})`; toggle(this.fuelBox, 'bad', f < 0.15); this.dmg.style.transform = `scaleX(${(1 - r.damage).toFixed(3)})`; toggle(this.dmgBox, 'bad', r.damage > 0.6);
    this.fuelBox.setAttribute('aria-label', `Fuel ${Math.round(r.fuel)} litres`); this.dmgBox.setAttribute('aria-label', `Condition ${Math.round((1 - r.damage) * 100)} percent`);
    const roll = Math.abs(r.tilt.roll) * DEG, pitch = Math.abs(r.tilt.pitch) * DEG, lean = Math.max(roll, pitch * 0.8); this.tilt.hidden = lean < 11; if (lean >= 11) { text(this.tilt, roll >= pitch * 0.8 ? `Leaning ${Math.round(roll)}°` : `Slope ${Math.round(pitch)}°`); toggle(this.tilt, 'bad', roll > 24 || pitch > 32); }
    const sink = Math.max(0, ...r.wheels.map((w) => w.sink)), water = Math.max(r.water, ...r.wheels.map((w) => w.water)); this.wet.hidden = water < 0.12 && s.mud < 0.1 && sink < 0.1;
    if (!this.wet.hidden) { text(this.wet, water >= 0.12 ? `Water ${Math.round(water * 100)} cm` : `Mud ${Math.round(Math.max(s.mud, sink) * 100)} cm`); toggle(this.wet, 'bad', water >= 0.12 ? water > r.spec.intake - 0.15 : sink > r.spec.axles[0].radius * 0.75); toggle(this.wet, 'water', water >= 0.12); }
    this.act.hidden = !s.prompt || this.picking; if (s.prompt) { const t = s.prompt.text + (s.prompt.note ?? ''); if (this.act.dataset.t !== t) { this.act.dataset.t = t; this.act.disabled = !!s.prompt.tip; toggle(this.act, 'tip', !!s.prompt.tip); this.act.replaceChildren(s.prompt.text, ...(s.prompt.note ? [h('small', {}, s.prompt.note)] : [])); } }
  }
}
