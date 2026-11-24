import { Card } from "@/components/admin/clients/card";
import { AvailabilityEditor } from "@/components/admin/staff/hr-forms";
import { TimeOffDecision } from "@/components/admin/staff/hr-widgets";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { torontoYmd } from "@/server/services/pricing-time";
import { getStaffProfile } from "@/server/services/staff/profile";

export const metadata = { title: "Availability & time off" };

export default async function StaffAvailability({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("staff.view", { resource: "/admin/staff" });
  const s = (await getStaffProfile((await params).id))!;
  const canEdit = can(user, "staff.edit");
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Card title="Weekly availability">
        <AvailabilityEditor
          staffId={s.id}
          canEdit={canEdit}
          initial={s.availability.map((a) => ({
            dayOfWeek: a.dayOfWeek,
            startMinute: a.startMinute,
            endMinute: a.endMinute,
          }))}
        />
      </Card>
      <Card title="Time off">
        <ul className="flex flex-col divide-y divide-line">
          {s.timeOff.map((t) => (
            <li
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-[15px]"
            >
              <span>
                {torontoYmd(t.startsAt)} → {torontoYmd(new Date(t.endsAt.getTime() - 1))}
                {t.reason ? <span className="text-ink-muted"> · {t.reason}</span> : null}
              </span>
              {t.status === "PENDING" && canEdit ? (
                <TimeOffDecision requestId={t.id} />
              ) : (
                <span className="text-sm font-semibold text-ink-2">{t.status.toLowerCase()}</span>
              )}
            </li>
          ))}
          {!s.timeOff.length && <li className="py-2 text-ink-2">No time off.</li>}
        </ul>
      </Card>
    </div>
  );
}
