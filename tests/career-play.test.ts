/** The tool jobs and some contracts, played to the end on the real physics with a day-one machine. */
import { describe, expect, it } from 'vitest';
import { createBus } from '../src/bus';
import { contractAt, type Frame } from '../src/career/daily';
import { applyResult, startKit } from '../src/career/economy';
import { JOBS } from '../src/career/jobs';
import { freshSave } from '../src/career/save';
import { type JobDef } from '../src/career/types';
import { createSim } from '../src/physics';
import { outfit, ToolCrew } from './career-tools';

async function play(j: JobDef) {
  const bus = createBus(), save = freshSave(), c: any = new (ToolCrew as any)(await createSim(bus), bus, j, Math.max(900, j.par * 3)); outfit(c, save, j); c.play();
  expect(c.run.state, `${j.title}: ${c.log.slice(-4).join('; ')}`).toBe('done'); expect(c.bot.bad).toBeNull();
  const r = applyResult(save, j, c.run.outcome()); expect(r.count, `${j.title} ${c.run.seconds | 0} s`).toBeGreaterThanOrEqual(4); expect(r.pay.total).toBeGreaterThan(0);
}
describe('tool jobs on the real physics', () => {
  it.each(JOBS.filter((j) => j.tools).map((j) => [j.id, j] as const))('%s can be finished inside its time, from an empty purse', async (_, j) => { expect(startKit(freshSave(), j)).not.toEqual({ rear: 'bucket', front: 'bucket' }); await play(j); }, 90000);
});
describe('contracts on the real physics', () => {
  const home: Frame = { turn: 0, flip: false, x: 0, z: 0 };
  it.each([['trench', 7, 3], ['pit', 6, 4], ['pair', 5, 3], ['slab', 5, 4], ['pallets', 1, 5]] as const)('%s %i at level %i', async (trade, i, l) => { await play(contractAt('2027-05-0' + (i + 1), i, l, { trade, ...(trade === 'slab' || trade === 'pallets' ? { frame: home } : {}) })); }, 90000);
});
