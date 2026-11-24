/**
 * Dashboard periods in Toronto time (pure, tested). Each range is [start, end) as UTC instants plus
 * the matching previous span for deltas: "week" = Monday → now vs the same weekdays last week.
 */
import { addDaysYmd, torontoMinuteToUtc, torontoYmd, ymdDayOfWeek } from "./pricing-time";

export type RangeKind = "today" | "week" | "month";
export type Period = {
  start: Date;
  end: Date;
  prevStart: Date;
  prevEnd: Date;
  startYmd: string;
  endYmd: string;
};

const midnight = (ymd: string) => torontoMinuteToUtc(ymd, 0);

/** Monday of the Toronto week containing `ymd`. */
export function mondayOf(ymd: string): string {
  const dow = ymdDayOfWeek(ymd); // 0 = Sunday
  return addDaysYmd(ymd, dow === 0 ? -6 : 1 - dow);
}

export function periodFor(kind: RangeKind, now: Date): Period {
  const today = torontoYmd(now);
  const tomorrow = addDaysYmd(today, 1);
  if (kind === "today") {
    const yesterday = addDaysYmd(today, -1);
    return {
      start: midnight(today),
      end: midnight(tomorrow),
      prevStart: midnight(yesterday),
      prevEnd: midnight(today),
      startYmd: today,
      endYmd: today,
    };
  }
  if (kind === "week") {
    const mon = mondayOf(today);
    const elapsed = now.getTime() - midnight(mon).getTime();
    const prevMon = addDaysYmd(mon, -7);
    return {
      start: midnight(mon),
      end: now,
      prevStart: midnight(prevMon),
      prevEnd: new Date(midnight(prevMon).getTime() + elapsed),
      startYmd: mon,
      endYmd: today,
    };
  }
  const first = `${today.slice(0, 8)}01`;
  const [y, m] = today.split("-").map(Number) as [number, number];
  const prevFirst = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
  // Same number of days into the previous month (clamped to its length).
  const dayIdx = Number(today.slice(8));
  const prevLastDay = Number(torontoYmd(new Date(midnight(first).getTime() - 3_600_000)).slice(8));
  const prevSameDay = `${prevFirst.slice(0, 8)}${String(Math.min(dayIdx, prevLastDay)).padStart(2, "0")}`;
  const sinceMidnight = now.getTime() - midnight(today).getTime();
  return {
    start: midnight(first),
    end: now,
    prevStart: midnight(prevFirst),
    prevEnd: new Date(midnight(prevSameDay).getTime() + sinceMidnight),
    startYmd: first,
    endYmd: today,
  };
}

export type WeekBucket = { start: Date; end: Date; label: string; startYmd: string };

/** The last `n` Monday-start weeks, oldest first; the current week is last. */
export function lastWeeks(now: Date, n = 8): WeekBucket[] {
  const thisMon = mondayOf(torontoYmd(now));
  return Array.from({ length: n }, (_, i) => {
    const mon = addDaysYmd(thisMon, -7 * (n - 1 - i));
    const label = new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
    }).format(new Date(`${mon}T12:00:00Z`));
    return { start: midnight(mon), end: midnight(addDaysYmd(mon, 7)), label, startYmd: mon };
  });
}

/** % change (rounded); null when there's no baseline. */
export function pctDelta(current: number, previous: number): number | null {
  if (!previous) return current ? null : 0;
  return Math.round(((current - previous) / previous) * 100);
}
