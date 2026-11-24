/**
 * Office plan management: skip one visit, pause with a resume date, resume, end, and edit with
 * scope "this visit only" (the job becomes a plan exception) or "this and all future visits"
 * (the plan is split: the old one ends the day before, a new one starts on that visit's date with
 * the new settings; old future visits are cancelled and regenerated as drafts to publish).
 */
import "server-only";

import type { Frequency, Prisma } from "@prisma/client";
import { z } from "zod";

import { pct } from "@/lib/money";
import { planRrule } from "@/lib/recurrence-rrule";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { notifyUser } from "@/server/services/notifications";
import { generatePlanJobs, type PerVisit } from "@/server/services/plan-jobs";
import { taxRate } from "@/server/services/pricing";
import { addDaysYmd, torontoMinuteToUtc, torontoYmd } from "@/server/services/pricing-time";

import { applyTransition, cancelJobs, TransitionError } from "./status";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
type Tx = Prisma.TransactionClient;
export type PlanResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const DENIED = { ok: false as const, error: "You don't have permission to change plans." };
const isId = (v: string) => z.uuid().safeParse(v).success;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const ymdField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");

async function staffToTell(tx: Tx, jobIds: string[]) {
  const rows = await tx.assignment.findMany({
    where: { jobId: { in: jobIds }, publishedAt: { not: null }, draft: null },
    select: {
      staff: { select: { userId: true } },
      job: { select: { number: true, windowStart: true } },
    },
  });
  return rows;
}

async function tellCancelled(rows: Awaited<ReturnType<typeof staffToTell>>, why: string) {
  const day = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(d);
  for (const r of rows)
    await notifyUser(r.staff.userId, {
      title: `Visit removed: J-${r.job.number} on ${day(r.job.windowStart)}`,
      body: why,
      href: "/staff/schedule",
    });
}

