import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ageBucket,
  ageingReport,
  dunningSchedule,
  dunningStep,
  lateFeeFor,
  parseDunning,
} from "./dunning";
import {
  balanceOf,
  coverable,
  invoiceNumber,
  invoiceStatus,
  invoiceTotals,
  previousMonth,
  splitInclusive,
} from "./invoice-math";

describe("invoiceTotals", () => {
  it("sums lines and charges 13% HST on the discounted taxable amount", () => {
    const t = invoiceTotals(
      [
        { quantity: 1, unitPriceCents: 18000 },
        { quantity: 2, unitPriceCents: 2500 },
      ],
      2300,
      1300,
    );
    expect(t).toEqual({
      subtotalCents: 23000,
      discountCents: 2300,
      taxCents: 2691,
      totalCents: 23391,
    });
  });
  it("rounds HST half-up in integer cents", () => {
    expect(invoiceTotals([{ quantity: 1, unitPriceCents: 1050 }], 0, 1300).taxCents).toBe(137); // 136.5 → 137
  });
  it("caps the discount at the subtotal (never a negative invoice)", () => {
    expect(invoiceTotals([{ quantity: 1, unitPriceCents: 5000 }], 9000, 1300)).toEqual({
      subtotalCents: 5000,
      discountCents: 5000,
      taxCents: 0,
      totalCents: 0,
    });
  });
  it("shares the discount between taxable and exempt lines", () => {
    const t = invoiceTotals(
      [
        { quantity: 1, unitPriceCents: 10000 },
        { quantity: 1, unitPriceCents: 10000, taxable: false },
      ],
      2000,
      1300,
    );
    expect(t.taxCents).toBe(1170); // (10000 − 1000) × 13%
    expect(t.totalCents).toBe(19170);
  });
});

describe("partial payments, credits and refunds → status and balance", () => {
  const base = { totalCents: 11300, grossPaidCents: 0, refundedCents: 0, creditedCents: 0 };
  it("open: sent before the due date, overdue after it", () => {
    expect(invoiceStatus("SENT", base, "2026-11-20", "2026-11-15")).toBe("SENT");
    expect(invoiceStatus("SENT", base, "2026-11-10", "2026-11-15")).toBe("OVERDUE");
  });
  it("partial payments add up to paid", () => {
    expect(
      invoiceStatus("SENT", { ...base, grossPaidCents: 5000 }, "2026-11-20", "2026-11-15"),
    ).toBe("PARTIAL");
    expect(
      invoiceStatus("PARTIAL", { ...base, grossPaidCents: 11300 }, "2026-11-20", "2026-11-15"),
    ).toBe("PAID");
    expect(balanceOf({ totalCents: 11300, amountPaidCents: 5000 })).toBe(6300);
  });
  it("credit notes settle the balance like cash", () => {
    expect(
      invoiceStatus(
        "SENT",
        { ...base, grossPaidCents: 8800, creditedCents: 2500 },
        "2026-11-20",
        "2026-11-15",
      ),
    ).toBe("PAID");
    expect(balanceOf({ totalCents: 11300, amountPaidCents: 8800, creditedCents: 2500 })).toBe(0);
  });
  it("a refund with a matching credit note keeps it paid; a full one marks it refunded", () => {
    expect(
      invoiceStatus(
        "PAID",
        { ...base, grossPaidCents: 11300, refundedCents: 2500, creditedCents: 2500 },
        "2026-11-20",
        "2026-11-25",
      ),
    ).toBe("PAID");
    expect(
      invoiceStatus(
        "PAID",
        { ...base, grossPaidCents: 11300, refundedCents: 11300, creditedCents: 11300 },
        "2026-11-20",
        "2026-11-25",
      ),
    ).toBe("REFUNDED");
  });
  it("a refund without a credit note re-opens the balance", () => {
    expect(
      invoiceStatus(
        "PAID",
        { ...base, grossPaidCents: 11300, refundedCents: 11300 },
        "2026-11-20",
        "2026-11-25",
      ),
    ).toBe("OVERDUE");
  });
  it("void and draft are sticky", () => {
    expect(
      invoiceStatus("VOID", { ...base, grossPaidCents: 11300 }, "2026-11-20", "2026-11-15"),
    ).toBe("VOID");
    expect(invoiceStatus("DRAFT", base, "2026-11-01", "2026-11-15")).toBe("DRAFT");
  });
  it("account credit covers at most the balance", () => {
    expect(coverable(6300, 10000)).toBe(6300);
    expect(coverable(6300, 2500)).toBe(2500);
    expect(coverable(6300, -5)).toBe(0);
  });
  it("splits a tax-inclusive refund into pre-tax + HST", () => {
    expect(splitInclusive(2500, 1300)).toEqual({ amountCents: 2212, taxCents: 288 });
    expect(splitInclusive(11300, 1300)).toEqual({ amountCents: 10000, taxCents: 1300 });
  });
});

