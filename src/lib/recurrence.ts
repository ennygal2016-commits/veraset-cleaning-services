/**
 * Visit dates for a recurring plan (pure; calendar days as "yyyy-MM-dd", America/Toronto).
 * Weekly / bi-weekly / every-4-weeks step by 7/14/28 days; monthly keeps the day of month,
 * clamped to the month's last day (Jan 31 → Feb 28 → Mar 31).
 */
export type PlanFrequency = "ONE_TIME" | "WEEKLY" | "BIWEEKLY" | "EVERY_4_WEEKS" | "MONTHLY";

const STEP_DAYS = { WEEKLY: 7, BIWEEKLY: 14, EVERY_4_WEEKS: 28 } as const;

const toDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`);
const toYmd = (d: Date) => d.toISOString().slice(0, 10);

export function addDaysYmd(ymd: string, days: number) {
  const d = toDate(ymd);
  d.setUTCDate(d.getUTCDate() + days);
  return toYmd(d);
}

function monthly(startYmd: string, k: number) {
  const [y, m, day] = startYmd.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + k, 1, 12));
  const last = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0, 12),
  ).getUTCDate();
  first.setUTCDate(Math.min(day, last));
  return toYmd(first);
}

/** Every visit date from `startYmd` up to and including `throughYmd` (max 400 visits). */
export function visitDates(
  startYmd: string,
  frequency: PlanFrequency,
  throughYmd: string,
): string[] {
  if (startYmd > throughYmd) return [];
  if (frequency === "ONE_TIME") return [startYmd];
  const out: string[] = [];
  for (let k = 0; k < 400; k++) {
    const ymd =
      frequency === "MONTHLY"
        ? monthly(startYmd, k)
        : addDaysYmd(startYmd, k * STEP_DAYS[frequency]);
    if (ymd > throughYmd) break;
    out.push(ymd);
  }
  return out;
}
