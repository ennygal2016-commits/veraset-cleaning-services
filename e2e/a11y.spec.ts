import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// /dev/* only exists in development (pnpm dev). Checks WCAG 2.0/2.1 A + AA rules.
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function scan(page: Page, include?: string) {
  // Measure the settled UI: overlays fade/zoom in, and mid-animation opacity skews contrast.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );
  let builder = new AxeBuilder({ page }).withTags(WCAG).exclude("nextjs-portal");
  if (include) builder = builder.include(include);
  const { violations } = await builder.analyze();
  const summary = violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
  }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}

const pages = [
  "/dev/ui",
  "/dev/layouts/marketing",
  "/dev/layouts/portal",
  "/dev/layouts/admin",
  "/dev/layouts/staff",
  "/",
  "/cleaning-services/deep-cleaning",
  "/service-areas/sudbury",
  "/contact",
  "/careers",
  "/cleaning-resources",
  "/gift-cards",
];

for (const path of pages) {
  test(`axe: ${path}`, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    await scan(page);
  });

  test(`no horizontal scroll: ${path}`, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("axe: open overlays on /dev/ui", async ({ page }) => {
  await page.goto("/dev/ui", { waitUntil: "networkidle" });

  await page.getByRole("button", { name: "Open dialog" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await scan(page, "[role=dialog]");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Open sheet" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await scan(page, "[role=dialog]");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Job actions" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await scan(page, "[role=menu]");
  await page.keyboard.press("Escape");

  await page.getByRole("combobox", { name: "Home type" }).click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await scan(page, "[role=listbox]");
});

test("axe: admin command palette and drawer", async ({ page, isMobile }) => {
  await page.goto("/dev/layouts/admin", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /search clients/i }).click();
  await expect(page.getByRole("dialog", { name: "Search" })).toBeVisible();
  await scan(page, "[role=dialog]");
  await page.keyboard.press("Escape");

  if (isMobile) {
    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(page.getByRole("dialog", { name: "Admin navigation" })).toBeVisible();
    await scan(page, "[role=dialog]");
  }
});
