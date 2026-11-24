import { describe, expect, it } from "vitest";

import {
  checkAccessChange,
  groupPermissions,
  roleDeletable,
  roleEditable,
  roleKeyFrom,
} from "./access";
import { auditQuery, parseAuditFilters } from "./audit";
import { changedOnly, diffValues, showValue } from "./diff";
import {
  canCancelVersion,
  conditionLabel,
  currentVersion,
  formatAmount,
  parseAmount,
  planVersion,
  reopenAfterCancel,
  type VersionLike,
} from "./pricing-rules";
import {
  companyHoursSchema,
  depositSchema,
  fromMinutes,
  SETTING_SCHEMAS,
  toMinutes,
} from "./schemas";
import { normalisePolygon, parsePrefixes, pointInPolygon, prefixCovers } from "./zones";

const d = (s: string) => new Date(s);
const v1: VersionLike = {
  id: "v1",
  version: 1,
  amount: 1000,
  amountType: "PERCENT_BPS",
  validFrom: d("2026-01-01T05:00:00Z"),
  validTo: null,
};
const now = d("2026-11-18T15:00:00Z");

describe("pricing rule versions", () => {
  it("a change now closes the version in force and becomes n+1", () => {
    const plan = planVersion([v1], { amount: 1500, amountType: "PERCENT_BPS" }, now);
    expect(plan).toEqual({
      ok: true,
      version: 2,
      validFrom: now,
      close: [{ id: "v1", validTo: now }],
    });
  });
  it("a past date is clamped to now (no back-dating); a future date is scheduled", () => {
    const past = planVersion(
      [v1],
      { amount: 1500, amountType: "PERCENT_BPS", validFrom: d("2026-02-01T05:00:00Z") },
      now,
    );
    expect(past.ok && past.validFrom).toEqual(now);
    const future = planVersion(
      [v1],
      { amount: 1500, amountType: "PERCENT_BPS", validFrom: d("2026-12-01T05:00:00Z") },
      now,
    );
    expect(future).toMatchObject({
      ok: true,
      version: 2,
      close: [{ id: "v1", validTo: d("2026-12-01T05:00:00Z") }],
    });
  });
  it("refuses no-op changes and dates before a scheduled change", () => {
    expect(planVersion([v1], { amount: 1000, amountType: "PERCENT_BPS" }, now).ok).toBe(false);
    const v2: VersionLike = {
      id: "v2",
      version: 2,
      amount: 1500,
      amountType: "PERCENT_BPS",
      validFrom: d("2026-12-01T05:00:00Z"),
      validTo: null,
    };
    const closed = { ...v1, validTo: v2.validFrom };
    const r = planVersion([closed, v2], { amount: 1200, amountType: "PERCENT_BPS" }, now);
    expect(r.ok).toBe(false);
  });
  it("current version follows the dates; cancelling a scheduled change re-opens its predecessor", () => {
    const v2: VersionLike = {
      id: "v2",
      version: 2,
      amount: 1500,
      amountType: "PERCENT_BPS",
      validFrom: d("2026-12-01T05:00:00Z"),
      validTo: null,
    };
    const closed = { ...v1, validTo: v2.validFrom };
    expect(currentVersion([closed, v2], now)?.id).toBe("v1");
    expect(currentVersion([closed, v2], d("2026-12-02T00:00:00Z"))?.id).toBe("v2");
    expect(canCancelVersion(v2, [closed, v2], now)).toBe(true);
    expect(canCancelVersion(closed, [closed, v2], now)).toBe(false);
    expect(reopenAfterCancel([closed, v2], v2)).toBe("v1");
  });
  it("amounts parse and format by type", () => {
    expect(parseAmount("PERCENT_BPS", "12.5%")).toBe(1250);
    expect(parseAmount("PERCENT_BPS", "101")).toBeNull();
    expect(parseAmount("FIXED_CENTS", "$1,234.50")).toBe(123450);
    expect(parseAmount("MINUTES", "90")).toBe(90);
    expect(parseAmount("MINUTES", "1.5")).toBeNull();
    expect(parseAmount("FIXED_CENTS", "abc")).toBeNull();
    expect(formatAmount("PERCENT_BPS", 1000)).toBe("10%");
    expect(formatAmount("PERCENT_BPS", 1250)).toBe("12.50%");
    expect(formatAmount("FIXED_CENTS", 4000)).toBe("$40.00");
    expect(conditionLabel({ frequency: "BIWEEKLY" })).toBe("Bi-weekly");
    expect(conditionLabel({ sizeBand: "UNDER_1000", per: "bedroom" })).toBe(
      "Under 1,000 sq ft · per bedroom",
    );
  });
});

