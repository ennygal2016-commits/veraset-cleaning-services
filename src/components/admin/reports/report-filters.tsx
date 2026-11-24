import type { FilterSpec } from "@/lib/reports/registry";
import { PRESETS } from "@/lib/reports/range";

const control =
  "min-h-11 rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-green";
const label = "flex flex-col gap-1 text-sm font-semibold text-ink-2";

/**
 * Date range + filters in one row above the report. A plain GET form: the URL holds the state,
 * so reports are linkable and work without JavaScript. Custom dates apply when the preset is "Custom".
 */
export function ReportFilters({
  action,
  preset,
  from,
  to,
  filters,
  values,
  dynamic,
  asOfToday,
}: {
  action: string;
  preset: string;
  from: string;
  to: string;
  filters: FilterSpec[];
  values: Record<string, string>;
  dynamic: Record<string, [string, string][]>;
  asOfToday?: boolean;
}) {
  return (
    <form
      method="get"
      action={action}
      aria-label="Report filters"
      className="flex flex-wrap items-end gap-3 rounded-card-admin border border-line bg-surface p-4"
    >
      {!asOfToday && (
        <>
          <label className={label}>
            Date range
            <select name="preset" defaultValue={preset} className={control}>
              {PRESETS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            From
            <input type="date" name="from" defaultValue={from} className={control} />
          </label>
          <label className={label}>
            To
            <input type="date" name="to" defaultValue={to} className={control} />
          </label>
        </>
      )}
      {filters.map((f) => {
        const options =
          f.options === "dynamic"
            ? [
                [
                  "",
                  f.key === "periodId"
                    ? "All periods in range"
                    : `All ${f.key === "teamId" ? "teams" : "services"}`,
                ] as [string, string],
                ...(dynamic[f.key] ?? []),
              ]
            : f.options;
        return (
          <label key={f.key} className={label}>
            {f.label}
            <select name={f.key} defaultValue={values[f.key] ?? ""} className={control}>
              {options.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        );
      })}
      <button
        type="submit"
        className="inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
      >
        Apply
      </button>
      {!asOfToday && (
        <p className="w-full text-xs text-ink-muted">
          Pick “Custom” to use the From and To dates. Dates are Toronto calendar days.
        </p>
      )}
    </form>
  );
}
