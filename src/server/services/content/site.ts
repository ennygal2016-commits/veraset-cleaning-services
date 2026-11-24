import "server-only";

import { parseHomeContent } from "@/lib/content/home";
import { liveWhere } from "@/lib/marketing/publishing";
import {
  PLACEHOLDER_DEFAULTS,
  placeholdersSchema,
  pricingPublishedSchema,
} from "@/lib/content/settings";
import { db } from "@/server/db";

import { cached, TAGS } from "./cache";

export type SiteSettings = {
  placeholders: typeof PLACEHOLDER_DEFAULTS;
  pricingPublished: boolean;
  officeEmail: string | null;
};

export const getSiteSettings = cached(
  async (): Promise<SiteSettings> => {
    const rows = await db.setting.findMany({
      where: {
        key: { in: ["marketing.placeholders", "pricing.published", "notifications.officeEmail"] },
      },
    });
    const get = (k: string) => rows.find((r) => r.key === k)?.value;
    const office = get("notifications.officeEmail") as { email?: string } | undefined;
    return {
      placeholders:
        placeholdersSchema.safeParse(get("marketing.placeholders") ?? {}).data ??
        PLACEHOLDER_DEFAULTS,
      pricingPublished:
        pricingPublishedSchema.safeParse(get("pricing.published") ?? {}).data?.published ?? false,
      officeEmail: office?.email ?? null,
    };
  },
  "site-settings",
  [TAGS.settings],
);

export type PageContent = {
  slug: string;
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  blocks: unknown;
  updatedAt: string;
};

/** A published CmsPage by slug (en-CA). */
export const getPage = cached(
  async (slug: string): Promise<PageContent | null> => {
    const page = await db.cmsPage.findFirst({
      where: { slug, locale: "en-CA", deletedAt: null, ...liveWhere(new Date()) },
    });
    if (!page) return null;
    return {
      slug: page.slug,
      title: page.title,
      seoTitle: page.seoTitle,
      seoDescription: page.seoDescription,
      blocks: page.blocks,
      updatedAt: page.updatedAt.toISOString(),
    };
  },
  "cms-page",
  [TAGS.pages],
);

export async function getHomeContent() {
  const page = await getPage("home");
  return { content: parseHomeContent(page?.blocks), page };
}

/** Slugs of live CMS pages without their own route file (rendered by (marketing)/[...slug]). */
const CORE = new Set([
  "home",
  "pricing",
  "how-it-works",
  "about",
  "reviews",
  "faq",
  "cleaning-resources",
  "careers",
  "contact",
  "privacy",
  "terms",
  "accessibility",
]);
export const listCustomPageSlugs = cached(
  async (): Promise<string[]> =>
    (
      await db.cmsPage.findMany({
        where: { locale: "en-CA", deletedAt: null, ...liveWhere(new Date()) },
        select: { slug: true },
      })
    )
      .map((p) => p.slug)
      .filter((s) => !CORE.has(s) && !s.startsWith("fragments/")),
  "cms-custom-slugs",
  [TAGS.pages],
);
