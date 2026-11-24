/**
 * Clients module (Phase 10 "done when"): every profile tab renders seed data, a CSV import of 500
 * rows reports validation errors per row, and revealing access codes lands in the audit log.
 * Also: list filters, saved view, bulk tag, export, contacts with portal access, merge, PIPEDA.
 */
import { expect, test, type Page } from "@playwright/test";

import { createUser, db, signIn, totpFor } from "./helpers/auth";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "clients flows run on desktop"),
);

const tag = `e2e${Date.now()}`;

async function office(page: Page) {
  const user = await createUser("OFFICE_MANAGER", { mfa: true });
  await signIn(page, user.email, user.password);
  await page.getByLabel("6-digit code").fill(await totpFor(user.totpSecret!));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
  return user;
}

test.afterAll(async () => {
  const ids = (
    await db.client.findMany({
      where: {
        OR: [
          { tags: { has: tag } },
          { displayName: { contains: tag } },
          { email: { contains: tag } },
        ],
      },
      select: { id: true },
    })
  ).map((c) => c.id);
  await db.job.deleteMany({ where: { clientId: { in: ids } } });
  await db.invoice.deleteMany({ where: { clientId: { in: ids } } });
  await db.client.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { email: { contains: tag } } });
  const priya = await db.client.findFirst({ where: { email: "priya.shah@example.com" } });
  if (priya)
    await db.client.update({
      where: { id: priya.id },
      data: { tags: { set: priya.tags.filter((t) => t !== tag) } },
    });
  await db.$disconnect();
});

test("every profile tab renders seed data; reveal is audited", async ({ page }) => {
  const user = await office(page);
  const priya = await db.client.findFirstOrThrow({ where: { email: "priya.shah@example.com" } });
  await page.goto(`/admin/clients/${priya.id}`);
  await expect(page.getByRole("heading", { level: 1, name: priya.displayName })).toBeVisible();
  for (const chip of ["Active", "Residential", "Bi-weekly plan"])
    await expect(page.locator("header").getByText(chip, { exact: true })).toBeVisible();
  for (const label of ["Lifetime value", "Average rating", "Completed jobs", "Balance"])
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recurring plan" })).toBeVisible();
  await expect(
    page
      .getByRole("list", { name: "Client activity" })
      .getByText("Maria's team is on the way", { exact: false }),
  ).toBeVisible();

  // Reveal (logged)
  await expect(page.locator("[data-reveal]").first()).toContainText("••••••");
  await page.getByRole("button", { name: "Reveal (logged)" }).first().click();
  // Revealed: the masks are gone (the exact code may have been changed by the portal suite).
  await expect(page.locator("[data-reveal]").first()).not.toContainText("••••••");
  await expect(
    page.locator("[data-reveal]").first().getByRole("button", { name: "Hide" }),
  ).toBeVisible();
  const home = await db.property.findFirstOrThrow({
    where: { clientId: priya.id, deletedAt: null },
    orderBy: { createdAt: "asc" },
  });
  await expect
    .poll(() =>
      db.auditLog.count({
        where: { action: "REVEAL", entityType: "Property", entityId: home.id, actorId: user.id },
      }),
    )
    .toBe(1);

  const tabs = page.getByRole("navigation", { name: "Client sections" });
  await tabs.getByRole("link", { name: /Properties/ }).click();
  await expect(page.locator(`[data-property="${home.id}"]`)).toContainText(home.line1);
  await tabs.getByRole("link", { name: "Jobs" }).click();
  await expect(
    page
      .getByRole("table")
      .getByRole("link", { name: /^J-\d+$/ })
      .first(),
  ).toBeVisible();
  await tabs.getByRole("link", { name: "Invoices" }).click();
  await expect(page.getByRole("table").getByRole("link", { name: /^INV-/ }).first()).toBeVisible();
  await tabs.getByRole("link", { name: /Tickets/ }).click();
  await expect(page.getByText(/T-\d+|No support tickets/).first()).toBeVisible();
  await tabs.getByRole("link", { name: /Notes & files/ }).click();
  await expect(page.getByText("Cat (Miso) hides under the bed", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: /Cleaning agreement/ })).toBeVisible();
  await page.getByLabel("Add a note").fill(`E2E note ${tag}`);
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText(`E2E note ${tag}`)).toBeVisible();
  await db.clientNote.deleteMany({ where: { body: `E2E note ${tag}` } });
});

