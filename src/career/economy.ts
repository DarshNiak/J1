import type { Tuning } from '../contracts';
import { JOBS } from './jobs';
import { CHAPTERS } from './story';
import { needs, type JobDef, type Kit, type Tool } from './types';
import type { Save } from './save';

// ---------- scoring ----------
export interface Outcome { seconds: number; litres: number; damage: number; /** other people's property, $ */ claims: number; strikes: number; rollovers: number; recoveries: number; accuracy: number | null }
export interface StarLine { id: 'finish' | 'accuracy' | 'time' | 'care' | 'fuel'; label: string; got: boolean; detail: string }
export const fuelPar = (job: JobDef) => Math.round((job.par / 60) * 2.3 * 10) / 10;
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const ACCURACY_STAR = 0.7;
export function stars(job: JobDef, o: Outcome): StarLine[] {
  const acc = o.accuracy ?? 1, care = o.damage < 4 && o.strikes === 0 && o.rollovers === 0 && o.claims === 0;
  return [
    { id: 'finish', label: 'Finished', got: true, detail: 'Job signed off' },
    { id: 'accuracy', label: 'Accuracy', got: acc >= ACCURACY_STAR, detail: o.accuracy === null ? 'Nothing out of place' : `${Math.round(acc * 100)}%, needed ${ACCURACY_STAR * 100}%` },
    { id: 'time', label: 'Time', got: o.seconds <= job.par, detail: `${mmss(o.seconds)}, target ${mmss(job.par)}` },
    { id: 'care', label: 'Care', got: care, detail: care ? 'No damage done' : o.strikes ? 'Hit a buried service' : o.rollovers ? 'Rolled the machine' : o.claims ? 'Hit something that was not yours' : `Machine took ${Math.round(o.damage)}% wear` },
    { id: 'fuel', label: 'Fuel', got: o.litres <= fuelPar(job), detail: `${o.litres.toFixed(1)} L, target ${fuelPar(job).toFixed(1)} L` },
  ];
}

// ---------- money ----------
export const DIESEL = 2.2, RECOVERY_FEE = 60, STRIKE_FINE = 250, REPLAY = 0.45, REPAIR_PER_POINT = 9, START_CASH = 300;
export interface Invoice { lines: { label: string; amount: number }[]; total: number }
/** Pay for finished work never falls under 30% of the fee, so a bad day still moves the career on. */
export function invoice(job: JobDef, o: Outcome, starCount: number, replay: boolean, rep: number, hired: Tool[] = []): Invoice {
  const r = (v: number) => Math.round(v), fee = replay ? r(job.fee * REPLAY) : job.fee, lines = [{ label: replay ? 'Repeat job' : 'Agreed fee', amount: fee }];
  if (starCount > 1) lines.push({ label: `Quality, ${starCount - 1} extra ${starCount === 2 ? 'star' : 'stars'}`, amount: r(fee * 0.08 * (starCount - 1)) });
  const bonus = tier(rep).bonus;
  if (bonus) lines.push({ label: `Good name, ${tier(rep).name.toLowerCase()}`, amount: r(fee * bonus) });
  lines.push({ label: `Diesel, ${o.litres.toFixed(1)} L`, amount: -r(o.litres * DIESEL) });
  for (const t of hired) lines.push({ label: `${TOOLS[t].name} hire`, amount: -TOOLS[t].hire });
  if (o.claims) lines.push({ label: 'Damage to property', amount: -r(o.claims) });
  if (o.strikes) lines.push({ label: 'Buried service strikes', amount: -o.strikes * STRIKE_FINE });
  if (o.recoveries) lines.push({ label: 'Recovery truck', amount: -o.recoveries * RECOVERY_FEE });
  let total = lines.reduce((a, l) => a + l.amount, 0);
  const floor = r(fee * 0.3);
  if (total < floor) { lines.push({ label: 'Nora covers the rest', amount: floor - total }); total = floor; }
  return { lines, total };
}
export const TIERS = [
  { at: 0, name: 'Unknown', bonus: 0 }, { at: 80, name: 'Handy', bonus: 0.04 }, { at: 200, name: 'Trusted', bonus: 0.08 },
  { at: 380, name: 'Sought after', bonus: 0.13 }, { at: 620, name: 'First call', bonus: 0.2 },
];
export const tier = (rep: number) => [...TIERS].reverse().find((t) => rep >= t.at)!;
export const nextTier = (rep: number) => TIERS.find((t) => t.at > rep);
export const REP_PER_STAR = 10;

