/**
 * Notification timing and preference rules (pure): SMS quiet hours (default 21:00–08:00 Toronto,
 * same-day job updates exempt), which visit reminders are due, and client channel preferences.
 */
export const TZ = "America/Toronto";
export type QuietHours = { start: string; end: string };
export const DEFAULT_QUIET: QuietHours = { start: "21:00", end: "08:00" };

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + (m || 0);
};

/** Toronto wall-clock parts of an instant. */
function torontoParts(at: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return { ymd: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}

/** UTC instant of a Toronto wall-clock time (DST-safe: probe the offset at that day). */
export function torontoAt(ymd: string, minute: number) {
  const guess = new Date(`${ymd}T00:00:00Z`).getTime() + minute * 60_000;
  const offsetAt = (t: number) => {
    const p = torontoParts(new Date(t));
    return (Date.parse(`${p.ymd}T00:00:00Z`) + p.minute * 60_000 - t) / 60_000;
  };
  let t = guess - offsetAt(guess) * 60_000;
  t = guess - offsetAt(t) * 60_000;
  return new Date(t);
}

export const torontoYmdOf = (at: Date) => torontoParts(at).ymd;
const addDays = (ymd: string, n: number) =>
  new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** When an SMS may go out: `now` outside quiet hours (or exempt), else the next quiet-hours end. */
export function smsSendTime(now: Date, quiet: QuietHours = DEFAULT_QUIET, exempt = false): Date {
  if (exempt) return now;
  const { ymd, minute } = torontoParts(now);
  const start = minutesOf(quiet.start);
  const end = minutesOf(quiet.end);
  const inQuiet = start > end ? minute >= start || minute < end : minute >= start && minute < end;
  if (!inQuiet) return now;
  const endDay = start > end && minute >= start ? addDays(ymd, 1) : ymd;
  return torontoAt(endDay, end);
}

/** Same-day job update: the visit's Toronto day is today. */
export const isSameDay = (windowStart: Date, now: Date) =>
  torontoYmdOf(windowStart) === torontoYmdOf(now);

export type ReminderKind = "48h" | "24h";
export const REMINDER_HOURS: Record<ReminderKind, number> = { "48h": 48, "24h": 24 };

/**
 * The reminder due now, if any: a reminder is due from (start − N h) until the next one takes over,
 * and only if the booking was confirmed before that moment (a booking made 30 h ahead gets the 24 h
 * reminder only; one made 10 h ahead gets none — the confirmation covers it).
 */
export function reminderDue(
  job: { windowStart: Date; confirmedAt: Date | null; status: string },
  now: Date,
): ReminderKind | null {
  if (!["CONFIRMED", "SCHEDULED"].includes(job.status) || !job.confirmedAt) return null;
  const start = job.windowStart.getTime();
  if (now.getTime() >= start) return null;
  for (const kind of ["24h", "48h"] as const) {
    const at = start - REMINDER_HOURS[kind] * 3_600_000;
    const next = kind === "48h" ? start - REMINDER_HOURS["24h"] * 3_600_000 : start;
    if (now.getTime() >= at && now.getTime() < next)
      return job.confirmedAt.getTime() < at ? kind : null;
  }
  return null;
}

export const reminderTimes = (windowStart: Date) =>
  (Object.keys(REMINDER_HOURS) as ReminderKind[]).map((kind) => ({
    kind,
    at: new Date(windowStart.getTime() - REMINDER_HOURS[kind] * 3_600_000),
  }));

/** Client preference check: global channel switch, then the event's group (missing = allowed). */
export function clientAllows(
  contact: { notifyEmail: boolean; notifySms: boolean; notificationPrefs: unknown },
  channel: "EMAIL" | "SMS",
  group?: string,
) {
  if (channel === "EMAIL" ? !contact.notifyEmail : !contact.notifySms) return false;
  if (!group) return true;
  const prefs = (contact.notificationPrefs ?? {}) as Record<
    string,
    Partial<Record<"email" | "sms", boolean>>
  >;
  return prefs[group]?.[channel === "EMAIL" ? "email" : "sms"] !== false;
}

/** Staff / office per-event switch (User.notificationPrefs): missing = allowed. */
export function userAllows(prefs: unknown, event: string, channel: "EMAIL" | "SMS" | "PUSH") {
  const p = (prefs ?? {}) as Record<string, Partial<Record<"email" | "sms" | "push", boolean>>>;
  return p[event]?.[channel.toLowerCase() as "email"] !== false;
}
