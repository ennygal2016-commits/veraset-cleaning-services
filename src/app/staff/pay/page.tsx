import Link from "next/link";
import { Download } from "lucide-react";

import { AvailabilityEditor } from "@/components/staff/app/availability-editor";
import { requirePermission } from "@/server/auth/current-user";
import { getMyPay } from "@/server/services/staff-app/pay";
import { formatCents } from "@/lib/money";
import { torontoYmd } from "@/server/services/pricing-time";
import { cn } from "@/lib/utils";

export const metadata = { title: "Time & pay" };
const fmt = (ymd: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", ...o }).format(new Date(`${ymd}T12:00:00Z`));
const hm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-CA", {
    timeZone: "America/Toronto",
    hour: "numeric",
    minute: "2-digit",
  });
const STATUS: Record<string, { label: string; cls: string }> = {
  OPEN: { label: "On the clock", cls: "bg-green-tint text-green-dark" },
  SUBMITTED: { label: "Awaiting approval", cls: "bg-sun-tint text-sun-ink" },
  APPROVED: { label: "Approved", cls: "bg-green-tint text-green-dark" },
  REJECTED: { label: "Rejected", cls: "bg-coral-tint text-coral" },
};

/** Hours & pay: estimated gross for the period, this week's daily hours, entries, statements, time off, availability. */
export default async function StaffPay() {
  const user = await requirePermission("staffapp.access", { resource: "/staff/pay" });
  const pay = await getMyPay(user.id);
  if (!pay) return <p className="text-ink-2">No staff profile.</p>;
  const max = Math.max(8 * 60, ...pay.week.map((d) => d.minutes));
  const weekTotal = pay.week.reduce((s, d) => s + d.minutes, 0);
  const today = torontoYmd(new Date());

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="gross-h" className="rounded-card bg-ink p-5 text-on-ink">
        <h2 id="gross-h" className="text-sm font-semibold text-on-ink-muted">
          Estimated gross · {fmt(pay.period.start, { month: "short", day: "numeric" })} –{" "}
          {fmt(pay.period.end, { month: "short", day: "numeric" })}
        </h2>
        <p className="mt-1 font-display text-4xl font-bold tabular-nums">
          {formatCents(pay.estimatedGrossCents)}
        </p>
        <p className="mt-1 text-sm text-on-ink-muted">
          {hm(pay.periodMinutes)} worked · {formatCents(pay.tipsCents)} tips
          {pay.noPayRule ? " · pay rule not set up yet" : ""}
        </p>
        {pay.lines.length > 0 && (
          <dl className="mt-3 grid gap-1 border-t border-ink-line pt-3 text-sm">
            {pay.lines.map((l, i) => (
              <div key={i} className="flex justify-between">
                <dt className="text-on-ink-muted">{l.label}</dt>
                <dd className="tabular-nums">{formatCents(l.amountCents)}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="mt-3 text-xs text-on-ink-muted">
          Estimate before deductions; final pay uses approved hours.
        </p>
      </section>

      <section aria-labelledby="week-h" className="rounded-card border border-line bg-surface p-4">
        <h2 id="week-h" className="font-display text-lg font-bold text-ink">
          This week · {hm(weekTotal)}
        </h2>
        <ol className="mt-3 grid h-40 grid-cols-7 items-end gap-2" aria-label="Hours per day">
          {pay.week.map((d) => (
            <li key={d.ymd} className="flex h-full flex-col items-center justify-end gap-1">
              <span className="text-[11px] font-semibold text-ink-2 tabular-nums">
                {d.minutes ? (d.minutes / 60).toFixed(1) : ""}
              </span>
              <span
                aria-hidden
                className={cn("w-full rounded-t-md", d.ymd === today ? "bg-green" : "bg-green/40")}
                style={{ height: `${Math.max(d.minutes ? 4 : 2, (d.minutes / max) * 100)}%` }}
              />
              <span className="text-[11px] font-semibold text-ink-muted">
                <span className="sr-only">
                  {fmt(d.ymd, { weekday: "long" })}: {hm(d.minutes)}
                </span>
                <span aria-hidden>{fmt(d.ymd, { weekday: "narrow" })}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="entries-h" className="flex flex-col gap-2">
        <h2 id="entries-h" className="font-display text-lg font-bold text-ink">
          Time entries
        </h2>
        <ul className="flex flex-col gap-2">
          {pay.entries.map((e) => (
            <li
              key={e.id}
              className="flex items-center justify-between gap-3 rounded-card border border-line bg-surface p-3"
            >
              <span className="min-w-0 text-[15px]">
                <span className="block font-semibold text-ink">
                  {fmt(e.day, { weekday: "short", month: "short", day: "numeric" })} ·{" "}
                  {clock(e.clockInAt)}–{e.clockOutAt ? clock(e.clockOutAt) : "now"}
                </span>
                <span className="block truncate text-sm text-ink-2">
                  {e.job ?? "Time"}
                  {e.minutes != null ? ` · ${hm(e.minutes)}` : ""}
                  {e.tipsCents ? ` · ${formatCents(e.tipsCents)} tip` : ""}
                </span>
              </span>
              <span
                className={cn(
                  "shrink-0 rounded-pill px-2.5 py-0.5 text-xs font-semibold",
                  (STATUS[e.status] ?? STATUS.SUBMITTED!).cls,
                )}
              >
                {e.editPending ? "Edit pending" : (STATUS[e.status]?.label ?? e.status)}
              </span>
            </li>
          ))}
          {!pay.entries.length && (
            <li className="text-[15px] text-ink-muted">No time this pay period yet.</li>
          )}
        </ul>
      </section>

      <section aria-labelledby="stmt-h" className="flex flex-col gap-2">
        <h2 id="stmt-h" className="font-display text-lg font-bold text-ink">
          {pay.employmentType === "CONTRACTOR" ? "Statements" : "Earnings summaries"}
        </h2>
        <ul className="flex flex-col gap-2">
          {pay.statements.map((s) => (
            <li key={s.periodId}>
              <a
                href={`/staff/pay/statements/${s.periodId}`}
                className="flex min-h-12 items-center justify-between rounded-card border border-line bg-surface px-4 font-semibold text-ink focus-visible:outline-2 focus-visible:outline-green"
              >
                {fmt(s.start, { month: "short", day: "numeric" })} –{" "}
                {fmt(s.end, { month: "short", day: "numeric", year: "numeric" })}
                <Download aria-hidden className="size-5 text-green" />
              </a>
            </li>
          ))}
          {!pay.statements.length && (
            <li className="text-[15px] text-ink-muted">Available once a pay period is approved.</li>
          )}
        </ul>
      </section>

      <section aria-labelledby="off-h" className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 id="off-h" className="font-display text-lg font-bold text-ink">
            Time off
          </h2>
          <Link
            href="/staff/time-off"
            className="inline-flex min-h-11 items-center font-semibold text-green underline"
          >
            Request time off
          </Link>
        </div>
        <ul className="flex flex-col gap-2">
          {pay.timeOff.map((t) => (
            <li
              key={t.id}
              className="flex items-center justify-between rounded-card border border-line bg-surface p-3 text-[15px]"
            >
              <span>
                {torontoYmd(new Date(t.startsAt))}
                {torontoYmd(new Date(t.startsAt)) !==
                torontoYmd(new Date(new Date(t.endsAt).getTime() - 1))
                  ? ` to ${torontoYmd(new Date(new Date(t.endsAt).getTime() - 1))}`
                  : ""}
              </span>
              <span
                className={
                  t.status === "APPROVED"
                    ? "font-semibold text-green-dark"
                    : t.status === "DECLINED"
                      ? "font-semibold text-coral"
                      : "font-semibold text-sun-ink"
                }
              >
                {t.status.toLowerCase()}
              </span>
            </li>
          ))}
          {!pay.timeOff.length && (
            <li className="text-[15px] text-ink-muted">No recent requests.</li>
          )}
        </ul>
      </section>

      <section aria-labelledby="avail-h" className="rounded-card border border-line bg-surface p-4">
        <h2 id="avail-h" className="font-display text-lg font-bold text-ink">
          My availability
        </h2>
        <p className="mb-3 text-sm text-ink-2">
          When you can usually work. The office schedules around it.
        </p>
        <AvailabilityEditor initial={pay.availability} />
      </section>
    </div>
  );
}
