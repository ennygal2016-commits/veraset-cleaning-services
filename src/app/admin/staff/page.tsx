import Link from "next/link";
import { Download } from "lucide-react";

import { StaffSections } from "@/components/admin/staff/staff-sections";
import { StaffTable } from "@/components/admin/staff/staff-table";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { listStaff, parseStaffFilters } from "@/server/services/staff/directory";

export const metadata = { title: "Staff & HR" };
const sel =
  "min-h-11 rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green";

export default async function StaffDirectory({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePermission("staff.view", { resource: "/admin/staff" });
  const sp = await searchParams;
  const f = parseStaffFilters(sp);
  const [rows, zones, pendingTimeOff, applicants] = await Promise.all([
    listStaff(f),
    db.serviceZone.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.timeOffRequest.count({ where: { status: "PENDING" } }),
    db.staff.count({
      where: {
        deletedAt: null,
        hiringStage: {
          in: ["APPLIED", "PHONE_SCREEN", "INTERVIEW", "BACKGROUND_CHECK", "TRIAL_SHIFT"],
        },
      },
    }),
  ]);
  const query = new URLSearchParams(
    Object.entries(f).filter(([, v]) => v) as [string, string][],
  ).toString();
  const label = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Staff & HR"
        description={`${rows.length} people · weekly hours are this week's scheduled visits`}
        actions={
          <a
            href={`/admin/staff/export${query ? `?${query}` : ""}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink"
          >
            <Download aria-hidden className="size-4" /> Export CSV
          </a>
        }
      />
      <StaffSections pendingTimeOff={pendingTimeOff} applicants={applicants} />
      <form
        method="get"
        action="/admin/staff"
        aria-label="Filter staff"
        className="flex flex-wrap items-end gap-3 rounded-card-admin border border-line bg-surface p-3"
      >
        <label className={label}>
          Search
          <input
            name="q"
            defaultValue={f.q ?? ""}
            placeholder="Name or employee #"
            className={`${sel} w-52`}
          />
        </label>
        <label className={label}>
          Status
          <select name="status" defaultValue={f.status ?? ""} className={sel}>
            <option value="">Current staff</option>
            <option value="ACTIVE">Active</option>
            <option value="ONBOARDING">Onboarding</option>
            <option value="ON_LEAVE">On leave</option>
            <option value="OFFBOARDED">Offboarded</option>
          </select>
        </label>
        <label className={label}>
          Type
          <select name="type" defaultValue={f.type ?? ""} className={sel}>
            <option value="">All</option>
            <option value="EMPLOYEE">Employees</option>
            <option value="CONTRACTOR">Contractors</option>
          </select>
        </label>
        <label className={label}>
          Zone
          <select name="zone" defaultValue={f.zone ?? ""} className={sel}>
            <option value="">All zones</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Documents
          <select name="docs" defaultValue={f.docs ?? ""} className={sel}>
            <option value="">Any</option>
            <option value="expiring">Expiring</option>
            <option value="expired">Expired</option>
            <option value="missing">Missing</option>
            <option value="ok">Up to date</option>
          </select>
        </label>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover"
        >
          Apply
        </button>
        {query && (
          <Link
            href="/admin/staff"
            className="inline-flex min-h-11 items-center px-2 text-[15px] font-semibold text-green underline"
          >
            Clear
          </Link>
        )}
      </form>
      <StaffTable rows={rows} canEdit={can(user, "staff.edit")} />
    </div>
  );
}
