/** Off-road controls: touch first, keyboard and gamepad as well. Same hand-feel as the backhoe's. */
import type { InputOptions } from '../../contracts';
import { tiltSteer } from '../../input/mapping';
import type { OffBus, OffControls, OffInput, RigState } from '../contracts';
import { KEYS, layout, type Insets, type Spot } from './layout';
export { layout as offLayout } from './layout';

const CSS = `
.ofc{position:absolute;inset:0;pointer-events:none;font:600 13px/1.1 "Bahnschrift","DIN Condensed","Avenir Next Condensed","Roboto Condensed","Arial Narrow",sans-serif;color:#f3f6ea;--d:rgba(14,30,31,.66);--on:#ff6a2b}
.ofc *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}.ofc.off{display:none}.ofc-look{position:absolute;inset:0;pointer-events:auto;touch-action:none}
.ofc-c{position:absolute;display:none;flex-direction:column;gap:1px;pointer-events:auto;touch-action:none;margin:0;padding:0;border:2px solid rgba(243,246,234,.5);background:var(--d);color:inherit;font:inherit;border-radius:3px;align-items:center;justify-content:center;text-align:center;text-shadow:0 1px 2px #000}
.ofc.touch .ofc-c.on,.ofc .ofc-c.any.on{display:flex}.ofc-c:focus-visible{outline:3px solid var(--on);outline-offset:2px}.ofc-c.act,.ofc-c[aria-pressed=true]{background:var(--on);border-color:#fff;color:#1b0d04;text-shadow:none}
.ofc-c svg{width:54%;height:54%;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}.ofc-c small{font-size:12px;line-height:1;pointer-events:none}.ofc-c:has(small) svg{width:46%;height:46%}.ofc-c b{font-size:15px;pointer-events:none}
.ofc-wheel{border:0!important;background:none!important;border-radius:50%}.ofc-wheel svg{width:100%;height:100%;stroke-width:1;filter:drop-shadow(0 1px 3px rgba(0,0,0,.6));will-change:transform}
.ofc-shut{overflow:hidden;gap:0}.ofc-shut b{flex:1;width:100%;display:flex;align-items:center;justify-content:center;font-size:20px}.ofc-shut b.sel{background:var(--on);color:#1b0d04;text-shadow:none}
.ofc-slide{overflow:hidden;justify-content:flex-end!important;background:var(--d)!important;color:#f3f6ea!important}.ofc-slide i{position:absolute;left:0;right:0;bottom:0;height:0;background:var(--on);opacity:.85;pointer-events:none}.ofc-slide em{position:relative;font-style:normal;padding-bottom:8px;pointer-events:none}.ofc-slide svg{position:absolute;top:6px;height:22px!important;width:22px!important}
.ofc-c[data-control=winch].call{border-color:var(--on);box-shadow:0 0 0 3px rgba(255,106,43,.45)}
.ofc-keys{position:absolute;right:16px;bottom:16px;display:none;pointer-events:auto;background:rgba(14,30,31,.82);border-left:4px solid var(--on);border-radius:2px;padding:9px 12px 10px;font-size:15px;line-height:1.3}.ofc.desk .ofc-keys{display:block}.ofc-keys button{all:unset;display:block;cursor:pointer;font-weight:700;font-size:16px;min-height:24px}.ofc-keys button:focus-visible{outline:3px solid var(--on)}.ofc-keys dl{display:grid;grid-template-columns:auto auto auto auto;gap:3px 10px;margin:6px 0 0}.ofc-keys dt,.ofc-keys dd{margin:0;white-space:nowrap}.ofc-keys kbd{display:inline-block;min-width:21px;padding:0 5px;margin-right:3px;text-align:center;font:inherit;background:#f3f6ea;color:#16302f;border-radius:2px}.ofc-keys.shut dl{display:none}@media(max-width:600px),(max-height:520px){.ofc-keys{font-size:13px}}
`;
const svg = (d: string) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const I = {
  wheel: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="rgba(14,30,31,.35)" stroke="#16302f" stroke-width="15"/><circle cx="50" cy="50" r="42" stroke="#f3f6ea" stroke-width="9"/><path d="M50 50L12 42M50 50L88 42M50 50V88" stroke="#16302f" stroke-width="13"/><path d="M50 50L12 42M50 50L88 42M50 50V88" stroke="#f3f6ea" stroke-width="7"/><circle cx="50" cy="50" r="12" fill="#16302f" stroke="#f3f6ea" stroke-width="3"/><path d="M50 2v12" stroke="#ff6a2b" stroke-width="7"/></svg>',
  left: svg('<path d="M14 5l-7 7 7 7"/>'), right: svg('<path d="M10 5l7 7-7 7"/>'), chev: svg('<path d="M5 15l7-7 7 7"/>'),
  hook: svg('<circle cx="12" cy="4.500" r="2"/><path d="M12 6.500v5.500a4.500 4.500 0 1 1-4.500 4.500"/>'), inn: svg('<path d="M12 3v12M7 10l5 5 5-5M5 20h14"/>'), out: svg('<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>'), hand: svg('<path d="M8 12V6a1.500 1.500 0 0 1 3 0v5V4.500a1.500 1.500 0 0 1 3 0V11V6a1.500 1.500 0 0 1 3 0v9a6 6 0 0 1-11 3l-3-5a1.500 1.500 0 0 1 2.500-1.500z"/>'),
  pause: svg('<path d="M8 5v14M16 5v14"/>'), map: svg('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>'), cam: svg('<path d="M3 7.500h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13" r="3.600"/>'),
};
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v), big = (...a: number[]) => { let m = 0; for (const v of a) if (Math.abs(v) > Math.abs(m)) m = v; return m; };
const fresh = (): OffControls => ({ throttle: 0, brake: 0, steer: 0, direction: 1, range: 'auto', awd: false, diffLock: false, handbrake: false, winch: 0, engineOn: true, horn: false, lights: false });
type Act = 'winch' | 'map' | 'pause' | 'action';

