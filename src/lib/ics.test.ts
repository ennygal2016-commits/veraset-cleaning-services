import { describe, expect, it } from "vitest";

import { buildIcs, escapeIcs, rruleFor } from "./ics";

describe("ics", () => {
  const ics = buildIcs({
    uid: "job-1@brightnest",
    start: new Date("2026-11-18T13:00:00Z"),
    end: new Date("2026-11-18T15:00:00Z"),
    summary: "Brightnest: Regular clean",
    description: "Arrival window 8:00–10:00 am; team of 2",
    location: "12 Main St, Toronto, ON M4M 1A1",
    rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=WE",
    now: new Date("2026-11-10T15:00:00Z"),
  });
  it("is a CRLF VCALENDAR with UTC times", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART:20261118T130000Z");
    expect(ics).toContain("DTEND:20261118T150000Z");
    expect(ics).toContain("DTSTAMP:20261110T150000Z");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=WE");
  });
  it("escapes text values", () => {
    expect(escapeIcs("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
    expect(ics).toContain("LOCATION:12 Main St\\, Toronto\\, ON M4M 1A1");
  });
  it("folds long lines at 75 octets", () => {
    const long = buildIcs({
      uid: "x",
      start: new Date(0),
      end: new Date(1),
      summary: "é".repeat(100),
    });
    for (const line of long.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(long).toContain("\r\n ");
  });
  it("rrule per frequency", () => {
    expect(rruleFor("WEEKLY", 3)).toBe("FREQ=WEEKLY;INTERVAL=1;BYDAY=WE");
    expect(rruleFor("BIWEEKLY", 1)).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO");
    expect(rruleFor("EVERY_4_WEEKS", 5)).toBe("FREQ=WEEKLY;INTERVAL=4;BYDAY=FR");
  });
});
