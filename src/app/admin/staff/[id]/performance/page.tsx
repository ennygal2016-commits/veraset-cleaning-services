import Link from "next/link";
import { Award, Star, TriangleAlert, NotebookPen } from "lucide-react";

import { cn } from "@/lib/utils";
import { Card } from "@/components/admin/clients/card";
import { StaffNoteForm } from "@/components/admin/staff/hr-forms";
import { StatCard } from "@/components/ui/stat-card";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { getStaffProfile, performance } from "@/server/services/staff/profile";

export const metadata = { title: "Performance" };
const ICON = { COMMENDATION: Award, WARNING: TriangleAlert, NOTE: NotebookPen } as const;

export default async function StaffPerformance({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("staff.view", { resource: "/admin/staff" });
  const s = (await getStaffProfile((await params).id))!;
  const p = await performance(s.id);
  const authors = new Map(
    (
      await db.user.findMany({
        where: {
          id: { in: s.notes.map((n) => n.authorId).filter((x): x is string => Boolean(x)) },
        },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name]),
  );
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-ink-muted">
        Last 180 days · {p.jobs} completed visit{p.jobs === 1 ? "" : "s"}
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Average rating"
          value={p.avgRating ? `${p.avgRating.toFixed(1)} / 5` : "—"}
          hint={`${p.ratings} rating${p.ratings === 1 ? "" : "s"}`}
          icon={Star}
        />
        <StatCard
          label="Inspection score"
          value={p.inspectionAvg != null ? `${p.inspectionAvg}%` : "—"}
          hint={`${p.inspections} inspection${p.inspections === 1 ? "" : "s"}`}
        />
        <StatCard
          label="Punctuality"
          value={p.punctualityPct != null ? `${p.punctualityPct}%` : "—"}
          hint={`on time (≤15 min) of ${p.checkIns} check-ins`}
        />
        <StatCard
          label="Complaints"
          value={String(p.complaints)}
          hint="complaint, damage and re-clean tickets"
        />
        <StatCard
          label="Re-clean rate"
          value={p.recleanRatePct != null ? `${p.recleanRatePct}%` : "—"}
          hint="visits that needed a re-clean"
        />
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card title="Warnings & commendations">
          <ol className="flex flex-col gap-3" aria-label="Performance log">
            {s.notes.map((n) => {
              const Icon = ICON[n.kind];
              return (
                <li key={n.id} className="flex gap-3">
                  <span
                    aria-hidden
                    className={cn(
                      "mt-0.5 grid size-8 shrink-0 place-items-center rounded-full",
                      n.kind === "WARNING"
                        ? "bg-coral-tint text-coral"
                        : n.kind === "COMMENDATION"
                          ? "bg-green-tint text-green-dark"
                          : "bg-neutral-tint text-ink-2",
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                  <div>
                    <p className="text-[15px] whitespace-pre-line text-ink">{n.body}</p>
                    <p className="text-xs text-ink-muted">
                      {n.kind.toLowerCase()} ·{" "}
                      {new Intl.DateTimeFormat("en-CA", {
                        timeZone: "America/Toronto",
                        dateStyle: "medium",
                      }).format(n.createdAt)}
                      {n.authorId ? ` · ${authors.get(n.authorId) ?? ""}` : ""}
                    </p>
                  </div>
                </li>
              );
            })}
            {!s.notes.length && <li className="text-ink-2">Nothing logged yet.</li>}
          </ol>
          {p.lowRatings.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <h3 className="mb-1 text-sm font-semibold text-ink">Low ratings</h3>
              <ul className="text-sm text-ink-2">
                {p.lowRatings.map((j) => (
                  <li key={j.id}>
                    <Link className="text-green underline" href={`/admin/jobs/${j.id}`}>
                      J-{j.number}
                    </Link>{" "}
                    · {j.rating}/5{j.comment ? ` — ${j.comment}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
        {can(user, "staff.edit") && (
          <Card title="Add to the log">
            <StaffNoteForm staffId={s.id} />
          </Card>
        )}
      </div>
    </div>
  );
}
