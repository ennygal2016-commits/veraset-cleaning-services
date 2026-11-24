import Link from "next/link";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { EstimatesEditor } from "@/components/admin/inventory/estimates-editor";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { inventoryOptions } from "@/server/services/inventory/options";
import { costPerJobReport } from "@/server/services/inventory/reports";

export const metadata = { title: "Cost per job" };
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
  }).format(d);
const RANGES = [7, 30, 90] as const;

/** Supply cost per visit from the usage estimates (and recorded usage where logged), by service. */
export default async function CostPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  const user = await requirePermission("inventory.view", { resource: "/admin/inventory/cost" });
  const wanted = (await searchParams).days;
  const days = RANGES.find((d) => String(d) === wanted) ?? 30;
  const [r, opts] = await Promise.all([costPerJobReport(days), inventoryOptions()]);
  const name = new Map(r.services.map((s) => [s.id, s.name]));
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Period" className="flex gap-2">
        {RANGES.map((d) => (
          <Link
            key={d}
            href={`/admin/inventory/cost?days=${d}`}
            aria-current={d === days ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-pill border px-4 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
              d === days
                ? "border-ink bg-ink text-on-ink"
                : "border-line-strong bg-surface text-ink hover:border-ink",
            )}
          >
            Last {d} days
          </Link>
        ))}
      </nav>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section
          aria-labelledby="sum-h"
          className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
        >
          <h2 id="sum-h" className="font-display text-lg font-bold text-ink">
            By service
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[15px]">
              <caption className="sr-only">
                Estimated supply cost per service, last {days} days
              </caption>
              <thead>
                <tr className="border-b border-line text-left text-sm text-ink-2">
                  <th className="py-2 font-semibold">Service</th>
                  <th className="py-2 text-right font-semibold">Visits</th>
                  <th className="py-2 text-right font-semibold">Per visit</th>
                  <th className="py-2 text-right font-semibold">Estimated total</th>
                  <th className="py-2 text-right font-semibold">Recorded</th>
                  <th className="py-2 text-right font-semibold">% of revenue</th>
                </tr>
              </thead>
              <tbody>
                {r.summary.map((s) => (
                  <tr
                    key={s.serviceId}
                    className="border-b border-line last:border-0"
                    data-service={s.service}
                  >
                    <td className="py-2">
                      {s.service}
                      {!s.hasEstimates && (
                        <span className="block text-xs text-sun-ink">No estimates yet</span>
                      )}
                    </td>
                    <td className="py-2 text-right tabular-nums">{s.visits}</td>
                    <td className="py-2 text-right tabular-nums">
                      {formatCents(s.estimatePerVisitCents)}
                    </td>
                    <td className="py-2 text-right font-semibold tabular-nums">
                      {formatCents(s.estimatedTotalCents)}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {s.recordedTotalCents ? formatCents(s.recordedTotalCents) : "—"}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {s.pctOfRevenue === null ? "—" : `${s.pctOfRevenue}%`}
                    </td>
                  </tr>
                ))}
                {!r.summary.length && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-ink-2">
                      No completed visits in this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <details>
            <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-ink-2">
              Visits ({r.rows.length})
            </summary>
            <ul className="flex max-h-96 flex-col divide-y divide-line overflow-y-auto text-sm">
              {r.rows.slice(0, 300).map((j) => (
                <li key={j.id} className="flex justify-between gap-2 py-1.5">
                  <span>
                    <Link href={`/admin/jobs/${j.id}`} className="underline">
                      J-{j.number}
                    </Link>{" "}
                    · {j.client} · {name.get(j.serviceId)} · {day(j.completedAt)}
                  </span>
                  <span className="tabular-nums">
                    {formatCents(j.estimatedCents)}
                    {j.recordedCents !== null ? ` (rec. ${formatCents(j.recordedCents)})` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </section>
        <section
          aria-labelledby="est-h"
          className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
        >
          <h2 id="est-h" className="font-display text-lg font-bold text-ink">
            Usage estimates
          </h2>
          <p className="text-sm text-ink-2">
            How much one visit uses, in units of each item (0.25 = a quarter bottle).
          </p>
          {can(user, "inventory.edit") ? (
            <EstimatesEditor
              services={opts.services}
              items={opts.items.map((i) => ({
                id: i.id,
                name: i.name,
                unit: i.unit,
                unitCostCents: i.unitCostCents,
              }))}
              estimates={r.estimates.map((e) => ({
                serviceId: e.serviceId,
                itemId: e.itemId,
                milliUnits: e.milliUnits,
              }))}
            />
          ) : (
            <p className="text-ink-2">{r.estimates.length} estimates set.</p>
          )}
        </section>
      </div>
    </div>
  );
}
