import type { MetadataRoute } from "next";

import { absoluteUrl } from "@/lib/seo";
import { listCategories, listPostSlugs } from "@/server/services/content/blog";
import { listServices } from "@/server/services/content/catalog";
import { listCities } from "@/server/services/content/community";
import { listCustomPageSlugs } from "@/server/services/content/site";

export const revalidate = 3600;

const STATIC: [string, number][] = [
  ["/", 1],
  ["/cleaning-services", 0.9],
  ["/service-areas", 0.9],
  ["/pricing", 0.8],
  ["/contact", 0.8],
  ["/how-it-works", 0.6],
  ["/about", 0.5],
  ["/reviews", 0.6],
  ["/faq", 0.6],
  ["/cleaning-resources", 0.5],
  ["/careers", 0.4],
  ["/privacy", 0.2],
  ["/terms", 0.2],
  ["/accessibility", 0.2],
];

const STATIC_EXTRA = ["/gift-cards"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [services, cities, posts, categories, custom] = await Promise.all([
    listServices(),
    listCities(),
    listPostSlugs(),
    listCategories(),
    listCustomPageSlugs(),
  ]);
  return [
    ...STATIC.map(([path, priority]) => ({
      url: absoluteUrl(path),
      priority,
      changeFrequency: "weekly" as const,
    })),
    ...services.map((s) => ({
      url: absoluteUrl(`/cleaning-services/${s.slug}`),
      priority: 0.9,
      changeFrequency: "weekly" as const,
    })),
    ...cities.map((c) => ({
      url: absoluteUrl(`/service-areas/${c.slug}`),
      priority: 0.8,
      changeFrequency: "weekly" as const,
    })),
    ...categories.map((c) => ({
      url: absoluteUrl(`/cleaning-resources/category/${c.slug}`),
      priority: 0.4,
      changeFrequency: "weekly" as const,
    })),
    ...custom.map((slug) => ({
      url: absoluteUrl(`/${slug}`),
      priority: 0.5,
      changeFrequency: "monthly" as const,
    })),
    ...STATIC_EXTRA.map((path) => ({
      url: absoluteUrl(path),
      priority: 0.4,
      changeFrequency: "monthly" as const,
    })),
    ...posts.map((p) => ({
      url: absoluteUrl(`/cleaning-resources/${p.slug}`),
      lastModified: p.updatedAt,
      priority: 0.5,
      changeFrequency: "monthly" as const,
    })),
  ];
}
