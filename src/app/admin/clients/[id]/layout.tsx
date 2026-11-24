import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { cn } from "@/lib/utils";
import { CLIENT_TYPE_LABEL, PLAN_LABEL } from "@/lib/client-labels";
import { ClientActions } from "@/components/admin/clients/client-actions";
import { StatusPill } from "@/components/admin/clients/clients-table";
import { ClientTabs } from "@/components/admin/clients/client-tabs";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { getClientHeader } from "@/server/services/clients/profile";

const chip =
  "inline-flex items-center rounded-pill bg-neutral-tint px-2.5 py-0.5 text-[13px] font-semibold text-ink-2";
const since = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    year: "numeric",
  }).format(d);
const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

export default async function ClientLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: React.ReactNode;
}) {
  const user = await requirePermission("clients.view", { resource: "/admin/clients" });
  const { id } = await params;
  const c = await getClientHeader(id);
  if (!c) {
    // A merged duplicate's old links land on the survivor.
    const merged = /^[0-9a-f-]{36}$/i.test(id)
      ? await db.client.findUnique({ where: { id }, select: { mergedIntoId: true } })
      : null;
    if (merged?.mergedIntoId) redirect(`/admin/clients/${merged.mergedIntoId}`);
    notFound();
  }
  const [counts, privacy] = await Promise.all([
    Promise.all([
      db.property.count({ where: { clientId: id, deletedAt: null } }),
      db.ticket.count({
        where: { clientId: id, deletedAt: null, status: { notIn: ["RESOLVED", "CLOSED"] } },
      }),
      db.clientNote.count({ where: { clientId: id, deletedAt: null } }),
    ]),
    db.privacyRequest.findMany({
      where: { clientId: id, status: { in: ["OPEN", "IN_PROGRESS"] } },
      select: { id: true, number: true, type: true },
    }),
  ]);
  const plan = c.plans.find((p) => p.status === "ACTIVE") ?? c.plans[0];
  const primary = c.contacts.find((x) => x.isPrimary) ?? c.contacts[0];

  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        <Link href="/admin/clients" className="hover:underline">
          Clients
        </Link>{" "}
        / <span className="text-ink-2">{c.displayName}</span>
      </nav>
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-card-admin border border-line bg-surface p-5 shadow-card">
        <div className="flex min-w-0 items-center gap-4">
          <span
            aria-hidden
            className={cn(
              "grid size-16 shrink-0 place-items-center rounded-full font-display text-xl font-bold",
              c.type === "RESIDENTIAL" ? "bg-green-tint text-green-dark" : "bg-blue-tint text-blue",
            )}
          >
            {initials(c.displayName)}
          </span>
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="font-display text-[28px] leading-tight font-bold text-ink">
              {c.displayName}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={c.status} />
              <span className={chip}>{CLIENT_TYPE_LABEL[c.type]}</span>
              {plan && (
                <span className={chip}>
                  {PLAN_LABEL[plan.frequency]} plan{plan.status === "PAUSED" ? " (paused)" : ""}
                </span>
              )}
              <span className={chip}>Client since {since(c.createdAt)}</span>
              <span className="text-sm text-ink-muted">#{c.number}</span>
            </div>
            {c.anonymisedAt && (
              <p className="text-sm font-semibold text-coral">
                Anonymised {since(c.anonymisedAt)} — personal data removed; invoices kept for tax
                records.
              </p>
            )}
            {c.status === "BLACKLISTED" && (
              <p className="text-sm font-semibold text-coral">
                Blacklisted: online booking is blocked.
              </p>
            )}
          </div>
        </div>
        <ClientActions
          client={{
            id: c.id,
            name: c.displayName,
            phone: primary?.phone ?? c.phone,
            anonymised: Boolean(c.anonymisedAt),
          }}
          can={{
            edit: can(user, "clients.edit"),
            book: can(user, "jobs.edit"),
            invoice: can(user, "invoices.edit"),
          }}
          privacyRequests={privacy}
          form={{
            displayName: c.displayName,
            companyName: c.companyName ?? "",
            type: c.type,
            status: c.status,
            email: c.email ?? "",
            phone: c.phone ?? "",
            billingLine1: c.billingLine1 ?? "",
            billingLine2: c.billingLine2 ?? "",
            billingCity: c.billingCity ?? "",
            billingPostalCode: c.billingPostalCode ?? "",
            paymentTermsDays: c.paymentTermsDays,
            consolidatedBilling: c.consolidatedBilling,
            tags: c.tags.join(", "),
            notes: c.notes ?? "",
          }}
        />
      </header>
      <ClientTabs
        clientId={c.id}
        counts={{ "/properties": counts[0], "/tickets": counts[1], "/notes": counts[2] }}
      />
      <div>{children}</div>
    </div>
  );
}
