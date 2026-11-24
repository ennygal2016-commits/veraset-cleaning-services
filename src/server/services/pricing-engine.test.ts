import { describe, expect, it } from "vitest";

import {
  computeQuote,
  pct,
  pickRule,
  QuoteError,
  type EngineInput,
  type PricingContext,
  type Quote,
  type Rule,
} from "./pricing-engine";

const SVC = {
  id: "svc-reg",
  slug: "regular-cleaning",
  name: "Regular clean",
  taxable: true,
  defaultTeamSize: 2,
};
const FROM = new Date("2026-01-01T05:00:00Z");
let n = 0;
const rule = (
  key: string,
  type: Rule["type"],
  amountType: "FIXED_CENTS" | "PERCENT_BPS" | "MINUTES",
  amount: number,
  conditions: Record<string, unknown> = {},
  extra: Partial<Rule> = {},
): Rule => ({
  id: `r${++n}`,
  key,
  name: key,
  type,
  serviceId: SVC.id,
  priority: 100,
  active: true,
  versions: [
    { id: `${key}@1`, version: 1, amountType, amount, conditions, validFrom: FROM, validTo: null },
  ],
  ...extra,
});
const global = (r: Rule): Rule => ({ ...r, serviceId: null });

const RULES: Rule[] = [
  rule("reg.base.u1000", "BASE_PRICE", "FIXED_CENTS", 12900, { sizeBand: "UNDER_1000" }),
  rule("reg.base.1000", "BASE_PRICE", "FIXED_CENTS", 15900, { sizeBand: "SQFT_1000_1499" }),
  rule("reg.bed", "PER_BEDROOM", "FIXED_CENTS", 2000),
  rule("reg.bath", "PER_BATHROOM", "FIXED_CENTS", 2500),
  rule("reg.min.u1000", "LABOUR_MINUTES", "MINUTES", 150, { sizeBand: "UNDER_1000" }),
  rule("reg.min.1000", "LABOUR_MINUTES", "MINUTES", 180, { sizeBand: "SQFT_1000_1499" }),
  rule("reg.min.bed", "LABOUR_MINUTES", "MINUTES", 30, { per: "bedroom" }),
  rule("reg.min.bath", "LABOUR_MINUTES", "MINUTES", 30, { per: "bathroom" }),
  global(
    rule("discount.weekly", "FREQUENCY_DISCOUNT", "PERCENT_BPS", 1500, { frequency: "WEEKLY" }),
  ),
  global(
    rule("discount.biweekly", "FREQUENCY_DISCOUNT", "PERCENT_BPS", 1000, { frequency: "BIWEEKLY" }),
  ),
  global(
    rule("discount.4w", "FREQUENCY_DISCOUNT", "PERCENT_BPS", 500, { frequency: "EVERY_4_WEEKS" }),
  ),
  global(rule("surcharge.pets", "PET_SURCHARGE", "FIXED_CENTS", 1500)),
  global(rule("surcharge.dirt.2", "DIRTINESS_SURCHARGE", "PERCENT_BPS", 1500, { dirtiness: 2 })),
  global(rule("surcharge.dirt.3", "DIRTINESS_SURCHARGE", "PERCENT_BPS", 3000, { dirtiness: 3 })),
  global(rule("surcharge.weekend", "WEEKEND_SURCHARGE", "PERCENT_BPS", 1000)),
  global(rule("surcharge.holiday", "HOLIDAY_SURCHARGE", "PERCENT_BPS", 2500)),
  global(rule("surcharge.same_day", "SAME_DAY_SURCHARGE", "FIXED_CENTS", 4000)),
  global(rule("surcharge.next_day", "NEXT_DAY_SURCHARGE", "FIXED_CENTS", 2000)),
  global(rule("minimum.price", "MINIMUM_PRICE", "FIXED_CENTS", 12000)),
  global(rule("minimum.minutes", "MINIMUM_MINUTES", "MINUTES", 120)),
];

