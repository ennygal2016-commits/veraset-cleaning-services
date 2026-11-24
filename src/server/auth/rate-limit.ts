/**
 * Fixed-window rate limiter backed by Redis (shared across app instances).
 * If Redis is unreachable it falls back to an in-process window and logs once — limits keep
 * working per instance instead of failing open entirely or locking everyone out.
 * Keys are hashed so emails and IPs never appear in Redis.
 */
import { createHash } from "node:crypto";

import type { Redis } from "ioredis";

export type RateLimitResult = { allowed: boolean; remaining: number; retryAfterMs: number };

export interface RateLimitStore {
  hit(key: string, windowMs: number): Promise<{ count: number; ttlMs: number }>;
  reset(key: string): Promise<void>;
}

export class MemoryStore implements RateLimitStore {
  private windows = new Map<string, { count: number; resetAt: number }>();
  constructor(private now: () => number = Date.now) {}
  async hit(key: string, windowMs: number) {
    const t = this.now();
    const w = this.windows.get(key);
    if (!w || w.resetAt <= t) {
      this.windows.set(key, { count: 1, resetAt: t + windowMs });
      if (this.windows.size > 50_000) this.sweep(t);
      return { count: 1, ttlMs: windowMs };
    }
    w.count += 1;
    return { count: w.count, ttlMs: w.resetAt - t };
  }
  async reset(key: string) {
    this.windows.delete(key);
  }
  private sweep(t: number) {
    for (const [k, w] of this.windows) if (w.resetAt <= t) this.windows.delete(k);
  }
}

type RedisLike = Pick<Redis, "incr" | "pexpire" | "pttl" | "del">;

export class RedisStore implements RateLimitStore {
  constructor(private redis: RedisLike) {}
  async hit(key: string, windowMs: number) {
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.pexpire(key, windowMs);
    let ttlMs = await this.redis.pttl(key);
    if (ttlMs < 0) {
      await this.redis.pexpire(key, windowMs); // key without TTL (crash between INCR and PEXPIRE)
      ttlMs = windowMs;
    }
    return { count, ttlMs };
  }
  async reset(key: string) {
    await this.redis.del(key);
  }
}

/** Uses Redis while it answers; on error switches to memory for 30 s, then retries Redis. */
export class FallbackStore implements RateLimitStore {
  private downUntil = 0;
  private warned = false;
  constructor(
    private primary: RateLimitStore,
    private fallback: RateLimitStore = new MemoryStore(),
    private timeoutMs = 750,
  ) {}
  private async run<T>(fn: (s: RateLimitStore) => Promise<T>): Promise<T> {
    if (Date.now() < this.downUntil) return fn(this.fallback);
    try {
      return await Promise.race([
        fn(this.primary),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("rate-limit store timeout")), this.timeoutMs),
        ),
      ]);
    } catch (err) {
      this.downUntil = Date.now() + 30_000;
      if (!this.warned) {
        console.error(
          "[rate-limit] Redis unavailable, using in-memory limits:",
          (err as Error).message,
        );
        this.warned = true;
      }
      return fn(this.fallback);
    }
  }
  hit(key: string, windowMs: number) {
    return this.run((s) => s.hit(key, windowMs));
  }
  reset(key: string) {
    return this.run((s) => s.reset(key));
  }
}

export function createRateLimiter(opts: {
  prefix: string;
  limit: number;
  windowMs: number;
  store: RateLimitStore;
}) {
  const keyFor = (id: string) =>
    `rl:${opts.prefix}:${createHash("sha256").update(id.toLowerCase()).digest("hex").slice(0, 32)}`;
  return {
    async consume(id: string): Promise<RateLimitResult> {
      const { count, ttlMs } = await opts.store.hit(keyFor(id), opts.windowMs);
      return {
        allowed: count <= opts.limit,
        remaining: Math.max(0, opts.limit - count),
        retryAfterMs: count <= opts.limit ? 0 : ttlMs,
      };
    },
    reset: (id: string) => opts.store.reset(keyFor(id)),
  };
}
