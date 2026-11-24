import Link from "next/link";

import { formatValue } from "@/lib/reports/format";
import { rangeLabel } from "@/lib/reports/range";
import { cn } from "@/lib/utils";
import { requirePermission } from "@/server/auth/current-user";
import { teamKpis } from "@/server/services/reports";

export const metadata = { title: "Team KPIs" };

const PRESETS = [
  ["last_30_days", "Last 30 days"],
  ["this_month", "This month"],
  ["last_month", "Last month"],
] as const;

/** Team lead KPIs: only the people in the teams they lead, no pay or revenue figures. */
export default async function TeamKpisPage({
  searchParams,
}: {
  searchParams: Promise<{ preset?: string }>;
}) {
  const user = await requirePermission("reports.team", { resource: "/staff/team/kpis" });
  const data = await teamKpis(user.id, { preset: (await searchParams).preset });
  if (!data) return <p className="text-ink-2">You don&apos;t lead a team yet.</p>;
  const u = data.utilisation;
  const h = data.hours;
  const tile = (label: string, value: string, hint?: string) => (
    <div
      className="flex flex-col gap-1 rounded-card border border-line bg-surface p-4"
      data-kpi={label}
    >
      <span className="text-sm font-semibold text-ink-2">{label}</span>
      <span className="font-display text-2xl font-bold text-ink tabular-nums">{value}</span>
      {hint && <span className="text-xs text-ink-muted">{hint}</span>}
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[15px] text-ink-2">
        {data.teams.join(", ")} · {rangeLabel(data.range)}
      </p>
      <nav aria-label="Period" className="flex flex-wrap gap-2">
        {PRESETS.map(([k, l]) => (
          <Link
            key={k}
            href={`/staff/team/kpis?preset=${k}`}
            aria-current={data.preset === k ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-pill border px-4 text-[15px] font-semibold",
              data.preset === k
                ? "border-ink bg-ink text-on-ink"
                : "border-line-strong bg-surface text-ink",
            )}
          >
            {l}
          </Link>
        ))}
      </nav>
      <div className="grid grid-cols-2 gap-3">
        {tile(
          "Utilisation",
          formatValue(u.kpis.find((k) => k.label === "Utilisation")?.value ?? null, "pct"),
          "Billable ÷ paid hours",
        )}
        {tile(
          "Hours vs estimate",
          formatValue(h.kpis.find((k) => k.label === "Variance")?.value ?? null, "pct"),
          `${h.kpis[0]?.value ?? 0} visits`,
        )}
        {tile(
          "Average rating",
          data.rating.avg ? data.rating.avg.toFixed(2) : "—",
          `${data.rating.count} ratings`,
        )}
        {tile("Re-cleans", String(data.recleans), "Of the team's visits")}
      </div>
      <section aria-labelledby="people-title" className="flex flex-col gap-2">
        <h2 id="people-title" className="font-display text-lg font-bold text-ink">
          By person
        </h2>
        <ul className="flex flex-col gap-2">
          {u.table.rows.map((r) => (
            <li
              key={String(r.name)}
              className="flex items-center justify-between rounded-card border border-line bg-surface px-4 py-3"
            >
              <span className="font-semibold text-ink">{r.name}</span>
              <span className="text-sm text-ink-2 tabular-nums">
                {formatValue(r.billable as number, "hours")} of{" "}
                {formatValue(r.paid as number, "hours")} ·{" "}
                <strong className="text-ink">
                  {formatValue(r.utilisation as number | null, "pct")}
                </strong>
              </span>
            </li>
          ))}
          {!u.table.rows.length && (
            <li className="text-ink-2">No closed time entries in this period.</li>
          )}
        </ul>
      </section>
    </div>
  );
}
