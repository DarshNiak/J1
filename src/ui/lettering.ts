/** Chamfered sign lettering drawn as strokes on a 4 x 6 grid, so headings look the same on every phone without a font file. */
const G: Record<string, string> = {
  A: '0,6 0,1.3 1.3,0 2.7,0 4,1.3 4,6|0,3.8 4,3.8', B: '3,3 4,2 4,1 3,0 0,0 0,6 3,6 4,5 4,4 3,3 0,3', C: '4,1.5 4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5 4,4.5',
  D: '0,0 2.7,0 4,1.3 4,4.7 2.7,6 0,6 0,0', E: '4,0 0,0 0,6 4,6|0,3 3.2,3', F: '4,0 0,0 0,6|0,3 3.2,3', G: '4,1.4 4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5 4,3.2 2.2,3.2',
  H: '0,0 0,6|4,0 4,6|0,3 4,3', I: '0,0 0,6', J: '3.2,0 3.2,5 2.2,6 1,6 0,5 0,4.6', K: '0,0 0,6|3.8,0 3.8,1 1.6,3 0,3|1.6,3 3.9,5 3.9,6', L: '0,0 0,6 3.6,6',
  M: '0,6 0,0 2.4,3 4.8,0 4.8,6', N: '0,6 0,0 4,6 4,0', O: '1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0 2,0', P: '0,6 0,0 3,0 4,1 4,2.6 3,3.6 0,3.6', Q: '1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0 2,0|2.4,4.2 4.2,6.4',
  R: '0,6 0,0 3,0 4,1 4,2.5 3,3.5 0,3.5|2.2,3.5 4,5.2 4,6', S: '4,1.4 4,1 3,0 1,0 0,1 0,2 1,3 3,3 4,4 4,5 3,6 1,6 0,5 0,4.6', T: '0,0 4,0|2,0 2,6', U: '0,0 0,5 1,6 3,6 4,5 4,0',
  V: '0,0 0,3.4 2,6 4,3.4 4,0', W: '0,0 0,6 2.4,3.2 4.8,6 4.8,0', X: '0,0 0,1.2 4,4.8 4,6|4,0 4,1.2 0,4.8 0,6', Y: '0,0 0,1.8 2,3.4 4,1.8 4,0|2,3.4 2,6', Z: '0,0 4,0 4,1 0,5 0,6 4,6',
  0: '1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0 2,0', 1: '0,1.2 1.4,0 1.4,6', 2: '0,1.4 0,1 1,0 3,0 4,1 4,2.2 0,5.4 0,6 4,6', 3: '0,0 4,0 4,0.6 2,2.6 3,2.6 4,3.6 4,5 3,6 1,6 0,5',
  4: '2.6,0 0,3.6 0,4.4 4,4.4|3,2.6 3,6', 5: '4,0 0,0 0,2.5 3,2.5 4,3.5 4,5 3,6 1,6 0,5', 6: '3.6,0 2,0 0,2 0,5 1,6 3,6 4,5 4,3.6 3,2.7 0,2.7', 7: '0,0 4,0 4,0.8 1.6,6', 8: '1,2.8 0,1.9 0,1 1,0 3,0 4,1 4,1.9 3,2.8 1,2.8 0,3.7 0,5 1,6 3,6 4,5 4,3.7 3,2.8', 9: '0.4,6 2,6 4,4 4,1 3,0 1,0 0,1 0,2.4 1,3.3 4,3.3',
  "'": '0,0 0,1.4', '?': '0,1.4 0,1 1,0 3,0 4,1 4,2.2 2,3.4 2,4.2|2,5.3 2,6.2', '-': '0,3 2.4,3', '.': '0,5.9 0,6', '&': '4,6 0.6,2 0.6,0.8 1.4,0 2.2,0 3,0.8 3,1.6 0,4 0,5 1,6 2.2,6 4,4',
};
const W = 1.35, GAP = 1.05;
export interface Lettered { svg: string; ratio: number }
/** One line of lettering; the SVG takes currentColor and is sized by the caller. */
export function lettering(s: string, weight = W): Lettered {
  let x = weight / 2, d = '', prev = '';
  for (const ch of s.toUpperCase()) {
    if (ch === ' ') { x += 2.6; prev = ''; continue; }
    if (prev) x -= 'LT'.includes(prev) && 'TVY'.includes(ch) && prev !== ch ? 1.3 : 'AT'.includes(prev) && 'AT'.includes(ch) && prev !== ch ? 0.8 : prev === 'T' || ch === 'T' ? 0.4 : 0;
    prev = ch;
    const g = G[ch]; if (!g) continue;
    let w = 0;
    for (const line of g.split('|')) d += line.split(' ').map((q, i) => { const [a, b] = q.split(',').map(Number); w = Math.max(w, a); return `${i ? 'L' : 'M'}${(x + a).toFixed(2)} ${(b + weight / 2).toFixed(2)}`; }).join('');
    x += w + weight + GAP * 0.62;
  }
  const width = x - GAP * 0.62 - weight / 2, height = 6 + weight;
  return { ratio: width / height, svg: `<svg class="lettering" viewBox="0 0 ${width.toFixed(2)} ${height.toFixed(2)}" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="${weight}" stroke-linejoin="bevel"/></svg>` };
}
