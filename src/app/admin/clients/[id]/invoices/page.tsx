import Link from "next/link";

import { formatCents } from "@/lib/money";
import { SimpleTable } from "@/components/admin/clients/simple-table";
import { StatusChip } from "@/components/ui/status-chip";
import { requirePermission } from "@/server/auth/current-user";
import { getInvoices } from "@/server/services/clients/profile";

export const metadata = { title: "Client invoices" };
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);

export default async function ClientInvoices({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("clients.view", { resource: "/admin/clients" });
  const invoices = await getInvoices((await params).id);
  const owing = invoices
    .filter((i) => ["SENT", "PARTIAL", "OVERDUE"].includes(i.status))
    .reduce((s, i) => s + i.totalCents - i.amountPaidCents - i.creditedCents, 0);
  return (
    <div className="flex flex-col gap-3">
      {owing > 0 && <p className="font-semibold text-coral">{formatCents(owing)} outstanding</p>}
      <SimpleTable
        caption={`Invoices (${invoices.length})`}
        empty="No invoices yet."
        head={["Invoice", "Issued", "Due", "Status", "Total", "Paid", "Balance"]}
        rows={invoices.map((i) => [
          <Link
            key="n"
            href={`/admin/invoices/${i.id}`}
            className="font-semibold text-ink hover:underline"
          >
            {i.status === "DRAFT" ? "Monthly draft" : i.number}
          </Link>,
          day(i.issueDate),
          day(i.dueDate),
          <StatusChip key="s" kind="invoice" status={i.status.toLowerCase() as never} />,
          <span key="t" className="tabular-nums">
            {formatCents(i.totalCents)}
          </span>,
          <span key="p" className="tabular-nums">
            {formatCents(i.amountPaidCents)}
          </span>,
          <span key="b" className="tabular-nums">
            {["VOID", "REFUNDED", "DRAFT"].includes(i.status)
              ? "—"
              : formatCents(i.totalCents - i.amountPaidCents - i.creditedCents)}
          </span>,
        ])}
      />
    </div>
  );
}
