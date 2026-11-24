import Link from "next/link";
import { Car, FileText } from "lucide-react";

import { StageMover } from "@/components/admin/staff/hr-widgets";
import { StaffSections } from "@/components/admin/staff/staff-sections";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { hiringBoard } from "@/server/services/staff/hr";

export const metadata = { title: "Hiring" };
const ago = (d: Date) =>
  `${Math.max(0, Math.round((Date.now() - d.getTime()) / 86_400_000))} d ago`;

export default async function HiringPage() {
  const user = await requirePermission("staff.view", { resource: "/admin/staff/hiring" });
  const [columns, pendingTimeOff] = await Promise.all([
    hiringBoard(),
    db.timeOffRequest.count({ where: { status: "PENDING" } }),
  ]);
  const canEdit = can(user, "staff.edit");
  const open = columns
    .filter((c) => !["HIRED", "REJECTED"].includes(c.stage))
    .reduce((s, c) => s + c.people.length, 0);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Hiring"
        description={`${open} applicant${open === 1 ? "" : "s"} in progress · applications arrive from the careers page`}
      />
      <StaffSections pendingTimeOff={pendingTimeOff} applicants={open} />
      <div className="overflow-x-auto pb-2">
        <div className="grid min-w-[1260px] grid-cols-7 gap-3">
          {columns.map((c) => (
            <section
              key={c.stage}
              aria-labelledby={`h-${c.stage}`}
              className="flex min-h-80 flex-col gap-2 rounded-card-admin bg-admin-ground p-2.5"
              data-stage={c.stage}
            >
              <h2 id={`h-${c.stage}`} className="px-1 font-display text-[15px] font-bold text-ink">
                {c.label}{" "}
                <span className="ml-1 rounded-pill bg-surface px-2 py-0.5 text-xs font-semibold text-ink-2">
                  {c.people.length}
                </span>
              </h2>
              <ul className="flex flex-col gap-2">
                {c.people.map((p) => {
                  const app = (p.application ?? {}) as {
                    role?: string;
                    city?: string;
                    availability?: string[];
                  };
                  const name = `${p.firstName} ${p.lastName}`;
                  return (
                    <li
                      key={p.id}
                      className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface p-3 shadow-card"
                      data-applicant={p.id}
                    >
                      <Link
                        href={`/admin/staff/${p.id}`}
                        className="font-semibold text-ink hover:underline"
                      >
                        {name}
                      </Link>
                      <p className="text-xs text-ink-muted">
                        {[app.role, app.city].filter(Boolean).join(" · ")} · {ago(p.createdAt)}
                      </p>
                      <p className="flex flex-wrap gap-2 text-xs text-ink-2">
                        {p.hasVehicle && (
                          <span className="inline-flex items-center gap-1">
                            <Car aria-hidden className="size-3.5" /> vehicle
                          </span>
                        )}
                        {p.documents.some((d) => d.type === "RESUME") && (
                          <span className="inline-flex items-center gap-1">
                            <FileText aria-hidden className="size-3.5" /> résumé
                          </span>
                        )}
                        {p.languages.length > 0 && <span>{p.languages.join(", ")}</span>}
                      </p>
                      {canEdit && <StageMover staffId={p.id} name={name} stage={p.hiringStage!} />}
                    </li>
                  );
                })}
                {!c.people.length && (
                  <li className="rounded-xl border border-dashed border-line-strong px-3 py-6 text-center text-sm text-ink-muted">
                    None
                  </li>
                )}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
