import type { Bus, Controls, Input, InputOptions, MachineState, Seat } from '../contracts';
import { layout, type Insets, type Spot } from './layout';
import { FORK_TEXT, KEY_CARD, keyCard, LOADER_TEXT, shape, sticks, tiltSteer, type StickMap } from './mapping';
export { KEY_CARD } from './mapping';

const CSS = `
.bhc{position:absolute;inset:0;pointer-events:none;font:600 13px/1.15 "Bahnschrift","DIN Condensed","Avenir Next Condensed","Roboto Condensed","Arial Narrow",sans-serif;color:#f3f6ea;--t:env(safe-area-inset-top,0px);--d:rgba(14,30,31,.66);--on:#ff6a2b}
.bhc *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}.bhc.off{display:none}
.bhc-look{position:absolute;inset:0;pointer-events:auto;touch-action:none}
.bhc-c{position:absolute;display:none;pointer-events:auto;touch-action:none;margin:0;padding:0;border:2px solid rgba(243,246,234,.5);background:var(--d);color:inherit;font:inherit;border-radius:3px;align-items:center;justify-content:center;text-align:center;text-shadow:0 1px 2px #000}
.bhc.touch .bhc-c.on{display:flex}.bhc-c:focus-visible{outline:3px solid var(--on);outline-offset:2px}
.bhc-c.act,.bhc-c[aria-pressed=true]{background:var(--on);border-color:#fff;color:#1b0d04;text-shadow:none}
.bhc-c svg{width:58%;height:58%;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
.bhc-c small{position:absolute;bottom:2px;left:0;right:0;font-size:12px;line-height:1;pointer-events:none}.bhc-c small:not(:empty){display:block}.bhc-c:has(small) svg{margin-bottom:10px;width:50%;height:50%}.bhc-c[data-control=hammer]{gap:5px;font-size:14px}.bhc-c[data-control=hammer] svg{width:25px;height:25px}.bhc-c[data-control=hammer] em{font-style:normal;pointer-events:none}.bhc-stick{border-radius:50%}.bhc-stick.act{background:rgba(14,30,31,.8);color:inherit;border-color:var(--on);text-shadow:0 1px 2px #000}
.bhc-stick span{position:absolute;pointer-events:none;max-width:50px}.bhc-stick .u{top:5px;left:50%;transform:translateX(-50%);max-width:90px;white-space:nowrap}.bhc-stick .d{bottom:5px;left:50%;transform:translateX(-50%);max-width:90px;white-space:nowrap}.bhc-stick .l{left:4px;width:min-content}.bhc-stick .r{right:4px;width:min-content}
.bhc-knob{position:absolute;left:50%;top:50%;width:26%;height:26%;margin:-13% 0 0 -13%;border-radius:50%;background:#f3f6ea;border:3px solid #16302f;box-shadow:0 2px 6px rgba(0,0,0,.5);pointer-events:none;opacity:.92}
.act>.bhc-knob{background:var(--on)}
.bhc-wheel{border:0!important;background:none!important;border-radius:50%}.bhc-wheel svg{width:100%;height:100%;stroke-width:1;filter:drop-shadow(0 1px 3px rgba(0,0,0,.6));will-change:transform}
.bhc-shut{flex-direction:column;overflow:hidden}.bhc-shut b{flex:1;width:100%;display:flex;align-items:center;justify-content:center;font-size:20px;pointer-events:none}.bhc-shut b.sel{background:var(--on);color:#1b0d04;text-shadow:none}
.bhc-slide{overflow:hidden;flex-direction:column;justify-content:flex-end!important;background:var(--d)!important;color:#f3f6ea!important}.bhc-slide i{position:absolute;left:0;right:0;bottom:0;height:0;background:var(--on);opacity:.85;pointer-events:none}.bhc-slide em{position:relative;font-style:normal;padding-bottom:8px;pointer-events:none}.bhc-slide svg{position:absolute;top:6px;height:22px;width:22px}
.bhc-tray{position:absolute;display:none;pointer-events:auto;touch-action:none;gap:6px;padding:6px;background:rgba(14,30,31,.9);border:2px solid rgba(243,246,234,.5);border-radius:3px;grid-template-columns:repeat(4,1fr)}.bhc.touch .bhc-tray.on{display:grid}
.bhc-tray .bhc-c{position:static;display:flex;min-height:48px;font-size:14px;background:rgba(243,246,234,.12)}.bhc-tray .bhc-c[aria-pressed=true]{background:var(--on)}
.bhc-keys{position:absolute;right:16px;bottom:16px;display:none;pointer-events:auto;background:rgba(14,30,31,.82);border-left:4px solid var(--on);border-radius:2px;padding:9px 12px 10px;font-size:15px;line-height:1.3}.bhc.desk .bhc-keys{display:block}
.bhc-keys button{all:unset;display:block;cursor:pointer;font-weight:700;font-size:16px;min-height:24px}.bhc-keys button:focus-visible{outline:3px solid var(--on)}.bhc-keys div{display:flex;flex-wrap:wrap;gap:0 24px}.bhc-keys dl{display:grid;grid-template-columns:auto auto;gap:3px 10px;margin:6px 0 0;align-content:start;justify-content:start}.bhc-keys dt{margin:0;white-space:nowrap}.bhc-keys dd{margin:0;opacity:.92;white-space:nowrap}.bhc-keys kbd{display:inline-block;min-width:21px;padding:0 5px;margin-right:3px;text-align:center;font:inherit;background:#f3f6ea;color:#16302f;border-radius:2px}.bhc-keys.shut div{display:none}@media(max-width:600px),(max-height:520px){.bhc-keys{font-size:13px}.bhc-keys dt{min-width:0}}
`;
const I = {
  seat: '<svg viewBox="0 0 24 24"><path d="M4 9a8.5 8.5 0 0 1 15-2M20 15a8.5 8.5 0 0 1-15 2M19.5 2.5V7.500h-5M4.500 21.500v-5h5"/></svg>',
  cam: '<svg viewBox="0 0 24 24"><path d="M3 7.500h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13" r="3.600"/></svg>',
  hammer: '<svg viewBox="0 0 24 24"><path d="M9 2.500h6v9H9zM10.500 11.500h3v5L12 20l-1.500-3.500zM5 20l-2 1.500M19 20l2 1.500M6 16l-2.500-.8M18 16l2.500-.8"/></svg>',
  more: '<svg viewBox="0 0 24 24"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.600"/><circle cx="8" cy="17" r="2.600"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M5 11l7-7 7 7M12 4v11M5 20.500h14"/></svg>', down: '<svg viewBox="0 0 24 24"><path d="M5 10l7 7 7-7M12 17V3M5 21h14"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M14 5l-7 7 7 7"/></svg>', right: '<svg viewBox="0 0 24 24"><path d="M10 5l7 7-7 7"/></svg>', chev: '<svg viewBox="0 0 24 24"><path d="M5 15l7-7 7 7"/></svg>',
  wheel: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="rgba(14,30,31,.35)" stroke="#16302f" stroke-width="15"/><circle cx="50" cy="50" r="42" stroke="#f3f6ea" stroke-width="9"/><path d="M50 50L12 42M50 50L88 42M50 50V88" stroke="#16302f" stroke-width="13"/><path d="M50 50L12 42M50 50L88 42M50 50V88" stroke="#f3f6ea" stroke-width="7"/><circle cx="50" cy="50" r="12" fill="#16302f" stroke="#f3f6ea" stroke-width="3"/><path d="M50 2v12" stroke="#ff6a2b" stroke-width="7"/></svg>',
};
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const big = (...a: number[]) => { let m = 0; for (const v of a) if (Math.abs(v) > Math.abs(m)) m = v; return m; };
const fresh = (): Controls => ({ seat: 'drive', throttle: 0, brake: 0, steer: 0, direction: 1, gear: 2, autoGear: true, parkBrake: false, fourWheelDrive: true, diffLock: false, loaderArm: 0, loaderBucket: 0, swing: 0, boom: 0, dipper: 0, bucket: 0, stabL: 0, stabR: 0, rpm: 0.7, aux: 0, engineOn: true, horn: false, lights: false, beacon: false });
type Toggle = 'fourWheelDrive' | 'diffLock' | 'parkBrake' | 'lights' | 'beacon' | 'engineOn';

