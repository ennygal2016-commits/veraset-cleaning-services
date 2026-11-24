/**
 * Cloudflare Turnstile verification (spam protection on public forms, PRD §4).
 * No keys configured: skipped in development, rejected in production (fail closed).
 */
import { env } from "@/env";

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type TurnstileResult = { ok: boolean; skipped?: boolean; errors?: string[] };

export async function verifyTurnstile(
  token: string | null | undefined,
  ip?: string | null,
): Promise<TurnstileResult> {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    if (env.NODE_ENV === "production") {
      console.error("[turnstile] TURNSTILE_SECRET_KEY is not set — rejecting form submissions");
      return { ok: false, errors: ["not-configured"] };
    }
    return { ok: true, skipped: true };
  }
  if (!token) return { ok: false, errors: ["missing-input-response"] };
  try {
    const body = new URLSearchParams({
      secret,
      response: token,
      ...(ip && ip !== "unknown" ? { remoteip: ip } : {}),
    });
    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    const data = (await res.json()) as { success: boolean; "error-codes"?: string[] };
    return { ok: data.success === true, errors: data["error-codes"] };
  } catch (err) {
    console.error("[turnstile] verification failed:", (err as Error).message);
    return { ok: false, errors: ["network"] };
  }
}
