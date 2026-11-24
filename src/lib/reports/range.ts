/**
 * Report date ranges (Toronto calendar days, inclusive) and time buckets. Pure and zod-free:
 * used by the range picker, the services and the scheduled-report runner.
 */
export type Granularity = "day" | "week" | "month" | "quarter";
export type Preset =
  | "last_30_days"
  | "this_month"
  | "last_month"
  | "this_quarter"
  | "last_quarter"
  | "ytd"
  | "last_year"
  | "last_12_months"
  | "last_week"
  | "custom";

export const PRESETS: [Preset, string][] = [
  ["last_30_days", "Last 30 days"],
  ["this_month", "This month"],
  ["last_month", "Last month"],
  ["last_week", "Last week"],
  ["this_quarter", "This quarter"],
  ["last_quarter", "Last quarter"],
  ["ytd", "Year to date"],
  ["last_12_months", "Last 12 months"],
  ["last_year", "Last year"],
  ["custom", "Custom"],
];

export type DateRange = { from: string; to: string };
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
};
const parts = (s: string) => s.split("-").map(Number) as [number, number, number];

export function addDays(s: string, n: number): string {
  const [y, m, d] = parts(s);
  return ymd(y, m, d + n);
}
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.UTC(...toUtc(b)) - Date.UTC(...toUtc(a))) / 86_400_000);
const toUtc = (s: string): [number, number, number] => {
  const [y, m, d] = parts(s);
  return [y, m - 1, d];
};
/** 1 = Monday … 7 = Sunday */
export function weekday(s: string): number {
  const d = new Date(Date.UTC(...toUtc(s))).getUTCDay();
  return d === 0 ? 7 : d;
}
export const monthStart = (s: string) => `${s.slice(0, 7)}-01`;
export function monthEnd(s: string): string {
  const [y, m] = parts(s);
  return ymd(y, m + 1, 0);
}
const quarterStart = (s: string) => {
  const [y, m] = parts(s);
  return ymd(y, Math.floor((m - 1) / 3) * 3 + 1, 1);
};

export function presetRange(p: Preset, today: string): DateRange {
  const [y, m] = parts(today);
  switch (p) {
    case "last_30_days":
      return { from: addDays(today, -29), to: today };
    case "this_month":
      return { from: monthStart(today), to: today };
    case "last_month": {
      const end = addDays(monthStart(today), -1);
      return { from: monthStart(end), to: end };
    }
    case "last_week": {
      const thisMonday = addDays(today, 1 - weekday(today));
      return { from: addDays(thisMonday, -7), to: addDays(thisMonday, -1) };
    }
    case "this_quarter":
      return { from: quarterStart(today), to: today };
    case "last_quarter": {
      const end = addDays(quarterStart(today), -1);
      return { from: quarterStart(end), to: end };
    }
    case "ytd":
      return { from: ymd(y, 1, 1), to: today };
    case "last_year":
      return { from: ymd(y - 1, 1, 1), to: ymd(y - 1, 12, 31) };
    case "last_12_months":
      return { from: ymd(y, m - 11, 1), to: today };
    default:
      return { from: monthStart(today), to: today };
  }
}

/** Range from URL params: a preset, or custom from/to (swapped if reversed, capped at 3 years). */
export function resolveRange(
  input: { preset?: string | null; from?: string | null; to?: string | null },
  today: string,
  fallback: Preset = "last_30_days",
): DateRange & { preset: Preset } {
  const preset = PRESETS.some(([k]) => k === input.preset)
    ? (input.preset as Preset)
    : input.from || input.to
      ? "custom"
      : fallback;
  if (preset !== "custom") return { ...presetRange(preset, today), preset };
  let from = input.from && YMD.test(input.from) ? input.from : presetRange(fallback, today).from;
  let to = input.to && YMD.test(input.to) ? input.to : today;
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to) > 3 * 366) from = addDays(to, -3 * 366);
  return { from, to, preset };
}

export function autoGranularity(r: DateRange): Granularity {
  const days = daysBetween(r.from, r.to) + 1;
  return days <= 35 ? "day" : days <= 120 ? "week" : days <= 730 ? "month" : "quarter";
}

/** Bucket key for a day: day → ymd, week → its Monday, month → yyyy-mm, quarter → yyyy-Qn */
export function bucketOf(s: string, g: Granularity): string {
  switch (g) {
    case "day":
      return s;
    case "week":
      return addDays(s, 1 - weekday(s));
    case "month":
      return s.slice(0, 7);
    case "quarter":
      return `${s.slice(0, 4)}-Q${Math.floor((Number(s.slice(5, 7)) - 1) / 3) + 1}`;
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function bucketLabel(key: string, g: Granularity): string {
  if (g === "quarter") return key.replace("-", " ");
  if (g === "month") return `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  const [, m, d] = parts(key);
  return g === "week" ? `Wk of ${MONTHS[m - 1]} ${d}` : `${MONTHS[m - 1]} ${d}`;
}

/** Every bucket in the range, in order (so empty periods still show as zero). */
export function buckets(r: DateRange, g: Granularity): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  const seen = new Set<string>();
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
    const k = bucketOf(d, g);
    if (!seen.has(k)) {
      seen.add(k);
      out.push({ key: k, label: bucketLabel(k, g) });
    }
  }
  return out;
}

export function rangeLabel(r: DateRange): string {
  const f = (s: string, year: boolean) => {
    const [y, m, d] = parts(s);
    return `${MONTHS[m - 1]} ${d}${year ? `, ${y}` : ""}`;
  };
  return r.from === r.to
    ? f(r.from, true)
    : `${f(r.from, r.from.slice(0, 4) !== r.to.slice(0, 4))} – ${f(r.to, true)}`;
}

/** Months (yyyy-mm-01) from a range's first month through its last. */
export function monthsIn(r: DateRange): string[] {
  const out: string[] = [];
  for (let m = monthStart(r.from); m <= r.to; m = addDays(monthEnd(m), 1)) out.push(m);
  return out;
}

// ─── Scheduled reports ─────────────────────────────────────────────────────────
/** The period a scheduled send covers: the previous Mon–Sun week, or the previous calendar month. */
export function scheduleRange(frequency: "WEEKLY" | "MONTHLY", sendDay: string): DateRange {
  return frequency === "WEEKLY"
    ? presetRange("last_week", sendDay)
    : presetRange("last_month", sendDay);
}

/** Next send day on or after `from` (Toronto ymd): the given weekday (1–7) or day of month (1–28). */
export function nextSendDay(
  frequency: "WEEKLY" | "MONTHLY",
  from: string,
  opts: { weekday?: number | null; monthDay?: number | null },
): string {
  if (frequency === "WEEKLY") {
    const want = Math.min(7, Math.max(1, opts.weekday ?? 1));
    return addDays(from, (want - weekday(from) + 7) % 7);
  }
  const day = Math.min(28, Math.max(1, opts.monthDay ?? 1));
  const [y, m, d] = parts(from);
  return d <= day ? ymd(y, m, day) : ymd(y, m + 1, day);
}
