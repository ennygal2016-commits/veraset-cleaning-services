/** Invoice totals from its lines + discount (pure invoiceTotals), then the money-derived status. */
import "server-only";

import type { Prisma } from "@prisma/client";

import { invoiceTotals } from "@/lib/billing/invoice-math";

import { recomputeInvoice } from "./payments";

export async function recalcTotals(tx: Prisma.TransactionClient, invoiceId: string) {
  const inv = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      discountCents: true,
      taxRateBps: true,
      lines: { select: { quantity: true, unitPriceCents: true, taxable: true } },
    },
  });
  await tx.invoice.update({
    where: { id: invoiceId },
    data: invoiceTotals(inv.lines, inv.discountCents, inv.taxRateBps),
  });
  return recomputeInvoice(invoiceId, tx);
}
