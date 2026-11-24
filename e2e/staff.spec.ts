/**
 * Staff, HR and payroll (Phase 12 "done when"): a pay period is approved and exported (and
 * locked), an expiring document shows in the dashboard alerts, plus the directory, the audited
 * SIN reveal, hiring and the staff app time-off request.
 */
import { expect, test, type Page } from "@playwright/test";

import { createUser, db, SEED_PASSWORD, signIn, totpFor } from "./helpers/auth";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "HR flows run on desktop"),
);
test.afterAll(() => db.$disconnect());

async function adminLogin(page: Page, role: "OWNER" | "OFFICE_MANAGER" = "OWNER") {
  const user = await createUser(role, { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
  return user;
}

test("an expiring document shows in the dashboard alerts and links to the staff member", async ({
  page,
}) => {
  await adminLogin(page, "OFFICE_MANAGER");
  const doc = await db.staffDocument.findFirstOrThrow({
    where: {
      deletedAt: null,
      expiresOn: { gte: new Date(), lte: new Date(Date.now() + 30 * 86_400_000) },
      staff: { status: { in: ["ACTIVE", "ONBOARDING"] } },
    },
    include: { staff: true },
  });
  const alert = page
    .getByRole("region", { name: "Needs attention" })
    .getByRole("link", {
      name: new RegExp(`document · ${doc.staff.firstName} ${doc.staff.lastName}`),
    })
    .first();
  await expect(alert).toBeVisible({ timeout: 60_000 });
  await alert.click();
  await expect(page).toHaveURL(new RegExp(`/admin/staff/${doc.staff.id}`), { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1 })).toContainText(doc.staff.lastName);
});

test("a pay period is approved and exported (generic + Wagepoint), then locked", async ({
  page,
}) => {
  await adminLogin(page);
  const period = await db.payPeriod.findFirstOrThrow({
    where: { status: "OPEN", endDate: { lt: new Date() } },
    orderBy: { startDate: "desc" },
  });
  await page.goto(`/admin/timesheets/${period.id}`);
  await expect(page.locator("[data-period-status]")).toHaveAttribute("data-period-status", "OPEN", {
    timeout: 60_000,
  });
  await expect(page.locator('[data-flag="geofence"]').first()).toBeVisible();
  await expect(page.locator('[data-flag="manual_edit"]').first()).toBeVisible();

  await page.getByRole("button", { name: "Approve all entries" }).click();
  await expect(page.getByText(/entr(y|ies) approved/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Approve pay period" }).click();
  await expect(page.getByText("Pay period approved")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-period-status]")).toHaveAttribute(
    "data-period-status",
    "APPROVED",
  );

  await page.getByRole("button", { name: "Export CSV" }).click();
  await expect(page.getByText("Exported — pay period locked")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-period-status]")).toHaveAttribute(
    "data-period-status",
    "EXPORTED",
  );
  await page.getByRole("button", { name: "Export for Wagepoint" }).click();
  await expect(page.getByText("Wagepoint file ready")).toBeVisible({ timeout: 30_000 });

  const csvLink = page.getByRole("link", { name: "Payroll CSV" }).first();
  const res = await page.request.get((await csvLink.getAttribute("href"))!);
  expect(res.status()).toBe(200);
  const csv = await res.text();
  expect(csv).toContain('"Employee #","Name","Type","Pay rule","Regular hours","Overtime hours"');
  const wp = await page.request.get(
    (await page.getByRole("link", { name: "Wagepoint import" }).first().getAttribute("href"))!,
  );
  expect(await wp.text()).toContain('"Employee Number","First Name","Last Name","Earning Type"');
  const p = await db.payPeriod.findUniqueOrThrow({ where: { id: period.id } });
  expect(p.status).toBe("EXPORTED");
  expect(p.lockedAt).not.toBeNull();
  await expect(page.getByRole("button", { name: "Approve all entries" })).toHaveCount(0); // locked: no more edits
});

test("directory, audited SIN reveal, and hiring an applicant", async ({ page }) => {
  const owner = await adminLogin(page);
  await page.goto("/admin/staff?docs=expiring");
  await expect(page.locator('[data-doc-status="expiring"]').first()).toBeVisible({
    timeout: 60_000,
  });
  await page.goto("/admin/staff");
  await expect(page.getByRole("img", { name: /hours scheduled this week/ }).first()).toBeVisible();

  const withSin = await db.staff.findFirstOrThrow({ where: { sinEnc: { not: null } } });
  await page.goto(`/admin/staff/${withSin.id}`);
  const panel = page.locator("[data-sensitive]");
  await expect(panel).toContainText("•••");
  await panel.getByRole("button", { name: "Reveal (logged)" }).click();
  await expect(panel).toContainText(/\d{3} ?\d{3} ?\d{3}/); // seeded SINs may be stored with spaces
  await expect
    .poll(() =>
      db.auditLog.count({
        where: { action: "REVEAL", entityType: "Staff", entityId: withSin.id, actorId: owner.id },
      }),
    )
    .toBe(1);

  const applicant = await db.staff.findFirstOrThrow({
    where: { hiringStage: "TRIAL_SHIFT", status: "APPLICANT" },
  });
  await page.goto("/admin/staff/hiring");
  await page
    .getByLabel(`Move ${applicant.firstName} ${applicant.lastName} to stage`)
    .selectOption("HIRED");
  await page.getByRole("dialog").getByRole("button", { name: "Hire" }).click();
  await expect(page.getByText(/hired — welcome and set-password emails sent/)).toBeVisible({
    timeout: 30_000,
  });
  const hired = await db.staff.findUniqueOrThrow({
    where: { id: applicant.id },
    include: { checklist: true, user: true },
  });
  expect(hired).toMatchObject({ status: "ONBOARDING", hiringStage: "HIRED" });
  expect(hired.user.status).toBe("ACTIVE");
  expect(hired.checklist).toHaveLength(8);
});

test("staff app: request time off, office approves", async ({ page, browser }) => {
  const cleaner = await db.staff.findFirstOrThrow({
    where: {
      status: "ACTIVE",
      user: {
        email: { endsWith: "@brightnest.test" },
        roles: { some: { role: { key: "CLEANER" } } },
      },
    },
    include: { user: true },
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const app = await ctx.newPage();
  await signIn(app, cleaner.user.email, SEED_PASSWORD);
  await expect(app).toHaveURL(/\/staff/, { timeout: 60_000 });
  await app.goto("/staff/time-off", { waitUntil: "networkidle", timeout: 120_000 }); // dev: client chunks may still be compiling
  const day = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
  // Retry until hydrated (a fill before hydration is reset by React).
  await expect(async () => {
    await app.getByLabel("First day off").fill(day);
    await expect(app.getByRole("button", { name: "Request time off" })).toBeEnabled({
      timeout: 1_000,
    });
  }).toPass({ timeout: 90_000 }); // first visit compiles the route in dev
  await app.getByLabel("Reason (optional)").fill("E2E: family wedding");
  await app.getByRole("button", { name: "Request time off" }).click();
  await expect(app.getByText("Request sent to the office")).toBeVisible({ timeout: 30_000 });
  await ctx.close();

  const req = await db.timeOffRequest.findFirstOrThrow({
    where: { staffId: cleaner.id, reason: "E2E: family wedding" },
  });
  await adminLogin(page, "OFFICE_MANAGER");
  await page.goto("/admin/staff/time-off");
  await page
    .locator(`[data-time-off="${req.id}"]`)
    .getByRole("button", { name: "Approve" })
    .click();
  await expect(page.getByText(/^Approved/)).toBeVisible({ timeout: 30_000 });
  expect((await db.timeOffRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe(
    "APPROVED",
  );
  await db.timeOffRequest.delete({ where: { id: req.id } });
});
