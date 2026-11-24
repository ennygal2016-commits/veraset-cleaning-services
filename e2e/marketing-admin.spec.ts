/**
 * Phase 18 "done when": the office publishes a new city page from admin and it's live on the site;
 * a client unsubscribes with one click and is excluded from a campaign sent from admin. Also: the
 * redirect manager issues a 301, and axe on the editor screens. (The referral credit after the
 * friend's first paid clean is covered end to end in marketing.int.test.ts.)
 */
import { createHmac } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { createUser, db, signIn, totpFor } from "./helpers/auth";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "Admin CMS runs on desktop"),
);

const tag = `e2emkt${Date.now()}`;
const city = { name: `Whitby ${tag}`, slug: `whitby-${tag}` };
const clientIds: string[] = [];
const redirectFrom = `/old-${tag}`;

test.afterAll(async () => {
  const campaigns = await db.campaign.findMany({
    where: { name: { contains: tag } },
    select: { id: true },
  });
  await db.campaignRecipient.deleteMany({
    where: { campaignId: { in: campaigns.map((c) => c.id) } },
  });
  await db.campaign.deleteMany({ where: { id: { in: campaigns.map((c) => c.id) } } });
  await db.job.deleteMany({ where: { clientId: { in: clientIds } } });
  await db.consentRecord.deleteMany({ where: { clientId: { in: clientIds } } });
  await db.consentRecord.deleteMany({ where: { email: { contains: tag } } });
  await db.client.deleteMany({ where: { id: { in: clientIds } } });
  await db.city.deleteMany({ where: { slug: city.slug } });
  await db.redirect.deleteMany({ where: { fromPath: redirectFrom } });
  await db.$disconnect();
});

/** Same signed token as services/marketing/consent.ts (which is server-only). */
const unsubscribeToken = (contactId: string) =>
  `${contactId}.${createHmac("sha256", process.env.AUTH_SECRET!).update(`unsubscribe:${contactId}`).digest("base64url").slice(0, 32)}`;

