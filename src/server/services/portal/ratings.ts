/**
 * Rating a completed clean: 1–5 stars, tag chips, comment, optional tip.
 * ≤ 3 stars opens a RECLEAN ticket (channel RATING, high priority) and emails the office.
 * 5 stars returns the Google review link from Settings ("reviews.google").
 */
import "server-only";

import { z } from "zod";

import { db } from "@/server/db";
import { stripe, stripeConfigured } from "@/server/integrations/stripe";
import { logAudit } from "@/server/services/audit";
import { requestGoogleReview } from "@/server/services/marketing/reviews";
import { notifyLowRating } from "@/server/services/notify/office-events";

import { isUuid } from "./bookings";
import { REPORTABLE } from "./reports";
import { jobWhere, type PortalScope } from "./scope-where";
import { ticketSlaDue } from "./support";

export const POSITIVE_TAGS = [
  "On time",
  "Spotless kitchen",
  "Sparkling bathrooms",
  "Friendly team",
  "Great attention to detail",
  "Respectful of my home",
] as const;
export const NEGATIVE_TAGS = [
  "Missed areas",
  "Arrived late",
  "Rushed",
  "Something damaged",
  "Communication",
] as const;
const TAGS = new Set<string>([...POSITIVE_TAGS, ...NEGATIVE_TAGS]);

export const ratingSchema = z.object({
  rating: z.number().int().min(1).max(5),
  tags: z
    .array(z.string())
    .max(8)
    .transform((t) => [...new Set(t.filter((x) => TAGS.has(x)))]),
  comment: z.string().trim().max(2000).optional().default(""),
  tipCents: z.number().int().min(0).max(20_000).default(0),
  /** "You may publish my review on your website" — required before the office can publish it. */
  publishConsent: z.boolean().optional().default(false),
});
export type RatingInput = z.input<typeof ratingSchema>;

export const RATING_WINDOW_DAYS = 30;

type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
export type RatingResult =
  | {
      ok: true;
      ticketNumber: number | null;
      googleReviewUrl: string | null;
      tip: "none" | "charged" | "pending" | "failed";
    }
  | { ok: false; error: string };

