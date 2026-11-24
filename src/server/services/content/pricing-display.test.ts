import { describe, expect, it } from "vitest";

import {
  formatDollars,
  formatPercent,
  frequencyDiscounts,
  startingPriceCents,
  type RuleRow,
} from "./pricing-display";

const rule = (
  key: string,
  amount: number,
  type = "BASE_PRICE",
  amountType = "FIXED_CENTS",
  conditions = {},
): RuleRow => ({ key, type, amountType, amount, conditions });

const rules: RuleRow[] = [
  rule("deep-cleaning.base.under_1000", 18900),
  rule("deep-cleaning.base.sqft_1000_1499", 21900),
  rule("deep-cleaning.per_bedroom", 3000, "PER_BEDROOM"),
  rule("deep-cleaning.per_bathroom", 3500, "PER_BATHROOM"),
  rule("deep-cleaning.minutes.under_1000", 330, "LABOUR_MINUTES", "MINUTES"),
  rule("airbnb-turnover-cleaning.base.under_1000", 6000),
  rule("minimum.price", 12000, "MINIMUM_PRICE"),
  rule("discount.weekly", 1500, "FREQUENCY_DISCOUNT", "PERCENT_BPS", { frequency: "WEEKLY" }),
  rule("discount.biweekly", 1000, "FREQUENCY_DISCOUNT", "PERCENT_BPS", { frequency: "BIWEEKLY" }),
];

describe("startingPriceCents", () => {
  it("is the smallest band + 1 bed + 1 bath (labour-minute rules ignored)", () => {
    expect(startingPriceCents("deep-cleaning", rules)).toBe(18900 + 3000 + 3500);
  });
  it("never goes below the minimum job price", () => {
    expect(startingPriceCents("airbnb-turnover-cleaning", rules)).toBe(12000);
  });
  it("is null for services without size-band prices (custom quotes)", () => {
    expect(startingPriceCents("office-cleaning", rules)).toBeNull();
  });
});

describe("frequencyDiscounts", () => {
  it("collects percent discounts by frequency", () => {
    expect(frequencyDiscounts(rules)).toEqual({ WEEKLY: 1500, BIWEEKLY: 1000 });
  });
});

describe("formatting", () => {
  it("formats whole dollars and percentages", () => {
    expect(formatDollars(25400)).toBe("$254");
    expect(formatPercent(1000)).toBe("10%");
  });
});
