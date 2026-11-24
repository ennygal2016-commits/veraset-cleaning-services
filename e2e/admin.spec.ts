/**
 * Admin shell + dashboard: KPIs, today's jobs, every "Needs attention" link, global search
 * (name / phone / email), notifications, permission-filtered nav and the "+ New booking" sheet.
 */
import { expect, test, type Page } from "@playwright/test";

import { createUser, db, signIn, totpFor } from "./helpers/auth";

const SHOTS = process.env.E2E_SHOTS; // optional folder for review screenshots

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "admin flows run on desktop"),
);
test.afterAll(() => db.$disconnect());

async function adminLogin(page: Page, role: "OFFICE_MANAGER" | "FINANCE" = "OFFICE_MANAGER") {
  const user = await createUser(role, { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
  return user;
}

test("dashboard: greeting, KPIs, today's jobs, attention, revenue and funnel", async ({ page }) => {
  await adminLogin(page);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /Good (morning|afternoon|evening)/,
  );
  await expect(page.getByText(/\d+ jobs? today/)).toBeVisible();
  const main = page.locator("#main");
  for (const kpi of ["Revenue collected", "Jobs", "New leads", "Average rating"])
    await expect(main.getByText(kpi, { exact: true }).first()).toBeVisible();
  for (const panel of ["Today's jobs", "Needs attention", "Revenue, last 8 weeks", "Lead funnel"])
    await expect(page.getByRole("heading", { name: panel })).toBeVisible();
  await expect(page.getByRole("table").filter({ hasText: "Window" })).toBeVisible();
  await page.getByRole("link", { name: "Week", exact: true }).click();
  await expect(page).toHaveURL(/range=week/);
  await expect(page.getByText("vs last week").first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin-dashboard.png`, fullPage: true });
});

test("every Needs-attention item links to the record it's about", async ({ page }) => {
  await adminLogin(page);
  const panel = page.getByRole("region", { name: "Needs attention" });
  const links = panel.getByRole("link");
  const n = await links.count();
  expect(n).toBeGreaterThan(0);
  const seen = new Set<string>();
  for (let i = 0; i < n; i++) {
    const href = (await links.nth(i).getAttribute("href"))!;
    const title = (await links.nth(i).textContent())!;
    const kind = title.split("·")[0]!.trim();
    if (/Late check-in|Unassigned/.test(kind)) {
      const id = href.match(/(?:jobs\/|job=)([0-9a-f-]{36})/)![1]!;
      const job = await db.job.findUniqueOrThrow({ where: { id } });
      expect(title).toContain(`J-${job.number}`);
    } else if (/Overdue invoice/.test(kind)) {
      const inv = await db.invoice.findUniqueOrThrow({ where: { id: href.split("/").pop()! } });
      expect(title).toContain(inv.number);
    } else if (/document/.test(kind)) {
      expect(
        await db.staff.findUnique({ where: { id: href.match(/staff\/([0-9a-f-]{36})/)![1]! } }),
      ).not.toBeNull();
    } else if (/Low stock/.test(kind)) {
      expect(
        await db.inventoryItem.findUnique({ where: { id: href.split("/").pop()! } }),
      ).not.toBeNull();
    } else if (/^Key K-\d+/.test(kind)) {
      const key = await db.keyRecord.findUniqueOrThrow({ where: { id: href.split("/").pop()! } });
      expect(title).toContain(key.tag);
    } else if (/Lead not contacted/.test(kind)) {
      // Dashboard data is cached 60 s: another suite may have just deleted its own test lead.
      const lead = await db.lead.findUnique({ where: { id: href.split("/").pop()! } });
      if (lead) expect(title).toContain(`L-${lead.number}`);
    } else if (/Past SLA/.test(kind)) {
      const t = await db.ticket.findUniqueOrThrow({ where: { id: href.split("/").pop()! } });
      expect(title).toContain(`T-${t.number}`);
    } else throw new Error(`Unknown attention item: ${title}`);
    seen.add(kind.replace(/ ·.*/, ""));
  }
  // Following a link lands on a real page (module placeholder until its phase ships), not a 404.
  const first = await links.first().getAttribute("href");
  expect((await page.goto(first!))?.status()).toBe(200);
});

test("⌘K search finds a client by name, phone and email", async ({ page }) => {
  await adminLogin(page);
  const priya = await db.client.findFirstOrThrow({ where: { email: "priya.shah@example.com" } });
  for (const q of [
    "Priya Sha",
    priya.phone!.replace(/^\+1/, "").replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3"),
    "priya.shah@exa",
    "prya sah",
  ]) {
    await page.keyboard.press("Control+k");
    const input = page.getByPlaceholder(/Name, phone, email/);
    await input.fill(q);
    await expect(
      page.getByRole("option", { name: /Priya Shah/ }).first(),
      `query ${q}`,
    ).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press("Escape");
  }
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/Name, phone, email/).fill("priya.shah@example.com");
  await page
    .getByRole("option", { name: /priya\.shah@example\.com/ })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/admin/clients/${priya.id}$`));
});

