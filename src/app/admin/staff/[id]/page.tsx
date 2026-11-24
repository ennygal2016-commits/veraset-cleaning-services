import { Card } from "@/components/admin/clients/card";
import { DeliveryLog } from "@/components/admin/notifications/delivery-log";
import { SensitivePanel, StaffProfileForm } from "@/components/admin/staff/profile-forms";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { deliveryLog } from "@/server/services/notify/admin";
import { getStaffProfile, maskedSensitive } from "@/server/services/staff/profile";

export const metadata = { title: "Staff profile" };

export default async function StaffProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("staff.view", { resource: "/admin/staff" });
  const s = (await getStaffProfile((await params).id))!;
  const [zones, messages] = await Promise.all([
    db.serviceZone.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    deliveryLog({ staffId: s.id }, 15),
  ]);
  const u = (s.uniformSizes ?? {}) as Record<string, string | null>;
  const canReveal = can(user, "staff.sensitive.reveal");
  const app = s.application as {
    role?: string;
    city?: string;
    availability?: string[];
    experience?: string;
  } | null;
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <Card title="Personal & employment">
        <StaffProfileForm
          staffId={s.id}
          canEdit={can(user, "staff.edit")}
          zones={zones}
          initial={{
            firstName: s.firstName,
            lastName: s.lastName,
            preferredName: s.preferredName ?? "",
            phone: s.phone ?? "",
            employeeNumber: s.employeeNumber ?? "",
            employmentType: s.employmentType,
            status: s.status,
            hireDate: s.hireDate?.toISOString().slice(0, 10) ?? "",
            backgroundCheckDate: s.backgroundCheckDate?.toISOString().slice(0, 10) ?? "",
            maxHoursPerWeek: s.maxHoursPerWeek,
            hasVehicle: s.hasVehicle,
            skills: s.skills.join(", "),
            languages: s.languages.join(", "),
            zoneIds: s.zones.map((z) => z.id),
            emergencyContactName: s.emergencyContactName ?? "",
            emergencyContactPhone: s.emergencyContactPhone ?? "",
            shirt: u.shirt ?? s.uniformSize ?? "",
            pants: u.pants ?? "",
            shoes: u.shoes ?? "",
            gloves: u.gloves ?? "",
            roleKeys: s.user.roles
              .map((r) => r.role.key)
              .filter((k): k is "CLEANER" | "TEAM_LEAD" => k === "CLEANER" || k === "TEAM_LEAD"),
          }}
        />
      </Card>
      <div className="flex flex-col gap-5">
        <Card title="Payroll details">
          <SensitivePanel
            staffId={s.id}
            masked={
              canReveal
                ? maskedSensitive(s)
                : { sin: s.sinEnc ? "•••••••••" : null, bank: s.bankAccountEnc ? "••••••••" : null }
            }
            canReveal={canReveal}
            canEdit={can(user, "staff.edit")}
          />
        </Card>
        {app && (
          <Card title="Application">
            <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-[15px]">
              <dt className="text-ink-muted">Role</dt>
              <dd>{app.role ?? "—"}</dd>
              <dt className="text-ink-muted">City</dt>
              <dd>{app.city ?? "—"}</dd>
              <dt className="text-ink-muted">Available</dt>
              <dd>{app.availability?.join(", ") ?? "—"}</dd>
              {app.experience && (
                <>
                  <dt className="text-ink-muted">Experience</dt>
                  <dd className="whitespace-pre-line">{app.experience}</dd>
                </>
              )}
            </dl>
          </Card>
        )}
        <Card title="Messages sent">
          <DeliveryLog rows={messages.rows} compact />
        </Card>
      </div>
    </div>
  );
}
