/**
 * Phase 20 "done when": changing the bi-weekly discount in Settings changes the next booking quote
 * (the public /book wizard's live price), and the change is in the audit log with before/after
 * values. Also: the audit CSV export, settings pages pass axe, and non-owners can't open Settings.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { createUser, db, signIn, totpFor } from "./helpers/auth";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "Settings run on desktop"),
);

const started = new Date();
let ruleId = "";

test.beforeAll(async () => {
  ruleId = (await db.pricingRule.findUniqueOrThrow({ where: { key: "discount.biweekly" } })).id;
});
test.afterAll(async () => {
  // Restore the seed price: drop versions added here and re-open version 1.
  await db.pricingRuleVersion.deleteMany({
    where: { ruleId, createdAt: { gte: started }, version: { gt: 1 } },
  });
  await db.pricingRuleVersion.updateMany({
    where: { ruleId, version: 1 },
    data: { validTo: null },
  });
  await db.$disconnect();
});

async function login(page: Page, role: "OWNER" | "OFFICE_MANAGER") {
  const user = await createUser(role, { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
  return user;
}

const cents = (s: string) => Math.round(Number(s.replace(/[^\d.]/g, "")) * 100);

/** The bi-weekly discount line in the booking wizard's live price summary (plan step). */
async function bookingDiscount(page: Page) {
  await page.goto("/book?postal=p3a1a1");
  await expect(page.getByRole("heading", { name: "Tell us about your home" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText("Total per visit")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Choose your plan" })).toBeVisible();
  await page.getByRole("button", { name: /Bi-weekly/ }).click();
  const line = page.locator('aside dt:text-is("Bi-weekly discount") + dd');
  await expect(line).toBeVisible({ timeout: 30_000 });
  return { discount: cents((await line.textContent())!) };
}

test("changing the bi-weekly discount changes the next booking quote and is audited", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(240_000);
  await context.addCookies([
    {
      name: "bn_consent",
      value: encodeURIComponent(
        JSON.stringify({ v: 1, analytics: false, ts: new Date().toISOString() }),
      ),
      url: baseURL!,
    },
  ]);
  const before = await bookingDiscount(page);
  expect(before.discount).toBeGreaterThan(0);

  await login(page, "OWNER");
  await page.goto("/admin/settings/pricing?group=discounts");
  const row = page.locator('[data-rule="discount.biweekly"]');
  await expect(row.locator("[data-current-amount]")).toHaveText("10%", { timeout: 60_000 });
  await row.locator("summary").click();
  await row.getByLabel(/New amount/).fill("12");
  await row.getByLabel("Note").fill("E2E done-when");
  await row.getByRole("button", { name: "Save change" }).click();
  await expect(row.locator("[data-current-amount]")).toHaveText("12%", { timeout: 30_000 });

  // The next quote in the public booking wizard uses 12% (10% → 12% of the same pre-discount amount).
  const after = await bookingDiscount(page);
  expect(Math.abs(after.discount - Math.round((before.discount * 12) / 10))).toBeLessThanOrEqual(1);
  await expect(page.getByRole("button", { name: /Bi-weekly/ })).toContainText("Save 12%");

  // Audit log: filter to the rule, before/after values.
  await page.goto(`/admin/settings/audit?entity=PricingRule&entityId=${ruleId}`);
  const entry = page.locator(`[data-entity="PricingRule"][data-entity-id="${ruleId}"]`).first();
  await entry.locator("summary").click();
  await expect(entry.locator('[data-field="display"] [data-before]')).toHaveText("10%");
  await expect(entry.locator('[data-field="display"] [data-after]')).toHaveText("12%");
  await expect(entry.locator('[data-field="amount"] [data-before]')).toHaveText("1000");
  await expect(entry.locator('[data-field="amount"] [data-after]')).toHaveText("1200");
  await expect(entry).toContainText("E2E done-when");
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .exclude("nextjs-portal")
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  const csv = await page.request.get(
    `/admin/settings/audit/export?entity=PricingRule&entityId=${ruleId}`,
  );
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const text = await csv.text();
  expect(text).toContain('"display","10%","12%"');

  // Put the price back (and refresh the booking page cache) for the rest of the suite.
  await db.pricingRuleVersion.deleteMany({
    where: { ruleId, createdAt: { gte: started }, version: { gt: 1 } },
  });
  await db.pricingRuleVersion.updateMany({
    where: { ruleId, version: 1 },
    data: { validTo: null },
  });
  expect(
    (
      await page.request.post("/api/revalidate", {
        data: { tags: ["content:pricing"] },
        // Cookie-authenticated writes must be same-origin (src/server/security/csrf.ts).
        headers: { origin: new URL(page.url()).origin },
      })
    ).ok(),
  ).toBe(true);
});

test("settings pages render for the owner and pass axe", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page, "OWNER");
  for (const path of [
    "/admin/settings",
    "/admin/settings/company",
    "/admin/settings/policies",
    "/admin/settings/zones",
    "/admin/settings/users",
    "/admin/settings/integrations",
    "/admin/settings/pricing/simulator",
    "/admin/settings/services",
    "/admin/settings/pricing",
    "/admin/settings/audit",
    "/admin/settings/zones/new",
    "/admin/settings/users/roles/new",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .exclude("nextjs-portal")
      .analyze();
    expect(violations.map((v) => `${path}: ${v.id}`)).toEqual([]);
  }
  // Simulator prices a booking with the real engine.
  await page.goto("/admin/settings/pricing/simulator");
  await page.getByRole("button", { name: "Calculate price" }).click();
  await expect(page.getByTestId("sim-total")).toHaveText(/^\$[\d,]+\.\d{2}$/, { timeout: 30_000 });
});

test("office managers can't open company settings or the audit log", async ({ page }) => {
  await login(page, "OFFICE_MANAGER");
  expect((await page.goto("/admin/settings/pricing"))?.status()).toBe(403);
  expect((await page.goto("/admin/settings/audit"))?.status()).toBe(403);
});
