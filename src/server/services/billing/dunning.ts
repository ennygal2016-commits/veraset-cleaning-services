/**
 * Dunning. When an invoice is issued, one delayed BullMQ job per reminder (3/7/14 days overdue by
 * default) is queued with a deterministic id; the daily "invoices.daily" sweep covers Redis outages.
 * Every run goes through remindInvoice(), which re-checks the pure dunningStep() — so paid, voided or
 * already-reminded invoices are skipped ("stop when paid") — then retries the card, adds the optional
 * late fee once, and emails + texts the pay link.
 */
import "server-only";

import { dunningSchedule, dunningStep, lateFeeFor } from "@/lib/billing/dunning";
import { balanceOf, dbDay, ymdOf } from "@/lib/billing/invoice-math";
import { formatCents } from "@/lib/money";
import { db } from "@/server/db";
import { enqueue } from "@/server/jobs/queues";
import { logAudit } from "@/server/services/audit";
import { notifyPaymentProblem } from "@/server/services/notify/office-events";
import { torontoYmd } from "@/server/services/pricing-time";

import { chargeInvoice } from "./charge";
import { recalcTotals } from "./totals";
import { sendBillingMessage } from "./notify";
import { getBillingSettings } from "./settings";

export async function scheduleDunning(invoiceId: string, now = new Date()) {
  const [inv, settings] = await Promise.all([
    db.invoice.findUnique({ where: { id: invoiceId }, select: { dueDate: true } }),
    getBillingSettings(),
  ]);
  if (!inv) return 0;
  let queued = 0;
  for (const r of dunningSchedule(ymdOf(inv.dueDate), settings.dunning)) {
    const delay = r.at.getTime() - now.getTime();
    if (delay <= 0) continue;
    if (
      await enqueue(
        "invoice.dunning",
        { invoiceId, step: r.step },
        { jobId: `dunning-${invoiceId}-${r.step}`, delay },
      )
    )
      queued++;
  }
  return queued;
}

export type ReminderOutcome = "sent" | "paid_on_retry" | "skipped";

export async function remindInvoice(
  invoiceId: string,
  now = new Date(),
): Promise<{ outcome: ReminderOutcome; step?: number; lateFeeCents?: number }> {
  const settings = await getBillingSettings();
  const inv = await db.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      number: true,
      status: true,
      dueDate: true,
      reminderCount: true,
      totalCents: true,
      amountPaidCents: true,
      creditedCents: true,
      deletedAt: true,
      client: { select: { autoPay: true, stripeCustomerId: true, displayName: true } },
      lines: { where: { kind: "LATE_FEE" }, select: { id: true } },
    },
  });
  if (!inv || inv.deletedAt) return { outcome: "skipped" };
  const today = torontoYmd(now);
  const step = dunningStep(
    {
      status: inv.status,
      dueYmd: ymdOf(inv.dueDate),
      reminderCount: inv.reminderCount,
      balanceCents: balanceOf(inv),
    },
    today,
    settings.dunning,
  );
  if (!step) return { outcome: "skipped" };

  // Claim the step (two workers can't both send it) and add the late fee in the same transaction.
  const claimed = await db.$transaction(async (tx) => {
    const { count } = await tx.invoice.updateMany({
      where: { id: invoiceId, reminderCount: { lt: step.step } },
      data: {
        reminderCount: step.step,
        lastReminderAt: now,
        ...(inv.status === "SENT" ? { status: "OVERDUE" } : {}),
      },
    });
    if (!count) return null;
    const fee = lateFeeFor(step, balanceOf(inv), inv.lines.length > 0, settings.dunning);
    if (fee > 0) {
      const sort = await tx.invoiceLine.count({ where: { invoiceId } });
      await tx.invoiceLine.create({
        data: {
          invoiceId,
          kind: "LATE_FEE",
          description: `Late payment fee (${step.daysOverdue} days overdue)`,
          quantity: 1,
          unitPriceCents: fee,
          totalCents: fee,
          taxable: false,
          sortOrder: sort,
        },
      });
      await recalcTotals(tx, invoiceId);
    }
    await logAudit(
      {
        actor: "worker",
        action: "UPDATE",
        entity: "Invoice",
        entityId: invoiceId,
        after: { reminder: step.step, daysOverdue: step.daysOverdue, lateFeeCents: fee },
      },
      tx,
    );
    return { fee };
  });
  if (!claimed) return { outcome: "skipped" };

  if (settings.dunning.retryCard && inv.client.autoPay && inv.client.stripeCustomerId) {
    const r = await chargeInvoice(invoiceId, {
      reason: "dunning",
      actor: "worker",
      now,
      notify: false,
    });
    if (r.outcome === "paid") {
      await sendBillingMessage(invoiceId, "receipt");
      return { outcome: "paid_on_retry", step: step.step, lateFeeCents: claimed.fee };
    }
  }
  await sendBillingMessage(invoiceId, "reminder", { step: step.step, sms: settings.dunning.sms });
  if (step.step === settings.dunning.reminderDays.length) {
    await notifyPaymentProblem({
      invoiceId,
      invoiceNumber: inv.number,
      client: inv.client.displayName,
      balance: formatCents(balanceOf(inv) + claimed.fee),
      title: `Final reminder sent: ${inv.number}`,
      detail: `${step.daysOverdue} days overdue. Consider a call before sending it to collections.`,
      dedupe: `${invoiceId}:final`,
    });
  }
  return { outcome: "sent", step: step.step, lateFeeCents: claimed.fee };
}

/** SENT invoices past their due date become OVERDUE (Toronto calendar day). */
export async function markOverdue(now = new Date()) {
  const { count } = await db.invoice.updateMany({
    where: { status: "SENT", dueDate: { lt: dbDay(torontoYmd(now)) }, deletedAt: null },
    data: { status: "OVERDUE" },
  });
  return count;
}

/** Daily sweep: overdue flags, then any reminder that is due (idempotent with the delayed jobs). */
export async function runDunning(now = new Date()) {
  const overdue = await markOverdue(now);
  const open = await db.invoice.findMany({
    where: {
      status: { in: ["OVERDUE", "PARTIAL"] },
      dueDate: { lt: dbDay(torontoYmd(now)) },
      deletedAt: null,
    },
    select: { id: true },
  });
  let sent = 0;
  for (const i of open) if ((await remindInvoice(i.id, now)).outcome !== "skipped") sent++;
  return { overdue, sent };
}

/** Office "Send reminder" (bulk): sends now regardless of the schedule, without counting a step. */
export async function sendManualReminders(actor: { id: string }, invoiceIds: string[]) {
  const open = await db.invoice.findMany({
    where: {
      id: { in: invoiceIds },
      status: { in: ["SENT", "PARTIAL", "OVERDUE"] },
      deletedAt: null,
    },
    select: { id: true, totalCents: true, amountPaidCents: true, creditedCents: true },
  });
  let sent = 0;
  for (const i of open.filter((x) => balanceOf(x) > 0)) {
    const r = await sendBillingMessage(i.id, "reminder", { step: 1 });
    if (r.emails || r.sms) sent++;
    await db.invoice.update({ where: { id: i.id }, data: { lastReminderAt: new Date() } });
    await logAudit({
      actor,
      action: "UPDATE",
      entity: "Invoice",
      entityId: i.id,
      after: { manualReminder: true, emails: r.emails, sms: r.sms },
    });
  }
  return { sent, skipped: invoiceIds.length - sent };
}
