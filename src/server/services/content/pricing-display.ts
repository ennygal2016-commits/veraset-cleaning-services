/**
 * "Starts at" prices and frequency discounts for the public site, read from the versioned
 * pricing rules (pure functions here; DB access lives in content/services.ts).
 */
export type RuleRow = {
  key: string;
  type: string;
  amountType: string;
  amount: number;
  conditions: Record<string, unknown>;
};

/**
 * Lowest pre-tax price for a service: smallest size band, 1 bedroom, 1 bathroom, no add-ons,
 * one-time, never below the minimum job price. Null when the service isn't size-band priced.
 */
export function startingPriceCents(serviceSlug: string, rules: RuleRow[]): number | null {
  const byKey = new Map(rules.map((r) => [r.key, r]));
  const bases = rules
    .filter((r) => r.key.startsWith(`${serviceSlug}.base.`) && r.amountType === "FIXED_CENTS")
    .map((r) => r.amount);
  if (!bases.length) return null;
  const perBed = byKey.get(`${serviceSlug}.per_bedroom`)?.amount ?? 0;
  const perBath = byKey.get(`${serviceSlug}.per_bathroom`)?.amount ?? 0;
  const minimum = byKey.get("minimum.price")?.amount ?? 0;
  return Math.max(Math.min(...bases) + perBed + perBath, minimum);
}

/** Frequency discounts in basis points, e.g. { WEEKLY: 1500, BIWEEKLY: 1000 }. */
export function frequencyDiscounts(rules: RuleRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rules) {
    const freq = r.conditions.frequency;
    if (
      r.type === "FREQUENCY_DISCOUNT" &&
      r.amountType === "PERCENT_BPS" &&
      typeof freq === "string"
    )
      out[freq] = r.amount;
  }
  return out;
}

const cad = new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: "CAD",
  maximumFractionDigits: 0,
});
export const formatDollars = (cents: number) => cad.format(Math.round(cents / 100));
export const formatPercent = (bps: number) => `${Math.round(bps / 100)}%`;