export async function submitRating(
  scope: PortalScope,
  jobId: string,
  raw: RatingInput,
  ctx: Ctx = {},
): Promise<RatingResult> {
  const parsed = ratingSchema.safeParse(raw);
  if (!parsed.success || !isUuid(jobId))
    return { ok: false, error: "Choose a rating from 1 to 5 stars." };
  const { rating, tags, comment, tipCents, publishConsent } = parsed.data;
  const now = ctx.now ?? new Date();
  const job = await db.job.findFirst({
    where: jobWhere(scope, { id: jobId, status: { in: [...REPORTABLE] } }),
    include: {
      client: { select: { displayName: true, stripeCustomerId: true } },
      property: { select: { id: true, line1: true, cityId: true } },
      service: { select: { name: true } },
      assignments: { select: { staffId: true } },
    },
  });
  if (!job) return { ok: false, error: "You can rate a clean once it's completed." };
  if (job.ratedAt) return { ok: false, error: "You've already rated this clean. Thank you!" };
  const completed = job.completedAt ?? job.windowEnd;
  if (now.getTime() - completed.getTime() > RATING_WINDOW_DAYS * 86_400_000)
    return {
      ok: false,
      error: "Ratings close 30 days after the clean. Please contact us instead.",
    };

  const low = rating <= 3;
  const created = await db.$transaction(async (tx) => {
    const { count } = await tx.job.updateMany({
      where: { id: job.id, ratedAt: null },
      data: { rating, ratingTags: tags, ratingComment: comment || null, ratedAt: now },
    });
    if (!count) return null;
    await tx.review.create({
      data: {
        source: "INTERNAL",
        status: "PENDING", // moderated before it can appear on the website
        rating,
        body: comment || tags.join(", ") || `${rating}-star rating`,
        authorName: shortName(job.client.displayName),
        publishConsent: publishConsent && Boolean(comment),
        jobId: job.id,
        clientId: scope.clientId,
        serviceId: job.serviceId,
        cityId: job.property.cityId,
        reviewedAt: now,
      },
    });
    let ticket: { id: string; number: number } | undefined;
    if (low) {
      ticket = await tx.ticket.create({
        data: {
          type: "RECLEAN",
          channel: "RATING",
          priority: "HIGH",
          status: "OPEN",
          subject: `${rating}-star rating — J-${job.number}`,
          clientId: scope.clientId,
          propertyId: job.propertyId,
          jobId: job.id,
          staffId: job.assignments[0]?.staffId ?? null,
          slaDueAt: await ticketSlaDue("HIGH", now, tx, "RECLEAN"),
          lastMessageAt: now,
          createdById: scope.userId,
          messages: {
            create: {
              authorType: "CLIENT",
              authorId: scope.userId,
              body: [`Rating: ${rating}/5`, tags.length ? `Tags: ${tags.join(", ")}` : "", comment]
                .filter(Boolean)
                .join("\n\n"),
            },
          },
        },
      });
      await logAudit(
        {
          actor: { id: scope.userId },
          action: "CREATE",
          entity: "Ticket",
          entityId: ticket.id,
          after: { type: "RECLEAN", channel: "RATING", jobId: job.id },
        },
        tx,
      );
    }
    await logAudit(
      {
        actor: { id: scope.userId },
        action: "UPDATE",
        entity: "Job",
        entityId: job.id,
        after: { rating, tags, tipCents },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return { ticket };
  });
  if (!created) return { ok: false, error: "You've already rated this clean. Thank you!" };
  const ticketNumber = created.ticket?.number ?? null;

  if (low) {
    await notifyLowRating({
      ticketId: created.ticket!.id,
      jobId: job.id,
      jobNumber: job.number,
      client: job.client.displayName,
      stars: rating,
      comment: [comment, tags.length ? `(${tags.join(", ")})` : ""].filter(Boolean).join(" "),
    });
  }
  const tip =
    tipCents > 0 && scope.canBilling
      ? await chargeTip(job.id, scope.clientId, job.client.stripeCustomerId, tipCents)
      : "none";
  // 5 stars: Google review link (emailed, and shown on the page) — at most once per client per 90 days.
  const googleReviewUrl =
    rating === 5
      ? await requestGoogleReview(
          { clientId: scope.clientId, jobId: job.id, rating, service: job.service.name },
          now,
        ).catch(() => null)
      : null;
  return { ok: true, ticketNumber, googleReviewUrl, tip };
}

async function chargeTip(
  jobId: string,
  clientId: string,
  customerId: string | null,
  amount: number,
): Promise<"charged" | "pending" | "failed"> {
  await db.job.update({ where: { id: jobId }, data: { tipCents: amount } });
  if (!stripeConfigured() || !customerId) {
    await db.payment.create({
      data: {
        clientId,
        jobId,
        amountCents: amount,
        method: "CARD",
        status: "PENDING",
        isTip: true,
        failureReason: "No card on file — the office will collect",
      },
    });
    return "pending";
  }
  try {
    const customer = await stripe().customers.retrieve(customerId);
    const pm = !("deleted" in customer) ? customer.invoice_settings.default_payment_method : null;
    if (!pm) throw new Error("No default card");
    const intent = await stripe().paymentIntents.create(
      {
        amount,
        currency: "cad",
        customer: customerId,
        payment_method: typeof pm === "string" ? pm : pm.id,
        off_session: true,
        confirm: true,
        description: `Tip for your team (job ${jobId})`,
        metadata: { jobId, clientId, kind: "tip" },
      },
      { idempotencyKey: `tip-${jobId}` },
    );
    await db.payment.create({
      data: {
        clientId,
        jobId,
        amountCents: amount,
        method: "CARD",
        status: intent.status === "succeeded" ? "SUCCEEDED" : "PENDING",
        processor: "stripe",
        processorId: intent.id,
        isTip: true,
        receivedAt: intent.status === "succeeded" ? new Date() : null,
      },
    });
    return intent.status === "succeeded" ? "charged" : "pending";
  } catch (err) {
    await db.payment.create({
      data: {
        clientId,
        jobId,
        amountCents: amount,
        method: "CARD",
        status: "FAILED",
        isTip: true,
        failureReason: (err as Error).message.slice(0, 300),
      },
    });
    return "failed";
  }
}

/** "Priya Shah" → "Priya S." for review attribution. */
export function shortName(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]!.toUpperCase()}.` : (first ?? "Client");
}
