/**
 * Phase 15 "done when", desktop: a simulated Twilio webhook (inbound SMS from a client's mobile)
 * opens a ticket; in the three-pane inbox the office replies by SMS, links the visit, books a
 * non-billable re-clean and resolves it. Also: checklist editor (reorder + photo-required), quality
 * screens, support settings, the website chat widget, and axe (WCAG 2.1 AA) on each screen.
 * Needs a fresh `pnpm db:seed`.
 */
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
    .exclude("nextjs-portal")
    .analyze();
  const summary = violations.map((v) => ({
    label,
    id: v.id,
    help: v.help,
    targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
  }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

async function officeLogin(page: Page) {
  const user = await createUser("OFFICE_MANAGER", { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
}

const e164 = (p: string) => `+1${p.replace(/\D/g, "").slice(-10)}`;

test("inbound SMS → ticket → reply by SMS → book re-clean → resolve", async ({ page, request }) => {
  test.setTimeout(300_000);
  // A client with a mobile number and a finished visit, and no open SMS conversation yet.
  const contact = await db.contact.findFirstOrThrow({
    where: {
      isPrimary: true,
      deletedAt: null,
      phone: { not: null },
      client: {
        status: "ACTIVE",
        deletedAt: null,
        jobs: { some: { status: { in: ["COMPLETED", "INVOICED", "PAID"] }, isReclean: false } },
        tickets: { none: { channel: "SMS" } },
      },
    },
    select: { phone: true, firstName: true, clientId: true },
  });
  const from = e164(contact.phone!);
  const tag = `e2e${Date.now()}`;
  const res = await request.post("/api/webhooks/twilio/sms", {
    form: {
      From: from,
      To: "+16475550100",
      Body: `Hi, the bathroom mirror was missed today (${tag})`,
      MessageSid: `SM${tag}`,
      NumMedia: "0",
    },
    timeout: 120_000,
  });
  expect(res.status()).toBe(200);
  const ticket = await db.ticket.findFirstOrThrow({
    where: { contactPhone: from },
    orderBy: { createdAt: "desc" },
  });
  expect(ticket).toMatchObject({ channel: "SMS", clientId: contact.clientId, status: "OPEN" });

  await officeLogin(page);
  await page.goto("/admin/support", { timeout: 120_000 });
  await page.locator(`[data-ticket="${ticket.number}"]`).click();
  const thread = page.getByTestId("ticket-thread");
  await expect(thread).toContainText(tag, { timeout: 30_000 });
  await axe(page, "inbox with a ticket open");

  // Reply by SMS from the business number.
  await page.getByRole("tab", { name: "SMS" }).click();
  await page
    .getByLabel("SMS", { exact: true })
    .fill(`Sorry ${contact.firstName}, we'll send the team back.`);
  await page.getByRole("button", { name: "Send SMS" }).click();
  await expect(page.getByText("Text sent")).toBeVisible({ timeout: 30_000 });
  await expect(thread.locator('[data-message-kind="team"]').last()).toContainText(
    "we'll send the team back",
  );
  expect(
    await db.ticketMessage.count({
      where: { ticketId: ticket.id, authorType: "OFFICE", channel: "SMS", toAddress: from },
    }),
  ).toBe(1);

  // Link the visit, then book the re-clean from the ticket.
  const visit = page.getByRole("combobox", { name: "Visit", exact: true });
  await visit.selectOption({ index: 1 });
  await expect(page.getByText("Ticket updated")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Book re-clean" }).click();
  const dialog = page.getByRole("dialog", { name: "Book a re-clean" });
  await dialog.getByLabel(/Reason/).fill("Goodwill, client is a regular");
  await dialog.getByRole("button", { name: "Book re-clean" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText(/^Re-clean J-\d+ ·/)).toBeVisible({ timeout: 30_000 });
  const after = await db.ticket.findUniqueOrThrow({
    where: { id: ticket.id },
    include: { recleanJob: true },
  });
  expect(after.recleanJob).toMatchObject({
    isReclean: true,
    billable: false,
    recleanOfId: after.jobId,
  });

  await page.getByRole("button", { name: "Resolve" }).click();
  await expect(page.getByText("Ticket resolved")).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByTestId("ticket-thread").locator("..").locator('[data-status="resolved"]'),
  ).toBeVisible();
  expect((await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe("RESOLVED");
});

test("checklist editor, quality screens and support settings", async ({ page }) => {
  test.setTimeout(300_000);
  await officeLogin(page);
  const template = await db.checklistTemplate.findFirstOrThrow({
    where: { propertyId: null, deletedAt: null, defaultFor: { some: {} } },
    include: { items: { orderBy: { sortOrder: "asc" } } },
  });
  await page.goto(`/admin/quality/checklists/${template.id}`, { timeout: 120_000 });
  const [a, b] = template.items;
  // Keyboard-friendly reorder: move the second task of the first room above the first.
  await page.getByRole("button", { name: `Move ${b!.label} up` }).click();
  await page
    .locator(`[data-task="${a!.label}"]`)
    .locator("label")
    .filter({ hasText: "Photo" })
    .click();
  await page.getByRole("button", { name: "Save checklist" }).click();
  await expect(page.getByText(/Checklist saved/)).toBeVisible({ timeout: 30_000 });
  const saved = await db.checklistItem.findMany({
    where: { templateId: template.id },
    orderBy: { sortOrder: "asc" },
  });
  expect(saved.slice(0, 2).map((i) => i.id)).toEqual([b!.id, a!.id]);
  expect(saved.find((i) => i.id === a!.id)!.requiresPhoto).toBe(!a!.requiresPhoto);
  await axe(page, "checklist editor");

  for (const [path, heading] of [
    ["/admin/quality", "Low ratings to follow up"],
    ["/admin/quality/inspections", "New inspection"],
    ["/admin/quality/incidents?status=all", null],
    ["/admin/settings/support", "SLA policy"],
  ] as const) {
    await page.goto(path, { timeout: 120_000 });
    if (heading) await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await axe(page, path);
  }
});

test("website chat reaches the support inbox", async ({ page }) => {
  test.setTimeout(240_000);
  const tag = `chat${Date.now()}`;
  await page.goto("/contact", { timeout: 180_000 });
  await page.getByRole("button", { name: "Chat with us" }).click();
  const chat = page.getByRole("dialog", { name: "Chat with us" });
  await chat.getByLabel("Your name").fill("E2E Visitor");
  await chat.getByLabel("Message").fill(`Do you clean condos? ${tag}`);
  await chat.getByRole("button", { name: "Start chat" }).click();
  await expect(chat.getByRole("list", { name: "Messages" })).toContainText(tag, {
    timeout: 30_000,
  });
  expect(
    await db.ticket.count({
      where: {
        channel: "CHAT",
        subject: { contains: "Do you clean condos?" },
        contactName: "E2E Visitor",
      },
    }),
  ).toBeGreaterThan(0);
  await axe(page, "chat open");
});
