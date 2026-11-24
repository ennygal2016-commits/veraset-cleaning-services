/**
 * Payment bookkeeping shared by the portal, the pay link, the office and the Stripe webhook:
 * Stripe customers, recomputing an invoice from its money (pure invoiceStatus), manual payments
 * (e-Transfer / cheque / cash), account credit and gift cards. Every write is audited.
 */
import "server-only";

import type { PaymentMethod, Prisma } from "@prisma/client";

import {
  balanceOf,
  coverable,
  invoiceStatus,
  ymdOf,
  type InvoiceStatusValue,
} from "@/lib/billing/invoice-math";
import { db } from "@/server/db";
import { stripe, type Stripe } from "@/server/integrations/stripe";
import { queueSync } from "@/server/services/accounting/sync-queue";
import { logAudit, type AuditActor } from "@/server/services/audit";
import { applyTransition } from "@/server/services/jobs/status";
import { torontoYmd } from "@/server/services/pricing-time";

type Tx = Prisma.TransactionClient;
export const COUNTED: ("SUCCEEDED" | "PARTIALLY_REFUNDED" | "REFUNDED")[] = [
  "SUCCEEDED",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
];

/** The client's Stripe Customer, created once (idempotent per client). */
export async function ensureStripeCustomer(clientId: string): Promise<string> {
  const client = await db.client.findUniqueOrThrow({
    where: { id: clientId },
    select: { stripeCustomerId: true, email: true, displayName: true, phone: true },
  });
  if (client.stripeCustomerId) return client.stripeCustomerId;
  const customer = await stripe().customers.create(
    {
      email: client.email ?? undefined,
      name: client.displayName,
      phone: client.phone ?? undefined,
      metadata: { clientId },
    },
    { idempotencyKey: `cus-${clientId}` },
  );
  await db.client.updateMany({
    where: { id: clientId, stripeCustomerId: null },
    data: { stripeCustomerId: customer.id },
  });
  return (
    await db.client.findUniqueOrThrow({
      where: { id: clientId },
      select: { stripeCustomerId: true },
    })
  ).stripeCustomerId!;
}

/**
 * Re-derives amountPaid (payments − refunds), creditedCents (applied credit notes) and the status.
 * When the invoice becomes PAID its jobs move INVOICED → PAID. Pass a transaction to stay atomic.
 */
export async function recomputeInvoice(
  invoiceId: string,
  tx: Tx | typeof db = db,
  now = new Date(),
) {
  const inv = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      status: true,
      totalCents: true,
      dueDate: true,
      paidAt: true,
      payments: {
        where: { status: { in: COUNTED } },
        select: {
          amountCents: true,
          refunds: { where: { status: "SUCCEEDED" }, select: { amountCents: true } },
        },
      },
      creditNotes: { where: { status: "APPLIED" }, select: { amountCents: true, taxCents: true } },
      jobs: { where: { status: "INVOICED" }, select: { id: true } },
    },
  });
  const grossPaidCents = inv.payments.reduce((s, p) => s + p.amountCents, 0);
  const refundedCents = inv.payments.reduce(
    (s, p) => s + p.refunds.reduce((r, x) => r + x.amountCents, 0),
    0,
  );
  const creditedCents = inv.creditNotes.reduce((s, c) => s + c.amountCents + c.taxCents, 0);
  const status = invoiceStatus(
    inv.status as InvoiceStatusValue,
    { totalCents: inv.totalCents, grossPaidCents, refundedCents, creditedCents },
    ymdOf(inv.dueDate),
    torontoYmd(now),
  );
  const paid = grossPaidCents - refundedCents;
  await tx.invoice.update({
    where: { id: invoiceId },
    data: {
      amountPaidCents: paid,
      creditedCents,
      status,
      paidAt: status === "PAID" ? (inv.paidAt ?? now) : status === "REFUNDED" ? inv.paidAt : null,
    },
  });
  const becamePaid = status === "PAID" && inv.status !== "PAID";
  if (becamePaid)
    for (const j of inv.jobs)
      await applyTransition(
        tx as Tx,
        j.id,
        "PAID",
        { kind: "system" },
        { at: now, metadata: { invoiceId } },
      );
  return {
    paid,
    creditedCents,
    status,
    becamePaid,
    balanceCents: balanceOf({ totalCents: inv.totalCents, amountPaidCents: paid, creditedCents }),
  };
}

