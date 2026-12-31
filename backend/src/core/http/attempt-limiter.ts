/** Counts attempts per key inside a sliding window and says how long to wait when there were too many. */
export class AttemptLimiter {
  private readonly attempts = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Seconds until the next attempt is allowed, or 0 when it is allowed now. */
  waitSeconds(key: string, now = Date.now()): number {
    const recent = this.recent(key, now);
    return recent.length < this.max ? 0 : Math.ceil((recent[0] + this.windowMs - now) / 1000);
  }

  add(key: string, now = Date.now()): void {
    if (this.attempts.size > 5000) for (const known of [...this.attempts.keys()]) this.recent(known, now);
    this.attempts.set(key, [...this.recent(key, now), now].slice(-this.max));
  }

  clear(key: string): void {
    this.attempts.delete(key);
  }

  private recent(key: string, now: number): number[] {
    const recent = (this.attempts.get(key) || []).filter((at) => now - at < this.windowMs);
    if (recent.length) this.attempts.set(key, recent);
    else this.attempts.delete(key);
    return recent;
  }
}
