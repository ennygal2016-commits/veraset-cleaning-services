/**
 * Phase 19 "done when": the revenue report's paid total equals the sum of PAID invoices for the same
 * range (queried here with Prisma), CSV/PDF exports, a scheduled report created in admin and sent
 * (PDF attached in the outbox — Mailpit receives the same message when EMAIL_PROVIDER=smtp), finance
 * sees financial reports only, and a team lead sees only their team's KPIs in the staff app.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fromZonedTime } from "date-fns-tz";

import { createUser, db, SEED_PASSWORD, signIn, totpFor } from "./helpers/auth";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "Reports run on desktop"),
);
test.afterAll(async () => {
  await db.reportSchedule.deleteMany({ where: { name: { startsWith: "E2E weekly revenue" } } });
  await db.$disconnect();
});

async function login(page: Page, role: "OWNER" | "FINANCE") {
  const user = await createUser(role, { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
  return user;
}

const torontoToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
const addDays = (ymd: string, n: number) =>
  new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test("revenue = sum of paid invoices for the range; CSV and PDF export", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "OWNER");
  const to = torontoToday();
  const from = addDays(to, -364);
  await page.goto(`/admin/reports/revenue?preset=custom&from=${from}&to=${to}`);
  await expect(page.getByRole("heading", { name: "Revenue", level: 2 })).toBeVisible({
    timeout: 60_000,
  });

  // The same question asked of the database directly (Prisma Studio's view of the data).
  const paid = await db.invoice.aggregate({
    where: {
      status: "PAID",
      deletedAt: null,
      paidAt: {
        gte: fromZonedTime(`${from}T00:00:00`, "America/Toronto"),
        lt: fromZonedTime(`${addDays(to, 1)}T00:00:00`, "America/Toronto"),
      },
    },
    _sum: { totalCents: true },
    _count: true,
  });
  expect(paid._count).toBeGreaterThan(0);
  const tile = page.locator('[data-kpi="Paid invoices (incl. HST)"] [data-value]');
  await expect(tile).toHaveAttribute("data-value", String(paid._sum.totalCents));
  await expect(page.locator('[data-kpi="Invoices"] [data-value]')).toHaveAttribute(
    "data-value",
    String(paid._count),
  );
  await expect(page.getByTestId("table-totals")).toContainText(
    `$${((paid._sum.totalCents ?? 0) / 100).toLocaleString("en-CA", { minimumFractionDigits: 2 })}`,
  );

  // Group by service through the filter bar
  await page.getByLabel("Group by").selectOption("service");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("heading", { name: "Revenue by service" })).toBeVisible();
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .exclude("nextjs-portal")
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  const csv = await page.request.get(
    `/admin/reports/revenue/export?format=csv&preset=custom&from=${from}&to=${to}`,
  );
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect(await csv.text()).toContain(`"${((paid._sum.totalCents ?? 0) / 100).toFixed(2)}"`);
  const pdf = await page.request.get(
    `/admin/reports/revenue/export?format=pdf&preset=custom&from=${from}&to=${to}`,
  );
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
});

test("schedule a weekly report and send it now: PDF arrives by email", async ({ page }) => {
  test.setTimeout(180_000);
  const user = await login(page, "OWNER");
  await page.goto("/admin/reports/schedules?report=revenue");
  const form = page.getByRole("form", { name: "New scheduled report" });
  await form.getByLabel("Name").fill("E2E weekly revenue");
  await form.getByRole("checkbox", { name: new RegExp(user.email) }).check();
  await form.getByRole("button", { name: "Create schedule" }).click();
  const row = page.locator('[data-schedule="E2E weekly revenue"]');
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row).toContainText("Weekly on Monday at 07:00");
  await row.getByRole("button", { name: /Send now/ }).click();
  await expect(page.getByText("Sent", { exact: true })).toBeVisible({ timeout: 60_000 });

  const dir = path.join(process.cwd(), ".outbox");
  await expect
    .poll(
      async () => {
        for (const f of (await readdir(dir)).filter(
          (x) => x.endsWith(".json") && x.includes(user.email.replace(/[^a-z0-9@.]/gi, "_")),
        )) {
          const m = JSON.parse(await readFile(path.join(dir, f), "utf8")) as {
            subject: string;
            attachments?: { contentType: string; bytes?: number }[];
          };
          if (
            m.subject.startsWith("E2E weekly revenue:") &&
            m.attachments?.[0]?.contentType === "application/pdf" &&
            (m.attachments[0].bytes ?? 0) > 1000
          )
            return true;
        }
        return false;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
});

test("finance sees financial reports only", async ({ page }) => {
  await login(page, "FINANCE");
  await page.goto("/admin/reports");
  await expect(page.locator('[data-report="revenue"]')).toBeVisible();
  await expect(page.locator('[data-report="hst"]')).toBeVisible();
  await expect(page.locator('[data-report="leads"]')).toHaveCount(0);
  await expect(page.locator('[data-report="utilisation"]')).toHaveCount(0);
  const res = await page.goto("/admin/reports/leads");
  expect(res?.status()).toBe(403);
});

test("a team lead sees their team's KPIs in the staff app, not admin reports", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "maria.santos@brightnest.test", SEED_PASSWORD);
  await expect(page).toHaveURL(/\/staff/, { timeout: 60_000 });
  await page.goto("/staff/team/kpis");
  await expect(page.getByText(/Team A ·/)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-kpi="Utilisation"]')).toBeVisible();
  await expect(page.getByText(/labour cost|revenue/i)).toHaveCount(0);
  const res = await page.goto("/admin/reports/revenue");
  expect(res?.status()).toBe(403);
});