export async function skipVisit(
  user: Actor,
  jobId: string,
  reason: string,
  ctx: Ctx = {},
): Promise<PlanResult> {
  if (!can(user, "jobs.edit") || !isId(jobId)) return DENIED;
  const job = await db.job.findUnique({ where: { id: jobId }, select: { planId: true } });
  if (!job?.planId) return { ok: false, error: "Only visits on a plan can be skipped." };
  try {
    const tell = await db.$transaction(async (tx) => {
      const t = await staffToTell(tx, [jobId]);
      await applyTransition(
        tx,
        jobId,
        "CANCELLED",
        { kind: "user", id: user.id },
        {
          reason: `Skipped: ${reason || "no reason given"}`,
          metadata: { skip: true },
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
      );
      return t;
    });
    await tellCancelled(tell, "This visit was skipped by the office.");
    return { ok: true };
  } catch (err) {
    if (err instanceof TransitionError) return { ok: false, error: err.message };
    throw err;
  }
}

export async function pausePlan(
  user: Actor,
  planId: string,
  resumeOn: string,
  ctx: Ctx = {},
): Promise<PlanResult<{ cancelled: number }>> {
  if (!can(user, "jobs.edit") || !isId(planId) || !ymdField.safeParse(resumeOn).success)
    return DENIED;
  const now = ctx.now ?? new Date();
  const today = torontoYmd(now);
  if (resumeOn <= today || resumeOn > addDaysYmd(today, 366))
    return { ok: false, error: "Choose a resume date within the next year." };
  const plan = await db.recurringPlan.findFirst({
    where: { id: planId, deletedAt: null, status: { in: ["ACTIVE", "PAUSED"] } },
  });
  if (!plan) return { ok: false, error: "Plan not found." };
  const where = {
    planId,
    serviceDate: { lt: new Date(`${resumeOn}T00:00:00Z`) },
    windowStart: { gt: now },
  };
  const { cancelled, tell } = await db.$transaction(async (tx) => {
    const t = await staffToTell(
      tx,
      (
        await tx.job.findMany({
          where: { ...where, status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED"] } },
          select: { id: true },
        })
      ).map((j) => j.id),
    );
    const n = await cancelJobs(
      tx,
      where,
      { kind: "user", id: user.id },
      `Plan paused until ${resumeOn}`,
      now,
    );
    await tx.recurringPlan.update({
      where: { id: planId },
      data: { status: "PAUSED", pausedUntil: new Date(`${resumeOn}T00:00:00Z`) },
    });
    await logAudit(
      {
        actor: { id: user.id },
        action: "UPDATE",
        entity: "RecurringPlan",
        entityId: planId,
        before: { status: plan.status },
        after: { status: "PAUSED", pausedUntil: resumeOn, cancelledVisits: n },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return { cancelled: n, tell: t };
  });
  await tellCancelled(tell, `The client's plan is paused until ${resumeOn}.`);
  return { ok: true, cancelled };
}

export async function resumePlan(
  user: Actor,
  planId: string,
  ctx: Ctx = {},
): Promise<PlanResult<{ created: number }>> {
  if (!can(user, "jobs.edit") || !isId(planId)) return DENIED;
  const created = await db.$transaction(async (tx) => {
    const { count } = await tx.recurringPlan.updateMany({
      where: { id: planId, status: "PAUSED" },
      data: { status: "ACTIVE", pausedUntil: null },
    });
    if (!count) return null;
    await logAudit(
      {
        actor: { id: user.id },
        action: "UPDATE",
        entity: "RecurringPlan",
        entityId: planId,
        before: { status: "PAUSED" },
        after: { status: "ACTIVE" },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return (await generatePlanJobs(tx, planId, { now: ctx.now })).created;
  });
  return created === null
    ? { ok: false, error: "Only paused plans can be resumed." }
    : { ok: true, created };
}

/** End after `lastVisit` (inclusive): later visits are cancelled. Ending on/before today closes the plan. */
export async function endPlan(
  user: Actor,
  planId: string,
  lastVisit: string,
  reason: string,
  ctx: Ctx = {},
): Promise<PlanResult<{ cancelled: number }>> {
  if (!can(user, "jobs.edit") || !isId(planId) || !ymdField.safeParse(lastVisit).success)
    return DENIED;
  if (!reason.trim()) return { ok: false, error: "Give a reason for ending the plan." };
  const now = ctx.now ?? new Date();
  const plan = await db.recurringPlan.findFirst({
    where: { id: planId, deletedAt: null, status: { not: "ENDED" } },
  });
  if (!plan) return { ok: false, error: "Plan not found or already ended." };
  const where = { planId, serviceDate: { gt: new Date(`${lastVisit}T00:00:00Z`) } };
  const { cancelled, tell } = await db.$transaction(async (tx) => {
    const t = await staffToTell(
      tx,
      (
        await tx.job.findMany({
          where: { ...where, status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED"] } },
          select: { id: true },
        })
      ).map((j) => j.id),
    );
    const n = await cancelJobs(
      tx,
      where,
      { kind: "user", id: user.id },
      `Plan ended: ${reason}`,
      now,
    );
    await tx.recurringPlan.update({
      where: { id: planId },
      data: {
        endDate: new Date(`${lastVisit}T00:00:00Z`),
        status: lastVisit <= torontoYmd(now) ? "ENDED" : plan.status,
      },
    });
    await logAudit(
      {
        actor: { id: user.id },
        action: "UPDATE",
        entity: "RecurringPlan",
        entityId: planId,
        before: { status: plan.status, endDate: plan.endDate },
        after: { endDate: lastVisit, cancelledVisits: n },
        reason,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return { cancelled: n, tell: t };
  });
  await tellCancelled(tell, "The client's plan has ended.");
  return { ok: true, cancelled };
}

export const planEditSchema = z.object({
  scope: z.enum(["visit", "future"]),
  /** The visit the edit starts from (its date for "future") */
  jobId: z.uuid(),
  windowStartMinute: z.coerce.number().int().min(360).max(1200),
  /** Pre-tax price per visit, dollars */
  price: z.coerce.number().min(0).max(100_000),
  estimatedMinutes: z.coerce.number().int().min(30).max(720),
  frequency: z.enum(["WEEKLY", "BIWEEKLY", "EVERY_4_WEEKS", "MONTHLY"]).optional(),
  /** "future" only: move the visit (and the pattern) to this date */
  date: ymdField.optional(),
  defaultTeamId: z.union([z.literal(""), z.uuid()]).optional(),
  notes: z.string().trim().max(2000).optional(),
});

export async function editPlan(
  user: Actor,
  planId: string,
  raw: z.input<typeof planEditSchema>,
  ctx: Ctx = {},
): Promise<PlanResult<{ planId: string; created?: number }>> {
  if (!can(user, "jobs.edit") || !isId(planId)) return DENIED;
  const parsed = planEditSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the plan details." };
  const d = parsed.data;
  const now = ctx.now ?? new Date();
  const plan = await db.recurringPlan.findFirst({
    where: { id: planId, deletedAt: null, status: "ACTIVE" },
    include: { service: { select: { taxable: true } } },
  });
  if (!plan) return { ok: false, error: "Only active plans can be edited." };
  const job = await db.job.findFirst({
    where: { id: d.jobId, planId, status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED"] } },
  });
  if (!job) return { ok: false, error: "Pick an upcoming visit on this plan to edit from." };
  const subtotalCents = Math.round(d.price * 100);
  const taxCents = plan.service.taxable ? pct(subtotalCents, await taxRate()) : 0;
  const money = {
    subtotalCents,
    discountCents: 0,
    surchargeCents: 0,
    taxCents,
    totalCents: subtotalCents + taxCents,
  };

  if (d.scope === "visit") {
    const day = ymd(job.serviceDate);
    const start = torontoMinuteToUtc(day, d.windowStartMinute);
    const moved = start.getTime() !== job.windowStart.getTime();
    await db.job.update({
      where: { id: job.id },
      data: {
        ...money,
        estimatedMinutes: d.estimatedMinutes,
        instructions: d.notes ?? job.instructions,
        planException: true,
        // A new time is a dispatch draft until published (staff + client are told then).
        ...(moved
          ? {
              pendingWindowStart: start,
              pendingWindowEnd: new Date(start.getTime() + plan.windowMinutes * 60_000),
              pendingMinutes: d.estimatedMinutes,
            }
          : {}),
      },
    });
    await logAudit({
      actor: { id: user.id },
      action: "UPDATE",
      entity: "Job",
      entityId: job.id,
      before: {
        windowStart: job.windowStart,
        totalCents: job.totalCents,
        estimatedMinutes: job.estimatedMinutes,
      },
      after: {
        scope: "this visit only",
        windowStartMinute: d.windowStartMinute,
        ...money,
        estimatedMinutes: d.estimatedMinutes,
        draftTime: moved,
      },
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true, planId };
  }

  // "This and all future visits": split the plan at this visit.
  const from = d.date ?? ymd(job.serviceDate);
  const frequency = (d.frequency ?? plan.frequency) as Exclude<Frequency, "ONE_TIME" | "CUSTOM">;
  const snapshot = {
    ...((plan.pricingSnapshot as Record<string, unknown>) ?? {}),
    perVisit: {
      ...money,
      estimatedMinutes: d.estimatedMinutes,
      teamSize: (plan.pricingSnapshot as { perVisit?: PerVisit })?.perVisit?.teamSize ?? 2,
    },
  };
  try {
    const result = await db.$transaction(
      async (tx) => {
        const futureIds = (
          await tx.job.findMany({
            where: {
              planId,
              serviceDate: { gte: job.serviceDate },
              status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED"] },
              planException: false,
            },
            select: { id: true },
          })
        ).map((j) => j.id);
        const tell = await staffToTell(tx, futureIds);
        for (const id of futureIds)
          await applyTransition(
            tx,
            id,
            "CANCELLED",
            { kind: "user", id: user.id },
            { reason: "Plan changed — replaced by the updated schedule", at: now },
          );
        await tx.recurringPlan.update({
          where: { id: planId },
          data: {
            endDate: new Date(`${addDaysYmd(ymd(job.serviceDate), -1)}T00:00:00Z`),
            status: "ENDED",
          },
        });
        const next = await tx.recurringPlan.create({
          data: {
            clientId: plan.clientId,
            propertyId: plan.propertyId,
            serviceId: plan.serviceId,
            quoteId: plan.quoteId,
            frequency,
            rrule: planRrule(frequency as "WEEKLY", from),
            startDate: new Date(`${from}T00:00:00Z`),
            windowStartMinute: d.windowStartMinute,
            windowMinutes: plan.windowMinutes,
            priceCents: money.totalCents,
            pricingSnapshot: snapshot as Prisma.InputJsonValue,
            addOnIds: plan.addOnIds,
            defaultTeamId:
              d.defaultTeamId === undefined ? plan.defaultTeamId : d.defaultTeamId || null,
            notes: d.notes ?? plan.notes,
            createdById: user.id,
          },
        });
        // Visits edited one-by-one keep their own settings but move to the new plan (so their dates stay taken).
        await tx.job.updateMany({
          where: {
            planId,
            serviceDate: { gte: job.serviceDate },
            planException: true,
            status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED"] },
          },
          data: { planId: next.id },
        });
        const gen = await generatePlanJobs(tx, next.id, { now, draft: true });
        await logAudit(
          {
            actor: { id: user.id },
            action: "UPDATE",
            entity: "RecurringPlan",
            entityId: planId,
            after: {
              scope: "this and all future visits",
              replacedBy: next.id,
              from,
              cancelledVisits: futureIds.length,
            },
            ip: ctx.ip,
            userAgent: ctx.userAgent,
          },
          tx,
        );
        await logAudit(
          {
            actor: { id: user.id },
            action: "CREATE",
            entity: "RecurringPlan",
            entityId: next.id,
            after: {
              replaces: planId,
              frequency,
              startDate: from,
              windowStartMinute: d.windowStartMinute,
              priceCents: money.totalCents,
              generated: gen.created,
            },
          },
          tx,
        );
        return { next: next.id, created: gen.created, tell };
      },
      { timeout: 30_000 },
    );
    await tellCancelled(
      result.tell,
      "The client's plan changed; the new schedule will be published by the office.",
    );
    return { ok: true, planId: result.next, created: result.created };
  } catch (err) {
    if (err instanceof TransitionError) return { ok: false, error: err.message };
    throw err;
  }
}
