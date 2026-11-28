/**
 * Dispatch board (Phase 11 "done when"): drag an unassigned job onto a cleaner who has time off,
 * see the conflict warning, override, publish, and the cleaner is notified (and acknowledges in the
 * staff app). Also: week / month / map views and the job page.
 */
import { expect, test, type Page } from "@playwright/test";

import { createUser, db, SEED_PASSWORD, signIn, totpFor } from "./helpers/auth";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "dispatch runs on desktop"),
);
test.afterAll(() => db.$disconnect());

async function office(page: Page) {
  const user = await createUser("OFFICE_MANAGER", { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
  return user;
}

const ymd = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d);
const today = () => ymd(new Date());

test("drag an unassigned job onto a cleaner with time off → warning → publish → cleaner notified", async ({
  page,
  browser,
}) => {
  // Seed: a cleaner with approved time off today and two unassigned jobs today.
  const off = await db.timeOffRequest.findFirstOrThrow({
    where: { reason: "Medical appointment", status: "APPROVED" },
    include: { staff: { include: { user: true } } },
  });
  const queueJob = await db.job.findFirstOrThrow({
    where: {
      status: "CONFIRMED",
      assignments: { none: {} },
      pricingSnapshot: { equals: { source: "seed" } },
      // The seed's demo day (today before 9 am, else the next open day): same day as the time off.
      serviceDate: new Date(ymd(off.startsAt)),
    },
    orderBy: { windowStart: "asc" },
  });
  await office(page);
  await page.goto(`/admin/schedule?date=${ymd(off.startsAt)}`);
  const row = page.locator(`[data-lane="row:${off.staffId}"]`);
  await expect(row.locator("[data-time-off]")).toBeVisible({ timeout: 60_000 });
  const card = page.locator(`[data-queue-job="${queueJob.id}"]`);
  await expect(card).toBeVisible();

  // Drag the queue card's handle onto the cleaner's row.
  const handle = card.getByRole("button", { name: new RegExp(`Drag J-${queueJob.number}`) });
  const hb = (await handle.boundingBox())!;
  const rb = (await row.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + 30, hb.y + 10, { steps: 5 });
  await page.mouse.move(rb.x + rb.width / 3, rb.y + rb.height / 2, { steps: 20 });
  await page.mouse.up();

  // Conflict card: time off.
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator('[data-conflict="time_off"]')).toContainText("approved time off");
  await dialog.getByLabel("Reason to override").fill("Covering for an emergency, agreed by phone");
  await dialog.getByRole("button", { name: "Assign anyway" }).click();
  await expect(page.getByText(/override recorded/)).toBeVisible();
  const a = await db.assignment.findFirstOrThrow({
    where: { jobId: queueJob.id, staffId: off.staffId },
  });
  expect(a).toMatchObject({
    draft: "ADD",
    overrideReason: "Covering for an emergency, agreed by phone",
  });
  await expect(row.locator(`[data-job="${queueJob.id}"]`)).toHaveAttribute("data-draft", "true");

  // Publish → cleaner notified.
  const publishBtn = page.getByRole("button", { name: /Publish changes \(\d+\)/ });
  await expect(publishBtn).toBeEnabled();
  await publishBtn.click();
  await expect(page.getByText(/Published \d+ jobs? · \d+ cleaners? and/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("button", { name: "Publish changes (0)" })).toBeDisabled();
  expect((await db.job.findUniqueOrThrow({ where: { id: queueJob.id } })).status).toBe("SCHEDULED");
  const note = await db.notification.findFirstOrThrow({
    where: { userId: off.staff.userId, channel: "IN_APP" },
    orderBy: { createdAt: "desc" },
  });
  expect(note.body).toContain(`J-${queueJob.number}`);

  // The cleaner sees it in the staff app and acknowledges.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const staffPage = await ctx.newPage();
  await signIn(staffPage, off.staff.user.email, SEED_PASSWORD);
  await expect(staffPage).toHaveURL(/\/staff/, { timeout: 60_000 });
  await staffPage.goto("/staff/schedule");
  await expect(staffPage.locator(`[data-visit="${queueJob.id}"]`)).toContainText("New or changed");
  await staffPage
    .locator(`[data-visit="${queueJob.id}"]`)
    .getByRole("button", { name: "Acknowledge" })
    .click();
  await expect
    .poll(
      async () => (await db.assignment.findFirstOrThrow({ where: { id: a.id } })).acknowledgedAt,
    )
    .not.toBeNull();
  await ctx.close();
});

test("job panel (keyboard path): assign from suggestions, then week, month and map views", async ({
  page,
}) => {
  await office(page);
  await page.goto(`/admin/schedule?date=${today()}`);
  const queue = page.getByRole("region", { name: /Unassigned/ });
  const firstCard = queue.locator("[data-queue-job]").first();
  if (await firstCard.count()) {
    const jobId = (await firstCard.getAttribute("data-queue-job"))!;
    await firstCard.getByRole("button").last().click();
    const panel = page.getByRole("dialog");
    await expect(panel.getByLabel("Assign a cleaner")).toBeVisible();
    await panel.getByLabel("Assign a cleaner").selectOption({ index: 1 });
    await panel.getByRole("button", { name: "Assign", exact: true }).click();
    // Warnings (e.g. outside availability) open the conflict card: override with a reason.
    const reason = page.getByLabel("Reason to override");
    if (
      await reason.waitFor({ state: "visible", timeout: 8_000 }).then(
        () => true,
        () => false,
      )
    ) {
      await reason.fill("E2E keyboard path");
      await page.getByRole("button", { name: "Assign anyway" }).click();
    }
    await expect
      .poll(() => db.assignment.count({ where: { jobId, draft: "ADD" } }), { timeout: 15_000 })
      .toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await db.assignment.deleteMany({ where: { jobId, draft: "ADD", publishedAt: null } }); // leave no draft behind
  }
  for (const v of ["week", "month", "map"]) {
    await page.goto(`/admin/schedule?date=${today()}&view=${v}`);
    await expect(page.getByRole("link", { name: v, exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }
  await expect(page.getByRole("heading", { name: "Routes" })).toBeVisible();
});

test("job page: timeline, status change with reason, plan actions", async ({ page }) => {
  await office(page);
  const job = await db.job.findFirstOrThrow({
    where: {
      status: "SCHEDULED",
      planId: { not: null },
      windowStart: { gt: new Date(Date.now() + 2 * 86_400_000) },
    },
    orderBy: { windowStart: "asc" },
  });
  await page.goto(`/admin/jobs/${job.id}`);
  await expect(
    page.getByRole("heading", { level: 1, name: new RegExp(`J-${job.number}`) }),
  ).toBeVisible();
  await expect(page.getByRole("list", { name: "Status changes" })).toContainText(/Created as|→/);
  await expect(page.getByRole("button", { name: "Edit plan…" })).toBeVisible();
  await page.getByRole("button", { name: "Mark cancelled" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("E2E: client asked to cancel");
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Cancelled: E2E: client asked to cancel")).toBeVisible();
  await expect(page.getByRole("list", { name: "Status changes" })).toContainText(
    "Scheduled → Cancelled",
  );
  await page.getByRole("button", { name: "Reinstate" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("E2E: reinstated");
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("list", { name: "Status changes" })).toContainText(
    "Cancelled → Confirmed",
  );
});
