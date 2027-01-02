/** Generated contracts on the real physics with a day-one machine. SEED=n picks the days, N how many per trade, TRADE limits it, LOG=1 prints the story. */
import { expect, it } from 'vitest';
import { createBus } from '../../src/bus';
import { contractAt, TRADES } from '../../src/career/daily';
import { applyResult, startKit, tuningOf } from '../../src/career/economy';
import { freshSave } from '../../src/career/save';
import { createSim } from '../../src/physics';
import { Crew } from '../bot/crew';

const SEED = Number(process.env.SEED ?? 1), N = Number(process.env.N ?? 3), only = process.env.TRADE?.split(',');
// what the board really hands out, sorted by trade: walk days and levels until every trade has N
const want = new Map(TRADES.map((t) => [t as string, [] as ReturnType<typeof contractAt>[]]));
const tradeOf = (j: ReturnType<typeof contractAt>) => { const k = j.objectives.map((o) => o.kind).join(); return j.tools?.includes('breaker') ? 'slab' : j.tools?.includes('forks') ? 'pallets' : k === 'trench' ? 'trench' : k === 'trench,trench' ? 'pair' : k === 'pit' ? 'pit' : k === 'pit,trench' ? 'sump' : k === 'load' ? 'load' : k === 'load,level' ? 'rescue' : k === 'level,heap' ? 'clear' : k === 'level' ? 'grade' : j.site.props.some((p) => p.id === 'l1') ? 'logs' : 'blocks'; };
for (let d = 0; d < 120; d++) { const day = new Date(Date.UTC(2027, 0, 1 + SEED * 131 + d * 5)).toISOString().slice(0, 10), level = 1 + ((d + SEED) % 5), i = (d * 7 + SEED) % 11; const j = contractAt(day, i, level), a = want.get(tradeOf(j))!; if (a.length < N) a.push(j); }
for (const [trade, list] of want) if (!only || only.includes(trade)) for (const job of list) it(`${trade}: ${job.id}`, async () => {
  const bus = createBus(), sim = await createSim(bus), save = freshSave(); sim.setTuning(tuningOf(save, startKit(save, job))); const c = new Crew(sim, bus, job, Math.max(900, job.par * 4)); c.play();
  const o = c.run.outcome(), res = applyResult(save, job, o);
  console.log(`CON ${trade.padEnd(8)} ${job.id.padEnd(16)} L${job.contract!.level} ${job.site.biome.padEnd(8)} ${c.run.state.padEnd(8)} ${c.run.seconds.toFixed(0)}s (par ${job.par}${job.timeLimit ? `, limit ${job.timeLimit}` : ''}) stars ${res.count} pay ${res.pay.total} ${c.run.rows.map((r) => r.read.text).join(' | ')} ${c.run.failReason}${c.bot.bad ? ` BAD ${c.bot.bad}` : ''}`);
  if (process.env.LOG || c.run.state !== 'done') console.log(c.log.map((l) => `    ${job.id} ${l}`).join('\n'));
  expect(c.bot.bad).toBeNull(); expect(c.run.state).toBe('done');
});
