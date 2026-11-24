/**
 * Recurring plan → Job rows, kept `generateWeeksAhead` (Setting "booking", default 8) ahead using
 * the plan's RRULE (rrule.js). Idempotent: a date that already has a job for the plan — in any
 * status, including a skipped (cancelled) visit — is never generated again. Plans with a default
 * team get that team's members as published assignments (status SCHEDULED); others are CONFIRMED
 * and land in the dispatch board's unassigned queue. The nightly worker calls generateAllPlans().
 */
import type { Prisma } from "@prisma/client";

import { occurrences } from "@/lib/recurrence-rrule";
import { db } from "@/server/db";

import { logCreated } from "./jobs/status";
import { addDaysYmd, torontoMinuteToUtc, torontoYmd } from "./pricing-time";

type Tx = Prisma.TransactionClient;

export type PerVisit = {
  subtotalCents: number;
  discountCents: number;
  surchargeCents?: number;
  taxCents: number;
  totalCents: number;
  estimatedMinutes: number;
  teamSize: number;
};

export async function weeksAhead(tx: Tx | typeof db = db): Promise<number> {
  const row = await tx.setting.findUnique({ where: { key: "booking" } });
  const w = Number((row?.value as { generateWeeksAhead?: unknown } | null)?.generateWeeksAhead);
  return Number.isInteger(w) && w > 0 && w <= 26 ? w : 8;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * `draft: true` (plan edited "this and all future") creates the team assignments as unpublished
 * drafts so the office publishes the new schedule and staff are told.
 */
export async function generatePlanJobs(
  tx: Tx,
  planId: string,
  opts: { now?: Date; quoteId?: string | null; from?: string; draft?: boolean } = {},
) {
  const now = opts.now ?? new Date();
  const plan = await tx.recurringPlan.findUniqueOrThrow({
    where: { id: planId },
    include: {
      property: {
        select: {
          bedrooms: true,
          bathrooms: true,
          sizeBand: true,
          hasPets: true,
          checklistTemplateId: true,
        },
      },
      defaultTeam: {
        include: { members: { include: { staff: { select: { id: true, status: true } } } } },
      },
    },
  });
  if (
    plan.status !== "ACTIVE" ||
    plan.deletedAt ||
    plan.frequency === "CUSTOM" ||
    plan.frequency === "ONE_TIME"
  )
    return { created: 0, jobIds: [] as string[] };
  const today = torontoYmd(now);
  const through = addDaysYmd(today, (await weeksAhead(tx)) * 7);
  const from = opts.from && opts.from > today ? opts.from : today;
  const dates = occurrences(
    plan.rrule,
    ymd(plan.startDate),
    from,
    through,
    plan.endDate ? ymd(plan.endDate) : null,
  );
  const existing = new Set(
    (await tx.job.findMany({ where: { planId: plan.id }, select: { serviceDate: true } })).map(
      (j) => ymd(j.serviceDate),
    ),
  );
  const pv = (plan.pricingSnapshot as { perVisit?: PerVisit } | null)?.perVisit;
  const per: PerVisit = pv ?? {
    subtotalCents: plan.priceCents,
    discountCents: 0,
    taxCents: 0,
    totalCents: plan.priceCents,
    estimatedMinutes: 180,
    teamSize: 2,
  };
  const crew =
    plan.defaultTeam?.active && !plan.defaultTeam.deletedAt
      ? plan.defaultTeam.members.filter((m) => m.staff.status === "ACTIVE")
      : [];

  const jobIds: string[] = [];
  for (const day of dates) {
    if (existing.has(day)) continue;
    if (plan.pausedUntil && day < ymd(plan.pausedUntil)) continue;
    const windowStart = torontoMinuteToUtc(day, plan.windowStartMinute);
    const job = await tx.job.create({
      data: {
        clientId: plan.clientId,
        propertyId: plan.propertyId,
        serviceId: plan.serviceId,
        planId: plan.id,
        quoteId: opts.quoteId ?? plan.quoteId,
        teamId: crew.length ? plan.defaultTeamId : null,
        status: crew.length && !opts.draft ? "SCHEDULED" : "CONFIRMED",
        confirmedAt: now,
        serviceDate: new Date(`${day}T00:00:00Z`),
        windowStart,
        windowEnd: new Date(windowStart.getTime() + plan.windowMinutes * 60_000),
        estimatedMinutes: per.estimatedMinutes,
        teamSize: crew.length || per.teamSize,
        frequency: plan.frequency,
        bedrooms: plan.property.bedrooms || null,
        bathrooms: plan.property.bathrooms || null,
        sizeBand: plan.property.sizeBand,
        hasPets: plan.property.hasPets,
        checklistTemplateId: plan.property.checklistTemplateId,
        subtotalCents: per.subtotalCents,
        surchargeCents: per.surchargeCents ?? 0,
        discountCents: per.discountCents,
        taxCents: per.taxCents,
        totalCents: per.totalCents,
        pricingSnapshot: plan.pricingSnapshot as Prisma.InputJsonValue,
        instructions: plan.notes,
        assignments: crew.length
          ? {
              create: crew.map((m) => ({
                staffId: m.staffId,
                role: m.isLead ? "LEAD" : "CLEANER",
                ...(opts.draft ? { draft: "ADD" as const } : { publishedAt: now }),
              })),
            }
          : undefined,
      },
      select: { id: true, status: true },
    });
    jobIds.push(job.id);
  }
  if (jobIds.length)
    await logCreated(
      tx,
      jobIds,
      crew.length && !opts.draft ? "SCHEDULED" : "CONFIRMED",
      { kind: "worker" },
      "Generated from recurring plan",
    );
  const last = dates.at(-1);
  if (last && (!plan.generatedThrough || ymd(plan.generatedThrough) < last))
    await tx.recurringPlan.update({
      where: { id: plan.id },
      data: { generatedThrough: new Date(`${last}T00:00:00Z`) },
    });
  return { created: jobIds.length, jobIds };
}

/** Nightly: resume plans whose pause has ended, then top every active plan up to the horizon. */
export async function generateAllPlans(now = new Date()) {
  const today = torontoYmd(now);
  const resumed = await db.recurringPlan.updateMany({
    where: {
      status: "PAUSED",
      deletedAt: null,
      pausedUntil: { lte: new Date(`${today}T00:00:00Z`) },
    },
    data: { status: "ACTIVE", pausedUntil: null },
  });
  await db.recurringPlan.updateMany({
    where: { status: "ACTIVE", deletedAt: null, endDate: { lt: new Date(`${today}T00:00:00Z`) } },
    data: { status: "ENDED" },
  });
  const plans = await db.recurringPlan.findMany({
    where: { status: "ACTIVE", deletedAt: null },
    select: { id: true },
  });
  let created = 0;
  const failed: string[] = [];
  for (const p of plans) {
    try {
      created += (
        await db.$transaction((tx) => generatePlanJobs(tx, p.id, { now }), { timeout: 30_000 })
      ).created;
    } catch (err) {
      failed.push(p.id);
      console.error(`[plans] generation failed for ${p.id}:`, (err as Error).message);
    }
  }
  return { plans: plans.length, created, resumed: resumed.count, failed };
}
