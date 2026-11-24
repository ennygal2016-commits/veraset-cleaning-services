/**
 * PWA checks that need the production build (the service worker isn't built in `next dev`):
 *   pnpm build && pnpm start --port 3200
 *   E2E_PWA=1 E2E_SKIP_WARMUP=1 E2E_BASE_URL=http://localhost:3200 pnpm exec playwright test e2e/pwa.spec.ts --project=mobile
 * Installable manifest + icons, the worker controls /staff, and today's job screen opens offline.
 */
import { expect, test } from "@playwright/test";

import { db, SEED_PASSWORD, signIn } from "./helpers/auth";

test.skip(!process.env.E2E_PWA, "Set E2E_PWA=1 against a production server");
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "mobile", "Phone viewport only"),
);
test.afterAll(() => db.$disconnect());

test("installable, controlled by the service worker, and today's visit opens offline", async ({
  page,
  context,
  request,
}) => {
  const manifest = await (await request.get("/staff.webmanifest")).json();
  expect(manifest).toMatchObject({ start_url: "/staff", scope: "/staff", display: "standalone" });
  for (const icon of manifest.icons as { src: string }[]) {
    const res = await request.get(icon.src);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/png");
  }
  expect((await request.get("/sw.js")).status()).toBe(200);

  const job = await db.job.findFirstOrThrow({
    where: { internalNotes: { startsWith: "New client — first visit" } },
    include: { client: true },
  });
  await signIn(page, "maria.santos@brightnest.test", SEED_PASSWORD);
  await expect(page).toHaveURL(/\/staff$/, { timeout: 60_000 });
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/staff.webmanifest");

  // Sign-in reaches /staff by client-side navigation, so this document began at /login (outside the
  // /staff scope) and can't be claimed. A full load — like opening the installed app — is controlled.
  await page.waitForFunction(
    async () =>
      (await navigator.serviceWorker.getRegistration("/staff"))?.active?.state === "activated",
    null,
    { timeout: 30_000 },
  );
  // Give the just-activated worker a moment to settle (without it, offline loads right after the very
  // first activation fail in Chromium; in real use the app is opened online long before signal drops).
  await page.waitForTimeout(4_000);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, {
    timeout: 30_000,
  });
  // Opened online once: Today and every one of today's job screens are in the page cache.
  const ids = await page.evaluate(async () =>
    ((await (await fetch("/api/staff/today")).json()) as { jobs: { id: string }[] }).jobs.map(
      (j) => j.id,
    ),
  );
  expect(ids).toContain(job.id);
  await page.waitForFunction(
    async (want) => {
      const urls = (await (await caches.open("staff-pages")).keys()).map(
        (r) => new URL(r.url).pathname,
      );
      return urls.includes("/staff") && want.every((id) => urls.includes(`/staff/jobs/${id}`));
    },
    ids,
    { timeout: 60_000 },
  );

  await context.setOffline(true);
  await page.goto(`/staff/jobs/${job.id}`);
  await expect(page.getByRole("heading", { level: 2, name: job.client.displayName })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByTestId("sync-indicator")).toHaveAttribute("data-online", "false");
  await page.goto("/staff");
  await expect(
    page.getByRole("heading", { name: /Good (morning|afternoon|evening), Maria/ }),
  ).toBeVisible();
  await context.setOffline(false);
});
