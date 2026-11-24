import Link from "next/link";
import { ChevronLeft, ChevronRight, PawPrint } from "lucide-react";

import { AcknowledgeButton, ClaimButton } from "@/components/staff/schedule-actions";
import { cn } from "@/lib/utils";
import { requirePermission } from "@/server/auth/current-user";
import { openShiftsFor } from "@/server/services/dispatch-shifts";
import { weekStartOf } from "@/server/services/payroll-engine";
import {
  addDaysYmd,
  formatWindow,
  torontoMinuteToUtc,
  torontoYmd,
} from "@/server/services/pricing-time";
import { myVisits } from "@/server/services/staff-schedule";

export const metadata = { title: "Schedule" };
const fmt = (ymd: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", ...o }).format(new Date(`${ymd}T12:00:00Z`));
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(d);
const navCls =
  "grid size-11 place-items-center rounded-pill border border-line bg-surface focus-visible:outline-2 focus-visible:outline-green";

/** Week view (Sun–Sat, ?week=yyyy-mm-dd): my published visits by day, acknowledgements, open shifts. */
export default async function StaffSchedule({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const user = await requirePermission("staffapp.access", { resource: "/staff/schedule" });
  const now = new Date();
  const today = torontoYmd(now);
  const q = (await searchParams).week;
  const week = weekStartOf(q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : today);
  const days = Array.from({ length: 7 }, (_, i) => addDaysYmd(week, i));
  const [visits, upcoming, shifts] = await Promise.all([
    myVisits(user.id, torontoMinuteToUtc(week, 0), torontoMinuteToUtc(addDaysYmd(week, 7), 0)),
    myVisits(
      user.id,
      new Date(now.getTime() - 3 * 3_600_000),
      new Date(now.getTime() + 14 * 86_400_000),
    ),
    openShiftsFor(user.id, now),
  ]);
  const unacked = upcoming.filter((v) => !v.acknowledgedAt);
  const byDay = (ymd: string) => visits.filter((v) => torontoYmd(v.job.windowStart) === ymd);
  const hours = (list: typeof visits) =>
    Math.round((list.reduce((s, v) => s + v.job.estimatedMinutes, 0) / 60) * 10) / 10;

  return (
    <div className="flex flex-col gap-6">
      {unacked.length > 0 && (
        <section
          className="flex flex-col gap-3 rounded-card border border-sun bg-sun-tint p-4"
          aria-labelledby="ack-h"
        >
          <h2 id="ack-h" className="font-display text-lg font-bold text-ink">
            {unacked.length} schedule change{unacked.length === 1 ? "" : "s"} to acknowledge
          </h2>
          <ul className="flex flex-col gap-2">
            {unacked.map((v) => (
              <li
                key={v.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-surface p-3"
                data-visit={v.job.id}
              >
                <span className="min-w-0 text-[15px]">
                  <span className="block font-semibold text-ink">
                    {day(v.job.windowStart)} · {formatWindow(v.job.windowStart, v.job.windowEnd)}
                  </span>
                  <span className="block truncate text-ink-2">
                    {v.job.client.displayName} ·{" "}
                    <span className="font-semibold text-sun-ink">New or changed</span>
                  </span>
                </span>
                <AcknowledgeButton assignmentId={v.id} />
              </li>
            ))}
          </ul>
          {unacked.length > 1 && <AcknowledgeButton all label="Acknowledge all" />}
        </section>
      )}

      <section aria-labelledby="week-h" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <Link
            href={`/staff/schedule?week=${addDaysYmd(week, -7)}`}
            aria-label="Previous week"
            className={navCls}
          >
            <ChevronLeft aria-hidden className="size-5" />
          </Link>
          <h2 id="week-h" className="text-center font-display text-lg font-bold text-ink">
            {fmt(days[0]!, { month: "short", day: "numeric" })} –{" "}
            {fmt(days[6]!, { month: "short", day: "numeric" })}
            <span className="block text-sm font-semibold text-ink-muted">
              {visits.length} visit{visits.length === 1 ? "" : "s"} · {hours(visits)} h
            </span>
          </h2>
          <Link
            href={`/staff/schedule?week=${addDaysYmd(week, 7)}`}
            aria-label="Next week"
            className={navCls}
          >
            <ChevronRight aria-hidden className="size-5" />
          </Link>
        </div>
        <ol className="grid grid-cols-7 gap-1" aria-label="Days this week">
          {days.map((d) => {
            const n = byDay(d).length;
            return (
              <li key={d}>
                <a
                  href={`#day-${d}`}
                  className={cn(
                    "flex min-h-16 flex-col items-center justify-center rounded-xl border text-center focus-visible:outline-2 focus-visible:outline-green",
                    d === today ? "border-green bg-green-tint" : "border-line bg-surface",
                  )}
                >
                  <span className="sr-only">
                    {fmt(d, { weekday: "long", month: "short", day: "numeric" })}: {n} visit
                    {n === 1 ? "" : "s"}
                  </span>
                  <span aria-hidden className="text-[11px] font-semibold text-ink-muted uppercase">
                    {fmt(d, { weekday: "short" })}
                  </span>
                  <span aria-hidden className="font-display text-lg font-bold text-ink">
                    {fmt(d, { day: "numeric" })}
                  </span>
                  <span
                    aria-hidden
                    className={cn("size-1.5 rounded-full", n ? "bg-green" : "bg-transparent")}
                  />
                </a>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-col gap-4">
          {days.map((d) => {
            const list = byDay(d);
            if (!list.length) return null;
            return (
              <div key={d} id={`day-${d}`} className="scroll-mt-20">
                <h3 className="mb-2 text-sm font-bold text-ink-2">
                  {fmt(d, { weekday: "long", month: "short", day: "numeric" })} · {hours(list)} h
                </h3>
                <ul className="flex flex-col gap-2">
                  {list.map((v) => (
                    <li
                      key={v.id}
                      className="flex flex-col gap-1 rounded-card border border-line bg-surface p-4"
                    >
                      <p className="text-sm font-semibold text-ink-muted">
                        {formatWindow(v.job.windowStart, v.job.windowEnd)}
                        {v.role === "LEAD" ? " · Lead" : ""}
                      </p>
                      <p className="font-semibold text-ink">
                        {v.job.client.displayName} · {v.job.service.name}
                      </p>
                      <p className="text-[15px] text-ink-2">
                        {v.job.property.line1}, {v.job.property.city}
                        {v.job.property.hasPets ? (
                          <span className="ml-2 inline-flex items-center gap-1">
                            <PawPrint aria-hidden className="size-4" /> pets
                          </span>
                        ) : null}
                      </p>
                      {d === today && (
                        <Link
                          href={`/staff/jobs/${v.job.id}`}
                          className="mt-1 inline-flex min-h-11 items-center font-semibold text-green underline"
                        >
                          Open visit
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {!visits.length && (
            <p className="rounded-card border border-line bg-surface p-6 text-center text-ink-2">
              No visits this week.
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="open-h" className="flex flex-col gap-3">
        <h2 id="open-h" className="font-display text-xl font-bold text-ink">
          Open shifts
        </h2>
        <ul className="flex flex-col gap-3">
          {shifts.map((s) => (
            <li
              key={s.jobId}
              className="flex items-center justify-between gap-3 rounded-card border border-dashed border-sun-ink bg-surface p-4"
              data-open-shift={s.jobId}
            >
              <div>
                <p className="text-sm font-semibold text-ink-muted">
                  {day(s.start)} · {formatWindow(s.start, s.windowEnd)}
                </p>
                <p className="font-semibold text-ink">
                  {s.service} · {s.city} · {Math.round((s.minutes / 60) * 10) / 10} h
                </p>
                {s.warnings.length > 0 && <p className="text-xs text-sun-ink">{s.warnings[0]}</p>}
              </div>
              {s.claim ? (
                <span className="text-sm font-semibold text-ink-2">
                  {s.claim === "PENDING" ? "Waiting for approval" : s.claim.toLowerCase()}
                </span>
              ) : (
                <ClaimButton jobId={s.jobId} />
              )}
            </li>
          ))}
          {!shifts.length && (
            <li className="text-[15px] text-ink-muted">No open shifts right now.</li>
          )}
        </ul>
      </section>
    </div>
  );
}
