import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlarmClock,
  BarChart3,
  CircleDollarSign,
  CreditCard,
  Download,
  Hourglass,
  Wallet,
} from "lucide-react";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { InvoicePanel } from "@/components/admin/invoices/invoice-panel";
import { InvoicesTable } from "@/components/admin/invoices/invoices-table";
import { LeadDrawer } from "@/components/admin/leads/lead-drawer";
import { nativeSelectClass as sel } from "@/components/admin/leads/native-select";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { stripeConfigured } from "@/server/integrations/stripe";
import {
  CHIPS,
  filterQuery,
  invoiceDetail,
  invoiceKpis,
  LIST_LIMIT,
  listInvoices,
  parseInvoiceFilters,
  type Chip,
} from "@/server/services/billing/admin-invoices";
import { torontoYmd } from "@/server/services/pricing-time";
import { db } from "@/server/db";

export const metadata = { title: "Invoices & payments" };

const linkBtn =
  "inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green";

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePermission("invoices.view", { resource: "/admin/invoices" });
  const sp = await searchParams;
  const f = parseInvoiceFilters(sp);
  const query = filterQuery(f);
  const drawerId = typeof sp.invoice === "string" ? sp.invoice : null;
  const [{ rows, counts }, k, detail, qbo] = await Promise.all([
    listInvoices(f),
    invoiceKpis(),
    drawerId ? invoiceDetail(drawerId) : null,
    db.integrationConnection.findUnique({
      where: { provider: "QUICKBOOKS" },
      select: { status: true },
    }),
  ]);
  if (drawerId && !detail) notFound();
  const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
  const closeHref = `/admin/invoices${query ? `?${query}` : ""}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Invoices & payments"
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Invoices & payments" }]}
        description={`${rows.length.toLocaleString("en-CA")} invoice${rows.length === 1 ? "" : "s"}${rows.length >= LIST_LIMIT ? ` (first ${LIST_LIMIT}; export for all)` : ""}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {can(user, "reports.financial") && (
              <Link href="/admin/invoices/ageing" className={linkBtn}>
                <BarChart3 aria-hidden className="size-4" /> AR ageing
              </Link>
            )}
            <a href={`/admin/invoices/export${query ? `?${query}` : ""}`} className={linkBtn}>
              <Download aria-hidden className="size-4" /> Export CSV
            </a>
          </div>
        }
      />

      <section
        aria-label="Billing at a glance"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5"
      >
        <StatCard
          label="Collected this month"
          value={formatCents(k.collectedCents)}
          hint="Payments less refunds"
          icon={CircleDollarSign}
        />
        <StatCard
          label="Outstanding"
          value={formatCents(k.outstandingCents)}
          hint={`${k.openCount} open invoice${k.openCount === 1 ? "" : "s"}`}
          icon={Wallet}
        />
        <StatCard
          label="Overdue"
          value={formatCents(k.overdueCents)}
          hint={`${k.overdueCount} past due`}
          icon={AlarmClock}
        />
        <StatCard
          label="Average days to paid"
          value={k.avgDaysToPaid === null ? "—" : `${k.avgDaysToPaid} days`}
          hint={`Last 90 days · ${k.paidCount} paid`}
          icon={Hourglass}
        />
        <StatCard
          label="Clients on auto-pay"
          value={`${k.autoPayPct}%`}
          hint={`${k.autoPayClients} active client${k.autoPayClients === 1 ? "" : "s"}`}
          icon={CreditCard}
        />
      </section>

      <nav aria-label="Invoice status" className="flex flex-wrap gap-2">
        {(Object.keys(CHIPS) as Chip[]).map((c) => {
          const q = filterQuery(f, c);
          const active = f.chip === c;
          return (
            <Link
              key={c}
              href={`/admin/invoices${q ? `?${q}` : ""}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-pill border px-4 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
                active
                  ? "border-ink bg-ink text-on-ink"
                  : "border-line-strong bg-surface text-ink hover:border-ink",
              )}
            >
              {CHIPS[c]}{" "}
              <span className={cn("tabular-nums", active ? "text-on-ink-muted" : "text-ink-muted")}>
                {counts[c]}
              </span>
            </Link>
          );
        })}
      </nav>

      <form
        method="get"
        action="/admin/invoices"
        aria-label="Filter invoices"
        className="flex flex-wrap items-end gap-3 rounded-card-admin border border-line bg-surface p-3"
      >
        {f.chip !== "all" && <input type="hidden" name="chip" value={f.chip} />}
        <label className={field}>
          Search
          <input
            name="q"
            defaultValue={f.q ?? ""}
            placeholder="Invoice # or client"
            className={`${sel} w-56`}
          />
        </label>
        <label className={field}>
          Issued from
          <input type="date" name="from" defaultValue={f.from ?? ""} className={sel} />
        </label>
        <label className={field}>
          to
          <input type="date" name="to" defaultValue={f.to ?? ""} className={sel} />
        </label>
        <label className={field}>
          Auto-pay
          <select name="autopay" defaultValue={f.autopay ?? ""} className={sel}>
            <option value="">Any</option>
            <option value="on">On</option>
            <option value="off">Off</option>
          </select>
        </label>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
        >
          Apply
        </button>
        {query && (
          <Link
            href="/admin/invoices"
            className="inline-flex min-h-11 items-center px-2 text-[15px] font-semibold text-green underline"
          >
            Clear
          </Link>
        )}
      </form>

      <InvoicesTable rows={rows} canEdit={can(user, "invoices.edit")} baseQuery={query} />

      {detail && (
        <LeadDrawer
          closeHref={closeHref}
          title={`Invoice ${detail.number}`}
          description="Invoice details, payments and actions"
        >
          <InvoicePanel
            inv={detail}
            today={torontoYmd(new Date())}
            perms={{
              edit: can(user, "invoices.edit"),
              refund: can(user, "invoices.refund"),
              stripe: stripeConfigured(),
              qbo: Boolean(qbo && qbo.status !== "DISCONNECTED"),
            }}
          />
        </LeadDrawer>
      )}
    </div>
  );
}
