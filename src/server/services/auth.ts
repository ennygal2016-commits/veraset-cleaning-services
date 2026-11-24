/**
 * Authentication business logic: password sign-in, password reset, TOTP enrolment/verification
 * and backup codes. Server actions call these; they do the zod parsing, cookies and redirects.
 */
import { createHash, randomBytes } from "node:crypto";

import { env } from "@/env";
import type { AuthUser } from "@/server/auth/can";
import { emailLimiter, loginLimiter, mfaLimiter, minutesUntil } from "@/server/auth/limits";
import { getDummyHash, hashPassword, needsRehash, verifyPassword } from "@/server/auth/password";
import { deleteAllSessionsForUser, loadUserById, markMfaVerified } from "@/server/auth/session";
import {
  consumeBackupCode,
  formatSecret,
  generateBackupCodes,
  hashBackupCode,
  isBackupCodeShape,
  newTotpSecret,
  totpQrDataUrl,
  totpUri,
  verifyTotp,
} from "@/server/auth/totp";
import { decrypt, encrypt } from "@/server/crypto";
import { db } from "@/server/db";
import { passwordResetEmail, sendEmail } from "@/server/integrations/email";

import { logAudit } from "./audit";

type Ctx = { ip: string; userAgent: string | null };
const TOTP_CONTEXT = "User.twoFactorSecret";
const RESET_TTL_MS = 60 * 60 * 1000;

export const normaliseEmail = (email: string) => email.trim().toLowerCase();

// ─── Password sign-in ──────────────────────────────────────────────────────────
export type PasswordSignInResult =
  | { ok: true; user: AuthUser }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "rate_limited"; retryMinutes: number };

