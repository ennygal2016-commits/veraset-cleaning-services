/**
 * Portal demo state for priya.shah@example.com so every portal action can be tried right away:
 * her latest completed clean is unrated (rate + tip + low-rating ticket), and its invoice is open
 * (pay now). Runs last, after billing and support have been seeded.
 */
import type { PrismaClient } from "@prisma/client";

export async function seedPortalDemo(db: PrismaClient) {
  const client = await db.client.findFirst({ where: { email: "priya.shah@example.com" } });
  if (!client) return;
  const job = await db.job.findFirst({
    where: { clientId: client.id, status: { in: ["PAID", "INVOICED", "COMPLETED"] } },
    orderBy: { windowStart: "desc" },
  });
  if (!job) return;
  await db.job.update({
    where: { id: job.id },
    data: { status: "INVOICED", rating: null, ratingComment: null, ratingTags: [], ratedAt: null },
  });
  await db.review.deleteMany({ where: { jobId: job.id } });
  if (job.invoiceId) {
    const payments = await db.payment.findMany({
      where: { invoiceId: job.invoiceId },
      select: { id: true },
    });
    await db.refund.deleteMany({ where: { paymentId: { in: payments.map((p) => p.id) } } });
    await db.payment.deleteMany({ where: { invoiceId: job.invoiceId } });
    await db.invoice.update({
      where: { id: job.invoiceId },
      data: { status: "SENT", amountPaidCents: 0, dueDate: new Date(Date.now() + 7 * 86_400_000) },
    });
  }
}
