/** The valley on paper: contours, ways, mud, water, and blank paper where nobody has looked yet. Pinch, drag, wheel; tap to ask about a spot. */
import { h } from '../../ui/dom';
import type { Region } from '../contracts';
import { WAYS } from '../region';
import { FOG_N, seen } from './save';

export interface Mark { id: string; x: number; z: number; label: string; kind: 'place' | 'tower' | 'fuel' | 'yard' | 'goal' | 'truck' | 'you' | 'way' | 'crate'; yaw?: number; dim?: boolean }
const INK = '#16302f', PAPER = '#e9eedd';
let sheet: { r: Region; c: HTMLCanvasElement } | null = null;
/** The ground drawn once, one pixel per metre. */
function paper(r: Region): HTMLCanvasElement {
  if (sheet?.r === r) return sheet.c;
  const S = r.size, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!, im = g.createImageData(S, S), p = im.data, H = new Float32Array(S * S), n = r.n;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const fx = Math.min(n - 1.001, x / r.cell), fz = Math.min(n - 1.001, y / r.cell), i = fx | 0, k = fz | 0, u = fx - i, v = fz - k, a = k * n + i, q = r.height; H[y * S + x] = (q[a] * (1 - u) + q[a + 1] * u) * (1 - v) + (q[a + n] * (1 - u) + q[a + n + 1] * u) * v; }
  const wood = new Uint8Array(S * S); for (let i = 0; i < r.trees.length; i += 5) { if (r.trees[i + 4] === 3) continue; const cx = Math.round(r.trees[i] + S / 2), cy = Math.round(r.trees[i + 1] + S / 2); for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y < 18 && cx + x >= 0 && cx + x < S && cy + y >= 0 && cy + y < S) wood[(cy + y) * S + cx + x] = Math.min(3, wood[(cy + y) * S + cx + x] + 1); }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const a = y * S + x, e = a * 4, hh = H[a], hr = x < S - 1 ? H[a + 1] : hh, hd = y < S - 1 ? H[a + S] : hh, v = Math.min(n - 1, Math.round(y / r.cell)) * n + Math.min(n - 1, Math.round(x / r.cell));
    const w = r.water[v], m = r.mud[v]; let R = 233, G = 238, B = 221; const shade = Math.max(-26, Math.min(20, (hr - hh + hd - hh) * 34));
    if (wood[a]) { R -= 20 + 6 * wood[a]; G -= 4 + 3 * wood[a]; B -= 32 + 6 * wood[a]; } R += shade; G += shade; B += shade * 0.9;
    if (!Number.isNaN(w)) { const q = Math.min(1, (w - hh) / 1.1); R = 176 - 128 * q; G = 214 - 106 * q; B = 226 - 66 * q; }
    else if (m > 0.2) { const on = (x + y * 2) % 5 < 2; R = on ? 104 : 172; G = on ? 70 : 136; B = on ? 44 : 100; }
    else if (Math.floor(hh / 2.5) !== Math.floor(hr / 2.5) || Math.floor(hh / 2.5) !== Math.floor(hd / 2.5)) { const big = Math.floor(hh / 10) !== Math.floor(hr / 10) || Math.floor(hh / 10) !== Math.floor(hd / 10), q = big ? 0.75 : 0.4; R += (168 - R) * q; G += (116 - G) * q; B += (70 - B) * q; }
    p[e] = R; p[e + 1] = G; p[e + 2] = B; p[e + 3] = 255;
  }
  g.putImageData(im, 0, 0); sheet = { r, c }; return c;
}
/** What the ground is like here, in words, if it has been seen. */
export function describe(r: Region, fog: Uint8Array, x: number, z: number): string {
  if (!seen(fog, x, z)) return 'Not scouted yet.';
  const v = Math.max(0, Math.min(r.n - 1, Math.round((z + r.size / 2) / r.cell))) * r.n + Math.max(0, Math.min(r.n - 1, Math.round((x + r.size / 2) / r.cell))), w = r.water[v] - r.height[v];
  if (w > 0) return w < 0.5 ? `Shallow water, about ${Math.round(w * 100)} cm.` : `Water about ${w.toFixed(1)} m deep.${w > 0.9 ? ' Too deep for a Pike.' : ''}`;
  const near = WAYS.find((q) => q.line.some((a) => Math.hypot(a[0] - x, a[1] - z) < 9)), on = near ? `${near.name}, ${near.kind === 3 ? 'tarmac' : near.kind === 2 ? 'gravel' : 'dirt track'}` : 'Open ground';
  if (r.mud[v] > 0.2) return `${on}. Bog, ${r.mud[v] > 0.5 ? 'deep' : 'soft'}.`;
  const g = Math.hypot(r.height[Math.min(v + 1, r.height.length - 1)] - r.height[v], r.height[Math.min(v + r.n, r.height.length - 1)] - r.height[v]) / r.cell; return `${on}${g > 0.3 ? ', steep' : ''}. ${Math.round(r.height[v])} m up.`;
}
const ICON: Record<Mark['kind'], string> = {
  place: '<path d="M4 20V9l8-5 8 5v11h-6v-6h-4v6z"/>', tower: '<path d="M8 3h8v6h-2l3 12h-3l-2-8-2 8H7l3-12H8z"/>', fuel: '<path d="M5 3h9v18H5zM7 5v5h5V5zM15 8l4 3v7h-2v-6h-2z"/>', yard: '<path d="M14 3a6 6 0 0 0-3 8l-8 8 3 3 8-8a6 6 0 0 0 7-8l-4 4-3-3z"/>',
  goal: '<path d="M6 2v20h3v-8h11l-4-5 4-5H9V2z"/>', truck: '<path d="M2 7h11v9H2zM14 10h4l4 4v2h-8zM6 17a2 2 0 1 0 .1 0zM17 17a2 2 0 1 0 .1 0z"/>', you: '<path d="M12 2l8 20-8-5-8 5z"/>', way: '<path d="M12 3a7 7 0 0 1 7 7c0 5-7 12-7 12S5 15 5 10a7 7 0 0 1 7-7z"/>', crate: '<path d="M3 6h18v4H3zM4 11h7v8H4zM13 11h7v8h-7z"/>',
};
export interface MapView { el: HTMLElement; set(m: Mark[], route: { x: number; z: number }[], you: { x: number; z: number }): void; pick(x: number, z: number): void; focus(x: number, z: number, zoom?: number): void; dispose(): void }
export function mapView(r: Region, fog: Uint8Array, onPick: (x: number, z: number, id: string | null) => void): MapView {
  const cv = h('canvas', { class: 'vmap-ink', 'aria-hidden': 'true' }), layer = h('div', { class: 'vmap-marks' }), pin = h('i', { class: 'vmap-pin', hidden: true }), el = h('div', { class: 'vmap', testid: 'map-canvas' }, cv, layer, pin), g = cv.getContext('2d')!, base = paper(r);
  const mist = document.createElement('canvas'); mist.width = mist.height = FOG_N; { const m = mist.getContext('2d')!, d = m.createImageData(FOG_N, FOG_N); for (let i = 0; i < FOG_N * FOG_N; i++) { d.data[i * 4] = 214; d.data[i * 4 + 1] = 222; d.data[i * 4 + 2] = 202; d.data[i * 4 + 3] = fog[i >> 3] & (1 << (i & 7)) ? 0 : 255; } m.putImageData(d, 0, 0); }
  let W = 1, Ht = 1, s = 1, cx = 0, cz = 0, marks: { m: Mark; el: HTMLElement }[] = [], route: { x: number; z: number }[] = [], you = { x: 0, z: 0 }, pinAt: { x: number; z: number } | null = null, queued = 0, live = true;
  const least = () => Math.min(W, Ht) / r.size, px = (x: number) => (x - cx) * s + W / 2, py = (z: number) => (z - cz) * s + Ht / 2;
  const clamp = () => { s = Math.max(least(), Math.min(5, s)); const a = Math.max(0, r.size / 2 - W / 2 / s), b = Math.max(0, r.size / 2 - Ht / 2 / s); cx = Math.max(-a, Math.min(a, cx)); cz = Math.max(-b, Math.min(b, cz)); };
  const draw = () => {
    queued = 0; if (!live) return; clamp(); const k = Math.min(2, devicePixelRatio || 1); if (cv.width !== Math.round(W * k) || cv.height !== Math.round(Ht * k)) { cv.width = Math.round(W * k); cv.height = Math.round(Ht * k); }
    g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = '#cbd5bd'; g.fillRect(0, 0, W, Ht); g.imageSmoothingEnabled = true; const L = px(-r.size / 2), T = py(-r.size / 2), D = r.size * s; g.drawImage(base, L, T, D, D);
    g.lineCap = g.lineJoin = 'round';
    for (const way of [...WAYS].reverse()) { const path = () => { g.beginPath(); way.line.forEach((p, i) => (i ? g.lineTo(px(p[0]), py(p[1])) : g.moveTo(px(p[0]), py(p[1])))); }, w = Math.max(way.kind === 3 ? 4.5 : way.kind === 2 ? 3.4 : 2.2, way.w * 1.5 * s * 0.8);
      if (way.kind > 1) { path(); g.setLineDash([]); g.strokeStyle = INK; g.lineWidth = w + 2; g.stroke(); path(); g.strokeStyle = way.kind === 3 ? '#f4d13d' : '#fbfcf4'; g.lineWidth = w; g.stroke(); } else { path(); g.setLineDash([w * 3, w * 1.9]); g.strokeStyle = '#7a4a1e'; g.lineWidth = w; g.stroke(); g.setLineDash([]); } }
    // names of the ways, where there is room for them
    const name = (t: string, x: number, z: number, size: number) => { if (!seen(fog, x, z)) return; g.font = `600 ${size}px ${getComputedStyle(el).getPropertyValue('--sign') || 'sans-serif'}`; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = PAPER; g.strokeText(t, px(x), py(z)); g.fillStyle = INK; g.fillText(t, px(x), py(z)); };
    if (s > 0.95) for (const w of WAYS) { const q = w.line[Math.floor(w.line.length * 0.42)]; name(w.name, q[0], q[1] - 7 / s, 14); }
    g.save(); g.imageSmoothingEnabled = true; g.drawImage(mist, L, T, D, D); g.restore();
    if (route.length) { g.beginPath(); g.moveTo(px(you.x), py(you.z)); for (const p of route) g.lineTo(px(p.x), py(p.z)); g.setLineDash([2, 9]); g.lineWidth = 5; g.strokeStyle = '#d9480f'; g.stroke(); g.setLineDash([]); }
    for (const q of marks) q.el.style.transform = `translate(${px(q.m.x).toFixed(1)}px,${py(q.m.z).toFixed(1)}px)`;
    el.classList.toggle('far', s < 1.15); pin.hidden = !pinAt; if (pinAt) pin.style.transform = `translate(${px(pinAt.x).toFixed(1)}px,${py(pinAt.z).toFixed(1)}px)`;
  };
  const ask = () => { if (!queued) queued = requestAnimationFrame(draw); };
  const size = () => { const b = el.getBoundingClientRect(); if (b.width) { W = b.width; Ht = b.height; ask(); } }, ro = new ResizeObserver(size); ro.observe(el);
  const P = new Map<number, { x: number; y: number }>(); let moved = 0;
  const local = (e: { clientX: number; clientY: number }) => { const b = el.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  const zoom = (f: number, x: number, y: number) => { const wx = (x - W / 2) / s + cx, wz = (y - Ht / 2) / s + cz; s = Math.max(least(), Math.min(5, s * f)); cx = wx - (x - W / 2) / s; cz = wz - (y - Ht / 2) / s; ask(); };
  el.addEventListener('pointerdown', (e) => { if (!P.size) moved = 0; P.set(e.pointerId, local(e)); });
  const move = (e: PointerEvent) => { const a = P.get(e.pointerId); if (!a) return; const b = local(e), o = [...P.entries()].find(([i]) => i !== e.pointerId)?.[1]; moved += Math.hypot(b.x - a.x, b.y - a.y);
    if (o) { const d0 = Math.hypot(a.x - o.x, a.y - o.y), d1 = Math.hypot(b.x - o.x, b.y - o.y); cx -= (b.x - a.x) / 2 / s; cz -= (b.y - a.y) / 2 / s; if (d0 > 8) zoom(d1 / d0, (b.x + o.x) / 2, (b.y + o.y) / 2); moved += 9; } else if (moved > 7) { cx -= (b.x - a.x) / s; cz -= (b.y - a.y) / s; } P.set(e.pointerId, b); ask(); };
  const up = (e: PointerEvent) => { if (!P.delete(e.pointerId)) return; if (!P.size && moved <= 7 && e.type === 'pointerup' && !(e.target as Element).closest?.('.vm')) { const b = local(e), x = (b.x - W / 2) / s + cx, z = (b.y - Ht / 2) / s + cz; if (Math.abs(x) < r.size / 2 && Math.abs(z) < r.size / 2) onPick(x, z, null); } };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => { e.preventDefault(); const b = local(e); zoom(Math.exp(-e.deltaY * 0.0016), b.x, b.y); }, { passive: false });
  return {
    el, pick(x, z) { pinAt = { x, z }; ask(); }, focus(x, z, zm) { cx = x; cz = z; if (zm) s = zm; ask(); },
    set(m, rt, y) {
      route = rt; you = y; marks = m.map((q) => ({ m: q, el: h('button', { type: 'button', class: `vm vm-${q.kind}${q.dim ? ' dim' : ''}`, testid: `mark-${q.id}`, 'aria-label': q.label, onclick: () => { if (moved <= 7) onPick(q.x, q.z, q.id); } }, h('span', { class: 'vm-i', style: q.yaw === undefined ? '' : `transform:rotate(${q.yaw}rad)`, html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[q.kind]}</svg>` }), q.kind === 'you' ? null : h('b', {}, q.label)) }));
      layer.replaceChildren(...marks.map((q) => q.el)); ask();
    },
    dispose() { live = false; ro.disconnect(); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); },
  };
}
