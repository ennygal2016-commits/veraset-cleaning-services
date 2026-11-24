import { describe, expect, it } from "vitest";

import { reportToCsv } from "./export";
import { bps, csvValue, formatTick, formatValue } from "./format";
import {
  autoGranularity,
  bucketOf,
  buckets,
  nextSendDay,
  presetRange,
  rangeLabel,
  resolveRange,
  scheduleRange,
} from "./range";
import { cleanFilters, REPORT_BY_KEY, reportsFor } from "./registry";
import type { ReportResult } from "./types";

describe("ranges", () => {
  const today = "2026-11-17"; // Tuesday
  it("presets are Toronto calendar days, inclusive", () => {
    expect(presetRange("this_month", today)).toEqual({ from: "2026-11-01", to: today });
    expect(presetRange("last_month", today)).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(presetRange("last_week", today)).toEqual({ from: "2026-11-09", to: "2026-11-15" });
    expect(presetRange("last_quarter", today)).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(presetRange("last_12_months", today)).toEqual({ from: "2025-12-01", to: today });
    expect(presetRange("last_month", "2026-03-15")).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
  });
  it("custom ranges are validated, swapped and capped", () => {
    expect(
      resolveRange({ preset: "custom", from: "2026-11-10", to: "2026-11-01" }, today),
    ).toMatchObject({ from: "2026-11-01", to: "2026-11-10" });
    expect(resolveRange({ from: "garbage" }, today).from).toBe("2026-10-19");
    expect(resolveRange({ preset: "nope" }, today).preset).toBe("last_30_days");
  });
  it("buckets cover every period (empty ones too)", () => {
    expect(autoGranularity({ from: "2026-11-01", to: "2026-11-30" })).toBe("day");
    expect(autoGranularity({ from: "2026-01-01", to: "2026-12-31" })).toBe("month");
    expect(bucketOf("2026-11-17", "week")).toBe("2026-11-16");
    expect(bucketOf("2026-11-17", "quarter")).toBe("2026-Q4");
    expect(buckets({ from: "2026-10-30", to: "2026-12-02" }, "month").map((b) => b.label)).toEqual([
      "Oct 2026",
      "Nov 2026",
      "Dec 2026",
    ]);
    expect(rangeLabel({ from: "2025-12-01", to: "2026-01-31" })).toBe("Dec 1, 2025 – Jan 31, 2026");
  });
  it("schedules: previous week / month, next send day", () => {
    expect(scheduleRange("WEEKLY", "2026-11-16")).toEqual({ from: "2026-11-09", to: "2026-11-15" });
    expect(scheduleRange("MONTHLY", "2026-12-01")).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(nextSendDay("WEEKLY", "2026-11-17", { weekday: 1 })).toBe("2026-11-23");
    expect(nextSendDay("WEEKLY", "2026-11-16", { weekday: 1 })).toBe("2026-11-16");
    expect(nextSendDay("MONTHLY", "2026-11-17", { monthDay: 1 })).toBe("2026-12-01");
    expect(nextSendDay("MONTHLY", "2026-12-31", { monthDay: 5 })).toBe("2027-01-05");
  });
});

describe("format", () => {
  it("formats cents, basis points and minutes", () => {
    expect(formatValue(1234567, "cents")).toBe("$12,345.67");
    expect(formatValue(7391, "pct")).toBe("73.9%");
    expect(formatValue(345, "hours")).toBe("5.8 h");
    expect(formatValue(null, "cents")).toBe("—");
    expect(formatTick(2_500_000, "cents")).toBe("$25K");
    expect(csvValue(1234567, "cents")).toBe("12345.67");
    expect(bps(255, 345)).toBe(7391);
    expect(bps(1, 0)).toBeNull();
  });
  it("CSV has the table, totals and KPIs with plain numbers", () => {
    const r: ReportResult = {
      title: "Revenue",
      subtitle: "Mar 2019",
      kpis: [{ label: "Net", value: 28000, format: "cents" }],
      chart: null,
      table: {
        columns: [
          { key: "name", label: "Service", format: "text" },
          { key: "net", label: "Net", format: "cents" },
        ],
        rows: [{ name: '=cmd|"x"', net: 18000 }],
        totals: { name: "Total", net: 28000 },
      },
    };
    const csv = reportToCsv(r);
    expect(csv).toContain('"Service","Net ($)"');
    expect(csv).toContain('"180.00"');
    expect(csv).toContain('"280.00"');
    expect(csv).not.toContain('"=cmd'); // formula injection neutralised
  });
});

describe("registry & access", () => {
  it("finance sees financial reports only; operations see operational ones", () => {
    const fin = reportsFor(["reports.financial"]).map((r) => r.key);
    expect(fin).toEqual(["revenue", "mrr", "receivables", "payments", "refunds", "hst", "payroll"]);
    expect(reportsFor(["reports.view"]).every((r) => r.permission === "reports.view")).toBe(true);
    expect(reportsFor(["reports.team"])).toEqual([]);
  });
  it("cleans filters to allowed values", () => {
    expect(
      cleanFilters(REPORT_BY_KEY.get("revenue")!, {
        group: "service",
        basis: "bogus",
        granularity: "week",
        x: "1",
      }),
    ).toEqual({ group: "service", granularity: "week" });
    expect(cleanFilters(REPORT_BY_KEY.get("utilisation")!, { teamId: "'; drop" })).toEqual({});
  });
});
