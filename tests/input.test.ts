import { describe, expect, it } from 'vitest';
import { layout, type Insets, type Layout, type Rect } from '../src/input/layout';
import { KEY_CARD, keyCard, shape, sticks, tiltSteer } from '../src/input/mapping';

const screens: [string, number, number, Insets][] = [
  ['notched phone upright', 390, 844, { t: 47, r: 0, b: 34, l: 0 }], ['notched phone sideways', 844, 390, { t: 0, r: 47, b: 21, l: 47 }], ['small phone upright', 360, 640, { t: 0, r: 0, b: 0, l: 0 }], ['small phone sideways', 667, 375, { t: 0, r: 0, b: 0, l: 0 }],
  ['browser bars sideways', 740, 340, { t: 0, r: 0, b: 0, l: 0 }], ['big phone sideways', 932, 430, { t: 0, r: 59, b: 21, l: 59 }], ['tablet sideways', 1180, 820, { t: 0, r: 0, b: 0, l: 0 }], ['tablet upright', 820, 1180, { t: 24, r: 0, b: 20, l: 0 }],
];
const hit = (a: Rect, b: Rect) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
const faults = (L: Layout, W: number, H: number, i: Insets) => {
  const e = Object.entries(L) as [string, Rect][], out: string[] = [];
  e.forEach(([k, r], n) => { if (Math.min(r.w, r.h) < 47.9) out.push(`${k} is ${Math.min(r.w, r.h)} px`); if (r.x < i.l || r.y < i.t || r.x + r.w > W - i.r || r.y + r.h > H - i.b) out.push(`${k} leaves the safe area`); for (const [q, s] of e.slice(n + 1)) if (hit(r, s)) out.push(`${k} over ${q}`); });
  return out;
};
describe('touch layout', () => {
  for (const [name, W, H, ins] of screens) it(`fits the ${name}`, () => {
    for (const seat of ['drive', 'dig'] as const) for (const steering of ['wheel', 'buttons', 'tilt'] as const) for (const lefty of [false, true]) for (const size of [0.7, 1, 1.4]) for (const hammer of [false, true]) expect(faults(layout(W, H, ins, size, lefty, seat, steering, hammer), W, H, ins), `${seat} ${steering} ${lefty} ${size} ${hammer}`).toEqual([]);
  });
  it('leaves the top for the job display at normal size', () => {
    for (const [name, W, H, ins] of screens) for (const seat of ['drive', 'dig'] as const) { const L = layout(W, H, ins, 1, false, seat, 'wheel'); delete L.tray; expect(Math.min(...Object.values(L).map((r) => r.y)) - ins.t, `${name} ${seat}`).toBeGreaterThan(W > H ? 170 : 300); }
  });
  it('never makes a lever so small that its knob covers the labels', () => {
    for (const [name, W, H, ins] of screens) for (const size of [0.7, 1, 1.4]) { const d = layout(W, H, ins, size, false, 'drive', 'wheel'), b = layout(W, H, ins, size, false, 'dig', 'wheel'); for (const r of [d.loader!, b.stickL!, b.stickR!]) expect(r.w, `${name} ${size}`).toBeGreaterThan(100); }
  });
  it('mirrors for the left hand and keeps left-steer on the left', () => {
    const r = layout(844, 390, screens[1][3], 1, false, 'drive', 'buttons'), l = layout(844, 390, screens[1][3], 1, true, 'drive', 'buttons');
    expect(r.throttle!.x).toBeGreaterThan(422); expect(l.throttle!.x).toBeLessThan(422); expect(l.steerL!.x).toBeLessThan(l.steerR!.x);
  });
});
it('shows the hammer button only in the dig seat with a breaker, clear of the job display', () => {
  for (const [name, W, H, ins] of screens) { expect(layout(W, H, ins, 1, false, 'dig', 'wheel').hammer).toBeUndefined(); expect(layout(W, H, ins, 1, false, 'drive', 'wheel', true).hammer).toBeUndefined(); const h = layout(W, H, ins, 1, false, 'dig', 'wheel', true).hammer!; expect(h.w, name).toBeGreaterThan(95); expect(h.y - ins.t, name).toBeGreaterThan(W > H ? 110 : 250); }
});
describe('levers', () => {
  it('is still at rest, fine in the middle, full at the rim and does not bleed', () => {
    expect(shape(0.05, -0.08)).toEqual({ x: 0, y: 0 }); expect(shape(0, 1).y).toBe(1); expect(shape(0, -1).y).toBe(-1); expect(shape(0, 0.4).y).toBeLessThan(0.25); expect(shape(0.15, 1).x).toBe(0);
    const d = shape(0.7, 0.7); expect(d.x).toBeGreaterThan(0.9); expect(d.y).toBeCloseTo(d.x);
    let last = 0; for (let v = 0; v <= 1; v += 0.02) { const s = shape(v, 0).x; expect(s).toBeGreaterThanOrEqual(last); last = s; }
  });
  it('follows the ISO and SAE patterns', () => {
    const iso = sticks({ pattern: 'excavator', invertBoom: false }), sae = sticks({ pattern: 'backhoe', invertBoom: false });
    expect(iso.left.y).toEqual(['dipper', 1]); expect(iso.right.y).toEqual(['boom', -1]); expect(iso.right.x).toEqual(['bucket', -1]);
    expect(sae.left.y).toEqual(['boom', -1]); expect(sae.right.y).toEqual(['dipper', 1]); expect(sticks({ pattern: 'backhoe', invertBoom: true }).left.y).toEqual(['boom', 1]);
  });
  it('steers by tilt whichever way the phone is turned', () => {
    expect(tiltSteer(20, 0, 90)).toBeLessThan(-0.5); expect(tiltSteer(-20, 0, 270)).toBeLessThan(-0.5); expect(tiltSteer(40, 20, 0)).toBeLessThan(-0.5); expect(tiltSteer(1, 0, 90)).toBeCloseTo(0);
  });
});
it('the key card never lists one key twice for a seat', () => {
  for (const s of ['drive', 'dig'] as const) { const k = [...KEY_CARD[s], ...KEY_CARD.any].flatMap((r) => r[0].split(' ')); expect(new Set(k).size).toBe(k.length); }
});
it('the key card follows the tools fitted', () => {
  const on = { breaker: true, forks: true }, off = { breaker: false, forks: false }; expect(keyCard('dig', off)).toEqual(KEY_CARD.dig); expect(keyCard('drive', off)).toEqual(KEY_CARD.drive);
  expect(keyCard('dig', on)[0]).toEqual(['Space', 'Hold to hammer']); expect(keyCard('drive', on).map((r) => r[1])).toContain('Tilt forks up / down');
  for (const s of ['drive', 'dig'] as const) { const k = [...keyCard(s, on), ...KEY_CARD.any].flatMap((r) => r[0].split(' ')); expect(new Set(k).size).toBe(k.length); }
});
