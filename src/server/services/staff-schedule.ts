/** Staff app reads: my published visits (drafts and pending times are never shown to staff). */
import "server-only";

import { db } from "@/server/db";

export async function myVisits(userId: string, from: Date, to: Date) {
  const staff = await db.staff.findUnique({ where: { userId }, select: { id: true } });
  if (!staff) return [];
  const rows = await db.assignment.findMany({
    where: {
      staffId: staff.id,
      publishedAt: { not: null },
      job: { windowStart: { gte: from, lt: to }, status: { notIn: ["CANCELLED", "NO_ACCESS"] } },
    },
    orderBy: { job: { windowStart: "asc" } },
    select: {
      id: true,
      acknowledgedAt: true,
      role: true,
      job: {
        select: {
          id: true,
          number: true,
          status: true,
          windowStart: true,
          windowEnd: true,
          estimatedMinutes: true,
          instructions: true,
          service: { select: { name: true } },
          client: { select: { displayName: true } },
          property: { select: { line1: true, city: true, hasPets: true } },
        },
      },
    },
  });
  return rows;
}
