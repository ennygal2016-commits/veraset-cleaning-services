/** Report → CSV (pure). Numbers stay plain (dollars, percent, hours) so spreadsheets can total them. */
import { toCsv } from "@/lib/csv";

import { csvValue } from "./format";
import type { ReportResult } from "./types";

/** Validated categorical order (same as globals.css --chart-1…5). */
export const CHART_COLORS = ["#008F6E", "#1D4ED8", "#D98E00", "#C2569B", "#6250D6"] as const;

export function reportToCsv(r: ReportResult): string {
  const unit = (f: string) =>
    f === "cents" ? " ($)" : f === "pct" ? " (%)" : f === "hours" ? " (h)" : "";
  const out: unknown[][] = [[r.title], [r.subtitle], []];
  out.push(r.table.columns.map((c) => `${c.label}${unit(c.format)}`));
  for (const row of r.table.rows)
    out.push(r.table.columns.map((c) => csvValue(row[c.key], c.format)));
  if (r.table.totals)
    out.push(r.table.columns.map((c) => csvValue(r.table.totals![c.key], c.format)));
  if (r.extra) {
    out.push(
      [],
      [r.extra.title],
      r.extra.columns.map((c) => `${c.label}${unit(c.format)}`),
    );
    for (const row of r.extra.rows)
      out.push(r.extra.columns.map((c) => csvValue(row[c.key], c.format)));
  }
  out.push([], ...r.kpis.map((k) => [k.label, csvValue(k.value, k.format)]));
  return toCsv(out);
}

export const reportFilename = (key: string, from: string, to: string, ext: "csv" | "pdf") =>
  `brightnest-${key.replace(/_/g, "-")}-${from}-to-${to}.${ext}`;
