import Link from "next/link";

import { cn } from "@/lib/utils";
import { InspectionForm } from "@/components/admin/quality/inspection-form";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { inspectableJobs, listInspections } from "@/server/services/quality/inspections";

export const metadata = { title: "Inspections" };
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
  }).format(d);

export default async function InspectionsPage() {
  const user = await requirePermission("quality.view", { resource: "/admin/quality/inspections" });
  const edit = can(user, "quality.edit");
  const [{ rows }, jobs] = await Promise.all([listInspections(90), edit ? inspectableJobs() : []]);
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {edit && (
        <section
          aria-labelledby="new-h"
          className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
        >
          <h2 id="new-h" className="font-display text-lg font-bold text-ink">
            New inspection
          </h2>
          <InspectionForm
            jobs={jobs.map((j) => ({
              id: j.id,
              label: `J-${j.number} · ${j.client.displayName} · ${day(j.windowStart)}${j.assignments.length ? ` · ${j.assignments.map((a) => a.staff.firstName).join(", ")}` : ""}`,
              tasks: j.checklistResults.map((t) => ({ id: t.id, room: t.room, label: t.label })),
            }))}
          />
        </section>
      )}
      <section
        aria-labelledby="list-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <h2 id="list-h" className="font-display text-lg font-bold text-ink">
          Last 90 days
        </h2>
        <ul className="flex flex-col divide-y divide-line">
          {rows.map((r) => (
            <li
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-[15px]"
              data-inspection-score={r.score}
            >
              <span className="min-w-0">
                <Link href={`/admin/jobs/${r.job.id}`} className="font-semibold text-ink underline">
                  J-{r.job.number}
                </Link>{" "}
                · {r.job.client.displayName} · {day(r.inspectedAt)}
                <span className="block text-sm text-ink-2">
                  By {r.by} · team:{" "}
                  {r.job.assignments.map((a) => a.staff.firstName).join(", ") || "—"}
                  {r._count.photos
                    ? ` · ${r._count.photos} photo${r._count.photos === 1 ? "" : "s"}`
                    : ""}
                </span>
              </span>
              <span
                className={cn(
                  "rounded-pill px-3 py-1 text-sm font-bold tabular-nums",
                  r.score >= 90
                    ? "bg-green-tint text-green-dark"
                    : r.score >= 70
                      ? "bg-sun-tint text-sun-ink"
                      : "bg-coral-tint text-coral",
                )}
              >
                {r.score}
              </span>
            </li>
          ))}
          {!rows.length && <li className="py-6 text-center text-ink-2">No inspections yet.</li>}
        </ul>
      </section>
    </div>
  );
}
