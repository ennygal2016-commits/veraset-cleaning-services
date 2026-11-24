import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/db", () => ({ db: {} }));

import { checkTransition, JOB_STATUSES, TRANSITIONS } from "./job-status";
import { describeRule, occurrences, planRrule } from "./recurrence-rrule";

const { withinClaimWindow } = await import("@/server/services/jobs/detail");

describe("job state machine", () => {
  it("allows the main lifecycle in order", () => {
    const path = [
      "REQUESTED",
      "CONFIRMED",
      "SCHEDULED",
      "EN_ROUTE",
      "IN_PROGRESS",
      "COMPLETED",
      "INVOICED",
      "PAID",
    ];
    for (let i = 0; i < path.length - 1; i++)
      expect(checkTransition(path[i]!, path[i + 1]!).ok, `${path[i]}→${path[i + 1]}`).toBe(true);
  });
  it("rejects skips and moves out of terminal states", () => {
    expect(checkTransition("REQUESTED", "SCHEDULED").ok).toBe(false);
    expect(checkTransition("CONFIRMED", "IN_PROGRESS").ok).toBe(false);
    expect(checkTransition("IN_PROGRESS", "CANCELLED").ok).toBe(false);
    expect(checkTransition("PAID", "COMPLETED").ok).toBe(false);
    expect(checkTransition("NO_ACCESS", "SCHEDULED").ok).toBe(false);
    expect(checkTransition("COMPLETED", "COMPLETED").ok).toBe(false);
  });
  it("cancel, no-access, reinstate and step-backs need a reason", () => {
    expect(checkTransition("CONFIRMED", "CANCELLED")).toMatchObject({
      ok: false,
      error: expect.stringContaining("reason"),
    });
    expect(checkTransition("CONFIRMED", "CANCELLED", "Client called").ok).toBe(true);
    expect(checkTransition("SCHEDULED", "NO_ACCESS").ok).toBe(false);
    expect(checkTransition("CANCELLED", "CONFIRMED", "Reinstated").ok).toBe(true);
    expect(checkTransition("SCHEDULED", "CONFIRMED").ok).toBe(false);
    expect(checkTransition("SCHEDULED", "IN_PROGRESS").ok).toBe(true); // checked in without "on my way"
  });
  it("every status has an entry and only targets known statuses", () => {
    for (const s of JOB_STATUSES) for (const t of TRANSITIONS[s]) expect(JOB_STATUSES).toContain(t);
  });
});

describe("rrule occurrences", () => {
  it("bi-weekly Thursdays from the start date", () => {
    const rule = planRrule("BIWEEKLY", "2026-11-19");
    expect(rule).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=TH");
    expect(occurrences(rule, "2026-11-19", "2026-11-15", "2027-01-14")).toEqual([
      "2026-11-19",
      "2026-12-03",
      "2026-12-17",
      "2026-12-31",
      "2027-01-14",
    ]);
  });
  it("keeps the pattern when generating from a later date (8-week horizon)", () => {
    expect(
      occurrences("FREQ=WEEKLY;INTERVAL=2;BYDAY=TH", "2026-01-01", "2026-11-15", "2027-01-10"),
    ).toEqual(["2026-11-19", "2026-12-03", "2026-12-17", "2026-12-31"]);
  });
  it("every 4 weeks, weekly, and the end date cap", () => {
    expect(
      occurrences(
        planRrule("EVERY_4_WEEKS", "2026-11-16"),
        "2026-11-16",
        "2026-11-16",
        "2027-01-11",
      ),
    ).toEqual(["2026-11-16", "2026-12-14", "2027-01-11"]);
    expect(
      occurrences(
        planRrule("WEEKLY", "2026-11-16"),
        "2026-11-16",
        "2026-11-16",
        "2026-12-31",
        "2026-11-30",
      ),
    ).toEqual(["2026-11-16", "2026-11-23", "2026-11-30"]);
  });
  it("monthly on a day ≤ 28 keeps the day; 29–31 becomes the last day of the month", () => {
    expect(
      occurrences(planRrule("MONTHLY", "2026-11-15"), "2026-11-15", "2026-11-15", "2027-02-20"),
    ).toEqual(["2026-11-15", "2026-12-15", "2027-01-15", "2027-02-15"]);
    expect(
      occurrences(planRrule("MONTHLY", "2027-01-31"), "2027-01-31", "2027-01-01", "2027-04-30"),
    ).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });
  it("is unaffected by DST changes (Nov 1 2026, Mar 14 2027)", () => {
    expect(
      occurrences("FREQ=WEEKLY;INTERVAL=1;BYDAY=SU", "2026-10-25", "2026-10-25", "2026-11-08"),
    ).toEqual(["2026-10-25", "2026-11-01", "2026-11-08"]);
    expect(
      occurrences("FREQ=WEEKLY;INTERVAL=1;BYDAY=SU", "2027-03-07", "2027-03-07", "2027-03-21"),
    ).toEqual(["2027-03-07", "2027-03-14", "2027-03-21"]);
  });
  it("legacy rules (no BYMONTHDAY) and empty ranges", () => {
    expect(
      occurrences("FREQ=MONTHLY;INTERVAL=1", "2026-11-10", "2026-11-10", "2027-01-31"),
    ).toEqual(["2026-11-10", "2026-12-10", "2027-01-10"]);
    expect(
      occurrences("FREQ=WEEKLY;INTERVAL=1;BYDAY=MO", "2026-11-16", "2026-12-01", "2026-11-30"),
    ).toEqual([]);
    expect(describeRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=TH", "2026-11-19")).toContain("2 weeks");
  });
});

describe("re-clean claim window", () => {
  const done = new Date("2026-11-10T18:00:00Z");
  it("within 24 h of completion only", () => {
    expect(withinClaimWindow(done, new Date("2026-11-11T17:59:00Z"), 24)).toBe(true);
    expect(withinClaimWindow(done, new Date("2026-11-11T18:01:00Z"), 24)).toBe(false);
    expect(withinClaimWindow(null, new Date(), 24)).toBe(false);
    expect(withinClaimWindow(done, new Date("2026-11-10T17:00:00Z"), 24)).toBe(false);
  });
});
