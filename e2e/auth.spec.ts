import { expect, test } from "@playwright/test";

import {
  alertOf,
  cleanupUsers,
  createUser,
  db,
  expectAudit,
  latestEmailLink,
  PASSWORD,
  SEED_PASSWORD,
  signIn,
  totpFor,
} from "./helpers/auth";

test.afterAll(cleanupUsers);
test.afterAll(() => db.$disconnect());

test.describe("route protection", () => {
  test("unauthenticated users are sent to /login with a callback URL", async ({ page }) => {
    for (const path of ["/admin/clients", "/account", "/staff"]) {
      await page.goto(path);
      await expect(page).toHaveURL(
        new RegExp(`/login\\?callbackUrl=${encodeURIComponent(path).replace(/%2F/g, "(%2F|/)")}`),
      );
    }
  });

  test("API returns 401 when signed out", async ({ request }) => {
    expect((await request.get("/api/me")).status()).toBe(401);
  });

  test("a cleaner is blocked from /admin with 403 and the denial is audited", async ({ page }) => {
    const cleaner = await createUser("CLEANER");
    await signIn(page, cleaner.email, cleaner.password);
    await expect(page).toHaveURL(/\/staff$/);
    const res = await page.goto("/admin");
    expect(res?.status()).toBe(403);
    await expect(
      page.getByRole("heading", { name: "You don't have access to this page" }),
    ).toBeVisible();
    await expectAudit(cleaner.id, "PERMISSION_DENIED", { reasonContains: "admin.access" });
  });

  test("a client is blocked from /staff with 403", async ({ page }) => {
    const client = await createUser("CLIENT");
    await signIn(page, client.email, client.password);
    await expect(page).toHaveURL(/\/account$/);
    expect((await page.goto("/staff"))?.status()).toBe(403);
  });

  test("page-level requirePermission: finance is blocked from owner-only settings (403)", async ({
    page,
    isMobile,
  }) => {
    const finance = await createUser("FINANCE", { mfa: true });
    await signIn(page, finance.email, finance.password);
    await page.getByLabel("6-digit code").fill(await totpFor(finance.totpSecret!));
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    // Navigation only shows modules finance can open (in the drawer on phones)
    if (isMobile) await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(page.getByRole("link", { name: "Invoices" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Settings", exact: true })).toHaveCount(0);
    // The /admin/settings hub opens for support.view (finance sees only the Support tile, Phase 20);
    // company settings are owner-only.
    expect((await page.goto("/admin/settings/company"))?.status()).toBe(403);
    await expectAudit(finance.id, "PERMISSION_DENIED", { reasonContains: "settings.view" });
  });
});

test.describe("sign-in and role redirect", () => {
  for (const [role, area] of [
    ["CLEANER", "/staff"],
    ["TEAM_LEAD", "/staff"],
    ["CLIENT", "/account"],
    ["CLIENT_CONTACT", "/account"],
  ] as const) {
    test(`${role} lands in ${area}`, async ({ page }) => {
      const user = await createUser(role);
      await signIn(page, user.email, user.password);
      await expect(page).toHaveURL(new RegExp(`${area}$`));
      await expectAudit(user.id, "LOGIN");
    });
  }

  test("callback URL is honoured after sign-in", async ({ page }) => {
    const user = await createUser("CLIENT");
    await page.goto("/account/bookings");
    await expect(page).toHaveURL(/callbackUrl=/);
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill(user.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/account\/bookings$/);
  });

  test("wrong password shows a generic error and is audited", async ({ page }) => {
    const user = await createUser("CLEANER");
    await signIn(page, user.email, "not-the-password-1");
    await expect(alertOf(page)).toContainText("don't match an account");
    await expectAudit(user.id, "LOGIN_FAILED", { reasonContains: "wrong password" });
  });

  test("the 6th attempt in 15 minutes is rate limited, even with the right password", async ({
    page,
  }) => {
    const user = await createUser("CLEANER");
    for (let i = 0; i < 5; i++) {
      await signIn(page, user.email, `wrong-password-${i}x`);
      await expect(alertOf(page)).toContainText("don't match");
    }
    await signIn(page, user.email, user.password);
    await expect(alertOf(page)).toContainText("Too many sign-in attempts");
    await expect(page).toHaveURL(/\/login/);
  });

  test("sign out ends the session and is audited", async ({ page }) => {
    const user = await createUser("CLEANER");
    await signIn(page, user.email, user.password);
    await expect(page).toHaveURL(/\/staff$/);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login\?signedOut=1/);
    await page.goto("/staff");
    await expect(page).toHaveURL(/\/login\?callbackUrl=/);
    await expectAudit(user.id, "LOGOUT");
  });
});

test.describe("seeded accounts", () => {
  for (const [email, area] of [
    ["ana.popescu@brightnest.test", /\/staff$/],
    ["maria.santos@brightnest.test", /\/staff$/],
    ["priya.shah@example.com", /\/account$/],
    ["owner@brightnest.test", /\/login\/2fa(\/setup)?/],
    ["office@brightnest.test", /\/login\/2fa(\/setup)?/],
    ["finance@brightnest.test", /\/login\/2fa(\/setup)?/],
  ] as const) {
    test(`${email} signs in and lands in the right place`, async ({ page }) => {
      await signIn(page, email, SEED_PASSWORD);
      await expect(page).toHaveURL(area);
    });
  }
});

test.describe("two-factor (OWNER, OFFICE_MANAGER, FINANCE)", () => {
  test("first sign-in forces enrolment: QR + key, confirm code, backup codes, then /admin", async ({
    page,
  }) => {
    const owner = await createUser("OWNER");
    await signIn(page, owner.email, owner.password);
    await expect(page).toHaveURL(/\/login\/2fa\/setup/);
    await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
    // 2FA pending: the admin area is not reachable yet
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login\/2fa\/setup/);

    const secret = (await page.getByTestId("totp-manual-key").innerText()).replace(/\s+/g, "");
    await page.getByLabel("Code from your app").fill(await totpFor(secret));
    await page.getByRole("button", { name: "Turn on two-step verification" }).click();
    await expect(
      page.getByRole("list", { name: "Backup codes" }).getByRole("listitem"),
    ).toHaveCount(10);
    await page.getByRole("button", { name: /saved my codes/ }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expectAudit(owner.id, "MFA_ENROLLED");
  });

  test("enrolled users must pass the code step; wrong codes are refused and audited", async ({
    page,
  }) => {
    const office = await createUser("OFFICE_MANAGER", { mfa: true });
    await signIn(page, office.email, office.password);
    await expect(page).toHaveURL(/\/login\/2fa$/);
    await page.getByLabel("6-digit code").fill("000000");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(alertOf(page)).toContainText("didn't work");
    await expectAudit(office.id, "MFA_FAILED");

    await page.getByLabel("6-digit code").fill(await totpFor(office.totpSecret!));
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expectAudit(office.id, "MFA_VERIFIED", { reasonContains: "totp" });
  });

  test("a backup code works once", async ({ page, context }) => {
    const finance = await createUser("FINANCE", { mfa: true });
    await signIn(page, finance.email, finance.password);
    await page.getByRole("button", { name: /Use a backup code/ }).click();
    await page.getByLabel("Backup code").fill(finance.backupCodes![0]!);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/admin$/);

    await context.clearCookies();
    await signIn(page, finance.email, finance.password);
    await page.getByRole("button", { name: /Use a backup code/ }).click();
    await page.getByLabel("Backup code").fill(finance.backupCodes![0]!);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(alertOf(page)).toContainText("didn't work");
  });

  test("admin sessions time out after 30 minutes idle", async ({ page }) => {
    const office = await createUser("OFFICE_MANAGER", { mfa: true });
    await signIn(page, office.email, office.password);
    await page.getByLabel("6-digit code").fill(await totpFor(office.totpSecret!));
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await db.session.updateMany({
      where: { userId: office.id },
      data: { lastActiveAt: new Date(Date.now() - 31 * 60_000) },
    });
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login\?.*reason=timeout/);
    await expect(page.getByRole("status")).toContainText("30 minutes of inactivity");
    await expectAudit(office.id, "SESSION_TIMEOUT");
  });
});

