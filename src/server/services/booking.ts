/**
 * Online booking, step 1 of 2: reserve. Inside one transaction (serialised per service day with a
 * Postgres advisory lock) we re-check the slot, then create/find User → Client → Property, the
 * RecurringPlan (if recurring) and the first Job (REQUESTED = slot held). Then a Stripe Customer +
 * SetupIntent; the browser confirms the card and finalizeBooking() flips the job to CONFIRMED.
 * The client-generated idempotency key makes retries and double-clicks return the same job.
 * Unconfirmed holds are released by the worker after HOLD_MINUTES.
 */
import { logCreated } from "./jobs/status";
import { emitJobEvent } from "./notify/job-events";
import "server-only";

import { Prisma } from "@prisma/client";

import { rruleFor } from "@/lib/ics";
import { bookingRequestSchema, type BookingRequest } from "@/lib/validation/booking";
import { cardlessBookingAllowed, stripe, stripeConfigured } from "@/server/integrations/stripe";
import { scheduleHoldRelease } from "@/server/jobs/queues";
import { db } from "@/server/db";

import { logAudit } from "./audit";
import { bookingSettings, getSlots } from "./availability";
import { findOrCreateClient, findOrCreateProperty } from "./booking-accounts";
import { finalizeBooking } from "./booking-finalize";
import type { ReserveResult } from "./booking-types";
import { BookingError, quote, zoneFor } from "./pricing";
import { torontoDayOfWeek, torontoYmd } from "./pricing-time";
import { checkGiftCard } from "./marketing/gift-cards";
import { attachReferral } from "./marketing/referrals";

type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };

class DuplicateBooking extends Error {
  constructor(public jobId: string) {
    super("duplicate booking key");
  }
}

const fail = (
  code: string,
  error: string,
  fieldErrors?: Record<string, string>,
): ReserveResult => ({ ok: false, code, error, fieldErrors });

