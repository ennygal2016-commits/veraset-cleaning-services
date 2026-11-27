import { NextResponse } from "next/server";

import { db } from "@/server/db";
import { getRedis, redisConfigured } from "@/server/redis";
import { getHealthReport } from "@/server/services/health";

export const dynamic = "force-dynamic";

/** GET /api/health — liveness of the database and Redis. 200 when all ok, 503 otherwise. */
export async function GET() {
  const report = await getHealthReport({
    // A non-UTF8 database rejects names/notes with characters outside its code page (seen with a WIN1252 dev cluster).
    db: async () => {
      const [row] = await db.$queryRaw<{ server_encoding: string }[]>`SHOW server_encoding`;
      if (row?.server_encoding !== "UTF8")
        throw new Error(`Database encoding is ${row?.server_encoding}; it must be UTF8`);
    },
    redis: async () => {
      if (!redisConfigured) return; // optional: not configured on this host
      const redis = getRedis();
      if (redis.status === "wait" || redis.status === "end") await redis.connect();
      const pong = await redis.ping();
      if (pong !== "PONG") throw new Error(`Unexpected reply: ${pong}`);
    },
  });

  // Don't leak connection details in production.
  if (process.env.NODE_ENV === "production") {
    for (const check of Object.values(report.checks)) delete check.error;
  }

  return NextResponse.json(report, {
    status: report.status === "ok" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
