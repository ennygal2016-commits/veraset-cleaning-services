/**
 * Off-session card charges (auto-pay on issue, dunning retries, "Charge card again"). One attempt =
 * one PaymentIntent (idempotency key per invoice + attempt number, so retries of the same attempt never
 * double-charge). 3-D Secure: Stripe answers authentication_required → the payment is REQUIRES_ACTION
 * and the client is emailed (and texted) the pay link, where the bank challenge completes.
 */
import "server-only";

import { balanceOf, isOpen } from "@/lib/billing/invoice-math";
import { formatCents } from "@/lib/money";
import { db } from "@/server/db";
import { stripe, stripeConfigured, type Stripe } from "@/server/integrations/stripe";
import { logAudit, type AuditActor } from "@/server/services/audit";
import { notifyPaymentProblem } from "@/server/services/notify/office-events";

import { sendBillingMessage } from "./notify";
import { recordSucceededIntent } from "./payments";

export type ChargeOutcome =
  | "paid"
  | "processing"
  | "requires_action"
  | "declined"
  | "no_card"
  | "not_configured"
  | "nothing_due"
  | "in_progress"
  | "error";
export type ChargeResult = { outcome: ChargeOutcome; message?: string; paymentIntentId?: string };

/** The customer's default card, else their newest saved card. */
export async function defaultPaymentMethod(customerId: string): Promise<string | null> {
  const customer = await stripe().customers.retrieve(customerId);
  if ("deleted" in customer && customer.deleted) return null;
  const def = (customer as Stripe.Customer).invoice_settings?.default_payment_method;
  if (def) return typeof def === "string" ? def : def.id;
  const list = await stripe().paymentMethods.list({ customer: customerId, type: "card", limit: 1 });
  return list.data[0]?.id ?? null;
}

type StripeishError = {
  type?: string;
  code?: string;
  message?: string;
  decline_code?: string;
  payment_intent?: Stripe.PaymentIntent;
  raw?: { payment_intent?: Stripe.PaymentIntent };
};

export async function chargeInvoice(
  invoiceId: string,
  opts: {
    reason: "issue" | "dunning" | "manual";
    actor?: AuditActor;
    notify?: boolean;
    now?: Date;
  } = { reason: "manual" },
): Promise<ChargeResult> {
  const now = opts.now ?? new Date();
  const actor = opts.actor ?? "system";
  const notify = opts.notify !== false;
  if (!stripeConfigured())
    return { outcome: "not_configured", message: "Card payments aren't set up (no Stripe keys)." };
  const inv = await db.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      number: true,
      status: true,
      totalCents: true,
      amountPaidCents: true,
      creditedCents: true,
      chargeAttempts: true,
      clientId: true,
      client: { select: { stripeCustomerId: true } },
    },
  });
  if (!inv || !isOpen(inv.status)) return { outcome: "nothing_due" };
  const balance = balanceOf(inv);
  if (balance <= 0) return { outcome: "nothing_due" };
  const inFlight = await db.payment.findFirst({
    where: {
      invoiceId,
      processor: "stripe",
      status: "PENDING",
      createdAt: { gt: new Date(now.getTime() - 10 * 60_000) },
    },
    select: { id: true },
  });
  if (inFlight) return { outcome: "in_progress", message: "A card payment is already processing." };
  const customer = inv.client.stripeCustomerId;
  const pm = customer ? await defaultPaymentMethod(customer) : null;
  if (!customer || !pm) return { outcome: "no_card", message: "No saved card on file." };

  const attempt = inv.chargeAttempts + 1;
  await db.invoice.update({
    where: { id: invoiceId },
    data: { chargeAttempts: attempt, lastChargeAt: now },
  });
  const base = {
    invoiceId,
    clientId: inv.clientId,
    amountCents: balance,
    method: "CARD" as const,
    processor: "stripe",
  };
  try {
    const pi = await stripe().paymentIntents.create(
      {
        amount: balance,
        currency: "cad",
        customer,
        payment_method: pm,
        off_session: true,
        confirm: true,
        description: `Invoice ${inv.number}`,
        metadata: {
          invoiceId,
          clientId: inv.clientId,
          kind: "invoice",
          attempt: String(attempt),
          reason: opts.reason,
        },
      },
      { idempotencyKey: `charge-${invoiceId}-${attempt}` },
    );
    await db.payment.upsert({
      where: { processorId: pi.id },
      create: {
        ...base,
        processorId: pi.id,
        status: pi.status === "requires_action" ? "REQUIRES_ACTION" : "PENDING",
      },
      update: {},
    });
    await logAudit({
      actor,
      action: "CREATE",
      entity: "Payment",
      entityId: invoiceId,
      after: { charge: opts.reason, attempt, amountCents: balance, stripeStatus: pi.status },
    });
    if (pi.status === "succeeded") {
      await recordSucceededIntent(pi, actor);
      await db.invoice.update({ where: { id: invoiceId }, data: { lastChargeError: null } });
      if (notify) await sendBillingMessage(invoiceId, "receipt", { amountCents: balance });
      return { outcome: "paid", paymentIntentId: pi.id };
    }
    if (pi.status === "requires_action") {
      if (notify) await sendBillingMessage(invoiceId, "auth_required");
      return { outcome: "requires_action", paymentIntentId: pi.id };
    }
    return { outcome: "processing", paymentIntentId: pi.id };
  } catch (raw) {
    const err = raw as StripeishError;
    if (err.type !== "StripeCardError") {
      await db.invoice.update({
        where: { id: invoiceId },
        data: { lastChargeError: (err.message ?? "Stripe error").slice(0, 300) },
      });
      return { outcome: "error", message: err.message ?? "Stripe error" };
    }
    const pi = err.payment_intent ?? err.raw?.payment_intent;
    const needsAuth = err.code === "authentication_required";
    const reason = (err.message ?? "Card declined").slice(0, 300);
    if (pi?.id) {
      await db.payment.upsert({
        where: { processorId: pi.id },
        create: {
          ...base,
          processorId: pi.id,
          status: needsAuth ? "REQUIRES_ACTION" : "FAILED",
          failureReason: reason,
        },
        update: { status: needsAuth ? "REQUIRES_ACTION" : "FAILED", failureReason: reason },
      });
    }
    await db.invoice.update({
      where: { id: invoiceId },
      data: {
        lastChargeError: needsAuth ? "Waiting for the client to authenticate (3-D Secure)" : reason,
      },
    });
    await logAudit({
      actor,
      action: "UPDATE",
      entity: "Invoice",
      entityId: invoiceId,
      after: {
        charge: opts.reason,
        attempt,
        outcome: needsAuth ? "requires_action" : "declined",
        code: err.decline_code ?? err.code,
      },
    });
    if (notify) {
      await sendBillingMessage(invoiceId, needsAuth ? "auth_required" : "declined", {
        reason: needsAuth ? undefined : reason,
      });
      if (!needsAuth)
        await notifyPaymentProblem({
          invoiceId,
          invoiceNumber: inv.number,
          client:
            (
              await db.client.findUnique({
                where: { id: inv.clientId },
                select: { displayName: true },
              })
            )?.displayName ?? "Client",
          balance: formatCents(balance),
          title: `Card declined: ${inv.number}`,
          detail: reason,
          dedupe: `${invoiceId}:declined:${attempt}`,
        });
    }
    return {
      outcome: needsAuth ? "requires_action" : "declined",
      message: reason,
      paymentIntentId: pi?.id,
    };
  }
}
