/**
 * Cleaner app (Phase 13 "done when"), on a 390 px phone: on my way → access codes → check in →
 * go offline → tick tasks and take a photo (queued, sync indicator shows it) → back online →
 * synced → the office sees the ticks and the photo on the admin job page.
 * Needs a fresh `pnpm db:seed` (Maria Santos's demo visit today).
 */
import { deflateSync } from "node:zlib";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { createUser, db, SEED_PASSWORD, signIn, totpFor } from "./helpers/auth";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "mobile", "Staff app runs on the phone viewport"),
);
test.afterAll(() => db.$disconnect());

/** A real w×h RGB PNG (gradient), built here so it's guaranteed valid; the app re-encodes it to JPEG. */
function png(w: number, h: number) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) raw.set([x * 4, y * 4, 128], y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const PNG = png(64, 48);

async function adminLogin(page: Page) {
  const user = await createUser("OFFICE_MANAGER", { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
}

test("offline ticks and photos sync and show on the admin job page", async ({
  browser,
  baseURL,
}) => {
  const job = await db.job.findFirstOrThrow({
    where: {
      instructions: { startsWith: "Please strip and remake the guest bed" },
      status: "SCHEDULED",
    },
    include: { property: true },
  });
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    permissions: ["geolocation"],
    geolocation: { latitude: job.property.latitude!, longitude: job.property.longitude! },
  });
  const page = await context.newPage();
  await signIn(page, "maria.santos@brightnest.test", SEED_PASSWORD);
  await expect(page).toHaveURL(/\/staff$/, { timeout: 120_000 });
  await expect(
    page.getByRole("heading", { name: /Good (morning|afternoon|evening), Maria/ }),
  ).toBeVisible({ timeout: 60_000 });

  await page.goto(`/staff/jobs/${job.id}`, { waitUntil: "networkidle", timeout: 120_000 });
  const sync = page.getByTestId("sync-indicator");
  await expect(sync).toContainText("Synced", { timeout: 30_000 });

  // Access details stay locked until "on my way".
  await expect(page.getByRole("button", { name: "Show access details" })).toBeDisabled();
  await page.getByRole("button", { name: /on my way/ }).click();
  await page.getByRole("button", { name: "Send ETA" }).click();
  await expect(sync).toContainText("Synced", { timeout: 30_000 });
  await expect
    .poll(async () => (await db.job.findUniqueOrThrow({ where: { id: job.id } })).status, {
      timeout: 30_000,
    })
    .toBe("EN_ROUTE");
  await page.getByRole("button", { name: "Show access details" }).click();
  await expect(page.getByTestId("access-codes")).toContainText("4712");

  await page.getByRole("button", { name: "Check in" }).click();
  await expect(page.getByRole("button", { name: "Check out" })).toBeVisible({ timeout: 30_000 });
  await expect(sync).toContainText("Synced", { timeout: 30_000 });

  // Offline: tick two tasks and take a before photo.
  await context.setOffline(true);
  await expect(sync).toHaveAttribute("data-online", "false");
  const tasks = page.locator("#room-panel button[aria-pressed]");
  for (const i of [0, 1]) {
    await tasks.nth(i).click();
    await expect(tasks.nth(i)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(page.getByRole("tab", { name: /Kitchen 2\// })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Before", exact: true }).click();
  await (await chooser).setFiles({ name: "before.png", mimeType: "image/png", buffer: PNG });
  await expect(sync).toContainText("Offline · 3 waiting", { timeout: 15_000 });
  await expect(page.getByText("Before (1)")).toBeVisible();

  // Check-out is held back until the photos are in.
  await page.getByRole("button", { name: "Check out" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Photos still needed" })).toContainText(
    "an after photo",
  );
  await page.getByRole("button", { name: "Not yet" }).click();

  // Back online: the queue drains.
  await context.setOffline(false);
  await expect(sync).toContainText("Synced", { timeout: 60_000 });
  expect(await db.jobChecklistResult.count({ where: { jobId: job.id, status: "DONE" } })).toBe(2);
  expect(await db.jobPhoto.count({ where: { jobId: job.id, kind: "BEFORE" } })).toBe(1);
  await context.close();

  // The office sees it on the job page.
  const admin = await browser.newPage({ baseURL });
  await adminLogin(admin);
  await admin.goto(`/admin/jobs/${job.id}`, { timeout: 120_000 });
  await expect(admin.getByTestId("job-checklist").locator('[data-task-status="DONE"]')).toHaveCount(
    2,
    { timeout: 60_000 },
  );
  await expect(admin.getByTestId("job-photos").getByRole("img")).toHaveCount(1);
  await admin.close();
});

test("staff app screens pass axe (WCAG 2.1 AA) at 390 px", async ({ page }) => {
  const job = await db.job.findFirstOrThrow({
    where: { internalNotes: { startsWith: "New client — first visit" } },
  });
  await signIn(page, "ana.popescu@brightnest.test", SEED_PASSWORD);
  await expect(page).toHaveURL(/\/staff$/, { timeout: 120_000 });
  for (const path of [
    "/staff",
    `/staff/jobs/${job.id}`,
    "/staff/schedule",
    "/staff/pay",
    "/staff/messages",
    "/staff/profile",
  ]) {
    await page.goto(path, { waitUntil: "networkidle", timeout: 120_000 });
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
      path,
      id: v.id,
      help: v.help,
      targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
    }));
    expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
  }
});

test("a cleaner who isn't on the visit can't open it", async ({ page }) => {
  const job = await db.job.findFirstOrThrow({
    where: { instructions: { startsWith: "Please strip and remake the guest bed" } },
  });
  await signIn(page, "li.wei@brightnest.test", SEED_PASSWORD);
  await expect(page).toHaveURL(/\/staff$/, { timeout: 120_000 });
  const res = await page.goto(`/staff/jobs/${job.id}`);
  expect(res?.status()).toBe(404);
});
