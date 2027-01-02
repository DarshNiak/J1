import './recipes';
import { bakeSound } from '../../audio/recipes';
const scope = self as unknown as { onmessage: (e: MessageEvent<string>) => void; postMessage(m: unknown, t: Transferable[]): void };
scope.onmessage = (e) => { const d = bakeSound(e.data); scope.postMessage({ name: e.data, ...d }, d.ch.map((c) => c.buffer as ArrayBuffer)); };
