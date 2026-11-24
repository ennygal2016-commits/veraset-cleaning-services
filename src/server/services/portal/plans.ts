/** Portal recurring plans: pause with a resume date, resume, change frequency (re-priced). */
import { cancelJobs } from "@/server/services/jobs/status";
import "server-only";

import type { Frequency } from "@prisma/client";

import { rruleFor } from "@/lib/ics";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { quote } from "@/server/services/pricing";
import { torontoDayOfWeek } from "@/server/services/pricing-time";

import { cancellationPolicy } from "./bookings";
import { planWhere, type PortalScope } from "./scope-where";

type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };

export async function listPlans(scope: PortalScope) {
  return db.recurringPlan.findMany({
    where: planWhere(scope, { status: { in: ["ACTIVE", "PAUSED"] } }),
    include: {
      service: { select: { name: true } },
      property: { select: { label: true, line1: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Pause until `resumeOn` (Toronto day). Visits outside the free-change window before that date are
 * skipped at no charge; visits already inside the window stay booked (they'd carry a fee).
 */
export async function pausePlan(
  scope: PortalScope,
  planId: string,
  resumeOn: string,
  ctx: Ctx = {},
) {
  const now = ctx.now ?? new Date();
  const plan = await db.recurringPlan.findFirst({
    where: planWhere(scope, { id: planId, status: { in: ["ACTIVE", "PAUSED"] } }),
  });
  if (!plan) return { ok: false as const, error: "Plan not found." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(resumeOn))
    return { ok: false as const, error: "Choose a resume date." };
  const resume = new Date(`${resumeOn}T00:00:00Z`);
  const maxResume = new Date(now.getTime() + 180 * 86_400_000);
  if (resume.getTime() <= now.getTime() || resume > maxResume)
    return { ok: false as const, error: "Choose a resume date within the next 6 months." };
  const policy = await cancellationPolicy();
  const freeFrom = new Date(now.getTime() + policy.windowHours * 3_600_000);

  const result = await db.$transaction(async (tx) => {
    const skipped = {
      count: await cancelJobs(
        tx,
        {
          planId: plan.id,
          clientId: scope.clientId,
          windowStart: { gte: freeFrom },
          serviceDate: { lt: resume },
        },
        { kind: "client", id: scope.userId },
        `Plan paused until ${resumeOn}`,
        now,
      ),
    };
    const kept = await tx.job.findMany({
      where: {
        planId: plan.id,
        status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED"] },
        windowStart: { lt: freeFrom, gt: now },
      },
      select: { id: true, windowStart: true },
    });
    await tx.recurringPlan.update({
      where: { id: plan.id },
      data: { status: "PAUSED", pausedUntil: resume },
    });
    await logAudit(
      {
        actor: { id: scope.userId },
        action: "UPDATE",
        entity: "RecurringPlan",
        entityId: plan.id,
        before: { status: plan.status },
        after: { status: "PAUSED", pausedUntil: resumeOn, skippedVisits: skipped.count },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return { skipped: skipped.count, kept };
  });
  return { ok: true as const, ...result };
}

export async function resumePlan(scope: PortalScope, planId: string, ctx: Ctx = {}) {
  const { count } = await db.recurringPlan.updateMany({
    where: planWhere(scope, { id: planId, status: "PAUSED" }),
    data: { status: "ACTIVE", pausedUntil: null },
  });
  if (!count) return { ok: false as const, error: "Plan not found." };
  await logAudit({
    actor: { id: scope.userId },
    action: "UPDATE",
    entity: "RecurringPlan",
    entityId: planId,
    after: { status: "ACTIVE" },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const };
}

/** New frequency → new per-visit price from the current pricing rules (same home, service, extras). */
export async function changePlanFrequency(
  scope: PortalScope,
  planId: string,
  frequency: Exclude<Frequency, "ONE_TIME" | "CUSTOM" | "MONTHLY">,
  ctx: Ctx = {},
) {
  const plan = await db.recurringPlan.findFirst({
    where: planWhere(scope, { id: planId, status: { in: ["ACTIVE", "PAUSED"] } }),
    include: {
      service: { select: { slug: true } },
      property: true,
      jobs: {
        orderBy: { windowStart: "desc" },
        take: 1,
        select: {
          bedrooms: true,
          bathrooms: true,
          sizeBand: true,
          dirtinessLevel: true,
          hasPets: true,
          addOns: { select: { addOn: { select: { slug: true } } } },
        },
      },
    },
  });
  if (!plan) return { ok: false as const, error: "Plan not found." };
  if (plan.frequency === frequency) return { ok: true as const, priceCents: plan.priceCents };
  const last = plan.jobs[0];
  const homeType = ["HOUSE", "CONDO", "TOWNHOUSE"].includes(plan.property.type)
    ? (plan.property.type as "HOUSE" | "CONDO" | "TOWNHOUSE")
    : "HOUSE";
  const priced = await quote({
    serviceSlug: plan.service.slug,
    propertyType: homeType,
    sizeBand: last?.sizeBand ?? plan.property.sizeBand ?? "UNDER_1000",
    bedrooms: last?.bedrooms ?? plan.property.bedrooms,
    bathrooms: Math.max(1, last?.bathrooms ?? plan.property.bathrooms),
    addOnSlugs: last?.addOns.map((a) => a.addOn.slug) ?? [],
    dirtiness: 1,
    hasPets: last?.hasPets ?? plan.property.hasPets,
    frequency,
    postalCode: plan.property.postalCode,
  });
  const priceCents = priced.quote.recurringTotalCents ?? priced.quote.totalCents;
  const weekday = torontoDayOfWeek(
    new Date(`${plan.startDate.toISOString().slice(0, 10)}T17:00:00Z`),
  );
  await db.recurringPlan.update({
    where: { id: plan.id },
    data: {
      frequency,
      rrule: rruleFor(frequency, weekday),
      priceCents,
      pricingSnapshot: priced.quote.snapshot as object,
    },
  });
  await logAudit({
    actor: { id: scope.userId },
    action: "UPDATE",
    entity: "RecurringPlan",
    entityId: plan.id,
    before: { frequency: plan.frequency, priceCents: plan.priceCents },
    after: { frequency, priceCents },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const, priceCents };
}
