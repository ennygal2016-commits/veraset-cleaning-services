/**
 * Invoices & payments (Phase 14), desktop: KPI cards and filter chips, the preview drawer, marking an
 * overdue invoice paid by e-Transfer (partial, then the rest), bulk reminders, the AR ageing report,
 * the client's signed pay link, and axe (WCAG 2.1 AA) on each screen. Needs a fresh `pnpm db:seed`.
 */
import { createHmac } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { createUser, db, signIn, totpFor } from "./helpers/auth";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "Admin runs on desktop"),
);
test.afterAll(() => db.$disconnect());

async function axe(page: Page, label: string) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const summary = violations.map((v) => ({
    label,
    id: v.id,
    help: v.help,
    targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
  }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

async function financeLogin(page: Page) {
  const user = await createUser("FINANCE", { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
}

test("KPIs, chips, drawer, e-Transfer payment, bulk reminders and AR ageing", async ({ page }) => {
  test.setTimeout(240_000);
  await financeLogin(page);
  await page.goto("/admin/invoices", { timeout: 120_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Invoices & payments" })).toBeVisible();
  for (const kpi of [
    "Collected this month",
    "Outstanding",
    "Overdue",
    "Average days to paid",
    "Clients on auto-pay",
  ])
    await expect(page.getByText(kpi, { exact: true }).first()).toBeVisible();
  await axe(page, "invoices");

  await page
    .getByRole("navigation", { name: "Invoice status" })
    .getByRole("link", { name: /^Overdue/ })
    .click();
  await expect(page).toHaveURL(/chip=overdue/);
  const invoice = await db.invoice.findFirstOrThrow({
    where: { status: "OVERDUE" },
    orderBy: { issueDate: "desc" },
  });
  await page.locator(`[data-invoice-link="${invoice.number}"]`).click();
  const panel = page.getByTestId("invoice-panel");
  await expect(panel.getByRole("heading", { name: invoice.number })).toBeVisible({
    timeout: 30_000,
  });
  await axe(page, "invoice drawer");

  // Partial e-Transfer, then the rest: the invoice ends up paid.
  const half = Math.floor(invoice.totalCents / 2);
  for (const [amount, ref] of [
    [half, "ETR-E2E-1"],
    [invoice.totalCents - half, "ETR-E2E-2"],
  ] as const) {
    await panel.getByRole("button", { name: "Mark paid (e-Transfer / cheque)" }).click();
    const dialog = page.getByRole("dialog", { name: "Record a payment" });
    await dialog.getByLabel("Amount (CAD)").fill((amount / 100).toFixed(2));
    await dialog.getByLabel(/Reference/).fill(ref);
    await dialog.getByRole("button", { name: "Record payment" }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
  }
  await expect(panel.getByTestId("invoice-balance")).toHaveText("$0", { timeout: 30_000 });
  await expect(panel.locator('[data-status="paid"]')).toBeVisible();
  expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe("PAID");
  await page.keyboard.press("Escape");

  // Bulk reminders on open invoices.
  await page.goto("/admin/invoices?chip=open");
  await page
    .getByRole("checkbox", { name: /select row/i })
    .first()
    .check();
  await page.getByRole("button", { name: "Send reminders" }).click();
  await expect(page.getByText(/^Sent \d+ reminder/)).toBeVisible({ timeout: 30_000 });

  await page.goto("/admin/invoices/ageing");
  await expect(page.getByRole("heading", { level: 1, name: "AR ageing" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Receivables by client and age" })).toBeVisible();
  await axe(page, "ageing");
});

test("the client's signed pay link shows the invoice; a tampered link is a 404", async ({
  page,
}) => {
  const invoice = await db.invoice.findFirstOrThrow({
    where: { status: { in: ["SENT", "OVERDUE"] } },
  });
  const sig = createHmac("sha256", process.env.AUTH_SECRET!)
    .update(`paylink:${invoice.id}`)
    .digest("base64url")
    .slice(0, 32);
  await page.goto(`/pay/${invoice.id}.${sig}`, { timeout: 120_000 });
  await expect(
    page.getByRole("heading", { level: 1, name: `Invoice ${invoice.number}` }),
  ).toBeVisible();
  await expect(page.getByTestId("pay-balance")).not.toHaveText("$0");
  await axe(page, "pay link");
  const bad = await page.goto(`/pay/${invoice.id}.${"x".repeat(32)}`);
  expect(bad?.status()).toBe(404);
});
