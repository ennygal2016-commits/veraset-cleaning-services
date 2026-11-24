/** Pure session rules (no I/O) shared by middleware and server helpers. */

/** PRD §11: admin sessions expire after 30 minutes of inactivity. */
export const ADMIN_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
/** Absolute lifetimes. Admin sessions are short; clients and staff stay signed in on their phones. */
export const ADMIN_SESSION_MAX_AGE_S = 12 * 60 * 60;
export const DEFAULT_SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;
/** Don't write lastActiveAt on every request — once a minute is enough for a 30-minute timeout. */
export const TOUCH_INTERVAL_MS = 60 * 1000;

export type SessionState = "valid" | "expired" | "idle" | "mfa_setup" | "mfa_verify";

export function evaluateSession(
  session: { expires: Date; lastActiveAt: Date; mfaVerifiedAt: Date | null },
  user: { isAdmin: boolean; requires2fa: boolean; mfaEnrolled: boolean },
  now = new Date(),
): SessionState {
  if (session.expires.getTime() <= now.getTime()) return "expired";
  if (user.isAdmin && now.getTime() - session.lastActiveAt.getTime() > ADMIN_IDLE_TIMEOUT_MS)
    return "idle";
  if (user.requires2fa && !session.mfaVerifiedAt)
    return user.mfaEnrolled ? "mfa_verify" : "mfa_setup";
  return "valid";
}

export function shouldTouch(lastActiveAt: Date, now = new Date()): boolean {
  return now.getTime() - lastActiveAt.getTime() >= TOUCH_INTERVAL_MS;
}
