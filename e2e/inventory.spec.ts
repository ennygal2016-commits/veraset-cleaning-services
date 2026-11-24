/**
 * Phase 16 "done when": a cleaner requests supplies in the staff app; the office approves and issues
 * them; warehouse stock drops below the reorder point and the low-stock alert appears (inventory and
 * dashboard); a key sign-out with a signature shows in the key history. Axe on every screen.
 * Needs a fresh `pnpm db:seed`.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { createUser, db, SEED_PASSWORD, signIn, totpFor } from "./helpers/auth";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(
    testInfo.project.name !== "desktop",
    "Office flow runs on desktop (the cleaner part opens its own phone context)",
  ),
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

test("supply request → approve → issue → stock drops → low-stock alert", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(360_000);
  const item = await db.inventoryItem.findFirstOrThrow({ where: { sku: "CLO-003" } });
  const warehouse = await db.stockLocation.findFirstOrThrow({ where: { name: "Main warehouse" } });
  const before = (
    await db.stockLevel.findUniqueOrThrow({
      where: { itemId_locationId: { itemId: item.id, locationId: warehouse.id } },
    })
  ).quantity;
  const want = before - item.reorderPoint; // leaves exactly the reorder point → low
  expect(want).toBeGreaterThan(0);

  // Cleaner, on a phone: ask for the mop heads.
  const phone = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const staff = await phone.newPage();
  await signIn(staff, "ana.popescu@brightnest.test", SEED_PASSWORD);
  await expect(staff).toHaveURL(/\/staff$/, { timeout: 120_000 });
  await staff.goto("/staff/supplies", { timeout: 120_000 });
  for (let i = 0; i < want; i++)
    await staff.getByRole("button", { name: `One more ${item.name}` }).click();
  await expect(staff.locator(`[data-qty="${item.id}"]`)).toHaveText(String(want));
  await staff.getByLabel("Note for the office (optional)").fill("Last set is worn out");
  await staff.getByRole("button", { name: /^Send request/ }).click();
  await expect(staff.getByText(/^Request SR-\d+ sent to the office$/)).toBeVisible({
    timeout: 30_000,
  });
  await axe(staff, "staff supplies");
  const request = await db.supplyRequest.findFirstOrThrow({
    where: {
      staff: { firstName: "Ana", lastName: "Popescu" },
      lines: { some: { itemId: item.id } },
    },
    orderBy: { createdAt: "desc" },
  });
  await expect(staff.locator(`[data-request="${request.number}"]`)).toContainText(
    "Waiting for the office",
  );

  // Office: no low-stock alert for it yet.
  await officeLogin(page);
  await expect(page.getByText(`Low stock · ${item.name}`)).toHaveCount(0);

  await page.goto("/admin/inventory/requests", { timeout: 120_000 });
  const card = page.locator(`[data-request="${request.number}"]`);
  await expect(card).toContainText("Last set is worn out");
  await axe(page, "requests");
  await card.getByRole("button", { name: "Approve" }).click();
  const approve = page.getByRole("dialog", { name: `Approve SR-${request.number}` });
  await approve.getByRole("button", { name: "Approve" }).click();
  await expect(approve).toBeHidden({ timeout: 30_000 });
  await card.getByLabel("Issue from").selectOption({ label: "Main warehouse" });
  await card.getByRole("button", { name: "Issue" }).click();
  await expect(page.getByText(`SR-${request.number} issued to Ana`)).toBeVisible({
    timeout: 30_000,
  });

  // Stock dropped and the item is now low — in Inventory and on the dashboard.
  expect(
    (
      await db.stockLevel.findUniqueOrThrow({
        where: { itemId_locationId: { itemId: item.id, locationId: warehouse.id } },
      })
    ).quantity,
  ).toBe(item.reorderPoint);
  await page.goto("/admin/inventory?low=1");
  await expect(page.locator(`[data-item="${item.sku}"]`)).toHaveAttribute("data-low", "true");
  await axe(page, "stock");
  await page.goto("/admin");
  await expect(page.getByText(`Low stock · ${item.name}`)).toBeVisible({ timeout: 30_000 });

  await staff.goto("/staff/supplies");
  await expect(staff.locator(`[data-request="${request.number}"]`)).toContainText(
    "Ready / in your van",
  );
  await phone.close();
});

test("a key sign-out with a signature shows in the key history", async ({ page }) => {
  test.setTimeout(240_000);
  const key = await db.keyRecord.findFirstOrThrow({
    where: { status: "IN_OFFICE", deletedAt: null },
    orderBy: { tag: "asc" },
  });
  await officeLogin(page);
  await page.goto("/admin/inventory/keys", { timeout: 120_000 });
  await axe(page, "keys");
  await page.locator(`[data-key="${key.tag}"]`).getByRole("link", { name: key.tag }).click();
  await expect(page.getByRole("heading", { level: 2, name: key.tag })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "Sign out" }).click();
  const dialog = page.getByRole("dialog", { name: `Sign out ${key.tag}` });
  await dialog.getByLabel("Cleaner").selectOption({ label: "Ana Popescu" });
  await expect(dialog.getByLabel("Name of the person signing")).toHaveValue("Ana Popescu");
  await dialog.getByRole("button", { name: "Sign with typed name" }).click();
  await expect(dialog.getByText("Signed", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Sign out" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId("key-status")).toContainText("Signed out");
  const first = page.getByTestId("key-history").locator("li").first();
  await expect(first).toHaveAttribute("data-movement", "CHECK_OUT");
  await expect(first).toContainText("Ana Popescu");
  await expect(first.getByRole("img", { name: "Signature of Ana Popescu" })).toBeVisible();
  await axe(page, "key page");
  const out = await db.keyRecord.findUniqueOrThrow({
    where: { id: key.id },
    include: { movements: { orderBy: { occurredAt: "desc" }, take: 1 } },
  });
  expect(out).toMatchObject({ status: "CHECKED_OUT" });
  expect(out.movements[0]).toMatchObject({ type: "CHECK_OUT", signedName: "Ana Popescu" });
  expect(out.movements[0]!.signatureKey).toMatch(/^keys\/.+\.png$/);
});
