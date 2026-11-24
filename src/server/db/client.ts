import { PrismaClient } from "@prisma/client";

import { env } from "@/env";

/**
 * Prisma client singleton without the "server-only" marker, so Node-runtime middleware and the
 * worker can import it. App code should import from "@/server/db" (which adds the marker).
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({ log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"] });

if (env.NODE_ENV !== "production") globalForPrisma.prisma = db;