export async function signInWithPassword(
  input: { email: string; password: string },
  ctx: Ctx,
): Promise<PasswordSignInResult> {
  const email = normaliseEmail(input.email);
  const limiter = loginLimiter();
  const limitKey = `${email}|${ctx.ip}`;
  const limit = await limiter.consume(limitKey);
  if (!limit.allowed) {
    await logAudit({
      actor: null,
      action: "LOGIN_FAILED",
      entity: "User",
      reason: `rate limited: ${email}`,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: false, reason: "rate_limited", retryMinutes: minutesUntil(limit.retryAfterMs) };
  }

  const row = await db.user.findUnique({ where: { email } });
  const usable = row && row.status === "ACTIVE" && !row.deletedAt && row.passwordHash;
  // Always run one argon2 verification so response time doesn't reveal whether the email exists.
  const valid = await verifyPassword(
    input.password,
    usable ? row.passwordHash : await getDummyHash(),
  );
  if (!usable || !valid) {
    await logAudit({
      actor: row ? { id: row.id } : null,
      action: "LOGIN_FAILED",
      entity: "User",
      entityId: row?.id,
      reason: !row
        ? `unknown email: ${email}`
        : !usable
          ? `account not active: ${row.status}`
          : "wrong password",
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: false, reason: "invalid" };
  }

  await limiter.reset(limitKey);
  await db.user.update({
    where: { id: row.id },
    data: {
      lastLoginAt: new Date(),
      ...(needsRehash(row.passwordHash!)
        ? { passwordHash: await hashPassword(input.password) }
        : {}),
    },
  });
  const user = (await loadUserById(row.id))!;
  await logAudit({
    actor: { id: user.id },
    action: "LOGIN",
    entity: "User",
    entityId: user.id,
    reason: "password",
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, user };
}

// ─── Password reset ────────────────────────────────────────────────────────────
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/** Always resolves the same way whether or not the email exists (no account enumeration). */
export async function requestPasswordReset(
  rawEmail: string,
  ctx: Ctx,
  baseUrl: string,
): Promise<{ rateLimited: boolean }> {
  const email = normaliseEmail(rawEmail);
  if (!(await emailLimiter().consume(`reset|${email}|${ctx.ip}`)).allowed)
    return { rateLimited: true };
  const user = await db.user.findUnique({ where: { email } });
  if (!user || user.status !== "ACTIVE" || user.deletedAt) return { rateLimited: false };

  const token = randomBytes(32).toString("base64url");
  await db.$transaction([
    db.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } }),
    db.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + RESET_TTL_MS),
        ipAddress: ctx.ip,
      },
    }),
  ]);
  await sendEmail(passwordResetEmail(user.email, `${baseUrl}/reset-password?token=${token}`));
  await logAudit({
    actor: { id: user.id },
    action: "PASSWORD_RESET_REQUESTED",
    entity: "User",
    entityId: user.id,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { rateLimited: false };
}

export async function isResetTokenValid(token: string) {
  const row = await db.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
  return !!row && !row.usedAt && row.expiresAt > new Date();
}

/** Sets the new password, burns the token and signs the user out everywhere. */
export async function resetPassword(
  token: string,
  newPassword: string,
  ctx: Ctx,
): Promise<{ ok: boolean }> {
  const row = await db.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.usedAt || row.expiresAt <= new Date()) return { ok: false };
  const passwordHash = await hashPassword(newPassword);
  const target = await db.user.findUnique({ where: { id: row.userId }, select: { status: true } });
  if (!target || target.status === "DEACTIVATED" || target.status === "SUSPENDED")
    return { ok: false };
  await db.$transaction([
    db.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    // An invited user (Settings → Users) becomes active by setting their password.
    db.user.update({
      where: { id: row.userId },
      data: { passwordHash, ...(target.status === "INVITED" ? { status: "ACTIVE" as const } : {}) },
    }),
  ]);
  await deleteAllSessionsForUser(row.userId);
  await logAudit({
    actor: { id: row.userId },
    action: "PASSWORD_CHANGED",
    entity: "User",
    entityId: row.userId,
    reason: "reset link",
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

// ─── TOTP enrolment ───────────────────────────────────────────────────────────
/** Returns the pending secret (creating one if needed) and its QR code. Not active until confirmed. */
export async function getOrCreatePendingTotp(userId: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.twoFactorEnabledAt) throw new Error("2FA is already enabled");
  let secret = user.twoFactorSecretEnc ? decrypt(user.twoFactorSecretEnc, TOTP_CONTEXT) : null;
  if (!secret) {
    secret = newTotpSecret();
    await db.user.update({
      where: { id: userId },
      data: { twoFactorSecretEnc: encrypt(secret, TOTP_CONTEXT) },
    });
  }
  const uri = totpUri(secret, user.email);
  return { qrDataUrl: await totpQrDataUrl(uri), manualKey: formatSecret(secret), uri };
}

export type MfaResult = { ok: true; backupCodes?: string[] } | { ok: false; error: string };

export async function confirmTotpEnrolment(
  user: AuthUser,
  sessionId: string,
  code: string,
  ctx: Ctx,
): Promise<MfaResult> {
  const limit = await mfaLimiter().consume(user.id);
  if (!limit.allowed)
    return {
      ok: false,
      error: `Too many attempts. Try again in ${minutesUntil(limit.retryAfterMs)} minutes.`,
    };
  const row = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  if (row.twoFactorEnabledAt || !row.twoFactorSecretEnc)
    return { ok: false, error: "Start setup again." };

  const check = await verifyTotp(decrypt(row.twoFactorSecretEnc, TOTP_CONTEXT), code);
  if (!check.valid) {
    await logAudit({
      actor: { id: user.id },
      action: "MFA_FAILED",
      entity: "User",
      entityId: user.id,
      reason: "enrolment code",
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return {
      ok: false,
      error: "That code didn't match. Check your phone's time and try the newest code.",
    };
  }
  const backupCodes = generateBackupCodes();
  await db.user.update({
    where: { id: user.id },
    data: {
      twoFactorEnabledAt: new Date(),
      twoFactorLastStep: check.timeStep,
      twoFactorBackupCodes: backupCodes.map(hashBackupCode),
    },
  });
  await markMfaVerified(sessionId);
  await mfaLimiter().reset(user.id);
  await logAudit({
    actor: { id: user.id },
    action: "MFA_ENROLLED",
    entity: "User",
    entityId: user.id,
    after: { twoFactorEnabled: true, backupCodes: backupCodes.length },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, backupCodes };
}

/** Second step at sign-in: a 6-digit TOTP code or a one-time backup code. */
export async function verifySecondFactor(
  user: AuthUser,
  sessionId: string,
  code: string,
  ctx: Ctx,
): Promise<MfaResult> {
  const limit = await mfaLimiter().consume(user.id);
  if (!limit.allowed)
    return {
      ok: false,
      error: `Too many attempts. Try again in ${minutesUntil(limit.retryAfterMs)} minutes.`,
    };
  const row = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!row.twoFactorEnabledAt || !row.twoFactorSecretEnc)
    return { ok: false, error: "Two-factor isn't set up yet." };

  let method: "totp" | "backup-code" | null = null;
  if (isBackupCodeShape(code)) {
    const remaining = consumeBackupCode(row.twoFactorBackupCodes, code);
    if (remaining) {
      await db.user.update({ where: { id: user.id }, data: { twoFactorBackupCodes: remaining } });
      method = "backup-code";
    }
  } else {
    const check = await verifyTotp(
      decrypt(row.twoFactorSecretEnc, TOTP_CONTEXT),
      code,
      row.twoFactorLastStep,
    );
    if (check.valid) {
      await db.user.update({ where: { id: user.id }, data: { twoFactorLastStep: check.timeStep } });
      method = "totp";
    }
  }

  if (!method) {
    await logAudit({
      actor: { id: user.id },
      action: "MFA_FAILED",
      entity: "User",
      entityId: user.id,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return {
      ok: false,
      error: "That code didn't work. Try the newest code from your app, or a backup code.",
    };
  }
  await markMfaVerified(sessionId);
  await mfaLimiter().reset(user.id);
  await logAudit({
    actor: { id: user.id },
    action: "MFA_VERIFIED",
    entity: "User",
    entityId: user.id,
    reason: method,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

/** New set of backup codes (old ones stop working). Requires a current TOTP code. */
export async function regenerateBackupCodes(
  user: AuthUser,
  code: string,
  ctx: Ctx,
): Promise<MfaResult> {
  const limit = await mfaLimiter().consume(user.id);
  if (!limit.allowed)
    return {
      ok: false,
      error: `Too many attempts. Try again in ${minutesUntil(limit.retryAfterMs)} minutes.`,
    };
  const row = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!row.twoFactorSecretEnc || !row.twoFactorEnabledAt)
    return { ok: false, error: "Two-factor isn't set up." };
  const check = await verifyTotp(
    decrypt(row.twoFactorSecretEnc, TOTP_CONTEXT),
    code,
    row.twoFactorLastStep,
  );
  if (!check.valid) {
    await logAudit({
      actor: { id: user.id },
      action: "MFA_FAILED",
      entity: "User",
      entityId: user.id,
      reason: "regenerate backup codes",
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: false, error: "That code didn't match." };
  }
  const backupCodes = generateBackupCodes();
  await db.user.update({
    where: { id: user.id },
    data: {
      twoFactorBackupCodes: backupCodes.map(hashBackupCode),
      twoFactorLastStep: check.timeStep,
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "MFA_BACKUP_CODES_REGENERATED",
    entity: "User",
    entityId: user.id,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, backupCodes };
}

export async function backupCodesRemaining(userId: string) {
  const row = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { twoFactorBackupCodes: true, twoFactorEnabledAt: true },
  });
  return { enabledAt: row.twoFactorEnabledAt, remaining: row.twoFactorBackupCodes.length };
}

export const appBaseUrl = (requestOrigin?: string | null) =>
  env.AUTH_URL ?? requestOrigin ?? env.NEXT_PUBLIC_APP_URL;
