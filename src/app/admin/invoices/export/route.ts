import { toCsv } from "@/lib/csv";
import { requirePermission } from "@/server/auth/current-user";
import { fromHeaders } from "@/server/auth/request-context";
import { logAudit } from "@/server/services/audit";
import { listInvoices, parseInvoiceFilters } from "@/server/services/billing/admin-invoices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const dollars = (c: number) => (c / 100).toFixed(2);

/** CSV of the invoices matching the current filters (first 500). Audited (EXPORT). */
export async function GET(req: Request) {
  const user = await requirePermission("invoices.view", { api: true });
  const f = parseInvoiceFilters(Object.fromEntries(new URL(req.url).searchParams));
  const { rows } = await listInvoices(f);
  const ctx = fromHeaders(req.headers);
  await logAudit({
    actor: { id: user.id },
    action: "EXPORT",
    entity: "Invoice",
    after: { rows: rows.length, filters: f },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  const csv = toCsv([
    [
      "Invoice",
      "Status",
      "Client",
      "Issued",
      "Due",
      "Total",
      "Balance",
      "Days overdue",
      "Auto-pay",
      "QuickBooks",
    ],
    ...rows.map((r) => [
      r.number,
      r.status,
      r.client,
      r.issueDate,
      r.dueDate,
      dollars(r.totalCents),
      dollars(r.balanceCents),
      r.daysOverdue,
      r.autoPay ? "yes" : "no",
      r.sync ?? "",
    ]),
  ]);
  return new Response(`\uFEFF${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="brightnest-invoices-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