async function office(page: Page) {
  const user = await createUser("OFFICE_MANAGER", { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
}

async function axe(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .exclude("nextjs-portal")
    .analyze();
  const summary = violations.map((v) => ({
    label,
    id: v.id,
    targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
  }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

/** A one-time client last cleaned 120 days ago, with (or without) marketing consent. */
async function oneTimeClient(first: string, consent: boolean) {
  const email = `${first.toLowerCase()}.${tag}@example.com`;
  const service = await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" } });
  const day = new Date(Date.now() - 120 * 86_400_000);
  const ymd = day.toISOString().slice(0, 10);
  const c = await db.client.create({
    data: {
      displayName: `${first} ${tag}`,
      email,
      tags: [tag],
      contacts: { create: { firstName: first, email, isPrimary: true, marketingEmail: consent } },
      properties: {
        create: { line1: `1 ${first} St`, city: "Sudbury", postalCode: "P3A 1A1", fsa: "P3A" },
      },
    },
    include: { contacts: true, properties: true },
  });
  clientIds.push(c.id);
  if (consent)
    await db.consentRecord.create({
      data: {
        type: "MARKETING_EMAIL",
        action: "GRANTED",
        clientId: c.id,
        contactId: c.contacts[0]!.id,
        email,
        source: "e2e",
        wording: "test",
      },
    });
  await db.job.create({
    data: {
      clientId: c.id,
      propertyId: c.properties[0]!.id,
      serviceId: service.id,
      status: "PAID",
      serviceDate: new Date(`${ymd}T00:00:00Z`),
      windowStart: new Date(`${ymd}T14:00:00Z`),
      windowEnd: new Date(`${ymd}T16:00:00Z`),
      estimatedMinutes: 120,
      subtotalCents: 15000,
      totalCents: 16950,
      taxCents: 1950,
      pricingSnapshot: {},
    },
  });
  return c;
}

test("publish a new city page from admin and see it live", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await office(page);
  await page.goto("/admin/marketing/cities/new");
  await page.getByLabel("City name").fill(city.name);
  await expect(page.getByLabel("Address")).toHaveValue(city.slug);
  await page.getByLabel("Intro").fill(`House and office cleaning across ${city.name}.`);
  await page.getByLabel("Neighbourhoods (comma separated)").fill("Brooklin, Port Whitby");
  const editor = page.getByRole("textbox", { name: "Content" });
  await editor.click();
  await page.keyboard.type("Trusted local cleaners in every corner of town.");
  await page.getByLabel("SEO title").fill(`Cleaning Services in ${city.name}`);
  await expect(page.getByTestId("snippet-preview")).toContainText(`service-areas › ${city.slug}`);

  // Draft first: the public page doesn't exist yet.
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/admin\/marketing\/cities\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const visitor = await browser.newPage();
  expect((await visitor.goto(`/service-areas/${city.slug}`))!.status()).toBe(404);

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published — the live page is updated")).toBeVisible({
    timeout: 30_000,
  });
  await axe(page, "city editor");

  const res = await visitor.goto(`/service-areas/${city.slug}`);
  expect(res!.status()).toBe(200);
  await expect(visitor.getByRole("heading", { level: 1 })).toContainText(city.name);
  await expect(visitor.getByText("Brooklin")).toBeVisible();
  await expect(visitor.getByText("Trusted local cleaners in every corner of town.")).toBeVisible();
  await visitor.goto("/service-areas");
  await expect(visitor.getByRole("link", { name: new RegExp(city.name) }).first()).toBeVisible();
  await visitor.close();
});

test("redirect manager: an old URL 301s to the new city page", async ({ page }) => {
  await office(page);
  await page.goto("/admin/marketing/redirects");
  await page.getByLabel("Old path").fill(redirectFrom);
  await page.getByLabel("Redirect to").fill(`/service-areas/${city.slug}`);
  await page.getByRole("button", { name: "Add redirect" }).click();
  await expect(page.locator(`[data-redirect="${redirectFrom}"]`)).toBeVisible();
  await expect
    .poll(
      async () => {
        const r = await page.request.get(redirectFrom, { maxRedirects: 0 });
        return `${r.status()} ${r.headers().location ?? ""}`;
      },
      { timeout: 30_000 },
    )
    .toMatch(new RegExp(`^301 .*/service-areas/${city.slug}$`));
});

test("an unsubscribed client is excluded from a campaign", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const keep = await oneTimeClient("Keira", true);
  const leaving = await oneTimeClient("Lena", true);
  await oneTimeClient("Nora", false);

  // Lena unsubscribes from a campaign link: signed, no sign-in, one button.
  const visitor = await browser.newPage();
  await visitor.goto(`/unsubscribe/${unsubscribeToken(leaving.contacts[0]!.id)}`);
  await visitor.getByRole("button", { name: "Unsubscribe" }).click();
  await expect(visitor.getByText(/won.t receive marketing email/)).toBeVisible({ timeout: 30_000 });
  await visitor.close();
  expect(
    (await db.contact.findUniqueOrThrow({ where: { id: leaving.contacts[0]!.id } })).marketingEmail,
  ).toBe(false);

  await office(page);
  await page.goto("/admin/marketing/campaigns/new");
  await page.getByLabel("Campaign name (internal)").fill(`Win back ${tag}`);
  await page.getByLabel("Subject line").fill("We miss you, {{contact.firstName}}");
  await page.getByLabel("Client tags (comma separated, any match)").fill(tag);
  await page.getByLabel("Client tags (comma separated, any match)").blur();
  const preview = page.getByTestId("audience-preview");
  await expect(preview.locator("[data-count]")).toHaveAttribute("data-count", "1", {
    timeout: 30_000,
  });
  await expect(preview).toContainText("2 more match");
  await axe(page, "campaign editor");

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(page.getByRole("table", { name: "Campaign recipients" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator(`[data-recipient="${keep.email}"]`)).toBeVisible();
  await expect(page.locator(`[data-recipient="${leaving.email}"]`)).toHaveCount(0);
  const campaign = await db.campaign.findFirstOrThrow({
    where: { name: `Win back ${tag}` },
    include: { recipients: true },
  });
  expect(campaign.status).toBe("SENT");
  expect(campaign.recipients.map((r) => r.email)).toEqual([keep.email]);
});
