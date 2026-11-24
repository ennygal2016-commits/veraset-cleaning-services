import { describe, expect, it } from "vitest";

import {
  calculatePay,
  holidayPay,
  minutesPay,
  weekStartOf,
  type PayInput,
  type PayRuleInput,
  type WorkEntry,
} from "./payroll-engine";

const hourly: PayRuleInput = {
  type: "HOURLY",
  hourlyRateCents: 2200,
  overtimeAfterMinutes: 44 * 60,
  overtimeMultiplierBps: 15000,
  paidTravel: true,
  mileageRateCents: 55,
};
let n = 0;
/** An entry of `hours` on `ymd` starting 08:00 Toronto (UTC−5 in winter). */
const e = (ymd: string, hours: number, o: Partial<WorkEntry> = {}): WorkEntry => {
  const start = new Date(`${ymd}T13:00:00Z`);
  return {
    id: `e${n++}`,
    ymd,
    start,
    end: new Date(start.getTime() + hours * 3_600_000),
    breakMinutes: 0,
    travelMinutes: 0,
    mileageKm: 0,
    tipsCents: 0,
    ...o,
  };
};
const pay = (entries: WorkEntry[], o: Partial<PayInput> = {}) =>
  calculatePay({ employmentType: "EMPLOYEE", rule: hourly, entries, holidays: [], ...o });
const line = (r: ReturnType<typeof calculatePay>, code: string) =>
  r.lines.find((l) => l.code === code);

// Week 1: Sun 2026-11-08 … Sat 2026-11-14 · Week 2: Sun 2026-11-15 … Sat 2026-11-21
const week1 = ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14"];

describe("helpers", () => {
  it("minutes × rate rounds half-up in cents", () => {
    expect(minutesPay(2200, 60)).toBe(2200);
    expect(minutesPay(2200, 1)).toBe(37); // 36.67 → 37
    expect(minutesPay(3300, 30)).toBe(1650);
    expect(minutesPay(1999, 1)).toBe(33); // 33.32 → 33
  });
  it("ESA work week starts on Sunday", () => {
    expect(weekStartOf("2026-11-14")).toBe("2026-11-08");
    expect(weekStartOf("2026-11-15")).toBe("2026-11-15");
  });
});

describe("overtime (ESA 44 h/week, 1.5×)", () => {
  it("40 hours: all regular, no overtime", () => {
    const r = pay(week1.slice(0, 5).map((d) => e(d, 8)));
    expect(r).toMatchObject({ regularMinutes: 2400, overtimeMinutes: 0, grossCents: 88000 });
    expect(line(r, "OT")).toBeUndefined();
  });
  it("exactly 44 hours is not overtime; 44 h 15 min is 15 minutes of overtime", () => {
    expect(pay([...week1.slice(0, 5).map((d) => e(d, 8)), e(week1[5]!, 4)]).overtimeMinutes).toBe(
      0,
    );
    const r = pay([...week1.slice(0, 5).map((d) => e(d, 8)), e(week1[5]!, 4.25)]);
    expect(r.overtimeMinutes).toBe(15);
    expect(line(r, "OT")).toMatchObject({ minutes: 15, rateCents: 3300, amountCents: 825 });
  });
  it("48 hours: 44 regular + 4 overtime at $33/h", () => {
    const r = pay(week1.map((d) => e(d, 8)));
    expect(r).toMatchObject({ workedMinutes: 2880, regularMinutes: 2640, overtimeMinutes: 240 });
    expect(line(r, "REG")).toMatchObject({ minutes: 2640, amountCents: 96800 });
    expect(line(r, "OT")).toMatchObject({ minutes: 240, rateCents: 3300, amountCents: 13200 });
    expect(r.grossCents).toBe(110000);
  });
  it("each week stands alone: 46 h + 40 h → 2 h overtime (not averaged)", () => {
    const wk2 = ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20"];
    const r = pay([...week1.slice(0, 5).map((d) => e(d, 9.2)), ...wk2.map((d) => e(d, 8))]);
    expect(r.weeks).toEqual([
      { weekStart: "2026-11-08", minutes: 2760, overtimeMinutes: 120 },
      { weekStart: "2026-11-15", minutes: 2400, overtimeMinutes: 0 },
    ]);
    expect(r.overtimeMinutes).toBe(120);
  });
  it("breaks are unpaid and don't count toward overtime", () => {
    const r = pay(week1.map((d) => e(d, 8, { breakMinutes: 30 })));
    expect(r).toMatchObject({ workedMinutes: 2700, overtimeMinutes: 60 });
  });
  it("paid travel counts toward the 44 hours and is shown separately", () => {
    const r = pay(week1.slice(0, 5).map((d) => e(d, 8, { travelMinutes: 60 })));
    expect(r).toMatchObject({ workedMinutes: 2700, travelMinutes: 300, overtimeMinutes: 60 });
    expect(line(r, "TRAVEL")).toMatchObject({ minutes: 300 }); // overtime is taken from on-site hours; the total is the same either way
    expect(line(r, "REG")).toMatchObject({ minutes: 2340 });
    expect(r.grossCents).toBe(minutesPay(2200, 2640) + minutesPay(3300, 60));
    const unpaid = pay(
      week1.slice(0, 5).map((d) => e(d, 8, { travelMinutes: 60 })),
      { rule: { ...hourly, paidTravel: false } },
    );
    expect(unpaid).toMatchObject({ travelMinutes: 0, overtimeMinutes: 0, grossCents: 88000 });
  });
  it("contractors get no overtime or holiday pay", () => {
    const r = pay(
      week1.map((d) => e(d, 8)),
      {
        employmentType: "CONTRACTOR",
        holidays: [{ ymd: "2026-11-11", name: "Test holiday", baseCents: 200000 }],
      },
    );
    expect(r.overtimeMinutes).toBe(0);
    expect(r.lines.map((l) => l.code)).toEqual(["REG"]);
    expect(r.grossCents).toBe(48 * 2200);
  });
});

