/** Off-road menus. Layout pieces come from the field book screens of the backhoe game. */
import { h, money } from '../../ui/dom';
import { lettering } from '../../ui/lettering';
import { staffSvg } from '../../ui/drawings';
import { back, btn, head } from '../../ui/screens';
import { TYRES, UPS, priceOf, repairCost, specOf, type TyreId, type UpId } from './economy';
import type { OffSave } from './save';
import { MISSIONS, OFF_TITLE, PEOPLE, type Mission, type Say } from './story';
type Act = () => void;
export const radio = (l: Say[]) => h('div', { class: 'log' }, l.map((s) => h('p', { style: `--tape:${PEOPLE[s.who].tape}` }, h('b', {}, PEOPLE[s.who].name), s.text)));
const clock = (x: number) => `${String(Math.floor(x) % 24).padStart(2, '0')}:${String(Math.floor((x % 1) * 60)).padStart(2, '0')}`;
export const purse = (s: OffSave) => h('div', { class: 'purse' }, h('b', { testid: 'cash' }, money(s.cash)), h('span', {}, clock(s.hour)));
export function title(s: OffSave, next: string, a: { go: Act; map: Act; settings: Act; fresh: Act; leave: Act }) {
  const cols = OFF_TITLE.split(' ').map((w) => lettering(w));
  return h('div', { class: 'screen title off-title', testid: 'screen-title' }, h('h1', { class: 'wordmark', 'aria-label': OFF_TITLE }, h('span', { class: 'wm-staff', html: staffSvg(cols.length * 6) }), h('span', { class: 'wm-words' }, cols.map((c) => h('span', { html: c.svg, style: `aspect-ratio:${c.ratio.toFixed(3)}` })))),
    h('nav', { class: 'title-nav' }, h('button', { class: 'b go big', type: 'button', testid: 'btn-continue', onclick: a.go }, s.started ? 'Carry on' : 'Start driving', s.started ? h('small', {}, next) : null), btn('Backhoe', 'btn-mode-dig', a.leave), btn('Settings', 'btn-settings', a.settings), s.started ? btn('Start over', 'btn-new', a.fresh, 'quiet') : null), h('p', { class: 'studio', 'aria-label': 'Roof Top Entertainment' }, h('b', {}, 'RTE'), 'Roof Top Entertainment'));
}
export function jobs(s: OffSave, next: Mission | null, runs: Mission[], name: (id: string) => string, a: { back: Act; open: (m: Mission) => void }) {
  const slip = (m: Mission) => h('button', { type: 'button', class: `slip${s.job?.id === m.id ? ' on' : ''}`, testid: `job-${m.id}`, onclick: () => a.open(m) }, h('span', { class: 'slip-top' }, m.title, h('b', {}, money(m.pay))), h('span', { class: 'slip-what' }, m.cargo ? `${m.cargo.n} x ${m.cargo.name.toLowerCase()}, ${name(m.cargo.from)} to ${name(m.cargo.to)}` : m.teaches), h('span', { class: 'slip-foot' }, `${PEOPLE[m.who].name}, ${PEOPLE[m.who].role}`, s.job?.id === m.id ? h('b', {}, 'In hand') : null));
  return h('div', { class: 'screen page', testid: 'screen-jobs' }, h('header', { class: 'bar' }, back(a.back, 'Map'), head('Work'), h('div', { class: 'bar-end' }, purse(s))), h('div', { class: 'jobs', 'data-keep': 'jobs' }, h('h3', {}, next ? `Next, ${s.done.length + 1} of ${MISSIONS.length}` : 'The valley is open. Every job is done.'), next ? slip(next) : null, h('h3', {}, 'Deliveries'), runs.length ? runs.map(slip) : h('p', { class: 'dim' }, 'Runs for the valley start once you have carried your first load in the Moose.')));
}
export function brief(s: OffSave, m: Mission, name: (id: string) => string, a: { back: Act; take: Act; drop: Act }) {
  const on = s.job?.id === m.id, busy = !!s.job && !on, fact = (k: string, v: string) => h('div', {}, h('dt', {}, k), h('dd', {}, v));
  return h('div', { class: 'screen page brief', testid: 'screen-brief' }, h('header', { class: 'bar' }, back(a.back, 'Work'), head(m.title)), h('div', { class: 'cols' }, h('section', {}, radio(m.brief)), h('section', {}, h('h3', {}, 'The job'), h('ol', { class: 'steps' }, m.steps.map((q, i) => h('li', { class: on && i < s.job!.step ? 'passed' : '' }, q.text))), h('dl', { class: 'facts' }, fact('Pays', money(m.pay)), fact('Truck', m.truck === 'moose' ? 'Flat bed' : 'Any'), m.cargo ? fact('From', name(m.cargo.from)) : null, m.cargo ? fact('To', name(m.cargo.to)) : null))),
    h('footer', { class: 'foot' }, on ? btn('Give it up', 'btn-drop', a.drop, 'quiet') : null, btn(on ? 'Back to it' : busy ? 'Swap to this job' : 'Take the job', 'btn-take', a.take, 'go big')));
}
export function result(s: OffSave, m: Mission, next: Mission | null, a: { go: Act; next: Act }) {
  return h('div', { class: 'screen modal', testid: 'screen-result', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Job done' }, h('div', { class: 'page card' }, head(m.delivery ? 'Delivered' : 'Job done'), h('p', {}, h('b', {}, m.title), `. Paid ${money(m.pay)}. You have ${money(s.cash)}.`), radio(m.done), h('div', { class: 'stack' }, next ? h('button', { type: 'button', class: 'b go', testid: 'btn-next', onclick: a.next }, 'Next job', h('small', {}, next.title)) : null, btn('Keep driving', 'btn-drive', a.go))));
}
export function garage(s: OffSave, sel: string, here: (id: string) => boolean, a: { back: Act; pick: (id: string) => void; drive: Act; tow: Act; repair: Act; fuel: Act; tyre: (t: TyreId) => void; up: (u: UpId) => void; sleep: Act; towFee: number }) {
  const t = s.trucks[sel], spec = specOf(sel, t), cost = repairCost(sel, t.damage), item = (name: string, what: string, end: HTMLElement) => h('div', { class: 'item' }, h('div', {}, h('b', {}, name), h('span', {}, what)), end), fitted = (q = 'Fitted') => h('span', { class: 'fitted' }, q);
  const body = here(sel) ? [
    item(`Condition ${Math.round((1 - t.damage) * 100)}%`, t.damage > 0.5 ? 'Down on power and leaking hope.' : t.damage > 0.03 ? 'Dents. Honest ones.' : 'Nothing to fix.', cost < 5 ? fitted('Sound') : btn(s.cash >= cost ? `Repair ${money(cost)}` : s.cash > 0 ? `Repair ${money(s.cash)} worth` : 'Patch up, free', 'btn-repair', a.repair, 'go')),
    item(`Fuel ${Math.round(t.fuel)} of ${Math.round(spec.tank)} litres`, '$1.60 a litre', t.fuel > spec.tank - 1 ? fitted('Full') : btn('Fill up', 'btn-fuel', a.fuel, 'go')),
    h('h3', {}, 'Tyres'), ...TYRES.map((y) => item(y.name, `${y.what}.`, t.tyres === y.id ? fitted() : btn(t.tyresOwned.includes(y.id) ? 'Fit them' : money(priceOf(sel, y.price)), `btn-tyre-${y.id}`, () => a.tyre(y.id), t.tyresOwned.includes(y.id) ? '' : 'go', !t.tyresOwned.includes(y.id) && s.cash < priceOf(sel, y.price)))),
    h('h3', {}, 'Parts'), ...UPS.map((u) => item(u.name, `${u.what}.`, t.ups.includes(u.id) ? fitted() : btn(money(priceOf(sel, u.price)), `btn-up-${u.id}`, () => a.up(u.id), 'go', s.cash < priceOf(sel, u.price)))),
    h('h3', {}, 'The bunk'), item(`It is ${clock(s.hour)}`, 'Sleep here and set off at seven.', btn('Sleep', 'btn-sleep', a.sleep)),
  ] : [h('p', {}, `The ${spec.name} is out in the valley. Drive another truck to her and climb in, or have Dev tow her home.`), h('div', { class: 'foot' }, btn(s.cash >= a.towFee ? `Tow her here ${money(a.towFee)}` : 'Tow her here, free', 'btn-tow-here', a.tow, 'go'))];
  return h('div', { class: 'screen side', testid: 'screen-garage' }, h('div', { class: 'page sheet' }, h('header', { class: 'bar' }, back(a.back, 'Drive'), head('Yard'), h('div', { class: 'bar-end' }, purse(s))),
    h('div', { class: 'truck-row' }, s.owned.map((id) => h('button', { type: 'button', testid: `truck-${id}`, 'aria-pressed': id === sel ? 'true' : 'false', onclick: () => a.pick(id) }, specOf(id, s.trucks[id]).name, h('small', {}, id === s.active ? 'You are driving' : here(id) ? 'In the yard' : 'Out in the valley')))), h('div', { class: 'scroll', 'data-keep': `yard-${sel}` }, body), here(sel) && sel !== s.active ? btn(`Drive the ${spec.name}`, 'btn-drive-this', a.drive, 'go') : null));
}