export function createOffInput(root: HTMLElement, off: OffBus): OffInput {
  const high = () => root.clientHeight || innerHeight; // in an iPhone home-screen app the layer is taller than innerHeight says
  const c = fresh(), opt: InputOptions = { pattern: 'excavator', invertBoom: false, leftHanded: false, size: 1, haptics: true, steering: 'wheel' }, ctl = new AbortController(), signal = ctl.signal, offs: (() => void)[] = [];
  const el = (tag: string, cls: string, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
  const style = document.createElement('style'); style.textContent = CSS; const ui = el('div', 'ofc off'), lookEl = el('div', 'ofc-look'), probe = el('div', ''); ui.append(lookEl, probe); root.append(style, ui);
  probe.style.cssText = 'position:absolute;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  let enabled = false, touch = matchMedia('(pointer: coarse)').matches, parked = false, cable = false, tiltOn = false, tiltAsked = false, tiltV = 0, call = false, speed = 0;
  const look = { dx: 0, dy: 0, zoom: 0, cycleCamera: false }, acts: Record<Act, (() => void)[]> = { winch: [], map: [], pause: [], action: [] };
  const buzz = (ms: number | number[]) => { if (opt.haptics && touch && enabled) try { navigator.vibrate?.(ms); } catch { /* not allowed yet */ } };
  const fire = (a: Act) => { buzz(9); for (const f of acts[a]) f(); };
  const flip = (k: 'awd' | 'diffLock' | 'lights' | 'engineOn' | 'low' | 'hand') => { if (k === 'low') c.range = c.range === 'low' ? 'auto' : 'low'; else if (k === 'hand') parked = !parked; else c[k] = !c[k]; buzz(9); paint(); };
  const camera = () => { look.cycleCamera = true; buzz(9); }, setDir = (d: -1 | 0 | 1) => { if (c.direction !== d) { c.direction = d; paint(); } };

  // ---------- touch ----------
  const spots: Partial<Record<Spot, HTMLElement>> = {}, T = { throttle: 0, brake: false, left: false, right: false, rin: false, rout: false }, releases: (() => void)[] = [];
  /** One finger per control; the finger keeps it until lifted, wherever it slides. */
  const grab = (e: HTMLElement, on: (x: number, y: number, first: boolean, r: DOMRect) => void, done: () => void) => {
    let id = -1, r: DOMRect; const end = () => { if (id < 0) return; id = -1; e.classList.remove('act'); done(); };
    e.addEventListener('pointerdown', (p) => { if (id >= 0 || p.button > 0) return; p.preventDefault(); id = p.pointerId; try { e.setPointerCapture(id); } catch { /* finger already gone */ } r = e.getBoundingClientRect(); e.classList.add('act'); on(p.clientX - r.left, p.clientY - r.top, true, r); });
    e.addEventListener('pointermove', (p) => { if (p.pointerId === id) on(p.clientX - r.left, p.clientY - r.top, false, r); }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) e.addEventListener(t, (p) => { if (p.pointerId === id) end(); }); releases.push(end);
  };
  const add = (spot: Spot, label: string, cls = '', html = '') => { const e = el('button', `ofc-c ${cls}`, html) as HTMLButtonElement; e.type = 'button'; e.setAttribute('aria-label', label); e.dataset.control = spot; spots[spot] = e; ui.append(e); return e; };
  const hold = (spot: Spot, label: string, html: string, set: (v: boolean) => void) => grab(add(spot, label, '', html), (_x, _y, first) => { if (first) { set(true); buzz(9); } }, () => set(false));
  /** Works on the finger itself: browsers send no click for a second finger, and the other hand is usually on a pedal. */
  const press = (e: HTMLElement, fn: () => void) => {
    let id = -1; e.addEventListener('pointerdown', (p) => { if (p.button <= 0) { id = p.pointerId; e.classList.add('act'); } }); const end = (p: PointerEvent) => { if (p.pointerId !== id) return; id = -1; e.classList.remove('act'); const r = e.getBoundingClientRect(); if (p.type === 'pointerup' && p.clientX > r.left - 12 && p.clientX < r.right + 12 && p.clientY > r.top - 12 && p.clientY < r.bottom + 12) fn(); };
    e.addEventListener('pointerup', end); e.addEventListener('pointercancel', end); e.addEventListener('click', (k) => { if (k.detail === 0) fn(); }); // Enter key and screen readers
  };
  const wheel = add('wheel', 'Steering wheel', 'ofc-wheel', I.wheel), rim = wheel.firstElementChild as SVGElement; let wa = 0, turn = 0, held = false;
  grab(wheel, (x, y, first, r) => { const a = Math.atan2(y - r.height / 2, x - r.width / 2); if (first) { wa = a; held = true; buzz(6); return; } let d = a - wa; d = Math.atan2(Math.sin(d), Math.cos(d)); wa = a; turn = clamp(turn + d * Math.min(1, Math.hypot(x - r.width / 2, y - r.height / 2) / (r.width * 0.2)), -2.1, 2.1); }, () => { held = false; });
  hold('steerL', 'Steer left', I.left, (v) => { T.left = v; }); hold('steerR', 'Steer right', I.right, (v) => { T.right = v; });
  const shut = add('shuttle', 'Direction: forward, neutral, reverse', 'ofc-shut', '<b>F</b><b>N</b><b>R</b>'); grab(shut, (_x, y, _f, r) => { const d = ([1, 0, -1] as const)[clamp(Math.floor((y / r.height) * 3), 0, 2)]; if (d !== c.direction) { buzz(9); setDir(d); } }, () => {});
  const thr = add('throttle', 'Throttle', 'ofc-slide', `<i></i>${I.chev}<em>Go</em>`), bar = thr.firstElementChild as HTMLElement; grab(thr, (_x, y, _f, r) => { T.throttle = clamp((r.height * 0.9 - y) / (r.height * 0.78), 0, 1); }, () => { T.throttle = 0; });
  hold('brake', 'Brake', 'Brake', (v) => { T.brake = v; }); hold('reelIn', 'Reel the winch in, hold', `${I.inn}<small>Reel in</small>`, (v) => { T.rin = v; }); hold('reelOut', 'Pay the winch out, hold', `${I.out}<small>Pay out</small>`, (v) => { T.rout = v; });
  const tog = { low: add('low', 'Low range', '', '<b>L</b><small>Low</small>'), awd: add('awd', 'All wheel drive', '', '<b>AWD</b>'), lock: add('lock', 'Differential lock', '', '<b>Diff</b><small>lock</small>'), hand: add('hand', 'Handbrake', '', '<b>P</b><small>Hold</small>') };
  press(tog.low, () => flip('low')); press(tog.awd, () => flip('awd')); press(tog.lock, () => flip('diffLock')); press(tog.hand, () => flip('hand'));
  const wb = add('winch', 'Winch: hook up or let go', '', `${I.hook}<small>Winch</small>`); press(wb, () => fire('winch')); press(add('action', 'Load, unload, refuel', '', `${I.hand}<small>Use</small>`), () => fire('action'));
  press(add('pause', 'Pause', 'any', I.pause), () => fire('pause')); press(add('map', 'Map', 'any', I.map), () => fire('map')); press(add('cam', 'Change camera', 'any', I.cam), camera);

  // ---------- key card ----------
  const card = el('aside', 'ofc-keys', `<button type="button">Keys</button><dl>${KEYS.map(([k, t]) => `<dt>${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join('')}</dt><dd>${t}</dd>`).join('')}</dl>`); ui.append(card); let shutCard = innerHeight < 620 || innerWidth < 900; try { const s = localStorage.getItem('ofc-keys'); if (s) shutCard = s === '0'; } catch { /* storage blocked */ }
  const keysCard = (s: boolean, save = true) => { shutCard = s; card.classList.toggle('shut', s); card.firstElementChild!.textContent = s ? 'Keys (K)' : 'Keys'; if (save) try { localStorage.setItem('ofc-keys', s ? '0' : '1'); } catch { /* storage blocked */ } }; keysCard(shutCard, false); press(card.firstElementChild as HTMLElement, () => keysCard(!shutCard));

  // ---------- layout and looks ----------
  let W = 0, H = 0, inKey = ''; const inset = (): Insets => { const p = getComputedStyle(probe); return { t: parseFloat(p.paddingTop) || 0, r: parseFloat(p.paddingRight) || 0, b: parseFloat(p.paddingBottom) || 0, l: parseFloat(p.paddingLeft) || 0 }; }, keyOf = (i: Insets) => `${i.t},${i.r},${i.b},${i.l}`;
  function place(): void {
    W = innerWidth; H = high(); const ins = inset(); inKey = keyOf(ins); const L = layout(W, H, ins, opt.size, opt.leftHanded, opt.steering === 'tilt' && !tiltOn ? 'wheel' : opt.steering, cable);
    for (const k of Object.keys(spots) as Spot[]) { const e = spots[k]!, r = L[k]; e.classList.toggle('on', !!r); if (r) e.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`; } ui.classList.toggle('touch', touch); ui.classList.toggle('desk', !touch); paint();
  }
  let seen = ''; const now = () => `${c.direction}${c.range}${c.awd}${c.diffLock}${parked}${cable}${call}`;
  function paint(): void {
    const b = shut.children; for (let i = 0; i < 3; i++) b[i].classList.toggle('sel', c.direction === 1 - i); const set = (e: HTMLElement, v: boolean) => e.setAttribute('aria-pressed', String(v)); set(tog.low, c.range === 'low'); set(tog.awd, c.awd); set(tog.lock, c.diffLock); set(tog.hand, parked); set(wb, cable); wb.classList.toggle('call', call && !cable); seen = now();
  }
  const setTouch = (t: boolean) => { if (t !== touch) { touch = t; releaseAll(); place(); } };

  // ---------- looking around ---------- (zoom counts mouse-wheel notches, + = further away)
  const fingers = new Map<number, { x: number; y: number }>(); let gap = 0; const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  lookEl.addEventListener('pointerdown', (p) => { try { lookEl.setPointerCapture(p.pointerId); } catch { /* gone */ } fingers.set(p.pointerId, { x: p.clientX, y: p.clientY }); if (fingers.size === 2) gap = spread(); });
  lookEl.addEventListener('pointermove', (p) => { const f = fingers.get(p.pointerId); if (!f) return; const dx = p.clientX - f.x, dy = p.clientY - f.y; f.x = p.clientX; f.y = p.clientY; if (fingers.size === 1) { look.dx += dx; look.dy += dy; } else if (fingers.size === 2) { const s = spread(); look.zoom -= Math.log(s / gap) / 0.12; gap = s; } });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) lookEl.addEventListener(t, (p) => { fingers.delete(p.pointerId); if (fingers.size === 2) gap = spread(); });
  lookEl.addEventListener('wheel', (e) => { e.preventDefault(); look.zoom += clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) / 100; }, { passive: false }); root.addEventListener('contextmenu', (e) => e.preventDefault(), { signal }); addEventListener('pointerdown', (e) => setTouch(e.pointerType !== 'mouse'), { capture: true, passive: true, signal });

  // ---------- keyboard ----------
  const down = new Set<string>(), kd = (...k: string[]) => (k.some((q) => down.has(q)) ? 1 : 0), K = { steer: 0, thr: 0, brk: 0 };
  addEventListener('keydown', (e) => {
    if (!enabled || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))) return;
    if (/^(Arrow|Space)/.test(e.code)) { e.preventDefault(); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); } if (e.repeat) return; if (!/^(Escape|Tab|Shift)/.test(e.code)) setTouch(false); down.add(e.code);
    switch (e.code) { case 'KeyC': camera(); break; case 'KeyB': flip('hand'); break; case 'KeyI': flip('engineOn'); break; case 'KeyL': flip('lights'); break; case 'KeyF': flip('awd'); break; case 'KeyG': flip('diffLock'); break; case 'KeyR': flip('low'); break; case 'KeyK': keysCard(!shutCard); break; case 'KeyT': fire('winch'); break; case 'KeyE': fire('action'); break; case 'KeyM': fire('map'); break; case 'KeyP': case 'Escape': fire('pause'); break; }
  }, { signal });
  addEventListener('keyup', (e) => down.delete(e.code), { signal }); addEventListener('blur', () => releaseAll(), { signal }); document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); }, { signal });

  // ---------- tilt ----------
  const onTilt = (e: DeviceOrientationEvent) => { if (e.beta === null || e.gamma === null) return; if (!tiltOn) { tiltOn = true; place(); } tiltV = tiltSteer(e.beta, e.gamma, screen.orientation?.angle ?? 0); };
  addEventListener('pointerup', () => { // iOS only answers from a tap
    if (opt.steering !== 'tilt' || tiltAsked) return; tiltAsked = true; const D = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent; if (!D) return; const go = () => addEventListener('deviceorientation', onTilt, { signal });
    if (D.requestPermission) D.requestPermission().then((r) => { if (r === 'granted') go(); }).catch(() => { tiltAsked = false; }); else go();
  }, { capture: true, signal });

  // ---------- gamepad ----------
  const G = { steer: 0, thr: 0, brk: 0, hand: false, horn: false, winch: 0 }; let was = 0;
  const pad = (dt: number) => {
    G.steer = G.thr = G.brk = G.winch = 0; G.hand = G.horn = false; let p: Gamepad | null = null; if (navigator.getGamepads) for (const g of navigator.getGamepads()) if (g?.connected && g.mapping === 'standard') { p = g; break; } if (!p) return;
    let bits = 0; for (let i = 0; i < 16; i++) if ((p.buttons[i]?.value ?? 0) > 0.5) bits |= 1 << i; const hit = (i: number) => (bits & ~was & (1 << i)) !== 0, on = (i: number) => (bits & (1 << i)) !== 0, x = p.axes[0] ?? 0, rx = p.axes[2] ?? 0, ry = p.axes[3] ?? 0;
    if (Math.abs(x) > 0.12) G.steer = -Math.sign(x) * Math.pow((Math.abs(x) - 0.12) / 0.88, 1.5); if (Math.abs(rx) > 0.15) look.dx += rx * 520 * dt; if (Math.abs(ry) > 0.15) look.dy += ry * 380 * dt; const rt = p.buttons[7]?.value ?? 0, lt = p.buttons[6]?.value ?? 0; G.thr = rt > 0.05 ? rt : 0; G.brk = lt > 0.05 ? lt : 0; G.hand = on(1); G.horn = on(10); G.winch = (on(12) ? 1 : 0) - (on(13) ? 1 : 0);
    if (hit(0)) fire('action'); if (hit(2)) fire('winch'); if (hit(3)) camera(); if (hit(4)) flip('low'); if (hit(5)) flip('diffLock'); if (hit(14)) flip('awd'); if (hit(15)) flip('lights'); if (hit(8)) fire('map'); if (hit(9)) fire('pause'); was = bits;
  };
  function releaseAll(): void { down.clear(); for (const r of releases) r(); fingers.clear(); K.steer = K.thr = K.brk = 0; c.throttle = c.brake = c.steer = c.winch = 0; c.horn = false; }

  // ---------- what the truck feels like in the hand ----------
  let felt = 0; const feel = (ms: number | number[], every: number) => { const t = performance.now(); if (t - felt > every) { felt = t; buzz(ms); } };
  offs.push(off.on('off:hit', (e) => feel(Math.min(70, 10 + Math.sqrt(e.energy) * 0.3), 120)), off.on('off:treeSnap', () => feel(35, 80)), off.on('off:winch', (e) => feel(e.what === 'snap' ? [60, 40, 90] : 15, 50)), off.on('off:stall', () => feel([40, 60, 40], 200)), off.on('off:cargoLost', () => feel([80, 40, 80], 200)));

  let rest = 0, checkT = 0, barT = -1, rimA = 9; place();
  return {
    controls: c,
    update(dt: number, s: RigState): void {
      if ((checkT += dt) > 0.5) { checkT = 0; if (innerWidth !== W || high() !== H || inKey !== keyOf(inset())) place(); } if (!enabled) return; pad(dt); speed = s.speed;
      if (s.winch.on !== cable) { cable = s.winch.on; T.rin = T.rout = false; place(); } call = s.stuck > (call ? 0.3 : 0.7);
      if (!held) turn -= clamp(turn, -5 * dt, 5 * dt); const ks = opt.steering === 'buttons' ? (T.left ? 1 : 0) - (T.right ? 1 : 0) : 0, want = clamp(kd('KeyA', 'ArrowLeft') - kd('KeyD', 'ArrowRight') + ks, -1, 1), r = (want === 0 || want * K.steer < 0 ? 5 : 2.4) * dt; K.steer += clamp(want - K.steer, -r, r);
      const w = turn / 1.9; c.steer = clamp(big(-Math.sign(w) * Math.pow(Math.abs(w), 1.2), K.steer, G.steer, tiltOn && touch && opt.steering === 'tilt' ? tiltV : 0), -1, 1);
      // W/S and the triggers drive both ways; the touch lever sets the direction by hand
      const f = Math.max(kd('KeyW', 'ArrowUp'), G.thr), b = Math.max(kd('KeyS', 'ArrowDown'), G.brk); let t = 0, k = 0; if (f && !b) { if (speed < -0.7) k = f; else { setDir(1); t = f; } } else if (b && !f) { if (speed > 0.7) k = b; else { setDir(-1); t = b; } } else if (f && b) k = b;
      const kt = (t > K.thr ? 2.4 : 6) * dt; K.thr += clamp(t - K.thr, -kt, kt); k = Math.max(k, T.brake ? 1 : 0); const kb = (k > K.brk ? 4 : 10) * dt; K.brk += clamp(k - K.brk, -kb, kb); c.throttle = clamp(Math.max(T.throttle * (0.5 + 0.5 * T.throttle), K.thr), 0, 1);
      // feet off: she rolls to a stop on the engine and then holds, unless the winch is working or neutral is chosen
      c.winch = clamp(big((T.rin ? 1 : 0) - (T.rout ? 1 : 0), kd('KeyQ') - kd('KeyZ'), G.winch), -1, 1); rest = c.throttle < 0.02 && c.winch <= 0 && c.direction !== 0 ? rest + dt : 0; c.brake = clamp(Math.max(K.brk, rest > 0.3 ? 0.03 + 0.35 * clamp(1 - Math.abs(speed) / 1.8, 0, 1) : 0), 0, 1); c.handbrake = parked || G.hand || !!kd('Space'); c.horn = G.horn || !!kd('KeyH');
      if (touch) { const a = Math.round((held ? turn : -c.steer * 1.9) * 100) / 100; if (a !== rimA) { rimA = a; rim.style.transform = `rotate(${a}rad)`; } const q = Math.round(T.throttle * 50); if (q !== barT) { barT = q; bar.style.height = `${q * 2}%`; } if (seen !== now()) paint(); }
    },
    setEnabled(on: boolean): void { if (on === enabled) return; if (!on) { buzz(0); releaseAll(); } enabled = on; ui.classList.toggle('off', !on); if (on) place(); look.dx = look.dy = look.zoom = 0; },
    setOptions(o: Partial<InputOptions>): void { for (const k of Object.keys(o) as (keyof InputOptions)[]) if (o[k] !== undefined) (opt as unknown as Record<string, unknown>)[k] = o[k]; opt.size = clamp(opt.size || 1, 0.6, 1.6); if (opt.steering !== 'tilt') tiltV = 0; place(); },
    reset(): void { releaseAll(); parked = false; Object.assign(c, fresh()); turn = 0; place(); },
    takeLook() { const r = { ...look }; look.dx = look.dy = look.zoom = 0; look.cycleCamera = false; return r; },
    on(a: Act, f: () => void): void { acts[a].push(f); },
    dispose(): void { ctl.abort(); for (const f of offs) f(); ui.remove(); style.remove(); },
  };
}
