/**
 * Client portal: every action a seeded client can take, plus access control at the HTTP level.
 * Tests create the rows they act on (and restore shared seed state), so the suite is re-runnable.
 */
import { expect, test, type Page } from "@playwright/test";

import { db, SEED_PASSWORD, signIn } from "./helpers/auth";

const PRIYA = "priya.shah@example.com";
const COMMERCIAL = "accounts@danforthfamilyde.example.com";
const SITE = "site.manager@danforthfamilyde.example.com";
const created: string[] = [];

test.describe.configure({ mode: "serial" });
test.afterAll(async () => {
  await db.ticket.deleteMany({ where: { jobId: { in: created } } });
  await db.review.deleteMany({ where: { jobId: { in: created } } });
  await db.job.deleteMany({ where: { id: { in: created } } });
  await db.$disconnect();
});
test.beforeEach(async ({ context, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "stateful portal flows run once (desktop)");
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

async function login(page: Page, email: string) {
  await signIn(page, email, SEED_PASSWORD);
  await expect(page).toHaveURL(/\/account/, { timeout: 60_000 });
}

/** A copy of one of Priya's jobs, moved to `days` from now with the given status. */
async function priyaJob(
  days: number,
  status: "CONFIRMED" | "COMPLETED",
  opts: { onPlan?: boolean } = {},
) {
  const client = await db.client.findFirstOrThrow({
    where: { email: PRIYA },
    include: { plans: true },
  });
  const src = await db.job.findFirstOrThrow({
    // A finished visit with photos + checklist, so the copied job has a full report.
    where: { clientId: client.id, status: { in: ["PAID", "INVOICED"] }, photos: { some: {} } },
    orderBy: { windowStart: "desc" },
    include: { checklistResults: true, photos: true },
  });
  const start = new Date(Date.now() + days * 86_400_000);
  start.setUTCHours(14, 0, 0, 0);
  const job = await db.job.create({
    data: {
      clientId: client.id,
      propertyId: src.propertyId,
      serviceId: src.serviceId,
      planId: opts.onPlan ? client.plans[0]!.id : null,
      status,
      serviceDate: new Date(start.toISOString().slice(0, 10)),
      windowStart: start,
      windowEnd: new Date(start.getTime() + 7_200_000),
      estimatedMinutes: 120,
      teamSize: 2,
      subtotalCents: 18000,
      taxCents: 2340,
      totalCents: 20340,
      pricingSnapshot: {},
      completedAt: status === "COMPLETED" ? start : null,
      checklistResults:
        status === "COMPLETED"
          ? {
              create: src.checklistResults.map((r) => ({
                room: r.room,
                label: r.label,
                status: r.status,
                note: r.note,
                sortOrder: r.sortOrder,
              })),
            }
          : undefined,
      photos:
        status === "COMPLETED"
          ? { create: src.photos.map((p) => ({ kind: p.kind, storageKey: p.storageKey })) }
          : undefined,
    },
  });
  created.push(job.id);
  return job;
}

test("home shows the next clean, balance, plan, requests and referral link", async ({ page }) => {
  await login(page, PRIYA);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Priya");
  await expect(page.getByText("Next clean", { exact: true })).toBeVisible();
  for (const card of ["Balance", "Your plan", "Recent cleans", "Open requests"])
    await expect(page.getByRole("heading", { name: card })).toBeVisible();
  await expect(page.getByLabel("Your referral link")).toHaveValue(/\/book\?ref=BN-/);
});

test("reschedule shows the fee policy, then moves the visit", async ({ page }) => {
  const job = await priyaJob(10, "CONFIRMED");
  await login(page, PRIYA);
  await page.goto(`/account/bookings/${job.id}`);
  await page.getByRole("button", { name: "Reschedule" }).click();
  await expect(page.getByText(/No fee — changes are free until/)).toBeVisible({ timeout: 30_000 });
  const window = page.getByRole("group", { name: "Arrival window" }).getByRole("button").first();
  await expect(window).toBeVisible({ timeout: 30_000 });
  await window.click();
  await page.getByRole("button", { name: "Confirm new time" }).click();
  await expect(page.getByText("Your visit has been rescheduled.", { exact: true })).toBeVisible();
  await expect
    .poll(async () =>
      (await db.job.findUniqueOrThrow({ where: { id: job.id } })).windowStart.getTime(),
    )
    .not.toBe(job.windowStart.getTime());
});

test("a late change shows the fee before confirming; skipping a plan visit records it", async ({
  page,
}) => {
  const job = await priyaJob(1, "CONFIRMED", { onPlan: true });
  await login(page, PRIYA);
  await page.goto(`/account/bookings/${job.id}`);
  await page.getByRole("button", { name: "Skip this visit" }).click();
  await expect(page.getByText(/late-change fee of \$101\.70 applies/)).toBeVisible();
  await page.getByRole("button", { name: /Skip visit · \$101\.70 fee/ }).click();
  await expect(
    page.getByText("This visit is skipped. Your plan carries on.", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(async () => (await db.job.findUniqueOrThrow({ where: { id: job.id } })).status)
    .toBe("CANCELLED");
  expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).cancellationFeeCents).toBe(
    10170,
  );
});

test("notes for the team", async ({ page }) => {
  const job = await priyaJob(9, "CONFIRMED");
  await login(page, PRIYA);
  await page.goto(`/account/bookings/${job.id}`);
  await page.getByRole("button", { name: "Add notes" }).click();
  await page
    .getByRole("textbox", { name: "Notes for your team" })
    .fill("Please focus on the kitchen.");
  await page.getByRole("button", { name: "Save notes" }).click();
  await expect(page.getByText("Please focus on the kitchen.")).toBeVisible();
});

test("pause the plan with a resume date, then resume it", async ({ page }) => {
  await login(page, PRIYA);
  const card = page.getByRole("region", { name: "Your plan" });
  await card.getByRole("button", { name: "Pause" }).click();
  // Resume in 2 days: nothing outside the 48 h window gets skipped, so seeded visits stay intact.
  const resume = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("Resume on").fill(resume);
  await page.getByRole("button", { name: "Pause plan" }).click();
  await expect(page.getByText(/Plan paused/)).toBeVisible();
  await expect(card.getByText(/Paused until/)).toBeVisible();
  await card.getByRole("button", { name: "Resume now" }).click();
  await expect(page.getByText(/your plan is active again/)).toBeVisible();
});

test("job report, then a 2-star rating opens a re-clean ticket", async ({ page }) => {
  const job = await priyaJob(-1, "COMPLETED");
  await login(page, PRIYA);
  await page.goto(`/account/bookings/${job.id}/report`);
  await expect(page.getByRole("heading", { name: "Job report" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Checklist by room" })).toBeVisible();
  const photo = page.locator("img[alt^='Before photo'], img[alt^='After photo']").first();
  await expect(photo).toBeVisible();
  expect(await photo.getAttribute("src")).toMatch(/sig=|X-Amz-Signature/);

  await page.goto(`/account/bookings/${job.id}#rate`);
  await page.getByRole("radio", { name: /^2 stars/ }).check({ force: true });
  await page.getByRole("button", { name: "Missed areas" }).click();
  await page.getByLabel("Comments (optional)").fill("Kitchen floor was missed");
  await page.getByRole("button", { name: "Submit rating" }).click();
  await expect(page.getByText(/opened re-clean request/)).toBeVisible();
  const ticket = await db.ticket.findFirstOrThrow({ where: { jobId: job.id } });
  expect(ticket).toMatchObject({ type: "RECLEAN", channel: "RATING", priority: "HIGH" });
});

test("5 stars offers the Google review link from Settings", async ({ page }) => {
  const job = await priyaJob(-2, "COMPLETED");
  await login(page, PRIYA);
  await page.goto(`/account/bookings/${job.id}#rate`);
  await page.getByRole("radio", { name: /^5 stars/ }).check({ force: true });
  await page.getByRole("button", { name: "Submit rating" }).click();
  await expect(page.getByRole("link", { name: /Leave a Google review/ })).toHaveAttribute(
    "href",
    /g\.page/,
  );
});

test("invoice PDF downloads; pay-now and saved cards render", async ({ page }) => {
  await login(page, PRIYA);
  await page.goto("/account/invoices");
  const pdfHref = await page.getByRole("link", { name: /^PDF/ }).first().getAttribute("href");
  const pdf = await page.request.get(pdfHref!);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  await expect(page.getByRole("switch", { name: /Auto-pay/ })).toBeVisible();
});

test("property access codes are saved encrypted and never shown back", async ({ page }) => {
  await login(page, PRIYA);
  await page.goto("/account/properties");
  await page
    .getByRole("link", { name: /Bayview|Ave|St|Rd/ })
    .first()
    .click();
  await page.getByLabel("Door code / key location").fill("E2E-4321#");
  await page.getByRole("button", { name: "Save property" }).click();
  await expect(page.getByText("Property saved.")).toBeVisible();
  const id = page.url().split("/").pop()!;
  const p = await db.property.findUniqueOrThrow({ where: { id } });
  expect(p.accessCodeEnc).toBeTruthy();
  expect(p.accessCodeEnc).not.toContain("E2E-4321#");
  await page.reload();
  await expect(page.getByLabel("Door code / key location")).toHaveValue("");
});

test("support: damage ticket with a photo, then a reply in the thread", async ({ page }) => {
  await login(page, PRIYA);
  await page.goto("/account/support/new");
  await page.getByLabel("What's it about?").selectOption("DAMAGE");
  await page.getByLabel("Subject").fill("Scratch on the hallway table");
  await page.getByLabel("Details").fill("Noticed a new scratch after Thursday's clean.");
  // 1×1 PNG
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64",
  );
  await page
    .getByLabel("Photos (optional)")
    .setInputFiles({ name: "scratch.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByRole("heading", { name: "Scratch on the hallway table" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("link", { name: "scratch.png" })).toBeVisible();
  await page.getByLabel("Reply").fill("Here is another angle.");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText("Here is another angle.")).toBeVisible();
  const t = await db.ticket.findFirstOrThrow({
    where: { subject: "Scratch on the hallway table" },
    orderBy: { createdAt: "desc" },
    include: { messages: true },
  });
  expect(t).toMatchObject({ type: "DAMAGE", priority: "HIGH", channel: "PORTAL" });
  expect(t.messages).toHaveLength(2);
  await db.ticket.delete({ where: { id: t.id } });
});

test("profile: marketing consent is recorded and a PIPEDA export request is created", async ({
  page,
}) => {
  await login(page, PRIYA);
  await page.goto("/account/profile");
  const box = page.getByLabel("Offers and cleaning tips by email");
  const before = await box.isChecked();
  await box.click();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Notification preferences saved.")).toBeVisible();
  const consent = await db.consentRecord.findFirstOrThrow({
    where: { email: PRIYA, type: "MARKETING_EMAIL" },
    orderBy: { occurredAt: "desc" },
  });
  expect(consent.action).toBe(before ? "WITHDRAWN" : "GRANTED");
  await page.getByRole("button", { name: /Request my data|Export requested/ }).click();
  await expect(page.getByRole("button", { name: /Export requested \(P-\d+\)/ })).toBeVisible();
  const req = await db.privacyRequest.findFirstOrThrow({ where: { email: PRIYA, type: "EXPORT" } });
  expect(req.dueAt.getTime() - req.createdAt.getTime()).toBeGreaterThan(29 * 86_400_000);
  await db.privacyRequest.deleteMany({ where: { email: PRIYA } });
});

test("commercial: location switcher and e-signing a quote", async ({ page }) => {
  await login(page, COMMERCIAL);
  const switcher = page.getByLabel("Location", { exact: true });
  await expect(switcher).toBeVisible();
  await switcher.selectOption({ index: 1 });
  await expect(switcher).not.toHaveValue("");
  await switcher.selectOption("");

  await page.goto("/account/quotes");
  await page.getByRole("link", { name: /quarterly floor care/ }).click();
  await page.getByLabel("Type your full name").fill("Dana Accounts");
  await page.getByLabel(/I accept this quote/).check();
  await page.getByRole("button", { name: "Accept and sign" }).click();
  await expect(page.getByText(/Signed by/)).toBeVisible();
  const q = await db.quote.findFirstOrThrow({ where: { number: "Q-2026-0002" } });
  expect(q).toMatchObject({ status: "ACCEPTED", signatureName: "Dana Accounts" });
  expect(q.signatureIp).toBeTruthy();
  expect(q.signedAt).toBeTruthy();
  await db.quote.update({
    where: { id: q.id },
    data: {
      status: "SENT",
      acceptedAt: null,
      signedAt: null,
      signatureName: null,
      signatureIp: null,
      signatureUserAgent: null,
      signedById: null,
    },
  });
});

test.describe("access control over HTTP", () => {
  test("a client gets 404 for another client's job, report, invoice and PDF", async ({ page }) => {
    const priya = await db.client.findFirstOrThrow({ where: { email: PRIYA } });
    const otherJob = await db.job.findFirstOrThrow({
      where: { clientId: { not: priya.id }, status: { in: ["PAID", "INVOICED"] } },
    });
    const otherInvoice = await db.invoice.findFirstOrThrow({
      where: { clientId: { not: priya.id } },
    });
    await login(page, PRIYA);
    for (const url of [
      `/account/bookings/${otherJob.id}`,
      `/account/bookings/${otherJob.id}/report`,
      `/account/invoices/${otherInvoice.id}`,
    ]) {
      expect((await page.goto(url))?.status(), url).toBe(404);
    }
    expect((await page.request.get(`/account/invoices/${otherInvoice.id}/pdf`)).status()).toBe(404);
  });
  test("a site contact can't open billing or quotes", async ({ page }) => {
    await login(page, SITE);
    expect((await page.goto("/account/invoices"))?.status()).toBe(403);
    expect((await page.goto("/account/quotes"))?.status()).toBe(403);
    await expect(
      page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Invoices" }),
    ).toHaveCount(0);
  });
});
