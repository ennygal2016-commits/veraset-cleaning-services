import { expect, test } from "@playwright/test";

test("home page renders", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("health endpoint reports db and redis ok", async ({ request }) => {
  const res = await request.get("/api/health");
  const body = await res.json();
  test.skip(
    body.checks?.redis?.status === "error" && !process.env.CI,
    "Redis is not running locally (start it with pnpm docker:up). CI runs this check with real services.",
  );
  expect(res.status()).toBe(200);
  expect(body.checks.db.status).toBe("ok");
  expect(body.checks.redis.status).toBe("ok");
});