// Tuesday 10 Nov 2026, 10:00 Toronto (EST, UTC−5)
const NOW = new Date("2026-11-10T15:00:00Z");
const ctx = (over: Partial<PricingContext> = {}): PricingContext => ({
  rules: RULES,
  now: NOW,
  taxRateBps: 1300,
  holidays: new Set(["2026-12-25", "2026-12-26"]),
  ...over,
});
const input = (over: Partial<EngineInput> = {}): EngineInput => ({
  service: SVC,
  propertyType: "CONDO",
  sizeBand: "UNDER_1000",
  bedrooms: 0,
  bathrooms: 0,
  addOns: [],
  dirtiness: 1,
  hasPets: false,
  frequency: "ONE_TIME",
  ...over,
});
const OVEN = {
  id: "a1",
  slug: "inside-oven",
  name: "Inside oven",
  priceCents: 3500,
  extraMinutes: 30,
};
const line = (q: Quote, key: string) => q.lines.find((l) => l.key === key)?.amountCents;

/** Every quote must satisfy the Job money identity. */
function consistent(q: Quote) {
  expect(q.totalCents).toBe(q.subtotalCents + q.surchargeCents - q.discountCents + q.taxCents);
  expect(q.lines.reduce((s, l) => s + l.amountCents, 0)).toBe(q.totalCents - q.taxCents);
  for (const v of [q.subtotalCents, q.surchargeCents, q.discountCents, q.taxCents, q.totalCents])
    expect(Number.isInteger(v)).toBe(true);
  return q;
}
const quote = (i: Partial<EngineInput> = {}, c: Partial<PricingContext> = {}) =>
  consistent(computeQuote(input(i), ctx(c)));

describe("pct (half-up integer rounding)", () => {
  it.each([
    [10000, 1300, 1300],
    [1, 5000, 1],
    [1, 4999, 0],
    [3, 5000, 2],
    [12345, 1300, 1605], // 1604.85 → 1605
    [20610, 1300, 2679], // 2679.3 → 2679
    [0, 1300, 0],
    [-500, 1300, 0],
    [1000, 0, 0],
  ])("pct(%i, %i) = %i", (a, b, out) => expect(pct(a, b)).toBe(out));
});

describe("each rule alone", () => {
  it("base price by size band, plus HST", () => {
    const q = quote();
    expect(q.subtotalCents).toBe(12900);
    expect(q.taxCents).toBe(1677);
    expect(q.totalCents).toBe(14577);
    expect(quote({ sizeBand: "SQFT_1000_1499" }).subtotalCents).toBe(15900);
  });
  it("per bedroom and per bathroom", () => {
    const q = quote({ bedrooms: 2, bathrooms: 1 });
    expect(line(q, "reg.bed")).toBe(4000);
    expect(line(q, "reg.bath")).toBe(2500);
    expect(q.subtotalCents).toBe(19400);
  });
  it("add-ons at their price", () => {
    const q = quote({ addOns: [OVEN] });
    expect(line(q, "addon.inside-oven")).toBe(3500);
    expect(q.subtotalCents).toBe(16400);
  });
  it("pets: fixed surcharge", () => expect(quote({ hasPets: true }).surchargeCents).toBe(1500));
  it("dirtiness levels are a percentage of the subtotal", () => {
    expect(quote({ dirtiness: 2 }).surchargeCents).toBe(pct(12900, 1500));
    expect(quote({ dirtiness: 3 }).surchargeCents).toBe(pct(12900, 3000));
    expect(quote({ dirtiness: 1 }).surchargeCents).toBe(0);
  });
  it("weekend: Saturday in Toronto", () => {
    const q = quote({ windowStart: new Date("2026-11-21T15:00:00Z") });
    expect(line(q, "surcharge.weekend")).toBe(1290);
  });
  it("holiday replaces weekend (Boxing Day 2026 is a Saturday)", () => {
    const fri = quote({ windowStart: new Date("2026-12-25T15:00:00Z") });
    expect(line(fri, "surcharge.holiday")).toBe(pct(12900, 2500));
    const sat = quote({ windowStart: new Date("2026-12-26T15:00:00Z") });
    expect(line(sat, "surcharge.holiday")).toBe(pct(12900, 2500));
    expect(line(sat, "surcharge.weekend")).toBeUndefined();
  });
  it("same-day and next-day by Toronto calendar day", () => {
    expect(
      line(quote({ windowStart: new Date("2026-11-10T19:00:00Z") }), "surcharge.same_day"),
    ).toBe(4000);
    expect(
      line(quote({ windowStart: new Date("2026-11-11T14:00:00Z") }), "surcharge.next_day"),
    ).toBe(2000);
    const later = quote({ windowStart: new Date("2026-11-12T14:00:00Z") });
    expect(later.surchargeCents).toBe(0);
    // 22:00 Toronto on the 10th is already the 11th in UTC — still "tomorrow" is the 11th Toronto.
    const late = quote(
      { windowStart: new Date("2026-11-11T14:00:00Z") },
      { now: new Date("2026-11-11T03:00:00Z") },
    );
    expect(line(late, "surcharge.next_day")).toBe(2000);
    expect(line(late, "surcharge.same_day")).toBeUndefined();
  });
  it("no date yet → no date-based surcharges", () => expect(quote().surchargeCents).toBe(0));
  it("zone surcharge from the zone, or a ZONE_SURCHARGE rule for that zone", () => {
    const zone = { code: "TOR-N", name: "Toronto North", surchargeCents: 1500 };
    expect(line(quote({ zone }), "zone.TOR-N")).toBe(1500);
    const withRule = [
      ...RULES,
      global(rule("zone.tor-n", "ZONE_SURCHARGE", "FIXED_CENTS", 2000, { zoneCode: "TOR-N" })),
    ];
    const q = quote({ zone }, { rules: withRule });
    expect(line(q, "zone.tor-n")).toBe(2000);
    expect(line(q, "zone.TOR-N")).toBeUndefined();
    expect(quote({ zone: { ...zone, surchargeCents: 0 } }).surchargeCents).toBe(0);
  });
  it.each([
    ["WEEKLY", 1500],
    ["BIWEEKLY", 1000],
    ["EVERY_4_WEEKS", 500],
    ["MONTHLY", 0],
  ] as const)("%s discount %i bps", (frequency, bps) => {
    const q = quote({ frequency });
    expect(q.discountCents).toBe(pct(12900, bps));
  });
  it("non-taxable service → no HST", () =>
    expect(quote({ service: { ...SVC, taxable: false } }).taxCents).toBe(0));
});

