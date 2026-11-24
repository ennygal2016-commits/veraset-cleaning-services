import { forbidden, notFound } from "next/navigation";
import { Download } from "lucide-react";

import { formatCents } from "@/lib/money";
import { PayInvoice } from "@/components/portal/pay-invoice";
import { fmtDate, PortalCard } from "@/components/portal/portal-ui";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { getInvoice } from "@/server/services/portal/invoices";
import { requirePortal } from "@/server/services/portal/scope";

export const metadata = { title: "Invoice" };
const day = (d: Date) =>
  fmtDate(d, { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const scope = await requirePortal();
  if (!scope.canBilling) forbidden();
  const invoice = await getInvoice(scope, (await params).id);
  if (!invoice) notFound();
  const due = ["SENT", "PARTIAL", "OVERDUE"].includes(invoice.status)
    ? Math.max(0, invoice.totalCents - invoice.amountPaidCents - invoice.creditedCents)
    : 0;
  const payable = ["SENT", "PARTIAL", "OVERDUE"].includes(invoice.status) && due > 0;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ label: "Invoices", href: "/account/invoices" }, { label: invoice.number }]}
        title={`Invoice ${invoice.number}`}
        description={`Issued ${day(invoice.issueDate)} · due ${day(invoice.dueDate)}`}
        actions={
          <>
            <StatusChip kind="invoice" status={invoice.status.toLowerCase() as "sent"} />
            <Button asChild variant="secondary">
              <a href={`/account/invoices/${invoice.id}/pdf`}>
                <Download /> Download PDF
              </a>
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <PortalCard title="Details">
          <table className="w-full text-left text-[15px]">
            <thead className="text-xs tracking-[0.08em] text-ink-muted uppercase">
              <tr>
                <th scope="col" className="py-2">
                  Description
                </th>
                <th scope="col" className="text-right">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {invoice.lines.map((l) => (
                <tr key={l.id}>
                  <td className="py-3">
                    {l.description}
                    {l.quantity > 1 ? ` × ${l.quantity}` : ""}
                    {l.job && (
                      <span className="block text-sm text-ink-muted">J-{l.job.number}</span>
                    )}
                  </td>
                  <td className="text-right tabular-nums">{formatCents(l.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="mt-4 ml-auto flex max-w-xs flex-col gap-1.5 text-[15px]">
            <div className="flex justify-between">
              <dt className="text-ink-2">Subtotal</dt>
              <dd>{formatCents(invoice.subtotalCents)}</dd>
            </div>
            {invoice.discountCents > 0 && (
              <div className="flex justify-between">
                <dt className="text-ink-2">Discount</dt>
                <dd>{formatCents(-invoice.discountCents)}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-ink-2">HST {invoice.taxRateBps / 100}%</dt>
              <dd>{formatCents(invoice.taxCents)}</dd>
            </div>
            <div className="flex justify-between border-t border-line pt-2 font-bold">
              <dt>Total</dt>
              <dd>{formatCents(invoice.totalCents)}</dd>
            </div>
            {invoice.payments.map((p) => (
              <div key={p.id} className="flex justify-between text-ink-2">
                <dt>Paid {p.receivedAt ? day(p.receivedAt) : ""}</dt>
                <dd>{formatCents(-p.amountCents)}</dd>
              </div>
            ))}
            <div className="flex justify-between font-bold text-ink">
              <dt>Balance due</dt>
              <dd>{formatCents(due)}</dd>
            </div>
          </dl>
        </PortalCard>
        <PortalCard title={payable ? "Pay now" : "Payment"}>
          {payable ? (
            <PayInvoice invoiceId={invoice.id} dueCents={due} />
          ) : (
            <p className="text-ink-2">
              {invoice.status === "PAID"
                ? "This invoice is paid. Thank you!"
                : "Nothing to pay on this invoice."}
            </p>
          )}
        </PortalCard>
      </div>
    </div>
  );
}
