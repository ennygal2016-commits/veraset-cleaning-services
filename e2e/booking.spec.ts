import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { db } from "./helpers/auth";

test.afterAll(() => db.$disconnect());

const STRIPE = Boolean(
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY && process.env.STRIPE_SECRET_KEY,
);
const uniqueEmail = (tag: string) => `book-${tag}-${Date.now()}@example.com`;

// Pre-set "essential only" consent so the fixed banner never covers wizard buttons.
test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([
    {
      name: "bn_consent",
      value: encodeURIComponent(
        JSON.stringify({ v: 1, analytics: false, ts: new Date().toISOString() }),
      ),
      url: baseURL!,
    },
  ]);
});

/** Steps 1–3 for a 2-bed, 1-bath bi-weekly regular clean with one extra; returns the shown total. */
async function toDetails(page: Page) {
  await page.goto("/book?postal=p3a1a1");
  await expect(page.getByRole("heading", { name: "Tell us about your home" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText("P3A 1A1", { exact: true })).toBeVisible();
  await expect(page.getByText("Total per visit")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Choose your plan" })).toBeVisible();
  await page.getByRole("button", { name: /Bi-weekly/ }).click();
  await page.getByRole("button", { name: /Inside fridge/ }).click();
  await expect(page.getByText("Add-ons (1)")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: /Pick a day/ })).toBeVisible();
  const windows = page.locator("fieldset button[aria-pressed]"); // arrival-window cards
  await expect(windows.first()).toBeVisible({ timeout: 30_000 });
  await windows.first().click();
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Your details" })).toBeVisible();
  // The big amount next to "First visit" / "Total per visit" — what this booking charges. (Near midnight the
  // first visit can carry a next-day surcharge, and "Then $X per visit" shows the later price.)
  const total = page
    .locator("aside [aria-live=polite]")
    .filter({ hasText: /First visit|Total per visit|^Total/ })
    .getByText(/^\$[\d,.]+$/);
  return (await total.first().textContent())!;
}

async function fillDetails(page: Page, email: string) {
  await page.getByLabel("First name").fill("Bea");
  await page.getByLabel("Last name").fill("Booker");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Mobile phone").fill("416 555 0123");
  await page.getByLabel("Street address").fill("12 Booking Ave");
  await page.getByLabel("How will the team get in?").selectOption("DOOR_CODE");
  await page.getByLabel("Code or key location").fill("1234#");
  await page.getByLabel(/I agree to the/).check();
}

async function outboxFor(to: string, timeoutMs = 20_000) {
  const dir = path.join(process.cwd(), ".outbox");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const files = (await readdir(dir).catch(() => [] as string[])).filter((f) =>
      f.endsWith(".json"),
    );
    for (const f of files.sort().reverse()) {
      const msg = JSON.parse(await readFile(path.join(dir, f), "utf8")) as {
        to: string;
        subject?: string;
        tag?: string;
        attachments?: { filename: string; content: string }[];
      };
      if (msg.to === to && msg.tag === "booking-confirmed") return msg;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`No booking confirmation for ${to}`);
}

test.describe("booking wizard", () => {
  test("live price recalculates and state survives a refresh", async ({ page }) => {
    await page.goto("/book?postal=P3A1A1");
    const total = page
      .locator("aside")
      .getByText(/^\$[\d,.]+$/)
      .last();
    await expect(total).toBeVisible({ timeout: 60_000 });
    const before = await total.textContent();
    await page.getByRole("button", { name: "Increase bedrooms" }).click();
    await expect(total).not.toHaveText(before!);
    await expect(page).toHaveURL(/beds=3/);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/step=2/);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Choose your plan" })).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.locator("aside")).toContainText("3 bed");
  });

  test("outside every zone offers the waitlist and creates a WAITLIST lead", async ({ page }) => {
    const email = uniqueEmail("waitlist");
    await page.goto("/book");
    await page.getByLabel("Postal code").fill("H2X 1Y4");
    await page.getByRole("button", { name: "Check my area" }).click();
    await expect(page.getByText(/We don.t serve H2X 1Y4 yet/)).toBeVisible();
    await page.getByLabel("First name").fill("Wendy");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Join the waitlist" }).click();
    await expect(page.getByText(/You.re on the list/)).toBeVisible();
    const lead = await db.lead.findFirstOrThrow({ where: { email } });
    expect(lead).toMatchObject({ status: "WAITLIST", source: "WAITLIST", postalCode: "H2X 1Y4" });
  });

  test("validation errors on the details step", async ({ page }) => {
    await toDetails(page);
    await page.getByRole("button", { name: /Book my clean/ }).click();
    await expect(page.getByText("Enter your first name")).toBeVisible();
    await expect(page.getByText("Please accept the booking terms")).toBeVisible();
  });

  test("books a bi-weekly clean end to end", async ({ page }) => {
    test.skip(STRIPE, "covered by the Stripe test-card test when keys are configured");
    const email = uniqueEmail("biweekly");
    const shown = await toDetails(page);
    await fillDetails(page, email);
    await page.getByRole("button", { name: /Book my clean/ }).click();
    await expect(page.getByRole("heading", { name: "You're booked!" })).toBeVisible({
      timeout: 60_000,
    });

    const job = await db.job.findFirstOrThrow({
      where: { client: { email } },
      include: { plan: true, property: true, addOns: true },
    });
    expect(job.status).toBe("CONFIRMED");
    expect(job.frequency).toBe("BIWEEKLY");
    expect(`$${(job.totalCents / 100).toFixed(2).replace(/\.00$/, "")}`).toBe(shown);
    expect(job.totalCents).toBe(
      job.subtotalCents + job.surchargeCents - job.discountCents + job.taxCents,
    );
    expect(job.plan?.rrule).toMatch(/^FREQ=WEEKLY;INTERVAL=2;BYDAY=/);
    expect(job.addOns).toHaveLength(1);
    expect(job.property.accessCodeEnc).toBeTruthy();
    expect(job.property.accessCodeEnc).not.toContain("1234#");

    const mail = await outboxFor(email);
    expect(mail.subject).toMatch(/^You're booked/);
    expect(mail.attachments?.[0]?.content).toContain("RRULE:FREQ=WEEKLY;INTERVAL=2");
    const ics = await page.request.get(
      (await page.getByRole("link", { name: "Add to calendar" }).getAttribute("href"))!,
    );
    expect(ics.headers()["content-type"]).toContain("text/calendar");
  });
});

test.describe("Stripe test cards", () => {
  test.skip(
    !STRIPE,
    "set NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY and STRIPE_SECRET_KEY (test mode) to run",
  );

  async function card(page: Page, number: string) {
    const frame = page.frameLocator('iframe[title*="Secure payment input frame"]').first();
    await frame.locator('[name="number"]').fill(number);
    await frame.locator('[name="expiry"]').fill("12 / 34");
    await frame.locator('[name="cvc"]').fill("123");
    const postal = frame.locator('[name="postalCode"]');
    if (await postal.isVisible().catch(() => false)) await postal.fill("P3A 1A1");
  }

  test("4242 4242 4242 4242 saves the card and confirms the booking", async ({ page }) => {
    const email = uniqueEmail("stripe-ok");
    await toDetails(page);
    await fillDetails(page, email);
    await card(page, "4242424242424242");
    await page.getByRole("button", { name: /Book my clean/ }).click();
    await expect(page.getByRole("heading", { name: "You're booked!" })).toBeVisible({
      timeout: 90_000,
    });
    const job = await db.job.findFirstOrThrow({
      where: { client: { email } },
      include: { client: true },
    });
    expect(job.status).toBe("CONFIRMED");
    expect(job.stripeSetupIntentId).toMatch(/^seti_/);
    expect(job.client.stripeCustomerId).toMatch(/^cus_/);
  });

  test("a declined card shows the error and keeps the booking unconfirmed", async ({ page }) => {
    const email = uniqueEmail("stripe-declined");
    await toDetails(page);
    await fillDetails(page, email);
    await card(page, "4000000000000002");
    await page.getByRole("button", { name: /Book my clean/ }).click();
    await expect(page.getByRole("alert").filter({ hasText: /declined/i })).toBeVisible({
      timeout: 90_000,
    });
    const job = await db.job.findFirstOrThrow({ where: { client: { email } } });
    expect(job.status).toBe("REQUESTED");
  });
});
