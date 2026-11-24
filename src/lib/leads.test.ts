import { formatInTimeZone } from "date-fns-tz";
import { describe, expect, it } from "vitest";

import { parseAttribution, slaDueAt } from "./leads";

const at = (iso: string) => new Date(iso);
const toronto = (d: Date) => formatInTimeZone(d, "America/Toronto", "EEE yyyy-MM-dd HH:mm");

describe("slaDueAt (4 business hours, Mon–Sat 8–19 Toronto)", () => {
  it("adds 4 hours inside business hours", () => {
    // Wed Nov 11 2026, 10:00 EST = 15:00Z
    expect(toronto(slaDueAt(at("2026-11-11T15:00:00Z")))).toBe("Wed 2026-11-11 14:00");
  });

  it("rolls the remainder into the next morning", () => {
    // Wed 17:30 → 1.5 h today, 2.5 h tomorrow → Thu 10:30
    expect(toronto(slaDueAt(at("2026-11-11T22:30:00Z")))).toBe("Thu 2026-11-12 10:30");
  });

  it("starts the clock at opening for overnight leads", () => {
    // Thu 02:00 → Thu 12:00
    expect(toronto(slaDueAt(at("2026-11-12T07:00:00Z")))).toBe("Thu 2026-11-12 12:00");
  });

  it("skips Sundays", () => {
    // Sat Nov 14 18:00 → 1 h Sat, Sunday closed, 3 h Monday → Mon 11:00
    expect(toronto(slaDueAt(at("2026-11-14T23:00:00Z")))).toBe("Mon 2026-11-16 11:00");
  });
});

describe("parseAttribution", () => {
  it("parses the cookie and ignores junk", () => {
    const raw = encodeURIComponent(
      JSON.stringify({
        utm_source: "google",
        utm_medium: "cpc",
        landing: "/cleaning-services/deep-cleaning",
      }),
    );
    expect(parseAttribution(raw)).toEqual({
      utm_source: "google",
      utm_medium: "cpc",
      landing: "/cleaning-services/deep-cleaning",
    });
    expect(parseAttribution("not-json")).toEqual({});
    expect(parseAttribution(undefined)).toEqual({});
  });
});