/** Mark a Stripe PaymentIntent's Payment row as succeeded (idempotent) and update its invoice. */
export async function recordSucceededIntent(pi: Stripe.PaymentIntent, actor: AuditActor) {
  const payment = await db.payment.findUnique({ where: { processorId: pi.id } });
  if (!payment) return null;
  if (
    payment.status !== "SUCCEEDED" &&
    !["REFUNDED", "PARTIALLY_REFUNDED"].includes(payment.status)
  ) {
    await db.$transaction(async (tx) => {
      const { count } = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: ["PENDING", "FAILED", "REQUIRES_ACTION"] } },
        data: { status: "SUCCEEDED", receivedAt: new Date(pi.created * 1000), failureReason: null },
      });
      if (!count) return;
      await logAudit(
        {
          actor,
          action: "UPDATE",
          entity: "Payment",
          entityId: payment.id,
          after: { status: "SUCCEEDED", amountCents: payment.amountCents },
        },
        tx,
      );
      if (payment.invoiceId) await recomputeInvoice(payment.invoiceId, tx);
    });
    await queueSync("Payment", payment.id);
    if (payment.invoiceId) await emitInvoiceEvent("invoice.paid", payment.invoiceId);
  }
  return payment;
}

const MANUAL_METHODS = ["INTERAC", "CHEQUE", "CASH"] as const;
export type ManualPaymentInput = {
  invoiceId: string;
  method: (typeof MANUAL_METHODS)[number];
  amountCents: number;
  reference: string;
  receivedOn?: string;
};
export type BillingResult = { ok: true; id?: string } | { ok: false; error: string };

/** Office records an e-Transfer, cheque or cash payment (partial allowed, never more than the balance). */
export async function recordManualPayment(
  actor: { id: string },
  input: ManualPaymentInput,
  ctx: { ip?: string | null; userAgent?: string | null } = {},
): Promise<BillingResult> {
  if (!MANUAL_METHODS.includes(input.method))
    return { ok: false, error: "Choose e-Transfer, cheque or cash." };
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0)
    return { ok: false, error: "Enter an amount above $0." };
  if ((input.method === "INTERAC" || input.method === "CHEQUE") && !input.reference.trim())
    return {
      ok: false,
      error:
        input.method === "CHEQUE" ? "Enter the cheque number." : "Enter the e-Transfer reference.",
    };
  const received =
    input.receivedOn && /^\d{4}-\d{2}-\d{2}$/.test(input.receivedOn)
      ? new Date(`${input.receivedOn}T17:00:00Z`)
      : new Date();
  if (received.getTime() > Date.now() + 86_400_000)
    return { ok: false, error: "The received date can't be in the future." };
  const r = await db.$transaction(async (tx) => {
    const inv = await tx.invoice.findFirst({
      where: { id: input.invoiceId, deletedAt: null },
      select: {
        id: true,
        clientId: true,
        status: true,
        totalCents: true,
        amountPaidCents: true,
        creditedCents: true,
      },
    });
    if (!inv) return { ok: false as const, error: "Invoice not found." };
    if (!["SENT", "PARTIAL", "OVERDUE"].includes(inv.status))
      return { ok: false as const, error: "Only open invoices take payments." };
    const balance = balanceOf(inv);
    if (input.amountCents > balance)
      return {
        ok: false as const,
        error: `That's more than the balance of $${(balance / 100).toFixed(2)}.`,
      };
    const p = await tx.payment.create({
      data: {
        invoiceId: inv.id,
        clientId: inv.clientId,
        amountCents: input.amountCents,
        method: input.method as PaymentMethod,
        status: "SUCCEEDED",
        reference: input.reference.trim().slice(0, 120) || null,
        receivedAt: received,
        createdById: actor.id,
      },
    });
    await logAudit(
      {
        actor,
        action: "CREATE",
        entity: "Payment",
        entityId: p.id,
        after: {
          invoiceId: inv.id,
          method: input.method,
          amountCents: input.amountCents,
          reference: p.reference,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    await recomputeInvoice(inv.id, tx);
    return { ok: true as const, id: p.id };
  });
  if (r.ok) {
    await queueSync("Payment", r.id);
    await emitInvoiceEvent("invoice.paid", input.invoiceId);
  }
  return r;
}

/** Uses the client's account credit on an open invoice (inside the issuing transaction). Returns cents applied. */
export async function applyAccountCredit(
  tx: Tx,
  invoiceId: string,
  actor: AuditActor = "system",
): Promise<number> {
  const inv = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      id: true,
      clientId: true,
      totalCents: true,
      amountPaidCents: true,
      creditedCents: true,
      status: true,
      client: { select: { creditBalanceCents: true } },
    },
  });
  if (!["SENT", "PARTIAL", "OVERDUE"].includes(inv.status)) return 0;
  const amount = coverable(balanceOf(inv), inv.client.creditBalanceCents);
  if (!amount) return 0;
  const { count } = await tx.client.updateMany({
    where: { id: inv.clientId, creditBalanceCents: { gte: amount } },
    data: { creditBalanceCents: { decrement: amount } },
  });
  if (!count) return 0;
  const p = await tx.payment.create({
    data: {
      invoiceId,
      clientId: inv.clientId,
      amountCents: amount,
      method: "ACCOUNT_CREDIT",
      status: "SUCCEEDED",
      reference: "Account credit",
      receivedAt: new Date(),
    },
  });
  await logAudit(
    {
      actor,
      action: "CREATE",
      entity: "Payment",
      entityId: p.id,
      after: { invoiceId, method: "ACCOUNT_CREDIT", amountCents: amount },
    },
    tx,
  );
  await recomputeInvoice(invoiceId, tx);
  return amount;
}