describe("numbers and periods", () => {
  it("formats sequential invoice numbers", () => {
    expect(invoiceNumber(1)).toBe("INV-0001");
    expect(invoiceNumber(12345)).toBe("INV-12345");
  });
  it("the monthly run closes the previous calendar month", () => {
    expect(previousMonth("2026-12-01")).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(previousMonth("2027-01-01")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
  });
});

describe("dunning schedule", () => {
  const s = parseDunning({
    reminderDays: [3, 7, 14],
    lateFeeBps: 200,
    lateFeeCents: 500,
    lateFeeAfterDays: 14,
  });
  const inv = (reminderCount: number, status = "OVERDUE", balanceCents = 10000) => ({
    status,
    dueYmd: "2026-11-01",
    reminderCount,
    balanceCents,
  });
  afterEach(() => vi.useRealTimers());

  it("plans reminders at 3, 7 and 14 days overdue", () => {
    expect(dunningSchedule("2026-11-01", s).map((r) => r.ymd)).toEqual([
      "2026-11-04",
      "2026-11-08",
      "2026-11-15",
    ]);
  });

  it("walks the schedule day by day (fake clock): one reminder per step, never twice", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-01T14:00:00Z"));
    let count = 0;
    const sentOn: string[] = [];
    for (let d = 0; d < 20; d++) {
      const today = new Date().toISOString().slice(0, 10);
      const step = dunningStep(inv(count), today, s);
      if (step) {
        count = step.step;
        sentOn.push(`${today}#${step.step}`);
      }
      vi.advanceTimersByTime(86_400_000);
    }
    expect(sentOn).toEqual(["2026-11-04#1", "2026-11-08#2", "2026-11-15#3"]);
  });

  it("skips missed steps instead of sending a burst", () => {
    expect(dunningStep(inv(0), "2026-11-09", s)).toMatchObject({ step: 2, day: 7, daysOverdue: 8 });
  });

  it("stops when paid, voided, or there is nothing left to collect", () => {
    expect(dunningStep(inv(0, "PAID"), "2026-11-09", s)).toBeNull();
    expect(dunningStep(inv(0, "VOID"), "2026-11-09", s)).toBeNull();
    expect(dunningStep(inv(0, "PARTIAL", 0), "2026-11-09", s)).toBeNull();
    expect(dunningStep(inv(0, "SENT"), "2026-11-02", s)).toBeNull();
  });

  it("charges the late fee once, with the configured reminder", () => {
    expect(lateFeeFor({ day: 7 }, 10000, false, s)).toBe(0);
    expect(lateFeeFor({ day: 14 }, 10000, false, s)).toBe(700); // $5 + 2%
    expect(lateFeeFor({ day: 14 }, 10000, true, s)).toBe(0);
    expect(lateFeeFor({ day: 14 }, 10000, false, parseDunning({ lateFeeBps: 0 }))).toBe(0);
  });
});

describe("AR ageing", () => {
  it("buckets by days past due", () => {
    expect(
      [
        "2026-11-15",
        "2026-11-14",
        "2026-10-16",
        "2026-10-15",
        "2026-09-15",
        "2026-08-17",
        "2026-08-16",
      ].map((d) => ageBucket(d, "2026-11-15")),
    ).toEqual(["current", "d1_30", "d1_30", "d31_60", "d61_90", "d61_90", "d90_plus"]);
  });
  it("totals per client and overall, ignoring settled invoices", () => {
    const r = ageingReport(
      [
        { clientId: "a", clientName: "Acme", dueYmd: "2026-11-20", balanceCents: 1000 },
        { clientId: "a", clientName: "Acme", dueYmd: "2026-09-01", balanceCents: 500 },
        { clientId: "b", clientName: "Bee", dueYmd: "2026-11-01", balanceCents: 2000 },
        { clientId: "b", clientName: "Bee", dueYmd: "2026-11-01", balanceCents: 0 },
      ],
      "2026-11-15",
    );
    expect(r.rows.map((x) => [x.clientName, x.total, x.current, x.d1_30, x.d61_90])).toEqual([
      ["Bee", 2000, 0, 2000, 0],
      ["Acme", 1500, 1000, 0, 500],
    ]);
    expect(r.totals).toMatchObject({
      invoices: 3,
      total: 3500,
      current: 1000,
      d1_30: 2000,
      d61_90: 500,
    });
  });
});
