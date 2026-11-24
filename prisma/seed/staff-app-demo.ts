/**
 * Staff app demo (Phase 13): two visits today for Maria Santos (team lead, Team A) with Ana
 * Popescu, published and SCHEDULED, on homes with map coordinates — one with lockbox/alarm codes
 * and focus areas — so the checklist (photo-required tasks), check-in geofence, access-code
 * reveal and offline sync can be tried. Plus office announcements and a chat thread.
 * Sign in as maria.santos@brightnest.test (or ana.popescu@…) with the seed password.
 */
import type { PrismaClient } from "@prisma/client";

import { encrypt } from "../../src/server/crypto";
import { torontoAt, torontoToday } from "./util";

export async function seedStaffAppDemo(
  db: PrismaClient,
  { officeUserId }: { officeUserId: string },
) {
  const [maria, ana] = await Promise.all([
    db.staff.findFirstOrThrow({
      where: { firstName: "Maria", lastName: "Santos" },
      select: { id: true },
    }),
    db.staff.findFirstOrThrow({
      where: { firstName: "Ana", lastName: "Popescu" },
      select: { id: true },
    }),
  ]);
  const service = await db.service.findFirstOrThrow({
    where: { slug: "regular-cleaning" },
    select: { id: true },
  });
  const homes = await db.property.findMany({
    where: {
      deletedAt: null,
      latitude: { not: null },
      client: { status: "ACTIVE", type: "RESIDENTIAL", deletedAt: null },
    },
    orderBy: { createdAt: "asc" },
    skip: 3,
    take: 2,
    select: { id: true, clientId: true, bedrooms: true, bathrooms: true },
  });
  const today = torontoToday();
  const now = new Date();

  for (const [i, h] of homes.entries()) {
    if (i === 0) {
      await db.property.update({
        where: { id: h.id },
        data: {
          entryMethod: "LOCKBOX",
          accessCodeEnc: encrypt("4712", "Property.accessCode"),
          alarmCodeEnc: encrypt("0303*", "Property.alarmCode"),
          accessNotesEnc: encrypt(
            "Lockbox on the railing by the side door.",
            "Property.accessNotes",
          ),
          hasPets: true,
          petNotes: "Friendly cat (Miso) — keep the basement door closed.",
          parkingNotes: "Street parking on the east side; permit not needed before 6 pm.",
          roomPreferences: {
            Kitchen: "Inside of the microwave and the stovetop grates",
            Bathrooms: "Glass shower door — squeegee, no abrasive pads",
          },
        },
      });
    }
    // Phase 14 demo: the 09:00 client is on auto-pay, so checking out invoices it and (with Stripe test
    // keys and a saved card) charges it; without keys they're emailed a pay link instead.
    if (!i)
      await db.client.update({
        where: { id: h.clientId },
        data: { autoPay: true, consolidatedBilling: false },
      });
    const start = torontoAt(today, i ? 13 * 60 + 30 : 9 * 60);
    const job = await db.job.create({
      data: {
        clientId: h.clientId,
        propertyId: h.id,
        serviceId: service.id,
        status: "SCHEDULED",
        confirmedAt: now,
        serviceDate: new Date(`${today}T00:00:00Z`),
        windowStart: start,
        windowEnd: new Date(start.getTime() + 7_200_000),
        estimatedMinutes: 180,
        teamSize: 2,
        bedrooms: h.bedrooms,
        bathrooms: h.bathrooms,
        subtotalCents: 21000,
        taxCents: 2730,
        totalCents: 23730,
        pricingSnapshot: { source: "seed" },
        instructions: i
          ? null
          : "Please strip and remake the guest bed — fresh sheets are on the dryer.",
        internalNotes: i ? "New client — first visit. Take extra care with before photos." : null,
        assignments: {
          create: [
            { staffId: maria.id, role: "LEAD", publishedAt: now, acknowledgedAt: now },
            { staffId: ana.id, role: "CLEANER", publishedAt: now, acknowledgedAt: now },
          ],
        },
      },
    });
    await db.jobStatusEvent.create({
      data: {
        jobId: job.id,
        toStatus: "SCHEDULED",
        actorType: "system",
        reason: "Seeded (staff app demo)",
      },
    });
  }

  // Phase 16: Ana asked for supplies this morning (waiting for the office).
  const wanted = await db.inventoryItem.findMany({
    where: { sku: { in: ["CHM-002", "CLO-002"] } },
    select: { id: true, sku: true },
  });
  if (wanted.length)
    await db.supplyRequest.create({
      data: {
        staffId: ana.id,
        note: "Running low on glass cleaner for this week.",
        createdAt: new Date(now.getTime() - 2 * 3_600_000),
        lines: {
          create: wanted.map((w) => ({ itemId: w.id, quantity: w.sku === "CHM-002" ? 2 : 1 })),
        },
      },
    });

  const day = 86_400_000;
  await db.announcement.createMany({
    data: [
      {
        title: "Supply pickup moved to Thursday",
        body: "This week the supply room opens Thursday 7–9 am instead of Monday. Grab microfibre cloths and the new glass cleaner.",
        pinned: true,
        publishedAt: new Date(now.getTime() - day),
        expiresAt: new Date(now.getTime() + 6 * day),
        createdById: officeUserId,
      },
      {
        title: "Winter driving reminder",
        body: "Leave 10 extra minutes between visits when it snows and tap “I’m on my way” so clients get an accurate ETA.",
        publishedAt: new Date(now.getTime() - 3 * day),
        createdById: officeUserId,
      },
      {
        title: "Team leads: inspection targets",
        body: "Aim for one inspection per team per day this month. Use the Inspect button on My team.",
        audience: "TEAM_LEADS",
        publishedAt: new Date(now.getTime() - 2 * day),
        createdById: officeUserId,
      },
    ],
  });
  await db.staffMessage.createMany({
    data: [
      {
        staffId: maria.id,
        fromOffice: true,
        authorUserId: officeUserId,
        body: "Hi Maria — Ana is with you all day today. The afternoon client is new, please introduce yourselves.",
        createdAt: new Date(now.getTime() - 5 * 3_600_000),
        readAt: new Date(now.getTime() - 4 * 3_600_000),
      },
      {
        staffId: maria.id,
        fromOffice: false,
        body: "Got it, thanks! Do they have a vacuum or should we bring ours?",
        createdAt: new Date(now.getTime() - 4 * 3_600_000),
        readAt: new Date(now.getTime() - 3 * 3_600_000),
      },
      {
        staffId: maria.id,
        fromOffice: true,
        authorUserId: officeUserId,
        body: "Bring yours — their notes say the vacuum is broken.",
        createdAt: new Date(now.getTime() - 3 * 3_600_000),
      },
    ],
  });
}
