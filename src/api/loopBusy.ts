/**
 * v0.62.0 — "server busy": how long the server's single JavaScript thread was blocked (event-loop delay). A slow screen that
 * waited neither for data nor for Apps Script was waiting for the thread (other work running). Shown on the [Perf] slow line
 * and in the hourly line. Samples every 200 ms; keeps the last 10 minutes. Names and times only.
 */
export class LoopBusy {
  private samples: { at: number; lag: number }[] = [];
  private timer: NodeJS.Timeout | null = null;
  private hourMax = 0; private hourOver1s = 0;
  constructor(private everyMs = 200, private now: () => number = Date.now) {}
  start(): void {
    if (this.timer) return;
    let expected = this.now() + this.everyMs;
    this.timer = setInterval(() => { const t = this.now(); this.add(t, Math.max(0, t - expected)); expected = t + this.everyMs; }, this.everyMs);
    this.timer.unref?.();
  }
  /** One sample (tests call it directly). */
  add(at: number, lag: number): void {
    this.samples.push({ at, lag });
    if (lag > this.hourMax) this.hourMax = lag; if (lag >= 1000) this.hourOver1s++;
    const cut = at - 600_000; while (this.samples.length && this.samples[0].at < cut) this.samples.shift();
  }
  /** The longest block in the last `windowMs` (the slow request's own time). */
  maxMs(windowMs = 60_000): number {
    const cut = this.now() - windowMs - 1000; let m = 0;
    for (let i = this.samples.length - 1; i >= 0 && this.samples[i].at >= cut; i--) if (this.samples[i].lag > m) m = this.samples[i].lag;
    return m;
  }
  /** For the hourly [Perf] line; resets the hour. */
  takeStats(): string {
    const s = 'server busy: longest block ' + (this.hourMax / 1000).toFixed(1) + ' s, blocks over 1 s: ' + this.hourOver1s;
    this.hourMax = 0; this.hourOver1s = 0; return s;
  }
}