export async function reserveBooking(raw: BookingRequest, ctx: Ctx = {}): Promise<ReserveResult> {
  const parsed = bookingRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = Object.fromEntries(
      parsed.error.issues.map((i) => [i.path.at(-1) as string, i.message]),
    );
    return fail("invalid_input", "Please check the highlighted fields.", fieldErrors);
  }
  const { key, quote: q, details, referralCode, giftCardCode } = parsed.data;
  if (!stripeConfigured() && !cardlessBookingAllowed())
    return fail(
      "payment_unavailable",
      "Online payment is temporarily unavailable. Please call us to book.",
    );

  const existing = await db.job.findUnique({ where: { bookingKey: key } });
  if (existing) return replay(existing.id);

  try {
    const zone = await zoneFor(q.postalCode);
    if (!zone) return fail("outside_area", "We don't serve that postal code yet.");
    const priced = await quote(q, { email: details.email, now: ctx.now });
    const { quote: price, service } = priced;
    const settings = await bookingSettings();
    const gift = giftCardCode ? await checkGiftCard(giftCardCode) : null;
    if (gift && !gift.ok) return fail("invalid_input", gift.error, { giftCardCode: gift.error });
    const windowStart = q.windowStart;
    const date = torontoYmd(windowStart);
    const now = ctx.now ?? new Date();

    const created = await db.$transaction(
      async (tx) => {
        // Serialise bookings for the same day: staff can work across zones.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking-day:${date}`}))`;
        // A concurrent submit with the same key may have committed while we waited for the lock.
        const dup = await tx.job.findUnique({ where: { bookingKey: key }, select: { id: true } });
        if (dup) throw new DuplicateBooking(dup.id);
        const slots = await getSlots({
          zoneId: zone.id,
          date,
          durationMinutes: price.durationMinutes,
          teamSize: price.teamSize,
          requiredSkill: service.requiredSkill,
          now,
          tx,
        });
        if (!slots.some((s) => s.start.getTime() === windowStart.getTime()))
          throw new BookingError(
            "slot_unavailable",
            "Sorry — that arrival window was just taken. Please pick another.",
          );

        const account = await findOrCreateClient(tx, details, q.postalCode);
        if (!account.isNewClient) {
          const c = await tx.client.findUnique({
            where: { id: account.clientId },
            select: { status: true },
          });
          // Neutral wording: never tell a visitor why an account is blocked.
          if (c?.status === "BLACKLISTED")
            throw new BookingError(
              "booking_blocked",
              "We can't complete this booking online. Please call us and we'll help.",
            );
        }
        const property = await findOrCreateProperty(tx, {
          clientId: account.clientId,
          details,
          postalCode: q.postalCode,
          zone: { id: zone.id, cityId: zone.cityId },
          home: {
            type: q.propertyType,
            sizeBand: q.sizeBand,
            bedrooms: q.bedrooms,
            bathrooms: q.bathrooms,
            hasPets: q.hasPets ?? false,
          },
        });
        const windowEnd = new Date(windowStart.getTime() + settings.windowMinutes * 60_000);
        const plan =
          q.frequency === "ONE_TIME"
            ? null
            : await tx.recurringPlan.create({
                data: {
                  clientId: account.clientId,
                  propertyId: property.propertyId,
                  serviceId: service.id,
                  frequency: q.frequency,
                  rrule: rruleFor(q.frequency, torontoDayOfWeek(windowStart)),
                  startDate: new Date(`${date}T00:00:00Z`),
                  windowStartMinute: minutesOfDay(windowStart),
                  windowMinutes: settings.windowMinutes,
                  priceCents: price.recurringTotalCents ?? price.totalCents,
                  pricingSnapshot: price.snapshot as Prisma.InputJsonValue,
                  addOnIds: priced.addOns.map((a) => a.id),
                  generatedThrough: new Date(`${date}T00:00:00Z`),
                  notes: "Created by online booking",
                },
              });
        const job = await tx.job.create({
          data: {
            clientId: account.clientId,
            propertyId: property.propertyId,
            serviceId: service.id,
            planId: plan?.id ?? null,
            status: "REQUESTED",
            serviceDate: new Date(`${date}T00:00:00Z`),
            windowStart,
            windowEnd,
            estimatedMinutes: price.durationMinutes,
            teamSize: price.teamSize,
            frequency: q.frequency,
            bedrooms: q.bedrooms,
            bathrooms: q.bathrooms,
            sizeBand: q.sizeBand,
            dirtinessLevel: q.dirtiness ?? 1,
            hasPets: q.hasPets ?? false,
            subtotalCents: price.subtotalCents,
            surchargeCents: price.surchargeCents,
            discountCents: price.discountCents,
            taxCents: price.taxCents,
            totalCents: price.totalCents,
            pricingSnapshot: price.snapshot as Prisma.InputJsonValue,
            promoId: price.promo?.applied ? price.promo.promoId : null,
            giftCardId: gift?.ok ? gift.id : null,
            instructions: details.instructions ?? null,
            checklistTemplateId: service.checklistTemplateId,
            bookingKey: key,
            addOns: {
              create: priced.addOns.map((a) => ({
                addOnId: a.id,
                priceCents: a.priceCents,
                extraMinutes: a.extraMinutes,
              })),
            },
          },
        });
        await attachReferral(tx, {
          code: referralCode,
          refereeClientId: account.clientId,
          isNewClient: account.isNewClient,
          email: details.email,
        });
        await recordConsents(
          tx,
          {
            ...account,
            email: details.email,
            phone: details.phone,
            smsOptIn: details.smsOptIn,
            marketingOptIn: details.marketingOptIn,
          },
          ctx,
        );
        const audit = {
          actor: null,
          ip: ctx.ip ?? null,
          userAgent: ctx.userAgent ?? null,
        } as const;
        if (account.isNewClient)
          await logAudit(
            {
              ...audit,
              action: "CREATE",
              entity: "Client",
              entityId: account.clientId,
              after: { source: "online-booking" },
            },
            tx,
          );
        if (property.isNew)
          await logAudit(
            {
              ...audit,
              action: "CREATE",
              entity: "Property",
              entityId: property.propertyId,
              after: { postalCode: q.postalCode },
            },
            tx,
          );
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
        await logAudit(
          {
            ...audit,
            action: "CREATE",
            entity: "Job",
            entityId: job.id,
            after: {
              status: job.status,
              totalCents: job.totalCents,
              windowStart: job.windowStart,
              source: "online-booking",
            },
          },
          tx,
        );
        await logCreated(
          tx,
          [job.id],
          "REQUESTED",
          { kind: "client", id: account.userId },
          "Booked online",
        );
        return { job, clientId: account.clientId };
      },
      { timeout: 20_000, maxWait: 10_000 },
    );

    if (!stripeConfigured()) {
      const fin = await finalizeBooking(created.job.id, { actor: null, sendMagicLink: true });
      return fin.ok
        ? {
            ok: true,
            jobId: created.job.id,
            jobNumber: created.job.number,
            next: "confirmed",
            clientSecret: null,
          }
        : fail("finalize_failed", fin.error);
    }
    await scheduleHoldRelease(created.job.id);
    const clientSecret = await attachSetupIntent(
      created.job.id,
      created.clientId,
      key,
      details.email,
      `${details.firstName} ${details.lastName}`,
      details.phone,
    );
    await emitJobEvent("booking.created", created.job.id);
    return {
      ok: true,
      jobId: created.job.id,
      jobNumber: created.job.number,
      next: "pay",
      clientSecret,
    };
  } catch (err) {
    if (err instanceof DuplicateBooking) return replay(err.jobId);
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const again = await db.job.findUnique({ where: { bookingKey: key } });
      if (again) return replay(again.id); // concurrent double-submit
    }
    if (err instanceof BookingError) return fail(err.code, err.message);
    console.error("[booking] reserve failed", err);
    return fail("error", "Something went wrong while booking. Please try again or call us.");
  }
}

