import { describe, expect, it } from "vitest";

import { ADMIN_IDLE_TIMEOUT_MS, evaluateSession, shouldTouch } from "./session-policy";

const now = new Date("2026-11-11T15:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const future = new Date(now.getTime() + 3_600_000);
const admin = { isAdmin: true, requires2fa: true, mfaEnrolled: true };
const cleaner = { isAdmin: false, requires2fa: false, mfaEnrolled: false };

describe("evaluateSession", () => {
  it("expires sessions past their absolute expiry", () => {
    expect(
      evaluateSession({ expires: ago(1), lastActiveAt: now, mfaVerifiedAt: now }, cleaner, now),
    ).toBe("expired");
  });

  it("times out admin sessions after 30 minutes idle", () => {
    const s = (idle: number) => ({ expires: future, lastActiveAt: ago(idle), mfaVerifiedAt: now });
    expect(evaluateSession(s(ADMIN_IDLE_TIMEOUT_MS - 1000), admin, now)).toBe("valid");
    expect(evaluateSession(s(ADMIN_IDLE_TIMEOUT_MS + 1000), admin, now)).toBe("idle");
  });

  it("does not apply the idle timeout to cleaners and clients", () => {
    expect(
      evaluateSession(
        { expires: future, lastActiveAt: ago(6 * 3_600_000), mfaVerifiedAt: null },
        cleaner,
        now,
      ),
    ).toBe("valid");
  });

  it("holds 2FA roles at verification or setup until the second factor is done", () => {
    const pending = { expires: future, lastActiveAt: now, mfaVerifiedAt: null };
    expect(evaluateSession(pending, admin, now)).toBe("mfa_verify");
    expect(evaluateSession(pending, { ...admin, mfaEnrolled: false }, now)).toBe("mfa_setup");
  });

  it("checks idle before 2FA (a stale half-signed-in session is just dropped)", () => {
    expect(
      evaluateSession(
        { expires: future, lastActiveAt: ago(ADMIN_IDLE_TIMEOUT_MS * 2), mfaVerifiedAt: null },
        admin,
        now,
      ),
    ).toBe("idle");
  });
});

describe("shouldTouch", () => {
  it("throttles lastActiveAt writes to once a minute", () => {
    expect(shouldTouch(ago(30_000), now)).toBe(false);
    expect(shouldTouch(ago(61_000), now)).toBe(true);
  });
});
