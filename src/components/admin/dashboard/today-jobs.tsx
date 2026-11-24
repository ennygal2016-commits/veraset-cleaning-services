"use client";

import * as React from "react";
import Link from "next/link";

import { StatusChip } from "@/components/ui/status-chip";
import { liveJobsAction } from "@/server/actions/admin";
import type { TodayJob } from "@/server/services/dashboard";

const POLL_MS = 30_000;

/** Today's jobs; statuses (and "late") refresh every 30 s while the tab is visible. */
export function TodayJobs({ initial }: { initial: TodayJob[] }) {
  const [jobs, setJobs] = React.useState(initial);
  const [updated, setUpdated] = React.useState<Date | null>(null);
  React.useEffect(() => setJobs(initial), [initial]);
  React.useEffect(() => {
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const live = new Map((await liveJobsAction()).map((j) => [j.id, j]));
        setJobs((list) =>
          list.map((j) =>
            live.has(j.id)
              ? { ...j, status: live.get(j.id)!.status, late: live.get(j.id)!.late }
              : j,
          ),
        );
        setUpdated(new Date());
      } catch {
        /* keep the last known statuses */
      }
    };
    const id = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  if (!jobs.length) return <p className="py-6 text-ink-2">No jobs today.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-[15px]">
        <caption className="sr-only">Today&apos;s jobs. Statuses refresh every 30 seconds.</caption>
        <thead className="text-xs tracking-[0.08em] text-ink-muted uppercase">
          <tr>
            <th scope="col" className="py-2 pr-3">
              Window
            </th>
            <th scope="col" className="pr-3">
              Client
            </th>
            <th scope="col" className="pr-3">
              Service
            </th>
            <th scope="col" className="pr-3">
              Team
            </th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {jobs.map((j) => (
            <tr key={j.id} className="align-top">
              <td className="py-3 pr-3 font-semibold whitespace-nowrap text-ink tabular-nums">
                {j.window}
              </td>
              <td className="py-3 pr-3">
                <Link href={j.href} className="font-medium text-ink hover:underline">
                  {j.client}
                </Link>
                <span className="block text-sm text-ink-muted">
                  J-{j.number} · {j.address}
                </span>
              </td>
              <td className="py-3 pr-3 text-ink-2">{j.service}</td>
              <td className="py-3 pr-3 text-ink-2">
                {j.team.length ? (
                  j.team.join(", ")
                ) : (
                  <span className="font-semibold text-coral">Unassigned</span>
                )}
              </td>
              <td className="py-3">
                {j.late ? (
                  <StatusChip kind="job" status="late" />
                ) : (
                  <StatusChip kind="job" status={j.status.toLowerCase() as "confirmed"} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-ink-muted" aria-live="polite">
        {updated
          ? `Live — updated ${updated.toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit", second: "2-digit" })}`
          : "Live — refreshes every 30 s"}
      </p>
    </div>
  );
}
