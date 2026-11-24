import Link from "next/link";
import { Download } from "lucide-react";

import { AGE_BUCKETS, AGE_LABEL } from "@/lib/billing/dunning";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/server/auth/current-user";
import { arAgeing } from "@/server/services/billing/admin-invoices";

export const metadata = { title: "AR ageing" };

const linkBtn =
  "inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green";
const asOf = (ymd: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${ymd}T12:00:00Z`));
const cell = (c: number) => (c ? formatCents(c) : "—");

/** Accounts receivable ageing by client: current, 1–30, 31–60, 61–90, 90+ days past due. */
export default async function AgeingPage() {
  await requirePermission("reports.financial", { resource: "/admin/invoices/ageing" });
  const r = await arAgeing();
  const pct = (c: number) => (r.totals.total ? Math.round((c / r.totals.total) * 100) : 0);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="AR ageing"
        description={`Open balances as of ${asOf(r.asOf)} (Toronto), by days past the due date.`}
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Invoices & payments", href: "/admin/invoices" },
          { label: "AR ageing" },
        ]}
        actions={
          // CSV download from a route handler, not a page
          // eslint-disable-next-line @next/next/no-html-link-for-pages
          <a href="/admin/invoices/ageing/export" className={linkBtn}>
            <Download aria-hidden className="size-4" /> Export CSV
          </a>
        }
      />
      <section
        aria-label="Totals by age"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
      >
        {[...AGE_BUCKETS, "total" as const].map((b) => (
          <div
            key={b}
            className={cn(
              "flex flex-col gap-1 rounded-card-admin border bg-surface p-4",
              b === "total"
                ? "border-ink"
                : b === "d90_plus" || b === "d61_90"
                  ? "border-coral"
                  : "border-line",
            )}
          >
            <span className="text-sm font-semibold text-ink-2">
              {b === "total"
                ? "Total outstanding"
                : b === "current"
                  ? "Current"
                  : `${AGE_LABEL[b]} days`}
            </span>
            <span className="font-display text-xl font-bold tabular-nums">
              {formatCents(r.totals[b])}
            </span>
            {b !== "total" && (
              <span className="text-xs text-ink-muted">{pct(r.totals[b])}% of total</span>
            )}
          </div>
        ))}
      </section>
      <div className="overflow-x-auto rounded-card-admin border border-line bg-surface">
        <table className="w-full min-w-[760px] text-[15px]">
          <caption className="sr-only">Receivables by client and age</caption>
          <thead>
            <tr className="border-b border-line bg-admin-ground text-left text-sm text-ink-2">
              <th scope="col" className="px-4 py-3 font-semibold">
                Client
              </th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">
                Invoices
              </th>
              {AGE_BUCKETS.map((b) => (
                <th key={b} scope="col" className="px-4 py-3 text-right font-semibold">
                  {AGE_LABEL[b]}
                </th>
              ))}
              <th scope="col" className="px-4 py-3 text-right font-semibold">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {r.rows.map((x) => (
              <tr key={x.clientId} className="border-b border-line last:border-0">
                <th scope="row" className="px-4 py-3 text-left font-semibold">
                  <Link
                    href={`/admin/clients/${x.clientId}/invoices`}
                    className="text-ink hover:underline"
                  >
                    {x.clientName}
                  </Link>
                </th>
                <td className="px-4 py-3 text-right tabular-nums">{x.invoices}</td>
                {AGE_BUCKETS.map((b) => (
                  <td
                    key={b}
                    className={cn(
                      "px-4 py-3 text-right tabular-nums",
                      (b === "d61_90" || b === "d90_plus") &&
                        x[b] > 0 &&
                        "font-semibold text-coral",
                    )}
                  >
                    {cell(x[b])}
                  </td>
                ))}
                <td className="px-4 py-3 text-right font-semibold tabular-nums">
                  {formatCents(x.total)}
                </td>
              </tr>
            ))}
            {!r.rows.length && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-ink-2">
                  Nothing outstanding. Every invoice is paid.
                </td>
              </tr>
            )}
          </tbody>
          {r.rows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-ink font-semibold">
                <th scope="row" className="px-4 py-3 text-left">
                  Total
                </th>
                <td className="px-4 py-3 text-right tabular-nums">{r.totals.invoices}</td>
                {AGE_BUCKETS.map((b) => (
                  <td key={b} className="px-4 py-3 text-right tabular-nums">
                    {cell(r.totals[b])}
                  </td>
                ))}
                <td className="px-4 py-3 text-right tabular-nums">{formatCents(r.totals.total)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
