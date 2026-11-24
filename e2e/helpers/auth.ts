/**
 * E2E helpers: create throwaway users directly in the database (unique emails, cleaned up after),
 * sign in through the real UI, read emails from the dev outbox, compute TOTP codes.
 */
import { randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

import { hashPassword } from "../../src/server/auth/password";
import {
  currentTotp,
  generateBackupCodes,
  hashBackupCode,
  newTotpSecret,
} from "../../src/server/auth/totp";
import { encrypt } from "../../src/server/crypto";

try {
  process.loadEnvFile(".env");
} catch {
  /* CI provides real env vars */
}

export const db = new PrismaClient();
export const PASSWORD = "E2e-password-2026!";
export const SEED_PASSWORD = process.env.SEED_PASSWORD ?? "Brightnest-dev-2026!";

type RoleKey =
  "OWNER" | "OFFICE_MANAGER" | "FINANCE" | "TEAM_LEAD" | "CLEANER" | "CLIENT" | "CLIENT_CONTACT";
export type TestUser = {
  id: string;
  email: string;
  password: string;
  totpSecret?: string;
  backupCodes?: string[];
};

const created: string[] = [];

/** A fresh user with one role. `mfa: true` enrols TOTP with a known secret and backup codes. */
export async function createUser(role: RoleKey, opts: { mfa?: boolean } = {}): Promise<TestUser> {
  const email = `e2e-${role.toLowerCase().replace(/_/g, "-")}-${randomBytes(4).toString("hex")}@brightnest.test`;
  const totpSecret = opts.mfa ? newTotpSecret() : undefined;
  const backupCodes = opts.mfa ? generateBackupCodes() : undefined;
  const user = await db.user.create({
    data: {
      email,
      name: `E2E ${role}`,
      passwordHash: await hashPassword(PASSWORD),
      emailVerified: new Date(),
      roles: { create: { role: { connect: { key: role } } } },
      ...(totpSecret && {
        twoFactorSecretEnc: encrypt(totpSecret, "User.twoFactorSecret"),
        twoFactorEnabledAt: new Date(),
        twoFactorBackupCodes: backupCodes!.map(hashBackupCode),
      }),
    },
  });
  created.push(user.id);
  // Portal users always belong to a client (the portal resolves its scope from the Contact).
  if (role === "CLIENT" || role === "CLIENT_CONTACT") {
    await db.client.create({
      data: {
        displayName: `E2E ${role}`,
        email,
        tags: ["e2e"],
        contacts: { create: { firstName: "E2E", email, isPrimary: true, userId: user.id } },
      },
    });
  }
  return { id: user.id, email, password: PASSWORD, totpSecret, backupCodes };
}

export async function cleanupUsers() {
  if (!created.length) return;
  const ids = created.splice(0);
  // AuditLog is append-only (DB trigger): deleting the users nulls actorId and keeps the history.
  await db.client.deleteMany({
    where: { contacts: { some: { userId: { in: ids } } }, tags: { has: "e2e" } },
  });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

export async function signIn(page: Page, email: string, password: string, path = "/login") {
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

export const totpFor = (secret: string) => currentTotp(secret);

/** Wait for the newest email to `to` in .outbox/ (EMAIL_PROVIDER=console) and return its first link. */
export async function latestEmailLink(to: string, timeoutMs = 15_000): Promise<string> {
  const dir = path.join(process.cwd(), ".outbox");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const files = (await readdir(dir).catch(() => [] as string[]))
      .filter((f) => f.endsWith(".json"))
      .sort()
      .reverse();
    for (const f of files) {
      const msg = JSON.parse(await readFile(path.join(dir, f), "utf8")) as {
        to: string;
        text: string;
      };
      if (msg.to === to) {
        const url = msg.text.match(/https?:\/\/\S+/)?.[0];
        if (url) return url;
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(
    `No email to ${to} in .outbox within ${timeoutMs}ms (is EMAIL_PROVIDER=console?)`,
  );
}

export async function expectAudit(
  userId: string | null,
  action: string,
  extra: { reasonContains?: string } = {},
) {
  await expect
    .poll(
      async () => {
        const rows = await db.auditLog.findMany({
          where: { action: action as never, ...(userId ? { actorId: userId } : {}) },
        });
        return rows.some(
          (r) => !extra.reasonContains || (r.reason ?? "").includes(extra.reasonContains),
        );
      },
      { message: `audit ${action} for ${userId}` },
    )
    .toBe(true);
}

/** Form alerts only — Next.js also renders an empty role="alert" route announcer. */
export const alertOf = (page: Page) =>
  page.locator('[role="alert"]:not(#__next-route-announcer__)');
