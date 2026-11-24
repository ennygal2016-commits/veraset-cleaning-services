import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/db", () => ({ db: {} }));
vi.mock("@/env", () => ({
  env: { NEXT_PUBLIC_APP_URL: "http://localhost:3000", VAPID_SUBJECT: "mailto:x@example.com" },
}));

const { clampDeviceTime } = await import("../staff/time");
const { accessRevealCheck } = await import("./field");
const { inspectionScore } = await import("./team");
const { dailyMinutes } = await import("./pay");

const now = new Date("2026-11-15T17:00:00Z"); // 12:00 Toronto

describe("clampDeviceTime (offline queue times)", () => {
  it("keeps a plausible past device time", () => {
    expect(clampDeviceTime("2026-11-15T15:30:00Z", now).toISOString()).toBe(
      "2026-11-15T15:30:00.000Z",
    );
  });
  it("never accepts the future, garbage, or anything older than 12 h", () => {
    expect(clampDeviceTime("2026-11-15T18:00:00Z", now)).toBe(now);
    expect(clampDeviceTime("not a date", now)).toBe(now);
    expect(clampDeviceTime("2026-11-15T04:59:00Z", now)).toBe(now);
    expect(clampDeviceTime(null, now)).toBe(now);
  });
});

describe("accessRevealCheck", () => {
  const start = new Date("2026-11-15T19:00:00Z");
  it("only on the visit day, and only en route or in progress", () => {
    expect(accessRevealCheck({ status: "EN_ROUTE", windowStart: start }, now)).toEqual({
      ok: true,
    });
    expect(accessRevealCheck({ status: "IN_PROGRESS", windowStart: start }, now)).toEqual({
      ok: true,
    });
    expect(accessRevealCheck({ status: "SCHEDULED", windowStart: start }, now)).toMatchObject({
      ok: false,
      error: expect.stringContaining("on my way"),
    });
    expect(
      accessRevealCheck({ status: "EN_ROUTE", windowStart: new Date("2026-11-16T14:00:00Z") }, now),
    ).toMatchObject({ ok: false, error: expect.stringContaining("day of the visit") });
  });
  it("uses the Toronto calendar day (late-evening UTC is still today)", () => {
    expect(
      accessRevealCheck({ status: "EN_ROUTE", windowStart: new Date("2026-11-16T02:00:00Z") }, now),
    ).toEqual({ ok: true }); // 21:00 Toronto on the 15th
  });
});

describe("inspectionScore", () => {
  it("rounds the share of passed tasks", () => {
    expect(inspectionScore([{ pass: true }, { pass: true }, { pass: false }])).toBe(67);
    expect(inspectionScore([{ pass: true }])).toBe(100);
    expect(inspectionScore([])).toBe(0);
  });
});

describe("dailyMinutes", () => {
  it("buckets closed and open entries by Toronto day, minus breaks", () => {
    const days = dailyMinutes(
      [
        {
          clockInAt: new Date("2026-11-15T14:00:00Z"),
          clockOutAt: new Date("2026-11-15T16:30:00Z"),
          breakMinutes: 30,
        },
        {
          clockInAt: new Date("2026-11-16T03:30:00Z"),
          clockOutAt: new Date("2026-11-16T04:30:00Z"),
          breakMinutes: 0,
        }, // 22:30 Toronto on the 15th
        { clockInAt: new Date("2026-11-15T16:00:00Z"), clockOutAt: null, breakMinutes: 0 },
      ],
      "2026-11-15",
      now,
    );
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ ymd: "2026-11-15", minutes: 120 + 60 + 60 });
    expect(days.slice(1).every((d) => d.minutes === 0)).toBe(true);
  });
});
