"use server";

/**
 * Booking wizard server actions. Thin: validate/limit, then call services. Every response is a
 * plain serialisable object; money stays in integer cents.
 */
import { cookies } from "next/headers";
import { ATTRIBUTION_COOKIE } from "@/lib/leads";
import { findZone, normalizePostal } from "@/lib/postal";
import type { BookingRequest, QuoteInput } from "@/lib/validation/booking";
import { requestContext } from "@/server/auth/request-context";
import { db } from "@/server/db";
import { getSlotStrip } from "@/server/services/availability";
import { reserveBooking } from "@/server/services/booking";
import { finalizeBooking } from "@/server/services/booking-finalize";
import { captureBookingEmail, joinWaitlist } from "@/server/services/booking-leads";
import { summaryRows } from "@/server/services/booking-notify";
import type { FinalizeResult, ReserveResult } from "@/server/services/booking-types";
import { BookingError, quote } from "@/server/services/pricing";
import { QuoteError } from "@/server/services/pricing-engine";
import { PROMO_MESSAGES } from "@/server/services/pricing-promo";
import { addDaysYmd, torontoYmd } from "@/server/services/pricing-time";
import {
  bookingLookupLimiter,
  bookingSubmitLimiter,
  codeLookupLimiter,
} from "@/server/services/public-form-limits";
import { textArg, uuidArg, ymdArg } from "@/lib/validation/args";

async function lookupAllowed() {
  const { ip } = await requestContext();
  return (await bookingLookupLimiter().consume(`lookup|${ip}`)).allowed;
}

export type PostalResult =
  | { status: "ok"; postal: string; zoneName: string; cityName: string }
  | { status: "outside"; postal: string }
  | { status: "invalid" };

export async function checkPostalAction(raw: string): Promise<PostalResult> {
  const postal = normalizePostal(textArg(raw, 12));
  if (!postal) return { status: "invalid" };
  if (!(await lookupAllowed())) return { status: "invalid" };
  const zones = await db.serviceZone.findMany({
    where: { active: true, deletedAt: null },
    include: { city: { select: { name: true } } },
  });
  const zone = findZone(postal, zones);
  return zone
    ? { status: "ok", postal, zoneName: zone.name, cityName: zone.city.name }
    : { status: "outside", postal };
}

export type QuoteSummary = {
  ok: true;
  serviceName: string;
  rows: { label: string; amountCents: number }[];
  taxCents: number;
  taxRateBps: number;
  totalCents: number;
  recurringTotalCents: number | null;
  durationMinutes: number;
  labourMinutes: number;
  teamSize: number;
  promo: { code: string; applied: boolean; message?: string } | null;
};
export type ActionError = { ok: false; error: string; code?: string };

export async function quoteAction(
  input: QuoteInput,
  email?: string,
): Promise<QuoteSummary | ActionError> {
  if (!(await lookupAllowed()))
    return { ok: false, error: "Too many requests. Please wait a moment." };
  try {
    const { quote: q, service } = await quote(input, { email });
    return {
      ok: true,
      serviceName: service.name,
      rows: summaryRows(q.lines),
      taxCents: q.taxCents,
      taxRateBps: q.taxRateBps,
      totalCents: q.totalCents,
      recurringTotalCents: q.recurringTotalCents,
      durationMinutes: q.durationMinutes,
      labourMinutes: q.labourMinutes,
      teamSize: q.teamSize,
      promo: q.promo
        ? {
            code: q.promo.code,
            applied: q.promo.applied,
            message: q.promo.reason ? PROMO_MESSAGES[q.promo.reason] : undefined,
          }
        : null,
    };
  } catch (err) {
    if (err instanceof BookingError || err instanceof QuoteError)
      return { ok: false, error: err.message, code: err.code };
    console.error("[booking] quote", err);
    return { ok: false, error: "We couldn't price that right now." };
  }
}

export type SlotDay = { date: string; windows: { start: string; label: string }[] };

