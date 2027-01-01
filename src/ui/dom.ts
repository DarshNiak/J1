type Child = Node | string | number | null | undefined | false | Child[];
type Attrs = Record<string, unknown>;
const add = (e: Element, c: Child): void => {
  if (Array.isArray(c)) c.forEach((x) => add(e, x));
  else if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : String(c));
};
const apply = (e: Element, a: Attrs) => {
  for (const [k, v] of Object.entries(a)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'html') e.innerHTML = v as string; // only ever our own generated SVG
    else if (k === 'testid') e.setAttribute('data-testid', String(v));
    else e.setAttribute(k, v === true ? '' : String(v));
  }
};
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, a: Attrs = {}, ...c: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); apply(e, a); add(e, c); return e;
}
/** Set text only when it changed, so the HUD does not cause layout every tick. */
export const text = (e: HTMLElement, v: string) => { if (e.textContent !== v) e.textContent = v; };
export const toggle = (e: Element, cls: string, on: boolean) => { if (e.classList.contains(cls) !== on) e.classList.toggle(cls, on); };
export const money = (v: number) => `${v < 0 ? '\u2212' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
