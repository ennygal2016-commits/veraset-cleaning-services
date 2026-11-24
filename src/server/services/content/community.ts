import "server-only";

import type { Prisma } from "@prisma/client";

import { db } from "@/server/db";

import { cached, TAGS } from "./cache";

/** A city page is public when the city is active and its page is published (or its schedule has passed). */
export function cityLive(now = new Date()): Prisma.CityWhereInput {
  return {
    active: true,
    deletedAt: null,
    OR: [
      { pageStatus: "PUBLISHED", OR: [{ publishedAt: null }, { publishedAt: { lte: now } }] },
      { pageStatus: "SCHEDULED", publishedAt: { lte: now } },
    ],
  };
}

/** Sample reviews (seed placeholders) are never shown in production. */
const showSamples = () => process.env.NODE_ENV !== "production";

export type CityCard = { slug: string; name: string; lat: number | null; lng: number | null };
export type CityDetail = CityCard & {
  headline: string;
  intro: string | null;
  neighbourhoods: string[];
  seoTitle: string | null;
  seoDescription: string | null;
  body: unknown;
  updatedAt: string;
};

export const listCities = cached(
  async (): Promise<CityCard[]> =>
    (
      await db.city.findMany({
        where: cityLive(),
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      })
    ).map((c) => ({ slug: c.slug, name: c.name, lat: c.latitude, lng: c.longitude })),
  "cities",
  [TAGS.cities],
);

export const getCity = cached(
  async (slug: string): Promise<(CityDetail & { id: string }) | null> => {
    const c = await db.city.findFirst({ where: { slug, ...cityLive() } });
    if (!c) return null;
    return {
      id: c.id,
      slug: c.slug,
      name: c.name,
      lat: c.latitude,
      lng: c.longitude,
      headline: c.headline ?? `Cleaning Services in ${c.name}`,
      intro: c.intro,
      neighbourhoods: c.neighbourhoods,
      seoTitle: c.seoTitle,
      seoDescription: c.seoDescription,
      body: c.body,
      updatedAt: c.updatedAt.toISOString(),
    };
  },
  "city",
  [TAGS.cities],
);

export type ReviewCard = {
  id: string;
  rating: number;
  body: string;
  author: string;
  location: string | null;
  service: string | null;
  isSample: boolean;
  source: "INTERNAL" | "GOOGLE";
};

export const listReviews = cached(
  async (
    opts: { serviceSlug?: string; citySlug?: string; limit?: number } = {},
  ): Promise<ReviewCard[]> => {
    const where: Prisma.ReviewWhereInput = {
      status: "PUBLISHED",
      deletedAt: null,
      ...(showSamples() ? {} : { isSample: false }),
      ...(opts.serviceSlug ? { service: { slug: opts.serviceSlug } } : {}),
      ...(opts.citySlug ? { city: { slug: opts.citySlug } } : {}),
    };
    const rows = await db.review.findMany({
      where,
      include: { service: true },
      orderBy: [{ featured: "desc" }, { rating: "desc" }, { reviewedAt: "desc" }],
      take: opts.limit ?? 6,
    });
    return rows.map((r) => ({
      id: r.id,
      rating: r.rating,
      body: r.body,
      author: r.authorName,
      location: r.authorLocation,
      service: r.service?.name ?? null,
      isSample: r.isSample,
      source: r.source,
    }));
  },
  "reviews",
  [TAGS.reviews],
);

/** Average of real published reviews only. Null until there is at least one (show the placeholder). */
export const getRatingSummary = cached(
  async (): Promise<{ value: number; count: number } | null> => {
    const agg = await db.review.aggregate({
      where: { status: "PUBLISHED", isSample: false, deletedAt: null },
      _avg: { rating: true },
      _count: true,
    });
    return agg._count > 0 && agg._avg.rating ? { value: agg._avg.rating, count: agg._count } : null;
  },
  "rating-summary",
  [TAGS.reviews],
);

export type FaqItem = { question: string; answer: string; category: string };

export const listFaqs = cached(
  async (opts: { featured?: boolean; general?: boolean } = {}): Promise<FaqItem[]> =>
    (
      await db.faq.findMany({
        where: {
          status: "PUBLISHED",
          deletedAt: null,
          ...(opts.featured ? { featured: true } : {}),
          ...(opts.general ? { serviceId: null } : {}),
        },
        orderBy: [{ sortOrder: "asc" }],
      })
    ).map((f) => ({ question: f.question, answer: f.answer, category: f.category })),
  "faqs",
  [TAGS.faqs],
);

export type TeamCard = {
  id: string;
  name: string;
  role: string;
  bio: string;
  photo: { src: string; width: number | null; height: number | null } | null;
};

export const listTeam = cached(
  async (): Promise<TeamCard[]> => {
    const now = new Date();
    const rows = await db.teamBio.findMany({
      where: {
        deletedAt: null,
        OR: [{ status: "PUBLISHED" }, { status: "SCHEDULED", publishedAt: { lte: now } }],
      },
      include: { photo: { select: { id: true, width: true, height: true, deletedAt: true } } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    return rows.map((t) => ({
      id: t.id,
      name: t.name,
      role: t.role,
      bio: t.bio,
      photo:
        t.photo && !t.photo.deletedAt
          ? { src: `/media/${t.photo.id}`, width: t.photo.width, height: t.photo.height }
          : null,
    }));
  },
  "team",
  [TAGS.team],
);
