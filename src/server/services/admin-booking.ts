/**
 * Office ("+ New booking") bookings: same pricing engine and slot check as online booking, for an
 * existing client + property. Optional price override (pricing.override, reason required) — the
 * engine's quote stays in the snapshot and the audit entry records both prices.
 */
import { logCreated } from "./jobs/status";
import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { rruleFor } from "@/lib/ics";
import { pct } from "@/lib/money";
import { BOOKING_FREQUENCIES, HOME_TYPES, MAX_BATHS, MAX_BEDS, SIZE_BANDS } from "@/lib/booking";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";

import { logAudit } from "./audit";
import { bookingSettings, getSlots, getSlotStrip } from "./availability";
import { sendBookingConfirmation } from "./booking-notify";
import { emitJobEvent } from "./notify/job-events";
import { DASHBOARD_TAG } from "./dashboard";
import { BookingError, quote } from "./pricing";
import { torontoDayOfWeek, torontoYmd } from "./pricing-time";

const keys = <T extends string>(l: readonly (readonly [T, ...string[]])[]) =>
  l.map(([k]) => k) as [T, ...T[]];

export const adminBookingSchema = z.object({
  clientId: z.string().uuid(),
  propertyId: z.string().uuid(),
  serviceSlug: z.string().min(1).max(80),
  propertyType: z.enum(keys(HOME_TYPES)),
  sizeBand: z.enum(keys(SIZE_BANDS)),
  bedrooms: z.number().int().min(0).max(MAX_BEDS),
  bathrooms: z.number().int().min(1).max(MAX_BATHS),
  addOnSlugs: z.array(z.string()).max(12).default([]),
  dirtiness: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
  hasPets: z.boolean().default(false),
  frequency: z.enum(keys(BOOKING_FREQUENCIES)),
  windowStart: z.coerce.date(),
  instructions: z.string().trim().max(1000).optional(),
  emailClient: z.boolean().default(true),
  override: z
    .object({
      preTaxCents: z.number().int().min(0).max(10_000_000),
      reason: z.string().trim().min(5, "Give a reason (at least 5 characters)").max(500),
    })
    .optional()
    .nullable(),
});
export type AdminBookingInput = z.input<typeof adminBookingSchema>;

type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };

/** The client's properties with what the sheet needs to pre-fill. */
export async function clientBookingContext(clientId: string) {
  const client = await db.client.findFirst({
    where: { id: clientId, deletedAt: null },
    select: {
      id: true,
      displayName: true,
      email: true,
      phone: true,
      properties: {
        where: { deletedAt: null },
        select: {
          id: true,
          label: true,
          line1: true,
          city: true,
          postalCode: true,
          zoneId: true,
          type: true,
          sizeBand: true,
          bedrooms: true,
          bathrooms: true,
          hasPets: true,
        },
      },
    },
  });
  return client;
}

async function propertyFor(clientId: string, propertyId: string) {
  return db.property.findFirst({
    where: { id: propertyId, clientId, deletedAt: null },
    select: { id: true, postalCode: true, zoneId: true },
  });
}

/** Engine quote for the sheet (no override applied). */
export async function adminQuote(
  input: Omit<AdminBookingInput, "windowStart" | "override" | "emailClient" | "instructions"> & {
    windowStart?: string | null;
  },
) {
  const property = await propertyFor(input.clientId, input.propertyId);
  if (!property) throw new BookingError("invalid_input", "Choose one of this client's properties.");
  const client = await db.client.findUniqueOrThrow({
    where: { id: input.clientId },
    select: { email: true },
  });
  return quote(
    { ...input, postalCode: property.postalCode, windowStart: input.windowStart ?? null },
    { email: client.email ?? undefined },
  );
}

export async function adminSlots(input: Parameters<typeof adminQuote>[0], from: string) {
  const property = await propertyFor(input.clientId, input.propertyId);
  if (!property?.zoneId)
    throw new BookingError("outside_area", "This property is outside every active service zone.");
  const { quote: q, service } = await adminQuote({ ...input, windowStart: null });
  return getSlotStrip({
    zoneId: property.zoneId,
    from,
    days: 7,
    durationMinutes: q.durationMinutes,
    teamSize: q.teamSize,
    requiredSkill: service.requiredSkill,
  });
}

/** Override applies to the pre-tax visit price; HST is recalculated on it. */
export function applyOverride(
  engine: { taxRateBps: number; taxable: boolean },
  preTaxCents: number,
) {
  const taxCents = engine.taxable ? pct(preTaxCents, engine.taxRateBps) : 0;
  return {
    subtotalCents: preTaxCents,
    surchargeCents: 0,
    discountCents: 0,
    taxCents,
    totalCents: preTaxCents + taxCents,
  };
}

