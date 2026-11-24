import "server-only";

import { comparisonSchema, type Comparison } from "@/lib/content/settings";
import { db } from "@/server/db";

import { cached, TAGS } from "./cache";
import { frequencyDiscounts, startingPriceCents, type RuleRow } from "./pricing-display";
import { getPage, getSiteSettings } from "./site";

/** Current version of every active pricing rule (validFrom ≤ now < validTo). */
const getPricingRules = cached(
  async (): Promise<RuleRow[]> => {
    const now = new Date();
    const rules = await db.pricingRule.findMany({
      where: { active: true, deletedAt: null },
      include: {
        versions: {
          where: { validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] },
          orderBy: { version: "desc" },
          take: 1,
        },
      },
    });
    return rules.flatMap((r) => {
      const v = r.versions[0];
      return v
        ? [
            {
              key: r.key,
              type: r.type,
              amountType: v.amountType,
              amount: v.amount,
              conditions: (v.conditions ?? {}) as Record<string, unknown>,
            },
          ]
        : [];
    });
  },
  "pricing-rules",
  [TAGS.pricing],
);

export type ServiceCard = {
  slug: string;
  name: string;
  short: string | null;
  description: string | null;
  category: "RESIDENTIAL" | "COMMERCIAL";
  hours: { min: number; max: number } | null;
  /** Null = no published price (show the Settings placeholder). */
  startingPriceCents: number | null;
  customQuote: boolean;
};

export const listServices = cached(
  async (): Promise<ServiceCard[]> => {
    const [services, rules, settings] = await Promise.all([
      db.service.findMany({
        where: { active: true, deletedAt: null },
        orderBy: { sortOrder: "asc" },
      }),
      getPricingRules(),
      getSiteSettings(),
    ]);
    return services.map((s) => ({
      slug: s.slug,
      name: s.name,
      short: s.shortDescription,
      description: s.cardDescription ?? s.description,
      category: s.category,
      hours:
        s.typicalHoursMin && s.typicalHoursMax
          ? { min: s.typicalHoursMin, max: s.typicalHoursMax }
          : null,
      startingPriceCents: settings.pricingPublished ? startingPriceCents(s.slug, rules) : null,
      customQuote:
        s.pricingModel === "HOURLY" ||
        s.pricingModel === "CUSTOM_QUOTE" ||
        s.pricingModel === "FLAT_MONTHLY",
    }));
  },
  "services",
  [TAGS.services, TAGS.pricing, TAGS.settings],
);

export type ServiceDetail = ServiceCard & {
  eyebrow: string | null;
  heroTitle: string;
  heroIntro: string | null;
  teamSize: number;
  ctaTitle: string | null;
  ctaText: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  bookableOnline: boolean;
  rooms: { room: string; items: string[] }[];
  addOns: { name: string; priceCents: number | null }[];
  faqs: { question: string; answer: string }[];
  updatedAt: string;
};

export const getServiceDetail = cached(
  async (slug: string): Promise<ServiceDetail | null> => {
    const s = await db.service.findFirst({
      where: { slug, active: true, deletedAt: null },
      include: {
        checklistTemplate: { include: { items: { orderBy: { sortOrder: "asc" } } } },
        addOns: { where: { active: true, deletedAt: null }, orderBy: { sortOrder: "asc" } },
        faqs: { where: { status: "PUBLISHED", deletedAt: null }, orderBy: { sortOrder: "asc" } },
      },
    });
    if (!s) return null;
    const [cards, settings] = await Promise.all([listServices(), getSiteSettings()]);
    const card = cards.find((c) => c.slug === slug)!;
    const rooms: { room: string; items: string[] }[] = [];
    for (const item of s.checklistTemplate?.items ?? []) {
      const last = rooms.at(-1);
      if (last?.room === item.room) last.items.push(item.label);
      else rooms.push({ room: item.room, items: [item.label] });
    }
    return {
      ...card,
      eyebrow: s.eyebrow,
      heroTitle: s.heroTitle ?? s.name,
      heroIntro: s.heroIntro,
      teamSize: s.defaultTeamSize,
      ctaTitle: s.ctaTitle,
      ctaText: s.ctaText,
      seoTitle: s.seoTitle,
      seoDescription: s.seoDescription,
      bookableOnline: s.bookableOnline,
      rooms,
      addOns: s.addOns.map((a) => ({
        name: a.name,
        priceCents: settings.pricingPublished ? a.priceCents : null,
      })),
      faqs: s.faqs.map((f) => ({ question: f.question, answer: f.answer })),
      updatedAt: s.updatedAt.toISOString(),
    };
  },
  "service-detail",
  [TAGS.services, TAGS.pricing, TAGS.faqs, TAGS.settings],
);

/** Plans teaser: frequency discounts are business rules, shown even before prices are published. */
export const getPlanDiscounts = cached(
  async () => frequencyDiscounts(await getPricingRules()),
  "plan-discounts",
  [TAGS.pricing],
);

export async function getComparison(): Promise<Comparison> {
  const page = await getPage("fragments/regular-vs-deep");
  return comparisonSchema.safeParse(page?.blocks).data ?? { rows: [] };
}
