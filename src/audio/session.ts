/** Keeps one AudioContext alive through autoplay rules, hidden tabs and phone calls. Used by both games. */
/** Phones get bigger audio blocks (fewer wake-ups) and, off iOS, a 32 kHz graph: the samples hold nothing above 16 kHz, and it saves a third of the work. */
function contextOptions(): AudioContextOptions {
  const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches, apple = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return { latencyHint: touch ? 'balanced' : 'interactive', ...(touch && !apple ? { sampleRate: 32000 } : {}) };
}
export class Session {
  ctx: AudioContext | null = null;
  private stuckAt = 0; private stuckSince = 0;
  private hide = () => { if (document.hidden) this.ctx?.suspend().catch(() => {}); else this.wake(); };
  private wake = () => {
    const c = this.ctx; if (!c || c.state === 'running' || c.state === 'closed') return;
    c.resume().catch(() => { /* needs a gesture: the next tap calls unlock again */ }); // also covers iOS 'interrupted'
  };
  /** build makes the graph for a fresh context; lost says the last one is gone */
  constructor(private build: (c: AudioContext) => void, private lost: () => void) {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.hide); addEventListener('pageshow', this.wake); addEventListener('focus', this.wake);
  }
  get running(): boolean { return this.ctx?.state === 'running'; }
  /** Call from a tap. */
  unlock(): void {
    const c = this.ctx;
    if (c && c.state === 'running') { // after a call iOS can report 'running' with a frozen clock: start again
      const now = performance.now();
      if (c.currentTime !== this.stuckAt) { this.stuckAt = c.currentTime; this.stuckSince = now; return; }
      if (now - this.stuckSince < 1500) return;
      this.ctx = null; c.close().catch(() => {});
    }
    if (!this.ctx || this.ctx.state === 'closed') {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      try { this.ctx = new Ctx(contextOptions()); this.build(this.ctx); } catch (e) { console.warn('audio unavailable', e); this.ctx = null; this.lost(); return; }
      const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, 22050); s.connect(this.ctx.destination); s.start(); // the gesture-time sound older iOS wants
    }
    this.wake();
  }
  dispose(): void {
    document.removeEventListener('visibilitychange', this.hide); removeEventListener('pageshow', this.wake); removeEventListener('focus', this.wake);
    this.ctx?.close().catch(() => {}); this.ctx = null;
  }
}