// ---------- garage ----------
export type UpgradeId = 'engine' | 'flow' | 'pressure';
export const UPGRADES: Record<UpgradeId, { name: string; what: string; steps: { value: number; price: number; label: string }[] }> = {
  engine: { name: 'Engine', what: 'Climbs and pushes harder', steps: [{ value: 1.12, price: 700, label: 'New injectors' }, { value: 1.25, price: 1800, label: 'Turbo' }, { value: 1.4, price: 3600, label: 'Full rebuild' }] },
  flow: { name: 'Hydraulic pump', what: 'Arms move faster', steps: [{ value: 1.12, price: 650, label: 'Fresh pump' }, { value: 1.25, price: 1700, label: 'Twin pump' }, { value: 1.4, price: 3400, label: 'Load sensing' }] },
  pressure: { name: 'Relief valve', what: 'Digs harder ground', steps: [{ value: 1.12, price: 900, label: 'New seals' }, { value: 1.25, price: 2600, label: 'High pressure rams' }] },
};
export const BUCKETS: { id: Tuning['rearBucket']; name: string; what: string; price: number }[] = [
  { id: 'standard', name: 'Standard, 0.6 m', what: 'The one she came with', price: 0 },
  { id: 'narrow', name: 'Narrow', what: 'Bites harder, tidy slots', price: 350 },
  { id: 'wide', name: 'Wide', what: 'More per pass in soft ground', price: 900 },
];
export const TYRES: { id: Tuning['tyres']; name: string; what: string; price: number }[] = [
  { id: 'industrial', name: 'Industrial', what: 'A bit of everything', price: 0 },
  { id: 'road', name: 'Road', what: 'Quick and quiet on tarmac', price: 300 },
  { id: 'mud', name: 'Mud', what: 'Deep lugs for wet ground', price: 600 },
];
export const PAINTS: { id: string; name: string; hex: string; price: number }[] = [
  { id: 'biscuit', name: 'Old Biscuit', hex: '#d9a441', price: 0 }, { id: 'signal', name: 'Signal yellow', hex: '#f2b705', price: 120 },
  { id: 'post', name: 'Post box', hex: '#b8302a', price: 120 }, { id: 'ferry', name: 'Ferry blue', hex: '#2f6f9f', price: 120 },
  { id: 'hedge', name: 'Hedge', hex: '#4b7a3a', price: 120 }, { id: 'slate', name: 'Slate', hex: '#4a555c', price: 180 },
  { id: 'chalk', name: 'Chalk', hex: '#e6e2d4', price: 180 }, { id: 'plum', name: 'Plum', hex: '#6d3a5d', price: 180 },
];
export const TOOLS: Record<Tool, { name: string; what: string; price: number; hire: number; end: keyof Kit }> = {
  breaker: { name: 'Breaker', what: 'Cracks rock, concrete and tarmac', price: 1600, hire: 120, end: 'rear' },
  forks: { name: 'Pallet forks', what: 'Lift pallets, bricks, pipes and logs', price: 1100, hire: 80, end: 'front' },
};
/** Where a tool for this job comes from. Nobody is turned away for not owning one. */
export const toolFrom = (s: Save, job: JobDef | null, t: Tool): 'own' | 'lent' | 'hire' | null =>
  s.tools.includes(t) ? 'own' : job?.lend?.includes(t) ? 'lent' : job?.tools?.includes(t) ? 'hire' : null;
