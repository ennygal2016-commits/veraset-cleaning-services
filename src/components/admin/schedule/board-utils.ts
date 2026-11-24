/** Dispatch board helpers (pure; client-safe): geometry, time formatting and status colours. */
export const START_MIN = 7 * 60;
export const END_MIN = 19 * 60;
export const SPAN = END_MIN - START_MIN;
export const SNAP = 15;

export const TZ = "America/Toronto";
export const minuteOfDay = (iso: string) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return Number(p.hour) * 60 + Number(p.minute);
};
export const pctOf = (minute: number) =>
  ((Math.min(Math.max(minute, START_MIN), END_MIN) - START_MIN) / SPAN) * 100;
export const snap = (m: number) => Math.round(m / SNAP) * SNAP;
export const clock = (minute: number) => {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? " am" : " pm"}`;
};
export const timeRange = (iso: string, minutes: number) =>
  `${clock(minuteOfDay(iso))}–${clock(minuteOfDay(iso) + minutes)}`;

/** UTC ISO for a Toronto day + minute. Uses the zone offset at noon that day (DST-safe for daytime). */
export function isoAt(ymd: string, minute: number): string {
  const noon = new Date(`${ymd}T12:00:00Z`);
  const tzHour = Number(
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(
      noon,
    ),
  );
  const offsetMin = (12 - tzHour) * 60; // e.g. 300 in winter (UTC−5)
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + (minute + offsetMin) * 60_000).toISOString();
}

export const STATUS_BLOCK: Record<string, string> = {
  REQUESTED: "bg-blue-tint text-blue border-blue/30",
  CONFIRMED: "bg-blue-tint text-blue border-blue/30",
  SCHEDULED: "bg-blue text-white border-blue",
  EN_ROUTE: "bg-sun text-ink border-sun",
  IN_PROGRESS: "bg-green text-white border-green",
  COMPLETED: "bg-neutral-tint text-ink-2 border-line-strong",
  INVOICED: "bg-neutral-tint text-ink-2 border-line-strong",
  PAID: "bg-neutral-tint text-ink-2 border-line-strong",
};
export const DRAFT_BLOCK = "bg-sun-tint text-ink border-sun-ink border-dashed";
export const STATUS_LABEL: Record<string, string> = {
  REQUESTED: "Requested",
  CONFIRMED: "Confirmed",
  SCHEDULED: "Scheduled",
  EN_ROUTE: "En route",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  INVOICED: "Invoiced",
  PAID: "Paid",
};
