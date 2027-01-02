import { BUCKETS, PAINTS, PATCH_TO, TO_OPEN, TOOLS, TYRES, UPGRADES, boardOpen, chapterState, fuelPar, jobOpen, jobsIn, mmss, nextJob, nextTier, repairCost, startKit, tier, toolFrom, totalStars, type Invoice, type StarLine, type UpgradeId } from '../career/economy';
import { JOBS, SANDBOX_BIOMES } from '../career/jobs';
import type { Save, Settings } from '../career/save';
import { CAST, CHAPTERS, STUDIO, STUDIO_LONG, TITLE } from '../career/story';
import { ADVICE, type TestResult } from '../career/phonetest';
import { wrongKit, type JobDef, type Kit, type Line, type Tool } from '../career/types';
import type { SiteDef } from '../contracts';
import { h, money } from './dom';
import { section, sitePlan, staffSvg, starRow } from './drawings';
import { lettering } from './lettering';

export const head = (s: string) => { const l = lettering(s); return h('h2', { class: 'sign', 'aria-label': s, style: `--ratio:${l.ratio.toFixed(3)}`, html: l.svg }); };
type Act = () => void;
export const btn = (label: string, id: string, onclick: Act, cls = '', disabled = false) => h('button', { class: `b ${cls}`, testid: id, onclick, disabled, type: 'button' }, label);
export const back = (onclick: Act, label = 'Back') => h('button', { class: 'b-back', testid: 'btn-back', onclick, type: 'button' }, h('span', { 'aria-hidden': 'true', html: '<svg viewBox="0 0 20 20"><path d="M12 3l-7 7 7 7M5 10h13"/></svg>' }), label);
const radioLog = (lines: Line[]) => h('div', { class: 'log' }, lines.map((l) => h('p', { style: `--tape:${CAST[l.who].tape}` }, h('b', {}, l.name ?? CAST[l.who].name), l.text)));
const purse = (s: Save) => h('div', { class: 'purse' }, h('b', { testid: 'cash' }, money(s.cash)), h('span', { testid: 'reputation' }, tier(s.rep).name));

// ---------- title ----------
export function titleScreen(s: Save, a: { go: Act; fresh: Act; sandbox: Act; settings: Act; offroad: Act }): HTMLElement {
  const words = TITLE.split(' '), cols = words.map((w) => lettering(w));
  // every word is set to the same measure, like a painted sign
  const word = h('h1', { class: 'wordmark', 'aria-label': TITLE }, h('span', { class: 'wm-staff', html: staffSvg(cols.length * 6) }), h('span', { class: 'wm-words' }, cols.map((c) => h('span', { html: c.svg, style: `aspect-ratio:${c.ratio.toFixed(3)}` }))));
  const next = nextJob(s);
  return h('div', { class: 'screen title', testid: 'screen-title' },
    word,
    h('nav', { class: 'title-nav' },
      h('button', { class: 'b go big', testid: 'btn-continue', onclick: a.go, type: 'button' }, s.started ? 'Carry on' : 'Start work', s.started ? h('small', {}, next ? next.title : 'All jobs done') : null),
      btn('Free dig', 'btn-sandbox', a.sandbox), btn('Settings', 'btn-settings', a.settings), btn('Off-road', 'btn-mode-road', a.offroad), s.started ? btn('New career', 'btn-new', a.fresh, 'quiet') : null),
    h('p', { class: 'studio', 'aria-label': STUDIO_LONG }, h('b', {}, STUDIO), STUDIO_LONG));
}

