/**
 * Pure pricing engine (no I/O). `pricing.ts` loads rules/promos from the DB and calls computeQuote.
 *
 * Order (CLAUDE.md "Domain rules"):
 *   base(service, size band) + per-bedroom + per-bathroom + add-ons  → service subtotal
 *   ↑ raised to MINIMUM_PRICE if below                               → subtotalCents
 *   + surcharges (dirtiness %, pets, weekend % | holiday %, same/next-day, zone)
 *   − frequency discount % (on subtotal + surcharges) − promo (on what's left)
 *   + HST on the discounted amount                                   → totalCents
 * All money is integer cents; percentages are basis points rounded half-up (`pct`).
 */
import type {
  AmountType,
  Frequency,
  PricingRuleType,
  PropertyType,
  SizeBand,
} from "@prisma/client";

import { pct } from "@/lib/money";

import { applyPromo, type PromoContext, type PromoResult } from "./pricing-promo";
import { addDaysYmd, torontoDayOfWeek, torontoYmd } from "./pricing-time";

export type RuleVersion = {
  id: string;
  version: number;
  amountType: AmountType;
  amount: number;
  conditions: Record<string, unknown>;
  validFrom: Date;
  validTo: Date | null;
};
export type Rule = {
  id: string;
  key: string;
  name: string;
  type: PricingRuleType;
  serviceId: string | null;
  priority: number;
  active: boolean;
  versions: RuleVersion[];
};

export type EngineInput = {
  service: { id: string; slug: string; name: string; taxable: boolean; defaultTeamSize: number };
  propertyType: PropertyType;
  sizeBand: SizeBand;
  bedrooms: number;
  bathrooms: number;
  addOns: { id: string; slug: string; name: string; priceCents: number; extraMinutes: number }[];
  dirtiness: 1 | 2 | 3;
  hasPets: boolean;
  frequency: Exclude<Frequency, "CUSTOM">;
  /** Arrival window start (UTC). Without it no date-based surcharges apply (wizard step 1–2). */
  windowStart?: Date | null;
  zone?: { code: string; name: string; surchargeCents: number } | null;
  promo?: PromoContext | null;
};

export type PricingContext = {
  rules: Rule[];
  now: Date;
  taxRateBps: number;
  /** Toronto calendar days (yyyy-MM-dd) that are statutory holidays / closures. */
  holidays: ReadonlySet<string>;
};

export type LineKind = "base" | "rooms" | "addon" | "minimum" | "surcharge" | "discount" | "promo";
export type QuoteLine = {
  kind: LineKind;
  key: string;
  label: string;
  /** Signed: discounts and promos are negative. */
  amountCents: number;
  ruleVersionId?: string;
};

export type Quote = {
  lines: QuoteLine[];
  subtotalCents: number;
  surchargeCents: number;
  /** Frequency discount + promo, positive. */
  discountCents: number;
  taxCents: number;
  totalCents: number;
  /** Recurring plans: the price of later visits (no promo, no same/next-day surcharge). */
  recurringTotalCents: number | null;
  taxRateBps: number;
  labourMinutes: number;
  /** On-site (wall-clock) minutes for the team, rounded up to 15. */
  durationMinutes: number;
  teamSize: number;
  promo: PromoResult | null;
  snapshot: Record<string, unknown>;
};

export class QuoteError extends Error {
  constructor(
    public code: "no_base_price" | "no_labour_rule",
    message: string,
  ) {
    super(message);
    this.name = "QuoteError";
  }
}

export { pct };

type Facts = Record<string, unknown>;

/** Highest-precedence matching version: service-specific before global, then priority, then key. */
export function pickRule(
  rules: Rule[],
  type: PricingRuleType,
  serviceId: string,
  facts: Facts,
  at: Date,
): { rule: Rule; version: RuleVersion } | null {
  const candidates = rules
    .filter(
      (r) => r.active && r.type === type && (r.serviceId === null || r.serviceId === serviceId),
    )
    .map((rule) => ({ rule, version: versionAt(rule, at) }))
    .filter(
      (c): c is { rule: Rule; version: RuleVersion } =>
        !!c.version && matches(c.version.conditions, facts),
    )
    .sort(
      (a, b) =>
        Number(a.rule.serviceId === null) - Number(b.rule.serviceId === null) ||
        a.rule.priority - b.rule.priority ||
        a.rule.key.localeCompare(b.rule.key),
    );
  return candidates[0] ?? null;
}

/** The version in force at `at` (validFrom ≤ at < validTo); latest version wins an overlap. */
export function versionAt(rule: Rule, at: Date): RuleVersion | null {
  const t = at.getTime();
  return (
    rule.versions
      .filter((v) => v.validFrom.getTime() <= t && (!v.validTo || t < v.validTo.getTime()))
      .sort((a, b) => b.version - a.version)[0] ?? null
  );
}

