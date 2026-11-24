import { describe, expect, it, vi } from "vitest";

import {
  createRateLimiter,
  FallbackStore,
  MemoryStore,
  RedisStore,
  type RateLimitStore,
} from "./rate-limit";

const WINDOW = 15 * 60 * 1000;

/** Minimal in-memory stand-in for the four Redis commands the store uses. */
function fakeRedis(clock: () => number) {
  const data = new Map<string, { n: number; expiresAt: number | null }>();
  const live = (k: string) => {
    const v = data.get(k);
    if (v && v.expiresAt !== null && v.expiresAt <= clock()) data.delete(k);
    return data.get(k);
  };
  return {
    data,
    incr: vi.fn(async (k: string) => {
      const v = live(k) ?? { n: 0, expiresAt: null };
      v.n += 1;
      data.set(k, v);
      return v.n;
    }),
    pexpire: vi.fn(async (k: string, ms: number) => {
      const v = live(k);
      if (!v) return 0;
      v.expiresAt = clock() + ms;
      return 1;
    }),
    pttl: vi.fn(async (k: string) => {
      const v = live(k);
      if (!v) return -2;
      return v.expiresAt === null ? -1 : v.expiresAt - clock();
    }),
    del: vi.fn(async (k: string) => (data.delete(k) ? 1 : 0)),
  };
}

describe.each([
  ["memory", (clock: () => number) => new MemoryStore(clock)],
  ["redis", (clock: () => number) => new RedisStore(fakeRedis(clock) as never)],
])("rate limiter (%s store): 5 per 15 minutes", (_name, makeStore) => {
  it("allows 5 attempts, blocks the 6th, and reopens after the window", async () => {
    let t = 1_000_000;
    const limiter = createRateLimiter({
      prefix: "login",
      limit: 5,
      windowMs: WINDOW,
      store: makeStore(() => t),
    });
    for (let i = 1; i <= 5; i++)
      expect((await limiter.consume("a@b.test|1.2.3.4")).allowed, `attempt ${i}`).toBe(true);
    const blocked = await limiter.consume("a@b.test|1.2.3.4");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(14 * 60 * 1000);
    t += WINDOW + 1;
    expect((await limiter.consume("a@b.test|1.2.3.4")).allowed).toBe(true);
  });

  it("keys are per email + IP and case-insensitive", async () => {
    const limiter = createRateLimiter({
      prefix: "login",
      limit: 1,
      windowMs: WINDOW,
      store: makeStore(() => 0),
    });
    expect((await limiter.consume("A@B.test|1.1.1.1")).allowed).toBe(true);
    expect((await limiter.consume("a@b.test|1.1.1.1")).allowed).toBe(false);
    expect((await limiter.consume("a@b.test|2.2.2.2")).allowed).toBe(true);
  });

  it("reset clears the counter (successful login)", async () => {
    const limiter = createRateLimiter({
      prefix: "login",
      limit: 1,
      windowMs: WINDOW,
      store: makeStore(() => 0),
    });
    await limiter.consume("x");
    await limiter.reset("x");
    expect((await limiter.consume("x")).allowed).toBe(true);
  });
});

it("never stores raw emails in Redis keys", async () => {
  const redis = fakeRedis(() => 0);
  const limiter = createRateLimiter({
    prefix: "login",
    limit: 5,
    windowMs: WINDOW,
    store: new RedisStore(redis as never),
  });
  await limiter.consume("priya.shah@example.com|10.0.0.1");
  const [key] = [...redis.data.keys()];
  expect(key).toMatch(/^rl:login:[0-9a-f]{32}$/);
});

it("falls back to memory when Redis errors, without throwing", async () => {
  const broken: RateLimitStore = {
    hit: () => Promise.reject(new Error("ECONNREFUSED")),
    reset: () => Promise.reject(new Error("x")),
  };
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  const limiter = createRateLimiter({
    prefix: "login",
    limit: 2,
    windowMs: WINDOW,
    store: new FallbackStore(broken),
  });
  expect((await limiter.consume("k")).allowed).toBe(true);
  expect((await limiter.consume("k")).allowed).toBe(true);
  expect((await limiter.consume("k")).allowed).toBe(false);
  expect(spy).toHaveBeenCalledTimes(1);
  spy.mockRestore();
});