// ---------- career map ----------
export function mapScreen(s: Save, selected: string, a: { back: Act; garage: Act; contracts: Act; pick: (id: string) => void; open: (j: JobDef) => void; licence: (chapter: number) => void }): HTMLElement {
  const H = innerHeight > innerWidth ? Math.min(560, Math.max(300, innerHeight - 400)) : 340, sec = section(CHAPTERS.map((c) => jobsIn(c.n).length), H), sel = JOBS.find((j) => j.id === selected) ?? JOBS[0];
  const strip = h('div', { class: 'strip-in', style: `width:${sec.width}px;height:${H}px`, html: sec.svg });
  CHAPTERS.forEach((c, i) => {
    const st = chapterState(s, c.n), got = jobsIn(c.n).reduce((t, j) => t + (s.jobs[j.id]?.stars ?? 0), 0);
    strip.append(h('div', { class: `chap ${st}`, style: `left:${sec.starts[i] + 22}px` }, h('b', {}, `${c.n}. ${c.name}`), h('span', {}, st === 'open' ? `${c.place}, ${got} of ${jobsIn(c.n).length * 5} stars` : st === 'licence' ? `${c.place}, ticket needed` : c.place)));
  });
  for (const p of sec.pegs) {
    const job = jobsIn(p.chapter)[p.index], open = jobOpen(s, job), done = s.jobs[job.id], n = JOBS.indexOf(job) + 1;
    strip.append(h('button', {
      class: `peg ${done ? 'done' : open ? 'open' : 'shut'}${job === sel ? ' sel' : ''}`, style: `left:${p.x}px;top:${p.y.toFixed(0)}px`, testid: `job-${job.id}`, 'data-open': open ? 'true' : 'false', type: 'button',
      'aria-label': `Job ${n}, ${job.title}${done ? `, ${done.stars} stars` : open ? ', open' : ', not open yet'}`, 'aria-pressed': job === sel ? 'true' : 'false', onclick: () => a.pick(job.id),
    }, h('span', { class: 'flag' }, String(n)), h('i'), h('span', { class: 'peg-name' }, job.title), done ? h('span', { html: starRow(done.stars) }) : null));
  }
  const scroll = h('div', { class: 'strip', testid: 'job-board', tabindex: '-1' }, strip);
  const st = chapterState(s, sel.chapter), ch = CHAPTERS[sel.chapter - 1], lic = ch.licence, done = s.jobs[sel.id];
  const info = st === 'licence' && lic
    ? [h('div', { class: 'tk-main' }, h('h3', {}, lic.name), h('p', {}, ch.intro), h('p', { class: 'dim' }, lic.why)), h('div', { class: 'tk-side' }, h('b', { class: 'fee' }, money(lic.price)), btn(s.cash >= lic.price ? 'Buy the ticket' : `${money(lic.price - s.cash)} short`, 'btn-licence', () => a.licence(sel.chapter), 'go', s.cash < lic.price))]
    : [h('div', { class: 'tk-main' }, h('h3', {}, sel.title), h('p', {}, `${sel.client}. ${sel.teaches}.`),
        h('p', { class: 'dim' }, done ? `Best ${mmss(done.best)}, ${done.stars} of 5 stars. Repeat work pays less.` : st === 'locked' ? `Finish ${TO_OPEN} jobs in ${CHAPTERS[sel.chapter - 2].name} to get here.` : jobOpen(s, sel) ? ch.intro : 'Finish an earlier job in this chapter first.')),
      h('div', { class: 'tk-side' }, h('b', { class: 'fee' }, money(sel.fee)), btn('Job sheet', 'btn-job', () => a.open(sel), 'go', !jobOpen(s, sel)))];
  const nt = nextTier(s.rep);
  const el = h('div', { class: 'screen page map', testid: 'screen-map' },
    h('header', { class: 'bar' }, back(a.back, 'Title'), head('Jobs'), h('div', { class: 'bar-end' }, purse(s)), h('nav', { class: 'map-nav' }, btn('Contracts', 'btn-contracts', a.contracts, boardOpen(s) ? '' : 'quiet'), btn('Garage', 'btn-garage', a.garage))),
    scroll, h('footer', { class: 'ticket', testid: 'job-ticket' }, info),
    h('p', { class: 'map-note' }, `${totalStars(s)} of ${JOBS.length * 5} stars. ${nt ? `${nt.at - s.rep} reputation to become ${nt.name.toLowerCase()}, which pays ${Math.round(nt.bonus * 100)}% extra.` : 'You are the first call in the county.'}`));
  const peg = sec.pegs[JOBS.indexOf(sel)];
  requestAnimationFrame(() => { scroll.scrollLeft = peg.x - scroll.clientWidth / 2; });
  return el;
}