/** Every condition key must equal the fact. `per` must match exactly (absent = base rule). */
function matches(conditions: Record<string, unknown>, facts: Facts): boolean {
  if ((conditions.per ?? null) !== (facts.per ?? null)) return false;
  return Object.entries(conditions).every(([k, v]) => k === "per" || facts[k] === v);
}

function amountOf(v: RuleVersion, baseCents: number): number {
  return v.amountType === "PERCENT_BPS" ? pct(baseCents, v.amount) : v.amount;
}

export function computeQuote(input: EngineInput, ctx: PricingContext): Quote {
  const full = calculate(input, ctx, { promo: true, leadSurcharges: true });
  const recurring =
    input.frequency === "ONE_TIME"
      ? null
      : calculate(input, ctx, { promo: false, leadSurcharges: false });
  return { ...full, recurringTotalCents: recurring ? recurring.totalCents : null };
}

function calculate(
  input: EngineInput,
  ctx: PricingContext,
  opts: { promo: boolean; leadSurcharges: boolean },
): Omit<Quote, "recurringTotalCents"> {
  const at = input.windowStart ?? ctx.now;
  const sid = input.service.id;
  const facts: Facts = {
    sizeBand: input.sizeBand,
    propertyType: input.propertyType,
    frequency: input.frequency,
    dirtiness: input.dirtiness,
    zoneCode: input.zone?.code,
  };
  const pick = (type: PricingRuleType, extra: Facts = {}) =>
    pickRule(ctx.rules, type, sid, { ...facts, ...extra }, at);
  const used: string[] = [];
  const lines: QuoteLine[] = [];
  const push = (line: QuoteLine) => {
    if (line.amountCents === 0) return;
    lines.push(line);
    if (line.ruleVersionId) used.push(line.ruleVersionId);
  };

  // ── Service subtotal ──
  const base = pick("BASE_PRICE");
  if (!base)
    throw new QuoteError(
      "no_base_price",
      `No base price for ${input.service.slug} / ${input.sizeBand}`,
    );
  push({
    kind: "base",
    key: base.rule.key,
    label: "Base clean",
    amountCents: base.version.amount,
    ruleVersionId: base.version.id,
  });
  const bed = pick("PER_BEDROOM");
  if (bed && input.bedrooms > 0)
    push({
      kind: "rooms",
      key: bed.rule.key,
      label: `Bedrooms × ${input.bedrooms}`,
      amountCents: bed.version.amount * input.bedrooms,
      ruleVersionId: bed.version.id,
    });
  const bath = pick("PER_BATHROOM");
  if (bath && input.bathrooms > 0)
    push({
      kind: "rooms",
      key: bath.rule.key,
      label: `Bathrooms × ${input.bathrooms}`,
      amountCents: bath.version.amount * input.bathrooms,
      ruleVersionId: bath.version.id,
    });
  for (const a of input.addOns)
    push({ kind: "addon", key: `addon.${a.slug}`, label: a.name, amountCents: a.priceCents });

  let subtotal = sum(lines);
  const minimum = pick("MINIMUM_PRICE");
  if (minimum && subtotal < minimum.version.amount) {
    push({
      kind: "minimum",
      key: minimum.rule.key,
      label: "Minimum visit price",
      amountCents: minimum.version.amount - subtotal,
      ruleVersionId: minimum.version.id,
    });
    subtotal = minimum.version.amount;
  }

  // ── Surcharges ──
  const surcharge = (type: PricingRuleType, label: string, extra: Facts = {}) => {
    const r = pick(type, extra);
    if (r)
      push({
        kind: "surcharge",
        key: r.rule.key,
        label,
        amountCents: amountOf(r.version, subtotal),
        ruleVersionId: r.version.id,
      });
  };
  if (input.dirtiness > 1)
    surcharge("DIRTINESS_SURCHARGE", input.dirtiness === 3 ? "Extra-dirty home" : "Heavier clean");
  if (input.hasPets) surcharge("PET_SURCHARGE", "Pets in home");
  if (input.windowStart) {
    const day = torontoYmd(input.windowStart);
    // A holiday surcharge replaces (doesn't stack with) the weekend one.
    if (ctx.holidays.has(day)) surcharge("HOLIDAY_SURCHARGE", "Statutory holiday");
    else if ([0, 6].includes(torontoDayOfWeek(input.windowStart)))
      surcharge("WEEKEND_SURCHARGE", "Weekend");
    if (opts.leadSurcharges) {
      const today = torontoYmd(ctx.now);
      if (day === today) surcharge("SAME_DAY_SURCHARGE", "Same-day booking");
      else if (day === addDaysYmd(today, 1)) surcharge("NEXT_DAY_SURCHARGE", "Next-day booking");
    }
  }
  if (input.zone) {
    const zoneRule = pick("ZONE_SURCHARGE");
    if (zoneRule) surcharge("ZONE_SURCHARGE", `Travel zone (${input.zone.name})`);
    else if (input.zone.surchargeCents > 0)
      push({
        kind: "surcharge",
        key: `zone.${input.zone.code}`,
        label: `Travel zone (${input.zone.name})`,
        amountCents: input.zone.surchargeCents,
      });
  }
  const surchargeCents = sum(lines.filter((l) => l.kind === "surcharge"));

  // ── Discounts ──
  let discounted = subtotal + surchargeCents;
  const freq = input.frequency === "ONE_TIME" ? null : pick("FREQUENCY_DISCOUNT");
  if (freq) {
    const off = Math.min(amountOf(freq.version, discounted), discounted);
    push({
      kind: "discount",
      key: freq.rule.key,
      label: `${FREQUENCY_LABEL[input.frequency]} discount`,
      amountCents: -off,
      ruleVersionId: freq.version.id,
    });
    discounted -= off;
  }
  let promo: PromoResult | null = null;
  if (opts.promo && input.promo) {
    promo = applyPromo(input.promo, {
      subtotalCents: subtotal,
      discountableCents: discounted,
      now: ctx.now,
    });
    if (promo.applied) {
      push({
        kind: "promo",
        key: `promo.${promo.code}`,
        label: `Promo ${promo.code}`,
        amountCents: -promo.discountCents,
      });
      discounted -= promo.discountCents;
    }
  }

  const taxCents = input.service.taxable ? pct(discounted, ctx.taxRateBps) : 0;
  const { labourMinutes, durationMinutes, teamSize } = timing(input, pick);
  const result = {
    lines,
    subtotalCents: subtotal,
    surchargeCents,
    discountCents: subtotal + surchargeCents - discounted,
    taxCents,
    totalCents: discounted + taxCents,
    taxRateBps: ctx.taxRateBps,
    labourMinutes,
    durationMinutes,
    teamSize,
    promo,
  };
  return {
    ...result,
    snapshot: {
      engine: "v1",
      pricedAt: ctx.now.toISOString(),
      effectiveAt: at.toISOString(),
      ruleVersionIds: used,
      ...result,
    },
  };
}

