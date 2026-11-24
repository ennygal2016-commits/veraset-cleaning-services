/** Ratings, review placeholders, inspections, 6 support tickets (incl. a re-clean and a damage incident). */
import type { PrismaClient } from "@prisma/client";

import type { SeedJob } from "./jobs";
import { chance, int, pick, shiftDay, torontoToday } from "./util";

const REVIEW_TEXT = [
  "[Sample review] Booking took two minutes and the team followed every note I left about the kitchen.",
  "[Sample review] The move-out clean got our full deposit back. The photo report made the handover easy.",
  "[Sample review] Our office has been cleaned after hours for months without us having to think about it.",
  "[Sample review] Same two cleaners every visit, and they remember how we like things.",
  "[Sample review] Rescheduling from the portal was painless.",
  "[Sample review] Spotless bathrooms. The re-clean guarantee gave me peace of mind.",
];

export async function seedSupport(
  db: PrismaClient,
  jobs: SeedJob[],
  ctx: {
    officeUserId: string;
    services: Record<string, string>;
    checklists: { regular: { id: string } };
  },
) {
  const today = torontoToday();
  const done = jobs.filter(
    (j) => ["COMPLETED", "INVOICED", "PAID"].includes(j.status) && j.completedAt,
  );

  // ─── Ratings (≈60% of completed jobs); two low ratings drive tickets ─────────
  const lowRated: SeedJob[] = [];
  // Exactly two low ratings on jobs at least 3 days old (they drive the automatic tickets).
  const lowIds = new Set(
    done
      .filter((j) => j.serviceDate < shiftDay(today, -3))
      .slice(2, 4)
      .map((j) => j.id),
  );
  let reviewIdx = 0;
  for (const job of done) {
    if (!lowIds.has(job.id) && !chance(0.6)) continue;
    const rating = lowIds.has(job.id) ? 3 : chance(0.8) ? 5 : 4;
    if (rating === 3) lowRated.push(job);
    await db.job.update({
      where: { id: job.id },
      data: {
        rating,
        ratingComment:
          rating === 3
            ? "Bathroom mirror still streaky and the hallway was missed."
            : rating === 5
              ? pick(["Perfect as always", "Amazing job, thank you!", null])
              : null,
        ratedAt: new Date(job.completedAt!.getTime() + 2 * 3_600_000),
      },
    });
    if (rating === 5 && reviewIdx < REVIEW_TEXT.length && chance(0.4)) {
      const client = await db.client.findUniqueOrThrow({
        where: { id: job.clientId },
        include: { properties: { take: 1 } },
      });
      await db.review.create({
        data: {
          source: "INTERNAL",
          status: "PUBLISHED",
          isSample: true,
          rating: 5,
          body: REVIEW_TEXT[reviewIdx++]!,
          authorName: "[Client name]",
          authorLocation: client.properties[0]?.city,
          jobId: job.id,
          clientId: job.clientId,
          serviceId: ctx.services[job.service],
          cityId: client.properties[0]?.cityId,
          reviewedAt: job.completedAt!,
          publishedAt: job.completedAt!,
        },
      });
    }
  }
  // A Google review placeholder
  await db.review.create({
    data: {
      source: "GOOGLE",
      status: "PUBLISHED",
      isSample: true,
      rating: 5,
      body: "[Sample review] Friendly, punctual, thorough. Would recommend.",
      authorName: "[Google reviewer]",
      externalId: "google-sample-1",
      reviewedAt: new Date(),
      publishedAt: new Date(),
    },
  });

  // ─── Supervisor inspections on four past jobs ────────────────────────────────
  for (const job of done.filter((j) => j.leadStaffId).slice(0, 4)) {
    const score = int(82, 98);
    await db.inspection.create({
      data: {
        jobId: job.id,
        inspectorId: job.leadStaffId!,
        score,
        results: [
          { room: "Kitchen", label: "Counters and sink", pass: true },
          { room: "Bathrooms", label: "Mirrors streak-free", pass: score > 88 },
          { room: "Throughout", label: "Floors edge to edge", pass: true },
        ],
        notes: score > 90 ? "Great work" : "Coach on mirrors",
        inspectedAt: job.completedAt!,
      },
    });
  }

  // ─── Tickets ─────────────────────────────────────────────────────────────────
  const ticket = (data: Parameters<typeof db.ticket.create>[0]["data"]) =>
    db.ticket.create({ data });
  const hours = (h: number) => new Date(Date.now() + h * 3_600_000);

  // 1–2: low ratings → automatic tickets; the first gets a linked, non-billable re-clean job
  for (const [i, job] of lowRated.entries()) {
    const t = await ticket({
      type: i === 0 ? "RECLEAN" : "COMPLAINT",
      priority: "HIGH",
      status: i === 0 ? "RESOLVED" : "IN_PROGRESS",
      channel: "RATING",
      subject: `Rated 3/5 — J-${job.number}`,
      clientId: job.clientId,
      propertyId: job.propertyId,
      jobId: job.id,
      staffId: job.leadStaffId,
      assigneeId: ctx.officeUserId,
      slaDueAt: hours(i === 0 ? -48 : 6),
      firstResponseAt: hours(-20),
      resolvedAt: i === 0 ? hours(-2) : null,
      messages: {
        create: [
          { authorType: "SYSTEM", body: "Opened automatically: rating of 3 or below." },
          {
            authorType: "CLIENT",
            body: "Bathroom mirror still streaky and the hallway was missed.",
          },
          {
            authorType: "OFFICE",
            authorId: ctx.officeUserId,
            body: "Sorry about that — we'll send the team back within 24 hours at no charge.",
          },
          {
            authorType: "OFFICE",
            authorId: ctx.officeUserId,
            body: "Coach team on mirror technique.",
            isInternal: true,
          },
        ],
      },
    });
    if (i === 0) {
      const original = await db.job.findUniqueOrThrow({ where: { id: job.id } });
      const reclean = await db.job.create({
        data: {
          clientId: original.clientId,
          propertyId: original.propertyId,
          serviceId: original.serviceId,
          teamId: original.teamId,
          status: "COMPLETED",
          serviceDate: new Date(original.serviceDate.getTime() + 86_400_000),
          windowStart: new Date(original.windowStart.getTime() + 86_400_000),
          windowEnd: new Date(original.windowEnd.getTime() + 86_400_000),
          estimatedMinutes: 60,
          teamSize: 1,
          subtotalCents: 0,
          taxCents: 0,
          totalCents: 0,
          pricingSnapshot: { engine: "seed-v1", reclean: true },
          billable: false,
          isReclean: true,
          recleanOfId: original.id,
          checklistTemplateId: ctx.checklists.regular.id,
          checkedInAt: new Date(original.windowStart.getTime() + 86_400_000),
          checkedOutAt: new Date(original.windowStart.getTime() + 86_400_000 + 3_600_000),
          completedAt: new Date(original.windowStart.getTime() + 86_400_000 + 3_600_000),
          instructions: "Re-clean: bathroom mirrors and hallway",
          assignments: job.leadStaffId
            ? { create: { staffId: job.leadStaffId, role: "LEAD", status: "ACKNOWLEDGED" } }
            : undefined,
        },
      });
      await db.ticket.update({ where: { id: t.id }, data: { recleanJobId: reclean.id } });
    }
  }

  const sample = (n: number) => done[(n * 7) % done.length]!;
  const dmg = sample(3);
  const damage = await ticket({
    type: "DAMAGE",
    priority: "URGENT",
    status: "OPEN",
    channel: "PHONE",
    subject: "Chipped vase in living room",
    clientId: dmg.clientId,
    propertyId: dmg.propertyId,
    jobId: dmg.id,
    staffId: dmg.staffIds[0],
    assigneeId: ctx.officeUserId,
    slaDueAt: hours(-1),
    messages: {
      create: [
        {
          authorType: "OFFICE",
          authorId: ctx.officeUserId,
          body: "Client called: vase on the side table was chipped. Photos requested.",
        },
      ],
    },
  });
  await db.incident.create({
    data: {
      type: "DAMAGE",
      status: "INVESTIGATING",
      jobId: dmg.id,
      propertyId: dmg.propertyId,
      staffId: dmg.staffIds[0],
      ticketId: damage.id,
      description: "Ceramic vase chipped while dusting side table.",
      occurredAt: dmg.completedAt!,
      estimatedCostCents: 12000,
    },
  });

  const billing = sample(5);
  await ticket({
    type: "BILLING",
    priority: "NORMAL",
    status: "PENDING",
    channel: "PORTAL",
    subject: "Charged twice?",
    clientId: billing.clientId,
    jobId: billing.id,
    assigneeId: ctx.officeUserId,
    slaDueAt: hours(18),
    firstResponseAt: hours(-3),
    messages: {
      create: [
        { authorType: "CLIENT", body: "I see two pending charges on my card for the last clean." },
        {
          authorType: "OFFICE",
          authorId: ctx.officeUserId,
          body: "One is a pre-authorisation that drops off in 3–5 days. Can you confirm both amounts?",
        },
      ],
    },
  });

  const lost = sample(8);
  await ticket({
    type: "LOST_AND_FOUND",
    priority: "LOW",
    status: "CLOSED",
    channel: "EMAIL",
    subject: "Earring found?",
    clientId: lost.clientId,
    jobId: lost.id,
    assigneeId: ctx.officeUserId,
    resolvedAt: hours(-30),
    closedAt: hours(-24),
    messages: {
      create: [
        { authorType: "CLIENT", body: "Did the team find a small gold earring?" },
        {
          authorType: "OFFICE",
          authorId: ctx.officeUserId,
          body: "Yes — Maria left it on the dresser.",
        },
      ],
    },
  });

  const upcoming = jobs.find((j) => j.status === "SCHEDULED" && j.serviceDate > today)!;
  await ticket({
    type: "SCHEDULE_CHANGE",
    priority: "NORMAL",
    status: "OPEN",
    channel: "SMS",
    subject: "Can we move to the afternoon?",
    clientId: upcoming.clientId,
    jobId: upcoming.id,
    slaDueAt: hours(20),
    messages: {
      create: [{ authorType: "CLIENT", body: "Could next week's clean start after 1 pm instead?" }],
    },
  });

  return { tickets: await db.ticket.count(), reviews: await db.review.count() };
}