/** Same key again: return the existing job (and its SetupIntent) instead of booking twice. */
async function replay(jobId: string): Promise<ReserveResult> {
  const job = await db.job.findUniqueOrThrow({
    where: { id: jobId },
    include: { client: { select: { id: true, email: true, displayName: true, phone: true } } },
  });
  if (job.status === "CANCELLED")
    return fail(
      "expired",
      "This booking expired before the card was confirmed. Please start again.",
    );
  if (job.status !== "REQUESTED")
    return { ok: true, jobId, jobNumber: job.number, next: "confirmed", clientSecret: null };
  if (!stripeConfigured()) {
    const fin = await finalizeBooking(jobId, { actor: null, sendMagicLink: true });
    return fin.ok
      ? { ok: true, jobId, jobNumber: job.number, next: "confirmed", clientSecret: null }
      : fail("finalize_failed", fin.error);
  }
  const clientSecret = await attachSetupIntent(
    jobId,
    job.client.id,
    job.bookingKey!,
    job.client.email ?? "",
    job.client.displayName,
    job.client.phone ?? undefined,
  );
  return { ok: true, jobId, jobNumber: job.number, next: "pay", clientSecret };
}

async function attachSetupIntent(
  jobId: string,
  clientId: string,
  key: string,
  email: string,
  name: string,
  phone?: string,
): Promise<string> {
  const s = stripe();
  const client = await db.client.findUniqueOrThrow({
    where: { id: clientId },
    select: { stripeCustomerId: true },
  });
  let customerId = client.stripeCustomerId;
  if (!customerId) {
    const customer = await s.customers.create(
      { email, name, phone, metadata: { clientId } },
      { idempotencyKey: `cus-${clientId}` },
    );
    customerId = customer.id;
    await db.client.updateMany({
      where: { id: clientId, stripeCustomerId: null },
      data: { stripeCustomerId: customerId },
    });
  }
  const job = await db.job.findUniqueOrThrow({
    where: { id: jobId },
    select: { stripeSetupIntentId: true },
  });
  const intent = job.stripeSetupIntentId
    ? await s.setupIntents.retrieve(job.stripeSetupIntentId)
    : await s.setupIntents.create(
        {
          customer: customerId,
          usage: "off_session",
          automatic_payment_methods: { enabled: true },
          metadata: { jobId, bookingKey: key, clientId },
        },
        { idempotencyKey: `seti-${key}` },
      );
  if (!job.stripeSetupIntentId)
    await db.job.update({ where: { id: jobId }, data: { stripeSetupIntentId: intent.id } });
  if (!intent.client_secret) throw new Error("SetupIntent has no client secret");
  return intent.client_secret;
}

function minutesOfDay(at: Date): number {
  const [h, m] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(at)
    .split(":")
    .map(Number);
  return h! * 60 + m!;
}

const TERMS_WORDING = "I agree to the booking terms, cancellation policy and privacy policy.";
const SMS_WORDING = "Text me booking confirmations and reminders.";
const MARKETING_WORDING = "Email me occasional offers and cleaning tips. Unsubscribe anytime.";

async function recordConsents(
  tx: Prisma.TransactionClient,
  a: {
    userId: string;
    clientId: string;
    contactId: string;
    email: string;
    phone: string;
    smsOptIn: boolean;
    marketingOptIn: boolean;
  },
  ctx: Ctx,
) {
  const base = {
    action: "GRANTED" as const,
    userId: a.userId,
    clientId: a.clientId,
    contactId: a.contactId,
    email: a.email.toLowerCase(),
    phone: a.phone,
    source: "booking-wizard",
    ipAddress: ctx.ip ?? null,
    userAgent: ctx.userAgent?.slice(0, 500) ?? null,
  };
  await tx.consentRecord.createMany({
    data: [
      { ...base, type: "TERMS", wording: TERMS_WORDING },
      { ...base, type: "PRIVACY_POLICY", wording: TERMS_WORDING },
      ...(a.smsOptIn
        ? [{ ...base, type: "TRANSACTIONAL_SMS" as const, wording: SMS_WORDING }]
        : []),
      ...(a.marketingOptIn
        ? [{ ...base, type: "MARKETING_EMAIL" as const, wording: MARKETING_WORDING }]
        : []),
    ],
  });
  // Contact.marketingEmail mirrors the latest consent (campaign audiences read it).
  if (a.marketingOptIn)
    await tx.contact.updateMany({
      where: { OR: [{ id: a.contactId }, { email: { equals: a.email, mode: "insensitive" } }] },
      data: { marketingEmail: true, marketingEmailAt: new Date() },
    });
}

export const CONSENT_WORDING = {
  terms: TERMS_WORDING,
  sms: SMS_WORDING,
  marketing: MARKETING_WORDING,
};
