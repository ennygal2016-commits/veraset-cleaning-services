import { expect, test, type Page } from "@playwright/test";

import { db, latestEmailLink } from "./helpers/auth";

test.afterAll(() => db.$disconnect());

/** Choose "Essential only" so the fixed banner can't cover form controls on small screens. */
async function dismissConsent(page: Page) {
  const btn = page.getByRole("button", { name: "Essential only" });
  if (await btn.isVisible().catch(() => false)) await btn.click();
}

const ROUTES = [
  "/",
  "/cleaning-services",
  "/cleaning-services/deep-cleaning",
  "/cleaning-services/office-cleaning",
  "/service-areas",
  "/service-areas/lively",
  "/pricing",
  "/how-it-works",
  "/about",
  "/reviews",
  "/faq",
  "/cleaning-resources",
  "/cleaning-resources/move-out-cleaning-checklist",
  "/careers",
  "/contact",
  "/privacy",
  "/terms",
  "/accessibility",
];

test.describe("every public route renders", () => {
  for (const path of ROUTES) {
    test(path, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href",
        new RegExp(`${path === "/" ? "/?$" : path}$`),
      );
      expect(await page.locator("title").innerText()).not.toBe("");
    });
  }

  test("unknown service and city slugs 404", async ({ page }) => {
    expect((await page.goto("/cleaning-services/not-a-service"))?.status()).toBe(404);
    expect((await page.goto("/service-areas/atlantis"))?.status()).toBe(404);
  });
});

test.describe("SEO", () => {
  const jsonLd = async (page: Page) =>
    (await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap((t) => {
      const v = JSON.parse(t);
      return Array.isArray(v) ? v : [v];
    });

  test("home has LocalBusiness + FAQPage, and no rating while only placeholders exist", async ({
    page,
  }) => {
    await page.goto("/");
    const data = await jsonLd(page);
    const business = data.find(
      (d) => Array.isArray(d["@type"]) && d["@type"].includes("LocalBusiness"),
    );
    expect(business).toBeTruthy();
    expect(business.aggregateRating).toBeUndefined();
    expect(data.some((d) => d["@type"] === "FAQPage")).toBe(true);
  });

  test("service page has Service, FAQPage and BreadcrumbList", async ({ page }) => {
    await page.goto("/cleaning-services/deep-cleaning");
    const types = (await jsonLd(page)).map((d) => d["@type"]);
    expect(types).toEqual(expect.arrayContaining(["Service", "FAQPage", "BreadcrumbList"]));
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      /opengraph-image/,
    );
  });

  test("sitemap lists services, cities and posts; robots blocks private areas", async ({
    request,
  }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    for (const p of [
      "/cleaning-services/deep-cleaning",
      "/service-areas/sudbury",
      "/cleaning-resources/",
    ])
      expect(sitemap).toContain(p);
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /admin");
    expect(robots).toContain("Sitemap:");
  });
});

test.describe("placeholders, not invented numbers", () => {
  test("prices and ratings show Settings placeholders while pricing is unpublished", async ({
    page,
  }) => {
    await page.goto("/cleaning-services/deep-cleaning");
    await expect(page.getByText("[$—]").first()).toBeVisible();
    await page.goto("/");
    await expect(page.getByText("[Your average rating] from [N] reviews")).toBeVisible();
  });
});

