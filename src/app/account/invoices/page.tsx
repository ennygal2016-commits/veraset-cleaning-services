import Link from "next/link";
import { forbidden } from "next/navigation";
import { CreditCard, FileText } from "lucide-react";

import { formatCents } from "@/lib/money";
import { fmtDate, PortalCard } from "@/components/portal/portal-ui";
import { SavedCards } from "@/components/portal/saved-cards";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { billingSummary, listCards, listInvoices } from "@/server/services/portal/invoices";
import { requirePortal } from "@/server/services/portal/scope";

export const metadata = { title: "Invoices" };

export default async function InvoicesPage() {
  const scope = await requirePortal();
  if (!scope.canBilling) forbidden();
  const [invoices, summary, cards] = await Promise.all([
    listInvoices(scope),
    billingSummary(scope),
    listCards(scope).catch(() => []),
  ]);
  const description = summary?.dueCents
    ? `${formatCents(summary.dueCents)} due${summary.overdue ? " — some invoices are overdue" : ""}.`
    : "You're all paid up.";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Invoices & payments" description={description} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <PortalCard title="Invoices" icon={FileText}>
          {invoices.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No invoices yet"
              description="Invoices appear after each completed clean."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-[15px]">
                <thead className="text-xs tracking-[0.08em] text-ink-muted uppercase">
                  <tr>
                    <th scope="col" className="py-2">
                      Invoice
                    </th>
                    <th scope="col">Issued</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-right">
                      Total
                    </th>
                    <th scope="col" className="text-right">
                      Balance
                    </th>
                    <th scope="col">
                      <span className="sr-only">PDF</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {invoices.map((i) => (
                    <tr key={i.id}>
                      <td className="py-3">
                        <Link
                          href={`/account/invoices/${i.id}`}
                          className="font-semibold text-ink hover:underline"
                        >
                          {i.number}
                        </Link>
                      </td>
                      <td>
                        {fmtDate(i.issueDate, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          timeZone: "UTC",
                        })}
                      </td>
                      <td>
                        <StatusChip kind="invoice" status={i.status.toLowerCase() as "sent"} />
                      </td>
                      <td className="text-right tabular-nums">{formatCents(i.totalCents)}</td>
                      <td className="text-right font-semibold tabular-nums">
                        {formatCents(
                          Math.max(0, i.totalCents - i.amountPaidCents - i.creditedCents),
                        )}
                      </td>
                      <td className="text-right">
                        <a
                          href={`/account/invoices/${i.id}/pdf`}
                          className="inline-flex min-h-11 items-center px-2 font-semibold text-green"
                        >
                          PDF<span className="sr-only"> for {i.number}</span>
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PortalCard>
        <PortalCard title="Payment methods" icon={CreditCard}>
          <SavedCards cards={cards} autoPay={summary?.autoPay ?? false} />
        </PortalCard>
      </div>
    </div>
  );
}
