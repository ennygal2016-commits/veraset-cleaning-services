/** The app's configured rate limiters (one shared store per process). */
import { Redis } from "ioredis";

import { env } from "@/env";

import { createRateLimiter, FallbackStore, MemoryStore, RedisStore } from "./rate-limit";

const globalForLimits = globalThis as unknown as {
  rateLimitStore?: FallbackStore | MemoryStore;
};

export function sharedRateLimitStore() {
  if (globalForLimits.rateLimitStore) return globalForLimits.rateLimitStore;
  const url = env.REDIS_URL;
  if (!url) {
    // No Redis on this host: limits are kept per instance. Set REDIS_URL to share them.
    globalForLimits.rateLimitStore = new MemoryStore();
    return globalForLimits.rateLimitStore;
  }
  const redis = new Redis(url, {
    lazyConnect: true,
    enableOfflineQueue: false, // fail fast instead of queueing while disconnected
    maxRetriesPerRequest: 0,
    connectTimeout: 1000,
    retryStrategy: (times: number) => Math.min(times * 1000, 30_000),
  });
  redis.on("error", () => {}); // surfaced through FallbackStore's single log line
  globalForLimits.rateLimitStore = new FallbackStore(new RedisStore(redis));
  return globalForLimits.rateLimitStore;
}

const MIN = 60 * 1000;

/** PRD/brief: 5 login attempts per 15 minutes per email + IP. */
export const loginLimiter = () =>
  createRateLimiter({
    prefix: "login",
    limit: 5,
    windowMs: 15 * MIN,
    store: sharedRateLimitStore(),
  });
/** Second-factor guesses per user (a 6-digit code must not be brute-forceable). */
export const mfaLimiter = () =>
  createRateLimiter({ prefix: "mfa", limit: 5, windowMs: 15 * MIN, store: sharedRateLimitStore() });
/** Magic-link and password-reset emails per email + IP. */
export const emailLimiter = () =>
  createRateLimiter({
    prefix: "email",
    limit: 3,
    windowMs: 15 * MIN,
    store: sharedRateLimitStore(),
  });

export const minutesUntil = (ms: number) => Math.max(1, Math.ceil(ms / MIN));
