import { describe, expect, it } from "vitest";

import { scrubEvent, scrubText, scrubValue } from "./scrub";

describe("PII scrubbing", () => {
  it("masks personal data and secrets in text", () => {
    const s = scrubText(
      "Booking for priya.shah@example.com, 416-555-0123, M4M 1A1, card 4242 4242 4242 4242, SIN 046 454 286, key sk_live_abcdefghijklmnop, Bearer abc.def, v1.QUJDREVGR0hJSktMTU5PUA==",
    );
    expect(s).not.toMatch(/priya|416-555|M4M 1A1|4242 4242|046 454|sk_live|abc\.def|QUJDREVG/);
    expect(s).toContain("[email]");
    expect(s).toContain("[phone]");
    expect(s).toContain("[postal]");
    expect(s).toContain("[card]");
    expect(s).toContain("[sin]");
    expect(s).toContain("[stripe-key]");
    expect(s).toContain("[ciphertext]");
    expect(scrubText("Job J-1278 failed after 3 attempts")).toBe(
      "Job J-1278 failed after 3 attempts",
    );
  });
  it("drops secret-looking keys and keeps only the user id", () => {
    expect(
      scrubValue({
        accessCodeEnc: "v1.x",
        password: "p",
        nested: { sin: "1", note: "call 647 555 0199" },
        count: 3,
      }),
    ).toEqual({
      accessCodeEnc: "[redacted]",
      password: "[redacted]",
      nested: { sin: "[redacted]", note: "call [phone]" },
      count: 3,
    });
    const e = scrubEvent({
      message: "Failed for a@b.co",
      user: { id: "u1", email: "a@b.co", ip_address: "1.2.3.4" },
      request: {
        url: "https://x.ca/pay/abc.def?token=1",
        headers: { cookie: "bn_session=x", authorization: "Basic x", "user-agent": "UA" },
        data: { email: "a@b.co" },
        cookies: { s: "x" },
      },
      exception: {
        values: [
          { value: "No contact a@b.co", stacktrace: { frames: [{ vars: { code: "4712" } }] } },
        ],
      },
      extra: { token: "t", jobId: "J-1" },
    });
    expect(e.user).toEqual({ id: "u1" });
    expect(e.request).toEqual({ url: "https://x.ca/pay/[token]", headers: { "user-agent": "UA" } });
    expect(scrubText("GET /unsubscribe/c1.sig and /api/unsubscribe/c1.sig")).toBe(
      "GET /unsubscribe/[token] and /api/unsubscribe/[token]",
    );
    expect(e.exception?.values?.[0]?.value).toBe("No contact [email]");
    expect(e.exception?.values?.[0]?.stacktrace?.frames?.[0]?.vars).toBeUndefined();
    expect(e.extra).toEqual({ token: "[redacted]", jobId: "J-1" });
    expect(e.message).toBe("Failed for [email]");
  });
});
