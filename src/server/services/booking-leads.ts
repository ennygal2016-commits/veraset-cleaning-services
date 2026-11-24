/** Booking-wizard side doors: waitlist outside service zones, and abandoned-booking reminders. */
import "server-only";

import { env } from "@/env";
import { parseAttribution, type Attribution } from "@/lib/leads";
import { waitlistSchema } from "@/lib/validation/booking";
import { db } from "@/server/db";
import { scheduleAbandonedReminders } from "@/server/jobs/queues";

import { logAudit } from "./audit";
import { leadSlaDueAt } from "./crm/sla";
import { zoneFor } from "./pricing";
import { publicFormLimiter } from "./public-form-limits";

type Ctx = { ip?: string | null; userAgent?: string | null; attributionCookie?: string | null };

const utm = (a: Attribution) => ({
  utmSource: a.utm_source ?? null,
  utmMedium: a.utm_medium ?? null,
  utmCampaign: a.utm_campaign ?? null,
  utmTerm: a.utm_term ?? null,
  utmContent: a.utm_content ?? null,
  referrerUrl: a.referrer ?? null,
});

export const WAITLIST_WORDING = "Email me when Brightnest starts serving my area.";

export async function joinWaitlist(raw: unknown, ctx: Ctx) {
  const parsed = waitlistSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false as const,
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  }
  const d = parsed.data;
  if (!(await publicFormLimiter().consume(`waitlist|${ctx.ip ?? "unknown"}`)).allowed) {
    return {
      ok: false as const,
      error: "Too many requests from your connection. Please try again later.",
    };
  }
  // Someone inside a zone shouldn't be waitlisted — send them back to booking.
  if (await zoneFor(d.postalCode))
    return {
      ok: false as const,
      error: "Good news — we already serve that postal code. Go back to book.",
    };

  const email = d.email.toLowerCase();
  const service = d.serviceSlug
    ? await db.service.findFirst({
        where: { slug: d.serviceSlug, deletedAt: null },
        select: { id: true },
      })
    : null;
  const already = await db.lead.findFirst({
    where: { email, status: "WAITLIST", postalCode: d.postalCode, deletedAt: null },
    select: { id: true },
  });
  if (already) return { ok: true as const, leadId: already.id };

  const lead = await db.lead.create({
    data: {
      status: "WAITLIST",
      source: "WAITLIST",
      firstName: d.firstName,
      email,
      postalCode: d.postalCode,
      serviceId: service?.id ?? null,
      consentToContact: true,
      ipAddress: ctx.ip ?? null,
      slaDueAt: await leadSlaDueAt(new Date()),
      ...utm(parseAttribution(ctx.attributionCookie)),
      landingPage: parseAttribution(ctx.attributionCookie).landing ?? "/book",
    },
  });
  await db.consentRecord.create({
    data: {
      type: "CONTACT_REQUEST",
      action: "GRANTED",
      email,
      source: "booking-waitlist",
      wording: WAITLIST_WORDING,
      ipAddress: ctx.ip ?? null,
      userAgent: ctx.userAgent?.slice(0, 500) ?? null,
    },
  });
  await logAudit({
    actor: null,
    action: "CREATE",
    entity: "Lead",
    entityId: lead.id,
    after: { status: "WAITLIST", postalCode: d.postalCode },
    ip: ctx.ip ?? null,
    userAgent: ctx.userAgent ?? null,
  });
  return { ok: true as const, leadId: lead.id };
}

/**
 * Step 4 captured an email but the booking isn't finished yet: remind at +1 h and +24 h.
 * Both reminders are removed on confirmation, and the worker re-checks before sending.
 */
export async function captureBookingEmail(
  args: {
    key: string;
    email: string;
    firstName?: string;
    serviceSlug: string;
    resumeQuery: string;
  },
  ctx: Ctx = {},
) {
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(args.key)) return;
  const email = args.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return;
  const [service, booked] = await Promise.all([
    db.service.findFirst({
      where: { slug: args.serviceSlug, deletedAt: null },
      select: { id: true, name: true },
    }),
    db.job.findUnique({ where: { bookingKey: args.key }, select: { id: true } }),
  ]);
  if (booked) return;
  await captureAbandonedLead(args, email, service?.id ?? null, ctx);
  const query = new URLSearchParams(args.resumeQuery);
  query.set("step", "3"); // resume at date & time: the slot may have gone
  query.delete("slot");
  await scheduleAbandonedReminders({
    key: args.key,
    email,
    firstName: args.firstName?.trim().slice(0, 60) || undefined,
    serviceName: service?.name ?? "Cleaning",
    resumeUrl: new URL(`/book?${query.toString()}`, env.NEXT_PUBLIC_APP_URL).toString(),
  });
}

/**
 * One NEW lead per booking attempt (keyed by the booking key), source BOOKING_ABANDONED with UTM
 * data. If the visitor finishes the booking, finalizeBooking() retires the lead.
 */
async function captureAbandonedLead(
  args: { key: string; firstName?: string; resumeQuery: string },
  email: string,
  serviceId: string | null,
  ctx: Ctx,
) {
  const q = new URLSearchParams(args.resumeQuery);
  const a = parseAttribution(ctx.attributionCookie);
  const num = (k: string) => (/^\d{1,2}$/.test(q.get(k) ?? "") ? Number(q.get(k)) : null);
  const freq = q.get("freq");
  const existing = await db.lead.findUnique({
    where: { bookingKey: args.key },
    select: { id: true },
  });
  if (existing) {
    await db.lead.update({
      where: { id: existing.id },
      data: {
        email,
        ...(args.firstName?.trim() ? { firstName: args.firstName.trim().slice(0, 60) } : {}),
      },
    });
    return;
  }
  const lead = await db.lead.create({
    data: {
      bookingKey: args.key,
      source: "BOOKING_ABANDONED",
      firstName: args.firstName?.trim().slice(0, 60) || email.split("@")[0]!.slice(0, 60),
      email,
      serviceId,
      postalCode: q.get("postal")?.slice(0, 8) ?? null,
      bedrooms: num("beds"),
      bathrooms: num("baths"),
      frequency:
        freq && ["ONE_TIME", "WEEKLY", "BIWEEKLY", "EVERY_4_WEEKS"].includes(freq)
          ? (freq as "WEEKLY")
          : null,
      consentToContact: false,
      ipAddress: ctx.ip ?? null,
      slaDueAt: await leadSlaDueAt(new Date()),
      ...utm(a),
      landingPage: a.landing ?? "/book",
      message: "Started an online booking but didn't finish.",
      activities: {
        create: { type: "NOTE", body: "Abandoned online booking (email captured at step 4)" },
      },
    },
  });
  await logAudit({
    actor: null,
    action: "CREATE",
    entity: "Lead",
    entityId: lead.id,
    after: { source: "BOOKING_ABANDONED" },
    ip: ctx.ip ?? null,
    userAgent: ctx.userAgent ?? null,
  });
}
