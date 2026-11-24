import type { NextRequest } from "next/server";

import { buildIcs } from "@/lib/ics";
import { site } from "@/lib/site";
import { db } from "@/server/db";
import { formatWindow } from "@/server/services/pricing-time";
import { z } from "zod";

import { requestContext } from "@/server/auth/request-context";
import { bookingLookupLimiter } from "@/server/services/public-form-limits";

const icsQuery = z.object({ job: z.uuid(), k: z.string().min(8).max(100) });

export const dynamic = "force-dynamic";

/** "Add to calendar" download for a just-booked visit (booking key required). */
export async function GET(req: NextRequest) {
  const q = icsQuery.safeParse({
    job: req.nextUrl.searchParams.get("job"),
    k: req.nextUrl.searchParams.get("k"),
  });
  if (!q.success) return new Response("Not found", { status: 404 });
  const { ip } = await requestContext();
  if (!(await bookingLookupLimiter().consume(`ics|${ip}`)).allowed)
    return new Response("Too many requests", { status: 429 });
  const { job: jobId, k: key } = q.data;
  const job = await db.job.findFirst({
    where: {
      id: jobId,
      bookingKey: key,
      deletedAt: null,
      status: { notIn: ["CANCELLED", "REQUESTED"] },
    },
    include: {
      service: { select: { name: true } },
      property: { select: { line1: true, city: true, postalCode: true } },
      plan: { select: { rrule: true } },
    },
  });
  if (!job) return new Response("Not found", { status: 404 });
  const ics = buildIcs({
    uid: `${job.id}@brightnest`,
    start: job.windowStart,
    end: new Date(job.windowStart.getTime() + Math.max(job.estimatedMinutes, 120) * 60_000),
    summary: `${site.name}: ${job.service.name}`,
    description: `Arrival window ${formatWindow(job.windowStart, job.windowEnd)}. Booking J-${job.number}.`,
    location: `${job.property.line1}, ${job.property.city}, ON ${job.property.postalCode}`,
    rrule: job.plan?.rrule,
  });
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="brightnest-J-${job.number}.ics"`,
      "Cache-Control": "private, no-store",
    },
  });
}