// ---------- briefing ----------
export function briefScreen(s: Save, job: JobDef, a: { back: Act; start: Act; fit: (k: Partial<Kit>) => void }): HTMLElement {
  const ch = CHAPTERS[job.chapter - 1], first = jobsIn(job.chapter)[0] === job && !s.jobs[job.id], wrong = wrongKit(startKit(s, job), job.objectives.filter((o) => o.stage === 1), job);
  const source = { own: 'Yours', lent: 'On loan, free', hire: '' }, kitName = { bucket: 'bucket', breaker: 'breaker', forks: 'forks' };
  const swap = [wrong.rear && `the ${wrong.rear === 'bucket' ? 'digging bucket' : kitName[wrong.rear]}`, wrong.front && `the ${wrong.front === 'bucket' ? 'loader bucket' : kitName[wrong.front]}`].filter(Boolean).join(' and ');
  const steps = job.objectives.map((o) => h('li', {}, o.text));
  const fact = (k: string, v: string) => h('div', {}, h('dt', {}, k), h('dd', {}, v));
  return h('div', { class: 'screen page brief', testid: 'screen-brief' },
    h('header', { class: 'bar' }, back(a.back, job.contract ? 'Contracts' : 'Jobs'), head(job.title)),
    h('div', { class: 'cols' },
      h('section', {}, swap ? h('div', { class: 'hazard kit-warn', testid: 'kit-warning' }, h('p', {}, h('b', {}, 'Wrong tool on: '), `this job starts with ${swap}.`), btn(`Fit ${swap}`, 'btn-fit', () => a.fit(wrong))) : null,
        first ? h('p', { class: 'intro' }, ch.intro) : null, radioLog(job.brief), job.services ? h('p', { class: 'hazard' }, h('b', {}, 'In the ground: '), job.services) : null,
        h('h3', {}, 'The job'), h('ol', { class: 'steps' }, steps)),
      h('section', {}, h('div', { class: 'plan-box', html: sitePlan(job) }),
        h('dl', { class: 'facts' }, fact('Pays', s.jobs[job.id] ? 'Repeat rate' : money(job.fee)), fact('Time star', `under ${mmss(job.par)}`), fact('Fuel star', `under ${fuelPar(job).toFixed(1)} L`), job.timeLimit ? fact('Hard limit', mmss(job.timeLimit)) : fact('Hard limit', 'None'), ...(job.tools ?? []).map((t) => { const f = toolFrom(s, job, t)!; return fact(TOOLS[t].name, f === 'hire' ? `Hire ${money(TOOLS[t].hire)}` : source[f]); })))),
    h('footer', { class: 'foot' }, btn(s.jobs[job.id] ? 'Do it again' : 'Climb in', 'btn-start', a.start, 'go big')));
}

// ---------- results ----------
export function resultScreen(s: Save, job: JobDef, r: { lines: StarLine[]; count: number; pay: Invoice; repGain: number; promoted: string | null; first: boolean }, a: { next: (() => void) | null; nextTitle: string; again: Act | null; board: Act }): HTMLElement {
  return h('div', { class: 'screen page result', testid: 'screen-result' },
    h('header', { class: 'bar' }, head('Signed off'), h('span', { class: 'bar-sub' }, job.title)),
    h('div', { class: 'cols' },
      h('section', {}, h('ul', { class: 'marks', testid: 'result-stars', 'data-stars': String(r.count) }, r.lines.map((l, i) => h('li', { class: l.got ? 'got' : '', style: `--i:${i}` }, h('span', { html: starRow(l.got ? 1 : 0, 1) }), h('b', {}, l.label), h('span', {}, l.detail)))), radioLog(r.first ? job.done : job.done.slice(0, 1))),
      h('section', {}, h('table', { class: 'invoice', testid: 'invoice' }, h('caption', {}, `Invoice to ${job.client}`), h('tbody', {}, r.pay.lines.map((l) => h('tr', {}, h('td', {}, l.label), h('td', {}, money(l.amount))))), h('tfoot', {}, h('tr', {}, h('td', {}, 'Paid'), h('td', { testid: 'pay-total' }, money(r.pay.total))))),
        h('p', { class: 'after' }, r.repGain ? `Reputation up ${r.repGain}.` : 'Reputation unchanged.', r.promoted ? h('b', {}, ` People now call you ${r.promoted.toLowerCase()}.`) : null, ` Machine condition ${Math.round(s.condition)}%.`))),
    h('footer', { class: 'foot' }, a.again ? btn('Again', 'btn-again', a.again) : null, btn(job.contract ? 'Contract board' : 'Job board', 'btn-board', a.board), a.next ? h('button', { class: 'b go big', testid: 'btn-next', onclick: a.next, type: 'button' }, job.contract ? 'Next contract' : 'Next job', h('small', {}, a.nextTitle)) : null));
}

