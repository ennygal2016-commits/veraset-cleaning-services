import { describe, expect, it } from "vitest";

import {
  applyMovement,
  estimateCostCents,
  heldFor,
  isLow,
  keyOverdue,
  keyTag,
  poNumber,
  poStatusAfterReceive,
  poTotal,
  reorderSuggestion,
  toMilli,
} from "./inventory";

describe("stock movements", () => {
  it("never lets stock go below zero", () => {
    expect(applyMovement(5, -3)).toEqual({ ok: true, quantity: 2 });
    expect(applyMovement(5, -6)).toEqual({ ok: false, error: "Only 5 on hand there." });
    expect(applyMovement(0, 4)).toEqual({ ok: true, quantity: 4 });
    expect(applyMovement(3, 0)).toMatchObject({ ok: false });
    expect(applyMovement(3, 1.5)).toMatchObject({ ok: false });
  });
  it("flags low stock at or below the reorder point and suggests a quantity", () => {
    expect(isLow(6, 6)).toBe(true);
    expect(isLow(7, 6)).toBe(false);
    expect(isLow(0, 0)).toBe(false); // no reorder point = never low
    expect(reorderSuggestion(2, 6, 12)).toBe(12);
    expect(reorderSuggestion(0, 20, 5)).toBe(21);
    expect(reorderSuggestion(9, 6, 12)).toBe(0);
  });
});

describe("purchase orders", () => {
  it("totals lines and moves to partially received / received", () => {
    expect(
      poTotal([
        { quantity: 12, unitCostCents: 650 },
        { quantity: 2, unitCostCents: 2400 },
      ]),
    ).toBe(12600);
    expect(poStatusAfterReceive([{ quantity: 12, receivedQuantity: 0 }])).toBe("SENT");
    expect(
      poStatusAfterReceive([
        { quantity: 12, receivedQuantity: 6 },
        { quantity: 2, receivedQuantity: 2 },
      ]),
    ).toBe("PARTIALLY_RECEIVED");
    expect(
      poStatusAfterReceive([
        { quantity: 12, receivedQuantity: 12 },
        { quantity: 2, receivedQuantity: 3 },
      ]),
    ).toBe("RECEIVED");
    expect(poNumber(7)).toBe("PO-0007");
    expect(keyTag(42)).toBe("K-0042");
  });
});

describe("keys", () => {
  const now = new Date("2026-11-16T15:00:00Z");
  it("is overdue after 24 h out", () => {
    expect(keyOverdue(new Date("2026-11-15T14:59:00Z"), now)).toBe(true);
    expect(keyOverdue(new Date("2026-11-15T15:30:00Z"), now)).toBe(false);
    expect(keyOverdue(null, now)).toBe(false);
  });
  it("describes how long it has been out", () => {
    expect(heldFor(new Date("2026-11-15T12:00:00Z"), now)).toBe("27 h");
    expect(heldFor(new Date("2026-11-13T11:00:00Z"), now)).toBe("3 d 4 h");
  });
});

describe("cost per visit from estimates", () => {
  it("multiplies thousandths of a unit by the unit cost, half-up per line", () => {
    // a quarter of a $24 jug + 1.5 glass bottles at $6.50 + 2 gloves from a $14.50 box of 100 (0.02)
    expect(
      estimateCostCents([
        { milliUnits: 250, unitCostCents: 2400 },
        { milliUnits: 1500, unitCostCents: 650 },
        { milliUnits: 20, unitCostCents: 1450 },
      ]),
    ).toBe(600 + 975 + 29);
    expect(estimateCostCents([])).toBe(0);
    expect(toMilli("0.25")).toBe(250);
    expect(toMilli("1,5")).toBe(1500);
    expect(Number.isNaN(toMilli("-1"))).toBe(true);
  });
});