test("notifications drawer: unread badge, open marks read and links to the record", async ({
  page,
}) => {
  const user = await adminLogin(page);
  const lead = await db.lead.findFirstOrThrow({ where: { status: "NEW" } });
  await db.notification.create({
    data: {
      channel: "IN_APP",
      status: "SENT",
      userId: user.id,
      subject: "E2E: new quote request",
      body: "From the website",
      entityType: "Lead",
      entityId: lead.id,
      sentAt: new Date(),
    },
  });
  await page.reload();
  await page.getByRole("button", { name: /Notifications, 1 unread/ }).click();
  await page.getByRole("button", { name: /E2E: new quote request/ }).click();
  // /admin/leads/{id} opens the lead drawer on the board (/admin/leads?lead={id}).
  await expect(page).toHaveURL(new RegExp(`/admin/leads(/|[?]lead=)${lead.id}$`), {
    timeout: 30_000,
  });
  expect(
    (
      await db.notification.findFirstOrThrow({
        where: { userId: user.id, subject: "E2E: new quote request" },
      })
    ).readAt,
  ).not.toBeNull();
});

test("sidebar hides modules without permission and shows live badges", async ({ page }) => {
  await adminLogin(page, "FINANCE");
  const nav = page.getByRole("navigation", { name: "Admin" });
  // Finance has reports.financial (Phase 19: financial reports only) but no settings, roles or audit access.
  for (const label of [
    "Dashboard",
    "Leads & quotes",
    "Invoices & payments",
    "Support inbox",
    "Reports",
  ])
    await expect(nav.getByRole("link", { name: new RegExp(label) })).toBeVisible();
  for (const label of ["Marketing & website", "Settings"])
    await expect(nav.getByRole("link", { name: new RegExp(label) })).toHaveCount(0);
  const newLeads = await db.lead.count({ where: { status: "NEW", deletedAt: null } });
  if (newLeads)
    await expect(nav.getByRole("link", { name: /Leads & quotes/ })).toContainText(String(newLeads));
  await expect(page.getByRole("button", { name: "New booking" })).toHaveCount(0); // no jobs.edit
});

test("+ New booking: engine price, then an audited override", async ({ page }) => {
  const user = await adminLogin(page);
  await page.getByRole("button", { name: "New booking" }).click();
  await page.getByLabel("Find a client by name, phone or email").fill("Priya Shah");
  await page
    .getByRole("button", { name: /Priya Shah/ })
    .first()
    .click();
  await expect(page.getByText(/^Total$/)).toBeVisible({ timeout: 30_000 });
  const window = page.getByRole("group", { name: "Arrival window" }).getByRole("button").first();
  await expect(window).toBeVisible({ timeout: 30_000 });
  await window.click();
  await page.getByText("Override price").click();
  await page.getByLabel("Price before HST ($)").fill("150");
  await page.getByLabel(/Reason/).fill("Loyalty discount agreed by phone");
  await expect(page.getByText("New total $169.50 incl. HST")).toBeVisible();
  await page.getByRole("switch", { name: /Email the confirmation/ }).click(); // don't email in tests
  await page.getByRole("button", { name: "Create booking" }).click();
  await expect(page).toHaveURL(/\/admin\/jobs\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const id = page.url().split("/").pop()!;
  const job = await db.job.findUniqueOrThrow({ where: { id } });
  expect(job).toMatchObject({
    status: "CONFIRMED",
    subtotalCents: 15000,
    taxCents: 1950,
    totalCents: 16950,
    createdById: user.id,
  });
  const audit = await db.auditLog.findFirstOrThrow({
    where: { entityType: "Job", entityId: id, action: "CREATE" },
  });
  expect(audit.reason).toContain("Loyalty discount agreed by phone");
  await db.job.delete({ where: { id } });
});
