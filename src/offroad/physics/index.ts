import type { Bus } from '../../contracts';
import type { OffBus, OffSim } from '../contracts';
export function createOffSim(bus: Bus, off: OffBus): Promise<OffSim> {
  throw new Error('off-road physics: not built yet');
}
