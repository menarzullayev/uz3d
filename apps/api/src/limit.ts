// Fixed window counters in memory. One API process; a shared store comes with more of them.
export class Limit {
  private readonly counts = new Map<string, number>();
  /** The window starts with the first call after the last one ran out. */
  private since = Number.NEGATIVE_INFINITY;
  constructor(
    private readonly most: number,
    private readonly ms: number,
  ) {}
  /** True when this call is still within the limit. */
  take(key: string, now = Date.now()): boolean {
    if (now - this.since >= this.ms) {
      this.since = now;
      this.counts.clear();
    }
    const n = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, n);
    return n <= this.most;
  }
}
