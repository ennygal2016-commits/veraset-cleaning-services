/**
 * Portal bookings: lists, detail, reschedule / cancel / skip with the policy fee shown first, notes.
 * All reads and writes go through jobWhere(scope) — another client's job id simply isn't found.
 */
import { applyTransition, TransitionError } from "@/server/services/jobs/status";
import "server-only";

import type { Prisma } from "@prisma/client";

import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { getSlots, getSlotStrip } from "@/server/services/availability";
import { torontoYmd } from "@/server/services/pricing-time";

import { changeTerms, parsePolicy, type ChangeQuote } from "./policy";
import { jobWhere, type PortalScope } from "./scope-where";

const UPCOMING = ["REQUESTED", "CONFIRMED", "SCHEDULED", "EN_ROUTE", "IN_PROGRESS"] as const;
const PAST = ["COMPLETED", "INVOICED", "PAID", "CANCELLED", "NO_ACCESS"] as const;

export const bookingInclude = {
  service: { select: { name: true, slug: true } },
  property: {
    select: {
      id: true,
      label: true,
      line1: true,
      line2: true,
      city: true,
      postalCode: true,
      zoneId: true,
      type: true,
      sizeBand: true,
    },
  },
  plan: {
    select: { id: true, frequency: true, status: true, pausedUntil: true, priceCents: true },
  },
  addOns: { select: { addOn: { select: { slug: true, name: true } } } },
  assignments: {
    where: { status: { not: "DECLINED" } },
    select: {
      role: true,
      staff: { select: { id: true, firstName: true, preferredName: true, photoKey: true } },
    },
  },
} satisfies Prisma.JobInclude;
export type BookingRow = Prisma.JobGetPayload<{ include: typeof bookingInclude }>;

export async function listBookings(scope: PortalScope, kind: "upcoming" | "past", take = 50) {
  return db.job.findMany({
    where: jobWhere(
      scope,
      kind === "upcoming" ? { status: { in: [...UPCOMING] } } : { status: { in: [...PAST] } },
    ),
    orderBy: { windowStart: kind === "upcoming" ? "asc" : "desc" },
    include: bookingInclude,
    take,
  });
}

export async function getBooking(scope: PortalScope, jobId: string) {
  if (!isUuid(jobId)) return null;
  return db.job.findFirst({
    where: jobWhere(scope, { id: jobId }),
    include: { ...bookingInclude, review: { select: { id: true } } },
  });
}

export async function cancellationPolicy() {
  return parsePolicy(
    (await db.setting.findUnique({ where: { key: "policy.cancellation" } }))?.value,
  );
}

/** What changing this visit would cost right now (shown before the client confirms). */
export async function changeQuote(
  scope: PortalScope,
  jobId: string,
  now = new Date(),
): Promise<(ChangeQuote & { job: BookingRow }) | null> {
  const job = await getBooking(scope, jobId);
  if (!job) return null;
  return { ...changeTerms(job, now, await cancellationPolicy()), job };
}

export async function rescheduleOptions(scope: PortalScope, jobId: string, from: string) {
  const job = await getBooking(scope, jobId);
  if (!job?.property.zoneId) return null;
  const service = await db.service.findUnique({
    where: { id: job.serviceId },
    select: { requiredSkill: true },
  });
  return getSlotStrip({
    zoneId: job.property.zoneId,
    from,
    days: 7,
    durationMinutes: job.estimatedMinutes,
    teamSize: job.teamSize,
    requiredSkill: service?.requiredSkill,
    excludeJobId: job.id,
  });
}

type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
export type ChangeResult = { ok: true } | { ok: false; error: string; feeChanged?: boolean };

/** `expectedFeeCents` must equal the fee the client saw; otherwise nothing changes. */
export async function rescheduleBooking(
  scope: PortalScope,
  jobId: string,
  newStart: Date,
  expectedFeeCents: number,
  ctx: Ctx = {},
): Promise<ChangeResult> {
  const now = ctx.now ?? new Date();
  const q = await changeQuote(scope, jobId, now);
  if (!q) return { ok: false, error: "Booking not found." };
  if (!q.allowed)
    return { ok: false, error: "This visit can no longer be changed online. Please call us." };
  if (q.feeCents !== expectedFeeCents)
    return {
      ok: false,
      error: "The change fee has updated. Please review it and confirm again.",
      feeChanged: true,
    };
  const job = q.job;
  if (!job.property.zoneId) return { ok: false, error: "Please call us to reschedule this visit." };
  const date = torontoYmd(newStart);
  const service = await db.service.findUnique({
    where: { id: job.serviceId },
    select: { requiredSkill: true },
  });
  const windowMs = job.windowEnd.getTime() - job.windowStart.getTime();

  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking-day:${date}`}))`;
      const slots = await getSlots({
        zoneId: job.property.zoneId!,
        date,
        durationMinutes: job.estimatedMinutes,
        teamSize: job.teamSize,
        requiredSkill: service?.requiredSkill,
        excludeJobId: job.id,
        now,
        tx,
      });
      if (!slots.some((s) => s.start.getTime() === newStart.getTime()))
        throw new Error("slot_unavailable");
      const { count } = await tx.job.updateMany({
        where: {
          ...jobWhere(scope, { id: job.id }),
          status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED"] },
        },
        data: {
          serviceDate: new Date(`${date}T00:00:00Z`),
          windowStart: newStart,
          windowEnd: new Date(newStart.getTime() + windowMs),
          // Dispatch re-assigns the team for the new day.
          status: job.status === "SCHEDULED" ? "CONFIRMED" : job.status,
          cancellationFeeCents: { increment: q.feeCents },
        },
      });
      if (!count) throw new Error("not_changeable");
      if (job.status === "SCHEDULED") await tx.assignment.deleteMany({ where: { jobId: job.id } });
      await logAudit(
        {
          actor: { id: scope.userId },
          action: "UPDATE",
          entity: "Job",
          entityId: job.id,
          before: { windowStart: job.windowStart },
          after: { windowStart: newStart, lateChangeFeeCents: q.feeCents },
          reason: "rescheduled in portal",
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });
    return { ok: true };
  } catch (err) {
    if ((err as Error).message === "slot_unavailable")
      return { ok: false, error: "That window was just taken. Please pick another." };
    if ((err as Error).message === "not_changeable")
      return { ok: false, error: "This visit can no longer be changed online." };
    throw err;
  }
}

