/** Pure lead helpers: response SLA and marketing attribution. */
import { addDays } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { z } from "zod";

const TZ = "America/Toronto";
const OPEN_HOUR = 8;
const CLOSE_HOUR = 19; // Mon–Sat 8 am – 7 pm (company.hours setting)

/**
 * PRD §7.2: respond within 4 business hours. Counts only Mon–Sat 8:00–19:00 Toronto time,
 * rolling the remainder into the next business day.
 */
export function slaDueAt(from: Date, businessHours = 4): Date {
  let remainingMin = businessHours * 60;
  let cursor = from;
  for (let guard = 0; guard < 14; guard++) {
    const ymd = formatInTimeZone(cursor, TZ, "yyyy-MM-dd");
    const dow = Number(formatInTimeZone(cursor, TZ, "i")); // 1 Mon … 7 Sun
    const open = fromZonedTime(`${ymd}T${String(OPEN_HOUR).padStart(2, "0")}:00:00`, TZ);
    const close = fromZonedTime(`${ymd}T${CLOSE_HOUR}:00:00`, TZ);
    if (dow !== 7) {
      const start = cursor < open ? open : cursor;
      const available = (close.getTime() - start.getTime()) / 60000;
      if (available > 0) {
        if (available >= remainingMin) return new Date(start.getTime() + remainingMin * 60000);
        remainingMin -= available;
      }
    }
    const nextYmd = formatInTimeZone(
      addDays(fromZonedTime(`${ymd}T12:00:00`, TZ), 1),
      TZ,
      "yyyy-MM-dd",
    );
    cursor = fromZonedTime(`${nextYmd}T00:00:00`, TZ);
  }
  return cursor;
}

export { ATTRIBUTION_COOKIE } from "./consent";

const attributionSchema = z.object({
  utm_source: z.string().max(200).optional(),
  utm_medium: z.string().max(200).optional(),
  utm_campaign: z.string().max(200).optional(),
  utm_term: z.string().max(200).optional(),
  utm_content: z.string().max(200).optional(),
  landing: z.string().max(500).optional(),
  referrer: z.string().max(500).optional(),
});
export type Attribution = z.infer<typeof attributionSchema>;

export function parseAttribution(raw: string | undefined | null): Attribution {
  if (!raw) return {};
  try {
    return attributionSchema.safeParse(JSON.parse(decodeURIComponent(raw))).data ?? {};
  } catch {
    return {};
  }
}
