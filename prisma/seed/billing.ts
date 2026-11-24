/** Invoices + payments for completed work, dunning states, a refund/credit note, and payroll periods. */
import type { InvoiceStatus, PrismaClient } from "@prisma/client";

import type { SeedJob } from "./jobs";
import { torontoLabel } from "./jobs";
import { chance, dbDate, int, pick, shiftDay, torontoToday } from "./util";

const SERVICE_LABEL: Record<string, string> = {
  "regular-cleaning": "Regular clean",
  "deep-cleaning": "Deep clean",
  "move-in-move-out-cleaning": "Move-in / move-out clean",
  "airbnb-turnover-cleaning": "Airbnb turnover",
  "post-construction-cleaning": "Post-construction clean",
  "office-cleaning": "Office cleaning",
  "commercial-cleaning": "Commercial cleaning",
};

export async function seedBilling(
  db: PrismaClient,
  jobs: SeedJob[],
  financeUserId: string,
  services: Record<string, string> = {},
) {
  const today = torontoToday();
  let seq = 1;
  // Sequential INV-0001… (the NumberSequence row is set after the loop so live invoicing continues the series).
  const invoiceNumber = () => `INV-${String(seq++).padStart(4, "0")}`;
  const counts: Record<string, number> = {};
  let partialDone = false;
  let overdueSeen = 0;
  let refundDone = false;

  for (const job of jobs.filter((j) => j.status === "INVOICED" || j.status === "PAID")) {
    const commercial = job.clientType === "COMMERCIAL" || job.clientType === "PROPERTY_MANAGER";
    const issueDate = job.serviceDate;
    const dueDate = shiftDay(issueDate, commercial ? 15 : 7);
    const paid = job.status === "PAID";
    let status: InvoiceStatus = paid ? "PAID" : dueDate < today ? "OVERDUE" : "SENT";
    let amountPaid = paid ? job.totalCents : 0;

    // One partially paid invoice so the AR aging report has a PARTIAL row.
    if (status === "OVERDUE") overdueSeen++;
    if (!paid && status === "OVERDUE" && !partialDone && overdueSeen > 2) {
      status = "PARTIAL";
      amountPaid = Math.round(job.totalCents / 2 / 100) * 100;
      partialDone = true;
    }
    const daysOverdue = Math.round(
      (dbDate(today).getTime() - dbDate(dueDate).getTime()) / 86_400_000,
    );
    const reminders = status === "OVERDUE" ? [3, 7, 14].filter((d) => daysOverdue >= d).length : 0;
    const paidAt = paid
      ? new Date((job.completedAt ?? job.windowStart).getTime() + int(1, 72) * 3_600_000)
      : null;

    const invoice = await db.invoice.create({
      data: {
        number: invoiceNumber(),
        clientId: job.clientId,
        status,
        issueDate: dbDate(issueDate),
        dueDate: dbDate(dueDate),
        subtotalCents: job.subtotalCents + job.surchargeCents,
        discountCents: job.discountCents,
        taxCents: job.taxCents,
        totalCents: job.totalCents,
        amountPaidCents: amountPaid,
        hstNumber: "[—]",
        sentAt: new Date(`${issueDate}T22:00:00Z`),
        paidAt,
        reminderCount: reminders,
        lastReminderAt: reminders
          ? new Date(`${shiftDay(dueDate, [3, 7, 14][reminders - 1]!)}T14:00:00Z`)
          : null,
        lines: {
          create: [
            {
              jobId: job.id,
              serviceId: services[job.service] ?? null,
              description: `${SERVICE_LABEL[job.service]} — ${torontoLabel(job.windowStart)} (J-${job.number})`,
              unitPriceCents: job.subtotalCents,
              totalCents: job.subtotalCents,
              sortOrder: 0,
            },
            ...(job.surchargeCents
              ? [
                  {
                    jobId: job.id,
                    serviceId: services[job.service] ?? null,
                    description: "Surcharges (pets / level of dirt / weekend)",
                    unitPriceCents: job.surchargeCents,
                    totalCents: job.surchargeCents,
                    sortOrder: 1,
                  },
                ]
              : []),
          ],
        },
      },
    });
    await db.job.update({ where: { id: job.id }, data: { invoiceId: invoice.id } });
    counts[status] = (counts[status] ?? 0) + 1;

    if (amountPaid > 0) {
      const method = commercial
        ? pick(["INTERAC", "CHEQUE"] as const)
        : chance(0.9)
          ? "CARD"
          : "INTERAC";
      const payment = await db.payment.create({
        data: {
          invoiceId: invoice.id,
          clientId: job.clientId,
          amountCents: amountPaid,
          method,
          status: "SUCCEEDED",
          processor: method === "CARD" ? "stripe" : null,
          processorId: method === "CARD" ? `pi_seed_${invoice.number.replace(/\W/g, "")}` : null,
          reference:
            method === "INTERAC"
              ? `ETR${int(100000, 999999)}`
              : method === "CHEQUE"
                ? `CHQ ${int(1000, 9999)}`
                : null,
          receivedAt: paidAt ?? new Date(),
        },
      });

      // One goodwill refund + credit note on an older card payment.
      if (!refundDone && method === "CARD" && paid && issueDate < shiftDay(today, -10)) {
        const refundCents = 2500;
        await db.refund.create({
          data: {
            paymentId: payment.id,
            amountCents: refundCents,
            reason: "Goodwill — missed baseboards in hallway",
            status: "SUCCEEDED",
            processorId: `re_seed_${int(10000, 99999)}`,
            refundedAt: new Date(),
            createdById: financeUserId,
          },
        });
        await db.payment.update({
          where: { id: payment.id },
          data: { status: "PARTIALLY_REFUNDED" },
        });
        await db.creditNote.create({
          data: {
            number: "CN-0001",
            clientId: job.clientId,
            invoiceId: invoice.id,
            amountCents: 2212,
            taxCents: 288,
            reason: "Goodwill credit — missed area",
            status: "APPLIED",
            appliedAt: new Date(),
            createdById: financeUserId,
          },
        });
        // Refund + matching credit note: cash paid drops, the credit settles the difference (still PAID).
        await db.invoice.update({
          where: { id: invoice.id },
          data: { amountPaidCents: amountPaid - refundCents, creditedCents: 2500 },
        });
        refundDone = true;
      }
    }
  }

  await db.numberSequence.createMany({
    data: [
      { key: "invoice", value: seq - 1 },
      { key: "credit_note", value: refundDone ? 1 : 0 },
    ],
  });
  await seedPayroll(db, today, financeUserId);
  return counts;
}