export const hiredFor = (s: Save, job: JobDef): Tool[] => (job.tools ?? []).filter((t) => toolFrom(s, job, t) === 'hire');
/** What is on her when the job starts: the player's own choice, except that a tool brought in for the job arrives fitted when it is the first thing that end is needed for. */
export function startKit(s: Save, job: JobDef | null): Kit {
  const kit: Kit = { ...s.kit };
  for (const t of job?.tools ?? []) {
    const end = TOOLS[t].end, first = [...job!.objectives].sort((a, b) => a.stage - b.stage).map((o) => needs(o, job!)[end]).find(Boolean);
    if (first === t && toolFrom(s, job, t) !== 'own') fit(kit, t);
  }
  return kit;
}
export const fit = (kit: Kit, t: Tool | 'rear' | 'front'): Kit => { if (t === 'breaker') kit.rear = t; else if (t === 'forks') kit.front = t; else kit[t] = 'bucket'; return kit; };
/** Tuning sent to the sim. A neglected machine loses power, but never below 82%. */
export function tuningOf(s: Save, kit: Kit = s.kit): Tuning {
  const lvl = (u: UpgradeId) => (s.upgrades[u] ? UPGRADES[u].steps[s.upgrades[u] - 1].value : 1), worn = s.condition >= 60 ? 1 : 0.82 + 0.18 * (s.condition / 60);
  return { enginePower: lvl('engine') * worn, hydFlow: lvl('flow') * worn, hydPressure: lvl('pressure') * worn, rearBucket: s.bucket, tyres: s.tyres, rearTool: kit.rear, frontTool: kit.front };
}
export const repairCost = (s: Save) => Math.round((100 - s.condition) * REPAIR_PER_POINT);
/** Dev's free patch-up, for when there is no money. */
export const PATCH_TO = 60;

// ---------- progress ----------
export const jobsIn = (chapter: number) => JOBS.filter((j) => j.chapter === chapter);
const doneIn = (s: Save, chapter: number) => jobsIn(chapter).filter((j) => s.jobs[j.id]).length;
export type ChapterState = 'open' | 'licence' | 'locked';
/** A chapter opens once this many jobs of the one before are done, so no single job can stop a career, and adding a job never shuts a chapter somebody is already in. */
export const TO_OPEN = 2;
export function chapterState(s: Save, n: number): ChapterState {
  const c = CHAPTERS[n - 1];
  if (n > 1 && (chapterState(s, n - 1) !== 'open' || doneIn(s, n - 1) < TO_OPEN)) return 'locked';
  return c.licence && !s.licences.includes(c.licence.id) ? 'licence' : 'open';
}
export function jobOpen(s: Save, job: JobDef): boolean {
  if (chapterState(s, job.chapter) !== 'open') return false;
  return !!s.jobs[job.id] || jobsIn(job.chapter).indexOf(job) <= doneIn(s, job.chapter) + (doneIn(s, job.chapter) > 0 || job.chapter > 1 ? 1 : 0);
}
export const nextJob = (s: Save): JobDef | undefined => JOBS.find((j) => jobOpen(s, j) && !s.jobs[j.id]);
export const totalStars = (s: Save) => Object.values(s.jobs).reduce((a, j) => a + j.stars, 0);

/** Contracts pay less reputation than the career, but there is no end to them. */
export const CONTRACT_REP = 2;
/** The contract board opens when Wet Ground is done. */
export const boardOpen = (s: Save) => chapterState(s, 3) !== 'locked';

export function applyResult(s: Save, job: JobDef, o: Outcome): { lines: StarLine[]; count: number; pay: Invoice; repGain: number; promoted: string | null; first: boolean } {
  const lines = stars(job, o), count = lines.filter((l) => l.got).length, prev = job.contract ? undefined : s.jobs[job.id], before = tier(s.rep);
  const pay = invoice(job, o, count, !!prev, s.rep, hiredFor(s, job)), repGain = job.contract ? count * CONTRACT_REP : Math.max(0, count - (prev?.stars ?? 0)) * REP_PER_STAR;
  s.cash += pay.total; s.rep += repGain; s.condition = Math.max(0, s.condition - o.damage);
  if (job.contract) { if (s.board.day === job.contract.day) s.board.done[job.contract.index] = count; s.board.signed++; }
  else s.jobs[job.id] = { stars: Math.max(count, prev?.stars ?? 0), best: Math.min(o.seconds, prev?.best ?? Infinity), plays: (prev?.plays ?? 0) + 1 };
  s.seconds += o.seconds;
  const now = tier(s.rep);
  return { lines, count, pay, repGain, promoted: now !== before ? now.name : null, first: !prev };
}
