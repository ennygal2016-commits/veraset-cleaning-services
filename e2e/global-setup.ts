import { chromium, type Browser, type FullConfig } from "@playwright/test";

import { cleanupUsers, createUser, db, signIn, totpFor } from "./helpers/auth";

/**
 * `next dev` compiles each route and server action on first use and may Fast-Refresh the page
 * while a test is mid-request. Warm every page and action once — including the protected ones,
 * which need real signed-in sessions — so the suites run against already-compiled code.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL || process.env.E2E_SKIP_WARMUP) return;
  const browser = await chromium.launch();
  try {
    await step("public pages and actions", () => warmPublic(browser, baseURL));
    await step("signed-in areas", () => warmSignedIn(browser, baseURL));
  } finally {
    await browser.close();
    await cleanupUsers();
    await db.$disconnect();
  }
}

/** Warm-up is best effort: a slow or failed step is logged and never fails the test run. */
async function step(name: string, fn: () => Promise<void>) {
  const started = Date.now();
  try {
    await fn();
    console.log(`[warm-up] ${name}: ${((Date.now() - started) / 1000).toFixed(0)}s`);
  } catch (err) {
    const firstLine = (err as Error).message.split(/\r?\n/)[0];
    console.warn(`[warm-up] ${name} incomplete (tests still run): ${firstLine}`);
  }
}

async function visit(browser: Browser, baseURL: string, routes: string[]) {
  const page = await browser.newPage({ baseURL });
  for (const r of routes)
    await page.goto(r, { waitUntil: "networkidle", timeout: 180_000 }).catch(() => {});
  await page.close();
}

async function warmPublic(browser: Browser, baseURL: string) {
  await visit(browser, baseURL, [
    "/",
    "/login",
    "/login/check-email",
    "/forgot-password",
    "/forgot-password?sent=1",
    "/reset-password?token=warmup-token-0000000000000",
    "/access-denied",
    "/api/me",
    "/api/health",
    "/dev/ui",
    "/dev/layouts/admin",
    "/dev/layouts/portal",
    "/dev/layouts/staff",
    "/dev/layouts/marketing",
    "/contact",
    "/careers",
    "/cleaning-services",
    "/cleaning-services/deep-cleaning",
    "/service-areas",
    "/service-areas/sudbury",
    "/pricing",
    "/faq",
    "/reviews",
    "/cleaning-resources",
    "/cleaning-resources/move-out-cleaning-checklist",
    "/privacy",
    "/sitemap.xml",
  ]);
  const page = await browser.newPage({ baseURL });
  page.setDefaultTimeout(120_000);
  // Server actions: forgot-password and magic-link requests (unknown emails send nothing).
  await page.goto("/forgot-password", { waitUntil: "networkidle" });
  await page.getByLabel("Email").fill("warmup-nobody@brightnest.test");
  await page.getByRole("button", { name: "Email me a reset link" }).click();
  await page.waitForURL(/sent=1/, { timeout: 120_000 }).catch(() => {});
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.getByLabel("Email").fill("warmup-nobody@brightnest.test");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.waitForURL(/check-email/, { timeout: 120_000 }).catch(() => {});
  await page.close();
}

async function warmSignedIn(browser: Browser, baseURL: string) {
  const ctx = async () => {
    const p = await (await browser.newContext({ baseURL })).newPage();
    p.setDefaultTimeout(120_000);
    return p;
  };

  const client = await createUser("CLIENT");
  let page = await ctx();
  await signIn(page, client.email, client.password);
  await page.waitForURL(/\/account$/, { timeout: 120_000 }).catch(() => {});
  for (const r of ["/account/bookings", "/staff", "/admin"])
    await page.goto(r, { waitUntil: "networkidle" }).catch(() => {});

  const cleaner = await createUser("CLEANER");
  page = await ctx();
  await signIn(page, cleaner.email, cleaner.password);
  await page.waitForURL(/\/staff$/, { timeout: 120_000 }).catch(() => {});
  await page
    .getByRole("button", { name: "Sign out" })
    .click()
    .catch(() => {});
  await page.waitForURL(/signedOut/, { timeout: 120_000 }).catch(() => {});

  const owner = await createUser("OWNER");
  page = await ctx();
  await signIn(page, owner.email, owner.password);
  await page.waitForURL(/\/login\/2fa\/setup/, { timeout: 120_000 }).catch(() => {});

  const office = await createUser("OFFICE_MANAGER", { mfa: true });
  page = await ctx();
  await signIn(page, office.email, office.password);
  await page.waitForURL(/\/login\/2fa$/, { timeout: 120_000 }).catch(() => {});
  await page
    .getByLabel("6-digit code")
    .fill(await totpFor(office.totpSecret!))
    .catch(() => {});
  await page
    .getByRole("button", { name: "Verify" })
    .click()
    .catch(() => {});
  await page.waitForURL(/\/admin$/, { timeout: 120_000 }).catch(() => {});
  for (const r of ["/admin/settings", "/admin/profile", "/api/me", "/login/continue"])
    await page.goto(r, { waitUntil: "networkidle" }).catch(() => {});
}