describe("diffs for the audit log", () => {
  it("lists leaf changes only", () => {
    expect(diffValues({ a: 1, b: { c: 2, d: 3 } }, { a: 1, b: { c: 5, d: 3 }, e: "x" })).toEqual([
      { path: "b.c", before: 2, after: 5 },
      { path: "e", before: null, after: "x" },
    ]);
    expect(diffValues(undefined, { rule: "discount.biweekly", amount: 1500 })).toHaveLength(2);
    expect(diffValues({ x: [1, 2] }, { x: [1, 2] })).toEqual([]);
    expect(changedOnly({ a: 1, b: 2 }, { a: 1, b: 3 })).toEqual({
      before: { b: 2 },
      after: { b: 3 },
    });
    expect(changedOnly({ a: 1 }, { a: 1 })).toBeNull();
    expect(showValue(null)).toBe("—");
    expect(showValue([1, 2])).toBe("[1,2]");
  });
});

describe("setting schemas", () => {
  it("validate policies and hours", () => {
    expect(depositSchema.safeParse({ mode: "deposit", depositBps: 0 }).success).toBe(false);
    expect(depositSchema.safeParse({ mode: "deposit", depositBps: 2500 }).success).toBe(true);
    expect(
      companyHoursSchema.safeParse({
        mon: [600, 540],
        tue: null,
        wed: null,
        thu: null,
        fri: null,
        sat: null,
        sun: null,
      }).success,
    ).toBe(false);
    expect(
      SETTING_SCHEMAS["policy.cancellation"].safeParse({
        windowHours: 48,
        feeBps: 5000,
        minFeeCents: 5000,
        legacy: true,
      }).data,
    ).toMatchObject({ legacy: true });
    expect(
      SETTING_SCHEMAS.tax.safeParse({ name: "HST", rateBps: 20000, province: "ON" }).success,
    ).toBe(false);
    expect(toMinutes("08:30")).toBe(510);
    expect(fromMinutes(1140)).toBe("19:00");
  });
});

describe("zones", () => {
  it("parses prefixes and polygons", () => {
    expect(parsePrefixes("m4m, M4L  l5; W1A")).toEqual({
      prefixes: ["L5", "M4L", "M4M"],
      invalid: ["W1A"],
    });
    const sq = normalisePolygon(
      '{"type":"Polygon","coordinates":[[[-79.5,43.6],[-79.3,43.6],[-79.3,43.8],[-79.5,43.8]]]}',
    );
    expect(sq?.coordinates[0]).toHaveLength(5); // ring closed
    expect(pointInPolygon(-79.4, 43.7, sq!)).toBe(true);
    expect(pointInPolygon(-79.1, 43.7, sq!)).toBe(false);
    expect(
      normalisePolygon({
        type: "Polygon",
        coordinates: [
          [
            [0, 0],
            [1, 1],
          ],
        ],
      }),
    ).toBeNull();
    expect(prefixCovers(["L5"], "l5g 1a1")).toBe(true);
    expect(prefixCovers(["M4M"], "M5V 3L9")).toBe(false);
  });
});

describe("users and roles", () => {
  it("never locks the business out", () => {
    const base = { actorId: "a", targetId: "b", targetIsOwner: true, activeOwners: 1 };
    expect(checkAccessChange({ ...base, change: { kind: "deactivate" } }).ok).toBe(false);
    expect(checkAccessChange({ ...base, activeOwners: 2, change: { kind: "deactivate" } }).ok).toBe(
      true,
    );
    expect(
      checkAccessChange({
        ...base,
        targetId: "a",
        activeOwners: 3,
        change: { kind: "roles", nextRoles: ["FINANCE"] },
      }).ok,
    ).toBe(false);
    expect(
      checkAccessChange({
        ...base,
        targetId: "a",
        targetIsOwner: false,
        change: { kind: "deactivate" },
      }).ok,
    ).toBe(false);
    expect(
      checkAccessChange({ ...base, targetIsOwner: false, change: { kind: "roles", nextRoles: [] } })
        .ok,
    ).toBe(false);
    expect(roleEditable({ key: "OWNER", isSystem: true })).toBe(false);
    expect(roleEditable({ key: "OFFICE_MANAGER", isSystem: true })).toBe(true);
    expect(roleDeletable({ key: "BOOKKEEPER", isSystem: false }, 0)).toBe(true);
    expect(roleDeletable({ key: "BOOKKEEPER", isSystem: false }, 2)).toBe(false);
    expect(roleKeyFrom("Bookkeeper (part-time)")).toBe("BOOKKEEPER_PART_TIME");
    expect(
      groupPermissions([
        { key: "clients.view" },
        { key: "clients.edit" },
        { key: "jobs.view" },
      ]).map((g) => g.module),
    ).toEqual(["clients", "jobs"]);
  });
});

describe("audit filters", () => {
  it("parses only valid values and round-trips", () => {
    const f = parseAuditFilters({
      actor: "worker",
      entity: "PricingRule",
      action: "UPDATE",
      from: "2026-11-01",
      to: "bad",
      page: "2",
    });
    expect(f).toMatchObject({
      actorType: "WORKER",
      entity: "PricingRule",
      action: "UPDATE",
      from: "2026-11-01",
      page: 2,
    });
    expect(f.to).toBeUndefined();
    expect(parseAuditFilters({ entity: "x'; drop", action: "NUKE" })).toMatchObject({
      entity: undefined,
      action: undefined,
    });
    expect(auditQuery(f)).toBe("?actor=worker&entity=PricingRule&action=UPDATE&from=2026-11-01");
  });
});
