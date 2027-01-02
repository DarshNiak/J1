import type { Bus, GameEvents } from './contracts';
export function createBus(): Bus {
  const m = new Map<string, Set<(e: never) => void>>();
  return {
    on(t, fn) { let s = m.get(t); if (!s) m.set(t, (s = new Set())); s.add(fn as never); return () => s!.delete(fn as never); },
    emit<K extends keyof GameEvents>(t: K, e: GameEvents[K]) { m.get(t)?.forEach((f) => (f as (e: GameEvents[K]) => void)(e)); },
  };
}
