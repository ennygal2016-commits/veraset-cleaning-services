import { Card } from "@/components/admin/clients/card";
import { ChecklistItem, OffboardForm } from "@/components/admin/staff/hr-forms";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { getStaffProfile } from "@/server/services/staff/profile";

export const metadata = { title: "On/offboarding" };
const when = (d: Date | null) =>
  d
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Toronto",
        month: "short",
        day: "numeric",
      }).format(d)
    : null;

export default async function StaffChecklists({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("staff.view", { resource: "/admin/staff" });
  const s = (await getStaffProfile((await params).id))!;
  const canEdit = can(user, "staff.edit");
  const on = s.checklist.filter((c) => c.list === "ONBOARDING");
  const off = s.checklist.filter((c) => c.list === "OFFBOARDING");
  const pct = (xs: typeof on) =>
    xs.length ? Math.round((xs.filter((x) => x.doneAt).length / xs.length) * 100) : 0;
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Card title={`Onboarding${on.length ? ` · ${pct(on)}%` : ""}`}>
        {on.length ? (
          <div className="flex flex-col">
            {on.map((c) => (
              <ChecklistItem
                key={c.id}
                staffId={s.id}
                canEdit={canEdit}
                item={{ id: c.id, label: c.label, done: Boolean(c.doneAt), when: when(c.doneAt) }}
              />
            ))}
          </div>
        ) : (
          <p className="text-ink-2">
            Onboarding starts when the person is hired from the hiring pipeline.
          </p>
        )}
        {on.length > 0 && (
          <p className="mt-2 text-xs text-ink-muted">
            When every step is done the status changes to Active.
          </p>
        )}
      </Card>
      <Card title={`Offboarding${off.length ? ` · ${pct(off)}%` : ""}`}>
        {off.length ? (
          <>
            <div className="flex flex-col">
              {off.map((c) => (
                <ChecklistItem
                  key={c.id}
                  staffId={s.id}
                  canEdit={canEdit}
                  item={{ id: c.id, label: c.label, done: Boolean(c.doneAt), when: when(c.doneAt) }}
                />
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-muted">
              Ticking “Deactivate login” turns the account off immediately; “Remove from future
              visits” drafts the removals for you to publish on the schedule.
            </p>
            {(s.keysHeld.length > 0 || s.equipmentHeld.length > 0) && (
              <p className="mt-2 text-sm text-coral">
                Still holding:{" "}
                {[
                  ...s.keysHeld.map((k) => `key ${k.tag}`),
                  ...s.equipmentHeld.map((e) => e.name),
                ].join(", ")}
              </p>
            )}
          </>
        ) : canEdit && s.status !== "APPLICANT" ? (
          <OffboardForm staffId={s.id} />
        ) : (
          <p className="text-ink-2">Not offboarding.</p>
        )}
      </Card>
    </div>
  );
}