export function createInput(root: HTMLElement, bus: Bus): Input {
  const high = () => root.clientHeight || innerHeight; // in an iPhone home-screen app the layer is taller than innerHeight says
  const c = fresh(), opt: InputOptions = { pattern: 'excavator', invertBoom: false, leftHanded: false, size: 1, haptics: true, steering: 'wheel' };
  const el = (tag: string, cls: string, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
  const style = document.createElement('style'); style.textContent = CSS; root.append(style);
  const ui = el('div', 'bhc off'), lookEl = el('div', 'bhc-look'); ui.append(lookEl); root.append(ui);
  const probe = el('div', ''); probe.style.cssText = 'position:absolute;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'; ui.append(probe);
  let enabled = false, touch = matchMedia('(pointer: coarse)').matches, kph = 0, tray = false, used = 0, tiltOn = false, tiltAsked = false, tiltV = 0;
  const look = { dx: 0, dy: 0, zoom: 0, cycleCamera: false };
  const buzz = (ms: number | number[]) => { if (opt.haptics && touch && enabled) try { navigator.vibrate?.(ms); } catch { /* not allowed yet */ } };
  const tap = () => { buzz(9); bus.emit('ui', { sound: 'tap' }); };

  // ---------- commands shared by every device ----------
  const swap = () => { c.seat = c.seat === 'drive' ? 'dig' : 'drive'; c.parkBrake = c.seat === 'dig'; c.throttle = 0; c.direction = c.seat === 'dig' ? 0 : 1; releaseAll(); tap(); place(); };
  const flip = (k: Toggle) => { c[k] = !c[k]; tap(); paint(); };
  const gear = (g: 0 | 1 | 2 | 3 | 4) => { c.autoGear = g === 0; if (g) c.gear = g; tap(); paint(); };
  const camera = () => { look.cycleCamera = true; tap(); };

  // ---------- touch controls ----------
  const spots: Partial<Record<Spot, HTMLElement>> = {}, T = { steer: 0, throttle: 0, brake: false, lx: 0, ly: 0, rx: 0, ry: 0, ox: 0, oy: 0, sL: 0, sR: 0, left: false, right: false, horn: false, hammer: false }; const fit = { breaker: false, forks: false };
  const releases: (() => void)[] = [];
  /** One finger per control; the finger keeps it until lifted, wherever it slides. */
  const grab = (e: HTMLElement, on: (x: number, y: number, first: boolean, r: DOMRect) => void, off: () => void) => {
    let id = -1, r: DOMRect; const end = () => { if (id < 0) return; id = -1; e.classList.remove('act'); off(); };
    e.addEventListener('pointerdown', (p) => { if (id >= 0 || p.button > 0) return; p.preventDefault(); id = p.pointerId; try { e.setPointerCapture(id); } catch { /* finger already gone */ } r = e.getBoundingClientRect(); e.classList.add('act'); on(p.clientX - r.left, p.clientY - r.top, true, r); });
    e.addEventListener('pointermove', (p) => { if (p.pointerId === id) on(p.clientX - r.left, p.clientY - r.top, false, r); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) e.addEventListener(t, (p) => { if (p.pointerId === id) end(); });
    releases.push(end);
  };
  const add = (spot: Spot, label: string, cls = '', html = '') => { const e = el('button', `bhc-c ${cls}`, html) as HTMLButtonElement; e.type = 'button'; e.setAttribute('aria-label', label); e.dataset.control = spot; spots[spot] = e; ui.append(e); return e; };
  const hold = (spot: Spot, label: string, html: string, set: (v: boolean) => void) => grab(add(spot, label, '', html), (_x, _y, first) => { if (first) { set(true); buzz(9); } }, () => set(false));
  /** Works on the finger itself: browsers send no click for a second finger, and the other hand is usually on a lever. */
  const press = (e: HTMLElement, fn: () => void) => {
    let id = -1; e.addEventListener('pointerdown', (p) => { if (p.button <= 0) { id = p.pointerId; e.classList.add('act'); } });
    const end = (p: PointerEvent) => { if (p.pointerId !== id) return; id = -1; e.classList.remove('act'); const r = e.getBoundingClientRect(); if (p.type === 'pointerup' && p.clientX > r.left - 12 && p.clientX < r.right + 12 && p.clientY > r.top - 12 && p.clientY < r.bottom + 12) fn(); };
    e.addEventListener('pointerup', end); e.addEventListener('pointercancel', end);
    e.addEventListener('click', (c) => { if (c.detail === 0) fn(); }); // Enter key and screen readers
  };
  const stick = (spot: Spot, label: string, set: (x: number, y: number) => void) => {
    const e = add(spot, label, 'bhc-stick', '<span class="u"></span><span class="d"></span><span class="l"></span><span class="r"></span><div class="bhc-knob"></div>'), k = e.lastElementChild as HTMLElement; let cx = 0, cy = 0;
    grab(e, (x, y, first, r) => { const R = r.width * 0.34; if (first) { buzz(6); const a = r.width / 2, d = Math.hypot(x - a, y - a), m = d > R * 0.45 ? 0 : 1; cx = a + (x - a) * m; cy = a + (y - a) * m; } // a touch near the middle becomes the new centre
      let dx = (x - cx) / R, dy = (y - cy) / R; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; } k.style.transform = `translate(${dx * R}px,${dy * R}px)`; set(dx, -dy); }, () => { k.style.transform = ''; set(0, 0); });
    return e;
  };
  const names = (e: HTMLElement, t: { up: string; down: string; left: string; right: string }) => { const s = e.querySelectorAll('span'); s[0].textContent = t.up; s[1].textContent = t.down; s[2].textContent = t.left; s[3].textContent = t.right; };
  // steering wheel: turn it like one
  const wheel = add('wheel', 'Steering wheel', 'bhc-wheel', I.wheel), rim = wheel.firstElementChild as SVGElement; let wa = 0, turn = 0, held = false;
  grab(wheel, (x, y, first, r) => { const a = Math.atan2(y - r.height / 2, x - r.width / 2); if (first) { wa = a; held = true; buzz(6); return; } let d = a - wa; d = Math.atan2(Math.sin(d), Math.cos(d)); wa = a; turn = clamp(turn + d * Math.min(1, Math.hypot(x - r.width / 2, y - r.height / 2) / (r.width * 0.2)), -2.1, 2.1); }, () => { held = false; });
  hold('steerL', 'Steer left', I.left, (v) => { T.left = v; }); hold('steerR', 'Steer right', I.right, (v) => { T.right = v; });
  const shut = add('shuttle', 'Direction lever: forward, neutral, reverse', 'bhc-shut', '<b>F</b><b>N</b><b>R</b>');
  grab(shut, (_x, y, _f, r) => { const d = ([1, 0, -1] as const)[clamp(Math.floor((y / r.height) * 3), 0, 2)]; if (d !== c.direction) { c.direction = d; tap(); paint(); } }, () => {});
  const slide = (spot: Spot, label: string, text: string, set: (v: number) => void, back: () => void) => { const e = add(spot, label, 'bhc-slide', `<i></i>${I.chev}<em>${text}</em>`); grab(e, (_x, y, _f, r) => set(clamp((r.height * 0.9 - y) / (r.height * 0.78), 0, 1)), back); return e.firstElementChild as HTMLElement; };
  const thrBar = slide('throttle', 'Throttle', 'Go', (v) => { T.throttle = v; }, () => { T.throttle = 0; });
  const rpmBar = slide('rpm', 'Hand throttle', 'Revs', (v) => { c.rpm = v; }, () => {});
  hold('brake', 'Brake', 'Brake', (v) => { T.brake = v; });
  hold('hammer', 'Hammer, hold', `${I.hammer}<em>Hammer</em>`, (v) => { T.hammer = v; });
  const ol = stick('loader', 'Loader lever', (x, y) => { T.ox = x; T.oy = y; });
  const sl = stick('stickL', 'Left backhoe lever', (x, y) => { T.lx = x; T.ly = y; }), sr = stick('stickR', 'Right backhoe lever', (x, y) => { T.rx = x; T.ry = y; });
  // the operator faces the rear here, so the leg on the left hand is the machine's right one
  for (const [s, k] of [['L', 'sR'], ['R', 'sL']] as const) { const n = s === 'L' ? 'Left' : 'Right'; hold(`stab${s}D`, `${n} stabiliser down`, `${I.down}<small>Leg</small>`, (v) => { T[k] = v ? 1 : 0; }); hold(`stab${s}U`, `${n} stabiliser up`, `${I.up}<small>Leg</small>`, (v) => { T[k] = v ? -1 : 0; }); }
  press(add('seat', 'Swap seat', '', I.seat), swap); press(add('cam', 'Change camera', '', I.cam), camera); const moreB = add('more', 'More controls', '', I.more); press(moreB, () => { tray = !tray; tap(); place(); });
  const trayEl = el('div', 'bhc-tray'); ui.append(trayEl); const tog: Partial<Record<Toggle, HTMLElement>> = {};
  const tb = (text: string, fn?: () => void) => { const e = el('button', 'bhc-c', text) as HTMLButtonElement; e.type = 'button'; trayEl.append(e); if (fn) press(e, fn); return e; };
  for (const [k, t] of [['parkBrake', 'Park brake'], ['fourWheelDrive', '4WD'], ['diffLock', 'Diff lock']] as const) tog[k] = tb(t, () => flip(k));
  const gearB = tb('Gear', () => gear(c.autoGear ? 1 : c.gear === 4 ? 0 : (c.gear + 1) as 2 | 3 | 4)), hornB = tb('Horn'); grab(hornB, () => { T.horn = true; }, () => { T.horn = false; });
  for (const [k, t] of [['lights', 'Lights'], ['beacon', 'Beacon'], ['engineOn', 'Engine']] as const) tog[k] = tb(t, () => flip(k));

  // ---------- desktop key card ----------
  const card = el('aside', 'bhc-keys', '<button type="button">Keys</button><div></div>'), list = card.lastElementChild as HTMLElement; ui.append(card);
  let shut0 = false; try { shut0 = localStorage.getItem('bhc-keys') === '0'; } catch { /* storage blocked */ }
  const keysCard = (s: boolean) => { shut0 = s; card.classList.toggle('shut', s); card.firstElementChild!.textContent = s ? 'Keys (M)' : c.seat === 'drive' ? 'Driving seat' : 'Backhoe seat'; try { localStorage.setItem('bhc-keys', s ? '0' : '1'); } catch { /* storage blocked */ } };
  press(card.firstElementChild as HTMLElement, () => keysCard(!shut0));
  const fillCard = (s: Seat) => { const row = ([k, t]: [string, string]) => `<dt>${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join('')}</dt><dd>${t}</dd>`; list.innerHTML = `<dl>${keyCard(s, fit).map(row).join('')}</dl><dl>${KEY_CARD.any.map(row).join('')}</dl>`; keysCard(shut0); };

  // ---------- layout and looks ----------
  let map: { left: StickMap; right: StickMap } = sticks(opt), W = 0, H = 0, inKey = '';
  function place(): void {
    W = innerWidth; H = high(); const p = getComputedStyle(probe), ins: Insets = { t: parseFloat(p.paddingTop) || 0, r: parseFloat(p.paddingRight) || 0, b: parseFloat(p.paddingBottom) || 0, l: parseFloat(p.paddingLeft) || 0 }; inKey = `${ins.t},${ins.r},${ins.b},${ins.l}`;
    const steering = opt.steering === 'tilt' && !tiltOn ? 'wheel' : opt.steering, L = layout(W, H, ins, opt.size, opt.leftHanded, c.seat, steering, fit.breaker);
    for (const k of Object.keys(spots) as Spot[]) { const e = spots[k]!, r = L[k]; e.classList.toggle('on', !!r); if (r) e.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px${/^(loader|stick.)$/.test(k) ? `;font-size:${clamp(r.w * 0.095, 11, 14)}px` : ''}`; }
    const r = L.tray!; trayEl.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;grid-template-columns:repeat(${W > H ? 8 : 4},1fr)`; trayEl.classList.toggle('on', tray); moreB.setAttribute('aria-expanded', String(tray));
    map = sticks(opt); names(ol, fit.forks ? FORK_TEXT : LOADER_TEXT); for (const [e, m] of [[sl, map.left], [sr, map.right]] as const) names(e, fit.breaker && m.x[0] === 'bucket' ? { ...m.text, left: 'In', right: 'Out' } : m.text); ui.classList.toggle('touch', touch); ui.classList.toggle('desk', !touch); fillCard(c.seat); paint();
  }
  function paint(): void {
    const b = shut.children; for (let i = 0; i < 3; i++) b[i].classList.toggle('sel', c.direction === 1 - i);
    for (const k of Object.keys(tog) as Toggle[]) tog[k]!.setAttribute('aria-pressed', String(c[k])); gearB.textContent = c.autoGear ? 'Gear: auto' : `Gear: ${c.gear}`; moreB.setAttribute('aria-pressed', String(tray || (c.seat === 'drive' && c.parkBrake) || !c.engineOn));
  }
  const setTouch = (t: boolean) => { if (t !== touch) { touch = t; releaseAll(); place(); } };

  // ---------- looking around ---------- (zoom counts mouse-wheel notches, + = further away)
  const fingers = new Map<number, { x: number; y: number }>(); let gap = 0;
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  lookEl.addEventListener('pointerdown', (p) => { try { lookEl.setPointerCapture(p.pointerId); } catch { /* gone */ } fingers.set(p.pointerId, { x: p.clientX, y: p.clientY }); if (fingers.size === 2) gap = spread(); if (tray) { tray = false; place(); } });
  lookEl.addEventListener('pointermove', (p) => {
    const f = fingers.get(p.pointerId); if (!f) return; const dx = p.clientX - f.x, dy = p.clientY - f.y; f.x = p.clientX; f.y = p.clientY;
    if (fingers.size === 1) { look.dx += dx; look.dy += dy; } else if (fingers.size === 2) { const s = spread(); look.zoom -= Math.log(s / gap) / 0.12; gap = s; }
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) lookEl.addEventListener(t, (p) => { fingers.delete(p.pointerId); if (fingers.size === 2) gap = spread(); });
  lookEl.addEventListener('wheel', (e) => { e.preventDefault(); look.zoom += clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) / 100; }, { passive: false });
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('pointerdown', (e) => setTouch(e.pointerType !== 'mouse'), { capture: true, passive: true });

  // ---------- keyboard ----------
  const down = new Set<string>(), K = { steer: 0, thr: 0, brk: 0, a: new Float32Array(6) };
  const kd = (code: string) => (down.has(code) ? 1 : 0);
  addEventListener('keydown', (e) => {
    if (!enabled || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))) return;
    if (/^(Arrow|Space)/.test(e.code)) { e.preventDefault(); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); }
    if (e.repeat) return; if (!/^(Escape|Tab|Shift)/.test(e.code)) setTouch(false); down.add(e.code); const dig = c.seat === 'dig', n = /^(?:Digit|Numpad)([0-4])$/.exec(e.code);
    if (n && !dig) gear(Number(n[1]) as 0 | 1 | 2 | 3 | 4);
    switch (e.code) {
      case 'KeyQ': swap(); break; case 'KeyC': camera(); break; case 'KeyB': flip('parkBrake'); break; case 'KeyE': flip('engineOn'); break; case 'KeyL': flip('lights'); break; case 'KeyK': flip('beacon'); break;
      case 'KeyF': flip('fourWheelDrive'); break; case 'KeyG': flip('diffLock'); break; case 'KeyM': keysCard(!shut0); break;
    }
  });
  addEventListener('keyup', (e) => down.delete(e.code)); addEventListener('blur', () => releaseAll()); document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });

  // ---------- tilt ----------
  const onTilt = (e: DeviceOrientationEvent) => { if (e.beta === null || e.gamma === null) return; if (!tiltOn) { tiltOn = true; place(); } tiltV = tiltSteer(e.beta, e.gamma, screen.orientation?.angle ?? (typeof orientation === 'number' ? orientation : 0)); };
  const askTilt = () => { // iOS only answers from a tap
    if (opt.steering !== 'tilt' || tiltAsked) return; tiltAsked = true; const D = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent; if (!D) return;
    if (D.requestPermission) D.requestPermission().then((r) => { if (r === 'granted') addEventListener('deviceorientation', onTilt); }).catch(() => { tiltAsked = false; }); else addEventListener('deviceorientation', onTilt);
  };
  addEventListener('pointerup', askTilt, { capture: true });

  // ---------- gamepad ----------
  const G = { steer: 0, thr: 0, brk: 0, lx: 0, ly: 0, rx: 0, ry: 0, sL: 0, sR: 0, horn: false, active: false }; let was = 0;
  const pad = (dt: number) => {
    G.steer = G.thr = G.brk = G.lx = G.ly = G.rx = G.ry = G.sL = G.sR = 0; G.horn = G.active = false; let p: Gamepad | null = null;
    if (navigator.getGamepads) for (const g of navigator.getGamepads()) if (g?.connected && g.mapping === 'standard') { p = g; break; } if (!p) return;
    const b = (i: number) => p!.buttons[i]?.value ?? 0; let bits = 0; for (let i = 0; i < 16; i++) if (b(i) > 0.5) bits |= 1 << i; const hit = (i: number) => (bits & ~was & (1 << i)) !== 0;
    G.lx = p.axes[0] ?? 0; G.ly = -(p.axes[1] ?? 0); G.rx = p.axes[2] ?? 0; G.ry = -(p.axes[3] ?? 0);
    if (b(5) > 0.5) { look.dx += Math.abs(G.rx) > 0.15 ? G.rx * 520 * dt : 0; look.dy += Math.abs(G.ry) > 0.15 ? -G.ry * 380 * dt : 0; G.rx = G.ry = 0; } // right bumper held: right stick looks
    G.thr = b(7) > 0.05 ? b(7) : 0; G.brk = b(6) > 0.05 ? b(6) : 0; G.horn = b(10) > 0.5; G.active = bits !== 0 || Math.hypot(G.lx, G.ly) > 0.3 || Math.hypot(G.rx, G.ry) > 0.3;
    if (c.seat === 'dig') { const d = b(13) - b(12); G.sR = b(14) > 0.5 ? (b(4) > 0.5 ? -1 : 1) : d; G.sL = b(15) > 0.5 ? (b(4) > 0.5 ? -1 : 1) : d; }
    if (hit(3)) swap(); if (hit(8)) camera(); if (hit(1)) flip('parkBrake'); if (hit(2)) flip('fourWheelDrive'); if (hit(0)) flip('lights'); if (hit(9)) dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', key: 'p' }));
    was = bits;
  };

  function releaseAll(): void { down.clear(); for (const r of releases) r(); fingers.clear(); K.steer = K.thr = K.brk = 0; K.a.fill(0); zero(); }
  function zero(): void { c.throttle = c.brake = c.steer = c.loaderArm = c.loaderBucket = c.swing = c.boom = c.dipper = c.bucket = c.stabL = c.stabR = c.aux = 0; c.horn = false; }

  // ---------- what the machine feels like in the hand ----------
  let felt = 0; const feel = (ms: number | number[], every: number) => { const t = performance.now(); if (t - felt > every) { felt = t; buzz(ms); } };
  bus.on('impact', (e) => { if (e.a !== 'prop' && e.energy > 150) feel(Math.min(70, 12 + Math.sqrt(e.energy) * 0.6), 120); });
  bus.on('scrape', () => feel(7, 110)); bus.on('cylinderStop', () => feel(12, 150)); bus.on('stabTouch', () => feel(22, 50)); bus.on('utilityStrike', () => { felt = performance.now() + 400; buzz([80, 40, 120]); });

  const s1 = { x: 0, y: 0 }, s2 = { x: 0, y: 0 }; let rest = 0, checkT = 0, barT = -1, barR = -1, rimA = 9;
  const go = (i: number, want: number, dt: number) => { const a = K.a, r = (want === 0 || want * a[i] < 0 ? 12 : 3.5) * dt; a[i] += clamp(want - a[i], -r, r); return a[i]; };
  const api: Input = {
    controls: c,
    update(dt: number, s: MachineState): void {
      if ((checkT += dt) > 0.5) { checkT = 0; const p = getComputedStyle(probe); if (innerWidth !== W || high() !== H || inKey !== `${parseFloat(p.paddingTop) || 0},${parseFloat(p.paddingRight) || 0},${parseFloat(p.paddingBottom) || 0},${parseFloat(p.paddingLeft) || 0}`) place(); }
      if (!enabled) return;
      if (used !== (c.seat === 'dig' ? 1 : 2)) { used = c.seat === 'dig' ? 1 : 2; place(); } // the career may set the seat itself
      if (!!s.hammer !== fit.breaker || !!s.forks !== fit.forks) { fit.breaker = !!s.hammer; fit.forks = !!s.forks; T.hammer = false; place(); } // tools change in the garage or from the pause menu
      pad(dt); kph = s.speed;
      const left = kd('KeyA'), right = kd('KeyD');
      c.horn = T.horn || G.horn || !!kd('KeyH');
      if (c.seat === 'drive') {
        if (!held) turn -= clamp(turn, -6 * dt, 6 * dt); const ks = opt.steering === 'buttons' ? (T.left ? 1 : 0) - (T.right ? 1 : 0) : 0, want = clamp(left - right + ks, -1, 1), r = (want === 0 || want * K.steer < 0 ? 5 : 2.4) * dt; K.steer += clamp(want - K.steer, -r, r);
        const gs = Math.abs(G.lx) > 0.12 ? -Math.sign(G.lx) * Math.pow((Math.abs(G.lx) - 0.12) / 0.88, 1.5) : 0, w = turn / 1.9; c.steer = clamp(big(-Math.sign(w) * Math.pow(Math.abs(w), 1.25), K.steer, gs, tiltOn && touch && opt.steering === 'tilt' ? tiltV : 0), -1, 1);
        // W/S and the gamepad triggers drive both ways; the touch lever sets the direction by hand
        const f = Math.max(kd('KeyW'), G.thr), b = Math.max(kd('KeyS'), G.brk); let thr = 0, brk = 0;
        if (f && !b) { if (kph < -0.5) brk = f; else { setDir(1); thr = f; } } else if (b && !f) { if (kph > 0.5) brk = b; else { setDir(-1); thr = b; } } else if (f && b) brk = b;
        const kt = (thr > K.thr ? 2.2 : 6) * dt; K.thr += clamp(thr - K.thr, -kt, kt); brk = Math.max(brk, kd('Space'), T.brake ? 1 : 0); const kb = (brk > K.brk ? 4 : 10) * dt; K.brk += clamp(brk - K.brk, -kb, kb);
        c.throttle = clamp(Math.max(T.throttle * (0.55 + 0.45 * T.throttle), K.thr), 0, 1);
        // feet off: she slows gently and then stays put, even on a slope
        rest = c.throttle < 0.02 ? rest + dt : 0; c.brake = clamp(Math.max(K.brk, rest > 0.15 ? (Math.abs(kph) < 0.4 ? 0.35 : 0.07) : 0), 0, 1);
        shape(T.ox, T.oy, 0.1, s1); shape(G.rx, G.ry, 0.14, s2);
        c.loaderArm = big(-s1.y, -s2.y, go(0, kd('ArrowUp') - kd('ArrowDown'), dt)); c.loaderBucket = big(-s1.x, -s2.x, go(1, kd('ArrowLeft') - kd('ArrowRight'), dt));
        c.swing = c.boom = c.dipper = c.bucket = c.stabL = c.stabR = c.aux = 0;
      } else {
        c.aux = fit.breaker ? Math.max(T.hammer ? 1 : 0, kd('Space'), G.thr) : 0;
        c.throttle = c.steer = c.brake = 0; if (!c.parkBrake) c.brake = 0.1; c.loaderArm = c.loaderBucket = 0;
        const out = { swing: go(2, right - left, dt), boom: go(3, kd('ArrowUp') - kd('ArrowDown'), dt), dipper: go(4, kd('KeyW') - kd('KeyS'), dt), bucket: go(5, kd('ArrowLeft') - kd('ArrowRight'), dt) };
        for (const [m, tx, ty, gx, gy] of [[map.left, T.lx, T.ly, G.lx, G.ly], [map.right, T.rx, T.ry, G.rx, G.ry]] as const) { shape(tx, ty, 0.1, s1); shape(gx, gy, 0.14, s2); out[m.x[0]] = big(out[m.x[0]], m.x[1] * s1.x, m.x[1] * s2.x); out[m.y[0]] = big(out[m.y[0]], m.y[1] * s1.y, m.y[1] * s2.y); }
        c.swing = out.swing; c.boom = out.boom; c.dipper = out.dipper; c.bucket = out.bucket;
        const both = kd('KeyZ') - kd('KeyX'); c.stabR = big(T.sR, G.sR, both, kd('Digit1') - kd('Digit2')); c.stabL = big(T.sL, G.sL, both, kd('Digit3') - kd('Digit4'));
        const rv = kd('Equal') + kd('NumpadAdd') - kd('Minus') - kd('NumpadSubtract'); if (rv) c.rpm = clamp(c.rpm + rv * dt * 0.6, 0, 1);
      }
      if (touch) {
        const a = Math.round((held ? turn : -c.steer * 1.9) * 100) / 100; if (a !== rimA) { rimA = a; rim.style.transform = `rotate(${a}rad)`; }
        const t = Math.round(T.throttle * 50); if (t !== barT) { barT = t; thrBar.style.height = `${t * 2}%`; } const r = Math.round(c.rpm * 50); if (r !== barR) { barR = r; rpmBar.style.height = `${r * 2}%`; }
      }
    },
    setEnabled(on: boolean): void { if (on === enabled) return; if (!on) { buzz(0); releaseAll(); tray = false; } enabled = on; ui.classList.toggle('off', !on); if (on) place(); look.dx = look.dy = look.zoom = 0; },
    setOptions(o: Partial<InputOptions>): void { for (const k of Object.keys(o) as (keyof InputOptions)[]) if (o[k] !== undefined) (opt as unknown as Record<string, unknown>)[k] = o[k]; opt.size = clamp(opt.size || 1, 0.6, 1.6); if (opt.steering !== 'tilt') tiltV = 0; place(); },
    reset(): void { releaseAll(); Object.assign(c, fresh()); turn = 0; tray = false; place(); },
    takeLook() { const r = { ...look }; look.dx = look.dy = look.zoom = 0; look.cycleCamera = false; return r; },
  };
  const setDir = (d: 1 | -1) => { if (c.direction !== d) { c.direction = d; paint(); } };
  place(); return api;
}