describe("combinations", () => {
  it("2 bed · 1 bath · oven · bi-weekly (the design's example shape)", () => {
    const q = quote({ bedrooms: 2, bathrooms: 1, addOns: [OVEN], frequency: "BIWEEKLY" });
    expect(q.subtotalCents).toBe(22900);
    expect(q.discountCents).toBe(2290);
    expect(q.taxCents).toBe(2679); // 13% of 20 610 = 2679.3
    expect(q.totalCents).toBe(23289);
    expect(q.recurringTotalCents).toBe(23289);
  });
  it("discount applies to subtotal + surcharges; HST to the discounted amount", () => {
    const q = quote({
      bedrooms: 1,
      hasPets: true,
      dirtiness: 2,
      frequency: "WEEKLY",
      windowStart: new Date("2026-11-21T15:00:00Z"),
    });
    const sub = 14900;
    const sur = 1500 + pct(sub, 1500) + pct(sub, 1000);
    expect(q.surchargeCents).toBe(sur);
    expect(q.discountCents).toBe(pct(sub + sur, 1500));
    expect(q.taxCents).toBe(pct(sub + sur - q.discountCents, 1300));
  });
  it("recurring price excludes same-day surcharge and promo", () => {
    const promo = {
      code: "HELLO",
      clientRedemptions: 0,
      isFirstClean: true,
      record: promoRec({ type: "FIXED", amount: 2000 }),
    };
    const q = quote({ frequency: "WEEKLY", windowStart: new Date("2026-11-10T19:00:00Z"), promo });
    const plain = quote({ frequency: "WEEKLY", windowStart: new Date("2026-11-12T19:00:00Z") });
    expect(q.totalCents).toBeLessThan(q.recurringTotalCents! + 4000);
    expect(q.recurringTotalCents).toBe(plain.totalCents);
    expect(quote().recurringTotalCents).toBeNull();
  });
});

