/**
 * Phase 21 accessibility sweep: axe (WCAG 2.0/2.1 A + AA) and no horizontal scroll on every public
 * page (sitemap + pages it leaves out), every client-portal page (signed in as a client) and every
 * cleaner-app page (signed in as a cleaner) — each at 1440 px and 390 px. One sign-in per suite
 * (the login rate limit is real), viewport switched per page.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { db, SEED_PASSWORD, signIn } from "./helpers/auth";

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "390", width: 390, height: 844 },
];
type Result = {
  page: string;
  violations: { id: string; impact: string; help: string; targets: string[] }[];
  overflow: number;
};

test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "Each test covers both 1440 px and 390 px"),
);
test.afterAll(() => db.$disconnect());

async function audit(page: Page, path: string): Promise<Result[]> {
  const out: Result[] = [];
  for (const vp of VIEWPORTS) {
    const label = `${path} @${vp.name}`;
    try {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const res = await page.goto(path, { waitUntil: "load" });
      // Pages that poll (chat, pay links) never go fully idle; give them a bounded settle instead.
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
      const status = res?.status() ?? 500;
      // Invalid capability links (pay, unsubscribe, reset) answer 404 on purpose; their page is still audited.
      const expected = status < 400 || (status === 404 && path.includes("invalid"));
      if (!expected) {
        out.push({
          page: label,
          violations: [
            { id: "http", impact: "critical", help: `HTTP ${res?.status()}`, targets: [] },
          ],
          overflow: 0,
        });
        continue;
      }
      await page.waitForFunction(() =>
        document
          .getAnimations()
          .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
      );
      // Third-party frames (Stripe, Turnstile, GTM) aren't ours to fix and may have no document yet.
      const { violations } = await new AxeBuilder({ page })
        .withTags(WCAG)
        .exclude("nextjs-portal")
        .options({ iframes: false })
        .analyze();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      out.push({
        page: label,
        violations: violations.map((v) => ({
          id: v.id,
          impact: String(v.impact),
          help: v.help,
          targets: v.nodes.slice(0, 4).map((n) => n.target.join(" ")),
        })),
        overflow: overflow > 0 ? overflow : 0,
      });
    } catch (err) {
      out.push({
        page: label,
        violations: [
          {
            id: "error",
            impact: "critical",
            help: (err as Error).message.split(/\r?\n/)[0] ?? "error",
            targets: [],
          },
        ],
        overflow: 0,
      });
    }
  }
  return out;
}

async function sweep(page: Page, paths: string[]) {
  const results: Result[] = [];
  for (const p of paths) results.push(...(await audit(page, p)));
  const failing = results.filter((r) => r.violations.length || r.overflow);
  expect(failing, JSON.stringify(failing, null, 2)).toEqual([]);
  return results.length;
}

/** Every sitemap URL, keeping at most `perGroup` of each repeated template (blog posts, cities…). */
async function publicPaths(page: Page, perGroup = 2): Promise<string[]> {
  const xml = await (await page.request.get("/sitemap.xml")).text();
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname);
  const seen = new Map<string, number>();
  const picked = paths.filter((p) => {
    const parts = p.split("/").filter(Boolean);
    const group = parts.length > 1 ? parts.slice(0, -1).join("/") : p;
    const n = seen.get(group) ?? 0;
    seen.set(group, n + 1);
    return parts.length <= 1 || n < perGroup;
  });
  // Public pages the sitemap leaves out on purpose (no SEO value) but people still use.
  return [
    ...new Set([
      ...picked,
      "/book",
      "/login",
      "/forgot-password",
      "/reset-password?token=invalid",
      "/unsubscribe/invalid.token",
      "/pay/invalid.token",
    ]),
  ];
}

test("public pages: axe + layout at 1440 and 390 px", async ({ page }) => {
  test.setTimeout(1_800_000);
  const paths = await publicPaths(page);
  expect(paths.length).toBeGreaterThan(15);
  expect(await sweep(page, paths)).toBe(paths.length * VIEWPORTS.length);
});

test("client portal: axe + layout on every page at 1440 and 390 px", async ({ page }) => {
  test.setTimeout(1_200_000);
  const email = "priya.shah@example.com";
  await signIn(page, email, SEED_PASSWORD);
  await expect(page).toHaveURL(/\/account/, { timeout: 60_000 });
  const client = await db.client.findFirstOrThrow({
    where: { contacts: { some: { email } } },
    select: { id: true },
  });
  const [job, invoice, ticket, property, quote] = await Promise.all([
    db.job.findFirst({
      where: {
        clientId: client.id,
        deletedAt: null,
        status: { in: ["COMPLETED", "INVOICED", "PAID"] },
      },
      select: { id: true },
      orderBy: { windowStart: "desc" },
    }),
    db.invoice.findFirst({
      where: { clientId: client.id, deletedAt: null, status: { notIn: ["DRAFT", "VOID"] } },
      select: { id: true },
    }),
    db.ticket.findFirst({ where: { clientId: client.id }, select: { id: true } }),
    db.property.findFirst({
      where: { clientId: client.id, deletedAt: null },
      select: { id: true },
    }),
    db.quote.findFirst({
      where: { clientId: client.id, status: { in: ["SENT", "ACCEPTED", "VIEWED"] } },
      select: { id: true },
    }),
  ]);
  const paths = [
    "/account",
    "/account/bookings",
    "/account/invoices",
    "/account/quotes",
    "/account/support",
    "/account/support/new",
    "/account/properties",
    "/account/profile",
    ...(job ? [`/account/bookings/${job.id}`, `/account/bookings/${job.id}/report`] : []),
    ...(invoice ? [`/account/invoices/${invoice.id}`] : []),
    ...(ticket ? [`/account/support/${ticket.id}`] : []),
    ...(property ? [`/account/properties/${property.id}`] : []),
    ...(quote ? [`/account/quotes/${quote.id}`] : []),
  ];
  expect(paths.length).toBeGreaterThanOrEqual(12);
  await sweep(page, paths);
});

test("cleaner app: axe + layout on every page at 1440 and 390 px", async ({ page }) => {
  test.setTimeout(1_200_000);
  await signIn(page, "maria.santos@brightnest.test", SEED_PASSWORD);
  await expect(page).toHaveURL(/\/staff/, { timeout: 60_000 });
  const staff = await db.staff.findFirstOrThrow({
    where: { user: { email: "maria.santos@brightnest.test" } },
    select: { id: true },
  });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(
    new Date(),
  );
  const [job, teamJob] = await Promise.all([
    db.job.findFirst({
      where: {
        serviceDate: new Date(`${today}T00:00:00Z`),
        deletedAt: null,
        assignments: { some: { staffId: staff.id, draft: null } },
      },
      select: { id: true },
    }),
    db.job.findFirst({
      where: {
        deletedAt: null,
        status: { in: ["COMPLETED", "INVOICED", "PAID"] },
        assignments: { some: { staffId: staff.id } },
      },
      select: { id: true },
      orderBy: { windowStart: "desc" },
    }),
  ]);
  const paths = [
    "/staff",
    "/staff/schedule",
    "/staff/pay",
    "/staff/messages",
    "/staff/profile",
    "/staff/supplies",
    "/staff/time-off",
    "/staff/team",
    "/staff/team/kpis",
    ...(job ? [`/staff/jobs/${job.id}`] : []),
    ...(teamJob ? [`/staff/team/${teamJob.id}`] : []),
  ];
  await sweep(page, paths);
});
