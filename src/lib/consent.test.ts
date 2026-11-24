import { describe, expect, it } from "vitest";

import { CONSENT_COOKIE, parseConsent, serializeConsent } from "./consent";

describe("consent cookie", () => {
  it("round-trips through a cookie header", () => {
    const set = serializeConsent(true, new Date("2026-11-12T10:00:00Z"));
    expect(set).toMatch(/Max-Age=15552000; SameSite=Lax$/);
    const header = `other=1; ${set.split(";")[0]}; x=y`;
    expect(parseConsent(header)).toEqual({ v: 1, analytics: true, ts: "2026-11-12T10:00:00.000Z" });
  });

  it("treats missing, malformed or old-version consent as not given", () => {
    expect(parseConsent("")).toBeNull();
    expect(parseConsent(`${CONSENT_COOKIE}=garbage`)).toBeNull();
    expect(
      parseConsent(
        `${CONSENT_COOKIE}=${encodeURIComponent(JSON.stringify({ v: 0, analytics: true, ts: "x" }))}`,
      ),
    ).toBeNull();
  });
});
