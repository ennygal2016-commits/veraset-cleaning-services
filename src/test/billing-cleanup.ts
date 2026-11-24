/**
 * Int-test cleanup for auto-invoicing (Phase 14): completing a job now creates an invoice, so tests
 * that complete jobs remove the invoices, payments, refunds and credit notes they caused.
 * Only ever filters with `in: [...]` over real ids (an undefined filter would match every row).
 */
import { db } from "@/server/db";

export async function deleteBillingFor(o: {
  jobIds?: (string | undefined | null)[];
  clientIds?: (string | undefined | null)[];
}) {
  const jobIds = (o.jobIds ?? []).filter((x): x is string => Boolean(x));
  const clientIds = (o.clientIds ?? []).filter((x): x is string => Boolean(x));
  if (!jobIds.length && !clientIds.length) return;
  const invoices = await db.invoice.findMany({
    where: {
      OR: [{ lines: { some: { jobId: { in: jobIds } } } }, { clientId: { in: clientIds } }],
    },
    select: { id: true },
  });
  const invoiceIds = invoices.map((i) => i.id);
  const payments = await db.payment.findMany({
    where: { OR: [{ invoiceId: { in: invoiceIds } }, { clientId: { in: clientIds } }] },
    select: { id: true },
  });
  const paymentIds = payments.map((p) => p.id);
  const refunds = await db.refund.findMany({
    where: { paymentId: { in: paymentIds } },
    select: { id: true },
  });
  const notes = await db.creditNote.findMany({
    where: { OR: [{ invoiceId: { in: invoiceIds } }, { clientId: { in: clientIds } }] },
    select: { id: true },
  });
  await db.syncRecord.deleteMany({
    where: {
      entityId: {
        in: [
          ...invoiceIds,
          ...paymentIds,
          ...refunds.map((r) => r.id),
          ...notes.map((n) => n.id),
          ...clientIds,
        ],
      },
    },
  });
  await db.refund.deleteMany({ where: { id: { in: refunds.map((r) => r.id) } } });
  await db.payment.deleteMany({ where: { id: { in: paymentIds } } });
  await db.creditNote.deleteMany({ where: { id: { in: notes.map((n) => n.id) } } });
  await db.job.updateMany({ where: { invoiceId: { in: invoiceIds } }, data: { invoiceId: null } });
  await db.invoice.deleteMany({ where: { id: { in: invoiceIds } } });
}
