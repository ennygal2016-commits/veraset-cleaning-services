/**
 * Leads & quotes (Phase 9 "done when"): a New lead is worked through the pipeline, quoted
 * bi-weekly, the quote is accepted and e-signed by the client in the portal, and the lead is Won
 * with an active client, a recurring plan and its jobs. Also: keyboard drag-and-drop, Lost needs
 * a reason, table + CSV export, and SLA breaches on the dashboard.
 */
import { expect, test, type Page } from "@playwright/test";

import { createUser, db, latestEmailLink, signIn, totpFor } from "./helpers/auth";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "CRM flows run on desktop"),
);

const tag = `e2e${Date.now()}`;
const email = `quinn.${tag}@example.com`;
const leadIds: string[] = [];

async function makeLead(first: string, data: Record<string, unknown> = {}) {
  const service = await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" } });
  const lead = await db.lead.create({
    data: {
      source: "WEBSITE_FORM",
      firstName: first,
      lastName: tag,
      email: `${first.toLowerCase()}.${tag}@example.com`,
      phone: "4165550123",
      propertyType: "HOUSE",
      serviceId: service.id,
      postalCode: "P3A 1A1",
      bedrooms: 3,
      bathrooms: 2,
      frequency: "BIWEEKLY",
      slaDueAt: new Date(Date.now() + 2 * 3_600_000),
      estimatedValueCents: 18000,
      ...data,
    },
  });
  leadIds.push(lead.id);
  return lead;
}

