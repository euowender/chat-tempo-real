export class TokenBucket {
  private tokens: number;
  private lastRefill: number;
  constructor(
    private capacity: number,
    private refillPerMs: number,
    now: () => number = () => Date.now(),
  ) {
    this.tokens = capacity;
    this.lastRefill = now();
    this.nowFn = now;
  }
  private nowFn: () => number;

  tryConsume(cost = 1): boolean {
    const now = this.nowFn();
    const elapsed = now - this.lastRefill;
    if (elapsed > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerMs);
      this.lastRefill = now;
    }
    if (this.tokens >= cost) {
      this.tokens -= cost;
      return true;
    }
    return false;
  }
  get available(): number { return this.tokens; }
}

export class RateLimiter {
  private buckets = new Map<number, TokenBucket>();
  constructor(
    private capacity = 5,
    private refillPerMinute = 20,
    private now: () => number = () => Date.now(),
  ) {}
  tryConsume(userId: number): boolean {
    let bucket = this.buckets.get(userId);
    if (!bucket) {
      bucket = new TokenBucket(this.capacity, this.refillPerMinute / 60000, this.now);
      this.buckets.set(userId, bucket);
    }
    return bucket.tryConsume(1);
  }
}
