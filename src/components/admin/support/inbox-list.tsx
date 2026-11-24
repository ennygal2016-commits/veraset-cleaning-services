import Link from "next/link";
import {
  Globe,
  Mail,
  MessageSquareText,
  Phone,
  Search,
  Smartphone,
  Star,
  UserRound,
} from "lucide-react";

import { CHANNEL_LABEL, TICKET_CHANNELS, TICKET_TYPES, TYPE_LABEL } from "@/lib/support";
import { cn } from "@/lib/utils";
import type { InboxFilters, InboxRow, InboxView } from "@/server/services/support/inbox";
import { inboxQuery, VIEWS } from "@/server/services/support/inbox";

import { SlaChip } from "./inbox-client";

export const CHANNEL_ICON = {
  PORTAL: UserRound,
  EMAIL: Mail,
  SMS: MessageSquareText,
  CHAT: Globe,
  PHONE: Phone,
  RATING: Star,
  STAFF_APP: Smartphone,
} as const;
const when = (iso: string) => {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    ...(sameDay ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric" }),
  }).format(d);
};
const chip = (active: boolean) =>
  cn(
    "inline-flex min-h-9 items-center gap-1.5 rounded-pill border px-3 text-sm font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
    active
      ? "border-ink bg-ink text-on-ink"
      : "border-line-strong bg-surface text-ink hover:border-ink",
  );

/** Left pane: view chips with counts, type and channel chips, search, and the ticket list. */
export function InboxList({
  f,
  rows,
  counts,
}: {
  f: InboxFilters;
  rows: InboxRow[];
  counts: Record<InboxView, number>;
}) {
  const href = (patch: Partial<InboxFilters>) => {
    const q = inboxQuery(f, { ticket: undefined, ...patch });
    return `/admin/support${q ? `?${q}` : ""}`;
  };
  return (
    <div className="flex min-h-0 flex-col gap-3">
      <nav aria-label="Ticket views" className="flex flex-wrap gap-1.5">
        {(Object.keys(VIEWS) as InboxView[]).map((v) => (
          <Link
            key={v}
            href={href({ view: v })}
            aria-current={f.view === v ? "page" : undefined}
            className={chip(f.view === v)}
          >
            {VIEWS[v]}{" "}
            <span
              className={cn("tabular-nums", f.view === v ? "text-on-ink-muted" : "text-ink-muted")}
            >
              {counts[v]}
            </span>
          </Link>
        ))}
      </nav>
      <details
        className="group rounded-xl border border-line bg-surface"
        open={Boolean(f.type || f.channel)}
      >
        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold text-ink-2">
          Type and channel
          {f.type || f.channel
            ? `: ${[f.type && TYPE_LABEL[f.type], f.channel && CHANNEL_LABEL[f.channel]].filter(Boolean).join(", ")}`
            : ""}
        </summary>
        <div className="flex flex-col gap-2 px-3 pb-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by type">
            <Link
              href={href({ type: undefined })}
              className={chip(!f.type)}
              aria-current={!f.type ? "true" : undefined}
            >
              Any type
            </Link>
            {TICKET_TYPES.map((t) => (
              <Link
                key={t}
                href={href({ type: t })}
                className={chip(f.type === t)}
                aria-current={f.type === t ? "true" : undefined}
              >
                {TYPE_LABEL[t]}
              </Link>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by channel">
            <Link
              href={href({ channel: undefined })}
              className={chip(!f.channel)}
              aria-current={!f.channel ? "true" : undefined}
            >
              Any channel
            </Link>
            {TICKET_CHANNELS.map((c) => (
              <Link
                key={c}
                href={href({ channel: c })}
                className={chip(f.channel === c)}
                aria-current={f.channel === c ? "true" : undefined}
              >
                {CHANNEL_LABEL[c]}
              </Link>
            ))}
          </div>
        </div>
      </details>
      <form method="get" action="/admin/support" role="search" className="relative">
        {f.view !== "open" && <input type="hidden" name="view" value={f.view} />}
        {f.type && <input type="hidden" name="type" value={f.type} />}
        {f.channel && <input type="hidden" name="channel" value={f.channel} />}
        <label htmlFor="inbox-q" className="sr-only">
          Search tickets
        </label>
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
        />
        <input
          id="inbox-q"
          name="q"
          defaultValue={f.q ?? ""}
          placeholder="Search name, phone, T-number…"
          className="min-h-11 w-full rounded-input border border-line-strong bg-surface pr-3 pl-9 text-[15px] focus-visible:outline-2 focus-visible:outline-green"
        />
      </form>
      <ul
        className="flex min-h-0 flex-col divide-y divide-line overflow-y-auto rounded-card-admin border border-line bg-surface"
        aria-label="Tickets"
      >
        {rows.map((t) => {
          const Icon = CHANNEL_ICON[t.channel as keyof typeof CHANNEL_ICON] ?? Mail;
          const active = f.ticket === t.id;
          return (
            <li key={t.id}>
              <Link
                href={`/admin/support?${inboxQuery(f, { ticket: t.id })}`}
                scroll={false}
                aria-current={active ? "true" : undefined}
                data-ticket={t.number}
                className={cn(
                  "flex flex-col gap-1 px-3 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green",
                  active ? "bg-green-tint" : "hover:bg-admin-ground",
                )}
              >
                <span className="flex items-center gap-2">
                  <Icon aria-hidden className="size-4 shrink-0 text-ink-muted" />
                  <span className="sr-only">
                    {CHANNEL_LABEL[t.channel as keyof typeof CHANNEL_LABEL]}:
                  </span>
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate text-[15px]",
                      t.awaitingUs ? "font-bold text-ink" : "font-semibold text-ink-2",
                    )}
                  >
                    {t.who}
                  </span>
                  <span className="shrink-0 text-xs text-ink-muted">{when(t.at)}</span>
                </span>
                <span className="truncate text-sm font-semibold text-ink">
                  T-{t.number} · {t.subject}
                </span>
                <span className="line-clamp-2 text-sm text-ink-2">{t.preview}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-pill bg-neutral-tint px-2 py-0.5 text-xs font-semibold text-ink-2">
                    {TYPE_LABEL[t.type as keyof typeof TYPE_LABEL]}
                  </span>
                  {(t.priority === "HIGH" || t.priority === "URGENT") && (
                    <span className="rounded-pill bg-coral-tint px-2 py-0.5 text-xs font-semibold text-coral">
                      {t.priority === "URGENT" ? "Urgent" : "High"}
                    </span>
                  )}
                  {t.status !== "RESOLVED" && t.status !== "CLOSED" && (
                    <SlaChip dueAt={t.slaDueAt} state={t.sla} />
                  )}
                  {t.status === "PENDING" && (
                    <span className="text-xs font-semibold text-ink-muted">Waiting on client</span>
                  )}
                  {t.assignee && <span className="text-xs text-ink-muted">· {t.assignee}</span>}
                </span>
              </Link>
            </li>
          );
        })}
        {!rows.length && <li className="px-4 py-10 text-center text-ink-2">No tickets here.</li>}
      </ul>
    </div>
  );
}
