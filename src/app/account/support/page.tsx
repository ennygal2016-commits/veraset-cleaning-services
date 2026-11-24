import Link from "next/link";
import { LifeBuoy } from "lucide-react";

import { fmtDate } from "@/components/portal/portal-ui";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { requirePortal } from "@/server/services/portal/scope";
import { listTickets, PORTAL_TICKET_TYPES } from "@/server/services/portal/support";

export const metadata = { title: "Support" };
const typeLabel = (t: string) =>
  PORTAL_TICKET_TYPES.find(([k]) => k === t)?.[1] ??
  t
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());

export default async function SupportPage() {
  const scope = await requirePortal();
  const tickets = await listTickets(scope);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Support"
        description="Requests, complaints and claims — and our replies."
        actions={
          <Button asChild>
            <Link href="/account/support/new">New request</Link>
          </Button>
        }
      />
      {tickets.length === 0 ? (
        <EmptyState
          headingLevel={2}
          icon={LifeBuoy}
          title="No requests yet"
          description="Something not right? Tell us and we'll make it right."
          action={
            <Button asChild>
              <Link href="/account/support/new">New request</Link>
            </Button>
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {tickets.map((t) => (
            <li
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-surface p-5"
            >
              <div>
                <Link
                  href={`/account/support/${t.id}`}
                  className="font-display text-lg font-bold text-ink hover:underline"
                >
                  {t.subject}
                </Link>
                <p className="text-sm text-ink-muted">
                  T-{t.number} · {typeLabel(t.type)}
                  {t.job ? ` · J-${t.job.number}` : ""} · updated{" "}
                  {fmtDate(t.updatedAt, { month: "short", day: "numeric" })}
                </p>
              </div>
              <StatusChip kind="ticket" status={t.status.toLowerCase() as "open"} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
