import { describe, expect, it } from "vitest";

import { formatShortDate, formatToronto } from "./dates";

describe("Toronto date formatting", () => {
  it("shows the Toronto calendar day, not the UTC day", () => {
    // 2026-11-12 03:00 UTC is still Nov 11 at 10 pm in Toronto (EST, UTC−5).
    expect(formatShortDate(new Date("2026-11-12T03:00:00Z"))).toBe("Wed, Nov 11");
  });

  it("handles daylight saving time (EDT, UTC−4)", () => {
    expect(formatToronto(new Date("2026-07-01T12:00:00Z"), "HH:mm")).toBe("08:00");
  });
});
