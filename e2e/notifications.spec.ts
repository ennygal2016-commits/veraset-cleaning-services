/**
 * Phase 17 "done when": the owner edits the booking-confirmation SMS in Settings → Notifications
 * (preview updates), then a visitor books online — the confirmation email and SMS go out through the
 * engine, the SMS uses the edited wording, and both show in the delivery log and the client timeline.
 * Axe on the settings screens. (Reminder timing is covered by notify.int.test.ts on a fake clock.)
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { EVENT_BY_KEY } from "../src/lib/notify-events";
import { createUser, db, signIn, totpFor } from "./helpers/auth";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "Settings run on desktop"),
);
const DEFAULT_SMS = EVENT_BY_KEY.get("booking.confirmed")!.channels.SMS!.body;
test.afterAll(async () => {
  await db.messageTemplate.updateMany({
    where: { key: "booking.confirmed", channel: "SMS" },
    data: { body: DEFAULT_SMS, enabled: true },
  });
  await db.$disconnect();
});

async function axe(page: Page, label: string) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .exclude("nextjs-portal")
    .exclude("iframe")
    .analyze();
  const summary = violations.map((v) => ({
    label,
    id: v.id,
    help: v.help,
    targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
  }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

async function ownerLogin(page: Page) {
  const user = await createUser("OWNER", { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
}

async function smsTo(phone: string, contains: string, timeoutMs = 30_000) {
  const dir = path.join(process.cwd(), ".outbox");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const f of (await readdir(dir).catch(() => [] as string[])).filter((x) =>
      x.startsWith("sms-"),
    )) {
      const m = JSON.parse(await readFile(path.join(dir, f), "utf8")) as {
        to: string;
        body: string;
      };
      if (m.to === phone && m.body.includes(contains)) return m;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}

test("edit the confirmation SMS, then a booking sends email + SMS with the new wording", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(360_000);
  const tag = `T${Date.now().toString(36).toUpperCase()}`;
  await ownerLogin(page);
  await page.goto("/admin/settings/notifications", { timeout: 120_000 });
  await axe(page, "notification settings");
  await page
    .locator('[data-event="booking.confirmed"]')
    .getByRole("link", { name: "Booking confirmed" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Booking confirmed" })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole("tab", { name: "SMS" }).click();
  const message = page.getByLabel(/^Message/);
  await message.fill(
    `{{company.name}}: booked! {{job.date}}, {{job.window}} ({{job.number}}). Code ${tag}`,
  );
  await expect(page.getByTestId("preview-text")).toContainText(`Code ${tag}`, { timeout: 15_000 });
  await expect(page.getByTestId("preview-text")).toContainText("J-1042"); // sample data
  await axe(page, "template editor");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Template saved. The next message uses it.")).toBeVisible({
    timeout: 30_000,
  });

  // A visitor books online (essential-only consent so the banner doesn't cover the wizard).
  const visitor = await browser.newContext({ baseURL });
  await visitor.addCookies([
    {
      name: "bn_consent",
      value: encodeURIComponent(
        JSON.stringify({ v: 1, analytics: false, ts: new Date().toISOString() }),
      ),
      url: baseURL!,
    },
  ]);
  const book = await visitor.newPage();
  const email = `notify-${Date.now()}@example.com`;
  await book.goto("/book?postal=p3a1a1", { timeout: 180_000 });
  await expect(book.getByRole("heading", { name: "Tell us about your home" })).toBeVisible({
    timeout: 60_000,
  });
  await book.getByRole("button", { name: "Continue" }).click();
  await expect(book.getByRole("heading", { name: "Choose your plan" })).toBeVisible();
  await book.getByRole("button", { name: "Continue" }).click();
  await expect(book.getByRole("heading", { name: /Pick a day/ })).toBeVisible();
  await book.locator("fieldset button[aria-pressed]").first().click();
  await book.getByRole("button", { name: "Continue" }).click();
  await book.getByLabel("First name").fill("Nora");
  await book.getByLabel("Last name").fill("Notify");
  await book.getByLabel("Email", { exact: true }).fill(email);
  await book.getByLabel("Mobile phone").fill("416 555 0177");
  await book.getByLabel("Street address").fill("7 Notify Ave");
  await book.getByLabel("How will the team get in?").selectOption("HOME");
  await book.getByLabel(/I agree to the/).check();
  await book.getByRole("button", { name: /Book my clean/ }).click();
  await expect(book.getByRole("heading", { name: "You're booked!" })).toBeVisible({
    timeout: 90_000,
  });
  await visitor.close();

  // Email + SMS through the engine; the SMS uses the edited template.
  const client = await db.client.findFirstOrThrow({ where: { email } });
  await expect
    .poll(
      async () =>
        (
          await db.notification.findMany({
            where: { clientId: client.id, event: "booking.confirmed" },
            select: { channel: true },
          })
        )
          .map((n) => n.channel)
          .sort(),
      { timeout: 30_000 },
    )
    .toEqual(["EMAIL", "SMS"]);
  const rows = await db.notification.findMany({
    where: { clientId: client.id, event: "booking.confirmed" },
  });
  const sms = rows.find((n) => n.channel === "SMS")!;
  expect(sms.body).toContain(`Code ${tag}`);
  expect(sms.body).toMatch(/booked! .+\(J-\d+\)/);
  expect(rows.find((n) => n.channel === "EMAIL")).toMatchObject({
    status: "SENT",
    toAddress: email,
  });
  if (sms.status === "SENT") expect(await smsTo("+14165550177", `Code ${tag}`)).not.toBeNull();
  else expect(sms).toMatchObject({ status: "QUEUED" }); // booked during quiet hours: waits for 8:00
  expect(sms.status === "SENT" || Boolean(sms.scheduledFor)).toBe(true);

  // The delivery log and the client's timeline show both.
  await page.goto(`/admin/settings/notifications/log?q=${encodeURIComponent(email)}`);
  await expect(page.locator('[data-log-event="booking.confirmed"]').first()).toBeVisible({
    timeout: 30_000,
  });
  await axe(page, "delivery log");
  await page.goto(`/admin/clients/${client.id}`, { timeout: 120_000 });
  await expect(page.getByText("Email: Booking confirmed").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Text: Booking confirmed").first()).toBeVisible();

  await page.goto("/admin/settings/webhooks");
  await expect(page.getByRole("heading", { name: "Add a webhook" })).toBeVisible();
  await axe(page, "webhooks");
});
