/**
 * Accepted quote → client + work (PRD §7.2 "convert in one click", done automatically on e-sign):
 * prospect Client becomes ACTIVE, the Property is created from the lead's address (unless the quote
 * names one), a RecurringPlan + jobs 8 weeks ahead (or one Job) are created from the quote, the lead
 * is marked Won, and the owner is notified. Idempotent: a quote with work already created is skipped.
 */
import { logCreated } from "@/server/services/jobs/status";
import "server-only";

import type { Prisma } from "@prisma/client";

import { findZone, fsaOf, normalizePostal } from "@/lib/postal";
import { quoteLabel } from "@/lib/quote-math";
import { addDaysYmd } from "@/lib/recurrence";
import { rruleFor } from "@/lib/ics";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { notifyUser } from "@/server/services/notifications";
import { generatePlanJobs, type PerVisit } from "@/server/services/plan-jobs";
import { bookingSettings } from "@/server/services/availability";
import { torontoMinuteToUtc, torontoYmd, ymdDayOfWeek } from "@/server/services/pricing-time";

type Tx = Prisma.TransactionClient;

export type ConversionResult =
  | { status: "converted"; clientId: string; planId: string | null; jobIds: string[] }
  | { status: "skipped"; reason: string };

async function propertyFor(
  tx: Tx,
  q: { clientId: string; propertyId: string | null },
  lead: {
    addressLine1: string | null;
    city: string | null;
    postalCode: string | null;
    propertyType: string | null;
    sqft: number | null;
    bedrooms: number | null;
    bathrooms: number | null;
  } | null,
  actorId: string | null,
) {
  if (q.propertyId) return q.propertyId;
  const postal = lead?.postalCode ? normalizePostal(lead.postalCode) : null;
  if (!lead?.addressLine1 || !lead.city || !postal) return null;
  const same = await tx.property.findFirst({
    where: {
      clientId: q.clientId,
      deletedAt: null,
      postalCode: postal,
      line1: { equals: lead.addressLine1, mode: "insensitive" },
    },
    select: { id: true },
  });
  if (same) return same.id;
  const zones = await tx.serviceZone.findMany({
    where: { active: true, deletedAt: null },
    select: { id: true, fsaPrefixes: true, active: true },
  });
  const p = await tx.property.create({
    data: {
      clientId: q.clientId,
      label: "Main",
      line1: lead.addressLine1,
      city: lead.city,
      postalCode: postal,
      fsa: fsaOf(postal)!,
      zoneId: findZone(postal, zones)?.id ?? null,
      type: (lead.propertyType as never) ?? "HOUSE",
      sqft: lead.sqft,
      bedrooms: lead.bedrooms ?? 0,
      bathrooms: lead.bathrooms ?? 0,
      createdById: actorId,
    },
  });
  return p.id;
}

