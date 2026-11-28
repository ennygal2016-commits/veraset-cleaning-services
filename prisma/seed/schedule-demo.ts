/**
 * Dispatch demo (runs last): map coordinates for every property (near its city, deterministic),
 * two unassigned visits on the demo day for the queue, a cleaner with approved time off that day (to see the
 * conflict warning), and the open-shift setting. Also logs a creation event for seeded jobs so the
 * job timeline isn't empty.
 */
import type { PrismaClient } from "@prisma/client";

import { formatInTimeZone } from "date-fns-tz";

import { dayOfWeek, shiftDay, torontoAt, torontoToday, TZ } from "./util";

/** Stable pseudo-random offset in [-1, 1] from a uuid. */
const jitter = (id: string, salt: number) => {
  let h = salt;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % 2000) / 1000 - 1;
};

export async function seedScheduleDemo(db: PrismaClient) {
  const props = await db.property.findMany({
    where: { latitude: null },
    select: { id: true, cityRef: { select: { latitude: true, longitude: true } } },
  });
  for (const p of props) {
    if (p.cityRef?.latitude == null || p.cityRef.longitude == null) continue;
    await db.property.update({
      where: { id: p.id },
      data: {
        latitude: p.cityRef.latitude + jitter(p.id, 7) * 0.035,
        longitude: p.cityRef.longitude + jitter(p.id, 13) * 0.05,
      },
    });
  }

  // Demo day: today until 9 am, else the next open day, so the 10:00/13:00 queue visits are still
  // upcoming (the staff app asks to acknowledge only visits from 3 h ago onwards).
  const now = new Date();
  let today = torontoToday(now);
  if (Number(formatInTimeZone(now, TZ, "H")) >= 9) {
    today = shiftDay(today, 1);
    if (dayOfWeek(today) === 0) today = shiftDay(today, 1); // closed Sundays
  }
  const dayStart = torontoAt(today, 0);
  const dayEnd = torontoAt(today, 24 * 60);

  // A cleaner with nothing booked today gets approved time off — drag a job onto them to see the warning.
  const busy = new Set(
    (
      await db.assignment.findMany({
        where: { job: { windowStart: { gte: dayStart, lt: dayEnd } } },
        select: { staffId: true },
      })
    ).map((a) => a.staffId),
  );
  const cleaners = await db.staff.findMany({
    where: { status: "ACTIVE", deletedAt: null },
    orderBy: { firstName: "asc" },
    select: { id: true },
  });
  const off = cleaners.find((s) => !busy.has(s.id));
  if (off)
    await db.timeOffRequest.create({
      data: {
        staffId: off.id,
        startsAt: torontoAt(today, 7 * 60),
        endsAt: torontoAt(today, 19 * 60),
        reason: "Medical appointment",
        status: "APPROVED",
        reviewedAt: new Date(),
      },
    });

  // Two confirmed, unassigned visits today for the queue.
  const service = await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" } });
  const homes = await db.property.findMany({
    where: {
      deletedAt: null,
      zoneId: { not: null },
      client: { status: "ACTIVE", type: "RESIDENTIAL", deletedAt: null },
    },
    take: 2,
    orderBy: { createdAt: "desc" },
    select: { id: true, clientId: true, bedrooms: true, bathrooms: true },
  });
  for (const [i, h] of homes.entries()) {
    const start = torontoAt(today, (i ? 13 : 10) * 60);
    const job = await db.job.create({
      data: {
        clientId: h.clientId,
        propertyId: h.id,
        serviceId: service.id,
        status: "CONFIRMED",
        confirmedAt: new Date(),
        serviceDate: new Date(`${today}T00:00:00Z`),
        windowStart: start,
        windowEnd: new Date(start.getTime() + 7_200_000),
        estimatedMinutes: 150,
        teamSize: 1,
        bedrooms: h.bedrooms,
        bathrooms: h.bathrooms,
        subtotalCents: 16000,
        taxCents: 2080,
        totalCents: 18080,
        pricingSnapshot: { source: "seed" },
        instructions: i ? "Please focus on the kitchen." : null,
      },
    });
    await db.jobStatusEvent.create({
      data: { jobId: job.id, toStatus: "CONFIRMED", actorType: "system", reason: "Seeded" },
    });
  }

  await db.setting.upsert({
    where: { key: "scheduling" },
    create: {
      key: "scheduling",
      value: { openShiftApproval: false },
      description: "Dispatch: open shifts need office approval when true",
    },
    update: {},
  });

  // Seeded crews predate dispatch drafts: treat them as published (staff only see published work).
  await db.$executeRaw`UPDATE "Assignment" SET "publishedAt" = "createdAt" WHERE draft IS NULL AND "publishedAt" IS NULL`;

  // Creation events for seeded jobs so each job's timeline starts somewhere.
  await db.$executeRaw`INSERT INTO "JobStatusEvent" (id, "jobId", "fromStatus", "toStatus", "actorType", reason, at)
    SELECT gen_random_uuid(), j.id, NULL, j.status, 'system', 'Seeded', j."createdAt" FROM "Job" j
    WHERE NOT EXISTS (SELECT 1 FROM "JobStatusEvent" e WHERE e."jobId" = j.id)`;
}
