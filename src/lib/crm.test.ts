import { describe, expect, it } from "vitest";

import { checkMove, leadType, slaState } from "./pipeline";
import { nextQuoteNumber, quoteLabel, quoteTotals } from "./quote-math";
import { visitDates } from "./recurrence";
import { placeholdersIn, renderTemplate } from "./templates";

describe("quoteTotals", () => {
  const lines = [
    { quantity: 1, unitPriceCents: 33000 },
    { quantity: 2, unitPriceCents: 2000 },
    { quantity: 1, unitPriceCents: 25000, isOptional: true, isSelected: false },
  ];
  it("counts required lines and only ticked optional lines; HST on the discounted amount", () => {
    expect(quoteTotals(lines, {}, 1300)).toEqual({
      subtotalCents: 37000,
      discountCents: 0,
      taxCents: 4810,
      totalCents: 41810,
    });
    const ticked = lines.map((l) => ({ ...l, isSelected: true }));
    expect(quoteTotals(ticked, {}, 1300).subtotalCents).toBe(62000);
  });
  it("fixed and percentage discounts, capped at the subtotal", () => {
    expect(quoteTotals(lines, { discountCents: 2000 }, 1300)).toMatchObject({
      discountCents: 2000,
      taxCents: 4550,
      totalCents: 39550,
    });
    expect(quoteTotals(lines, { discountBps: 1000 }, 1300)).toMatchObject({
      discountCents: 3700,
      taxCents: 4329,
      totalCents: 37629,
    });
    expect(quoteTotals(lines, { discountCents: 99999 }, 1300)).toMatchObject({
      discountCents: 37000,
      taxCents: 0,
      totalCents: 0,
    });
  });
  it("percentage discount follows the client's optional-item choice", () => {
    const ticked = lines.map((l) => ({ ...l, isSelected: true }));
    expect(quoteTotals(ticked, { discountBps: 1000 }, 1300).discountCents).toBe(6200);
  });
  it("negative quantities never produce negative totals", () => {
    expect(quoteTotals([{ quantity: -3, unitPriceCents: 1000 }], {}, 1300).totalCents).toBe(0);
  });
});

describe("quote numbers", () => {
  it("continues the year's sequence and restarts each year", () => {
    expect(nextQuoteNumber(2026, "Q-2026-0009")).toBe("Q-2026-0010");
    expect(nextQuoteNumber(2027, "Q-2026-0009")).toBe("Q-2027-0001");
    expect(nextQuoteNumber(2026, null)).toBe("Q-2026-0001");
  });
  it("labels versions", () => {
    expect(quoteLabel({ number: "Q-2026-0001", version: 1 })).toBe("Q-2026-0001");
    expect(quoteLabel({ number: "Q-2026-0001", version: 2 })).toBe("Q-2026-0001 v2");
  });
});

describe("visitDates", () => {
  it("steps weekly, bi-weekly and every 4 weeks", () => {
    expect(visitDates("2026-11-19", "BIWEEKLY", "2027-01-14")).toEqual([
      "2026-11-19",
      "2026-12-03",
      "2026-12-17",
      "2026-12-31",
      "2027-01-14",
    ]);
    expect(visitDates("2026-11-19", "WEEKLY", "2026-12-03")).toHaveLength(3);
    expect(visitDates("2026-11-19", "EVERY_4_WEEKS", "2027-01-14")).toEqual([
      "2026-11-19",
      "2026-12-17",
      "2027-01-14",
    ]);
  });
  it("monthly keeps the day of month and clamps short months", () => {
    expect(visitDates("2027-01-31", "MONTHLY", "2027-04-30")).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ]);
  });
  it("one-time and empty ranges", () => {
    expect(visitDates("2026-11-19", "ONE_TIME", "2027-01-01")).toEqual(["2026-11-19"]);
    expect(visitDates("2026-11-19", "WEEKLY", "2026-11-18")).toEqual([]);
  });
});

describe("pipeline moves", () => {
  it("Lost needs a reason", () => {
    expect(checkMove({ status: "NEW" }, "LOST")).toEqual({
      ok: false,
      error: "Give a reason for losing this lead.",
    });
    expect(checkMove({ status: "NEW" }, "LOST", "Price too high").ok).toBe(true);
  });
  it("a converted lead stays Won; unknown stages and no-op moves are rejected", () => {
    expect(checkMove({ status: "WON", convertedAt: new Date() }, "CONTACTED").ok).toBe(false);
    expect(checkMove({ status: "NEW" }, "WAITLIST").ok).toBe(false);
    expect(checkMove({ status: "NEW" }, "NEW").ok).toBe(false);
    expect(checkMove({ status: "QUOTE_SENT" }, "CONTACTED").ok).toBe(true);
  });
});

describe("slaState", () => {
  const due = new Date("2026-11-16T18:00:00Z");
  it("running → breached, met once responded, none when closed", () => {
    expect(
      slaState(
        { slaDueAt: due, firstRespondedAt: null, status: "NEW" },
        new Date("2026-11-16T16:30:00Z"),
      ),
    ).toMatchObject({ kind: "running", minutesLeft: 90 });
    expect(
      slaState(
        { slaDueAt: due, firstRespondedAt: null, status: "NEW" },
        new Date("2026-11-16T19:00:00Z"),
      ),
    ).toMatchObject({ kind: "breached", minutesOver: 60 });
    expect(
      slaState({
        slaDueAt: due,
        firstRespondedAt: new Date("2026-11-16T15:00:00Z"),
        status: "CONTACTED",
      }).kind,
    ).toBe("met");
    expect(slaState({ slaDueAt: due, firstRespondedAt: null, status: "LOST" }).kind).toBe("none");
  });
});

describe("leadType", () => {
  it("commercial by company or property type; applicants on the hiring board", () => {
    expect(leadType({ propertyType: "HOUSE" })).toBe("Residential");
    expect(leadType({ propertyType: "CLINIC" })).toBe("Commercial");
    expect(leadType({ companyName: "Acme" })).toBe("Commercial");
    expect(leadType({ pipeline: "HIRING" })).toBe("Applicant");
  });
});

describe("renderTemplate", () => {
  it("fills nested placeholders and blanks unknown ones", () => {
    expect(
      renderTemplate("Hi {{ lead.firstName }}, {{owner.name}} here.{{x.y}}", {
        lead: { firstName: "Hannah" },
        owner: { name: "Dana" },
      }),
    ).toBe("Hi Hannah, Dana here.");
    expect(placeholdersIn("{{a.b}} {{c}} {{a.b}}")).toEqual(["a.b", "c"]);
  });
});
