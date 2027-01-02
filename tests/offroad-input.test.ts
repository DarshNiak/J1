import { expect, it } from 'vitest';
import { layout, type Insets, type Layout, type Rect } from '../src/offroad/input/layout';
const screens: [string, number, number, Insets][] = [
  ['notched phone upright', 390, 844, { t: 47, r: 0, b: 34, l: 0 }], ['notched phone sideways', 844, 390, { t: 0, r: 47, b: 21, l: 47 }], ['small phone upright', 360, 640, { t: 0, r: 0, b: 0, l: 0 }], ['small phone sideways', 667, 375, { t: 0, r: 0, b: 0, l: 0 }], ['smallest phone upright', 320, 568, { t: 0, r: 0, b: 0, l: 0 }], ['smallest phone sideways', 640, 320, { t: 0, r: 0, b: 0, l: 0 }],
  ['browser bars sideways', 740, 340, { t: 0, r: 0, b: 0, l: 0 }], ['big phone sideways', 932, 430, { t: 0, r: 59, b: 21, l: 59 }], ['tablet sideways', 1180, 820, { t: 0, r: 0, b: 0, l: 0 }], ['tablet upright', 820, 1180, { t: 24, r: 0, b: 20, l: 0 }],
];
const hit = (a: Rect, b: Rect) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
const faults = (L: Layout, W: number, H: number, i: Insets) => {
  const e = Object.entries(L) as [string, Rect][], out: string[] = [];
  e.forEach(([k, r], n) => { if (Math.min(r.w, r.h) < 47.9) out.push(`${k} is ${Math.min(r.w, r.h)} px`); if (r.x < i.l || r.y < i.t || r.x + r.w > W - i.r || r.y + r.h > H - i.b) out.push(`${k} leaves the safe area`); for (const [q, s] of e.slice(n + 1)) if (hit(r, s)) out.push(`${k} over ${q}`); }); return out;
};
for (const [name, W, H, ins] of screens) it(`touch controls fit the ${name}`, () => { for (const st of ['wheel', 'buttons', 'tilt'] as const) for (const lefty of [false, true]) for (const size of [0.7, 1, 1.4]) expect(faults(layout(W, H, ins, size, lefty, st), W, H, ins), `${st} ${lefty} ${size}`).toEqual([]); });
it('shows the reel buttons only while the winch is hooked up, and mirrors for the left hand', () => {
  const i = screens[1][3]; expect(layout(844, 390, i, 1, false, 'wheel', false).reelIn).toBeUndefined(); const r = layout(844, 390, i, 1, false, 'buttons'), l = layout(844, 390, i, 1, true, 'buttons');
  expect(r.throttle!.x).toBeGreaterThan(422); expect(l.throttle!.x).toBeLessThan(422); expect(l.steerL!.x).toBeLessThan(l.steerR!.x); expect(l.pause!.x).toBe(r.pause!.x);
});
