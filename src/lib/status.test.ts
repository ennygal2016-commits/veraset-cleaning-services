import { describe, expect, it } from "vitest";

import { resolveStatus } from "./status";

describe("resolveStatus", () => {
  it.each([
    ["scheduled", "blue"],
    ["en_route", "sun"],
    ["in_progress", "green"],
    ["completed", "grey"],
    ["late", "coral"],
    ["issue", "coral"],
    ["draft", "draft"],
  ] as const)("job %s → %s (CLAUDE.md colours)", (status, tone) => {
    expect(resolveStatus("job", status).tone).toBe(tone);
  });

  it("maps invoice overdue to coral and paid to green", () => {
    expect(resolveStatus("invoice", "overdue")).toEqual({ label: "Overdue", tone: "coral" });
    expect(resolveStatus("invoice", "paid").tone).toBe("green");
  });

  it("falls back to grey with a readable label for unknown statuses", () => {
    expect(resolveStatus("lead", "on_hold")).toEqual({ label: "On hold", tone: "grey" });
  });
});
