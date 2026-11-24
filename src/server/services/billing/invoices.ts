/**
 * Automatic invoicing. billJob() runs after a job is COMPLETED (or CANCELLED with a late fee, or
 * NO_ACCESS → lockout fee). Idempotent under a per-client advisory lock:
 *  - per-job clients (residential): a SENT invoice INV-NNNN right away, job → INVOICED, deposits and
 *    account credit applied, then auto-charge (auto-pay) or the pay-link email, dunning and QBO sync;
 *  - consolidated clients (commercial): lines are appended to the month's DRAFT; finaliseInvoice()
 *    gives it a number on the configured day (worker "invoices.daily") or when the office clicks Finalise.
 */
import "server-only";

import type { InvoiceLineKind, Prisma } from "@prisma/client";

import {
  addDaysUtc,
  balanceOf,
  dbDay,
  invoiceNumber,
  monthOf,
  ymdOf,
} from "@/lib/billing/invoice-math";
import { db } from "@/server/db";
import { stripeConfigured } from "@/server/integrations/stripe";
import { queueSync } from "@/server/services/accounting/sync-queue";
import { logAudit, type AuditActor } from "@/server/services/audit";
import { applyTransition } from "@/server/services/jobs/status";
import { torontoYmd } from "@/server/services/pricing-time";

import { chargeInvoice } from "./charge";
import { scheduleDunning } from "./dunning";
import { sendBillingMessage } from "./notify";
import { applyAccountCredit, applyDeposits, applyJobGiftCards, emitInvoiceEvent } from "./payments";
import {
  getBillingSettings,
  lockClientBilling,
  nextSequence,
  type BillingSettings,
} from "./settings";
import { recalcTotals } from "./totals";

export { recalcTotals };

type Tx = Prisma.TransactionClient;
type LineInput = {
  jobId: string | null;
  serviceId: string | null;
  kind: InvoiceLineKind;
  description: string;
  quantity: number;
  unitPriceCents: number;
  taxable: boolean;
};
export type BillOutcome = {
  status: "issued" | "draft" | "exists" | "skipped";
  invoiceId?: string;
  reason?: string;
};

const jobInclude = {
  client: { select: { id: true, consolidatedBilling: true, paymentTermsDays: true } },
  service: { select: { id: true, name: true, taxable: true } },
  addOns: { include: { addOn: { select: { name: true } } } },
  invoiceLines: {
    where: { invoice: { status: { not: "VOID" as const }, deletedAt: null } },
    select: { invoiceId: true },
  },
} satisfies Prisma.JobInclude;
type BillableJob = Prisma.JobGetPayload<{ include: typeof jobInclude }>;

const visitDay = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);