describe("minimums", () => {
  const cheap = RULES.map((r) =>
    r.key === "reg.base.u1000" ? { ...r, versions: [{ ...r.versions[0]!, amount: 9000 }] } : r,
  );
  it("raises the subtotal to the minimum price with a visible line", () => {
    const q = quote({}, { rules: cheap });
    expect(line(q, "minimum.price")).toBe(3000);
    expect(q.subtotalCents).toBe(12000);
  });
  it("surcharges are computed on the raised subtotal", () => {
    expect(quote({ dirtiness: 3 }, { rules: cheap }).surchargeCents).toBe(pct(12000, 3000));
  });
  it("no minimum line when already above", () =>
    expect(line(quote(), "minimum.price")).toBeUndefined());
  it("service-specific minimum beats the global one", () => {
    const rules = [...cheap, rule("reg.minimum", "MINIMUM_PRICE", "FIXED_CENTS", 15000)];
    expect(quote({}, { rules }).subtotalCents).toBe(15000);
  });
  it("team shrinks so each cleaner meets the minimum visit; on-site ≥ minimum", () => {
    const small = quote(); // 150 labour min
    expect(small.teamSize).toBe(1);
    expect(small.durationMinutes).toBe(150);
    const tiny = RULES.map((r) =>
      r.key === "reg.min.u1000" ? { ...r, versions: [{ ...r.versions[0]!, amount: 90 }] } : r,
    );
    expect(quote({}, { rules: tiny }).durationMinutes).toBe(120);
  });
  it("labour = base + rooms + add-ons, split over the team, rounded up to 15 min", () => {
    const q = quote({ bedrooms: 2, bathrooms: 1, addOns: [OVEN] });
    expect(q.labourMinutes).toBe(270);
    expect(q.teamSize).toBe(2);
    expect(q.durationMinutes).toBe(135);
    expect(quote({ bedrooms: 2, bathrooms: 2 }).durationMinutes).toBe(135); // 270/2 = 135
    expect(quote({ bedrooms: 3, bathrooms: 1 }).durationMinutes).toBe(135); // 270/2
    expect(quote({ bedrooms: 3, bathrooms: 2 }).durationMinutes).toBe(150); // 300/2 = 150
    expect(
      quote({ bedrooms: 3, bathrooms: 2, addOns: [{ ...OVEN, extraMinutes: 10 }] }).durationMinutes,
    ).toBe(165); // 310/2 = 155 → 165
  });
  it("dirtiness lengthens labour by the same percentage", () => {
    expect(quote({ bedrooms: 2, bathrooms: 1, dirtiness: 2 }).labourMinutes).toBe(240 + 36);
  });
});

function promoRec(over: Partial<NonNullable<EngineInput["promo"]>["record"]> = {}) {
  return {
    id: "p1",
    code: "HELLO",
    type: "PERCENT" as const,
    amount: 1000,
    active: true,
    deletedAt: null,
    startsAt: null,
    expiresAt: null,
    maxRedemptions: null,
    redemptionCount: 0,
    perClientLimit: 1,
    firstCleanOnly: false,
    minSubtotalCents: null,
    ...over,
  };
}

describe("promo codes", () => {
  const withPromo = (
    record: ReturnType<typeof promoRec> | null,
    extra: { clientRedemptions?: number; isFirstClean?: boolean } = {},
    i: Partial<EngineInput> = {},
  ) =>
    quote({
      ...i,
      promo: {
        code: "HELLO",
        record,
        clientRedemptions: extra.clientRedemptions ?? 0,
        isFirstClean: extra.isFirstClean ?? true,
      },
    });

  it("percent off the amount after the frequency discount", () => {
    const q = withPromo(promoRec(), {}, { frequency: "BIWEEKLY" });
    const afterFreq = 12900 - 1290;
    expect(q.promo).toMatchObject({ applied: true, discountCents: pct(afterFreq, 1000) });
    expect(q.discountCents).toBe(1290 + pct(afterFreq, 1000));
  });
  it("fixed amount, capped at what's left", () => {
    expect(withPromo(promoRec({ type: "FIXED", amount: 2500 })).promo?.discountCents).toBe(2500);
    const q = withPromo(promoRec({ type: "FIXED", amount: 999_999 }));
    expect(q.promo?.discountCents).toBe(12900);
    expect(q.totalCents).toBe(0);
  });
  it.each([
    ["not_found", null, {}],
    ["inactive", promoRec({ active: false }), {}],
    ["inactive", promoRec({ deletedAt: new Date("2026-01-01") }), {}],
    ["not_started", promoRec({ startsAt: new Date("2026-11-11T00:00:00Z") }), {}],
    ["expired", promoRec({ expiresAt: NOW }), {}],
    ["expired", promoRec({ expiresAt: new Date("2026-11-01T00:00:00Z") }), {}],
    ["limit_reached", promoRec({ maxRedemptions: 50, redemptionCount: 50 }), {}],
    ["client_limit", promoRec({ perClientLimit: 1 }), { clientRedemptions: 1 }],
    ["first_clean_only", promoRec({ firstCleanOnly: true }), { isFirstClean: false }],
    ["min_subtotal", promoRec({ minSubtotalCents: 20000 }), {}],
  ] as const)("rejects: %s", (reason, record, extra) => {
    const q = withPromo(record, extra);
    expect(q.promo).toMatchObject({ applied: false, reason, discountCents: 0 });
    expect(q.discountCents).toBe(0);
  });
  it("accepts edge cases: just before expiry, last redemption, under per-client limit", () => {
    expect(withPromo(promoRec({ expiresAt: new Date(NOW.getTime() + 1) })).promo?.applied).toBe(
      true,
    );
    expect(withPromo(promoRec({ maxRedemptions: 50, redemptionCount: 49 })).promo?.applied).toBe(
      true,
    );
    expect(
      withPromo(promoRec({ perClientLimit: 3 }), { clientRedemptions: 2 }).promo?.applied,
    ).toBe(true);
    expect(withPromo(promoRec({ startsAt: NOW })).promo?.applied).toBe(true);
  });
});

