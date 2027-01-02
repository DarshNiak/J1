import '../ui/style.css';
import type { Deps, Game, Marker, SiteDef } from '../contracts';
import { h } from '../ui/dom';
import { Hud } from '../ui/hud';
import { briefScreen, btn, contractsScreen, dialog, garageScreen, jobList, mapScreen, resultScreen, sandboxScreen, testResultScreen, testBanner, settingsScreen, titleScreen, type GarageTab } from '../ui/screens';
import { applyResult, boardOpen, chapterState, fit, hiredFor, jobOpen, nextJob, PAINTS, PATCH_TO, RECOVERY_FEE, repairCost, startKit, TOOLS, toolFrom, tuningOf, UPGRADES } from './economy';
import { contractAt, dayKey, levelFor, openSlots } from './daily';
import { JOBS, MENU_SITE, sandboxSite } from './jobs';
import { JobRun } from './run';
import { device, drive, Frames, GIVE_UP, RUN, testSite, verdict, WARM, type TestResult } from './phonetest';
import { nearestSpot, spotsFor, withSpots } from './spots';
import { loadSave, resetSave, writeSave, type Store } from './save';
import { CHAPTERS, TITLE } from './story';
import type { JobDef, Kit, Tool } from './types';

export function createGame(d: Deps): Game {
  const { bus, sim, input, view, audio, root, perf } = d;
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
  let paused = true, settle = 0, scene: 'menu' | 'job' | 'test' = 'menu', onMenuSite = false;
  let run: JobRun | null = null, hud: Hud | null = null, job: JobDef | null = null, place: SiteDef | null = null, ending = 0, markers = '', spots: Marker[] = [];
  let selected = '', quality = save.settings.quality, tab: GarageTab = 'machine', escape: (() => void) | null = null;
  /** What is pinned on right now. On a job this can be a borrowed tool, which the save never hears about. */
  let kit: Kit = { ...save.kit };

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
    const H = ui.clientHeight || innerHeight; view.setMenuInset?.(r && wide ? (H - r.top) / H : 0, r && !wide ? r.width / innerWidth : 0);
  }
  addEventListener('resize', inset);
  const applySettings = () => { input.setOptions(save.settings.input); audio.setVolumes(save.settings.volumes); };
  const applyMachine = () => { sim.setTuning(tuningOf(save, kit)); view.setPaint(PAINTS.find((p) => p.id === save.paint)!.hex); };
  /** Cover the screen for the frame in which a site is built, which can take a moment on a phone. */
  const behindVeil = (fn: () => void) => { veil.classList.add('on'); setTimeout(() => { fn(); setTimeout(() => veil.classList.remove('on'), 120); }, 60); };
  const loadSite = (s: SiteDef) => { applyMachine(); sim.loadSite(s); view.loadSite(s, sim); };

  // ---------- menus ----------
  const endRun = () => { run?.dispose(); run = null; hud = null; hudEl.replaceChildren(); job = null; place = null; ending = 0; };
  function menuScene(then: () => void) {
    endRun(); input.setEnabled(false); scene = 'menu'; kit = { ...save.kit };
    const ready = () => { view.setCamera('menu'); audio.setScene('menu', MENU_SITE); then(); };
    if (onMenuSite) { applyMachine(); ready(); return; }
    behindVeil(() => { loadSite(MENU_SITE); view.setMarkers([]); input.reset(); onMenuSite = true; settle = 1.5; paused = false; ready(); });
  }
  function title() {
    menuScene(() => show(titleScreen(save, {
      go: () => { sound('open'); save.started = true; persist(); board(); }, sandbox: () => show(sandboxScreen({ back: title, go: startSandbox }), title), settings: () => settings(title), offroad: () => { persist(); location.hash = '#offroad'; location.reload(); },
      fresh: () => show(dialog('dialog-new', 'Start over?', ['Your money, stars and machine go back to day one. This cannot be undone.'], [btn('Start a new career', 'btn-confirm-new', () => { save = resetSave(save); save.started = true; applyMachine(); persist(); selected = ''; board(); }, 'bad'), btn('Keep this one', 'btn-cancel', title, '')]), title),
    })));
  }
  function board() {
    menuScene(() => {
      const next = nextJob(save), locked = CHAPTERS.find((c) => chapterState(save, c.n) === 'licence');
      selected ||= next?.id ?? (locked ? JOBS.find((j) => j.chapter === locked.n)!.id : JOBS[0].id);
      show(mapScreen(save, selected, {
        back: title, garage, contracts, pick: (id) => { selected = id; board(); }, open: brief,
        licence: (n) => { const l = CHAPTERS[n - 1].licence!; if (save.cash < l.price) { sound('error'); return; } save.cash -= l.price; save.licences.push(l.id); persist(); sound('buy'); board(); },
      }), title);
    });
  }
  const home = (j: JobDef) => (j.contract ? contracts : board);
  function brief(j: JobDef, quiet = false) {
    if (!quiet) sound('open'); if (!j.contract) selected = j.id;
    show(briefScreen(save, j, { back: home(j), start: () => startJob(j), fit: (k) => { save.kit = { ...save.kit, ...k }; persist(); brief(j, true); } }), home(j));
  }
  /** A new day wipes the board. Its level is set once, so work does not change while the player is looking at it. */
  function today(): JobDef[] {
    const day = dayKey(new Date());
    if (save.board.day !== day) { save.board = { day, level: levelFor(save.rep), done: {}, signed: save.board.signed }; persist(); }
    return openSlots(save.board.done).map((i) => contractAt(day, i, save.board.level));
  }
  function contracts() { menuScene(() => show(contractsScreen(save, boardOpen(save) ? today() : null, new Date(), { back: board, open: brief }), board)); }
  function garage() {
    const pay = (price: number, fn: () => void) => { if (save.cash < price) { sound('error'); return; } save.cash -= price; fn(); sound('buy'); kit = { ...save.kit }; applyMachine(); persist(); garage(); };
    menuScene(() => show(garageScreen(save, tab, {
      back: board, tab: (t) => { tab = t; garage(); },
      repair: () => pay(repairCost(save), () => { save.condition = 100; }), patch: () => pay(0, () => { save.condition = Math.max(save.condition, PATCH_TO); }),
      upgrade: (u) => { const n = UPGRADES[u].steps[save.upgrades[u]]; if (n) pay(n.price, () => { save.upgrades[u]++; }); },
      bucket: (b) => pay(save.buckets.includes(b.id) ? 0 : b.price, () => { if (!save.buckets.includes(b.id)) save.buckets.push(b.id); save.bucket = b.id; }),
      tool: (t) => pay(save.tools.includes(t) ? 0 : TOOLS[t].price, () => { if (!save.tools.includes(t)) save.tools.push(t); fit(save.kit, t); }),
      bare: (end) => pay(0, () => { fit(save.kit, end); }),
      tyres: (b) => pay(save.tyresOwned.includes(b.id) ? 0 : b.price, () => { if (!save.tyresOwned.includes(b.id)) save.tyresOwned.push(b.id); save.tyres = b.id; }),
      paint: (p) => pay(save.paints.includes(p.id) ? 0 : p.price, () => { if (!save.paints.includes(p.id)) save.paints.push(p.id); save.paint = p.id; }),
    }), board));
  }
  function settings(then: () => void) {
    show(settingsScreen(save.settings, touch, {
      back: then, change: () => { applySettings(); if (quality !== save.settings.quality) view.setQuality((quality = save.settings.quality)); persist(); },
      test: scene === 'menu' ? phoneTest : null,
      erase: () => show(dialog('dialog-erase', 'Erase career?', ['Your money, stars and machine go back to day one. This cannot be undone.'], [btn('Erase it', 'btn-confirm-erase', () => { save = resetSave(save); persist(); selected = ''; applyMachine(); title(); }, 'bad'), btn('Keep it', 'btn-cancel', () => settings(then))]), () => settings(then)),
    }), then);
  }

  // ---------- on site ----------
  function enter(site: SiteDef, fitted: Kit, begin: () => void) {
    endRun(); show(null); kit = { ...fitted };
    behindVeil(() => {
      onMenuSite = false; scene = 'job'; place = site; markers = '';
      loadSite(site); input.reset(); view.setMarkers([]); view.setCamera('chase');
      begin(); hudEl.replaceChildren(hud!.el); resume(); bus.emit('jobStart', { siteId: site.id });
    });
  }
  function startJob(j: JobDef) {
    sound('open'); spots = spotsFor(j); const mine = startKit(save, j);
    enter(withSpots(j, spots), mine, () => {
      job = j;
      run = new JobRun(j, sim, bus, (stage) => { sound('success'); j.radio.filter((r) => r.stage === stage).forEach((r) => hud!.say(r.line)); }, true);
      hud = new Hud(d, save, run, j.site.name, pause, () => kit);
      j.radio.filter((r) => r.stage === 1).forEach((r) => hud!.say(r.line));
    });
  }
  function startSandbox(b: SiteDef['biome']) { const s = sandboxSite(b); enter(s, { ...save.kit }, () => { hud = new Hud(d, save, null, s.name, pause, () => kit); }); }
  function resume() { show(null); paused = false; input.setEnabled(true); audio.setScene('job', place!); }
  function hold() { paused = true; input.setEnabled(false); audio.setScene('paused', place ?? undefined); }
  /** Buttons to change what is on each end. Only for tools that are here: the player's own, or brought in for this job. */
  function swaps(redraw: () => void): HTMLElement[] {
    const still = Math.abs(sim.state.speed) < 0.3, out: HTMLElement[] = [];
    for (const t of Object.keys(TOOLS) as Tool[]) {
      const end = TOOLS[t].end; if (!toolFrom(save, job, t)) continue;
      const on = kit[end] === t, name = on ? (end === 'rear' ? 'Fit the digging bucket' : 'Fit the loader bucket') : `Fit the ${TOOLS[t].name.toLowerCase()}`;
      out.push(btn(still ? name : `${name}: stop first`, `btn-swap-${end}`, () => {
        fit(kit, on ? end : t); if (on || save.tools.includes(t)) { fit(save.kit, on ? end : t); persist(); }
        applyMachine(); sound('buy'); redraw();
      }, '', !still));
    }
    return out;
  }
  function pause() {
    if (scene !== 'job' || paused || ending) return;
    hold(); persist(); sound('open');
    const j = job, again = () => (j ? startJob(j) : startSandbox(place!.biome));
    const menu = () => show(dialog('screen-pause', j ? j.title : 'Free dig', [j ? jobList(j, new Set(run!.finished)) : place!.name], [
      btn('Back to work', 'btn-resume', () => { sound('close'); resume(); }, 'go'),
      btn(j ? `Recovery truck, ${'$'}${RECOVERY_FEE}` : 'Set her upright', 'btn-recover', () => { if (run) run.recover(); else sim.recover(); resume(); }),
      ...swaps(menu), btn('Start again', 'btn-restart', again), btn('Settings', 'btn-settings', () => settings(menu)), btn(j ? 'Leave the job' : 'Leave', 'btn-quit', j ? home(j) : title, 'quiet'),
    ]), resume);
    menu();
  }
  function finish() {
    const j = job!, r = applyResult(save, j, run!.outcome());
    persist(); bus.emit('jobDone', { stars: r.count }); hold(); view.setCamera('orbit');
    const next = j.contract ? today()[0] : nextJob(save);
    if (!j.contract) selected = next?.id ?? ''; hudEl.replaceChildren();
    show(resultScreen(save, j, r, { next: next ? () => { endRun(); brief(next); } : null, nextTitle: next?.title ?? '', again: j.contract ? null : () => startJob(j), board: home(j) }), home(j));
    for (let i = 0; i < r.count; i++) setTimeout(() => sound('star'), 350 + i * 260);
    if (r.promoted) setTimeout(() => sound('levelup'), 500 + r.count * 260);
  }
  function failed() {
    hold();
    const j = job!;
    show(dialog('screen-failed', 'Job stopped', [run!.failReason, 'No pay for this one. Your machine and money are as they were.'], [btn('Try again', 'btn-restart', () => startJob(j), 'go'), btn(j.contract ? 'Contract board' : 'Job board', 'btn-board', home(j))]), home(j));
  }
  function overturned() {
    hold(); sound('error');
    const j = job;
    show(dialog('screen-rollover', 'On her side', ['Nobody is hurt. The machine is not happy.'], [
      btn(j ? `Recovery truck, ${'$'}${RECOVERY_FEE}` : 'Set her upright', 'btn-recover', () => { if (run) run.recover(); else sim.recover(); resume(); }, 'go'),
      btn('Start again', 'btn-restart', () => (j ? startJob(j) : startSandbox(place!.biome))), btn(j ? 'Leave the job' : 'Leave', 'btn-quit', j ? home(j) : title, 'quiet')]));
  }
  // ---------- phone test ----------
  /** About 24 seconds of scripted heavy work, then a card to screenshot. It never touches the save: the menu scene rebuilds the player's own machine afterwards. */
  let test: { t: number; began: number; frames: Frames; fresh: boolean; banner: HTMLElement; left: HTMLElement; stop: (why: 'done' | 'left') => void } | null = null;
  function phoneTest() {
    endRun(); sound('open'); input.setEnabled(false); paused = true; scene = 'test';
    const look = input.takeLook, turn = { dx: 0 }, back = () => settings(title);
    const stop = (why: 'done' | 'left') => {
      const k = test; if (!k) return;
      test = null; paused = true; input.takeLook = look; input.reset(); scene = 'menu'; escape = null;
      if (why === 'left') { menuScene(back); return; }
      const c = document.getElementById('view') as HTMLCanvasElement | null, average = k.frames.average, worst = k.frames.worst;
      const r: TestResult = {
        average, worst, verdict: verdict(average, worst), perf: perf?.report() ?? null, stats: view.stats(), canvas: c ? `${c.width} x ${c.height}` : 'unknown', screen: `${window.screen.width} x ${window.screen.height}`, window: `${innerWidth} x ${innerHeight}`,
        ratio: Math.round(devicePixelRatio * 100) / 100, ...device(navigator.userAgent), when: new Date().toLocaleString(), cut: k.t < RUN,
      };
      sound('success'); view.setCamera('orbit'); const leave = () => menuScene(back); show(testResultScreen(r, { back: leave, again: phoneTest }), leave);
    };
    show(null);
    behindVeil(() => {
      onMenuSite = false; sim.setTuning({ ...tuningOf(save, { rear: 'bucket', front: 'bucket' }), enginePower: 1, hydFlow: 1, hydPressure: 1, rearBucket: 'standard', tyres: 'industrial' });
      const s = testSite(); sim.loadSite(s); view.loadSite(s, sim); view.setMarkers([]); view.setCamera('chase'); input.reset(); audio.setScene('job', s);
      const b = testBanner(() => stop('left'));
      input.takeLook = () => { const r = look.call(input); return { ...r, dx: turn.dx, dy: 0, zoom: 0, cycleCamera: false }; };
      test = { t: -WARM, began: performance.now(), frames: new Frames(), fresh: true, banner: b.el, left: b.left, stop }; testTurn = turn;
      show(b.el, () => stop('left')); paused = false;
    });
  }
  let testTurn = { dx: 0 };
  function testFrame(dt: number) {
    const k = test!, now = performance.now(); k.t += dt;
    const m = drive(k.t, dt, input.controls, sim.state); testTurn.dx = m.turn; if (view.camera !== m.camera) view.setCamera(m.camera);
    if (k.t >= 0) { if (k.fresh) { k.fresh = false; perf?.reset(); } k.frames.add(now); }
    const left = `${k.t < 0 ? 'Warming up' : `${Math.ceil(Math.max(0, RUN - k.t))} s left`}`; if (k.left.textContent !== left) k.left.textContent = left;
    if (k.t >= RUN || now - k.began > GIVE_UP * 1000) k.stop('done');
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
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); test?.stop('left'); } });

  applySettings(); view.setQuality(save.settings.quality);
  title();

  return {
    get paused() { return paused; },
    update(dt) {
      if (settle > 0 && scene === 'menu') { settle -= dt; if (settle <= 0) paused = true; }
      if (test) { testFrame(dt); return; }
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