/** Invoice lines for a job (pure apart from the settings passed in). Empty = nothing to bill. */
export function jobLines(
  job: BillableJob,
  settings: Pick<BillingSettings, "lockoutFeeCents">,
): { lines: LineInput[]; discountCents: number } {
  const ref = `${visitDay(job.windowStart)} (J-${job.number})`;
  const fee = (description: string, cents: number): LineInput => ({
    jobId: job.id,
    serviceId: null,
    kind: "FEE",
    description,
    quantity: 1,
    unitPriceCents: cents,
    taxable: true,
  });
  if (job.status === "CANCELLED")
    return {
      lines:
        job.cancellationFeeCents > 0
          ? [fee(`Late cancellation fee — ${job.service.name}, ${ref}`, job.cancellationFeeCents)]
          : [],
      discountCents: 0,
    };
  if (job.status === "NO_ACCESS") {
    const cents = Math.max(job.cancellationFeeCents, settings.lockoutFeeCents);
    return {
      lines: cents > 0 ? [fee(`Lockout fee (no access) — ${ref}`, cents)] : [],
      discountCents: 0,
    };
  }
  if (!job.billable || job.isReclean) return { lines: [], discountCents: 0 };
  const taxable = job.service.taxable;
  const addOnTotal = job.addOns.reduce((s, a) => s + a.priceCents * a.quantity, 0);
  const splitAddOns = addOnTotal <= job.subtotalCents;
  const lines: LineInput[] = [
    {
      jobId: job.id,
      serviceId: job.serviceId,
      kind: "SERVICE",
      description: `${job.service.name} — ${ref}`,
      quantity: 1,
      unitPriceCents: splitAddOns ? job.subtotalCents - addOnTotal : job.subtotalCents,
      taxable,
    },
    ...(splitAddOns
      ? job.addOns.map((a): LineInput => ({
          jobId: job.id,
          serviceId: job.serviceId,
          kind: "ADDON",
          description: a.addOn.name,
          quantity: a.quantity,
          unitPriceCents: a.priceCents,
          taxable,
        }))
      : []),
  ];
  if (job.surchargeCents)
    lines.push({
      jobId: job.id,
      serviceId: job.serviceId,
      kind: "SERVICE",
      description: "Surcharges (pets, level of dirt, weekend or short notice)",
      quantity: 1,
      unitPriceCents: job.surchargeCents,
      taxable,
    });
  if (job.cancellationFeeCents > 0) lines.push(fee("Late change fee", job.cancellationFeeCents));
  return { lines: lines.filter((l) => l.unitPriceCents !== 0), discountCents: job.discountCents };
}

async function addLines(tx: Tx, invoiceId: string, lines: LineInput[]) {
  const start = await tx.invoiceLine.count({ where: { invoiceId } });
  await tx.invoiceLine.createMany({
    data: lines.map((l, i) => ({
      ...l,
      invoiceId,
      totalCents: l.quantity * l.unitPriceCents,
      sortOrder: start + i,
    })),
  });
}

