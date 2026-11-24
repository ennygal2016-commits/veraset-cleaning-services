import Link from "next/link";
import { notFound } from "next/navigation";

import { formatCents } from "@/lib/money";
import { quoteLabel } from "@/lib/quote-math";
import { QuoteBuilder } from "@/components/admin/quotes/quote-builder";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { getQuoteForEdit, quoteCatalog } from "@/server/services/crm/quotes";

export const metadata = { title: "Quote" };

const STATUS: Record<string, string> = {
  DRAFT: "Draft",
  SENT: "Sent — awaiting signature",
  VIEWED: "Viewed by client",
  ACCEPTED: "Accepted and signed",
  DECLINED: "Declined",
  EXPIRED: "Expired",
  SUPERSEDED: "Replaced by a newer version",
};
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const torontoYmd = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d);

export default async function QuoteBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("leads.view", { resource: "/admin/leads" });
  const q = await getQuoteForEdit((await params).id);
  if (!q) notFound();
  const catalog = await quoteCatalog(q.lead);
  const who = q.lead
    ? (q.lead.companyName ?? [q.lead.firstName, q.lead.lastName].filter(Boolean).join(" "))
    : (q.client?.displayName ?? "");
  const sendTo = q.client?.email ?? q.lead?.email ?? null;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        breadcrumbs={[
          { label: "Leads & quotes", href: "/admin/leads" },
          ...(q.lead ? [{ label: who, href: `/admin/leads?lead=${q.lead.id}` }] : []),
          { label: quoteLabel(q) },
        ]}
        title={`Quote ${quoteLabel(q)}`}
        description={`${who} · ${STATUS[q.status] ?? q.status}${q.signedAt ? ` by ${q.signatureName} on ${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" }).format(q.signedAt)}` : ""}`}
      />
      {q.versions.length > 1 && (
        <nav aria-label="Versions" className="flex flex-wrap gap-2 text-sm">
          {q.versions.map((ver) => (
            <Link
              key={ver.id}
              href={`/admin/leads/quotes/${ver.id}`}
              aria-current={ver.id === q.id ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-pill border px-3.5 font-semibold ${ver.id === q.id ? "border-ink bg-ink text-on-ink" : "border-line-strong bg-surface text-ink"}`}
            >
              v{ver.version} · {formatCents(ver.totalCents)} · {STATUS[ver.status]?.split(" ")[0]}
            </Link>
          ))}
        </nav>
      )}
      {q.status === "ACCEPTED" && (q.plans.length > 0 || q.jobs.length > 0) && (
        <p className="rounded-card-admin border border-green bg-green-tint p-4 text-[15px] text-ink">
          Converted:{" "}
          {q.client ? (
            <Link className="font-semibold underline" href={`/admin/clients/${q.client.id}`}>
              {q.client.displayName}
            </Link>
          ) : (
            "client"
          )}{" "}
          is active
          {q.plans.length ? " with a recurring plan" : ""}; {q.jobs.length} visit
          {q.jobs.length === 1 ? "" : "s"} booked
          {q.jobs[0] ? ` (first: J-${q.jobs[0].number})` : ""}.
        </p>
      )}
      <QuoteBuilder
        key={q.id + q.updatedAt.toISOString()}
        canEdit={can(user, "leads.edit")}
        sendTo={sendTo}
        catalog={catalog}
        quote={{
          id: q.id,
          status: q.status,
          title: q.title,
          frequency: q.frequency === "CUSTOM" ? "ONE_TIME" : q.frequency,
          startDate: ymd(q.startDate),
          windowStartMinute: q.windowStartMinute,
          expiresOn: q.expiresAt ? torontoYmd(q.expiresAt) : "",
          notes: q.notes ?? "",
          terms: q.terms ?? "",
          internalNotes: q.internalNotes ?? "",
          discountCents: q.discountCents,
          discountBps: q.discountBps,
          lines: q.lines.map((l) => ({
            serviceId: l.serviceId,
            addOnId: l.addOnId,
            room: l.room,
            description: l.description,
            quantity: l.quantity,
            unitPriceCents: l.unitPriceCents,
            isOptional: l.isOptional,
            isSelected: l.isSelected,
          })),
        }}
      />
    </div>
  );
}
