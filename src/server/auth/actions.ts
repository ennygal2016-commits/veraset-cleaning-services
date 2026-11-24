"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  forgotPasswordSchema,
  loginSchema,
  magicLinkSchema,
  mfaCodeSchema,
  newPasswordSchema,
  type ForgotPasswordInput,
  type LoginInput,
  type MagicLinkInput,
  type MfaCodeInput,
  type NewPasswordInput,
} from "@/lib/validation/auth";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import {
  appBaseUrl,
  confirmTotpEnrolment,
  normaliseEmail,
  regenerateBackupCodes,
  requestPasswordReset,
  resetPassword,
  signInWithPassword,
  verifySecondFactor,
} from "@/server/services/auth";

import { signIn } from "./auth";
import { homeFor, safeCallbackUrl } from "./can";
import { getCurrentSession, requireUser } from "./current-user";
import { emailLimiter } from "./limits";
import { requestContext } from "./request-context";
import {
  createSession,
  deleteSessionByToken,
  readSessionToken,
  sessionCookieName,
  sessionCookieOptions,
  SECURE_SESSION_COOKIE,
  SESSION_COOKIE,
} from "./session";

export type ActionResult = { error?: string; fieldErrors?: Record<string, string> };

const withCallback = (path: string, callbackUrl?: string | null) =>
  callbackUrl ? `${path}?callbackUrl=${encodeURIComponent(callbackUrl)}` : path;

async function origin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto =
    h.get("x-forwarded-proto") ?? (process.env.NODE_ENV === "production" ? "https" : "http");
  return appBaseUrl(host ? `${proto}://${host}` : null);
}

// ─── Email + password ─────────────────────────────────────────────────────────
export async function loginAction(input: LoginInput): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { error: "Enter your email and password." };
  const ctx = await requestContext();
  const result = await signInWithPassword(parsed.data, ctx);
  if (!result.ok) {
    return result.reason === "rate_limited"
      ? {
          error: `Too many sign-in attempts. Try again in ${result.retryMinutes} minutes, or reset your password.`,
        }
      : { error: "That email and password don't match an account." };
  }

  const { sessionToken, expires } = await createSession(result.user, {
    method: "password",
    ipAddress: ctx.ip,
    userAgent: ctx.userAgent,
  });
  (await cookies()).set(sessionCookieName(), sessionToken, sessionCookieOptions(expires));

  if (result.user.requires2fa) {
    redirect(
      withCallback(
        result.user.mfaEnrolled ? "/login/2fa" : "/login/2fa/setup",
        parsed.data.callbackUrl,
      ),
    );
  }
  redirect(safeCallbackUrl(parsed.data.callbackUrl, result.user) ?? homeFor(result.user));
}

// ─── Magic link ───────────────────────────────────────────────────────────────
export async function requestMagicLinkAction(input: MagicLinkInput): Promise<ActionResult> {
  const parsed = magicLinkSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: { email: "Enter a valid email address" } };
  const email = normaliseEmail(parsed.data.email);
  const ctx = await requestContext();
  if (!(await emailLimiter().consume(`magic|${email}|${ctx.ip}`)).allowed) {
    return {
      error: "We've sent several links already. Check your inbox or try again in 15 minutes.",
    };
  }
  const user = await db.user.findUnique({ where: { email } });
  // Same response whether or not the account exists (no enumeration).
  if (user && user.status === "ACTIVE" && !user.deletedAt) {
    await signIn("nodemailer", {
      email,
      redirect: false,
      redirectTo: withCallback("/login/continue", parsed.data.callbackUrl),
    });
  }
  redirect(`/login/check-email?email=${encodeURIComponent(email)}`);
}

// ─── Sign out ─────────────────────────────────────────────────────────────────
export async function logoutAction(): Promise<void> {
  const jar = await cookies();
  const token = readSessionToken(jar);
  if (token) {
    const s = await getCurrentSession();
    await deleteSessionByToken(token);
    if (s) {
      const ctx = await requestContext();
      await logAudit({
        actor: { id: s.user.id },
        action: "LOGOUT",
        entity: "Session",
        entityId: s.session.id,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
    }
  }
  jar.delete(SESSION_COOKIE);
  jar.delete(SECURE_SESSION_COOKIE);
  redirect("/login?signedOut=1");
}

// ─── Password reset ───────────────────────────────────────────────────────────
export async function forgotPasswordAction(input: ForgotPasswordInput): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: { email: "Enter a valid email address" } };
  const { rateLimited } = await requestPasswordReset(
    parsed.data.email,
    await requestContext(),
    await origin(),
  );
  if (rateLimited)
    return { error: "We've sent several reset emails already. Try again in 15 minutes." };
  redirect(
    `/forgot-password?sent=1&email=${encodeURIComponent(normaliseEmail(parsed.data.email))}`,
  );
}

export async function resetPasswordAction(input: NewPasswordInput): Promise<ActionResult> {
  const parsed = newPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  }
  const { ok } = await resetPassword(
    parsed.data.token,
    parsed.data.password,
    await requestContext(),
  );
  if (!ok) return { error: "This reset link has expired or was already used. Request a new one." };
  redirect("/login?reset=1");
}

// ─── Two-factor ───────────────────────────────────────────────────────────────
async function pendingMfaSession() {
  const s = await getCurrentSession();
  if (!s) redirect("/login");
  return s;
}

export async function verifyMfaAction(input: MfaCodeInput): Promise<ActionResult> {
  const parsed = mfaCodeSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: { code: parsed.error.issues[0]!.message } };
  const s = await pendingMfaSession();
  const result = await verifySecondFactor(
    s.user,
    s.session.id,
    parsed.data.code,
    await requestContext(),
  );
  if (!result.ok) return { error: result.error };
  redirect(safeCallbackUrl(parsed.data.callbackUrl, s.user) ?? homeFor(s.user));
}

export async function confirmEnrolmentAction(
  input: MfaCodeInput,
): Promise<ActionResult & { backupCodes?: string[]; next?: string }> {
  const parsed = mfaCodeSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: { code: parsed.error.issues[0]!.message } };
  const s = await pendingMfaSession();
  const result = await confirmTotpEnrolment(
    s.user,
    s.session.id,
    parsed.data.code,
    await requestContext(),
  );
  if (!result.ok) return { error: result.error };
  return {
    backupCodes: result.backupCodes,
    next: safeCallbackUrl(parsed.data.callbackUrl, s.user) ?? homeFor(s.user),
  };
}

export async function regenerateBackupCodesAction(
  input: MfaCodeInput,
): Promise<ActionResult & { backupCodes?: string[] }> {
  const parsed = mfaCodeSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: { code: parsed.error.issues[0]!.message } };
  const user = await requireUser();
  const result = await regenerateBackupCodes(user, parsed.data.code, await requestContext());
  return result.ok ? { backupCodes: result.backupCodes } : { error: result.error };
}
