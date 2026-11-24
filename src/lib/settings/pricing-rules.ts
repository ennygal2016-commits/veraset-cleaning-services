/**
 * Pricing-rule versioning rules (pure, tested). A price change never edits a version: it adds
 * version n+1 with an effective date and closes the version it replaces (validTo = new validFrom).
 * The engine (pricing-engine.ts versionAt) picks the version in force on the service date.
 */
import type { AmountType, PricingRuleType } from "@prisma/client";

export type VersionLike = {
  id: string;
  version: number;
  amount: number;
  amountType: AmountType;
  validFrom: Date;
  validTo: Date | null;
};

export const RULE_GROUPS: { key: string; label: string; types: PricingRuleType[] }[] = [
  { key: "base", label: "Base prices by size band", types: ["BASE_PRICE"] },
  { key: "rooms", label: "Per room", types: ["PER_BEDROOM", "PER_BATHROOM"] },
  { key: "discounts", label: "Frequency discounts", types: ["FREQUENCY_DISCOUNT"] },
  {
    key: "surcharges",
    label: "Surcharges",
    types: [
      "DIRTINESS_SURCHARGE",
      "PET_SURCHARGE",
      "WEEKEND_SURCHARGE",
      "HOLIDAY_SURCHARGE",
      "SAME_DAY_SURCHARGE",
      "NEXT_DAY_SURCHARGE",
      "ZONE_SURCHARGE",
    ],
  },
  { key: "minimums", label: "Minimums", types: ["MINIMUM_PRICE", "MINIMUM_MINUTES"] },
  { key: "labour", label: "Labour time estimates", types: ["LABOUR_MINUTES"] },
];

export const RULE_TYPE_LABEL: Record<PricingRuleType, string> = {
  BASE_PRICE: "Base price",
  PER_BEDROOM: "Per bedroom",
  PER_BATHROOM: "Per bathroom",
  DIRTINESS_SURCHARGE: "Dirtiness surcharge",
  PET_SURCHARGE: "Pet surcharge",
  WEEKEND_SURCHARGE: "Weekend surcharge",
  HOLIDAY_SURCHARGE: "Holiday surcharge",
  SAME_DAY_SURCHARGE: "Same-day surcharge",
  NEXT_DAY_SURCHARGE: "Next-day surcharge",
  ZONE_SURCHARGE: "Zone surcharge",
  FREQUENCY_DISCOUNT: "Frequency discount",
  MINIMUM_PRICE: "Minimum price",
  MINIMUM_MINUTES: "Minimum time",
  LABOUR_MINUTES: "Labour minutes",
};

/** Which amount types a rule type may use (the engine ignores anything else). */
export const AMOUNT_TYPES_FOR: Record<PricingRuleType, AmountType[]> = {
  BASE_PRICE: ["FIXED_CENTS"],
  PER_BEDROOM: ["FIXED_CENTS"],
  PER_BATHROOM: ["FIXED_CENTS"],
  DIRTINESS_SURCHARGE: ["PERCENT_BPS", "FIXED_CENTS"],
  PET_SURCHARGE: ["FIXED_CENTS", "PERCENT_BPS"],
  WEEKEND_SURCHARGE: ["PERCENT_BPS", "FIXED_CENTS"],
  HOLIDAY_SURCHARGE: ["PERCENT_BPS", "FIXED_CENTS"],
  SAME_DAY_SURCHARGE: ["FIXED_CENTS", "PERCENT_BPS"],
  NEXT_DAY_SURCHARGE: ["FIXED_CENTS", "PERCENT_BPS"],
  ZONE_SURCHARGE: ["FIXED_CENTS"],
  FREQUENCY_DISCOUNT: ["PERCENT_BPS"],
  MINIMUM_PRICE: ["FIXED_CENTS"],
  MINIMUM_MINUTES: ["MINUTES"],
  LABOUR_MINUTES: ["MINUTES"],
};

export function formatAmount(amountType: AmountType, amount: number): string {
  if (amountType === "PERCENT_BPS") return `${(amount / 100).toFixed(amount % 100 ? 2 : 0)}%`;
  if (amountType === "MINUTES") return `${amount} min`;
  return `$${(amount / 100).toFixed(2)}`;
}

