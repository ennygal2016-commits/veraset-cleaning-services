import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { CHANNEL_LABEL } from "@/lib/support";
import { cn } from "@/lib/utils";
import { StatusChip } from "@/components/ui/status-chip";
import type { TicketThread } from "@/server/services/support/inbox";

import { CHANNEL_ICON } from "./inbox-list";

const at = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
const STATUS: Record<string, string> = {
  OPEN: "open",
  PENDING: "pending",
  IN_PROGRESS: "in_progress",
  RESOLVED: "resolved",
  CLOSED: "closed",
};

/** Middle pane header + conversation: client messages left, team replies right, internal notes in yellow, system lines centred. */
export function ThreadView({
  t,
  backHref,
  children,
}: {
  t: TicketThread;
  backHref: string;
  children?: React.ReactNode;
}) {
  const Icon = CHANNEL_ICON[t.channel as keyof typeof CHANNEL_ICON];
  return (
    <section aria-labelledby="thread-h" className="flex min-h-0 flex-col gap-3">
      <header className="flex flex-col gap-2 rounded-card-admin border border-line bg-surface p-4">
        <Link
          href={backHref}
          scroll={false}
          className="inline-flex min-h-11 w-fit items-center gap-1 text-sm font-semibold text-green underline lg:hidden"
        >
          <ArrowLeft aria-hidden className="size-4" /> All tickets
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="thread-h" className="min-w-0 flex-1 font-display text-xl font-bold text-ink">
            T-{t.number} · {t.subject}
          </h2>
          <StatusChip
            kind="ticket"
            status={
              (t.sla === "breached" && !["RESOLVED", "CLOSED"].includes(t.status)
                ? "breached"
                : STATUS[t.status]) as "open"
            }
          />
        </div>
        <p className="flex items-center gap-1.5 text-sm text-ink-2">
          {Icon && <Icon aria-hidden className="size-4" />}{" "}
          {CHANNEL_LABEL[t.channel as keyof typeof CHANNEL_LABEL]} · opened{" "}
          {at(t.createdAt.toISOString())}
          {t.assignee ? ` · ${t.assignee.name}` : " · unassigned"}
        </p>
      </header>
      <ol
        className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1"
        aria-label="Conversation"
        data-testid="ticket-thread"
      >
        {t.messages.map((m) => {
          if (m.authorType === "SYSTEM")
            return (
              <li key={m.id} className="mx-auto max-w-[90%] text-center text-xs text-ink-muted">
                {m.body} · {at(m.at)}
              </li>
            );
          const mine = m.authorType !== "CLIENT";
          return (
            <li
              key={m.id}
              data-message-kind={m.isInternal ? "note" : mine ? "team" : "client"}
              className={cn(
                "flex max-w-[85%] flex-col gap-1 rounded-card-admin border p-3",
                m.isInternal
                  ? "self-end border-sun bg-sun-tint"
                  : mine
                    ? "self-end border-green-tint bg-green-tint"
                    : "self-start border-line bg-surface",
              )}
            >
              <span className="flex flex-wrap items-center gap-x-2 text-xs font-semibold text-ink-2">
                <span className="text-ink">{m.author}</span>
                {m.isInternal ? (
                  <span className="text-sun-ink">Internal note</span>
                ) : m.channel ? (
                  <span>
                    {CHANNEL_LABEL[m.channel as keyof typeof CHANNEL_LABEL] ?? m.channel}
                    {m.toAddress && mine ? ` to ${m.toAddress}` : ""}
                  </span>
                ) : null}
                <span className="font-normal text-ink-muted">{at(m.at)}</span>
              </span>
              <p className="text-[15px] whitespace-pre-wrap text-ink">{m.body}</p>
              {m.attachments.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {m.attachments.map((a) => (
                    <li key={a.url}>
                      <a
                        href={a.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block focus-visible:outline-2 focus-visible:outline-green"
                      >
                        {a.image ? (
                          // eslint-disable-next-line @next/next/no-img-element -- signed private URLs
                          <img
                            src={a.url}
                            alt={a.name}
                            className="size-20 rounded-lg object-cover"
                          />
                        ) : (
                          <span className="text-sm text-green underline">{a.name}</span>
                        )}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      {children}
    </section>
  );
}
