import { formatValue } from "@/lib/reports/format";
import type { Column, ReportResult, Row } from "@/lib/reports/types";
import { cn } from "@/lib/utils";

import { ReportChart } from "./report-chart";

export function KpiRow({ kpis }: { kpis: ReportResult["kpis"] }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="report-kpis">
      {kpis.map((k) => (
        <div
          key={k.label}
          className="flex flex-col gap-1 rounded-card-admin border border-line bg-surface p-4"
          data-kpi={k.label}
        >
          <dt className="text-sm font-semibold text-ink-2">{k.label}</dt>
          <dd
            className="font-display text-2xl font-bold text-ink tabular-nums"
            data-value={k.value ?? ""}
          >
            {formatValue(k.value, k.format)}
          </dd>
          {k.hint && <dd className="text-xs text-ink-muted">{k.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function DataTable({
  caption,
  columns,
  rows,
  totals,
  testId,
}: {
  caption: string;
  columns: Column[];
  rows: Row[];
  totals?: Row | null;
  testId?: string;
}) {
  const cell = (c: Column, v: Row[string]) => formatValue(v, c.format);
  return (
    <div
      className="overflow-x-auto rounded-card-admin border border-line bg-surface"
      data-testid={testId}
    >
      <table className="w-full min-w-[640px] text-[15px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line bg-admin-ground text-sm text-ink-2">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cn(
                  "px-4 py-3 font-semibold whitespace-nowrap",
                  c.align === "right" ? "text-right" : "text-left",
                )}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line last:border-0">
              {columns.map((c, j) =>
                j === 0 ? (
                  <th
                    key={c.key}
                    scope="row"
                    className="px-4 py-2.5 text-left font-medium text-ink"
                  >
                    {cell(c, r[c.key] ?? null)}
                  </th>
                ) : (
                  <td
                    key={c.key}
                    className={cn(
                      "px-4 py-2.5 tabular-nums",
                      c.align === "right" ? "text-right" : "text-left",
                    )}
                  >
                    {cell(c, r[c.key] ?? null)}
                  </td>
                ),
              )}
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={columns.length} className="px-4 py-8 text-center text-ink-2">
                No data in this range.
              </td>
            </tr>
          )}
        </tbody>
        {totals && rows.length > 0 && (
          <tfoot>
            <tr
              className="border-t-2 border-ink bg-admin-ground font-semibold"
              data-testid="table-totals"
            >
              {columns.map((c, j) =>
                j === 0 ? (
                  <th key={c.key} scope="row" className="px-4 py-2.5 text-left">
                    {cell(c, totals[c.key] ?? null)}
                  </th>
                ) : (
                  <td
                    key={c.key}
                    className={cn(
                      "px-4 py-2.5 tabular-nums",
                      c.align === "right" ? "text-right" : "text-left",
                    )}
                    data-col={c.key}
                  >
                    {cell(c, totals[c.key] ?? null)}
                  </td>
                ),
              )}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function ReportView({ r }: { r: ReportResult }) {
  return (
    <div className="flex flex-col gap-5">
      <KpiRow kpis={r.kpis} />
      {r.chart && r.chart.data.length > 0 && (
        <figure className="rounded-card-admin border border-line bg-surface p-5">
          <figcaption className="mb-3 font-semibold text-ink">
            {r.chart.series.length === 1 ? r.chart.series[0]!.label : r.title}
          </figcaption>
          <ReportChart chart={r.chart} />
        </figure>
      )}
      <DataTable
        caption={r.title}
        columns={r.table.columns}
        rows={r.table.rows}
        totals={r.table.totals}
        testId="report-table"
      />
      {r.extra && (
        <section aria-labelledby="extra-title" className="flex flex-col gap-3">
          <h2 id="extra-title" className="font-display text-xl font-bold text-ink">
            {r.extra.title}
          </h2>
          <DataTable caption={r.extra.title} columns={r.extra.columns} rows={r.extra.rows} />
        </section>
      )}
      {r.notes?.map((n) => (
        <p key={n} className="text-sm text-ink-2">
          {n}
        </p>
      ))}
    </div>
  );
}
