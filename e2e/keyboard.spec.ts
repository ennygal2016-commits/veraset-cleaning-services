/**
 * Phase 21 keyboard-only flows (no mouse, no programmatic focus): every control is reached with
 * Tab and operated with Enter/Space/arrows. Booking wizard to the details step; the dispatch board
 * (pick up a job with Space, cancel with Escape, open the job panel with Enter). The kanban board's
 * keyboard move is covered in e2e/crm.spec.ts ("moves a card with the keyboard").
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

import { createUser, signIn, totpFor } from "./helpers/auth";

test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "Keyboard flows run on desktop"),
);

/** Press Tab until `target` has focus (fails if it is unreachable within `max` presses). */
async function tabTo(page: Page, target: Locator, max = 120, key: "Tab" | "Shift+Tab" = "Tab") {
  const handle = await target.elementHandle();
  for (let i = 0; i < max; i++) {
    if (await page.evaluate((el) => el === document.activeElement, handle)) return;
    await page.keyboard.press(key);
  }
  throw new Error(`Couldn't reach ${target} with ${key}`);
}

test("booking wizard: keyboard only, home → plan → time → details", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(180_000);
  await context.addCookies([
    {
      name: "bn_consent",
      value: encodeURIComponent(
        JSON.stringify({ v: 1, analytics: false, ts: new Date().toISOString() }),
      ),
      url: baseURL!,
    },
  ]);
  await page.goto("/book?postal=p3a1a1");
  await expect(page.getByRole("heading", { name: "Tell us about your home" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText("Total per visit")).toBeVisible();

  // Skip link first, as a keyboard user would meet it.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /skip to/i })).toBeFocused();

  await tabTo(page, page.getByRole("button", { name: "Continue" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Choose your plan" })).toBeVisible();

  await tabTo(page, page.getByRole("button", { name: /Bi-weekly/ }));
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: /Bi-weekly/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await tabTo(page, page.getByRole("button", { name: "Continue" }));
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: /Pick a day/ })).toBeVisible();
  const firstWindow = page.locator("fieldset button[aria-pressed]").first();
  await expect(firstWindow).toBeVisible({ timeout: 30_000 });
  await tabTo(page, firstWindow);
  await page.keyboard.press("Enter");
  await expect(firstWindow).toHaveAttribute("aria-pressed", "true");
  await tabTo(page, page.getByRole("button", { name: "Continue" }));
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "Your details" })).toBeVisible();
  const first = page.getByLabel("First name");
  await tabTo(page, first);
  await page.keyboard.type("Kay");
  await expect(first).toHaveValue("Kay");
  // Visible focus ring on the focused field (WCAG 2.4.7)
  const outline = await first.evaluate(
    (el) => getComputedStyle(el).outlineStyle + " " + getComputedStyle(el).outlineWidth,
  );
  expect(outline).not.toMatch(/^none/);
});

test("dispatch board: pick up a job with Space, cancel with Escape, open it with Enter", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const user = await createUser("OFFICE_MANAGER", { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
  await page.goto("/admin/schedule?view=day");
  // A movable block (requested/confirmed/scheduled) carries dnd-kit's draggable attributes.
  const block = page.locator('[data-job] button[aria-roledescription="draggable"]').first();
  await expect(block).toBeVisible({ timeout: 60_000 });

  await tabTo(page, block, 300);
  await page.keyboard.press("Space");
  // The live region names the job and the row, never raw ids (screen readers read it aloud).
  const live = page.locator("[role=status][aria-live=assertive]");
  await expect(live).toHaveText(/J-\d+ .+ is over .+'s row\.|Picked up J-\d+/, { timeout: 5_000 });
  await expect(live).not.toHaveText(/job:[0-9a-f-]{8}|row:[0-9a-f-]{8}/);
  await page.keyboard.press("Escape");
  await expect(live).toHaveText(/Move cancelled\. J-\d+ .+ is back where it was\./, {
    timeout: 5_000,
  });

  await expect(block).toBeFocused();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();
  // Focus moves into the panel and Escape returns it to the block.
  expect(await panel.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(block).toBeFocused();
});
