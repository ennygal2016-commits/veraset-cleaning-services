/**
 * Online booking, step 2 of 2: finalize (idempotent — called by the browser after confirmSetup, by
 * the confirmation page after a redirect, and by the setup_intent.succeeded webhook; only the first
 * call wins the REQUESTED → CONFIRMED transition and sends notifications).
 */
import "server-only";

import { pct } from "@/lib/money";

import {
  cardlessBookingAllowed,
  stripe,
  stripeConfigured,
  type Stripe,
} from "@/server/integrations/stripe";
import { cancelAbandonedReminders, HOLD_MINUTES } from "@/server/jobs/queues";
import { db } from "@/server/db";

import type { AuditActor } from "./audit";
import { applyTransition, TransitionError } from "./jobs/status";
import { sendBookingConfirmation, sendSignInLink } from "./booking-notify";
import { emitJobEvent } from "./notify/job-events";
import type { FinalizeResult } from "./booking-types";

export async function finalizeBooking(
  jobId: string,
  opts: { actor: AuditActor; sendMagicLink?: boolean },
): Promise<FinalizeResult> {
  const job = await db.job.findUnique({
    where: { id: jobId },
    include: { client: { select: { id: true, email: true, stripeCustomerId: true } } },
  });
  if (!job) return { ok: false, status: "NOT_FOUND", error: "Booking not found." };
  if (job.status !== "REQUESTED") {
    return job.status === "CANCELLED"
      ? { ok: false, status: job.status, error: "This booking was cancelled." }
      : { ok: true, status: "CONFIRMED", jobId };
  }

  let paymentMethod: string | null = null;
  if (job.stripeSetupIntentId) {
    const intent = await stripe().setupIntents.retrieve(job.stripeSetupIntentId);
    if (intent.status !== "succeeded")
      return { ok: false, status: intent.status, error: "Your card hasn't been confirmed yet." };
    paymentMethod =
      typeof intent.payment_method === "string"
        ? intent.payment_method
        : (intent.payment_method?.id ?? null);
  } else if (stripeConfigured() || !cardlessBookingAllowed()) {
    return {
      ok: false,
      status: "REQUESTED",
      error: "A card on file is required to confirm this booking.",
    };
  }

  const won = await db.$transaction(async (tx) => {
    // Idempotent: browser, confirmation page and webhook may all get here; only one transition wins.
    const current = await tx.job.findUnique({ where: { id: jobId }, select: { status: true } });
    if (current?.status !== "REQUESTED") return false;
    try {
      await applyTransition(
        tx,
        jobId,
        "CONFIRMED",
        opts.actor && typeof opts.actor === "object"
          ? { kind: "user", id: opts.actor.id }
          : {
              kind:
                opts.actor === "webhook"
                  ? "webhook"
                  : opts.actor === "worker"
                    ? "worker"
                    : "system",
            },
        { metadata: { cardOnFile: Boolean(paymentMethod) } },
      );
    } catch (err) {
      if (err instanceof TransitionError) return false;
      throw err;
    }
    if (job.promoId)
      await tx.promo.update({
        where: { id: job.promoId },
        data: { redemptionCount: { increment: 1 } },
      });
    if (paymentMethod && job.client.stripeCustomerId)
      await tx.client.update({ where: { id: job.clientId }, data: { autoPay: true } });
    return true;
  });
  if (!won) return { ok: true, status: "CONFIRMED", jobId };

  if (paymentMethod && job.client.stripeCustomerId) {
    await stripe()
      .customers.update(job.client.stripeCustomerId, {
        invoice_settings: { default_payment_method: paymentMethod },
      })
      .catch((e: Error) => console.error("[booking] default payment method", e.message));
    await takeDeposit(job, paymentMethod).catch((e: Error) =>
      console.error("[booking] deposit", e.message),
    );
  }
  if (job.bookingKey) {
    await cancelAbandonedReminders(job.bookingKey);
    // They finished after all: the abandoned-booking lead is retired (not a lost sale).
    await db.lead.updateMany({
      where: { bookingKey: job.bookingKey, deletedAt: null, convertedAt: null },
      data: { deletedAt: new Date(), clientId: job.clientId },
    });
  }
  await sendBookingConfirmation(jobId).catch((e: Error) =>
    console.error("[booking] confirmation", e.message),
  );
  await emitJobEvent("booking.confirmed", jobId);
  if (opts.sendMagicLink && job.client.email)
    await sendSignInLink(job.client.email).catch((e: Error) =>
      console.error("[booking] magic link", e.message),
    );
  return { ok: true, status: "CONFIRMED", jobId };
}