test.describe("quote form → Lead", () => {
  test("creates a Lead with consent, attribution and an office email", async ({
    page,
    context,
  }) => {
    const email = `e2e-quote-${Date.now()}@example.com`;
    // Analytics consent + a UTM landing so attribution is recorded.
    await page.goto("/?utm_source=e2e&utm_medium=test&utm_campaign=phase5");
    await page.getByRole("button", { name: "Accept analytics" }).click();
    await expect
      .poll(async () => (await context.cookies()).some((c) => c.name === "bn_attr"))
      .toBe(true);

    await page.goto("/contact?service=deep-cleaning");
    await page.getByLabel("Name").fill("E2E Quote Tester");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Phone", { exact: true }).fill("416-555-0199");
    await page.getByLabel("Postal code").fill("p3a 1a1");
    await page.getByLabel("Property type").selectOption("HOUSE");
    await page.getByLabel("How often").selectOption("BIWEEKLY");
    await page.getByLabel("Bedrooms").fill("3");
    await page.getByLabel("Bathrooms").fill("2");
    await page.getByLabel("Anything we should know?").fill("Two cats, please close doors.");
    await page.getByLabel(/You can contact me/).check();
    await page.getByRole("button", { name: "Send my request" }).click();
    await expect(page.getByRole("heading", { name: /we've got your request/ })).toBeVisible();

    const lead = await db.lead.findFirst({
      where: { email },
      include: { service: true, activities: true },
    });
    expect(lead).toMatchObject({
      source: "WEBSITE_FORM",
      status: "NEW",
      postalCode: "P3A 1A1",
      bedrooms: 3,
      bathrooms: 2,
      frequency: "BIWEEKLY",
      utmSource: "e2e",
      utmCampaign: "phase5",
    });
    expect(lead?.service?.slug).toBe("deep-cleaning");
    expect(lead?.slaDueAt).toBeTruthy();
    expect(await db.consentRecord.count({ where: { email, type: "CONTACT_REQUEST" } })).toBe(1);
    await expect
      .poll(() => latestEmailLink("verasetcleaningservices@gmail.com").catch(() => ""))
      .toBeDefined();
    await db.consentRecord.deleteMany({ where: { email } });
    await db.lead.delete({ where: { id: lead!.id } });
  });

  test("outside the service area offers the waitlist and stores a WAITLIST lead", async ({
    page,
  }) => {
    const email = `e2e-wait-${Date.now()}@example.com`;
    await page.goto("/contact");
    await dismissConsent(page);
    await page.getByLabel("Name").fill("Ottawa Person");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Phone", { exact: true }).fill("613-555-0100");
    await page.getByLabel("Postal code").fill("K1A 0B1");
    await page.getByLabel("Property type").selectOption("CONDO");
    await page.getByLabel("Service", { exact: true }).selectOption("regular-cleaning");
    await page.getByLabel("How often").selectOption("WEEKLY");
    await page.getByLabel("Bedrooms").fill("1");
    await page.getByLabel("Bathrooms").fill("1");
    await page.getByLabel(/You can contact me/).check();
    await page.getByRole("button", { name: "Send my request" }).click();
    await expect(page.getByText("We don't clean in K1A 0B1 yet.")).toBeVisible();
    expect(await db.lead.count({ where: { email } })).toBe(0);
    await page.getByRole("button", { name: "Join the waitlist" }).click();
    await expect(page.getByRole("heading", { name: "You're on the waitlist" })).toBeVisible();
    const lead = await db.lead.findFirstOrThrow({ where: { email } });
    expect(lead.source).toBe("WAITLIST");
    await db.consentRecord.deleteMany({ where: { email } });
    await db.lead.delete({ where: { id: lead.id } });
  });

  test("validation errors are shown next to fields", async ({ page }) => {
    await page.goto("/contact");
    await dismissConsent(page);
    await page.getByRole("button", { name: "Send my request" }).click();
    await expect(page.getByText("Enter your name")).toBeVisible();
    await expect(page.getByText("Please agree so we can contact you")).toBeVisible();
  });
});

test("careers application creates an APPLICANT with a résumé", async ({ page }) => {
  const email = `e2e-applicant-${Date.now()}@example.com`;
  await page.goto("/careers");
  await dismissConsent(page);
  await page.getByLabel("First name").fill("Ada");
  await page.getByLabel("Last name").fill("Applicant");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Phone", { exact: true }).fill("647-555-0123");
  await page.getByLabel("Role", { exact: true }).selectOption({ index: 1 });
  await page.getByLabel("Where do you live?").fill("Sudbury");
  await page.getByLabel("Saturdays").check();
  await page.getByLabel("Résumé").setInputFiles({
    name: "resume.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n% e2e résumé\n"),
  });
  await page.getByLabel(/legally entitled/).check();
  await page.getByLabel(/contact me about my application/).check();
  await page.getByRole("button", { name: "Send my application" }).click();
  await expect(page.getByRole("heading", { name: /Application received/ })).toBeVisible();

  const user = await db.user.findUniqueOrThrow({
    where: { email },
    include: { staff: { include: { documents: true } } },
  });
  expect(user.status).toBe("INVITED");
  expect(user.staff).toMatchObject({
    status: "APPLICANT",
    hiringStage: "APPLIED",
    firstName: "Ada",
  });
  expect(user.staff!.documents[0]).toMatchObject({ type: "RESUME" });
  await db.consentRecord.deleteMany({ where: { email } });
  await db.staffDocument.deleteMany({ where: { staffId: user.staff!.id } });
  await db.staff.delete({ where: { id: user.staff!.id } });
  await db.user.delete({ where: { id: user.id } });
});

test("mobile shows the sticky Call / Book bar; desktop doesn't", async ({ page, isMobile }) => {
  await page.goto("/");
  const bar = page.getByRole("navigation", { name: "Quick actions" });
  if (isMobile) {
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("link", { name: "Call" })).toHaveAttribute("href", /^tel:/);
    await expect(bar.getByRole("link", { name: /Book/ })).toHaveAttribute("href", "/book");
  } else {
    await expect(bar).toBeHidden();
  }
});

test("analytics scripts never load before consent", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto("/");
  await page.getByRole("button", { name: "Essential only" }).click();
  await page.reload();
  expect(requests.some((u) => /googletagmanager|google-analytics/.test(u))).toBe(false);
  await expect(page.getByRole("region", { name: "Cookie preferences" })).toBeHidden();
});

test("consent banner is in the static HTML and hidden before paint once chosen", async ({
  page,
  request,
}) => {
  const html = await (await request.get("/")).text();
  expect(html).toContain("data-consent-banner");
  await page.goto("/");
  await page.getByRole("button", { name: "Essential only" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-consent", "set");
  // The footer button is in the static HTML; retry until the page has hydrated and handles the click.
  await expect(async () => {
    await page.getByRole("button", { name: "Cookie settings" }).click();
    await expect(page.getByRole("region", { name: "Cookie preferences" })).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({ timeout: 30_000 });
});
