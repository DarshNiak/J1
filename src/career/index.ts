import '../ui/style.css';
import type { Deps, Game, Marker, SiteDef } from '../contracts';
import { h } from '../ui/dom';
import { Hud } from '../ui/hud';
import { briefScreen, btn, dialog, garageScreen, jobList, mapScreen, resultScreen, sandboxScreen, settingsScreen, titleScreen, type GarageTab } from '../ui/screens';
import { applyResult, chapterState, jobOpen, nextJob, PAINTS, PATCH_TO, RECOVERY_FEE, repairCost, tuningOf, UPGRADES } from './economy';
import { JOBS, MENU_SITE, sandboxSite } from './jobs';
import { JobRun } from './run';
import { nearestSpot, spotsFor, withSpots } from './spots';
import { loadSave, resetSave, writeSave, type Store } from './save';
import { CHAPTERS, TITLE } from './story';
import type { JobDef } from './types';

export function createGame(d: Deps): Game {
  const { bus, sim, input, view, audio, root } = d;
  document.title = TITLE;
  let store: Store | undefined;
  try { store = window.localStorage; } catch { /* blocked: play without saving */ }
  let save = loadSave(store);
  const persist = () => { writeSave(store, save); };
  let touch = matchMedia('(pointer: coarse)').matches;
  addEventListener('pointerdown', (e) => { touch = e.pointerType !== 'mouse'; }, { passive: true });

  const ui = h('div', { class: 'bhs' }), stageEl = h('div', { class: 'stage' }), hudEl = h('div', { class: 'hud-layer' }), veil = h('div', { class: 'veil', 'aria-hidden': 'true' });
  ui.append(hudEl, stageEl, veil); root.append(ui);
  const sound = (s: 'tap' | 'open' | 'close' | 'buy' | 'error' | 'success' | 'levelup' | 'star') => bus.emit('ui', { sound: s });
  ui.addEventListener('click', (e) => {
    const b = (e.target as Element).closest('button'); if (!b) return;
    if (!b.matches('.go, .paint')) sound('tap');
    b.blur(); // so Space and the arrows go back to the machine
  });

  // ---------- state ----------
  let paused = true, settle = 0, scene: 'menu' | 'job' = 'menu', onMenuSite = false;
  let run: JobRun | null = null, hud: Hud | null = null, job: JobDef | null = null, place: SiteDef | null = null, ending = 0, markers = '', spots: Marker[] = [];
  let selected = '', quality = save.settings.quality, tab: GarageTab = 'machine', escape: (() => void) | null = null;

  const show = (el: HTMLElement | null, esc: (() => void) | null = null) => {
    const keep = stageEl.querySelector('[data-keep]'), top = keep?.scrollTop ?? 0, key = keep?.getAttribute('data-keep');
    stageEl.replaceChildren(...(el ? [el] : [])); escape = esc;
    const now = stageEl.querySelector('[data-keep]'); if (now && now.getAttribute('data-keep') === key) now.scrollTop = top;
    inset();
  };
  /** The garage sheet covers the bottom (upright phone) or the right of the screen: frame the machine clear of it. Every other screen resets this. */
  function inset() {
    const r = stageEl.querySelector('[data-testid=screen-garage] .sheet')?.getBoundingClientRect();
    const wide = !!r && r.width > innerWidth * 0.9;
    view.setMenuInset?.(r && wide ? (innerHeight - r.top) / innerHeight : 0, r && !wide ? r.width / innerWidth : 0);
  }
  addEventListener('resize', inset);
  const applySettings = () => { input.setOptions(save.settings.input); audio.setVolumes(save.settings.volumes); };
  const applyMachine = () => { sim.setTuning(tuningOf(save)); view.setPaint(PAINTS.find((p) => p.id === save.paint)!.hex); };
  /** Cover the screen for the frame in which a site is built, which can take a moment on a phone. */
  const behindVeil = (fn: () => void) => { veil.classList.add('on'); setTimeout(() => { fn(); setTimeout(() => veil.classList.remove('on'), 120); }, 60); };
  const loadSite = (s: SiteDef) => { applyMachine(); sim.loadSite(s); view.loadSite(s, sim); };

  // ---------- menus ----------
  const endRun = () => { run?.dispose(); run = null; hud = null; hudEl.replaceChildren(); job = null; place = null; ending = 0; };
  function menuScene(then: () => void) {
    endRun(); input.setEnabled(false); scene = 'menu';
    const ready = () => { view.setCamera('menu'); audio.setScene('menu', MENU_SITE); then(); };
    if (onMenuSite) { ready(); return; }
    behindVeil(() => { loadSite(MENU_SITE); view.setMarkers([]); input.reset(); onMenuSite = true; settle = 1.5; paused = false; ready(); });
  }
  function title() {
    menuScene(() => show(titleScreen(save, {
      go: () => { sound('open'); save.started = true; persist(); board(); }, sandbox: () => show(sandboxScreen({ back: title, go: startSandbox }), title), settings: () => settings(title),
      fresh: () => show(dialog('dialog-new', 'Start over?', ['Your money, stars and machine go back to day one. This cannot be undone.'], [btn('Start a new career', 'btn-confirm-new', () => { save = resetSave(save); save.started = true; applyMachine(); persist(); selected = ''; board(); }, 'bad'), btn('Keep this one', 'btn-cancel', title, '')]), title),
    })));
  }
  function board() {
    menuScene(() => {
      const next = nextJob(save), locked = CHAPTERS.find((c) => chapterState(save, c.n) === 'licence');
      selected ||= next?.id ?? (locked ? JOBS.find((j) => j.chapter === locked.n)!.id : JOBS[0].id);
      show(mapScreen(save, selected, {
        back: title, garage, pick: (id) => { selected = id; board(); }, open: brief,
        licence: (n) => { const l = CHAPTERS[n - 1].licence!; if (save.cash < l.price) { sound('error'); return; } save.cash -= l.price; save.licences.push(l.id); persist(); sound('buy'); board(); },
      }), title);
    });
  }
  function brief(j: JobDef) { sound('open'); selected = j.id; show(briefScreen(save, j, { back: board, start: () => startJob(j) }), board); }
  function garage() {
    const pay = (price: number, fn: () => void) => { if (save.cash < price) { sound('error'); return; } save.cash -= price; fn(); sound('buy'); applyMachine(); persist(); garage(); };
    menuScene(() => show(garageScreen(save, tab, {
      back: board, tab: (t) => { tab = t; garage(); },
      repair: () => pay(repairCost(save), () => { save.condition = 100; }), patch: () => pay(0, () => { save.condition = Math.max(save.condition, PATCH_TO); }),
      upgrade: (u) => { const n = UPGRADES[u].steps[save.upgrades[u]]; if (n) pay(n.price, () => { save.upgrades[u]++; }); },
      bucket: (b) => pay(save.buckets.includes(b.id) ? 0 : b.price, () => { if (!save.buckets.includes(b.id)) save.buckets.push(b.id); save.bucket = b.id; }),
      tyres: (b) => pay(save.tyresOwned.includes(b.id) ? 0 : b.price, () => { if (!save.tyresOwned.includes(b.id)) save.tyresOwned.push(b.id); save.tyres = b.id; }),
      paint: (p) => pay(save.paints.includes(p.id) ? 0 : p.price, () => { if (!save.paints.includes(p.id)) save.paints.push(p.id); save.paint = p.id; }),
    }), board));
  }
  function settings(then: () => void) {
    show(settingsScreen(save.settings, touch, {
      back: then, change: () => { applySettings(); if (quality !== save.settings.quality) view.setQuality((quality = save.settings.quality)); persist(); },
      erase: () => show(dialog('dialog-erase', 'Erase career?', ['Your money, stars and machine go back to day one. This cannot be undone.'], [btn('Erase it', 'btn-confirm-erase', () => { save = resetSave(save); persist(); selected = ''; applyMachine(); title(); }, 'bad'), btn('Keep it', 'btn-cancel', () => settings(then))]), () => settings(then)),
    }), then);
  }

  // ---------- on site ----------
  function enter(site: SiteDef, begin: () => void) {
    endRun(); show(null);
    behindVeil(() => {
      onMenuSite = false; scene = 'job'; place = site; markers = '';
      loadSite(site); input.reset(); view.setMarkers([]); view.setCamera('chase');
      begin(); hudEl.replaceChildren(hud!.el); resume(); bus.emit('jobStart', { siteId: site.id });
    });
  }
  function startJob(j: JobDef) {
    sound('open'); spots = spotsFor(j);
    enter(withSpots(j, spots), () => {
      job = j;
      run = new JobRun(j, sim, bus, (stage) => { sound('success'); j.radio.filter((r) => r.stage === stage).forEach((r) => hud!.say(r.line)); }, true);
      hud = new Hud(d, save, run, j.site.name, pause);
      j.radio.filter((r) => r.stage === 1).forEach((r) => hud!.say(r.line));
    });
  }
  function startSandbox(b: SiteDef['biome']) { const s = sandboxSite(b); enter(s, () => { hud = new Hud(d, save, null, s.name, pause); }); }
  function resume() { show(null); paused = false; input.setEnabled(true); audio.setScene('job', place!); }
  function hold() { paused = true; input.setEnabled(false); audio.setScene('paused', place ?? undefined); }
  function pause() {
    if (scene !== 'job' || paused || ending) return;
    hold(); persist(); sound('open');
    const j = job, again = () => (j ? startJob(j) : startSandbox(place!.biome));
    const menu = () => show(dialog('screen-pause', j ? j.title : 'Free dig', [j ? jobList(j, new Set(run!.finished)) : place!.name], [
      btn('Back to work', 'btn-resume', () => { sound('close'); resume(); }, 'go'),
      btn(j ? `Recovery truck, ${'$'}${RECOVERY_FEE}` : 'Set her upright', 'btn-recover', () => { if (run) run.recover(); else sim.recover(); resume(); }),
      btn('Start again', 'btn-restart', again), btn('Settings', 'btn-settings', () => settings(menu)), btn(j ? 'Leave the job' : 'Leave', 'btn-quit', j ? board : title, 'quiet'),
    ]), resume);
    menu();
  }
  function finish() {
    const j = job!, r = applyResult(save, j, run!.outcome());
    persist(); bus.emit('jobDone', { stars: r.count }); hold(); view.setCamera('orbit');
    const next = nextJob(save);
    selected = next?.id ?? ''; hudEl.replaceChildren();
    show(resultScreen(save, j, r, { next: next ? () => { endRun(); brief(next); } : null, nextTitle: next?.title ?? '', again: () => startJob(j), board }), board);
    for (let i = 0; i < r.count; i++) setTimeout(() => sound('star'), 350 + i * 260);
    if (r.promoted) setTimeout(() => sound('levelup'), 500 + r.count * 260);
  }
  function failed() {
    hold();
    const j = job!;
    show(dialog('screen-failed', 'Job stopped', [run!.failReason, 'No pay for this one. Your machine and money are as they were.'], [btn('Try again', 'btn-restart', () => startJob(j), 'go'), btn('Job board', 'btn-board', board)]), board);
  }
  function overturned() {
    hold(); sound('error');
    const j = job;
    show(dialog('screen-rollover', 'On her side', ['Nobody is hurt. The machine is not happy.'], [
      btn(j ? `Recovery truck, ${'$'}${RECOVERY_FEE}` : 'Set her upright', 'btn-recover', () => { if (run) run.recover(); else sim.recover(); resume(); }, 'go'),
      btn('Start again', 'btn-restart', () => (j ? startJob(j) : startSandbox(place!.biome))), btn(j ? 'Leave the job' : 'Leave', 'btn-quit', j ? board : title, 'quiet')]));
  }
  let rolled = 0;
  bus.on('rollover', () => { if (scene === 'job' && !ending) rolled = 1.2; });
  bus.on('jobFail', () => { ending = 1.2; });
  addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && scene === 'job' && !paused) { run?.signOff(); return; }
    if (e.key !== 'Escape' && !(e.code === 'KeyP' && scene === 'job')) return;
    if (scene === 'job' && !paused) pause(); else if (e.key === 'Escape' || stageEl.querySelector('[data-testid=screen-pause]')) escape?.();
  });
  let wide = innerWidth > innerHeight;
  addEventListener('resize', () => { const w = innerWidth > innerHeight; if (w !== wide && stageEl.querySelector('[data-testid=screen-map]')) { wide = w; board(); } wide = w; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  applySettings(); view.setQuality(save.settings.quality);
  title();

  return {
    get paused() { return paused; },
    update(dt) {
      if (settle > 0 && scene === 'menu') { settle -= dt; if (settle <= 0) paused = true; }
      if (scene !== 'job' || !hud || paused) return;
      if (run && !ending) {
        run.update(dt);
        const on = run.markers, ring = run.spot && nearestSpot(spots, run.spot); if (ring) on.push(ring);
        const m = on.join(); if (m !== markers) { markers = m; view.setMarkers(on); }
        if (run.state === 'done') { ending = 1.4; hud.el.classList.add('signed'); sound('success'); }
      }
      hud.update(dt, touch);
      if (rolled > 0 && (rolled -= dt) <= 0) { rolled = 0; overturned(); return; }
      if (ending > 0 && (ending -= dt) <= 0) { ending = 0; if (run?.state === 'failed') failed(); else finish(); }
    },
  };
}
export { jobOpen };
