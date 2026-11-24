import Link from "next/link";
import { Star } from "lucide-react";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { TicketThread } from "@/server/services/support/inbox";

import { SlaChip } from "./inbox-client";

const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
const box = "flex flex-col gap-2 rounded-card-admin border border-line bg-surface p-4";
const h3 = "font-display text-base font-bold text-ink";
const PLAN: Record<string, string> = {
  WEEKLY: "Weekly",
  BIWEEKLY: "Every 2 weeks",
  EVERY_4_WEEKS: "Every 4 weeks",
  MONTHLY: "Monthly",
};

/** Right pane: SLA, client summary, linked visit (+ re-clean), incidents. */
export function ContextPanel({ t, actions }: { t: TicketThread; actions?: React.ReactNode }) {
  const c = t.client;
  const s = t.clientSummary;
  return (
    <aside aria-label="Ticket context" className="flex flex-col gap-3">
      {actions}
      <section aria-labelledby="ctx-sla" className={box}>
        <h3 id="ctx-sla" className={h3}>
          SLA
        </h3>
        {t.slaDueAt ? (
          <div className="flex flex-wrap items-center gap-2 text-[15px]">
            <SlaChip dueAt={t.slaDueAt.toISOString()} state={t.sla} />
            <span className="text-ink-2">due {day(t.slaDueAt)}</span>
          </div>
        ) : (
          <p className="text-ink-2">No SLA on this ticket.</p>
        )}
        <p className="text-sm text-ink-muted">
          First response: {t.firstResponseAt ? day(t.firstResponseAt) : "not yet"}
        </p>
      </section>

      <section aria-labelledby="ctx-client" className={box}>
        <h3 id="ctx-client" className={h3}>
          Client
        </h3>
        {c ? (
          <>
            <Link
              href={`/admin/clients/${c.id}`}
              className="text-[15px] font-semibold text-ink underline"
            >
              {c.displayName}
            </Link>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-ink-muted">Phone</dt>
              <dd>
                {c.contacts[0]?.phone ?? c.phone ?? "—"}
                {t.smsOptedOut && (
                  <span className="ml-1 font-semibold text-coral">(texted STOP)</span>
                )}
              </dd>
              <dt className="text-ink-muted">Email</dt>
              <dd className="truncate">{c.contacts[0]?.email ?? c.email ?? "—"}</dd>
              <dt className="text-ink-muted">Plan</dt>
              <dd>{s?.plan ? (PLAN[s.plan] ?? s.plan) : "None"}</dd>
              <dt className="text-ink-muted">Balance</dt>
              <dd className={cn(s && s.balanceCents > 0 && "font-semibold text-coral")}>
                {s ? formatCents(s.balanceCents) : "—"}
                {c.creditBalanceCents > 0 ? ` · ${formatCents(c.creditBalanceCents)} credit` : ""}
              </dd>
              <dt className="text-ink-muted">Rating</dt>
              <dd>
                {s?.avgRating ? (
                  <span className="inline-flex items-center gap-1">
                    <Star aria-hidden className="size-3.5 fill-sun text-sun-ink" />
                    {s.avgRating.toFixed(1)} ({s.ratings})
                  </span>
                ) : (
                  "No ratings"
                )}
              </dd>
              <dt className="text-ink-muted">Tickets</dt>
              <dd>{s?.tickets ?? 0}</dd>
            </dl>
          </>
        ) : (
          <p className="text-[15px] text-ink-2">
            Not matched to a client.{t.contactName ? ` ${t.contactName}` : ""}
            {t.contactPhone ? ` · ${t.contactPhone}` : ""}
            {t.contactEmail ? ` · ${t.contactEmail}` : ""}
          </p>
        )}
      </section>

      <section aria-labelledby="ctx-job" className={box}>
        <h3 id="ctx-job" className={h3}>
          Visit
        </h3>
        {t.job ? (
          <>
            <Link
              href={`/admin/jobs/${t.job.id}`}
              className="text-[15px] font-semibold text-ink underline"
            >
              J-{t.job.number} · {t.job.service.name}
            </Link>
            <p className="text-sm text-ink-2">
              {day(t.job.windowStart)} · {t.job.property.line1}, {t.job.property.city}
            </p>
            <p className="text-sm text-ink-2">
              Team:{" "}
              {t.job.assignments
                .map((a) => `${a.staff.firstName} ${a.staff.lastName[0] ?? ""}.`)
                .join(", ") || "—"}{" "}
              · {t.job._count.photos} photo{t.job._count.photos === 1 ? "" : "s"}
            </p>
            {t.job.rating && (
              <p className="text-sm text-ink-2">
                Rated {t.job.rating}/5{t.job.ratingComment ? `: “${t.job.ratingComment}”` : ""}
              </p>
            )}
          </>
        ) : (
          <p className="text-ink-2">No visit linked.</p>
        )}
        {t.recleanJob && (
          <p className="rounded-xl bg-green-tint px-3 py-2 text-sm font-semibold text-green-dark">
            Re-clean{" "}
            <Link href={`/admin/jobs/${t.recleanJob.id}`} className="underline">
              J-{t.recleanJob.number}
            </Link>{" "}
            · {day(t.recleanJob.windowStart)}
          </p>
        )}
      </section>

      {t.incidents.length > 0 && (
        <section aria-labelledby="ctx-inc" className={box}>
          <h3 id="ctx-inc" className={h3}>
            Incidents
          </h3>
          <ul className="flex flex-col gap-2 text-sm">
            {t.incidents.map((i) => (
              <li key={i.id}>
                <Link
                  href={`/admin/quality/incidents/${i.id}`}
                  className="font-semibold text-ink underline"
                >
                  {i.type.toLowerCase().replace("_", " ")}
                </Link>{" "}
                · {i.status.toLowerCase().replace("_", " ")} · claim{" "}
                {i.claimStatus.toLowerCase().replace("_", " ")}
                {i.estimatedCostCents ? ` · est. ${formatCents(i.estimatedCostCents)}` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
