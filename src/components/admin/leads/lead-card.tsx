import Link from "next/link";

import { cn } from "@/lib/utils";
import { formatCents } from "@/lib/money";
import type { LeadCard as LeadCardData } from "@/server/services/crm/leads";

import { SlaText } from "./sla-text";

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

export function Chip({
  children,
  tone = "grey",
}: {
  children: React.ReactNode;
  tone?: "grey" | "blue" | "green" | "sun";
}) {
  const tones = {
    grey: "bg-neutral-tint text-ink-2",
    blue: "bg-blue-tint text-blue",
    green: "bg-green-tint text-green-dark",
    sun: "bg-sun-tint text-sun-ink",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-pill px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}

/** Kanban card: name, value, short description, type + source chips, SLA/due text, owner avatar. */
export function LeadCardView({
  lead,
  href,
  dragging,
  className,
}: {
  lead: LeadCardData;
  href: string;
  dragging?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-xl border border-line bg-surface p-3 shadow-card transition-shadow",
        dragging && "shadow-raised ring-2 ring-green",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <Link
          href={href}
          scroll={false}
          className="min-w-0 font-semibold text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
          data-lead-link
        >
          <span className="line-clamp-2">{lead.name}</span>
        </Link>
        {lead.valueCents > 0 && (
          <span className="shrink-0 text-sm font-semibold text-ink tabular-nums">
            {formatCents(lead.valueCents)}
          </span>
        )}
      </div>
      {lead.contactName && <p className="-mt-1 text-xs text-ink-muted">{lead.contactName}</p>}
      {lead.description && <p className="line-clamp-2 text-sm text-ink-2">{lead.description}</p>}
      <div className="flex flex-wrap gap-1.5">
        <Chip
          tone={lead.type === "Commercial" ? "blue" : lead.type === "Applicant" ? "sun" : "green"}
        >
          {lead.type}
        </Chip>
        <Chip>{lead.source}</Chip>
      </div>
      <div className="flex items-center justify-between gap-2">
        <SlaText
          status={lead.status}
          slaDueAt={lead.slaDueAt}
          firstRespondedAt={lead.firstRespondedAt}
          dueTask={lead.nextTask}
        />
        {lead.owner ? (
          <span
            title={`Owner: ${lead.owner.name}`}
            className="ml-auto grid size-7 shrink-0 place-items-center rounded-full bg-ink text-[11px] font-semibold text-on-ink"
          >
            <span aria-hidden>{initials(lead.owner.name)}</span>
            <span className="sr-only">Owner: {lead.owner.name}</span>
          </span>
        ) : (
          <span className="ml-auto text-xs text-ink-muted">Unassigned</span>
        )}
      </div>
    </div>
  );
}