test("CSV import of 500 rows: dry run reports errors per row, then imports the valid ones", async ({
  page,
}) => {
  await office(page);
  const lines = ["First Name,Last Name,Email,Phone,Address,City,Postal Code,Tags"];
  for (let i = 0; i < 500; i++) {
    const bad = i % 25 === 24;
    lines.push(
      [
        `Row${i}`,
        tag,
        bad && i % 2 ? "not-an-email" : `row${i}.${tag}@example.com`,
        "4165550100",
        `${i} King St W`,
        "Toronto",
        bad && !(i % 2) ? "99999" : "P3E 2T6",
        tag,
      ].join(","),
    );
  }
  await page.goto("/admin/clients/import");
  await page.getByLabel(/Choose a CSV file/).setInputFiles({
    name: "clients.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(lines.join("\n")),
  });
  await expect(page.getByLabel("Column for Email")).toHaveValue("2");
  await page.getByRole("button", { name: "Run dry run" }).click();
  await expect(page.locator("[data-summary]")).toContainText("480 to create", { timeout: 60_000 });
  await expect(page.locator("[data-errors]")).toHaveAttribute("data-errors", "20");
  await expect(page.locator('[data-row="25"][data-action="error"]')).toContainText(
    'Postal code "99999"',
  );
  await expect(page.locator('[data-row="50"][data-action="error"]')).toContainText("isn't valid");
  expect(await db.client.count({ where: { tags: { has: tag } } })).toBe(0);
  await page.getByRole("button", { name: /Import 480 rows \(skip 20\)/ }).click();
  await expect(page.getByRole("heading", { name: "Import complete" })).toBeVisible({
    timeout: 120_000,
  });
  await expect(page.locator("[data-summary]")).toContainText("480 created");
  expect(await db.client.count({ where: { tags: { has: tag } } })).toBe(480);
});

test("list: filters, shared saved view, bulk tag and CSV export", async ({ page }) => {
  await office(page);
  await page.goto("/admin/clients?type=COMMERCIAL");
  await expect(
    page.getByRole("table", { name: "Clients" }).getByRole("link").first(),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Saved views" })
      .getByRole("link", { name: /Commercial with balance/ }),
  ).toBeVisible();
  await page.goto(`/admin/clients?tag=${tag}&q=Row10`);
  const table = page.getByRole("table", { name: "Clients" });
  await table.getByRole("checkbox", { name: "Select all rows on this page" }).check();
  await page.getByLabel("Tag to add or remove").fill(`${tag}-bulk`);
  await page.getByRole("button", { name: "Add tag" }).click();
  await expect(page.getByText(/Tagged \d+ clients?/)).toBeVisible();
  expect(await db.client.count({ where: { tags: { has: `${tag}-bulk` } } })).toBeGreaterThan(0);
  const res = await page.request.get(`/admin/clients/export?tag=${tag}`);
  expect(res.status()).toBe(200);
  expect((await res.text()).split("\r\n").filter(Boolean)).toHaveLength(481);
});

