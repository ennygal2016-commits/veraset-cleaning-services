/**
 * Money going back: refunds (Stripe for cards, recorded for e-Transfer/cheque/cash, back to the
 * balance for account credit and gift cards), credit notes (CN-NNNN, applied to an invoice or held
 * as account credit), voiding, and promo codes on an open invoice. All audited, QBO-synced.
 */
import "server-only";

import { balanceOf, creditNoteNumber, splitInclusive } from "@/lib/billing/invoice-math";
import { formatCents } from "@/lib/money";
import { db } from "@/server/db";
import { stripe, stripeConfigured } from "@/server/integrations/stripe";
import { queueSync } from "@/server/services/accounting/sync-queue";
import { logAudit } from "@/server/services/audit";
import { applyTransition } from "@/server/services/jobs/status";
import { applyPromo, PROMO_MESSAGES } from "@/server/services/pricing-promo";

import { COUNTED, recomputeInvoice, type BillingResult } from "./payments";
import { nextSequence } from "./settings";
import { recalcTotals } from "./totals";

type Actor = { id: string };
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };

export type RefundInput = {
  paymentId: string;
  amountCents: number;
  reason: string;
  creditNote: boolean;
};

export async function refundPayment(
  actor: Actor,
  input: RefundInput,
  ctx: Ctx = {},
): Promise<BillingResult> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0)
    return { ok: false, error: "Enter an amount above $0." };
  if (input.reason.trim().length < 3) return { ok: false, error: "Give a reason for the refund." };
  const p = await db.payment.findUnique({
    where: { id: input.paymentId },
    include: {
      refunds: { where: { status: { in: ["SUCCEEDED", "PENDING"] } } },
      invoice: { select: { id: true, taxRateBps: true, clientId: true } },
    },
  });
  if (!p || !COUNTED.includes(p.status as (typeof COUNTED)[number]))
    return { ok: false, error: "Only received payments can be refunded." };
  const refundable = p.amountCents - p.refunds.reduce((s, r) => s + r.amountCents, 0);
  if (input.amountCents > refundable)
    return {
      ok: false,
      error: `At most ${formatCents(refundable)} can be refunded on this payment.`,
    };

  let processorId: string | null = null;
  let status: "SUCCEEDED" | "PENDING" = "SUCCEEDED";
  if (p.method === "CARD") {
    if (
      !stripeConfigured() ||
      !p.processorId?.startsWith("pi_") ||
      p.processorId.startsWith("pi_seed_")
    )
      return {
        ok: false,
        error:
          "This card payment can't be refunded through Stripe here. Refund it in the Stripe dashboard.",
      };
    try {
      const r = await stripe().refunds.create(
        {
          payment_intent: p.processorId,
          amount: input.amountCents,
          reason: "requested_by_customer",
          metadata: { paymentId: p.id, invoiceId: p.invoiceId ?? "" },
        },
        { idempotencyKey: `refund-${p.id}-${refundable}-${input.amountCents}` },
      );
      processorId = r.id;
      if (r.status === "failed" || r.status === "canceled")
        return { ok: false, error: "Stripe declined the refund." };
      status = r.status === "succeeded" ? "SUCCEEDED" : "PENDING";
    } catch (err) {
      return { ok: false, error: `Stripe: ${(err as Error).message}` };
    }
  }

  const now = ctx.now ?? new Date();
  const out = await db.$transaction(async (tx) => {
    const refund = await tx.refund.upsert({
      where: { processorId: processorId ?? `local-${crypto.randomUUID()}` },
      create: {
        paymentId: p.id,
        amountCents: input.amountCents,
        reason: input.reason.trim().slice(0, 300),
        status,
        processorId,
        refundedAt: status === "SUCCEEDED" ? now : null,
        createdById: actor.id,
      },
      update: {},
    });
    const full = input.amountCents === refundable;
    await tx.payment.update({
      where: { id: p.id },
      data: { status: full ? "REFUNDED" : "PARTIALLY_REFUNDED" },
    });
    if (p.method === "ACCOUNT_CREDIT")
      await tx.client.update({
        where: { id: p.clientId },
        data: { creditBalanceCents: { increment: input.amountCents } },
      });
    if (p.method === "GIFT_CARD" && p.giftCardId)
      await tx.giftCard.update({
        where: { id: p.giftCardId },
        data: { balanceCents: { increment: input.amountCents }, status: "ACTIVE" },
      });
    let creditNoteId: string | null = null;
    if (input.creditNote && p.invoice) {
      const split = splitInclusive(input.amountCents, p.invoice.taxRateBps);
      const cn = await tx.creditNote.create({
        data: {
          number: creditNoteNumber(await nextSequence(tx, "credit_note")),
          clientId: p.clientId,
          invoiceId: p.invoice.id,
          ...split,
          reason: input.reason.trim().slice(0, 300),
          status: "APPLIED",
          appliedAt: now,
          createdById: actor.id,
        },
      });
      creditNoteId = cn.id;
    }
    await logAudit(
      {
        actor,
        action: "CREATE",
        entity: "Refund",
        entityId: refund.id,
        after: {
          paymentId: p.id,
          method: p.method,
          amountCents: input.amountCents,
          creditNote: Boolean(creditNoteId),
        },
        reason: input.reason,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    if (p.invoiceId) await recomputeInvoice(p.invoiceId, tx, now);
    return { refundId: refund.id, creditNoteId };
  });
  // The RefundReceipt already reverses the sale (and HST) in QuickBooks; pushing its credit note as a
  // CreditMemo too would count the reduction twice, so only stand-alone credit notes are synced.
  await queueSync("Refund", out.refundId);
  await (
    await import("@/server/services/notify/webhooks-out")
  ).emitEvent("payment.refunded", {
    refundId: out.refundId,
    paymentId: p.id,
    invoiceId: p.invoiceId,
    clientId: p.clientId,
    amountCents: input.amountCents,
    currency: "CAD",
    method: p.method,
    creditNote: Boolean(out.creditNoteId),
  });
  return { ok: true, id: out.refundId };
}

export type CreditNoteInput = {
  clientId: string;
  invoiceId?: string | null;
  amountCents: number;
  reason: string;
  target: "invoice" | "account";
};

/** Credit note for a tax-inclusive amount: applied to an open invoice, or added to the account credit. */
export async function issueCreditNote(
  actor: Actor,
  input: CreditNoteInput,
  ctx: Ctx = {},
): Promise<BillingResult> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0)
    return { ok: false, error: "Enter an amount above $0." };
  if (input.reason.trim().length < 3) return { ok: false, error: "Give a reason for the credit." };
  const now = ctx.now ?? new Date();
  const r = await db.$transaction(async (tx) => {
    const inv = input.invoiceId
      ? await tx.invoice.findFirst({
          where: { id: input.invoiceId, clientId: input.clientId, deletedAt: null },
          select: {
            id: true,
            status: true,
            taxRateBps: true,
            totalCents: true,
            amountPaidCents: true,
            creditedCents: true,
          },
        })
      : null;
    if (input.invoiceId && !inv) return { ok: false as const, error: "Invoice not found." };
    if (input.target === "invoice") {
      if (!inv || !["SENT", "PARTIAL", "OVERDUE"].includes(inv.status))
        return {
          ok: false as const,
          error: "Credit notes apply to open invoices. Use account credit instead.",
        };
      if (input.amountCents > balanceOf(inv))
        return {
          ok: false as const,
          error: `That's more than the balance of ${formatCents(balanceOf(inv))}.`,
        };
    }
    const split = splitInclusive(input.amountCents, inv?.taxRateBps ?? 1300);
    const cn = await tx.creditNote.create({
      data: {
        number: creditNoteNumber(await nextSequence(tx, "credit_note")),
        clientId: input.clientId,
        invoiceId: inv?.id ?? null,
        ...split,
        reason: input.reason.trim().slice(0, 300),
        status: input.target === "invoice" ? "APPLIED" : "ISSUED",
        appliedAt: input.target === "invoice" ? now : null,
        createdById: actor.id,
      },
    });
    if (input.target === "account")
      await tx.client.update({
        where: { id: input.clientId },
        data: { creditBalanceCents: { increment: input.amountCents } },
      });
    await logAudit(
      {
        actor,
        action: "CREATE",
        entity: "CreditNote",
        entityId: cn.id,
        after: {
          number: cn.number,
          amountCents: input.amountCents,
          target: input.target,
          invoiceId: inv?.id,
        },
        reason: input.reason,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    if (inv && input.target === "invoice") await recomputeInvoice(inv.id, tx, now);
    return { ok: true as const, id: cn.id };
  });
  if (r.ok) await queueSync("CreditNote", r.id);
  return r;
}

/** Void an invoice with no money on it. Its jobs go back to Completed and are not billed again automatically. */
export async function voidInvoice(
  actor: Actor,
  invoiceId: string,
  reason: string,
  ctx: Ctx = {},
): Promise<BillingResult> {
  if (reason.trim().length < 3) return { ok: false, error: "Give a reason for voiding." };
  const now = ctx.now ?? new Date();
  const r = await db.$transaction(async (tx) => {
    const inv = await tx.invoice.findFirst({
      where: { id: invoiceId, deletedAt: null },
      select: {
        id: true,
        number: true,
        status: true,
        amountPaidCents: true,
        creditedCents: true,
        jobs: { select: { id: true, status: true } },
        lines: { select: { jobId: true } },
      },
    });
    if (!inv) return { ok: false as const, error: "Invoice not found." };
    if (["VOID", "PAID", "REFUNDED"].includes(inv.status))
      return { ok: false as const, error: "Paid, refunded or void invoices can't be voided." };
    if (inv.amountPaidCents > 0 || inv.creditedCents > 0)
      return { ok: false as const, error: "Refund or reverse the payments and credits first." };
    await tx.invoice.update({
      where: { id: invoiceId },
      data: { status: "VOID", voidedAt: now, notes: `Voided: ${reason.trim().slice(0, 300)}` },
    });
    const jobIds = [
      ...new Set(inv.lines.map((l) => l.jobId).filter((x): x is string => Boolean(x))),
    ];
    for (const j of inv.jobs)
      if (j.status === "INVOICED")
        await applyTransition(
          tx,
          j.id,
          "COMPLETED",
          { kind: "user", id: actor.id },
          { reason: `Invoice ${inv.number} voided`, at: now },
        );
    if (jobIds.length)
      await tx.job.updateMany({
        where: { id: { in: jobIds } },
        data: { invoiceId: null, billable: false },
      });
    await logAudit(
      {
        actor,
        action: "UPDATE",
        entity: "Invoice",
        entityId: invoiceId,
        before: { status: inv.status },
        after: { status: "VOID", jobsMadeNonBillable: jobIds.length },
        reason,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return { ok: true as const, id: invoiceId, wasDraft: inv.status === "DRAFT" };
  });
  if (r.ok && !r.wasDraft) await queueSync("Invoice", invoiceId);
  return r.ok ? { ok: true, id: invoiceId } : r;
}

/** Promo code on a draft or open invoice (one per invoice); the total can't drop below what's been paid. */
export async function applyPromoCode(
  actor: Actor,
  invoiceId: string,
  rawCode: string,
  ctx: Ctx = {},
): Promise<BillingResult & { discountCents?: number }> {
  const code = rawCode.trim().toUpperCase();
  const now = ctx.now ?? new Date();
  return db
    .$transaction(async (tx) => {
      const inv = await tx.invoice.findFirst({
        where: { id: invoiceId, deletedAt: null },
        select: {
          id: true,
          clientId: true,
          status: true,
          promoId: true,
          subtotalCents: true,
          discountCents: true,
          amountPaidCents: true,
          creditedCents: true,
        },
      });
      if (!inv || !["DRAFT", "SENT", "PARTIAL", "OVERDUE"].includes(inv.status))
        return { ok: false as const, error: "Promo codes only apply to draft or open invoices." };
      if (inv.promoId)
        return { ok: false as const, error: "This invoice already has a promo code." };
      const record = await tx.promo.findUnique({ where: { code } });
      const [used, jobs] = await Promise.all([
        tx.invoice.count({
          where: {
            clientId: inv.clientId,
            promoId: record?.id ?? "00000000-0000-0000-0000-000000000000",
          },
        }),
        tx.job.count({ where: { clientId: inv.clientId, status: { notIn: ["CANCELLED"] } } }),
      ]);
      const services = (
        await tx.invoiceLine.findMany({
          where: { invoiceId, jobId: { not: null } },
          select: { job: { select: { serviceId: true } } },
        })
      ).flatMap((l) => (l.job ? [l.job.serviceId] : []));
      const r = applyPromo(
        { code, record, clientRedemptions: used, isFirstClean: jobs <= 1, serviceIds: services },
        {
          subtotalCents: inv.subtotalCents,
          discountableCents: inv.subtotalCents - inv.discountCents,
          now,
        },
      );
      if (!r.applied) return { ok: false as const, error: PROMO_MESSAGES[r.reason!] };
      await tx.invoice.update({
        where: { id: invoiceId },
        data: { promoId: record!.id, discountCents: { increment: r.discountCents } },
      });
      const after = await recalcTotals(tx, invoiceId);
      const total = (
        await tx.invoice.findUniqueOrThrow({
          where: { id: invoiceId },
          select: { totalCents: true },
        })
      ).totalCents;
      if (total < after.paid + after.creditedCents) throw new Error("promo_below_paid");
      await tx.promo.update({
        where: { id: record!.id },
        data: { redemptionCount: { increment: 1 } },
      });
      await logAudit(
        {
          actor,
          action: "UPDATE",
          entity: "Invoice",
          entityId: invoiceId,
          after: { promo: code, discountCents: r.discountCents },
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        tx,
      );
      return { ok: true as const, id: invoiceId, discountCents: r.discountCents };
    })
    .catch((err: Error) => {
      if (err.message === "promo_below_paid")
        return { ok: false as const, error: "That discount is more than what's still owing." };
      throw err;
    });
}
