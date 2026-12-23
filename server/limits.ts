/** Counts how often something happens for each key, such as a username or an address, and says when it's too much. */
export class Limiter {
  private counts = new Map<string, { count: number; until: number }>();

  constructor(
    private max: number,
    private minutes: number,
  ) {}

  full(key: string): boolean {
    const c = this.counts.get(key);
    return !!c && c.count >= this.max && c.until > Date.now();
  }

  add(key: string) {
    const now = Date.now();
    for (const [k, c] of this.counts) if (c.until <= now) this.counts.delete(k);
    const c = this.counts.get(key);
    if (c) c.count++;
    else this.counts.set(key, { count: 1, until: now + this.minutes * 60_000 });
  }

  clear(key: string) {
    this.counts.delete(key);
  }
}
