import { describe, expect, it } from "vitest";

import { changeTerms, DEFAULT_POLICY, parsePolicy } from "./policy";

const start = new Date("2026-11-20T14:00:00Z");
const job = { status: "CONFIRMED" as const, windowStart: start, totalCents: 20747 };
const hoursBefore = (h: number) => new Date(start.getTime() - h * 3_600_000);

describe("change policy", () => {
  it("free before the window", () => {
    const t = changeTerms(job, hoursBefore(49), DEFAULT_POLICY);
    expect(t).toMatchObject({ allowed: true, insideWindow: false, feeCents: 0 });
    expect(t.freeUntil.toISOString()).toBe("2026-11-18T14:00:00.000Z");
  });
  it("fee starts exactly at the window boundary", () => {
    expect(changeTerms(job, hoursBefore(48), DEFAULT_POLICY)).toMatchObject({
      insideWindow: true,
      feeCents: 10374,
    });
  });
  it("50 % of the visit, at least the minimum, never more than the visit", () => {
    expect(
      changeTerms({ ...job, totalCents: 6000 }, hoursBefore(10), DEFAULT_POLICY).feeCents,
    ).toBe(5000);
    expect(
      changeTerms({ ...job, totalCents: 3000 }, hoursBefore(10), DEFAULT_POLICY).feeCents,
    ).toBe(3000);
  });
  it("non-billable visits (re-cleans) never carry a fee", () => {
    expect(changeTerms({ ...job, billable: false }, hoursBefore(2), DEFAULT_POLICY).feeCents).toBe(
      0,
    );
  });
  it("blocked once started or in a non-changeable status", () => {
    expect(changeTerms(job, new Date(start.getTime() + 60_000), DEFAULT_POLICY)).toMatchObject({
      allowed: false,
      reason: "started",
    });
    expect(
      changeTerms({ ...job, status: "EN_ROUTE" }, hoursBefore(1), DEFAULT_POLICY),
    ).toMatchObject({ allowed: false, reason: "not_changeable" });
    expect(
      changeTerms({ ...job, status: "CANCELLED" }, hoursBefore(100), DEFAULT_POLICY).allowed,
    ).toBe(false);
  });
  it("reads the Settings value with safe defaults", () => {
    expect(parsePolicy({ windowHours: 24, feeBps: 2500, minFeeCents: 0 })).toEqual({
      windowHours: 24,
      feeBps: 2500,
      minFeeCents: 0,
    });
    expect(parsePolicy({ windowHours: "x" })).toEqual(DEFAULT_POLICY);
    expect(parsePolicy(null)).toEqual(DEFAULT_POLICY);
  });
});