/** Create or extend the invoice for one job. Safe to call repeatedly (sweeper, webhook, retries). */
export async function billJob(
  jobId: string,
  opts: { now?: Date; actor?: AuditActor } = {},
): Promise<BillOutcome> {
  const now = opts.now ?? new Date();
  const actor = opts.actor ?? "system";
  const settings = await getBillingSettings();
  const job = await db.job.findUnique({ where: { id: jobId }, include: jobInclude });
  if (!job || job.deletedAt) return { status: "skipped", reason: "not found" };
  if (job.invoiceLines.length)
    return { status: "exists", invoiceId: job.invoiceLines[0]!.invoiceId };
  if (!["COMPLETED", "CANCELLED", "NO_ACCESS"].includes(job.status))
    return { status: "skipped", reason: `status ${job.status}` };
  const { lines, discountCents } = jobLines(job, settings);
  if (!lines.length) return { status: "skipped", reason: "nothing billable" };

  const result = await db.$transaction(async (tx): Promise<BillOutcome> => {
    await lockClientBilling(tx, job.clientId);
    const again = await tx.invoiceLine.findFirst({
      where: { jobId, invoice: { status: { not: "VOID" }, deletedAt: null } },
      select: { invoiceId: true },
    });
    if (again) return { status: "exists", invoiceId: again.invoiceId };
    const today = torontoYmd(now);
    const terms = job.client.paymentTermsDays;
    const company = settings.company;

    if (job.client.consolidatedBilling) {
      const month = monthOf(ymdOf(job.serviceDate));
      let draft = await tx.invoice.findFirst({
        where: {
          clientId: job.clientId,
          status: "DRAFT",
          periodStart: dbDay(month.start),
          deletedAt: null,
        },
        select: { id: true },
      });
      draft ??= await tx.invoice.create({
        data: {
          number: `DRAFT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          clientId: job.clientId,
          status: "DRAFT",
          issueDate: dbDay(month.end),
          dueDate: dbDay(addDaysUtc(month.end, terms)),
          periodStart: dbDay(month.start),
          periodEnd: dbDay(month.end),
          subtotalCents: 0,
          taxCents: 0,
          totalCents: 0,
          taxRateBps: settings.taxRateBps,
          hstNumber: company.hstNumber ?? null,
        },
        select: { id: true },
      });
      await addLines(tx, draft.id, lines);
      if (discountCents)
        await tx.invoice.update({
          where: { id: draft.id },
          data: { discountCents: { increment: discountCents } },
        });
      await recalcTotals(tx, draft.id);
      await logAudit(
        {
          actor,
          action: "UPDATE",
          entity: "Invoice",
          entityId: draft.id,
          after: { addedJob: job.number, lines: lines.length },
        },
        tx,
      );
      return { status: "draft", invoiceId: draft.id };
    }

    const number = invoiceNumber(await nextSequence(tx, "invoice"));
    const inv = await tx.invoice.create({
      data: {
        number,
        clientId: job.clientId,
        status: "SENT",
        issueDate: dbDay(today),
        dueDate: dbDay(addDaysUtc(today, terms)),
        subtotalCents: 0,
        discountCents,
        taxCents: 0,
        totalCents: 0,
        taxRateBps: settings.taxRateBps,
        hstNumber: company.hstNumber ?? null,
        sentAt: now,
        promoId: job.promoId,
      },
      select: { id: true },
    });
    await addLines(tx, inv.id, lines);
    await recalcTotals(tx, inv.id);
    await settleOnIssue(tx, inv.id, [job.id], actor, now);
    await logAudit(
      {
        actor,
        action: "CREATE",
        entity: "Invoice",
        entityId: inv.id,
        after: { number, jobNumber: job.number, auto: true },
      },
      tx,
    );
    return { status: "issued", invoiceId: inv.id };
  });
  if (result.status === "issued") await afterIssue(result.invoiceId!, { now, actor });
  return result;
}

/** Jobs → INVOICED and linked; deposits and account credit applied. */
async function settleOnIssue(
  tx: Tx,
  invoiceId: string,
  jobIds: string[],
  actor: AuditActor,
  now: Date,
) {
  const jobs = await tx.job.findMany({
    where: { id: { in: jobIds } },
    select: { id: true, status: true },
  });
  for (const j of jobs) {
    await tx.job.update({ where: { id: j.id }, data: { invoiceId } });
    if (j.status === "COMPLETED")
      await applyTransition(
        tx,
        j.id,
        "INVOICED",
        actor && typeof actor === "object" ? { kind: "user", id: actor.id } : { kind: "system" },
        { at: now, metadata: { invoiceId } },
      );
  }
  await applyDeposits(tx, invoiceId, jobIds);
  await applyAccountCredit(tx, invoiceId, actor);
  await applyJobGiftCards(tx, invoiceId, jobIds, actor);
}

/** After an invoice is issued: charge auto-pay clients (or email the pay link), plan dunning, sync. */
export async function afterIssue(invoiceId: string, opts: { now?: Date; actor?: AuditActor } = {}) {
  try {
    const [inv, settings] = await Promise.all([
      db.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
        select: {
          clientId: true,
          totalCents: true,
          amountPaidCents: true,
          creditedCents: true,
          dueDate: true,
          client: { select: { autoPay: true } },
        },
      }),
      getBillingSettings(),
    ]);
    let emailed = false;
    if (
      balanceOf(inv) > 0 &&
      inv.client.autoPay &&
      settings.autoChargeOnIssue &&
      stripeConfigured()
    ) {
      const r = await chargeInvoice(invoiceId, {
        reason: "issue",
        actor: opts.actor,
        now: opts.now,
      });
      emailed = !["no_card", "not_configured", "error", "nothing_due"].includes(r.outcome);
    }
    if (!emailed) await sendBillingMessage(invoiceId, "issued");
    await scheduleDunning(invoiceId);
    await queueSync("Client", inv.clientId);
    await queueSync("Invoice", invoiceId);
    await emitInvoiceEvent("invoice.created", invoiceId);
    await emitInvoiceEvent("invoice.paid", invoiceId); // auto-pay / credit may have settled it already
  } catch (err) {
    console.error(`[billing] afterIssue ${invoiceId} failed: ${(err as Error).message}`); // the invoice exists; the sweep/office can retry
  }
}

/** DRAFT → SENT with the next number (monthly consolidated invoices or office drafts). */
export async function finaliseInvoice(
  invoiceId: string,
  opts: { now?: Date; actor?: AuditActor } = {},
): Promise<{ ok: true; number: string } | { ok: false; error: string }> {
  const now = opts.now ?? new Date();
  const actor = opts.actor ?? "system";
  const r = await db.$transaction(async (tx) => {
    const inv = await tx.invoice.findUnique({
      where: { id: invoiceId },
      select: {
        id: true,
        status: true,
        clientId: true,
        client: { select: { paymentTermsDays: true } },
        lines: { select: { jobId: true } },
      },
    });
    if (!inv || inv.status !== "DRAFT")
      return { ok: false as const, error: "Only drafts can be finalised." };
    if (!inv.lines.length) return { ok: false as const, error: "The draft has no lines." };
    await lockClientBilling(tx, inv.clientId);
    const today = torontoYmd(now);
    const number = invoiceNumber(await nextSequence(tx, "invoice"));
    await tx.invoice.update({
      where: { id: invoiceId },
      data: {
        number,
        status: "SENT",
        issueDate: dbDay(today),
        dueDate: dbDay(addDaysUtc(today, inv.client.paymentTermsDays)),
        sentAt: now,
      },
    });
    await recalcTotals(tx, invoiceId);
    await settleOnIssue(
      tx,
      invoiceId,
      [...new Set(inv.lines.map((l) => l.jobId).filter((x): x is string => Boolean(x)))],
      actor,
      now,
    );
    await logAudit(
      {
        actor,
        action: "UPDATE",
        entity: "Invoice",
        entityId: invoiceId,
        after: { status: "SENT", number },
      },
      tx,
    );
    return { ok: true as const, number };
  });
  if (r.ok) await afterIssue(invoiceId, { now, actor });
  return r;
}

/** Worker: on the configured day, finalise every monthly draft whose period has ended. */
export async function finaliseMonthlyDrafts(now = new Date(), force = false) {
  const settings = await getBillingSettings();
  const today = torontoYmd(now);
  if (!force && Number(today.slice(8)) !== settings.monthlyInvoiceDay) return 0;
  const drafts = await db.invoice.findMany({
    where: { status: "DRAFT", periodEnd: { lt: dbDay(today) }, deletedAt: null },
    select: { id: true },
  });
  let n = 0;
  for (const d of drafts) if ((await finaliseInvoice(d.id, { now })).ok) n++;
  return n;
}

/** Safety net (worker every 15 min): bill finished jobs that slipped through (crash, Redis down). */
export async function billPendingJobs(now = new Date(), limit = 100) {
  const jobs = await db.job.findMany({
    where: {
      deletedAt: null,
      updatedAt: {
        lt: new Date(now.getTime() - 2 * 60_000),
        gt: new Date(now.getTime() - 7 * 86_400_000),
      },
      invoiceLines: { none: { invoice: { status: { not: "VOID" } } } },
      OR: [
        { status: "COMPLETED", billable: true, isReclean: false },
        { status: "CANCELLED", cancellationFeeCents: { gt: 0 } },
        { status: "NO_ACCESS" },
      ],
    },
    select: { id: true },
    take: limit,
  });
  let billed = 0;
  for (const j of jobs)
    if (["issued", "draft"].includes((await billJob(j.id, { now })).status)) billed++;
  return billed;
}

/** Called right after a status change commits. Never throws (the visit/transition already succeeded). */
export async function billAfterTransition(jobId: string, to: string) {
  if (!["COMPLETED", "CANCELLED", "NO_ACCESS"].includes(to)) return;
  try {
    await billJob(jobId);
  } catch (err) {
    console.error(
      `[billing] billJob ${jobId} failed (the sweep retries): ${(err as Error).message}`,
    );
  }
}