export async function createAdminBooking(
  user: Pick<AuthUser, "id" | "permissions">,
  raw: AdminBookingInput,
  ctx: Ctx = {},
) {
  if (!can(user, "jobs.edit"))
    return { ok: false as const, error: "You don't have permission to create bookings." };
  const parsed = adminBookingSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Check the booking details.",
    };
  const d = parsed.data;
  if (d.override && !can(user, "pricing.override"))
    return { ok: false as const, error: "You don't have permission to override prices." };

  const property = await propertyFor(d.clientId, d.propertyId);
  if (!property?.zoneId)
    return { ok: false as const, error: "This property is outside every active service zone." };
  const now = ctx.now ?? new Date();
  let priced;
  try {
    priced = await adminQuote({ ...d, windowStart: d.windowStart.toISOString() });
  } catch (err) {
    if (err instanceof BookingError) return { ok: false as const, error: err.message };
    throw err;
  }
  const { quote: q, service } = priced;
  const money = d.override
    ? applyOverride(
        { taxRateBps: q.taxRateBps, taxable: q.taxCents > 0 || q.subtotalCents === 0 },
        d.override.preTaxCents,
      )
    : q;
  const settings = await bookingSettings();
  const date = torontoYmd(d.windowStart);
  const snapshot = {
    ...q.snapshot,
    ...(d.override
      ? {
          override: {
            preTaxCents: d.override.preTaxCents,
            reason: d.override.reason,
            byUserId: user.id,
            engineTotalCents: q.totalCents,
          },
        }
      : {}),
  } as Prisma.InputJsonValue;

  try {
    const job = await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking-day:${date}`}))`;
        const slots = await getSlots({
          zoneId: property.zoneId!,
          date,
          durationMinutes: q.durationMinutes,
          teamSize: q.teamSize,
          requiredSkill: service.requiredSkill,
          now,
          tx,
        });
        if (!slots.some((s) => s.start.getTime() === d.windowStart.getTime()))
          throw new BookingError("slot_unavailable", "That window is no longer available.");
        const plan =
          d.frequency === "ONE_TIME"
            ? null
            : await tx.recurringPlan.create({
                data: {
                  clientId: d.clientId,
                  propertyId: d.propertyId,
                  serviceId: service.id,
                  frequency: d.frequency,
                  rrule: rruleFor(d.frequency, torontoDayOfWeek(d.windowStart)),
                  startDate: new Date(`${date}T00:00:00Z`),
                  windowStartMinute:
                    Number(
                      new Intl.DateTimeFormat("en-CA", {
                        timeZone: "America/Toronto",
                        hour: "2-digit",
                        hourCycle: "h23",
                      }).format(d.windowStart),
                    ) *
                      60 +
                    d.windowStart.getUTCMinutes(),
                  windowMinutes: settings.windowMinutes,
                  priceCents: d.override
                    ? money.totalCents
                    : (q.recurringTotalCents ?? q.totalCents),
                  pricingSnapshot: snapshot,
                  addOnIds: priced.addOns.map((a) => a.id),
                  generatedThrough: new Date(`${date}T00:00:00Z`),
                  createdById: user.id,
                  notes: d.override
                    ? `Price override: ${d.override.reason}`
                    : "Booked by the office",
                },
              });
        const created = await tx.job.create({
          data: {
            clientId: d.clientId,
            propertyId: d.propertyId,
            serviceId: service.id,
            planId: plan?.id ?? null,
            status: "CONFIRMED",
            confirmedAt: now,
            serviceDate: new Date(`${date}T00:00:00Z`),
            windowStart: d.windowStart,
            windowEnd: new Date(d.windowStart.getTime() + settings.windowMinutes * 60_000),
            estimatedMinutes: q.durationMinutes,
            teamSize: q.teamSize,
            frequency: d.frequency,
            bedrooms: d.bedrooms,
            bathrooms: d.bathrooms,
            sizeBand: d.sizeBand,
            dirtinessLevel: d.dirtiness,
            hasPets: d.hasPets,
            subtotalCents: money.subtotalCents,
            surchargeCents: money.surchargeCents,
            discountCents: money.discountCents,
            taxCents: money.taxCents,
            totalCents: money.totalCents,
            pricingSnapshot: snapshot,
            promoId: !d.override && q.promo?.applied ? q.promo.promoId : null,
            instructions: d.instructions || null,
            checklistTemplateId: service.checklistTemplateId,
            createdById: user.id,
            addOns: {
              create: priced.addOns.map((a) => ({
                addOnId: a.id,
                priceCents: a.priceCents,
                extraMinutes: a.extraMinutes,
              })),
            },
          },
        });
        const audit = { actor: { id: user.id }, ip: ctx.ip, userAgent: ctx.userAgent } as const;
        if (plan)
          await logAudit(
            {
              ...audit,
              action: "CREATE",
              entity: "RecurringPlan",
              entityId: plan.id,
              after: { frequency: plan.frequency, priceCents: plan.priceCents },
            },
            tx,
          );
        await logCreated(
          tx,
          [created.id],
          "CONFIRMED",
          { kind: "user", id: user.id },
          d.override
            ? `Booked by the office (price override: ${d.override.reason})`
            : "Booked by the office",
        );
        await logAudit(
          {
            ...audit,
            action: "CREATE",
            entity: "Job",
            entityId: created.id,
            after: {
              source: "admin",
              totalCents: created.totalCents,
              windowStart: created.windowStart,
              ...(d.override
                ? {
                    priceOverride: {
                      engineTotalCents: q.totalCents,
                      overrideTotalCents: money.totalCents,
                    },
                  }
                : {}),
            },
            reason: d.override ? `Price override: ${d.override.reason}` : undefined,
          },
          tx,
        );
        return created;
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
    if (d.emailClient)
      await sendBookingConfirmation(job.id).catch((e: Error) =>
        console.error("[admin-booking] confirmation", e.message),
      );
    await emitJobEvent("booking.created", job.id);
    const { revalidateTag } = await import("next/cache");
    revalidateTag(DASHBOARD_TAG);
    return { ok: true as const, jobId: job.id, number: job.number };
  } catch (err) {
    if (err instanceof BookingError) return { ok: false as const, error: err.message };
    throw err;
  }
}
