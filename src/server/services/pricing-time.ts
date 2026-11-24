/** Toronto calendar helpers shared by pricing and availability (all instants are UTC Dates). */
import { addDays } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export const TZ = "America/Toronto";

/** yyyy-MM-dd of the instant in Toronto. */
export function torontoYmd(at: Date): string {
  return formatInTimeZone(at, TZ, "yyyy-MM-dd");
}

/** 0 = Sunday … 6 = Saturday, in Toronto. */
export function torontoDayOfWeek(at: Date): number {
  return Number(formatInTimeZone(at, TZ, "i")) % 7;
}

/** Calendar arithmetic on yyyy-MM-dd strings (DST-safe: anchors at Toronto noon). */
export function addDaysYmd(ymd: string, days: number): string {
  return torontoYmd(addDays(fromZonedTime(`${ymd}T12:00:00`, TZ), days));
}

/** UTC instant of `minutes` after midnight on a Toronto calendar day. */
export function torontoMinuteToUtc(ymd: string, minutes: number): Date {
  const h = String(Math.floor(minutes / 60)).padStart(2, "0");
  const m = String(minutes % 60).padStart(2, "0");
  return fromZonedTime(`${ymd}T${h}:${m}:00`, TZ);
}

/** Day of week (0 = Sunday) of a Toronto calendar day. */
export function ymdDayOfWeek(ymd: string): number {
  return torontoDayOfWeek(fromZonedTime(`${ymd}T12:00:00`, TZ));
}

/** "8:00–10:00 am" / "11:00 am–1:00 pm" in Toronto time. */
export function formatWindow(start: Date, end: Date): string {
  const sp = formatInTimeZone(start, TZ, "a").toLowerCase();
  const ep = formatInTimeZone(end, TZ, "a").toLowerCase();
  const s = formatInTimeZone(start, TZ, "h:mm");
  const e = formatInTimeZone(end, TZ, "h:mm");
  return sp === ep ? `${s}–${e} ${ep}` : `${s} ${sp}–${e} ${ep}`;
}
