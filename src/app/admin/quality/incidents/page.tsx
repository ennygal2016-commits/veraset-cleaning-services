import Link from "next/link";
import { Plus } from "lucide-react";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { FormDialog, IncidentFields } from "@/components/admin/support/ticket-actions";
import { Button } from "@/components/ui/button";
import { createIncidentAction } from "@/server/actions/support";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { INCIDENT_LABEL, listIncidents } from "@/server/services/quality/incidents";

export const metadata = { title: "Incidents" };
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);
const FILTERS = [
  ["open", "Open"],
  ["CLAIM_FILED", "Claim filed"],
  ["RESOLVED", "Resolved"],
  ["all", "All"],
] as const;
const label = (s: string) => s.toLowerCase().replace(/_/g, " ");

export default async function IncidentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await requirePermission("quality.view", { resource: "/admin/quality/incidents" });
  const status = (await searchParams).status ?? "open";
  const rows = await listIncidents({ status: status === "all" ? undefined : status });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav aria-label="Incident status" className="flex flex-wrap gap-1.5">
          {FILTERS.map(([k, v]) => (
            <Link
              key={k}
              href={`/admin/quality/incidents?status=${k}`}
              aria-current={status === k ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center rounded-pill border px-4 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
                status === k
                  ? "border-ink bg-ink text-on-ink"
                  : "border-line-strong bg-surface text-ink hover:border-ink",
              )}
            >
              {v}
            </Link>
          ))}
        </nav>
        {can(user, "quality.edit") && (
          <FormDialog
            trigger={
              <Button size="sm">
                <Plus aria-hidden /> Log incident
              </Button>
            }
            title="Log an incident"
            description="Damage, injury or a lost item, with photos and an estimated cost."
            submitLabel="Log incident"
            submit={createIncidentAction}
          >
            <IncidentFields />
          </FormDialog>
        )}
      </div>
      <div className="overflow-x-auto rounded-card-admin border border-line bg-surface">
        <table className="w-full min-w-[760px] text-[15px]">
          <caption className="sr-only">Incidents</caption>
          <thead>
            <tr className="border-b border-line bg-admin-ground text-left text-sm text-ink-2">
              <th className="px-4 py-3 font-semibold">Incident</th>
              <th className="px-4 py-3 font-semibold">Visit</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Insurance</th>
              <th className="px-4 py-3 text-right font-semibold">Estimated</th>
              <th className="px-4 py-3 text-right font-semibold">Settled</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id} className="border-b border-line align-top last:border-0">
                <td className="px-4 py-3">
                  <Link
                    href={`/admin/quality/incidents/${i.id}`}
                    className="font-semibold text-ink underline"
                  >
                    {INCIDENT_LABEL[i.type]}
                  </Link>{" "}
                  · {day(i.occurredAt)}
                  <span className="block max-w-[360px] truncate text-sm text-ink-2">
                    {i.description}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {i.job ? (
                    <Link href={`/admin/jobs/${i.job.id}`} className="underline">
                      J-{i.job.number}
                    </Link>
                  ) : (
                    "—"
                  )}
                  {i.job && (
                    <span className="block text-sm text-ink-2">{i.job.client.displayName}</span>
                  )}
                  {i.ticket && (
                    <Link
                      href={`/admin/support/${i.ticket.id}`}
                      className="block text-sm text-green underline"
                    >
                      T-{i.ticket.number}
                    </Link>
                  )}
                </td>
                <td
                  className={cn(
                    "px-4 py-3 font-semibold",
                    i.status === "RESOLVED" ? "text-ink-2" : "text-coral",
                  )}
                >
                  {label(i.status)}
                </td>
                <td className="px-4 py-3">{label(i.claimStatus)}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {i.estimatedCostCents !== null ? formatCents(i.estimatedCostCents) : "—"}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {i.settledCostCents !== null ? formatCents(i.settledCostCents) : "—"}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-ink-2">
                  No incidents here.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