test("contacts: portal access toggle; merge duplicates; blacklist needs a reason; PIPEDA export + anonymise", async ({
  page,
}) => {
  await office(page);
  const service = await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" } });
  const keep = await db.client.create({
    data: {
      displayName: `Keep ${tag}`,
      email: `keep.${tag}@example.com`,
      type: "COMMERCIAL",
      tags: [tag],
      contacts: { create: { firstName: "Kim", isPrimary: true } },
      properties: {
        create: [
          { label: "HQ", line1: "1 Bay St", city: "Sudbury", postalCode: "P3E 2R8", fsa: "P3E" },
        ],
      },
    },
  });
  const dupe = await db.client.create({
    data: {
      displayName: `Keep ${tag}`,
      phone: "+14165550199",
      tags: [tag, "dupe"],
      properties: {
        create: { line1: "2 Bay St", city: "Sudbury", postalCode: "P3E 2R8", fsa: "P3E" },
      },
    },
    include: { properties: true },
  });
  await db.job.create({
    data: {
      clientId: dupe.id,
      propertyId: dupe.properties[0]!.id,
      serviceId: service.id,
      status: "COMPLETED",
      serviceDate: new Date("2026-02-02"),
      windowStart: new Date("2026-02-02T14:00:00Z"),
      windowEnd: new Date("2026-02-02T16:00:00Z"),
      estimatedMinutes: 120,
      subtotalCents: 100,
      taxCents: 13,
      totalCents: 113,
      pricingSnapshot: {},
    },
  });

  // Contact with location-only portal access, then switched off
  await page.goto(`/admin/clients/${keep.id}/properties`);
  await page.getByRole("button", { name: "Add contact" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("First name").fill("Sam");
  await dialog.getByLabel("Email").fill(`sam.${tag}@example.com`);
  await dialog.getByLabel("Portal access").selectOption("location");
  await dialog.getByLabel("HQ").check();
  await dialog.getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByText("Portal: assigned locations")).toBeVisible();
  const sam = await db.user.findUniqueOrThrow({
    where: { email: `sam.${tag}@example.com` },
    include: { roles: { include: { role: true } } },
  });
  expect(sam.roles.map((r) => r.role.key)).toEqual(["CLIENT_CONTACT"]);
  await page.getByRole("button", { name: "Edit Sam" }).click();
  await page.getByRole("dialog").getByLabel("Portal access").selectOption("none");
  await page.getByRole("dialog").getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByText("Portal access off")).toBeVisible();
  expect((await db.user.findUniqueOrThrow({ where: { id: sam.id } })).status).toBe("SUSPENDED");

  // Merge the duplicate (same name) into this client
  await page.goto(`/admin/clients/${keep.id}`);
  await page.getByRole("button", { name: "More client actions" }).click();
  await page.getByRole("menuitem", { name: "Merge a duplicate" }).click();
  await page
    .getByRole("dialog")
    .getByRole("radio", { name: new RegExp(`#${dupe.number}`) })
    .check();
  await page.getByRole("dialog").getByRole("button", { name: "Merge clients" }).click();
  await expect(page.getByText(/Merged: \d+ records? moved/)).toBeVisible();
  const merged = await db.client.findUniqueOrThrow({
    where: { id: keep.id },
    include: { jobs: true, properties: true },
  });
  expect(merged.jobs).toHaveLength(1);
  expect(merged.properties).toHaveLength(2);
  expect(merged.phone).toBe("+14165550199");
  expect((await page.goto(`/admin/clients/${dupe.id}`))?.url()).toContain(keep.id); // old link lands on the survivor

  // Blacklisting asks for a reason
  await page.getByRole("button", { name: "More client actions" }).click();
  await page.getByRole("menuitem", { name: "Edit details" }).click();
  await page.getByRole("dialog").getByLabel("Status").selectOption("BLACKLISTED");
  await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog").getByText("Required when blacklisting")).toBeVisible();
  await page
    .getByRole("dialog")
    .getByLabel(/Reason for blacklisting/)
    .fill("Abusive to staff");
  await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator("header").getByText("Blacklisted", { exact: true })).toBeVisible();
  expect(
    (
      await db.auditLog.findFirstOrThrow({
        where: { entityType: "Client", entityId: keep.id, reason: "Abusive to staff" },
      })
    ).action,
  ).toBe("UPDATE");

  // PIPEDA: export JSON, then anonymise (typed confirmation)
  const json = await (
    await page.request.get(`/admin/clients/${keep.id}/export?format=json`)
  ).json();
  expect(json.client.email).toBe(`keep.${tag}@example.com`);
  const pdf = await page.request.get(`/admin/clients/${keep.id}/export?format=pdf`);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  await page.getByRole("button", { name: "More client actions" }).click();
  await page.getByRole("menuitem", { name: /Anonymise/ }).click();
  const anon = page.getByRole("dialog");
  await anon.getByLabel("Reason").fill("Deletion request by email");
  await anon.getByLabel(/to confirm/).fill(`Keep ${tag}`);
  await anon.getByRole("button", { name: "Anonymise client" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Anonymised client #/ })).toBeVisible();
  expect((await db.client.findUniqueOrThrow({ where: { id: keep.id } })).email).toBeNull();
  await db.client.update({ where: { id: keep.id }, data: { tags: [tag] } }); // cleanup marker
});
