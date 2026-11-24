/** Calendar-day helpers for @db.Date columns (pure; days are yyyy-mm-dd strings). */

/** Calendar day (yyyy-mm-dd) of a @db.Date column. */
export const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

export const dbDay = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

export function daysBetween(fromYmd: string, toYmd: string) {
  return Math.round(
    (Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86_400_000,
  );
}

export function addDaysUtc(ymd: string, days: number) {
  return ymdOf(new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000));
}

/** Commercial monthly invoices: the period a run on `todayYmd` closes (the previous calendar month). */
export function previousMonth(todayYmd: string) {
  const [y, m] = todayYmd.split("-").map(Number) as [number, number];
  return {
    start: ymdOf(new Date(Date.UTC(y, m - 2, 1))),
    end: ymdOf(new Date(Date.UTC(y, m - 1, 0))),
  };
}

/** The calendar month containing `ymd`. */
export function monthOf(ymd: string) {
  const [y, m] = ymd.split("-").map(Number) as [number, number];
  return { start: `${ymd.slice(0, 7)}-01`, end: ymdOf(new Date(Date.UTC(y, m, 0))) };
}
