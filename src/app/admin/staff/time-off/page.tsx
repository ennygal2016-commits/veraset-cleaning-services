import Link from "next/link";

import { TimeOffDecision } from "@/components/admin/staff/hr-widgets";
import { StaffSections } from "@/components/admin/staff/staff-sections";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { torontoYmd } from "@/server/services/pricing-time";

export const metadata = { title: "Time off" };
const range = (a: Date, b: Date) => {
  const s = torontoYmd(a);
  const e = torontoYmd(new Date(b.getTime() - 1));
  return s === e ? s : `${s} → ${e}`;
};

export default async function TimeOffPage() {
  const user = await requirePermission("staff.view", { resource: "/admin/staff/time-off" });
  const now = new Date();
  const [pending, upcoming, holidays, applicants] = await Promise.all([
    db.timeOffRequest.findMany({
      where: { status: "PENDING" },
      orderBy: { startsAt: "asc" },
      include: { staff: { select: { id: true, firstName: true, lastName: true } } },
    }),
    db.timeOffRequest.findMany({
      where: { status: "APPROVED", endsAt: { gt: now } },
      orderBy: { startsAt: "asc" },
      take: 50,
      include: { staff: { select: { id: true, firstName: true, lastName: true } } },
    }),
    db.holiday.findMany({
      where: { province: "ON", date: { gte: new Date(`${torontoYmd(now)}T00:00:00Z`) } },
      orderBy: { date: "asc" },
      take: 10,
    }),
    db.staff.count({
      where: {
        deletedAt: null,
        hiringStage: {
          in: ["APPLIED", "PHONE_SCREEN", "INTERVIEW", "BACKGROUND_CHECK", "TRIAL_SHIFT"],
        },
      },
    }),
  ]);
  const canEdit = can(user, "staff.edit");
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Time off"
        description="Requests come from the staff app. Approved time off shows hatched on the schedule and blocks assignments."
      />
      <StaffSections pendingTimeOff={pending.length} applicants={applicants} />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section
          aria-labelledby="pending-h"
          className="rounded-card-admin border border-line bg-surface p-5"
        >
          <h2 id="pending-h" className="mb-3 font-display text-lg font-bold text-ink">
            Waiting for approval ({pending.length})
          </h2>
          <ul className="flex flex-col divide-y divide-line">
            {pending.map((t) => (
              <li
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
                data-time-off={t.id}
              >
                <div>
                  <Link
                    href={`/admin/staff/${t.staff.id}/availability`}
                    className="font-semibold text-ink hover:underline"
                  >
                    {t.staff.firstName} {t.staff.lastName}
                  </Link>
                  <p className="text-sm text-ink-2">
                    {range(t.startsAt, t.endsAt)}
                    {t.reason ? ` · ${t.reason}` : ""}
                  </p>
                </div>
                {canEdit && <TimeOffDecision requestId={t.id} />}
              </li>
            ))}
            {!pending.length && <li className="py-4 text-ink-2">No requests waiting.</li>}
          </ul>
          <h2 className="mt-6 mb-3 font-display text-lg font-bold text-ink">Upcoming approved</h2>
          <ul className="flex flex-col gap-1 text-[15px]">
            {upcoming.map((t) => (
              <li key={t.id}>
                {t.staff.firstName} {t.staff.lastName} · {range(t.startsAt, t.endsAt)}
                {t.reason ? <span className="text-ink-muted"> · {t.reason}</span> : null}
              </li>
            ))}
            {!upcoming.length && <li className="text-ink-2">None.</li>}
          </ul>
        </section>
        <section
          aria-labelledby="hol-h"
          className="rounded-card-admin border border-line bg-surface p-5"
        >
          <h2 id="hol-h" className="mb-3 font-display text-lg font-bold text-ink">
            Ontario public holidays
          </h2>
          <ul className="flex flex-col gap-1 text-[15px]">
            {holidays.map((h) => (
              <li key={h.id} className="flex justify-between gap-3">
                <span>{h.name}</span>
                <span className="text-ink-2">
                  {h.date.toISOString().slice(0, 10)}
                  {h.isStatutory ? "" : " (company)"}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-muted">
            Employees get public holiday pay; hours worked on these days are paid at 1.5× and
            don&apos;t count toward overtime.
          </p>
        </section>
      </div>
    </div>
  );
}
