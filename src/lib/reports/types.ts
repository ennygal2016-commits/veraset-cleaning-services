/** Shape every report returns, so one UI, one CSV writer and one PDF renderer serve them all. */

export type ValueFormat = "cents" | "count" | "pct" | "hours" | "decimal" | "text" | "date";

export type Kpi = { label: string; value: number | null; format: ValueFormat; hint?: string };

export type Column = { key: string; label: string; format: ValueFormat; align?: "left" | "right" };

export type Row = Record<string, string | number | null>;

export type ChartSpec = {
  kind: "bar" | "line" | "stacked" | "hbar";
  /** Row key for the category / time axis */
  x: string;
  series: { key: string; label: string; format: ValueFormat }[];
  data: Row[];
  /** y-axis format (all series share one axis — never dual-axis) */
  yFormat: ValueFormat;
};

export type ReportResult = {
  title: string;
  /** "Oct 1 – Oct 31, 2026 · grouped by service" */
  subtitle: string;
  kpis: Kpi[];
  chart: ChartSpec | null;
  table: { columns: Column[]; rows: Row[]; totals?: Row | null };
  notes?: string[];
  /** Optional second table (e.g. cohort grid, funnel) */
  extra?: { title: string; columns: Column[]; rows: Row[] } | null;
};

/** Up to five categorical series (validated palette, globals.css --chart-1…5); more fold into "Other". */
export const MAX_SERIES = 5;