describe("public holidays", () => {
  const xmas = { ymd: "2026-12-25", name: "Christmas Day", baseCents: 360000 };
  it("holiday pay = 4-week wage base ÷ 20, even when not worked", () => {
    expect(holidayPay(360000)).toBe(18000);
    const r = pay([e("2026-12-22", 8)], { holidays: [xmas] });
    expect(line(r, "STAT")).toMatchObject({
      amountCents: 18000,
      label: "Public holiday pay — Christmas Day",
    });
  });
  it("hours worked on the holiday get a 1.5× premium and don't count toward overtime", () => {
    const days = [
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
      "2026-12-26",
    ];
    const r = pay(
      days.map((d) => e(d, 8)),
      { holidays: [xmas] },
    );
    expect(r).toMatchObject({
      holidayWorkedMinutes: 480,
      overtimeMinutes: 0,
      regularMinutes: 2400,
    });
    expect(line(r, "STAT_PREMIUM")).toMatchObject({
      minutes: 480,
      rateCents: 3300,
      amountCents: 26400,
    });
    expect(r.grossCents).toBe(88000 + 26400 + 18000);
  });
});

describe("per-job and percentage pay", () => {
  it("per job: once per job even with several entries", () => {
    const rule: PayRuleInput = {
      ...hourly,
      type: "PER_JOB",
      perJobCents: 6500,
      hourlyRateCents: null,
    };
    const r = pay(
      [
        e("2026-11-09", 3, { jobId: "a" }),
        e("2026-11-09", 1, { jobId: "a" }),
        e("2026-11-10", 3, { jobId: "b" }),
      ],
      { rule },
    );
    expect(line(r, "PER_JOB")).toMatchObject({ amountCents: 13000 });
  });
  it("percent of job value split across the crew", () => {
    const rule: PayRuleInput = {
      ...hourly,
      type: "PERCENT_OF_JOB",
      percentBps: 4500,
      hourlyRateCents: null,
    };
    const r = pay([e("2026-11-09", 3, { jobId: "a", jobPreTaxCents: 20000, teamSize: 2 })], {
      rule,
      employmentType: "CONTRACTOR",
    });
    expect(line(r, "PERCENT")).toMatchObject({ amountCents: 4500 });
  });
  it("piece-rate employees still get the ESA overtime premium (½ × effective rate)", () => {
    const rule: PayRuleInput = {
      ...hourly,
      type: "PER_JOB",
      perJobCents: 12000,
      hourlyRateCents: null,
    };
    const r = pay(
      week1.map((d, i) => e(d, 8, { jobId: `j${i}` })),
      { rule },
    );
    // 6 jobs × $120 = $720 for 48 h → $15/h effective; premium $7.50 × 4 h = $30
    expect(line(r, "OT_PREMIUM")).toMatchObject({
      minutes: 240,
      rateCents: 750,
      amountCents: 3000,
    });
    expect(r.grossCents).toBe(72000 + 3000);
  });
});

describe("mileage, tips, bonuses, deductions", () => {
  it("mileage and reimbursements are non-taxable; tips pass through; deductions subtract", () => {
    const r = pay([e("2026-11-09", 8, { mileageKm: 24, tipsCents: 1500 })], {
      adjustments: [
        { kind: "BONUS", amountCents: 5000, note: "5-star week" },
        { kind: "REIMBURSEMENT", amountCents: 1299, note: "Supplies" },
        { kind: "DEDUCTION", amountCents: 2000, note: "Uniform" },
      ],
    });
    expect(line(r, "MILEAGE")).toMatchObject({ amountCents: 1320, taxable: false });
    expect(line(r, "TIPS")).toMatchObject({ amountCents: 1500, taxable: true });
    expect(r.grossCents).toBe(17600 + 5000 + 1500);
    expect(r.nonTaxableCents).toBe(1320 + 1299);
    expect(r.deductionsCents).toBe(2000);
    expect(r.totalCents).toBe(24100 + 2619 - 2000);
  });
});
