import Link from "next/link";
import { ClipboardCheck } from "lucide-react";

import { StatusChip } from "@/components/ui/status-chip";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { formatWindow } from "@/server/services/pricing-time";
import { teamDay } from "@/server/services/staff-app/team";

export const metadata = { title: "My team" };

/** Team lead: everyone's visits today with checklist progress and inspection status. */
export default async function StaffTeam() {
  const user = await requirePermission("quality.edit", { resource: "/staff/team" });
  const data = await teamDay(user);
  if (!data) return <p className="text-ink-2">No team found for your profile.</p>;
  return (
    <div className="flex flex-col gap-4">
      {can(user, "reports.team") && (
        <Link
          href="/staff/team/kpis"
          className="inline-flex min-h-11 items-center self-start rounded-pill border border-line-strong bg-surface px-4 text-[15px] font-semibold text-ink"
        >
          Team KPIs
        </Link>
      )}
      <p className="text-[15px] text-ink-2">
        {data.teamNames.length ? data.teamNames.join(", ") : "Your visits"} · {data.jobs.length}{" "}
        visit{data.jobs.length === 1 ? "" : "s"} today
      </p>
      <ul className="flex flex-col gap-3">
        {data.jobs.map((j) => {
          const done = j.checklistResults.filter((r) => r.status !== "PENDING").length;
          const total = j.checklistResults.length;
          const inspected = j.inspections.at(-1);
          const canInspect = ["IN_PROGRESS", "COMPLETED", "INVOICED", "PAID"].includes(j.status);
          return (
            <li
              key={j.id}
              className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4"
              data-team-job={j.id}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink-muted">
                    {formatWindow(j.windowStart, j.windowEnd)} · J-{j.number}
                  </p>
                  <p className="truncate font-semibold text-ink">
                    {j.client.displayName} · {j.service.name}
                  </p>
                  <p className="text-sm text-ink-2">
                    {j.property.line1}, {j.property.city}
                  </p>
                </div>
                <StatusChip kind="job" status={j.status.toLowerCase() as "scheduled"} />
              </div>
              <p className="text-sm text-ink-2">
                Crew:{" "}
                {j.assignments
                  .map(
                    (a) =>
                      `${a.staff.preferredName ?? a.staff.firstName}${a.role === "LEAD" ? " (lead)" : ""}`,
                  )
                  .join(", ")}
              </p>
              {total > 0 && (
                <div
                  className="h-2 overflow-hidden rounded-pill bg-green-tint"
                  role="progressbar"
                  aria-label={`Checklist ${done} of ${total}`}
                  aria-valuenow={Math.round((done / total) * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="h-full bg-green" style={{ width: `${(done / total) * 100}%` }} />
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink-2">
                  {inspected ? `Inspected · ${inspected.score}%` : `${done}/${total} tasks`}
                </span>
                {canInspect && (
                  <Link
                    href={`/staff/team/${j.id}`}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-pill bg-green px-4 text-sm font-semibold text-on-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
                  >
                    <ClipboardCheck aria-hidden className="size-4" />{" "}
                    {inspected ? "Inspect again" : "Inspect"}
                  </Link>
                )}
              </div>
            </li>
          );
        })}
        {!data.jobs.length && (
          <li className="rounded-card border border-line bg-surface p-6 text-center text-ink-2">
            No team visits today.
          </li>
        )}
      </ul>
    </div>
  );
}
