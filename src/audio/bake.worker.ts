import { B } from './recipes';
const scope = self as unknown as { onmessage: (e: MessageEvent<string>) => void; postMessage(m: unknown, t: Transferable[]): void };
scope.onmessage = (e) => { const d = B[e.data](), ch = Array.isArray(d) ? d : [d]; scope.postMessage({ name: e.data, ch }, ch.map((c) => c.buffer as ArrayBuffer)); };
