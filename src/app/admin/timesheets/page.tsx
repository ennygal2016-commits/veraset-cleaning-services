import Link from "next/link";
import { redirect } from "next/navigation";

import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/server/auth/current-user";
import { listPeriods, periodFor } from "@/server/services/payroll";
import { torontoYmd } from "@/server/services/pricing-time";

export const metadata = { title: "Timesheets & payroll" };

const STATUS: Record<string, string> = {
  OPEN: "Open",
  APPROVED: "Approved",
  EXPORTED: "Exported · locked",
  LOCKED: "Locked",
  PAID: "Paid",
};
const range = (a: Date, b: Date) =>
  `${new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "short", day: "numeric" }).format(a)} – ${new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(b)}`;

/** Pay periods; ?current jumps to today's period. */
export default async function TimesheetsPage({
  searchParams,
}: {
  searchParams: Promise<{ current?: string }>;
}) {
  await requirePermission("timesheets.view", { resource: "/admin/timesheets" });
  if ((await searchParams).current !== undefined)
    redirect(`/admin/timesheets/${(await periodFor(torontoYmd(new Date()))).id}`);
  await periodFor(torontoYmd(new Date())); // make sure the current period exists
  const periods = await listPeriods();
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Timesheets & payroll"
        description="Bi-weekly pay periods (Sunday to Saturday weeks). Approve timesheets, then export to payroll; exporting locks the period."
      />
      <ul className="flex flex-col divide-y divide-line rounded-card-admin border border-line bg-surface">
        {periods.map((p) => (
          <li key={p.id}>
            <Link
              href={`/admin/timesheets/${p.id}`}
              className="flex min-h-14 items-center justify-between gap-3 px-4 hover:bg-admin-ground focus-visible:outline-2 focus-visible:outline-green"
            >
              <span className="font-semibold text-ink">{range(p.startDate, p.endDate)}</span>
              <span className="flex items-center gap-3 text-sm text-ink-2">
                <span>{p._count.timeEntries} entries</span>
                <span
                  className={
                    p.status === "OPEN"
                      ? "rounded-pill bg-blue-tint px-2.5 py-0.5 font-semibold text-blue"
                      : p.status === "APPROVED"
                        ? "rounded-pill bg-sun-tint px-2.5 py-0.5 font-semibold text-sun-ink"
                        : "rounded-pill bg-neutral-tint px-2.5 py-0.5 font-semibold text-ink-2"
                  }
                >
                  {STATUS[p.status] ?? p.status}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