// ---------- garage ----------
export type GarageTab = 'machine' | 'fittings' | 'paint';
export function garageScreen(s: Save, tab: GarageTab, a: { back: Act; tab: (t: GarageTab) => void; repair: Act; patch: Act; upgrade: (u: UpgradeId) => void; bucket: (b: (typeof BUCKETS)[number]) => void; tool: (t: Tool) => void; bare: (end: keyof Kit) => void; tyres: (b: (typeof TYRES)[number]) => void; paint: (p: (typeof PAINTS)[number]) => void }): HTMLElement {
  const tabs: [GarageTab, string][] = [['machine', 'Machine'], ['fittings', 'Fittings'], ['paint', 'Paint']];
  const own = (owned: boolean, fitted: boolean, price: number, id: string, act: Act) => fitted ? h('span', { class: 'fitted' }, 'Fitted') : btn(owned ? 'Fit it' : money(price), id, act, owned ? '' : 'go', !owned && s.cash < price);
  let body: (HTMLElement | null)[];
  if (tab === 'machine') {
    const cost = repairCost(s);
    body = [
      h('div', { class: 'item' }, h('div', {}, h('b', {}, `Condition ${Math.round(s.condition)}%`), h('div', { class: 'meter' }, h('i', { style: `transform:scaleX(${s.condition / 100})` })), h('span', {}, s.condition < 60 ? 'Worn. She is down on power.' : s.condition > 98 ? 'As good as she gets.' : 'Running well enough.')),
        cost < 9 ? h('span', { class: 'fitted' }, 'Sound') : btn(`Repair ${money(cost)}`, 'btn-repair', a.repair, 'go', s.cash < cost)),
      s.condition < PATCH_TO && s.cash < cost ? h('div', { class: 'item' }, h('div', {}, h('b', {}, 'Dev owes Nora a favour'), h('span', {}, `Patched up to ${PATCH_TO}%, no charge`)), btn('Patch it', 'btn-patch', a.patch, 'go')) : null,
      ...(Object.keys(UPGRADES) as UpgradeId[]).map((id) => {
        const u = UPGRADES[id], lvl = s.upgrades[id], next = u.steps[lvl];
        return h('div', { class: 'item' }, h('div', {}, h('b', {}, u.name), h('span', { class: 'pips', 'aria-label': `Level ${lvl} of ${u.steps.length}` }, u.steps.map((_, i) => h('i', { class: i < lvl ? 'on' : '' }))), h('span', {}, next ? `${next.label}. ${u.what}, +${Math.round((next.value - (lvl ? u.steps[lvl - 1].value : 1)) * 100)}%` : `${u.what}. Nothing left to fit.`)),
          next ? btn(money(next.price), `btn-upgrade-${id}`, () => a.upgrade(id), 'go', s.cash < next.price) : h('span', { class: 'fitted' }, 'Best'));
      }),
    ];
  } else if (tab === 'fittings') {
    const row = (b: { name: string; what: string }, end: HTMLElement) => h('div', { class: 'item' }, h('div', {}, h('b', {}, b.name), h('span', {}, b.what)), end);
    const ends: [keyof Kit, string, string][] = [['rear', 'On the back', 'Digging bucket'], ['front', 'On the front', 'Loader bucket']];
    body = [...ends.flatMap(([end, title, bucket]) => [h('h3', {}, title), row({ name: bucket, what: end === 'rear' ? 'Digs soil, clay and broken stone' : 'Scoops, carries and levels' }, s.kit[end] === 'bucket' ? h('span', { class: 'fitted' }, 'Fitted') : btn('Fit it', `btn-tool-bucket-${end}`, () => a.bare(end))),
      ...(Object.keys(TOOLS) as Tool[]).filter((t) => TOOLS[t].end === end).map((t) => row(TOOLS[t], own(s.tools.includes(t), s.kit[end] === t, TOOLS[t].price, `btn-tool-${t}`, () => a.tool(t))))]),
      h('h3', {}, 'Digging bucket size'), ...BUCKETS.map((b) => row(b, own(s.buckets.includes(b.id), s.bucket === b.id, b.price, `btn-bucket-${b.id}`, () => a.bucket(b)))),
      h('h3', {}, 'Tyres'), ...TYRES.map((b) => row(b, own(s.tyresOwned.includes(b.id), s.tyres === b.id, b.price, `btn-tyres-${b.id}`, () => a.tyres(b))))];
  } else {
    body = [h('div', { class: 'paints' }, PAINTS.map((p) => h('button', { class: `paint${s.paint === p.id ? ' on' : ''}`, style: `--c:${p.hex}`, testid: `btn-paint-${p.id}`, type: 'button', disabled: !s.paints.includes(p.id) && s.cash < p.price, onclick: () => a.paint(p) }, h('i'), h('b', {}, p.name), h('span', {}, s.paint === p.id ? 'On her now' : s.paints.includes(p.id) ? 'Yours' : money(p.price)))))];
  }
  return h('div', { class: 'screen side', testid: 'screen-garage' }, h('div', { class: 'page sheet' },
    h('header', { class: 'bar' }, back(a.back, 'Jobs'), head('Garage'), h('div', { class: 'bar-end' }, purse(s))),
    h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([id, n]) => h('button', { role: 'tab', type: 'button', testid: `tab-${id}`, 'aria-selected': id === tab ? 'true' : 'false', onclick: () => a.tab(id) }, n))),
    h('div', { class: 'scroll', 'data-keep': `garage-${tab}` }, body)));
}

