/** Minimal RFC 5545 calendar file for a booked visit (pure; times are UTC). */

export type IcsEvent = {
  uid: string;
  start: Date;
  end: Date;
  summary: string;
  description?: string;
  location?: string;
  url?: string;
  /** RRULE body without the "RRULE:" prefix, e.g. "FREQ=WEEKLY;INTERVAL=2" */
  rrule?: string;
  now?: Date;
};

const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/** Escape per RFC 5545 §3.3.11 (backslash, semicolon, comma, newline). */
export function escapeIcs(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Lines longer than 75 octets are folded with CRLF + space. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest) > 75) {
    let cut = 75;
    while (Buffer.byteLength(rest.slice(0, cut)) > 75) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

export function buildIcs(e: IcsEvent): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Brightnest//Booking//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.uid}`,
    `DTSTAMP:${stamp(e.now ?? new Date())}`,
    `DTSTART:${stamp(e.start)}`,
    `DTEND:${stamp(e.end)}`,
    ...(e.rrule ? [`RRULE:${e.rrule}`] : []),
    `SUMMARY:${escapeIcs(e.summary)}`,
    ...(e.description ? [`DESCRIPTION:${escapeIcs(e.description)}`] : []),
    ...(e.location ? [`LOCATION:${escapeIcs(e.location)}`] : []),
    ...(e.url ? [`URL:${e.url}`] : []),
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

/** RRULE for a booking frequency on the weekday of `start` (Toronto weekday index 0 = Sunday). */
export function rruleFor(
  frequency: "WEEKLY" | "BIWEEKLY" | "EVERY_4_WEEKS" | "MONTHLY",
  weekday: number,
): string {
  const day = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][weekday]!;
  if (frequency === "MONTHLY") return "FREQ=MONTHLY;INTERVAL=1";
  const interval = { WEEKLY: 1, BIWEEKLY: 2, EVERY_4_WEEKS: 4 }[frequency];
  return `FREQ=WEEKLY;INTERVAL=${interval};BYDAY=${day}`;
}
