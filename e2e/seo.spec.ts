/**
 * Phase 21 SEO checks over every URL in the sitemap (plain HTTP, no browser): 200, one <title>,
 * a meta description, exactly one canonical pointing at the page itself, valid JSON-LD
 * (src/lib/seo-checks/jsonld.ts); robots.txt points at the sitemap; legacy URLs 301 to the new ones;
 * private areas never appear in the sitemap.
 */
import { expect, test } from "@playwright/test";

import { validateJsonLd } from "../src/lib/seo-checks/jsonld";

test.beforeEach(({}, testInfo) =>
  test.skip(testInfo.project.name !== "desktop", "SEO checks are viewport-independent"),
);

const GOOGLEBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const attr = (tag: string, name: string) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? null;

test("every sitemap URL: 200, title, description, self canonical, valid JSON-LD", async ({
  request,
}) => {
  test.setTimeout(900_000);
  const xml = await (await request.get("/sitemap.xml")).text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
  expect(urls.length).toBeGreaterThan(15);
  const paths = urls.map((u) => new URL(u).pathname);
  expect(new Set(paths).size, "duplicate sitemap URLs").toBe(paths.length);
  expect(
    paths.filter((p) => /^\/(admin|account|staff|api|login|pay|unsubscribe|dev)(\/|$)/.test(p)),
  ).toEqual([]);

  const problems: string[] = [];
  for (const path of paths) {
    // Crawlers get metadata in <head> (Next.js streams it into the body for other user agents).
    const res = await request.get(path, { maxRedirects: 0, headers: { "user-agent": GOOGLEBOT } });
    if (res.status() !== 200) {
      problems.push(`${path}: HTTP ${res.status()}`);
      continue;
    }
    const html = await res.text();
    // Static (production) pages carry metadata in <head>; the dev server streams it into the
    // body. Either way there must be exactly one of each in the document.
    const head = html;
    const titles = head.match(/<title>[^<]*<\/title>/g) ?? [];
    if (titles.length !== 1 || /<title>\s*<\/title>/.test(titles[0] ?? ""))
      problems.push(`${path}: expected one non-empty <title>, found ${titles.length}`);
    const desc = [...head.matchAll(/<meta[^>]+name="description"[^>]*>/g)];
    if (desc.length !== 1 || (attr(desc[0]![0], "content") ?? "").length < 50)
      problems.push(`${path}: meta description missing or under 50 characters`);
    const canon = [...head.matchAll(/<link[^>]+rel="canonical"[^>]*>/g)];
    if (canon.length !== 1) problems.push(`${path}: ${canon.length} canonical links`);
    else {
      const href = attr(canon[0]![0], "href") ?? "";
      if (new URL(href).pathname.replace(/\/$/, "") !== path.replace(/\/$/, ""))
        problems.push(`${path}: canonical points to ${href}`);
    }
    if (/<meta[^>]+name="robots"[^>]+noindex/.test(head))
      problems.push(`${path}: in the sitemap but marked noindex`);
    for (const m of html.matchAll(
      /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
    )) {
      for (const p of validateJsonLd(m[1]!)) problems.push(`${path}: JSON-LD ${p}`);
    }
  }
  expect(problems, problems.join("\n")).toEqual([]);
});

test("robots.txt allows the site, blocks private areas and lists the sitemap", async ({
  request,
}) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toMatch(/Sitemap: https?:\/\/[^\s]+\/sitemap\.xml/);
  for (const p of ["/admin", "/account", "/staff", "/api"])
    expect(robots).toContain(`Disallow: ${p}`);
});

test("legacy URLs redirect permanently to their new home", async ({ request }) => {
  const cases: [string, string][] = [
    ["/services/deep-cleaning", "/cleaning-services/deep-cleaning"],
    ["/locations/sudbury", "/service-areas/sudbury"],
    ["/blog", "/cleaning-resources"],
    ["/book-now", "/book"],
    ["/contact-us", "/contact"],
    ["/privacy-policy", "/privacy"],
  ];
  for (const [from, to] of cases) {
    const res = await request.get(from, { maxRedirects: 0 });
    expect([301, 308], `${from} status`).toContain(res.status());
    expect(new URL(res.headers().location!, "http://x").pathname).toBe(to);
  }
});