describe("rule versions and precedence", () => {
  const versioned = (): Rule[] =>
    RULES.map((r) =>
      r.key === "reg.base.u1000"
        ? {
            ...r,
            versions: [
              { ...r.versions[0]!, validTo: new Date("2026-12-01T05:00:00Z") },
              {
                ...r.versions[0]!,
                id: "reg.base.u1000@2",
                version: 2,
                amount: 13900,
                validFrom: new Date("2026-12-01T05:00:00Z"),
              },
            ],
          }
        : r,
    );
  it("picks the version in force on the service date", () => {
    expect(
      quote({ windowStart: new Date("2026-11-30T15:00:00Z") }, { rules: versioned() })
        .subtotalCents,
    ).toBe(12900);
    const dec = quote({ windowStart: new Date("2026-12-02T15:00:00Z") }, { rules: versioned() });
    expect(dec.subtotalCents).toBe(13900);
    expect(dec.snapshot.ruleVersionIds).toContain("reg.base.u1000@2");
  });
  it("falls back to 'now' before a date is chosen", () =>
    expect(quote({}, { rules: versioned() }).subtotalCents).toBe(12900));
  it("ignores future-only and inactive rules", () => {
    const future = RULES.map((r) =>
      r.key === "surcharge.pets"
        ? { ...r, versions: [{ ...r.versions[0]!, validFrom: new Date("2027-01-01") }] }
        : r,
    );
    expect(quote({ hasPets: true }, { rules: future }).surchargeCents).toBe(0);
    const off = RULES.map((r) => (r.key === "surcharge.pets" ? { ...r, active: false } : r));
    expect(quote({ hasPets: true }, { rules: off }).surchargeCents).toBe(0);
  });
  it("ignores other services' rules; lower priority number wins among equals", () => {
    const rules = [
      ...RULES,
      { ...rule("deep.pets", "PET_SURCHARGE", "FIXED_CENTS", 9999), serviceId: "svc-deep" },
      global(rule("pets.promo", "PET_SURCHARGE", "FIXED_CENTS", 500, {}, { priority: 10 })),
    ];
    expect(quote({ hasPets: true }, { rules }).surchargeCents).toBe(500);
    expect(pickRule(rules, "PET_SURCHARGE", "svc-deep", {}, NOW)?.version.amount).toBe(9999);
  });
  it("snapshot records the rule versions used", () => {
    const q = quote({ bedrooms: 1, frequency: "WEEKLY" });
    expect(q.snapshot).toMatchObject({
      engine: "v1",
      ruleVersionIds: ["reg.base.u1000@1", "reg.bed@1", "discount.weekly@1"],
    });
  });
});

describe("errors", () => {
  it("no base price for the size band", () => {
    expect(() => quote({ sizeBand: "SQFT_3000_PLUS" })).toThrow(QuoteError);
  });
  it("no labour rule", () => {
    const rules = RULES.filter((r) => r.key !== "reg.min.u1000");
    expect(() => quote({}, { rules })).toThrowError(/labour/);
  });
});
