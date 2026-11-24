import { describe, expect, it } from "vitest";

import { lastWeeks, mondayOf, pctDelta, periodFor } from "./dashboard-periods";

// Wednesday 18 Nov 2026, 15:30 Toronto (EST, UTC−5)
const NOW = new Date("2026-11-18T20:30:00Z");

describe("dashboard periods (Toronto)", () => {
  it("mondayOf", () => {
    expect(mondayOf("2026-11-18")).toBe("2026-11-16");
    expect(mondayOf("2026-11-16")).toBe("2026-11-16");
    expect(mondayOf("2026-11-22")).toBe("2026-11-16"); // Sunday belongs to the week before
  });
  it("today vs yesterday", () => {
    const p = periodFor("today", NOW);
    expect(p.start.toISOString()).toBe("2026-11-18T05:00:00.000Z");
    expect(p.end.toISOString()).toBe("2026-11-19T05:00:00.000Z");
    expect(p.prevStart.toISOString()).toBe("2026-11-17T05:00:00.000Z");
  });
  it("week to date vs the same span last week", () => {
    const p = periodFor("week", NOW);
    expect(p.start.toISOString()).toBe("2026-11-16T05:00:00.000Z");
    expect(p.end).toBe(NOW);
    expect(p.prevStart.toISOString()).toBe("2026-11-09T05:00:00.000Z");
    expect(p.prevEnd.toISOString()).toBe("2026-11-11T20:30:00.000Z");
  });
  it("month to date vs the same days last month", () => {
    const p = periodFor("month", NOW);
    expect(p.start.toISOString()).toBe("2026-11-01T04:00:00.000Z"); // Nov 1 is still EDT
    expect(p.prevStart.toISOString()).toBe("2026-10-01T04:00:00.000Z");
    expect(p.prevEnd.toISOString()).toBe("2026-10-18T19:30:00.000Z"); // 15:30 EDT
    expect(periodFor("month", new Date("2027-01-15T17:00:00Z")).prevStart.toISOString()).toBe(
      "2026-12-01T05:00:00.000Z",
    );
    // 31 March → previous month clamps to 28 Feb
    expect(
      periodFor("month", new Date("2027-03-31T16:00:00Z")).prevEnd.toISOString().slice(0, 10),
    ).toBe("2027-02-28");
  });
  it("last 8 Monday-start weeks, current week last", () => {
    const w = lastWeeks(NOW);
    expect(w).toHaveLength(8);
    expect(w.at(-1)!.startYmd).toBe("2026-11-16");
    expect(w[0]!.startYmd).toBe("2026-09-28");
    expect(w.at(-1)!.label).toBe("Nov 16");
    expect(w[1]!.start.getTime()).toBe(w[0]!.end.getTime());
  });
  it("pctDelta", () => {
    expect(pctDelta(120, 100)).toBe(20);
    expect(pctDelta(80, 100)).toBe(-20);
    expect(pctDelta(5, 0)).toBeNull();
    expect(pctDelta(0, 0)).toBe(0);
  });
});