/** Form text → stored integer: "10" or "10%" → 1000 bps, "$45" → 4500 cents, "90" → 90 minutes. */
export function parseAmount(amountType: AmountType, raw: string): number | null {
  const s = raw.trim().replace(/[$,%\s]|min/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  if (amountType === "MINUTES") return /^\d+$/.test(s) ? Number(s) : null;
  const n = Math.round(Number(s) * 100);
  if (amountType === "PERCENT_BPS" && n > 10_000) return null;
  return n <= 100_000_000 ? n : null;
}

/** Version in force at `at` — same rule as the engine. */
export function currentVersion<V extends VersionLike>(versions: V[], at: Date): V | null {
  const t = at.getTime();
  return (
    versions
      .filter((v) => v.validFrom.getTime() <= t && (!v.validTo || t < v.validTo.getTime()))
      .sort((a, b) => b.version - a.version)[0] ?? null
  );
}

/** Versions that start after `at` (scheduled changes). */
export const scheduledVersions = <V extends VersionLike>(versions: V[], at: Date) =>
  versions
    .filter((v) => v.validFrom.getTime() > at.getTime())
    .sort((a, b) => a.validFrom.getTime() - b.validFrom.getTime());

export type VersionPlan =
  | { ok: true; version: number; validFrom: Date; close: { id: string; validTo: Date }[] }
  | { ok: false; error: string };

/**
 * Plan version n+1 effective `validFrom` (defaults to now). It must not start before the latest
 * version (cancel a scheduled change first) and must change the amount; every version still open
 * at that moment is closed there, so exactly one version is in force at any instant.
 */
export function planVersion(
  versions: VersionLike[],
  input: { amount: number; amountType: AmountType; validFrom?: Date | null },
  now: Date,
): VersionPlan {
  const validFrom =
    input.validFrom && input.validFrom.getTime() > now.getTime() ? input.validFrom : now;
  const latest = [...versions].sort((a, b) => b.version - a.version)[0];
  if (latest && validFrom.getTime() < latest.validFrom.getTime())
    return {
      ok: false,
      error: `A change is already scheduled for ${latest.validFrom.toISOString().slice(0, 10)}. Cancel it first or pick a later date.`,
    };
  const inForce = currentVersion(versions, validFrom) ?? latest;
  if (inForce && inForce.amount === input.amount && inForce.amountType === input.amountType)
    return { ok: false, error: "That's the current amount — nothing to change." };
  const close = versions
    .filter(
      (v) =>
        v.validFrom.getTime() <= validFrom.getTime() &&
        (!v.validTo || v.validTo.getTime() > validFrom.getTime()),
    )
    .map((v) => ({ id: v.id, validTo: validFrom }));
  return { ok: true, version: (latest?.version ?? 0) + 1, validFrom, close };
}

/** Only a change that hasn't started yet can be cancelled; history is never deleted. */
export const canCancelVersion = (v: VersionLike, versions: VersionLike[], now: Date) =>
  v.validFrom.getTime() > now.getTime() && versions.length > 1;

/** The version a cancelled scheduled change had closed gets re-opened (validTo back to null). */
export function reopenAfterCancel(versions: VersionLike[], cancelled: VersionLike): string | null {
  const prev = versions
    .filter(
      (v) =>
        v.id !== cancelled.id && v.validTo && v.validTo.getTime() === cancelled.validFrom.getTime(),
    )
    .sort((a, b) => b.version - a.version)[0];
  return prev?.id ?? null;
}

/** "Bi-weekly", "Size: under 1,000 sq ft", "Dirtiness 3" — human text for a version's conditions. */
export function conditionLabel(conditions: Record<string, unknown>): string {
  const parts: string[] = [];
  const freq: Record<string, string> = {
    ONE_TIME: "One-time",
    WEEKLY: "Weekly",
    BIWEEKLY: "Bi-weekly",
    EVERY_4_WEEKS: "Every 4 weeks",
    MONTHLY: "Monthly",
  };
  const band: Record<string, string> = {
    UNDER_1000: "Under 1,000 sq ft",
    SQFT_1000_1499: "1,000–1,499 sq ft",
    SQFT_1500_1999: "1,500–1,999 sq ft",
    SQFT_2000_2999: "2,000–2,999 sq ft",
    SQFT_3000_PLUS: "3,000+ sq ft",
  };
  if (typeof conditions.frequency === "string")
    parts.push(freq[conditions.frequency] ?? conditions.frequency);
  if (typeof conditions.sizeBand === "string")
    parts.push(band[conditions.sizeBand] ?? conditions.sizeBand);
  if (conditions.dirtiness !== undefined) parts.push(`Dirtiness ${String(conditions.dirtiness)}`);
  if (conditions.per === "bedroom") parts.push("per bedroom");
  if (conditions.per === "bathroom") parts.push("per bathroom");
  return parts.join(" · ");
}

export const SIZE_BAND_LABEL: Record<string, string> = {
  UNDER_1000: "Under 1,000 sq ft",
  SQFT_1000_1499: "1,000–1,499",
  SQFT_1500_1999: "1,500–1,999",
  SQFT_2000_2999: "2,000–2,999",
  SQFT_3000_PLUS: "3,000+",
};
