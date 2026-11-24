import { describe, expect, it, vi } from "vitest";

import { parseBlocks, parseInline, readingMinutes, safeHref } from "./blocks";

describe("parseBlocks", () => {
  it("keeps valid blocks, applies defaults and drops invalid ones", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const blocks = parseBlocks([
      { type: "heading", text: "Kitchen" },
      { type: "paragraph", text: "Counters first." },
      { type: "list", items: ["a", "b"] },
      { type: "script", text: "alert(1)" },
      { type: "paragraph" },
    ]);
    expect(blocks).toEqual([
      { type: "heading", level: 2, text: "Kitchen" },
      { type: "paragraph", text: "Counters first." },
      { type: "list", ordered: false, items: ["a", "b"] },
    ]);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("returns [] for non-arrays", () => {
    expect(parseBlocks({ type: "paragraph" })).toEqual([]);
    expect(parseBlocks(null)).toEqual([]);
  });
});

describe("parseInline", () => {
  it("parses bold and links", () => {
    expect(parseInline("Book **today** or [call us](tel:+12499793031).")).toEqual([
      { kind: "text", text: "Book " },
      { kind: "bold", text: "today" },
      { kind: "text", text: " or " },
      { kind: "link", text: "call us", href: "tel:+12499793031" },
      { kind: "text", text: "." },
    ]);
  });

  it("turns unsafe links into plain text", () => {
    expect(parseInline("[x](javascript:alert(1))")).toEqual([
      { kind: "text", text: "x" },
      { kind: "text", text: ")" },
    ]);
    expect(parseInline("[x](//evil.example)")).toEqual([{ kind: "text", text: "x" }]);
  });
});

describe("safeHref", () => {
  it.each([
    ["/book", "/book"],
    ["https://example.com", "https://example.com"],
    ["mailto:hi@example.com", "mailto:hi@example.com"],
    ["http://insecure.example", null],
    ["//evil.example", null],
    ["javascript:alert(1)", null],
  ])("%s → %s", (input, out) => expect(safeHref(input)).toBe(out));
});

describe("readingMinutes", () => {
  it("rounds to whole minutes at ~220 wpm, minimum 1", () => {
    expect(readingMinutes([{ type: "paragraph", text: "short" }])).toBe(1);
    const long = Array.from({ length: 660 }, () => "word").join(" ");
    expect(readingMinutes([{ type: "paragraph", text: long }])).toBe(3);
  });
});