/** Cancel a one-time visit, or skip one visit of a plan (the plan carries on). */
export async function cancelBooking(
  scope: PortalScope,
  jobId: string,
  expectedFeeCents: number,
  kind: "cancel" | "skip",
  reason: string | undefined,
  ctx: Ctx = {},
): Promise<ChangeResult> {
  const q = await changeQuote(scope, jobId, ctx.now);
  if (!q) return { ok: false, error: "Booking not found." };
  if (!q.allowed)
    return { ok: false, error: "This visit can no longer be changed online. Please call us." };
  if (q.feeCents !== expectedFeeCents)
    return {
      ok: false,
      error: "The fee has updated. Please review it and confirm again.",
      feeChanged: true,
    };
  if (kind === "skip" && !q.job.plan)
    return { ok: false, error: "Only visits on a plan can be skipped." };
  const label = kind === "skip" ? "Skipped by client" : "Cancelled by client";
  // q came from a scoped query, so the job belongs to this client; the state machine guards the status.
  try {
    await db.$transaction((tx) =>
      applyTransition(
        tx,
        jobId,
        "CANCELLED",
        { kind: "client", id: scope.userId },
        {
          reason: reason ? `${label}: ${reason.slice(0, 300)}` : label,
          at: ctx.now,
          data: { cancellationFeeCents: q.feeCents },
          metadata: { kind, feeCents: q.feeCents },
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
      ),
    );
  } catch (err) {
    if (err instanceof TransitionError)
      return { ok: false, error: "This visit can no longer be changed online." };
    throw err;
  }
  await logAudit({
    actor: { id: scope.userId },
    action: "UPDATE",
    entity: "Job",
    entityId: jobId,
    before: { status: q.job.status },
    after: { status: "CANCELLED", feeCents: q.feeCents, kind },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  if (q.feeCents > 0)
    await (
      await import("@/server/services/billing/invoices")
    ).billAfterTransition(jobId, "CANCELLED");
  await (
    await import("@/server/services/notify/job-events")
  ).emitJobEvent("booking.cancelled", jobId);
  return { ok: true };
}

export async function updateJobNotes(
  scope: PortalScope,
  jobId: string,
  notes: string,
  ctx: Ctx = {},
): Promise<ChangeResult> {
  const text = notes.trim().slice(0, 1000) || null;
  const { count } = await db.job.updateMany({
    where: jobWhere(scope, {
      id: jobId,
      status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED", "EN_ROUTE"] },
    }),
    data: { instructions: text },
  });
  if (!count) return { ok: false, error: "Notes can't be changed once the clean has started." };
  await logAudit({
    actor: { id: scope.userId },
    action: "UPDATE",
    entity: "Job",
    entityId: jobId,
    after: { instructions: text ? "updated" : "cleared" },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

/** Prefilled /book URL for "Book again". */
export function bookAgainHref(
  job: Pick<
    BookingRow,
    "service" | "property" | "bedrooms" | "bathrooms" | "sizeBand" | "addOns" | "hasPets"
  >,
): string {
  const p = new URLSearchParams({
    postal: job.property.postalCode,
    service: job.service.slug,
    freq: "ONE_TIME",
  });
  if (job.bedrooms != null) p.set("beds", String(job.bedrooms));
  if (job.bathrooms != null) p.set("baths", String(job.bathrooms));
  if (job.sizeBand) p.set("size", job.sizeBand);
  if (["HOUSE", "CONDO", "TOWNHOUSE"].includes(job.property.type)) p.set("type", job.property.type);
  if (job.addOns.length) p.set("addons", job.addOns.map((a) => a.addOn.slug).join(","));
  if (job.hasPets) p.set("pets", "1");
  return `/book?${p.toString()}`;
}

export const isUuid = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