/** 7-day strip of arrival windows for the priced job (duration and team size from quote()). */
export async function slotsAction(
  input: QuoteInput,
  from?: string,
): Promise<{ ok: true; days: SlotDay[] } | ActionError> {
  if (!(await lookupAllowed()))
    return { ok: false, error: "Too many requests. Please wait a moment." };
  try {
    const { quote: q, zone, service } = await quote({ ...input, windowStart: null });
    if (!zone)
      return { ok: false, error: "We don't serve that postal code yet.", code: "outside_area" };
    const today = torontoYmd(new Date());
    const day = ymdArg(from);
    const start = day && day >= today && day <= addDaysYmd(today, 120) ? day : today;
    const strip = await getSlotStrip({
      zoneId: zone.id,
      from: start,
      days: 7,
      durationMinutes: q.durationMinutes,
      teamSize: q.teamSize,
      requiredSkill: service.requiredSkill,
    });
    return {
      ok: true,
      days: strip.map((d) => ({
        date: d.date,
        windows: d.slots.map((s) => ({ start: s.start.toISOString(), label: s.label })),
      })),
    };
  } catch (err) {
    if (err instanceof BookingError || err instanceof QuoteError)
      return { ok: false, error: err.message, code: err.code };
    console.error("[booking] slots", err);
    return { ok: false, error: "We couldn't load times right now." };
  }
}

export async function reserveAction(request: BookingRequest): Promise<ReserveResult> {
  const ctx = await requestContext();
  if (!(await bookingSubmitLimiter().consume(`reserve|${ctx.ip}`)).allowed) {
    return {
      ok: false,
      code: "rate_limited",
      error: "Too many booking attempts. Please call us to finish booking.",
    };
  }
  return reserveBooking(request, ctx);
}

/** After stripe.confirmSetup succeeds in the browser. The booking key proves it's the same visitor. */
export async function finalizeAction(jobId: string, key: string): Promise<FinalizeResult> {
  if (!(await lookupAllowed()))
    return { ok: false, status: "NOT_FOUND", error: "Too many requests. Please wait a moment." };
  const id = uuidArg(jobId);
  const bookingKey = textArg(key, 100);
  const job = id ? await db.job.findUnique({ where: { id }, select: { bookingKey: true } }) : null;
  if (!job || !bookingKey || job.bookingKey !== bookingKey)
    return { ok: false, status: "NOT_FOUND", error: "Booking not found." };
  return finalizeBooking(id, { actor: null, sendMagicLink: true });
}

export async function captureEmailAction(args: {
  key: string;
  email: string;
  firstName?: string;
  serviceSlug: string;
  resumeQuery: string;
}): Promise<void> {
  if (!(await lookupAllowed())) return;
  const attributionCookie = (await cookies()).get(ATTRIBUTION_COOKIE)?.value ?? null;
  await captureBookingEmail(args, { ...(await requestContext()), attributionCookie }).catch(
    (e: Error) => console.error("[booking] capture email", e.message),
  );
}

export async function waitlistAction(input: {
  postalCode: string;
  firstName: string;
  email: string;
  serviceSlug?: string;
}) {
  return joinWaitlist(input, {
    ...(await requestContext()),
    attributionCookie: (await cookies()).get(ATTRIBUTION_COOKIE)?.value ?? null,
  });
}

/** Step 4 "Check" on a gift card code: validity and balance only. Rate-limited like other lookups. */
export async function checkGiftCardAction(
  code: string,
): Promise<{ ok: true; balanceCents: number } | { ok: false; error: string }> {
  const { ip } = await requestContext();
  if (!(await codeLookupLimiter().consume(`gift|${ip}`)).allowed)
    return { ok: false, error: "Too many attempts. Please try again later." };
  const { checkGiftCard } = await import("@/server/services/marketing/gift-cards");
  const r = await checkGiftCard(textArg(code, 40));
  return r.ok ? { ok: true, balanceCents: r.balanceCents } : r;
}