function timing(
  input: EngineInput,
  pick: (type: PricingRuleType, extra?: Facts) => { version: RuleVersion } | null,
) {
  const base = pick("LABOUR_MINUTES");
  if (!base)
    throw new QuoteError(
      "no_labour_rule",
      `No labour minutes for ${input.service.slug} / ${input.sizeBand}`,
    );
  let labour =
    base.version.amount +
    (pick("LABOUR_MINUTES", { per: "bedroom" })?.version.amount ?? 0) * input.bedrooms +
    (pick("LABOUR_MINUTES", { per: "bathroom" })?.version.amount ?? 0) * input.bathrooms +
    input.addOns.reduce((s, a) => s + a.extraMinutes, 0);
  // Dirtier homes take proportionally longer: reuse the dirtiness surcharge percentage.
  const dirt = input.dirtiness > 1 ? pick("DIRTINESS_SURCHARGE") : null;
  if (dirt?.version.amountType === "PERCENT_BPS")
    labour += Math.ceil((labour * dirt.version.amount) / 10000);

  const minMinutes = pick("MINIMUM_MINUTES")?.version.amount ?? 0;
  const maxTeam = Math.max(1, input.service.defaultTeamSize);
  // Don't send a team so large that each cleaner is on site less than the minimum visit.
  const teamSize =
    minMinutes > 0 ? Math.min(maxTeam, Math.max(1, Math.floor(labour / minMinutes))) : maxTeam;
  const onSite = Math.max(Math.ceil(labour / teamSize), minMinutes);
  return { labourMinutes: labour, teamSize, durationMinutes: Math.ceil(onSite / 15) * 15 };
}

const sum = (lines: QuoteLine[]) => lines.reduce((s, l) => s + l.amountCents, 0);

export const FREQUENCY_LABEL: Record<Exclude<Frequency, "CUSTOM">, string> = {
  ONE_TIME: "One-time",
  WEEKLY: "Weekly",
  BIWEEKLY: "Bi-weekly",
  EVERY_4_WEEKS: "Every 4 weeks",
  MONTHLY: "Monthly",
};
