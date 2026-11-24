import { notFound } from "next/navigation";
import { Settings2 } from "lucide-react";
import Link from "next/link";

import { ContextPanel } from "@/components/admin/support/context-panel";
import { Composer } from "@/components/admin/support/composer";
import { InboxRefresher } from "@/components/admin/support/inbox-client";
import { InboxList } from "@/components/admin/support/inbox-list";
import {
  LogCallDialog,
  TicketButtons,
  TicketFields,
} from "@/components/admin/support/ticket-actions";
import { ThreadView } from "@/components/admin/support/ticket-thread";
import { cn } from "@/lib/utils";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { addDaysYmd, torontoYmd } from "@/server/services/pricing-time";
import {
  inboxQuery,
  listInbox,
  parseInboxFilters,
  supportTeam,
  ticketThread,
} from "@/server/services/support/inbox";
import { listCannedReplies } from "@/server/services/support/policy";

export const metadata = { title: "Support inbox" };

const jobLabel = (j: { number: number; windowStart: Date }) =>
  `J-${j.number} · ${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", month: "short", day: "numeric" }).format(j.windowStart)}`;

/** Three panes: ticket list (filters, SLA countdowns) · thread + composer · context and actions. URL-driven (?view, ?type, ?channel, ?q, ?ticket). */
export default async function SupportInbox({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePermission("support.view", { resource: "/admin/support" });
  const f = parseInboxFilters(await searchParams);
  const edit = can(user, "support.edit");
  const [{ rows, counts }, t, team, canned] = await Promise.all([
    listInbox(f, user.id),
    f.ticket ? ticketThread(f.ticket) : null,
    edit ? supportTeam() : [],
    edit ? listCannedReplies() : [],
  ]);
  if (f.ticket && !t) notFound();
  const backHref = `/admin/support${inboxQuery(f, { ticket: undefined }) ? `?${inboxQuery(f, { ticket: undefined })}` : ""}`;
  const primary = t?.client?.contacts[0];
  const replyTo = t
    ? t.channel === "CHAT"
      ? "the website chat"
      : (t.contactEmail ?? primary?.email ?? t.client?.email ?? null)
    : null;
  const smsTo = t ? (t.contactPhone ?? primary?.phone ?? t.client?.phone ?? null) : null;
  const jobs = t
    ? [
        ...(t.job && !t.recentJobs.some((j) => j.id === t.job!.id)
          ? [{ id: t.job.id, number: t.job.number, windowStart: t.job.windowStart }]
          : []),
        ...t.recentJobs,
      ].map((j) => ({ id: j.id, label: jobLabel(j) }))
    : [];

  return (
    <div className="flex flex-col gap-4">
      <InboxRefresher />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-ink">
          Support inbox
        </h1>
        <div className="flex flex-wrap gap-2">
          {edit && <LogCallDialog />}
          {edit && (
            <Link
              href="/admin/settings/support"
              className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
            >
              <Settings2 aria-hidden className="size-4" /> SLA and replies
            </Link>
          )}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)] lg:items-start xl:grid-cols-[minmax(280px,340px)_minmax(0,1fr)_minmax(260px,320px)]">
        <div
          className={cn(
            "lg:sticky lg:top-20 lg:max-h-[calc(100dvh-7rem)] lg:overflow-hidden",
            t && "hidden lg:flex lg:flex-col",
          )}
        >
          <InboxList f={f} rows={rows} counts={counts} />
        </div>
        {t ? (
          <>
            <ThreadView t={t} backHref={backHref}>
              {edit && (
                <Composer
                  key={t.id}
                  ticketId={t.id}
                  replyTo={replyTo}
                  smsTo={smsTo}
                  smsBlocked={
                    t.smsOptedOut
                      ? "This number texted STOP"
                      : primary && !primary.notifySms
                        ? "The contact has turned off texts"
                        : null
                  }
                  canned={canned}
                  firstName={primary?.firstName ?? t.contactName?.split(" ")[0] ?? "there"}
                />
              )}
            </ThreadView>
            <div className="lg:col-span-2 xl:col-span-1">
              <ContextPanel
                t={t}
                actions={
                  edit ? (
                    <section
                      aria-label="Manage ticket"
                      className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
                    >
                      <TicketFields ticket={t} team={team} jobs={jobs} me={user.id} />
                      <TicketButtons
                        ticket={t}
                        tomorrow={addDaysYmd(torontoYmd(new Date()), 1)}
                        can={{
                          reclean: can(user, "jobs.edit"),
                          credit: can(user, "invoices.refund"),
                          incident: can(user, "quality.edit"),
                        }}
                      />
                      <LogCallDialog ticketId={t.id} />
                    </section>
                  ) : undefined
                }
              />
            </div>
          </>
        ) : (
          <div className="hidden rounded-card-admin border border-dashed border-line-strong bg-surface p-10 text-center text-ink-2 lg:block xl:col-span-2">
            Choose a ticket to read the conversation.
          </div>
        )}
      </div>
    </div>
  );
}
