import { describe, expect, it } from "vitest";

import { sameOrigin } from "./csrf";

const req = (method: string, headers: Record<string, string>) =>
  new Request("https://app.example.ca/api/staff/sync", { method, headers });

describe("CSRF same-origin check", () => {
  it("allows safe methods and same-origin writes", () => {
    expect(
      sameOrigin(req("GET", { "sec-fetch-site": "cross-site" }), "https://app.example.ca"),
    ).toBe(true);
    expect(
      sameOrigin(req("POST", { "sec-fetch-site": "same-origin" }), "https://app.example.ca"),
    ).toBe(true);
    expect(
      sameOrigin(req("POST", { origin: "https://app.example.ca" }), "https://app.example.ca"),
    ).toBe(true);
  });
  it("refuses cross-site or unlabelled writes", () => {
    expect(
      sameOrigin(req("POST", { "sec-fetch-site": "cross-site" }), "https://app.example.ca"),
    ).toBe(false);
    expect(
      sameOrigin(req("POST", { "sec-fetch-site": "same-site" }), "https://app.example.ca"),
    ).toBe(false);
    expect(
      sameOrigin(req("DELETE", { origin: "https://evil.example" }), "https://app.example.ca"),
    ).toBe(false);
    expect(sameOrigin(req("POST", {}), "https://app.example.ca")).toBe(false);
  });
});
