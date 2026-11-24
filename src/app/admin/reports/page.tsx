import Link from "next/link";
import { CalendarClock } from "lucide-react";

import { reportsFor } from "@/lib/reports/registry";
import { requirePermission } from "@/server/auth/current-user";
import { getCurrentUser } from "@/server/auth/current-user";

export const metadata = { title: "Reports" };

export default async function ReportsIndex() {
  const user = (await getCurrentUser()) ?? (await requirePermission("reports.view"));
  const list = reportsFor(user.permissions);
  const groups = [...new Set(list.map((r) => r.group))];
  return (
    <div className="flex flex-col gap-8">
      <Link
        href="/admin/reports/schedules"
        className="inline-flex min-h-11 items-center gap-2 self-start rounded-pill border border-line-strong bg-surface px-5 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-green"
      >
        <CalendarClock aria-hidden className="size-4" /> Scheduled reports
      </Link>
      {groups.map((g) => (
        <section key={g} aria-labelledby={`g-${g}`} className="flex flex-col gap-3">
          <h2 id={`g-${g}`} className="font-display text-xl font-bold text-ink">
            {g}
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list
              .filter((r) => r.group === g)
              .map((r) => (
                <li key={r.key}>
                  <Link
                    href={`/admin/reports/${r.key}`}
                    className="flex h-full flex-col gap-2 rounded-card-admin border border-line bg-surface p-5 hover:border-ink focus-visible:outline-2 focus-visible:outline-green"
                    data-report={r.key}
                  >
                    <span className="font-semibold text-ink">{r.title}</span>
                    <span className="text-sm text-ink-2">{r.description}</span>
                    {r.permission === "reports.financial" && (
                      <span className="mt-auto w-fit rounded-pill bg-blue-tint px-2 py-0.5 text-xs font-semibold text-blue">
                        Financial
                      </span>
                    )}
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
