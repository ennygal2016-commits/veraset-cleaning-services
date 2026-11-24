import { describe, expect, it } from "vitest";

import { parseSearch } from "./search-query";

describe("parseSearch", () => {
  it("ignores queries shorter than 2 characters", () => {
    expect(parseSearch("")).toBeNull();
    expect(parseSearch(" a ")).toBeNull();
  });
  it("builds a prefix tsquery from word tokens", () => {
    expect(parseSearch("Priya  Sha")).toMatchObject({
      text: "Priya Sha",
      tsquery: "priya:* & sha:*",
    });
    expect(parseSearch("O'Brien & co")!.tsquery).toBe("o:* & brien:* & co:*");
    expect(parseSearch("Côté")!.tsquery).toBe("côté:*");
  });
  it("tsquery tokens never contain operators", () => {
    expect(parseSearch("a:*|b!c")!.tsquery).toBe("a:* & b:* & c:*");
    expect(parseSearch("--")!.tsquery).toBe("");
  });
  it("phone digits only for phone-like input with 4+ digits", () => {
    expect(parseSearch("(249) 979-3031")!.digits).toBe("2499793031");
    expect(parseSearch("555 01")!.digits).toBe("55501");
    expect(parseSearch("123")!.digits).toBe("");
    expect(parseSearch("unit 1101")!.digits).toBe("");
  });
  it("job numbers", () => {
    expect(parseSearch("J-1046")!.jobNumber).toBe(1046);
    expect(parseSearch("job 1046")!.jobNumber).toBe(1046);
    expect(parseSearch("1046")!.jobNumber).toBe(1046);
    expect(parseSearch("priya")!.jobNumber).toBeNull();
  });
  it("invoice numbers", () => {
    expect(parseSearch("INV-2026-00036")!.invoice).toBe("INV-2026-00036");
    expect(parseSearch("inv 2026")!.invoice).toBe("INV-2026");
    expect(parseSearch("2026-36")!.invoice).toBe("2026-00036");
    expect(parseSearch("priya")!.invoice).toBeNull();
  });
  it("emails", () => {
    expect(parseSearch("Priya.Shah@Example.com")!.email).toBe("priya.shah@example.com");
    expect(parseSearch("priya.shah@")!.email).toBe("priya.shah@");
    expect(parseSearch("priya shah")!.email).toBeNull();
  });
});
