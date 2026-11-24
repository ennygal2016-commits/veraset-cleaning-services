import { formatInTimeZone } from "date-fns-tz";

/** Business timezone. All times are stored in UTC and displayed in this zone. */
export const APP_TIME_ZONE = "America/Toronto";

/** Format a UTC instant for display in Toronto time (date-fns format tokens). */
export function formatToronto(date: Date | string | number, pattern: string): string {
  return formatInTimeZone(date, APP_TIME_ZONE, pattern);
}

/** "Wed, Nov 11" — admin top bar. */
export function formatShortDate(date: Date | string | number = new Date()): string {
  return formatToronto(date, "EEE, MMM d");
}