// ---------- settings ----------
export function settingsScreen(s: Settings, touch: boolean, a: { back: Act; change: () => void; test: Act | null; erase: Act }, road = false): HTMLElement {
  const seg = <T extends string>(label: string, id: string, opts: [T, string][], get: () => T, set: (v: T) => void, note = '') => {
    const box = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
    const draw = () => box.replaceChildren(...opts.map(([v, n]) => h('button', { type: 'button', role: 'radio', testid: `set-${id}-${v}`, 'aria-checked': get() === v ? 'true' : 'false', onclick: () => { set(v); draw(); a.change(); } }, n)));
    draw(); return h('div', { class: 'opt' }, h('div', {}, h('b', {}, label), note ? h('span', {}, note) : null), box);
  };
  const yes = (label: string, id: string, get: () => boolean, set: (v: boolean) => void, note = '') => seg(label, id, [['on', 'On'], ['off', 'Off']], () => (get() ? 'on' : 'off'), (v) => set(v === 'on'), note);
  const slide = (label: string, id: string, min: number, max: number, get: () => number, set: (v: number) => void) => {
    const out = h('output', {}, `${Math.round(get() * 100)}%`);
    return h('label', { class: 'opt' }, h('div', {}, h('b', {}, label)), h('input', { type: 'range', min, max, step: 0.05, value: get(), testid: `set-${id}`, oninput: (e: Event) => { set(Number((e.target as HTMLInputElement).value)); out.textContent = `${Math.round(get() * 100)}%`; a.change(); } }), out);
  };
  const i = s.input, v = s.volumes;
  return h('div', { class: 'screen page settings', testid: 'screen-settings' },
    h('header', { class: 'bar' }, back(a.back), head('Settings')),
    h('div', { class: 'cols' },
      h('section', {}, h('h3', {}, 'Controls'),
        road ? null : seg('Backhoe sticks', 'pattern', [['excavator', 'Excavator'], ['backhoe', 'Backhoe']], () => i.pattern, (x) => { i.pattern = x; }, 'Which stick runs the boom'),
        road ? null : yes('Flip boom up and down', 'invert', () => i.invertBoom, (x) => { i.invertBoom = x; }),
        touch ? seg('Steering', 'steering', [['wheel', 'Wheel'], ['buttons', 'Buttons'], ['tilt', 'Tilt']], () => i.steering, (x) => { i.steering = x; }) : null,
        touch ? yes('Left handed', 'left', () => i.leftHanded, (x) => { i.leftHanded = x; }) : null,
        touch ? slide('Control size', 'size', 0.7, 1.4, () => i.size, (x) => { i.size = x; }) : null,
        touch ? yes('Vibration', 'haptics', () => i.haptics, (x) => { i.haptics = x; }) : null,
        yes('Coaching tips', 'tips', () => s.tips, (x) => { s.tips = x; })),
      h('section', {}, h('h3', {}, 'Sound'),
        slide('Everything', 'master', 0, 1, () => v.master, (x) => { v.master = x; }), slide(road ? 'Engine' : 'Engine and hydraulics', 'machine', 0, 1, () => v.machine, (x) => { v.machine = x; }),
        slide(road ? 'Mud, water and knocks' : 'Digging and knocks', 'effects', 0, 1, () => v.effects, (x) => { v.effects = x; }), slide('Birds and weather', 'ambience', 0, 1, () => v.ambience, (x) => { v.ambience = x; }), slide('Music', 'music', 0, 1, () => v.music, (x) => { v.music = x; }),
        h('h3', {}, 'Picture'), seg('Detail', 'quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], () => s.quality, (x) => { s.quality = x; }, 'Lower it if the game stutters'),
        road ? null : h('div', { class: 'opt' }, h('div', {}, h('b', {}, 'Phone test'), h('span', {}, a.test ? 'Half a minute of heavy work, then a card to screenshot. Nothing is sent anywhere.' : 'Run it from the title screen, not in the middle of a job.')), a.test ? btn('Run it', 'btn-phonetest', a.test) : null),
        h('h3', {}, 'Save'), h('div', { class: 'opt' }, h('div', {}, h('b', {}, 'Erase this career'), h('span', {}, 'Settings are kept')), btn('Erase', 'btn-erase', a.erase, 'bad')))));
}

// ---------- small dialogs ----------
export function dialog(id: string, title: string, body: (HTMLElement | string)[], buttons: HTMLElement[]): HTMLElement {
  return h('div', { class: 'screen modal', testid: id, role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'page card' }, head(title), ...body.map((b) => (typeof b === 'string' ? h('p', {}, b) : b)), h('div', { class: 'stack' }, buttons)));
}
export const jobList = (job: JobDef, passed: Set<string>) => h('ol', { class: 'steps' }, job.objectives.map((o) => h('li', { class: passed.has(o.id) ? 'passed' : '' }, o.text)));
export function sandboxScreen(a: { back: Act; go: (b: SiteDef['biome']) => void }): HTMLElement {
  const note: Record<SiteDef['biome'], string> = { village: 'Topsoil over clay', farm: 'Wet and heavy', suburb: 'Topsoil over clay', quarry: 'Gravel over rock', highway: 'At night', coast: 'Sand, it caves in' };
  return h('div', { class: 'screen page sandbox', testid: 'screen-sandbox' }, h('header', { class: 'bar' }, back(a.back, 'Title'), head('Free dig')), h('p', { class: 'lead' }, 'No client and no clock. Your own machine, as it stands in the garage.'),
    h('div', { class: 'places' }, SANDBOX_BIOMES.map((b) => h('button', { type: 'button', class: 'place', testid: `sandbox-${b.biome}`, onclick: () => a.go(b.biome) }, h('b', {}, b.name), h('span', {}, note[b.biome])))));
}

