import Link from "next/link";
import { notFound } from "next/navigation";

import { cn } from "@/lib/utils";
import { StaffTabs } from "@/components/admin/staff/staff-sections";
import { DOC_TONE } from "@/components/admin/staff/staff-table";
import { requirePermission } from "@/server/auth/current-user";
import { documentStatus } from "@/server/services/staff/directory";
import { STAGE_LABEL } from "@/server/services/staff/hr";
import { getStaffProfile } from "@/server/services/staff/profile";
import { torontoYmd } from "@/server/services/pricing-time";

const STATUS: Record<string, string> = {
  APPLICANT: "Applicant",
  ONBOARDING: "Onboarding",
  ACTIVE: "Active",
  ON_LEAVE: "On leave",
  OFFBOARDED: "Offboarded",
};
const chip =
  "inline-flex items-center rounded-pill bg-neutral-tint px-2.5 py-0.5 text-[13px] font-semibold text-ink-2";

export default async function StaffLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: React.ReactNode;
}) {
  await requirePermission("staff.view", { resource: "/admin/staff" });
  const s = await getStaffProfile((await params).id);
  if (!s) notFound();
  const name = `${s.preferredName ?? s.firstName} ${s.lastName}`;
  const docs = documentStatus(s.employmentType, s.documents, torontoYmd(new Date()));
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        <Link href="/admin/staff" className="hover:underline">
          Staff & HR
        </Link>{" "}
        / <span className="text-ink-2">{name}</span>
      </nav>
      <header className="flex flex-wrap items-center gap-4 rounded-card-admin border border-line bg-surface p-5 shadow-card">
        <span
          aria-hidden
          className="grid size-16 place-items-center rounded-full bg-green-tint font-display text-xl font-bold text-green-dark"
        >
          {name
            .split(" ")
            .slice(0, 2)
            .map((p) => p[0])
            .join("")}
        </span>
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-[28px] leading-tight font-bold text-ink">{name}</h1>
          <div className="flex flex-wrap gap-2">
            <span className={chip}>{STATUS[s.status]}</span>
            <span className={chip}>
              {s.employmentType === "CONTRACTOR" ? "Contractor" : "Employee"}
            </span>
            {s.user.roles.map((r) => (
              <span key={r.role.key} className={chip}>
                {r.role.name}
              </span>
            ))}
            {s.hiringStage && s.hiringStage !== "HIRED" && (
              <span className={chip}>Hiring: {STAGE_LABEL[s.hiringStage]}</span>
            )}
            <span
              className={cn(
                "inline-flex rounded-pill px-2.5 py-0.5 text-[13px] font-semibold",
                DOC_TONE[docs.status],
              )}
            >
              Documents: {docs.status === "ok" ? "up to date" : docs.detail.join(", ")}
            </span>
            {s.employeeNumber && <span className="text-sm text-ink-muted">{s.employeeNumber}</span>}
          </div>
          <p className="text-sm text-ink-2">
            {s.user.email}
            {s.phone ? ` · ${s.phone}` : ""}
            {s.user.status !== "ACTIVE" ? ` · login ${s.user.status.toLowerCase()}` : ""}
          </p>
        </div>
      </header>
      <StaffTabs staffId={s.id} />
      <div>{children}</div>
    </div>
  );
}
