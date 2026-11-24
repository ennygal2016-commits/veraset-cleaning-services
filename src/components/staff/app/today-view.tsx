"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarCheck, ChevronRight, MapPin, Megaphone, Navigation } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusChip } from "@/components/ui/status-chip";
import {
  currentAndNext,
  directionsUrl,
  type AppJob,
  type StaffToday,
} from "@/lib/staff-offline/apply";

import { CheckInButton, OnMyWayButton } from "./field-actions";
import { SeedSnapshot, useStaffApp, useWarmPages } from "./provider";

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-CA", {
    timeZone: "America/Toronto",
    hour: "numeric",
    minute: "2-digit",
  });
export const windowLabel = (j: Pick<AppJob, "windowStart" | "windowEnd">) =>
  `${time(j.windowStart)} – ${time(j.windowEnd)}`;
export const hm = (min: number) =>
  `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, "0")}m`;
const money = (c: number) =>
  (c / 100).toLocaleString("en-CA", { style: "currency", currency: "CAD" });
export const statusKey = (s: string) => s.toLowerCase() as "scheduled";

function useNow(ms = 30_000) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

export function useIsIos() {
  const [ios, setIos] = React.useState(false);
  React.useEffect(
    () =>
      setIos(
        /iPad|iPhone|iPod/.test(navigator.userAgent) ||
          (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
      ),
    [],
  );
  return ios;
}

function greeting(now: number) {
  const h = Number(
    new Date(now).toLocaleString("en-CA", {
      timeZone: "America/Toronto",
      hour: "numeric",
      hour12: false,
    }),
  );
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function Stats({ t, now }: { t: StaffToday; now: number }) {
  const since = t.clock.onTheClockSince ? new Date(t.clock.onTheClockSince).getTime() : null;
  const live = since ? Math.max(0, Math.round((now - since) / 60_000)) : 0;
  const snapshotLive = since
    ? Math.max(0, Math.round((new Date(t.generatedAt).getTime() - since) / 60_000))
    : 0;
  const week = t.stats.weekMinutes + Math.max(0, live - snapshotLive);
  const items = [
    { label: "On the clock", value: since ? hm(live) : "Off" },
    { label: "Hours this week", value: hm(week) },
    { label: "Tips this week", value: money(t.stats.weekTipsCents) },
  ];
  return (
    <dl className="grid grid-cols-3 divide-x divide-ink-line rounded-card bg-ink p-4 text-on-ink">
      {items.map((i) => (
        <div key={i.label} className="px-2 first:pl-0 last:pr-0">
          <dt className="text-xs font-semibold text-on-ink-muted">{i.label}</dt>
          <dd className="mt-1 font-display text-lg font-bold tabular-nums">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Progress({ job }: { job: AppJob }) {
  const total = job.tasks.length;
  const done = job.tasks.filter((x) => x.status !== "PENDING").length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div>
      <div className="flex justify-between text-sm font-semibold text-ink-2">
        <span>Checklist</span>
        <span>
          {done} of {total}
        </span>
      </div>
      <div
        className="mt-1.5 h-2.5 overflow-hidden rounded-pill bg-green-tint"
        role="progressbar"
        aria-label="Checklist progress"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-pill bg-green transition-[width]"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function JobHead({ job }: { job: AppJob }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink-muted">
          {windowLabel(job)} · {job.service}
        </p>
        <p className="truncate text-lg font-semibold text-ink">{job.client}</p>
        <p className="flex items-center gap-1 text-[15px] text-ink-2">
          <MapPin aria-hidden className="size-4 shrink-0" />{" "}
          <span className="truncate">{job.address}</span>
        </p>
      </div>
      <StatusChip kind="job" status={statusKey(job.status)} />
    </div>
  );
}

export function TodayView({
  initial,
  unacknowledged,
}: {
  initial: StaffToday;
  unacknowledged: number;
}) {
  const { today } = useStaffApp();
  const t = today ?? initial;
  const now = useNow();
  const ios = useIsIos();
  const { current, next } = currentAndNext(t);
  const rest = t.jobs.filter((j) => j !== current && j !== next);
  useWarmPages(t.jobs.map((j) => `/staff/jobs/${j.id}`));

  return (
    <div className="flex flex-col gap-5">
      <SeedSnapshot data={initial} />
      <div>
        <h2 className="font-display text-2xl font-bold text-ink">
          {greeting(now)}, {t.me.name}
        </h2>
        <p className="text-[15px] text-ink-2">
          {t.jobs.length
            ? `You have ${t.jobs.length} visit${t.jobs.length === 1 ? "" : "s"} today.`
            : "No visits today."}
        </p>
      </div>
      <Stats t={t} now={now} />
      {unacknowledged > 0 && (
        <Link
          href="/staff/schedule"
          className="flex min-h-12 items-center justify-between rounded-card border border-sun bg-sun-tint px-4 font-semibold text-sun-ink focus-visible:outline-2 focus-visible:outline-green"
        >
          {unacknowledged} schedule change{unacknowledged === 1 ? "" : "s"} to acknowledge{" "}
          <ChevronRight aria-hidden className="size-5" />
        </Link>
      )}

      {current && (
        <section
          aria-labelledby="current-h"
          className="flex flex-col gap-3 rounded-card border-2 border-green bg-surface p-4"
        >
          <h3 id="current-h" className="text-xs font-bold tracking-wide text-green-dark uppercase">
            Current visit
          </h3>
          <JobHead job={current} />
          <Progress job={current} />
          <Button asChild size="lg">
            <Link href={`/staff/jobs/${current.id}`}>Open checklist</Link>
          </Button>
        </section>
      )}

      {next && (
        <section
          aria-labelledby="next-h"
          className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4"
        >
          <h3 id="next-h" className="text-xs font-bold tracking-wide text-ink-muted uppercase">
            Next up
          </h3>
          <JobHead job={next} />
          <div className="grid grid-cols-2 gap-2">
            <Button asChild variant="secondary" size="lg">
              <a href={directionsUrl(next, ios)} target="_blank" rel="noopener noreferrer">
                <Navigation aria-hidden /> Directions
              </a>
            </Button>
            {next.status === "SCHEDULED" ? (
              <OnMyWayButton job={next} />
            ) : (
              <Button asChild size="lg">
                <Link href={`/staff/jobs/${next.id}`}>Open visit</Link>
              </Button>
            )}
          </div>
          {next.status === "EN_ROUTE" && !current && (
            <CheckInButton job={next} radius={t.geofenceRadius} />
          )}
        </section>
      )}

      {rest.length > 0 && (
        <section aria-labelledby="rest-h">
          <h3 id="rest-h" className="mb-2 font-display text-lg font-bold text-ink">
            All visits today
          </h3>
          <ul className="flex flex-col gap-2">
            {rest.map((j) => (
              <li key={j.id}>
                <Link
                  href={`/staff/jobs/${j.id}`}
                  className="flex min-h-16 items-center justify-between gap-3 rounded-card border border-line bg-surface p-3 focus-visible:outline-2 focus-visible:outline-green"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink-muted">
                      {windowLabel(j)}
                    </span>
                    <span className="block truncate font-semibold text-ink">{j.client}</span>
                  </span>
                  <StatusChip kind="job" status={statusKey(j.status)} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!t.jobs.length && (
        <EmptyState
          icon={CalendarCheck}
          title="No visits today"
          description="Your upcoming visits and open shifts are under Schedule."
        />
      )}

      {t.announcements.length > 0 && (
        <section aria-labelledby="ann-h" className="flex flex-col gap-2">
          <h3
            id="ann-h"
            className="flex items-center gap-2 font-display text-lg font-bold text-ink"
          >
            <Megaphone aria-hidden className="size-5 text-green" /> From the office
          </h3>
          {t.announcements.map((a) => (
            <article
              key={a.id}
              className={
                a.pinned
                  ? "rounded-card border border-sun/40 bg-sun-tint p-4"
                  : "rounded-card border border-line bg-surface p-4"
              }
            >
              <h4 className="font-semibold text-ink">{a.title}</h4>
              <p className="mt-1 text-[15px] whitespace-pre-line text-ink-2">{a.body}</p>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