// ---------- contract board ----------
const LEVELS = ['Light', 'Steady', 'Solid', 'Heavy', 'Hard'], SKY: Record<SiteDef['weather'], string> = { clear: 'clear', cloudy: 'overcast', rain: 'rain', fog: 'fog' };
const clock = (hour: number) => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.round((hour % 1) * 60)).padStart(2, '0')}`;
export function contractsScreen(s: Save, list: JobDef[] | null, now: Date, a: { back: Act; open: (j: JobDef) => void }): HTMLElement {
  const signed = s.board.signed, day = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return h('div', { class: 'screen page contracts', testid: 'screen-contracts' },
    h('header', { class: 'bar' }, back(a.back, 'Jobs'), head('Contracts'), h('div', { class: 'bar-end' }, purse(s))),
    list
      ? h('p', { class: 'lead' }, h('b', {}, day), `. Sign one off and another goes up. A fresh board every morning.${signed ? ` ${signed} done so far.` : ''}`)
      : h('p', { class: 'lead', testid: 'contracts-locked' }, `People ring once they have heard of you. Finish ${TO_OPEN} jobs in ${CHAPTERS[1].name} and this board fills up with new work every day.`),
    list ? h('div', { class: 'slips' }, list.map((j, i) => h('button', { type: 'button', class: 'slip', testid: `contract-${i}`, 'data-index': j.contract!.index, 'data-level': j.contract!.level, onclick: () => a.open(j) },
      h('span', { class: 'slip-top' }, h('b', {}, j.title), h('b', { class: 'fee' }, money(j.fee))),
      h('span', { class: 'slip-what' }, j.objectives.map((o) => o.text).join('. ')),
      h('span', { class: 'slip-foot' }, `${j.site.name}, ${clock(j.site.hour)}, ${SKY[j.site.weather]}`, h('i', { class: `lv lv${j.contract!.level}` }, LEVELS[j.contract!.level - 1]))))) : null);
}

// ---------- phone test ----------
export function testBanner(stop: Act): { el: HTMLElement; left: HTMLElement } {
  const left = h('span', { role: 'status' }, 'Warming up');
  return { left, el: h('div', { class: 'test-bar', testid: 'screen-testing' }, h('div', {}, h('b', {}, 'Phone test'), left), btn('Stop', 'btn-stop-test', stop)) };
}
/** One card with everything on it, sized to fit a single screenshot. */
export function testResultScreen(r: TestResult, a: { back: Act; again: Act }): HTMLElement {
  const row = (k: string, v: string, id?: string) => h('div', {}, h('dt', {}, k), h('dd', { testid: id ?? null }, v)), ms = (v: number) => `${v.toFixed(1)} ms`, p = r.perf;
  return h('div', { class: 'screen page phonetest', testid: 'screen-phonetest' },
    h('header', { class: 'bar' }, back(a.back, 'Settings'), head('Phone test')),
    h('div', { class: 'test-card' },
      h('div', { class: `verdict v-${r.verdict.toLowerCase()}` }, h('b', { testid: 'test-verdict' }, r.verdict), h('span', {}, r.cut ? `Stopped early. ${ADVICE[r.verdict]}` : ADVICE[r.verdict])),
      h('dl', { class: 'facts' },
        row('Average', `${r.average.toFixed(0)} fps`, 'test-average'), row('Worst second', `${r.worst.toFixed(0)} fps`, 'test-worst'),
        ...(p ? [row('Slow frames', ms(p.frameP95)), row('Physics', `${ms(p.simMs)}, peak ${p.simP95.toFixed(1)}`), row('Picture', `${ms(p.viewMs)}, peak ${p.viewP95.toFixed(1)}`)] : []),
        row('Detail', r.stats.quality), row('Drawn at', r.canvas), row('Draw calls', `${r.stats.drawCalls}, ${Math.round(r.stats.triangles / 1000)}k triangles`),
        row('Window', `${r.window} at ${r.ratio}x`), row('Screen', r.screen), row('Browser', r.browser), row('System', r.system)),
      h('p', { class: 'dim' }, `${r.when}. Kept on this device. Screenshot it to share.`)),
    h('footer', { class: 'foot' }, btn('Run it again', 'btn-again', a.again), btn('Done', 'btn-test-done', a.back, 'go big')));
}
