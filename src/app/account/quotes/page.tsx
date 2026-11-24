import Link from "next/link";
import { forbidden } from "next/navigation";
import { FileSignature } from "lucide-react";

import { formatCents } from "@/lib/money";
import { fmtDate } from "@/components/portal/portal-ui";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { listQuotes } from "@/server/services/portal/quotes";
import { requirePortal } from "@/server/services/portal/scope";

export const metadata = { title: "Quotes" };

const QUOTE_BADGE = {
  SENT: ["Awaiting signature", "sun-tint"],
  VIEWED: ["Awaiting signature", "sun-tint"],
  ACCEPTED: ["Accepted", "green"],
  DECLINED: ["Declined", "neutral"],
  EXPIRED: ["Expired", "neutral"],
  DRAFT: ["Draft", "neutral"],
  SUPERSEDED: ["Replaced", "neutral"],
} as const;

export default async function QuotesPage() {
  const scope = await requirePortal();
  if (!scope.canQuotes) forbidden();
  const quotes = await listQuotes(scope);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Quotes & agreements"
        description="Review and e-sign quotes for your locations."
      />
      {quotes.length === 0 ? (
        <EmptyState
          headingLevel={2}
          icon={FileSignature}
          title="No quotes"
          description="When we send you a quote, it appears here to review and sign."
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {quotes.map((q) => {
            const [label, variant] = QUOTE_BADGE[q.status];
            return (
              <li
                key={q.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-surface p-5"
              >
                <div>
                  <Link
                    href={`/account/quotes/${q.id}`}
                    className="font-display text-lg font-bold text-ink hover:underline"
                  >
                    {q.title}
                  </Link>
                  <p className="text-sm text-ink-muted">
                    {q.number}
                    {q.signedAt
                      ? ` · signed ${fmtDate(q.signedAt, { month: "short", day: "numeric" })}`
                      : q.expiresAt
                        ? ` · valid until ${fmtDate(q.expiresAt, { month: "short", day: "numeric" })}`
                        : ""}
                  </p>
                </div>
                <span className="flex items-center gap-3">
                  <Badge variant={variant}>{label}</Badge>
                  <span className="font-semibold tabular-nums">{formatCents(q.totalCents)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
