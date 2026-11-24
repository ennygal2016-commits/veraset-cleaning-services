import Link from "next/link";

import { formatCents } from "@/lib/money";
import { SOURCE_LABEL, STATUS_LABEL, leadType, type Pipeline } from "@/lib/pipeline";
import type { LeadCardRow } from "@/server/services/crm/leads";
import { leadName } from "@/server/services/crm/leads";

import { Chip } from "./lead-card";
import { SlaText } from "./sla-text";

const when = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);

export function LeadsTable({
  rows,
  pipeline,
  hrefFor,
}: {
  rows: LeadCardRow[];
  pipeline: Pipeline;
  hrefFor: (id: string) => string;
}) {
  if (!rows.length)
    return (
      <p className="rounded-card-admin border border-line bg-surface p-8 text-center text-ink-2">
        No leads match these filters.
      </p>
    );
  const labels = STATUS_LABEL[pipeline] as Record<string, string>;
  return (
    <div className="overflow-x-auto rounded-card-admin border border-line bg-surface">
      <table className="w-full min-w-[960px] text-left text-sm">
        <caption className="sr-only">Leads ({rows.length})</caption>
        <thead className="border-b border-line text-xs tracking-[0.06em] text-ink-muted uppercase">
          <tr>
            {["Lead", "Stage", "Type", "Source", "Value", "Owner", "Created", "Response"].map(
              (h) => (
                <th key={h} scope="col" className="px-4 py-3 font-semibold">
                  {h}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((l) => (
            <tr key={l.id} className="hover:bg-admin-ground">
              <td className="px-4 py-3">
                <Link
                  href={hrefFor(l.id)}
                  scroll={false}
                  className="font-semibold text-ink hover:underline"
                >
                  {leadName(l)}
                </Link>
                <div className="text-xs text-ink-muted">
                  L-{l.number}
                  {l.service ? ` · ${l.service.name}` : ""}
                  {l.postalCode ? ` · ${l.postalCode}` : ""}
                </div>
              </td>
              <td className="px-4 py-3">
                {labels[l.status] ?? (l.status === "WAITLIST" ? "Waitlist" : l.status)}
              </td>
              <td className="px-4 py-3">
                <Chip tone={leadType(l) === "Commercial" ? "blue" : "green"}>{leadType(l)}</Chip>
              </td>
              <td className="px-4 py-3">
                {SOURCE_LABEL[l.source] ?? l.source}
                {l.utmSource && (
                  <div className="text-xs text-ink-muted">
                    {[l.utmSource, l.utmMedium, l.utmCampaign].filter(Boolean).join(" / ")}
                  </div>
                )}
              </td>
              <td className="px-4 py-3 tabular-nums">
                {l.estimatedValueCents ? formatCents(l.estimatedValueCents) : "—"}
              </td>
              <td className="px-4 py-3">
                {l.owner?.name ?? <span className="text-ink-muted">Unassigned</span>}
              </td>
              <td className="px-4 py-3 whitespace-nowrap">{when(l.createdAt)}</td>
              <td className="px-4 py-3">
                <SlaText
                  status={l.status}
                  slaDueAt={l.slaDueAt?.toISOString() ?? null}
                  firstRespondedAt={l.firstRespondedAt?.toISOString() ?? null}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
