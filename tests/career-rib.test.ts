/** The Hard Rib must not depend on luck: shifted starts, the tester's bot, real physics. */
import { describe, expect, it } from 'vitest';
import { createBus } from '../src/bus';
import { startKit, tuningOf } from '../src/career/economy';
import { JOBS } from '../src/career/jobs';
import { freshSave } from '../src/career/save';
import { createSim } from '../src/physics';
import { Crew } from './bot/crew';

describe('The Hard Rib', () => {
  it.each([[-0.35, 0.4, 0.08], [0.3, -0.45, -0.09], [0.38, 0.3, 0.05], [-0.2, -0.3, -0.06]])('is finished in time from %f, %f, turned %f', async (x, z, yaw) => {
    const j = structuredClone(JOBS.find((q) => q.id === 'rib')!), bus = createBus(), sim = await createSim(bus); let over = 0; bus.on('rollover', () => over++);
    j.site.spawn = { x, z, yaw }; sim.setTuning(tuningOf(freshSave(), startKit(freshSave(), j))); const c = new Crew(sim, bus, j, j.par * 1.5); c.play();
    expect(c.run.state, c.log.slice(-4).join('; ')).toBe('done'); expect(over).toBe(0);
  }, 60000);
});
