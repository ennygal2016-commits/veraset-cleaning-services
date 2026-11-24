/**
 * Stripe webhook processing. Each event is stored once in WebhookEvent (unique provider+externalId);
 * redeliveries of a processed event are acknowledged without re-running side effects.
 */
import "server-only";

import { Prisma } from "@prisma/client";

import { db } from "@/server/db";
import type { Stripe } from "@/server/integrations/stripe";

import { logAudit } from "./audit";
import { recomputeInvoice, recordSucceededIntent } from "./billing/payments";
import { finalizeBooking } from "./booking-finalize";

export type WebhookOutcome = "processed" | "duplicate" | "ignored";

export const HANDLED_EVENTS = [
  "setup_intent.succeeded",
  "payment_intent.succeeded",
  "payment_intent.payment_failed",
  "charge.refunded",
] as const;

export async function processStripeEvent(event: Stripe.Event): Promise<WebhookOutcome> {
  const record = await claim(event);
  if (!record) return "duplicate";
  try {
    const handled = await dispatch(event);
    await db.webhookEvent.update({
      where: { id: record.id },
      data: { status: handled ? "PROCESSED" : "IGNORED", processedAt: new Date(), error: null },
    });
    return handled ? "processed" : "ignored";
  } catch (err) {
    await db.webhookEvent.update({
      where: { id: record.id },
      data: { status: "FAILED", error: (err as Error).message.slice(0, 1000) },
    });
    throw err; // 500 → Stripe retries with backoff
  }
}

/** Store the event; returns null when it was already processed (or ignored). Failed ones retry. */
async function claim(event: Stripe.Event) {
  const data = {
    provider: "STRIPE" as const,
    externalId: event.id,
    type: event.type,
    payload: event as unknown as Prisma.InputJsonValue,
    attempts: 1,
  };
  try {
    return await db.webhookEvent.create({ data });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    const existing = await db.webhookEvent.findUniqueOrThrow({
      where: { provider_externalId: { provider: "STRIPE", externalId: event.id } },
    });
    if (existing.status === "PROCESSED" || existing.status === "IGNORED") return null;
    return db.webhookEvent.update({
      where: { id: existing.id },
      data: { attempts: { increment: 1 }, status: "RECEIVED" },
    });
  }
}

async function dispatch(event: Stripe.Event): Promise<boolean> {
  switch (event.type) {
    case "setup_intent.succeeded": {
      const intent = event.data.object;
      const job = await db.job.findUnique({
        where: { stripeSetupIntentId: intent.id },
        select: { id: true },
      });
      if (!job) return false;
      const result = await finalizeBooking(job.id, { actor: "webhook" });
      if (!result.ok && result.status !== "CANCELLED")
        throw new Error(`finalize failed: ${result.error}`);
      return true;
    }
    case "payment_intent.succeeded": {
      // Gift cards bought online carry metadata.kind = "gift_card"; everything else is an invoice/tip payment.
      if (event.data.object.metadata?.kind === "gift_card") {
        const { finalizeGiftCard } = await import("@/server/services/marketing/gift-cards");
        const r = await finalizeGiftCard(event.data.object.metadata.giftCardId ?? "", {
          paymentIntentId: event.data.object.id,
        });
        if (!r.ok) throw new Error(`gift card finalize failed: ${r.error}`);
        return true;
      }
      // Updates the Payment and, for invoice payments, the invoice's amount paid and status.
      await recordSucceededIntent(event.data.object, "webhook");
      return true;
    }
    case "payment_intent.payment_failed": {
      const pi = event.data.object;
      const reason = pi.last_payment_error?.message?.slice(0, 500) ?? "Payment failed";
      const { count } = await db.payment.updateMany({
        where: { processorId: pi.id, status: "PENDING" },
        data: { status: "FAILED", failureReason: reason },
      });
      if (count) await audit("Payment", pi.id, { status: "FAILED", reason });
      return true;
    }
    case "charge.refunded": {
      const charge = event.data.object;
      const piId =
        typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : charge.payment_intent?.id;
      if (!piId) return false;
      const payment = await db.payment.findUnique({ where: { processorId: piId } });
      if (!payment) return false;
      const full = charge.amount_refunded >= charge.amount;
      await db.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: full ? "REFUNDED" : "PARTIALLY_REFUNDED" },
        });
        for (const r of charge.refunds?.data ?? []) {
          await tx.refund.upsert({
            where: { processorId: r.id },
            create: {
              paymentId: payment.id,
              amountCents: r.amount,
              reason: r.reason ?? null,
              status:
                r.status === "succeeded"
                  ? "SUCCEEDED"
                  : r.status === "failed"
                    ? "FAILED"
                    : "PENDING",
              processorId: r.id,
              refundedAt: new Date(r.created * 1000),
            },
            update: {
              status:
                r.status === "succeeded"
                  ? "SUCCEEDED"
                  : r.status === "failed"
                    ? "FAILED"
                    : "PENDING",
            },
          });
        }
      });
      if (payment.invoiceId) await recomputeInvoice(payment.invoiceId);
      await audit("Payment", payment.id, {
        status: full ? "REFUNDED" : "PARTIALLY_REFUNDED",
        amountRefunded: charge.amount_refunded,
      });
      return true;
    }
    default:
      return false;
  }
}

const audit = (entity: string, entityId: string, after: Record<string, unknown>) =>
  logAudit({ actor: "webhook", action: "UPDATE", entity, entityId, after });
