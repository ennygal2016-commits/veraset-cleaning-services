/**
 * Plan visit dates from the plan's RFC 5545 RRULE (rrule.js). Dates are Toronto calendar days
 * ("yyyy-MM-dd"); rrule works in floating UTC at noon so DST never shifts a day.
 */
import { RRule, rrulestr } from "rrule";

const noon = (ymd: string) => new Date(`${ymd}T12:00:00Z`);
const ymdOf = (d: Date) => d.toISOString().slice(0, 10);
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

/** RRULE body for a plan frequency anchored on its first visit. Monthly on the 29th–31st → last day of month. */
export function planRrule(
  frequency: "WEEKLY" | "BIWEEKLY" | "EVERY_4_WEEKS" | "MONTHLY",
  startYmd: string,
): string {
  const d = noon(startYmd);
  if (frequency === "MONTHLY")
    return d.getUTCDate() > 28
      ? "FREQ=MONTHLY;BYMONTHDAY=-1"
      : `FREQ=MONTHLY;BYMONTHDAY=${d.getUTCDate()}`;
  const interval = { WEEKLY: 1, BIWEEKLY: 2, EVERY_4_WEEKS: 4 }[frequency];
  return `FREQ=WEEKLY;INTERVAL=${interval};BYDAY=${WEEKDAYS[d.getUTCDay()]}`;
}

/** Occurrences of `rule` (body without "RRULE:") starting at `startYmd`, within [fromYmd, throughYmd], capped by endYmd. */
export function occurrences(
  rule: string,
  startYmd: string,
  fromYmd: string,
  throughYmd: string,
  endYmd?: string | null,
): string[] {
  const last = endYmd && endYmd < throughYmd ? endYmd : throughYmd;
  const first = fromYmd > startYmd ? fromYmd : startYmd;
  if (first > last) return [];
  const body = rule.replace(/^RRULE:/i, "");
  const r = rrulestr(`DTSTART:${startYmd.replace(/-/g, "")}T120000Z\nRRULE:${body}`) as RRule;
  return r.between(noon(first), noon(last), true).map(ymdOf);
}

/** Human summary for the UI, e.g. "every 2 weeks on Thursday". */
export function describeRule(rule: string, startYmd: string): string {
  try {
    return (
      rrulestr(
        `DTSTART:${startYmd.replace(/-/g, "")}T120000Z\nRRULE:${rule.replace(/^RRULE:/i, "")}`,
      ) as RRule
    ).toText();
  } catch {
    return rule;
  }
}