export async function convertAcceptedQuote(
  quoteId: string,
  opts: { actorId?: string | null; now?: Date } = {},
): Promise<ConversionResult> {
  const now = opts.now ?? new Date();
  const settings = await bookingSettings();
  const result = await db.$transaction(async (tx): Promise<ConversionResult> => {
    // Serialise conversions of the same quote (double submit, retries).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`quote-convert:${quoteId}`}))`;
    const q = await tx.quote.findUnique({
      where: { id: quoteId },
      include: {
        lines: { orderBy: { sortOrder: "asc" } },
        lead: true,
        plans: { select: { id: true } },
        jobs: { select: { id: true } },
      },
    });
    if (!q || q.status !== "ACCEPTED" || !q.clientId)
      return { status: "skipped", reason: "not accepted" };
    if (q.plans.length || q.jobs.length) return { status: "skipped", reason: "already converted" };
    const serviceLine = q.lines.find((l) => l.serviceId && (!l.isOptional || l.isSelected));
    if (!serviceLine?.serviceId) return { status: "skipped", reason: "no service line" };
    const service = await tx.service.findUniqueOrThrow({ where: { id: serviceLine.serviceId } });

    const client = await tx.client.update({
      where: { id: q.clientId },
      data: { status: "ACTIVE" },
    });
    const propertyId = await propertyFor(
      tx,
      { clientId: client.id, propertyId: q.propertyId },
      q.lead,
      opts.actorId ?? null,
    );
    if (!propertyId || q.startDate == null || q.windowStartMinute == null)
      return { status: "skipped", reason: "missing address or start" };
    if (!q.propertyId) await tx.quote.update({ where: { id: q.id }, data: { propertyId } });

    const commercial = client.type !== "RESIDENTIAL";
    const perVisit: PerVisit = {
      subtotalCents: q.subtotalCents,
      discountCents: q.discountCents,
      taxCents: q.taxCents,
      totalCents: q.totalCents,
      estimatedMinutes: commercial ? 240 : 180,
      teamSize: service.defaultTeamSize,
    };
    const snapshot = {
      source: "quote",
      quoteId: q.id,
      quote: quoteLabel(q),
      perVisit,
      lines: q.lines
        .filter((l) => !l.isOptional || l.isSelected)
        .map((l) => ({
          description: l.description,
          quantity: l.quantity,
          totalCents: l.totalCents,
        })),
    } as Prisma.InputJsonValue;
    const today = torontoYmd(now);
    const proposed = q.startDate.toISOString().slice(0, 10);
    const audit = { actor: opts.actorId ? { id: opts.actorId } : ("system" as const) };
    let planId: string | null = null;
    const jobIds: string[] = [];

    if (q.frequency === "ONE_TIME" || q.frequency === "CUSTOM") {
      const ymd = proposed > today ? proposed : addDaysYmd(today, 2); // date passed while the quote sat: office reschedules
      const windowStart = torontoMinuteToUtc(ymd, q.windowStartMinute);
      const job = await tx.job.create({
        data: {
          clientId: client.id,
          propertyId,
          serviceId: service.id,
          quoteId: q.id,
          status: "CONFIRMED",
          confirmedAt: now,
          serviceDate: new Date(`${ymd}T00:00:00Z`),
          windowStart,
          windowEnd: new Date(windowStart.getTime() + settings.windowMinutes * 60_000),
          estimatedMinutes: perVisit.estimatedMinutes,
          teamSize: perVisit.teamSize,
          frequency: "ONE_TIME",
          subtotalCents: q.subtotalCents,
          discountCents: q.discountCents,
          taxCents: q.taxCents,
          totalCents: q.totalCents,
          pricingSnapshot: snapshot,
          instructions: q.notes,
        },
      });
      jobIds.push(job.id);
      await logAudit(
        {
          ...audit,
          action: "CREATE",
          entity: "Job",
          entityId: job.id,
          after: { fromQuote: q.id, serviceDate: ymd },
        },
        tx,
      );
      await logCreated(
        tx,
        [job.id],
        "CONFIRMED",
        opts.actorId ? { kind: "user", id: opts.actorId } : { kind: "system" },
        `Created from accepted quote ${quoteLabel(q)}`,
      );
    } else {
      const plan = await tx.recurringPlan.create({
        data: {
          clientId: client.id,
          propertyId,
          serviceId: service.id,
          quoteId: q.id,
          frequency: q.frequency,
          rrule: rruleFor(q.frequency, ymdDayOfWeek(proposed)),
          startDate: q.startDate,
          windowStartMinute: q.windowStartMinute,
          windowMinutes: settings.windowMinutes,
          priceCents: q.totalCents,
          pricingSnapshot: snapshot,
          notes: `From quote ${quoteLabel(q)}`,
          createdById: opts.actorId ?? null,
        },
      });
      planId = plan.id;
      await generatePlanJobs(tx, plan.id, { now, quoteId: q.id });
      jobIds.push(
        ...(
          await tx.job.findMany({
            where: { planId: plan.id },
            select: { id: true },
            orderBy: { serviceDate: "asc" },
          })
        ).map((j) => j.id),
      );
      await logAudit(
        {
          ...audit,
          action: "CREATE",
          entity: "RecurringPlan",
          entityId: plan.id,
          after: {
            fromQuote: q.id,
            frequency: q.frequency,
            priceCents: q.totalCents,
            jobs: jobIds.length,
          },
        },
        tx,
      );
    }

    if (q.lead) {
      await tx.lead.update({
        where: { id: q.lead.id },
        data: {
          status: "WON",
          lostReason: null,
          clientId: client.id,
          convertedAt: now,
          estimatedValueCents: q.totalCents,
          activities: {
            create: {
              type: "STATUS_CHANGE",
              occurredAt: now,
              body: `Quote ${quoteLabel(q)} accepted — converted to client${planId ? ` with a ${q.frequency.toLowerCase().replace(/_/g, "-")} plan` : ""} (${jobIds.length} visit${jobIds.length === 1 ? "" : "s"} booked)`,
              metadata: { quoteId: q.id, planId, jobs: jobIds.length },
            },
          },
        },
      });
      await logAudit(
        {
          ...audit,
          action: "UPDATE",
          entity: "Lead",
          entityId: q.lead.id,
          before: { status: q.lead.status },
          after: { status: "WON", clientId: client.id },
        },
        tx,
      );
    }
    await logAudit(
      {
        ...audit,
        action: "UPDATE",
        entity: "Client",
        entityId: client.id,
        after: { status: "ACTIVE", fromQuote: q.id },
      },
      tx,
    );
    return { status: "converted", clientId: client.id, planId, jobIds };
  });

  if (result.status === "converted") {
    const q = await db.quote.findUnique({
      where: { id: quoteId },
      select: {
        number: true,
        version: true,
        title: true,
        lead: { select: { id: true, ownerId: true } },
      },
    });
    if (q?.lead?.ownerId)
      await notifyUser(q.lead.ownerId, {
        title: `Quote ${quoteLabel(q)} accepted — lead won`,
        body: `${q.title}. Client created with ${result.jobIds.length} visit${result.jobIds.length === 1 ? "" : "s"} booked; assign a team.`,
        entity: { type: "Lead", id: q.lead.id },
      });
  }
  return result;
}