async function office(page: Page) {
  const user = await createUser("OFFICE_MANAGER", { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
  return user;
}

test.afterAll(async () => {
  const leads = await db.lead.findMany({
    where: { id: { in: leadIds } },
    select: { clientId: true },
  });
  const clientIds = leads.map((l) => l.clientId).filter((x): x is string => Boolean(x));
  await db.job.deleteMany({ where: { clientId: { in: clientIds } } });
  await db.recurringPlan.deleteMany({ where: { clientId: { in: clientIds } } });
  await db.quote.deleteMany({ where: { leadId: { in: leadIds } } });
  await db.lead.deleteMany({ where: { id: { in: leadIds } } });
  await db.client.deleteMany({ where: { id: { in: clientIds } } });
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
});

test("board: columns with totals, keyboard drag to Contacted, Lost needs a reason", async ({
  page,
}) => {
  const a = await makeLead("Kara");
  const b = await makeLead("Lou");
  await office(page);
  await page.goto(`/admin/leads?q=${tag}`);
  const newCol = page.locator('[data-column="NEW"]');
  await expect(newCol.getByRole("link", { name: `Kara ${tag}` })).toBeVisible();
  await expect(newCol.locator("[data-count]")).toHaveText("2");
  await expect(newCol.locator("[data-value]")).toHaveText("$360");
  await expect(newCol.getByText(/Reply in/).first()).toBeVisible();

  // Keyboard drag: pick up, one column right, drop.
  const handle = page.getByRole("button", { name: `Drag Kara ${tag}` });
  await handle.focus();
  await page.keyboard.press("Space");
  await expect(page.getByText("Over New.")).toBeAttached(); // columns measured
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Over Contacted.")).toBeAttached();
  await page.keyboard.press("Space");
  await expect(
    page.locator('[data-column="CONTACTED"]').getByRole("link", { name: `Kara ${tag}` }),
  ).toBeVisible();
  await expect
    .poll(async () => (await db.lead.findUniqueOrThrow({ where: { id: a.id } })).status)
    .toBe("CONTACTED");
  expect(
    (await db.lead.findUniqueOrThrow({ where: { id: a.id } })).firstRespondedAt,
  ).not.toBeNull();

  // Lost via the stage menu: the dialog insists on a reason.
  await page.getByLabel(`Move Lou ${tag} to stage`).selectOption("LOST", { force: true });
  const dialog = page.getByRole("dialog", { name: `Mark Lou ${tag} as lost` });
  await dialog.getByRole("button", { name: "Mark as lost" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose a reason");
  await dialog.getByLabel("No response").check();
  await dialog.getByRole("button", { name: "Mark as lost" }).click();
  await expect(
    page.locator('[data-column="LOST"]').getByRole("link", { name: `Lou ${tag}` }),
  ).toBeVisible();
  await expect
    .poll(async () => (await db.lead.findUniqueOrThrow({ where: { id: b.id } })).lostReason)
    .toBe("No response");
});

test("New → Won: call, quote, client e-signs in the portal, client + recurring jobs created", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000); // two browsers, a dozen routes: over a minute on a cold dev server
  const lead = await makeLead("Quinn", { email, addressLine1: "12 Test Ave", city: "Sudbury" });
  await office(page);
  await page.goto(`/admin/leads/${lead.id}`);
  await expect(page).toHaveURL(new RegExp(`lead=${lead.id}`));
  const drawer = page.getByRole("dialog", { name: `Quinn ${tag}` });
  await expect(drawer.getByRole("heading", { name: `Quinn ${tag}` })).toBeVisible();

  // Log a call (first response) and add a follow-up task
  await drawer.getByLabel("Call notes").fill("Wants bi-weekly, 3 bed 2 bath, has a cat.");
  await drawer.getByRole("button", { name: "Log call" }).click();
  await expect(drawer.getByText("Connected — Wants bi-weekly")).toBeVisible();
  await drawer.getByRole("tab", { name: "Task" }).click();
  await drawer.getByRole("textbox", { name: "Task", exact: true }).fill("Send quote");
  await drawer.getByRole("button", { name: "Add task" }).click();
  await expect(drawer.getByText("Send quote", { exact: true })).toBeVisible();

  // Quote from blank
  await drawer.getByRole("tab", { name: "Quote" }).click();
  await drawer.getByRole("button", { name: "Create quote" }).click();
  await expect(page).toHaveURL(/\/admin\/leads\/quotes\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const quoteId = page.url().split("/").pop()!;
  await page.getByLabel("Frequency").selectOption("BIWEEKLY");
  const start = new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("First visit").fill(start);
  await page.getByLabel("Line 1 unit price in dollars").fill("160");
  await page.getByLabel("Add a line").selectOption("custom");
  await page.getByLabel("Line 2 description").fill("Inside the fridge");
  await page.getByLabel("Line 2 unit price in dollars").fill("40");
  await page.getByLabel("Line 2 is optional").check();
  await expect(page.locator("[data-total]")).toHaveText("$180.80"); // 160 + 13% HST
  await page.getByRole("button", { name: /Send to/ }).click();
  await expect(page.getByText(`Quote sent to ${email}`)).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(async () => (await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status)
    .toBe("QUOTE_SENT");
  expect(await latestEmailLink(email)).toContain(`/account/quotes/${quoteId}`);

  // The client signs in by magic link and accepts in the portal, ticking the optional item.
  const ctx = await browser.newContext();
  const client = await ctx.newPage();
  await client.goto(`/login?callbackUrl=${encodeURIComponent(`/account/quotes/${quoteId}`)}`);
  await client.getByLabel("Email").fill(email);
  await client.getByRole("button", { name: "Email me a sign-in link" }).click();
  // Let the form's own redirect finish first, or opening the link races it (ERR_ABORTED on a cold dev server).
  await expect(client).toHaveURL(/\/login\/check-email/, { timeout: 90_000 });
  let link = "";
  await expect
    .poll(async () => (link = await latestEmailLink(email)), { timeout: 20_000 })
    .toContain("callback");
  await client.goto(link);
  await expect(client).toHaveURL(new RegExp(`/account/quotes/${quoteId}`), { timeout: 60_000 });
  await client.getByRole("checkbox", { name: /Inside the fridge/ }).check();
  await expect(client.getByRole("button", { name: "Accept and sign · $226" })).toBeVisible(); // 200 + 13%
  await client.getByLabel("Type your full name").fill("Quinn Tester");
  await client.getByLabel(/I accept this quote/).check();
  await client.getByRole("button", { name: /Accept and sign/ }).click();
  await expect(client.getByText("Signed by")).toBeVisible({ timeout: 30_000 });
  await ctx.close();

  const won = await db.lead.findUniqueOrThrow({
    where: { id: lead.id },
    include: { client: true },
  });
  expect(won.status).toBe("WON");
  expect(won.client?.status).toBe("ACTIVE");
  const plan = await db.recurringPlan.findFirstOrThrow({
    where: { quoteId },
    include: { jobs: { orderBy: { serviceDate: "asc" } } },
  });
  expect(plan.frequency).toBe("BIWEEKLY");
  expect(plan.jobs.length).toBeGreaterThanOrEqual(4);
  expect(plan.jobs[0]!.totalCents).toBe(22600);

  // Office sees the conversion on the quote and the lead in Won
  await page.reload();
  await expect(page.getByText(/Converted: .* is active with a recurring plan/)).toBeVisible();
  await page.goto(`/admin/leads?q=${tag}`);
  await expect(
    page.locator('[data-column="WON"]').getByRole("link", { name: `Quinn ${tag}` }),
  ).toBeVisible();
});

test("table view filters and CSV export", async ({ page }) => {
  await office(page);
  await page.goto(`/admin/leads?view=table&q=${tag}&source=WEBSITE_FORM`);
  await expect(page.getByRole("table").getByRole("link", { name: `Quinn ${tag}` })).toBeVisible();
  const res = await page.request.get(`/admin/leads/export?q=${tag}`);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/csv");
  const csv = await res.text();
  expect(csv).toContain('"Lead #","Name"');
  expect(csv).toContain(`Quinn ${tag}`);
});

test("a lead past its response SLA is flagged on the dashboard and links to the lead", async ({
  page,
}) => {
  const late = await makeLead("Sam", { slaDueAt: new Date(Date.now() - 3 * 3_600_000) });
  await office(page);
  const item = page
    .getByRole("region", { name: "Needs attention" })
    .getByRole("link", { name: new RegExp(`Lead not contacted · L-${late.number}`) });
  await expect(item)
    .toBeVisible({ timeout: 70_000 })
    .catch(async () => {
      // Dashboard data is cached for 60 s: reload once the cache has moved on.
      await page.waitForTimeout(61_000);
      await page.reload();
      await expect(item).toBeVisible();
    });
  await item.click();
  await expect(page).toHaveURL(new RegExp(`lead=${late.id}`), { timeout: 30_000 }); // redirect via /admin/leads/{id}
  await expect(page.getByRole("dialog").getByText(/SLA breached/)).toBeVisible();
});