test.describe("email flows (dev outbox)", () => {
  test("forgot password → reset link → new password works, old one doesn't", async ({ page }) => {
    const user = await createUser("CLIENT");
    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(user.email);
    await page.getByRole("button", { name: "Email me a reset link" }).click();
    await expect(page.getByRole("status")).toContainText("reset link is on its way");

    const link = new URL(await latestEmailLink(user.email));
    await page.goto(link.pathname + link.search);
    await page.getByLabel("New password", { exact: true }).fill("Fresh-password-2026");
    await page.getByLabel("Confirm new password").fill("Fresh-password-2026");
    await page.getByRole("button", { name: "Save new password" }).click();
    await expect(page).toHaveURL(/\/login\?reset=1/);

    await signIn(page, user.email, PASSWORD);
    await expect(alertOf(page)).toContainText("don't match");
    await signIn(page, user.email, "Fresh-password-2026");
    await expect(page).toHaveURL(/\/account$/);
    await expectAudit(user.id, "PASSWORD_CHANGED");

    await page.goto(link.pathname + link.search); // single use
    await expect(alertOf(page)).toContainText("expired or was already used");
  });

  test("magic link signs a client in", async ({ page }) => {
    const user = await createUser("CLIENT");
    await page.goto("/login");
    await page.getByLabel("Email").fill(user.email);
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect(page).toHaveURL(/\/login\/check-email/);
    const link = new URL(await latestEmailLink(user.email));
    await page.goto(link.pathname + link.search);
    await expect(page).toHaveURL(/\/account$/);
    await expectAudit(user.id, "LOGIN", { reasonContains: "magic-link" });
  });

  test("magic link for an unknown email shows the same page and sends nothing", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("nobody-here@brightnest.test");
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect(page).toHaveURL(/\/login\/check-email/);
    await expect(latestEmailLink("nobody-here@brightnest.test", 2000)).rejects.toThrow();
  });
});
