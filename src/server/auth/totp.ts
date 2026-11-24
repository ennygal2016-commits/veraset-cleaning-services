/**
 * TOTP (RFC 6238) two-factor helpers on otplib v13, plus one-time backup codes.
 * Defaults match every mainstream authenticator app: SHA-1, 6 digits, 30-second period.
 */
import { createHash, randomInt } from "node:crypto";

import { generate, generateSecret, generateURI, verify } from "otplib";
import QRCode from "qrcode";

export const TOTP_ISSUER = "Brightnest";
const PERIOD = 30;
/** Accept the previous/next code too, to absorb phone clock drift (±30 s). */
const TOLERANCE_SECONDS = 30;

export function newTotpSecret(): string {
  return generateSecret(); // Base32, 160 bits
}

export function totpUri(secret: string, accountEmail: string): string {
  return generateURI({ issuer: TOTP_ISSUER, label: accountEmail, secret });
}

/** QR code as a data: URL (rendered server-side; the secret never goes to a third party). */
export function totpQrDataUrl(uri: string): Promise<string> {
  return QRCode.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: "M" });
}

/** "JBSW Y3DP EHPK 3PXP" — easier to type by hand. */
export function formatSecret(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

export type TotpCheck = { valid: true; timeStep: number } | { valid: false };

/**
 * Verify a 6-digit code. `lastTimeStep` is the step of the last accepted code: anything at or
 * before it is rejected, so a code can't be replayed within its window.
 */
export async function verifyTotp(
  secret: string,
  code: string,
  lastTimeStep?: number | null,
  now = Date.now(),
): Promise<TotpCheck> {
  const token = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(token)) return { valid: false };
  const result = await verify({
    secret,
    token,
    epoch: Math.floor(now / 1000),
    epochTolerance: TOLERANCE_SECONDS,
    afterTimeStep: lastTimeStep ?? undefined,
  });
  // otplib types the result as a HOTP/TOTP union; only the TOTP branch carries timeStep.
  return result.valid && "timeStep" in result
    ? { valid: true, timeStep: result.timeStep }
    : { valid: false };
}

/** Current code — used by tests and the dev-only helper. */
export function currentTotp(secret: string, now = Date.now()): Promise<string> {
  return generate({ secret, epoch: Math.floor(now / 1000) });
}

export const currentTimeStep = (now = Date.now()) => Math.floor(now / 1000 / PERIOD);

// ─── Backup codes ──────────────────────────────────────────────────────────────
const BACKUP_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o/1/l/i
export const BACKUP_CODE_COUNT = 10;

/** Ten codes like "k7m4-x9qp" (40 bits each). Show once; store only hashes. */
export function generateBackupCodes(count = BACKUP_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const chars = Array.from(
      { length: 8 },
      () => BACKUP_ALPHABET[randomInt(BACKUP_ALPHABET.length)],
    ).join("");
    return `${chars.slice(0, 4)}-${chars.slice(4)}`;
  });
}

const normaliseBackupCode = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, "");

/** sha256 is fine here: codes are random and high-entropy, unlike passwords. */
export function hashBackupCode(code: string): string {
  return createHash("sha256").update(normaliseBackupCode(code)).digest("hex");
}

/** Returns the remaining hashes if the code matched (used code removed), or null if it didn't. */
export function consumeBackupCode(stored: string[], code: string): string[] | null {
  const h = hashBackupCode(code);
  const i = stored.indexOf(h);
  if (i === -1) return null;
  return [...stored.slice(0, i), ...stored.slice(i + 1)];
}

/** Looks like a backup code rather than a 6-digit TOTP. */
export const isBackupCodeShape = (code: string) =>
  normaliseBackupCode(code).length === 8 && /[a-z]/.test(normaliseBackupCode(code));