/** Bi-weekly pay periods: the older one exported, the last one waiting for approval, the current one open. */
async function seedPayroll(db: PrismaClient, today: string, financeUserId: string) {
  // Periods start on Sundays.
  let start = today;
  while (new Date(`${start}T12:00:00Z`).getUTCDay() !== 0) start = shiftDay(start, -1);
  const periods = [
    { start: shiftDay(start, -28), status: "EXPORTED" as const },
    { start: shiftDay(start, -14), status: "OPEN" as const }, // ready to approve and export (Phase 12 demo)
    { start, status: "OPEN" as const },
  ];
  for (const p of periods) {
    const end = shiftDay(p.start, 13);
    const period = await db.payPeriod.create({
      data: {
        startDate: dbDate(p.start),
        endDate: dbDate(end),
        status: p.status,
        lockedAt: p.status === "OPEN" ? null : new Date(`${shiftDay(end, 1)}T15:00:00Z`),
        lockedById: p.status === "OPEN" ? null : financeUserId,
      },
    });
    const { count } = await db.timeEntry.updateMany({
      where: {
        clockInAt: {
          gte: new Date(`${p.start}T05:00:00Z`),
          lt: new Date(`${shiftDay(end, 1)}T05:00:00Z`),
        },
      },
      data: { payPeriodId: period.id },
    });
    if (p.status === "EXPORTED") {
      await db.payrollExport.create({
        data: {
          payPeriodId: period.id,
          provider: "csv",
          status: "SENT",
          fileKey: `payroll/${p.start}_${end}.csv`,
          totals: {
            timeEntries: count,
            note: "Generated by seed; real totals come from the payroll service (Phase 12)",
          },
          generatedById: financeUserId,
          sentAt: new Date(`${shiftDay(end, 2)}T15:00:00Z`),
        },
      });
    }
  }
}
