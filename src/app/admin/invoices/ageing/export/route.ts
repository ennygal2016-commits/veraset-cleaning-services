import { AGE_BUCKETS, AGE_LABEL } from "@/lib/billing/dunning";
import { toCsv } from "@/lib/csv";
import { requirePermission } from "@/server/auth/current-user";
import { fromHeaders } from "@/server/auth/request-context";
import { logAudit } from "@/server/services/audit";
import { arAgeing } from "@/server/services/billing/admin-invoices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const dollars = (c: number) => (c / 100).toFixed(2);

/** AR ageing CSV (reports.financial). Audited (EXPORT). */
export async function GET(req: Request) {
  const user = await requirePermission("reports.financial", { api: true });
  const r = await arAgeing();
  const ctx = fromHeaders(req.headers);
  await logAudit({
    actor: { id: user.id },
    action: "EXPORT",
    entity: "Invoice",
    after: { report: "ar-ageing", rows: r.rows.length },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  const csv = toCsv([
    ["Client", "Invoices", ...AGE_BUCKETS.map((b) => AGE_LABEL[b]), "Total"],
    ...r.rows.map((x) => [
      x.clientName,
      x.invoices,
      ...AGE_BUCKETS.map((b) => dollars(x[b])),
      dollars(x.total),
    ]),
    [
      "Total",
      r.totals.invoices,
      ...AGE_BUCKETS.map((b) => dollars(r.totals[b])),
      dollars(r.totals.total),
    ],
  ]);
  return new Response(`\uFEFF${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="brightnest-ar-ageing-${r.asOf}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
