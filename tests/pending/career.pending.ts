/** Can every career job be finished on a stock machine? Real sites, physics and scoring. JOB=id,id limits it; LOG=1 prints the story. */
import { expect, it } from 'vitest';
import { createBus } from '../../src/bus';
import { applyResult, startKit, tuningOf } from '../../src/career/economy';
import { JOBS } from '../../src/career/jobs';
import { freshSave } from '../../src/career/save';
import { createSim } from '../../src/physics';
import { Crew } from '../bot/crew';

const only = process.env.JOB?.split(',');
for (const job of JOBS.filter((j) => !only || only.includes(j.id))) {
  it(`${job.id} can be finished`, async () => {
    const bus = createBus(), sim = await createSim(bus), save = freshSave();
    sim.setTuning(tuningOf(save, startKit(save, job))); // day-one machine, nothing bought; tools lent or hired as the game does
    const c = new Crew(sim, bus, job, Math.max(900, job.par * 4));
    c.play();
    const o = c.run.outcome(), res = applyResult(save, job, o);
    console.log(`JOB ${job.id.padEnd(10)} ${c.run.state.padEnd(10)} ${c.run.seconds.toFixed(0)}s (par ${job.par}${job.timeLimit ? `, limit ${job.timeLimit}` : ''}) progress ${(c.run.progress * 100).toFixed(0)}% stars ${res.count} damage ${o.damage.toFixed(1)} claims ${o.claims.toFixed(0)} strikes ${o.strikes} rollovers ${o.rollovers} accuracy ${o.accuracy?.toFixed(2)} fuel ${o.litres.toFixed(1)} ${c.run.failReason}${c.bot.bad ? ` BAD ${c.bot.bad}` : ''}`);
    if (process.env.LOG || c.run.state !== 'done') console.log(c.log.map((l) => `    ${job.id} ${l}`).join('\n'));
    expect(c.bot.bad).toBeNull();
    expect(c.run.state).toBe('done');
  });
}