type DepositPolicy = {
  mode?: "card_on_file" | "deposit" | "preauth";
  depositBps?: number;
  depositCents?: number;
  preauthCents?: number;
};

/** Settings "policy.deposit": card_on_file (default, no charge), deposit (charge now) or preauth (hold). */
async function takeDeposit(
  job: {
    id: string;
    clientId: string;
    bookingKey: string | null;
    totalCents: number;
    client: { stripeCustomerId: string | null };
  },
  paymentMethod: string,
) {
  const row = await db.setting.findUnique({ where: { key: "policy.deposit" } });
  const policy = (row?.value ?? {}) as DepositPolicy;
  if (policy.mode !== "deposit" && policy.mode !== "preauth") return;
  // Deposit = a % of the booking total (Settings → Policies) or, for older settings, a fixed amount.
  const amount =
    policy.mode === "deposit"
      ? policy.depositBps
        ? pct(job.totalCents, policy.depositBps)
        : (policy.depositCents ?? policy.preauthCents ?? 0)
      : (policy.preauthCents ?? 0);
  if (!Number.isInteger(amount) || amount <= 0) return;

  let intent: Stripe.PaymentIntent | null = null;
  let failure: string | null = null;
  try {
    intent = await stripe().paymentIntents.create(
      {
        amount,
        currency: "cad",
        customer: job.client.stripeCustomerId!,
        payment_method: paymentMethod,
        off_session: true,
        confirm: true,
        capture_method: policy.mode === "preauth" ? "manual" : "automatic",
        description: `Booking deposit (job ${job.id})`,
        metadata: { jobId: job.id, clientId: job.clientId, kind: "deposit" },
      },
      { idempotencyKey: `dep-${job.bookingKey ?? job.id}` },
    );
  } catch (err) {
    const e = err as Stripe.errors.StripeError;
    failure = e.message;
    intent = (e.payment_intent as Stripe.PaymentIntent | undefined) ?? null;
  }
  if (!intent) return;
  await db.payment.upsert({
    where: { processorId: intent.id },
    create: {
      clientId: job.clientId,
      amountCents: amount,
      method: "CARD",
      status: intent.status === "succeeded" ? "SUCCEEDED" : failure ? "FAILED" : "PENDING",
      processor: "stripe",
      processorId: intent.id,
      isDeposit: true,
      failureReason: failure,
      receivedAt: intent.status === "succeeded" ? new Date() : null,
    },
    update: {},
  });
}

/** Worker: release a REQUESTED hold whose card was never confirmed (or finalize if it was). */
export async function releaseHold(
  jobId: string,
  now = new Date(),
): Promise<"released" | "finalized" | "kept"> {
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "REQUESTED") return "kept";
  if (now.getTime() - job.createdAt.getTime() < HOLD_MINUTES * 60_000) return "kept";
  if (job.stripeSetupIntentId) {
    const intent = await stripe().setupIntents.retrieve(job.stripeSetupIntentId);
    if (intent.status === "succeeded")
      return (await finalizeBooking(jobId, { actor: "worker" })).ok ? "finalized" : "kept";
    if (intent.status !== "canceled")
      await stripe()
        .setupIntents.cancel(intent.id)
        .catch(() => undefined);
  }
  try {
    await db.$transaction((tx) =>
      applyTransition(
        tx,
        jobId,
        "CANCELLED",
        { kind: "worker" },
        { reason: "Card not confirmed — booking hold expired", at: now },
      ),
    );
  } catch (err) {
    if (err instanceof TransitionError) return "kept";
    throw err;
  }
  if (job.planId)
    await db.recurringPlan.update({
      where: { id: job.planId },
      data: { status: "ENDED", endDate: job.serviceDate },
    });
  return "released";
}