/** Deposits taken at booking (Payment.isDeposit, no invoice yet) for these jobs move onto the invoice. */
export async function applyDeposits(tx: Tx, invoiceId: string, jobIds: string[]): Promise<number> {
  if (!jobIds.length) return 0;
  const deposits = await tx.payment.findMany({
    where: { jobId: { in: jobIds }, invoiceId: null, isDeposit: true, status: "SUCCEEDED" },
    select: { id: true, amountCents: true },
  });
  for (const d of deposits) await tx.payment.update({ where: { id: d.id }, data: { invoiceId } });
  if (deposits.length) await recomputeInvoice(invoiceId, tx);
  return deposits.reduce((s, d) => s + d.amountCents, 0);
}

/**
 * Applies up to the card's balance to an open invoice inside `tx` (guarded decrement against races).
 * Returns cents applied (0 when the card is unusable or nothing is due).
 */
export async function applyGiftCardTx(
  tx: Tx,
  invoiceId: string,
  cardId: string,
  actor: AuditActor,
  now = new Date(),
): Promise<number> {
  const [inv, card] = await Promise.all([
    tx.invoice.findFirst({
      where: { id: invoiceId, deletedAt: null },
      select: {
        id: true,
        clientId: true,
        status: true,
        totalCents: true,
        amountPaidCents: true,
        creditedCents: true,
      },
    }),
    tx.giftCard.findUnique({ where: { id: cardId } }),
  ]);
  if (!inv || !["SENT", "PARTIAL", "OVERDUE"].includes(inv.status)) return 0;
  if (
    !card ||
    card.status !== "ACTIVE" ||
    card.balanceCents <= 0 ||
    (card.expiresAt && card.expiresAt <= now)
  )
    return 0;
  const amount = coverable(balanceOf(inv), card.balanceCents);
  if (!amount) return 0;
  const { count } = await tx.giftCard.updateMany({
    where: { id: card.id, balanceCents: { gte: amount }, status: "ACTIVE" },
    data: { balanceCents: { decrement: amount } },
  });
  if (!count) return 0;
  if (card.balanceCents === amount)
    await tx.giftCard.update({ where: { id: card.id }, data: { status: "REDEEMED" } });
  const p = await tx.payment.create({
    data: {
      invoiceId,
      clientId: inv.clientId,
      amountCents: amount,
      method: "GIFT_CARD",
      status: "SUCCEEDED",
      giftCardId: card.id,
      reference: `Gift card …${card.code.slice(-4)}`,
      receivedAt: now,
      createdById: actor && typeof actor === "object" ? actor.id : null,
    },
  });
  await logAudit(
    {
      actor,
      action: "CREATE",
      entity: "Payment",
      entityId: p.id,
      after: {
        invoiceId,
        method: "GIFT_CARD",
        amountCents: amount,
        giftCard: `…${card.code.slice(-4)}`,
      },
    },
    tx,
  );
  await recomputeInvoice(invoiceId, tx, now);
  return amount;
}

