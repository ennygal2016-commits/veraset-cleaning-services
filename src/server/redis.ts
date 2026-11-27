import { Redis, type RedisOptions } from "ioredis";

import { env } from "@/env";

/**
 * Options shared by the app and the BullMQ worker.
 * maxRetriesPerRequest must be null for BullMQ blocking connections.
 */
export const redisOptions: RedisOptions = {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
};

/** False on hosts without Redis (e.g. a Vercel preview): queues are skipped, limits stay in memory. */
export const redisConfigured = Boolean(env.REDIS_URL);

export function createRedis(overrides: RedisOptions = {}): Redis {
  return new Redis(env.REDIS_URL ?? "redis://localhost:6379", { ...redisOptions, ...overrides });
}

// App-side singleton (not for BullMQ workers, which need their own connections).
const globalForRedis = globalThis as unknown as { redis?: Redis };

export function getRedis(): Redis {
  if (!globalForRedis.redis) {
    globalForRedis.redis = createRedis({
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
    });
    // Connection errors surface through callers (e.g. /api/health), not as unhandled-event spam.
    globalForRedis.redis.on("error", () => {});
  }
  return globalForRedis.redis;
}
