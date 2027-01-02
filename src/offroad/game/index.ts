import '../../ui/style.css';
import './off.css';
import { h, money } from '../../ui/dom';
import { back, btn, dialog, head, settingsScreen } from '../../ui/screens';
import type { OffDeps, OffGame } from '../contracts';
import { EDGE } from '../physics/edge';
import { WAYS, buildRegion } from '../region';
import { FUEL_PRICE, RELOAD_FEE, RIGHT_FEE, TOW_FEE, TYRES, UPS, fill, fuelFor, priceOf, repairCost, specOf } from './economy';
import { OffHud, headingOf, type HudState } from './hud';
import { describe, mapView, type MapView, type Mark } from './map';
import * as S from './save';
import { brief, garage, jobs, purse, result, title } from './screens';
import { OFF_TITLE, STUCK, type Mission, type Say } from './story';
import { Work, type Goal, type Prompt } from './work';

const YARD = [{ x: -222, z: -250 }, { x: -214, z: -251 }, { x: -206, z: -252 }], dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
export function createOffGame(d: OffDeps): OffGame {
  const { bus, off, sim, input, view, audio, root } = d; document.title = OFF_TITLE;
  let disk: Storage | undefined; try { disk = window.localStorage; } catch { /* blocked: play without saving */ }
  let save = S.load(disk), paused = true, settle = 0, driving = false, escape: (() => void) | null = null, map: MapView | null = null, quality = save.settings.quality, dead = false;
  let touch = matchMedia('(pointer: coarse)').matches; const cleanup: (() => void)[] = [], listen = (t: EventTarget, e: string, f: (e: Event) => void) => { t.addEventListener(e, f); cleanup.push(() => t.removeEventListener(e, f)); };
  listen(window, 'pointerdown', (e) => { touch = (e as PointerEvent).pointerType !== 'mouse'; });
  const ui = h('div', { class: 'bhs off' }), stage = h('div', { class: 'stage' }), layer = h('div', { class: 'hud-layer' }), veil = h('div', { class: 'veil', 'aria-hidden': 'true' }); ui.append(layer, stage, veil); root.append(ui);
  type Sound = 'tap' | 'open' | 'close' | 'buy' | 'error' | 'success' | 'levelup' | 'star'; const sound = (s: Sound) => bus.emit('ui', { sound: s });
  ui.addEventListener('click', (e) => { const b = (e.target as Element).closest('button'); if (!b) return; if (!b.matches('.go')) sound('tap'); b.blur(); });

  const hud = new OffHud({ action: act, map: () => mapScreen(), hook: (id) => { const ok = sim.attachWinch(id); closeWinch(); if (!ok) { sound('error'); hud.say({ who: 'dev', text: 'The cable will not reach that one.' }, true); } }, over: (id) => view.setAnchors(sim.anchors(6), id), cancel: closeWinch, radio: () => bus.emit('ui', { sound: 'radio' }) });
  const work = new Work(sim, save, {
    say: (s) => hud.say(s), step: () => { sound('success'); persist(); }, sound, done: (m, pay) => finished(m, pay),
  });
  work.scouted = (t) => { S.reveal(save.fog, t.x, t.z, t.id === 'tower-top' ? 190 : 165); hud.say({ who: 'imani', text: 'Got it. Your map has the ground round there now: ways, water and the soft bits.' }); persist(); };

  // ---------- saving ----------
  let groundAt = 0, loaded = false;
  /** Said once. Driving goes on; the pause page keeps the reminder while it lasts. */
  let kept = true, told = false;
  const write = () => { kept = S.store(disk, save); }, warn = () => { told = true; const note = h('div', { class: 'oh-note', role: 'status', testid: 'save-warning' }, h('p', {}, h('b', {}, 'This drive is not being saved. '), disk ? 'Your device is out of space. Free some up and saving starts again by itself.' : 'This browser does not let the game store anything. Private browsing often does that.'), btn('OK', 'btn-save-ok', () => note.remove())); layer.append(note); };
  function persist(ground = false) { if (!loaded) return; work.collect(); write(); if (kept && (ground || save.seconds - groundAt > 60)) { groundAt = save.seconds; S.storeGround(disk, sim.packGround()); } }
  const applySettings = () => { input.setOptions(save.settings.input); audio.setVolumes(save.settings.volumes); };
  const sky = () => { const w = work.mission?.weather ?? 'clear'; view.setTime(save.hour); view.setWeather(w); audio.setSky(save.hour, w); };
  const behindVeil = (f: () => void) => { veil.classList.add('on'); setTimeout(() => { if (dead) return; f(); setTimeout(() => veil.classList.remove('on'), 120); }, 60); };
  const show = (el: HTMLElement | null, esc: (() => void) | null = null) => {
    const keep = stage.querySelector('[data-keep]'), top = keep?.scrollTop ?? 0, key = keep?.getAttribute('data-keep'); map?.dispose(); map = null;
    stage.replaceChildren(...(el ? [el] : [])); escape = esc; const now = stage.querySelector('[data-keep]'); if (now && now.getAttribute('data-keep') === key) now.scrollTop = top;
  };
  const hold = () => { paused = true; input.setEnabled(false); closeWinch(); audio.setScene('paused'); layer.hidden = true; };
  function drive() { show(null); driving = true; layer.hidden = false; if (!hud.el.isConnected) layer.append(hud.el); paused = false; if (view.camera === 'menu') view.setCamera('chase'); input.setEnabled(true); audio.setScene('drive'); wasGoal = ''; }

  // ---------- title ----------
  function titlePage() {
    if (driving) persist(true); driving = false; hold(); view.setGoal(null); view.setCamera('menu'); audio.setScene('menu');
    show(title(save, work.mission?.title ?? work.next?.title ?? 'Free roam', {
      go: () => { sound('open'); const first = !save.started; save.started = true; drive(); if (first) { work.take(work.next!); persist(); } else if (!save.job && work.next) hud.say({ who: 'nora', text: `Morning. ${work.next.title} is waiting when you are. It is on the map page.` }); },
      map: () => mapScreen(), settings: () => settings(titlePage), leave: () => { persist(true); d.leave(); },
      fresh: () => show(dialog('dialog-new', 'Start over?', ['Your money, trucks, map and ruts go back to day one. The backhoe game is not touched.'], [btn('Start over', 'btn-confirm-new', () => { save = work.save = S.fresh(save.settings); S.storeGround(disk, null); groundAt = 0; known(); behindVeil(() => { work.rebuild(); view.load(sim.region, sim); sky(); write(); settle = 1.5; titlePage(); }); }, 'bad'), btn('Keep it', 'btn-cancel', titlePage)]), titlePage),
    }));
  }
  function settings(then: () => void) {
    show(settingsScreen(save.settings as Parameters<typeof settingsScreen>[0], touch, { back: then, change: () => { applySettings(); if (quality !== save.settings.quality) view.setQuality((quality = save.settings.quality)); write(); }, test: null, erase: () => show(dialog('dialog-erase', 'Erase this save?', ['Money, trucks, map and ruts go back to day one. The backhoe game is not touched.'], [btn('Erase it', 'btn-confirm-erase', () => { save = work.save = S.fresh(save.settings); S.storeGround(disk, null); known(); behindVeil(() => { work.rebuild(); view.load(sim.region, sim); sky(); write(); titlePage(); }); }, 'bad'), btn('Keep it', 'btn-cancel', () => settings(then))]), () => settings(then)) }, true), then);
  }

  // ---------- map and work ----------
  const name = (id: string) => work.place(id).name;
  function marks(): Mark[] {
    const out: Mark[] = [], g = work.goal(); for (const p of sim.region.places) { if (p.kind === 'vehicle' || (p.kind === 'sign' && !S.seen(save.fog, p.x, p.z))) continue; if (g && dist(p, g) < 3) continue; const known = ['garage', 'fuel', 'watchtower'].includes(p.kind) || p.id === 'depot' || S.seen(save.fog, p.x, p.z); if (!known || p.kind === 'sign') continue; out.push({ id: p.id, x: p.x, z: p.z, label: p.name, kind: p.kind === 'garage' ? 'yard' : p.kind === 'fuel' ? 'fuel' : p.kind === 'watchtower' ? 'tower' : 'place', dim: save.scouted.includes(p.id) }); }
    const same = (q: { x: number; z: number }) => g && dist(q, g) < 3; for (const id of Object.keys(save.trucks)) { const w = work.where(id); if (id !== save.active && w && work.mayDrive(id) && !same(w.pos)) out.push({ id: `truck-${id}`, x: w.pos.x, z: w.pos.z, label: specOf(id, save.trucks[id]).name, kind: 'truck' }); }
    for (const c of work.lost()) { const p = sim.props.find((q) => q.def.id === c.id); if (p && !same(p.pos)) out.push({ id: `crate-${c.id}`, x: p.pos.x, z: p.pos.z, label: 'Dropped load', kind: 'crate' }); }
    save.route.forEach((p, i) => out.push({ id: `way-${i}`, x: p.x, z: p.z, label: String(i + 1), kind: 'way' })); if (g) out.push({ id: 'goal', x: g.x, z: g.z, label: g.title, kind: 'goal' });
    const y = headingOf(sim.state.quat); out.push({ id: 'you', x: sim.state.pos.x, z: sim.state.pos.z, label: 'You', kind: 'you', yaw: Math.atan2(Math.sin(y), -Math.cos(y)) }); return out;
  }
  function mapScreen(at?: { x: number; z: number; zoom: number }) {
    hold(); const from = driving ? drive : titlePage, you = sim.state.pos, info = h('footer', { class: 'ticket', testid: 'map-card' }), m = mapView(sim.region, save.fog, (x, z, id) => ask(x, z, id));
    const draw = () => m.set(marks(), save.route, you), g = work.goal();
    const rest = () => info.replaceChildren(h('div', { class: 'tk-main' }, h('h3', {}, g ? g.title : 'No job in hand'), h('p', {}, g ? `${g.text}. ${Math.round(dist(g, you) / 10) * 10} m as the crow flies.` : 'Pick one up under Work, or go and look at something.'), h('p', { class: 'dim' }, save.route.length ? `Route of ${save.route.length}. The arrow follows it.` : 'Tap the map to ask about the ground or plan a route.')), h('div', { class: 'tk-side' }, h('div', { class: 'tk-row' }, save.route.length ? btn('Clear route', 'btn-clear-route', () => { save.route = []; draw(); rest(); }, 'quiet') : null, btn('Work', 'btn-work', board, 'go'))));
    const ask = (x: number, z: number, id: string | null) => {
      const mark = marks().find((q) => q.id === id), wp = id?.startsWith('way-') ? Number(id.slice(4)) : -1, p = mark && sim.region.places.find((q) => q.id === id); m.pick(x, z);
      info.replaceChildren(h('div', { class: 'tk-main' }, h('h3', {}, wp >= 0 ? `Waypoint ${wp + 1}` : mark?.label ?? 'This spot'), h('p', {}, describe(sim.region, save.fog, x, z)), h('p', { class: 'dim' }, p?.kind === 'watchtower' ? (save.scouted.includes(p.id) ? 'Scouted.' : 'Stop beneath it and climb to uncover the map.') : `${Math.round(dist({ x, z }, you) / 10) * 10} m away.`)),
        h('div', { class: 'tk-side' }, h('div', { class: 'tk-row' }, btn('Done', 'btn-ask-close', () => { rest(); }, 'quiet'), wp >= 0 ? btn('Remove', 'btn-way-remove', () => { save.route.splice(wp, 1); draw(); rest(); }) : btn('Add to route', 'btn-way-add', () => { if (save.route.length < 12) save.route.push({ x: Math.max(6 - EDGE, Math.min(EDGE - 6, x)), z: Math.max(6 - EDGE, Math.min(EDGE - 6, z)) }); draw(); rest(); }, 'go', save.route.length >= 12))));
    };
    rest(); show(h('div', { class: 'screen page valley', testid: 'screen-map' }, h('header', { class: 'bar' }, back(from, driving ? 'Drive' : 'Title'), head('Map'), h('div', { class: 'bar-end' }, purse(save))), m.el, info), from); map = m; draw();
    // open on the truck and the goal together, as close as that allows
    const b = m.el.getBoundingClientRect(), to = goal && driving ? goal : g ?? you, fit = Math.min((b.width - 110) / Math.max(60, Math.abs(to.x - you.x)), (b.height - 120) / Math.max(60, Math.abs(to.z - you.z)), 1.5); m.focus(at?.x ?? (you.x + to.x) / 2, at?.z ?? (you.z + to.z) / 2, at?.zoom ?? fit);
  }
  function board() { hold(); show(jobs(save, work.next, work.runs, name, { back: () => mapScreen(), open: sheet }), () => mapScreen()); }
  function sheet(m: Mission) { sound('open'); hold(); show(brief(save, m, name, { back: board, drop: () => { work.drop(); persist(); board(); }, take: () => { if (save.job?.id !== m.id) { work.take(m); hud.hush(); persist(); sky(); } drive(); } }), board); }
  function finished(m: Mission, _pay: number) {
    persist(); sound('levelup'); hud.hush(); if (m.id === 'sump' || m.id === 'osei') {
      if (m.id === 'sump') { if (!save.owned.includes('moose')) save.owned.push('moose'); work.put('pike', { ...YARD[0], yaw: 0 }); }
      else { const camp = work.place('camp'); if (save.active === 'osei') { const mine = save.owned.includes('moose') ? 'moose' : 'pike'; work.put(mine, { x: camp.x - 4, z: camp.z + 2, yaw: 0 }); sim.enter(mine); save.active = mine; } work.put('osei', { x: camp.x + 6, z: camp.z - 4, yaw: 0 }); }
      wasGoal = ''; persist();
    }
    wait = 1.2; after = () => { hold(); show(result(save, m, work.next, { go: drive, next: () => sheet(work.next!) }), drive); };
  }
  let wait = 0, after: (() => void) | null = null;

  // ---------- yard, fuel, recovery ----------
  const inYard = (id: string) => { const w = work.where(id); return !!w && dist(w.pos, work.place('garage')) < 24; };
  const pay = (cost: number, f: () => void) => { if (save.cash < cost) { sound('error'); return false; } save.cash -= cost; f(); sound('buy'); return true; };
  const bay = (id: string) => YARD.find((b) => Object.keys(save.trucks).every((o) => o === id || dist(work.where(o)?.pos ?? { x: 0, z: 0 }, b) > 6)) ?? YARD[2];
  /** Money first; with none left it costs the afternoon instead. */
  const charge = (fee: number, hours: number) => { if (save.cash >= fee) save.cash -= fee; else { save.hour = (save.hour + hours) % 24; } };
  const refuel = () => { const q = fill(save.cash, sim.state.fuel, sim.state.spec.tank); save.cash -= q.cost; sim.setFuel(sim.state.fuel + q.litres); sound('buy'); persist(); };
  function yard(sel = save.active) {
    hold(); work.collect(); const t = save.trucks[sel], again = () => { persist(); yard(sel); }, fit = () => { sim.setSpec(sel, specOf(sel, t)); };
    const fuelTo = (l: number) => work.tend(sel, () => sim.setFuel(l)), hurt = (x: number) => work.tend(sel, () => sim.setDamage(x));
    show(garage(save, sel, inYard, {
      back: drive, pick: (id) => yard(id), towFee: TOW_FEE,
      drive: () => { behindVeil(() => { if (sim.enter(sel)) save.active = sel; drive(); persist(); }); }, tow: () => { work.put(sel, { ...bay(sel), yaw: 0 }); charge(TOW_FEE, 2); if (t.fuel < 15) fuelTo(15); sky(); sound('buy'); again(); },
      repair: () => { const c = repairCost(sel, t.damage); if (save.cash >= c) { save.cash -= c; hurt(0); } else if (save.cash > 0) { hurt(t.damage * (1 - save.cash / c)); save.cash = 0; } else { hurt(Math.min(t.damage, 0.4)); save.hour = (save.hour + 2) % 24; } sound('buy'); again(); },
      fuel: () => { const q = fill(save.cash, t.fuel, specOf(sel, t).tank); save.cash -= q.cost; fuelTo(t.fuel + q.litres); sound('buy'); again(); },
      tyre: (id) => { const own = t.tyresOwned.includes(id); pay(own ? 0 : priceOf(sel, TYRES.find((y) => y.id === id)!.price), () => { if (!own) t.tyresOwned.push(id); t.tyres = id; fit(); }); again(); },
      up: (id) => { pay(priceOf(sel, UPS.find((u) => u.id === id)!.price), () => { t.ups.push(id); fit(); }); again(); }, sleep: () => { save.hour = 7; sky(); sound('success'); again(); },
    }), drive);
  }
  function recover(reason?: string) {
    hold(); const fee = (n: number, hrs: string) => (save.cash >= n ? money(n) : `Free, takes ${hrs}`), opt = (t: string, note: string, id: string, f: () => void, cls = '') => h('button', { type: 'button', class: `b ${cls}`, testid: id, onclick: f }, t, h('small', {}, note));
    const low = Math.ceil(Math.max(0, fuelFor(sim.state.spec, work.toFuel()) - sim.state.fuel) * FUEL_PRICE), can = Math.min(low, save.cash >= RIGHT_FEE ? save.cash - RIGHT_FEE : save.cash);
    const go = (at: { x: number; z: number; yaw: number }, cost: number, hrs: number) => { charge(cost, hrs); sim.recover(at); const need = fuelFor(sim.state.spec, work.toFuel()), short = need - sim.state.fuel; if (short > 0) { sim.setFuel(need); save.cash -= Math.min(save.cash, Math.ceil(short * FUEL_PRICE)); } if (sim.state.damage > 0.85) sim.setDamage(0.85); sky(); persist(); tipped = 0; drive(); };
    show(dialog('dialog-recover', 'Recovery', [reason ?? 'Nobody gets left in this valley. Dev comes out. If you are low he brings just enough fuel to reach more, at pump price.'], [
      opt('Back on the nearest track', fee(RIGHT_FEE, 'an hour') + (can > 0 ? `, and ${money(can)} of fuel` : low ? ', fuel on the house' : ''), 'btn-recover-near', () => go(work.safe(sim.state.pos), RIGHT_FEE, 1), 'go'), opt('Tow to the Yard', fee(TOW_FEE, 'two hours'), 'btn-recover-yard', () => go({ ...bay(save.active), yaw: 0 }, TOW_FEE, 2)),
      work.lost().length ? opt('Send another load', fee(RELOAD_FEE, 'an hour'), 'btn-reload', () => { charge(RELOAD_FEE, 1); work.reload(); persist(); drive(); }) : null, btn('Keep trying', 'btn-cancel', drive, 'quiet'),
    ].filter((b): b is HTMLButtonElement => !!b)), drive);
  }
  function pause() {
    if (!driving || stage.childElementCount) return; sound('open'); persist(true); hold(); const g = work.goal();
    const el = dialog('screen-pause', 'Paused', [g ? `${g.title}. ${g.text}.` : 'No job in hand.', ...(kept ? [] : [disk ? 'Not being saved: no space on this device.' : 'Not being saved: this browser does not allow it.'])], [btn('Drive', 'btn-resume', drive, 'go'), btn('Map', 'btn-map', () => mapScreen()), btn('Work', 'btn-pause-work', board), btn('Recovery', 'btn-recover', () => recover()), inYard(save.active) ? btn('Yard', 'btn-yard', () => yard()) : null, btn('Settings', 'btn-settings', () => settings(() => { show(null); pause(); })), btn('Title', 'btn-title', titlePage, 'quiet')].filter((b): b is HTMLButtonElement => !!b)); el.firstElementChild!.classList.add('pausecard'); show(el, drive);
  }

  // ---------- on the road ----------
  function prompt(): Prompt | null {
    const p = work.prompt(); if (p) return p; const st = sim.state; if (Math.abs(st.speed) > 0.9) return null;
    const f = work.place('fuel'); if (dist(f, st.pos) < f.r + 4 && st.fuel < st.spec.tank - 1) { const q = fill(save.cash, st.fuel, st.spec.tank); return { id: 'fuel', text: 'Fill up', note: q.cost ? `${Math.round(q.litres)} litres, ${money(q.cost)}` : 'On the house', run: refuel }; }
    if (save.done.length && inYard(save.active)) return { id: 'yard', text: 'Open the Yard', note: 'Repairs, tyres, parts, trucks', run: () => yard() }; return work.tip();
  }
  function act() { if (paused || !driving) return; const p = prompt(); if (p) { p.run(); if (!paused) persist(); } }
  function closeWinch() { if (hud.picking) { hud.winch(null, sim.state); view.setAnchors([], null); } }
  function winch() { if (paused || !driving) return; if (hud.picking) return closeWinch(); if (sim.state.winch.on) { sim.releaseWinch(); return; } const a = sim.anchors(innerHeight < 480 ? 4 : 6); hud.winch(a, sim.state); view.setAnchors(a, a[0]?.id ?? null); }
  cleanup.push(input.on('winch', winch) as unknown as () => void, input.on('map', () => { if (driving && !stage.childElementCount) mapScreen(); }) as unknown as () => void, input.on('pause', pause) as unknown as () => void, input.on('action', act) as unknown as () => void);
  const tell = (t: string, who: Say['who'] = 'dev') => { if (driving) hud.say({ who, text: t }, true); }, cool = new Map<string, number>(), once = (k: string, every: number, f: () => void) => { if ((cool.get(k) ?? -1e9) + every < save.seconds) { cool.set(k, save.seconds); f(); } };
  cleanup.push(off.on('off:cargoLost', () => once('cargo', 8, () => tell('Something just fell off your truck, and it was not me. Go back and load it again.', 'wilk'))), off.on('off:rollover', () => { tipped = Math.max(tipped, 0.01); }),
    off.on('off:winch', (e) => { closeWinch(); if (e.what === 'snap') tell('Cable or tree, something gave. Pick a stouter one and pull slower.'); else if (e.what === 'attach' && !save.hints.winch) { save.hints.winch = 1; tell('Hooked. Reel in, and help with a little throttle. Tap the winch again to let go.'); } }),
    off.on('off:stall', (e) => once(`stall-${e.why}`, 10, () => tell(e.why === 'water' ? 'She has swallowed water. Winch her out, or call recovery from the pause page.' : e.why === 'fuel' ? 'Out of fuel. Pause and call recovery, I will bring a can.' : 'The engine has had enough knocks. Pause and call recovery, then the Yard.'))));
  listen(window, 'keydown', (e) => { const k = e as KeyboardEvent; if (k.key === 'Escape' && !k.repeat && stage.childElementCount && escape) { k.stopImmediatePropagation(); k.preventDefault(); escape(); } });
  const leaving = () => { if (driving) persist(true); }; listen(document, 'visibilitychange', () => { if (document.hidden) { leaving(); if (driving && !paused) pause(); } }); listen(window, 'pagehide', leaving);

  /** Coaching when going nowhere: one idea at a time, easiest first, and silent once it has been learned. */
  let stuckFor = 0, hintAt = 0; const given = new Set<string>();
  function coach(dt: number) {
    const st = sim.state, c = input.controls; if (!save.settings.tips) return; if (st.stuck > 0.55) stuckFor += dt; else { stuckFor = Math.max(0, stuckFor - dt * 2); if (!stuckFor) { given.clear(); hintAt = 0; } return; }
    if (stuckFor < 2.5 || stuckFor < hintAt || hud.talking) return; const idea = (k: string, when: boolean, t: string, most = 4) => { if (!when || given.has(k) || (save.hints[k] ?? 0) >= most) return false; given.add(k); save.hints[k] = (save.hints[k] ?? 0) + 1; hintAt = stuckFor + 6; tell(t); return true; };
    if (idea('ease', c.throttle > 0.8, STUCK.ease) || idea('awd', !c.awd, STUCK.awd, 9) || idea('low', c.range !== 'low', STUCK.low, 9) || idea('lock', !c.diffLock, STUCK.lock, 9) || idea('back', c.direction >= 0, STUCK.back)) return;
    const a = st.winch.on ? null : sim.anchors(1)[0]; if (st.winch.on) return; if (a) idea('winch', true, STUCK.winch(a.kind === 'vehicle' ? 'a truck' : `a ${a.kind}`), 9); else idea('tow', true, STUCK.tow, 9);
  }
  /** A load lets go slowly enough to save it: say so while there is still time. */
  let slipping = false;
  function straps() {
    const x = sim.state.cargoStrain ?? 0, was = slipping; slipping = sim.state.cargo.length > 0 && x > (slipping ? 0.12 : 0.25); if (!slipping || was) return;
    once('strain', 4, () => sound('error')); if (save.settings.tips && (save.hints.strain ?? 0) < 3) once('strain-say', 30, () => { save.hints.strain = (save.hints.strain ?? 0) + 1; tell('The straps are stretching. Slow down and get her standing straight.', 'wilk'); });
  }
  let acc = 0, saveAt = 0, wasGoal = '', goal: Goal | null = null, offer: Prompt | null = null, tipped = 0;
  const mudAt = () => { const r = sim.region, p = sim.state.pos, v = Math.round((p.z + r.size / 2) / r.cell) * r.n + Math.round((p.x + r.size / 2) / r.cell); return r.mud[v] ?? 0; };

  /** Everybody knows the Yard and the tarmac. The rest has to be looked at. */
  const known = () => { S.reveal(save.fog, -215, -250, 70); for (const p of WAYS[0].line) S.reveal(save.fog, p[0], p[1], 26); };
  applySettings(); veil.classList.add('on');
  // first frame: build the valley behind the cover
  setTimeout(() => { if (dead) return; work.rebuild(S.loadGround(disk), buildRegion()); view.load(sim.region, sim); if (quality !== 'auto') view.setQuality(quality); known(); sky(); loaded = true; settle = 1.5; titlePage(); setTimeout(() => veil.classList.remove('on'), 150); }, 30);
  return {
    get paused() { return !loaded || (paused && settle <= 0); },
    update(dt) {
      if (!loaded) return; if (settle > 0) settle -= dt; if (after && (wait -= dt) <= 0) { const f = after; after = null; f(); } if (paused || !driving) return;
      save.seconds += dt; save.hour = (save.hour + dt / 240) % 24; acc += dt; coach(dt); straps(); if (!kept && !told) warn();
      const st = sim.state, over = Math.abs(st.tilt.roll) > 1.15 || Math.abs(st.tilt.pitch) > 1.3; tipped = over && Math.abs(st.speed) < 1 ? tipped + dt : 0; if (tipped > 3) { tipped = -20; recover('She is on her side. Nobody saw. Dev can have her on her wheels again.'); return; }
      if (acc >= 0.2) {
        acc = 0; work.update(); if (paused) return; offer = prompt(); goal = work.goal(); S.reveal(save.fog, st.pos.x, st.pos.z, 34);
        if (save.route.length) { if (dist(save.route[0], st.pos) < 15) { save.route.shift(); sound('star'); } const r = save.route[0]; if (r) goal = { x: r.x, z: r.z, title: goal?.title ?? 'Your route', text: save.route.length > 1 ? `Next of ${save.route.length} waypoints` : 'Last waypoint' }; }
        const key = goal ? `${goal.x.toFixed(0)},${goal.z.toFixed(0)},${goal.title}` : ''; if (key !== wasGoal) { wasGoal = key; view.setGoal(goal ? { x: goal.x, z: goal.z, label: goal.title } : null); }
        if (save.seconds - saveAt > 20) { saveAt = save.seconds; sky(); persist(); }
      }
      const s: HudState = { rig: st, goal, prompt: offer, mud: mudAt(), low: input.controls.range === 'low', awd: input.controls.awd, lock: input.controls.diffLock, strain: slipping ? st.cargoStrain ?? 0 : 0 }; hud.update(dt, s);
    },
    dispose() { dead = true; for (const f of cleanup) if (typeof f === 'function') f(); map?.dispose(); ui.remove(); },
  };
}
