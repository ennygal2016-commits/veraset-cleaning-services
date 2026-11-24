import { describe, expect, it } from "vitest";

import { findZone, fsaOf, normalizePostal } from "./postal";

describe("normalizePostal", () => {
  it.each([
    ["m4m1a1", "M4M 1A1"],
    [" M4M 1A1 ", "M4M 1A1"],
    ["l5b  3c9", "L5B 3C9"],
  ])("%s → %s", (input, out) => expect(normalizePostal(input)).toBe(out));

  it.each(["12345", "M4M", "D4M 1A1", "W4M 1A1", "M4M 1O1", "M4M1A", ""])("rejects %s", (input) =>
    expect(normalizePostal(input)).toBeNull(),
  );
});

describe("fsaOf", () => {
  it("takes the first three characters of a code or a bare FSA", () => {
    expect(fsaOf("m4m 1a1")).toBe("M4M");
    expect(fsaOf("l6y")).toBe("L6Y");
    expect(fsaOf("nonsense")).toBeNull();
  });
});

describe("findZone", () => {
  const zones = [
    { id: "east", fsaPrefixes: ["M4M", "M4L"] },
    { id: "peel", fsaPrefixes: ["L5"] },
    { id: "pc", fsaPrefixes: ["L5G"] }, // more specific than "L5"
    { id: "closed", fsaPrefixes: ["M5V"], active: false },
  ];

  it("matches exact FSAs and broader prefixes", () => {
    expect(findZone("M4M 1A1", zones)?.id).toBe("east");
    expect(findZone("L5B 3C9", zones)?.id).toBe("peel");
  });

  it("prefers the most specific prefix", () => {
    expect(findZone("L5G 1A1", zones)?.id).toBe("pc");
  });

  it("ignores inactive zones and unknown or invalid codes", () => {
    expect(findZone("M5V 2T6", zones)).toBeNull();
    expect(findZone("K1A 0B1", zones)).toBeNull();
    expect(findZone("not a code", zones)).toBeNull();
  });
});
