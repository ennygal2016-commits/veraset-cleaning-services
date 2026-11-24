import Link from "next/link";
import { ClipboardCheck, RotateCcw, ShieldAlert, Star } from "lucide-react";

import { formatCents } from "@/lib/money";
import { StatCard } from "@/components/ui/stat-card";
import { listInspections } from "@/server/services/quality/inspections";
import { qualityOverview } from "@/server/services/quality/overview";

export const metadata = { title: "Quality control" };
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
  }).format(d);

export default async function QualityOverview() {
  const [o, { staffAverages }] = await Promise.all([qualityOverview(), listInspections(90)]);
  return (
    <div className="flex flex-col gap-5">
      <section
        aria-label="Quality at a glance"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard
          label="Inspection average"
          value={o.inspectionAvg === null ? "—" : `${o.inspectionAvg}/100`}
          hint={`${o.inspections} inspections · 90 days`}
          icon={ClipboardCheck}
        />
        <StatCard
          label="Re-clean rate"
          value={`${o.recleanRatePct}%`}
          hint={`${o.recleans} re-cleans · 30 days`}
          icon={RotateCcw}
        />
        <StatCard
          label="Low ratings"
          value={String(o.lowRatings.length)}
          hint="3 stars or fewer · 30 days"
          icon={Star}
        />
        <StatCard
          label="Open incidents"
          value={String(o.openIncidents)}
          hint={
            o.openIncidentCostCents
              ? `${formatCents(o.openIncidentCostCents)} estimated`
              : "No open costs"
          }
          icon={ShieldAlert}
        />
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        <section
          aria-labelledby="low-h"
          className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
        >
          <h2 id="low-h" className="font-display text-lg font-bold text-ink">
            Low ratings to follow up
          </h2>
          <ul className="flex flex-col divide-y divide-line">
            {o.lowRatings.map((j) => (
              <li
                key={j.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-[15px]"
              >
                <span className="min-w-0">
                  <Link href={`/admin/jobs/${j.id}`} className="font-semibold text-ink underline">
                    J-{j.number}
                  </Link>{" "}
                  · {j.client.displayName} · {j.rating}/5 · {day(j.ratedAt!)}
                  {j.ratingComment && (
                    <span className="block truncate text-sm text-ink-2">“{j.ratingComment}”</span>
                  )}
                </span>
                {j.tickets[0] ? (
                  <Link
                    href={`/admin/support/${j.tickets[0].id}`}
                    className="text-sm font-semibold text-green underline"
                  >
                    T-{j.tickets[0].number} ·{" "}
                    {j.recleans.length
                      ? "re-clean booked"
                      : j.tickets[0].status.toLowerCase().replace("_", " ")}
                  </Link>
                ) : (
                  <span className="text-sm text-ink-muted">No ticket</span>
                )}
              </li>
            ))}
            {!o.lowRatings.length && (
              <li className="py-6 text-center text-ink-2">No low ratings in the last 30 days.</li>
            )}
          </ul>
        </section>
        <section
          aria-labelledby="staff-h"
          className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
        >
          <h2 id="staff-h" className="font-display text-lg font-bold text-ink">
            Inspection average by cleaner
          </h2>
          <table className="w-full text-[15px]">
            <caption className="sr-only">
              Average inspection score per cleaner, last 90 days, lowest first
            </caption>
            <thead>
              <tr className="border-b border-line text-left text-sm text-ink-2">
                <th className="py-2 font-semibold">Cleaner</th>
                <th className="py-2 text-right font-semibold">Inspections</th>
                <th className="py-2 text-right font-semibold">Average</th>
              </tr>
            </thead>
            <tbody>
              {staffAverages.map((s) => (
                <tr key={s.id} className="border-b border-line last:border-0">
                  <td className="py-2">
                    <Link href={`/admin/staff/${s.id}/performance`} className="text-ink underline">
                      {s.name}
                    </Link>
                  </td>
                  <td className="py-2 text-right tabular-nums">{s.count}</td>
                  <td
                    className={`py-2 text-right font-semibold tabular-nums ${s.avg < 70 ? "text-coral" : ""}`}
                  >
                    {s.avg}
                  </td>
                </tr>
              ))}
              {!staffAverages.length && (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-ink-2">
                    No inspections yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