/** Gift cards entered at checkout (Job.giftCardId) are applied when the visit's invoice is issued. */
export async function applyJobGiftCards(
  tx: Tx,
  invoiceId: string,
  jobIds: string[],
  actor: AuditActor = "system",
): Promise<number> {
  if (!jobIds.length) return 0;
  const cards = await tx.job.findMany({
    where: { id: { in: jobIds }, giftCardId: { not: null } },
    select: { giftCardId: true },
  });
  let total = 0;
  for (const id of new Set(cards.map((c) => c.giftCardId!)))
    total += await applyGiftCardTx(tx, invoiceId, id, actor);
  return total;
}

/** Gift card redemption against an open invoice (office drawer). */
export async function redeemGiftCard(
  actor: { id: string },
  invoiceId: string,
  rawCode: string,
  now = new Date(),
): Promise<BillingResult & { appliedCents?: number }> {
  const code = rawCode.trim().toUpperCase();
  if (!code) return { ok: false, error: "Enter the gift card code." };
  const r = await db.$transaction(async (tx) => {
    const [inv, card] = await Promise.all([
      tx.invoice.findFirst({ where: { id: invoiceId, deletedAt: null }, select: { status: true } }),
      tx.giftCard.findUnique({ where: { code } }),
    ]);
    if (!inv || !["SENT", "PARTIAL", "OVERDUE"].includes(inv.status))
      return { ok: false as const, error: "Only open invoices can take a gift card." };
    if (!card || card.status !== "ACTIVE" || card.balanceCents <= 0)
      return { ok: false as const, error: "That gift card isn't valid or has no balance." };
    if (card.expiresAt && card.expiresAt <= now)
      return { ok: false as const, error: "That gift card has expired." };
    const applied = await applyGiftCardTx(tx, invoiceId, card.id, actor, now);
    if (!applied) return { ok: false as const, error: "The gift card balance changed. Try again." };
    const p = await tx.payment.findFirst({
      where: { invoiceId, giftCardId: card.id },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    return { ok: true as const, id: p!.id, appliedCents: applied };
  });
  if (r.ok) {
    await queueSync("Payment", r.id!);
    await emitInvoiceEvent("invoice.paid", invoiceId);
  }
  return r;
}

/** Outgoing webhooks for invoices (ids and money only). invoice.paid fires once, right after it's paid. */
export async function emitInvoiceEvent(
  event: "invoice.created" | "invoice.paid",
  invoiceId: string,
) {
  const inv = await db.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      number: true,
      status: true,
      clientId: true,
      totalCents: true,
      amountPaidCents: true,
      creditedCents: true,
      issueDate: true,
      dueDate: true,
      paidAt: true,
    },
  });
  if (!inv) return;
  if (
    event === "invoice.paid" &&
    (inv.status !== "PAID" || !inv.paidAt || Date.now() - inv.paidAt.getTime() > 120_000)
  )
    return;
  if (event === "invoice.paid") {
    // A referred friend's first paid clean releases both referral credits (idempotent; the hourly sweep is the safety net).
    const { qualifyReferral } = await import("@/server/services/marketing/referrals");
    await qualifyReferral(inv.clientId, { invoiceId: inv.id }).catch((err: Error) =>
      console.warn(`[referrals] ${inv.id}: ${err.message}`),
    );
  }
  const { emitEvent } = await import("@/server/services/notify/webhooks-out");
  await emitEvent(event, {
    invoiceId: inv.id,
    number: inv.number,
    status: inv.status,
    clientId: inv.clientId,
    totalCents: inv.totalCents,
    paidCents: inv.amountPaidCents,
    creditedCents: inv.creditedCents,
    currency: "CAD",
    issueDate: inv.issueDate.toISOString().slice(0, 10),
    dueDate: inv.dueDate.toISOString().slice(0, 10),
    paidAt: inv.paidAt?.toISOString() ?? null,
  });
}
