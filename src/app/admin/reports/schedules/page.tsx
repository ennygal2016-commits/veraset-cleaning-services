import Link from "next/link";

import { ActionButton } from "@/components/admin/marketing/action-button";
import { ScheduleForm } from "@/components/admin/reports/schedule-form";
import { cleanFilters, REPORT_BY_KEY, reportsFor } from "@/lib/reports/registry";
import { deleteScheduleAction, sendScheduleNowAction } from "@/server/actions/reports";
import { can } from "@/server/auth/can";
import { getCurrentUser, requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { listSchedules } from "@/server/services/reports/schedules";

export const metadata = { title: "Scheduled reports" };
const DAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const when = (d: Date | null) =>
  d
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Toronto",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(d)
    : "—";

export default async function SchedulesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = (await getCurrentUser()) ?? (await requirePermission("reports.view"));
  const sp = await searchParams;
  const mine = reportsFor(user.permissions);
  const initial =
    sp.report && mine.some((r) => r.key === sp.report) ? sp.report : (mine[0]?.key ?? "");
  const initialParams = initial ? cleanFilters(REPORT_BY_KEY.get(initial)!, sp) : {};
  const [schedules, users] = await Promise.all([
    listSchedules(),
    db.user.findMany({
      where: {
        status: "ACTIVE",
        deletedAt: null,
        roles: {
          some: { role: { permissions: { some: { permission: { key: "admin.access" } } } } },
        },
      },
      select: {
        id: true,
        name: true,
        email: true,
        roles: {
          select: {
            role: {
              select: { permissions: { select: { permission: { select: { key: true } } } } },
            },
          },
        },
      },
      orderBy: { name: "asc" },
    }),
  ]);
  const people = users.map((u) => ({
    id: u.id,
    name: u.name ?? u.email,
    email: u.email,
    permissions: [
      ...new Set(u.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.key))),
    ],
  }));
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const visible = schedules.filter((s) => {
    const d = REPORT_BY_KEY.get(s.reportKey);
    return d && can(user, d.permission);
  });
  return (
    <div className="flex flex-col gap-6">
      <Link href="/admin/reports" className="text-sm font-semibold text-green underline">
        All reports
      </Link>
      <section aria-labelledby="sched-title" className="flex flex-col gap-3">
        <h2 id="sched-title" className="font-display text-xl font-bold text-ink">
          Scheduled reports
        </h2>
        <ul className="flex flex-col gap-3">
          {visible.map((s) => {
            const last = s.runs[0];
            return (
              <li
                key={s.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-card-admin border border-line bg-surface p-4"
                data-schedule={s.name}
              >
                <div className="min-w-0">
                  <p className="font-semibold text-ink">
                    {s.name}{" "}
                    <span className="font-normal text-ink-2">
                      · {REPORT_BY_KEY.get(s.reportKey)?.title}
                    </span>
                  </p>
                  <p className="text-sm text-ink-2">
                    {s.frequency === "WEEKLY"
                      ? `Weekly on ${DAYS[s.weekday ?? 1]}`
                      : `Monthly on day ${s.monthDay}`}{" "}
                    at {String(s.hour).padStart(2, "0")}:00 · next {when(s.nextRunAt)} · to{" "}
                    {s.recipientIds.map((id) => nameOf.get(id) ?? "removed user").join(", ")}
                  </p>
                  {last && (
                    <p className="text-xs text-ink-muted">
                      Last: {last.status.toLowerCase()} {when(last.createdAt)}
                      {last.fromYmd ? ` (${last.fromYmd} to ${last.toYmd})` : ""}
                      {last.error ? ` · ${last.error}` : ""}
                    </p>
                  )}
                  {s.lastError && <p className="text-sm text-coral">{s.lastError}</p>}
                </div>
                <div className="flex gap-1">
                  <ActionButton
                    label="Send now"
                    srLabel={s.name}
                    success="Sent"
                    run={sendScheduleNowAction.bind(null, s.id, s.reportKey)}
                  />
                  <ActionButton
                    label="Delete"
                    tone="danger"
                    srLabel={s.name}
                    confirm={`Stop sending ${s.name}?`}
                    success="Deleted"
                    run={deleteScheduleAction.bind(null, s.id, s.reportKey)}
                  />
                </div>
              </li>
            );
          })}
          {!visible.length && <li className="text-ink-2">No scheduled reports yet.</li>}
        </ul>
      </section>
      {mine.length > 0 && (
        <section aria-labelledby="new-title" className="flex flex-col gap-3">
          <h2 id="new-title" className="font-display text-xl font-bold text-ink">
            Schedule a report
          </h2>
          <ScheduleForm
            reports={mine.map((r) => ({ key: r.key, title: r.title, permission: r.permission }))}
            users={people}
            initialReport={initial}
            initialParams={initialParams}
          />
        </section>
      )}
    </div>
  );
}
