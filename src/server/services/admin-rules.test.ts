import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/db", () => ({ db: {} }));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: () => undefined,
}));

const { applyOverride } = await import("./admin-booking");
const { isLate } = await import("./dashboard");

describe("price override", () => {
  it("HST is recalculated on the overridden pre-tax price", () => {
    expect(applyOverride({ taxRateBps: 1300, taxable: true }, 15000)).toEqual({
      subtotalCents: 15000,
      surchargeCents: 0,
      discountCents: 0,
      taxCents: 1950,
      totalCents: 16950,
    });
    expect(applyOverride({ taxRateBps: 1300, taxable: true }, 12345).taxCents).toBe(1605); // half-up
  });
  it("non-taxable services stay tax-free; zero is allowed (comped visit)", () => {
    expect(applyOverride({ taxRateBps: 1300, taxable: false }, 15000).totalCents).toBe(15000);
    expect(applyOverride({ taxRateBps: 1300, taxable: true }, 0).totalCents).toBe(0);
  });
});

describe("late check-in (derived)", () => {
  const start = new Date("2026-11-18T14:00:00Z");
  const at = (min: number) => new Date(start.getTime() + min * 60_000);
  it("late only after the grace period with no check-in", () => {
    expect(isLate({ status: "SCHEDULED", windowStart: start, checkedInAt: null }, at(15), 15)).toBe(
      false,
    );
    expect(isLate({ status: "SCHEDULED", windowStart: start, checkedInAt: null }, at(16), 15)).toBe(
      true,
    );
    expect(isLate({ status: "EN_ROUTE", windowStart: start, checkedInAt: null }, at(30), 15)).toBe(
      true,
    );
  });
  it("never late once checked in, on site, finished or cancelled", () => {
    expect(
      isLate({ status: "SCHEDULED", windowStart: start, checkedInAt: at(20) }, at(60), 15),
    ).toBe(false);
    for (const status of ["IN_PROGRESS", "COMPLETED", "CANCELLED", "NO_ACCESS"])
      expect(isLate({ status, windowStart: start, checkedInAt: null }, at(60), 15)).toBe(false);
  });
});
