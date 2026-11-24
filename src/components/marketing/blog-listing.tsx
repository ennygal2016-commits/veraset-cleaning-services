import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { pageMetadata } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { listCategories, listPosts } from "@/server/services/content/blog";
import { getPage } from "@/server/services/content/site";

import { PageHero } from "./page-hero";
import { PostCard } from "./post-card";
import { Section } from "./section";

/** Static, crawlable URLs: /cleaning-resources[/category/{slug}][/page/{n}] */
export const blogHref = (category?: string, page = 1) =>
  `/cleaning-resources${category ? `/category/${category}` : ""}${page > 1 ? `/page/${page}` : ""}`;

export async function blogListingMetadata(category?: string, page = 1): Promise<Metadata> {
  const [cms, categories] = await Promise.all([getPage("cleaning-resources"), listCategories()]);
  const name = category ? categories.find((c) => c.slug === category)?.name : undefined;
  const title = `${name ? `${name} — ` : ""}${cms?.seoTitle ?? "Cleaning Tips & Guides"}${page > 1 ? ` (page ${page})` : ""}`;
  return pageMetadata({
    title,
    description: cms?.seoDescription ?? "Practical cleaning guides from the Brightnest team.",
    path: blogHref(category, page),
  });
}

/** Params for every category × page combination (generateStaticParams). */
export async function blogStaticParams() {
  const categories = await listCategories();
  const all = await listPosts({});
  const pages = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  const perCategory = await Promise.all(
    categories.map(async (c) => ({
      category: c.slug,
      pages: (await listPosts({ category: c.slug })).pages,
    })),
  );
  return { categories: perCategory, allPages: pages(all.pages) };
}

export async function BlogListing({ category, page = 1 }: { category?: string; page?: number }) {
  const [cms, categories, result] = await Promise.all([
    getPage("cleaning-resources"),
    listCategories(),
    listPosts({ category, page }),
  ]);
  if (category && !categories.some((c) => c.slug === category)) notFound();
  if (page > result.pages) notFound();
  const current = categories.find((c) => c.slug === category);
  return (
    <>
      <PageHero
        crumbs={[
          { name: "Cleaning resources", path: "/cleaning-resources" },
          ...(current ? [{ name: current.name, path: blogHref(current.slug) }] : []),
        ]}
        eyebrow="Blog"
        title={current ? `${current.name} guides` : (cms?.title ?? "Cleaning resources")}
        intro="Practical guides for keeping your home and workplace clean between visits."
      />
      <Section tone="surface" className="!pt-14">
        <nav aria-label="Categories" className="mb-10 flex flex-wrap gap-2">
          {[
            {
              name: "All",
              slug: undefined as string | undefined,
              count: undefined as number | undefined,
            },
            ...categories,
          ].map((c) => {
            const active = c.slug === category;
            return (
              <Link
                key={c.name}
                href={blogHref(c.slug)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-pill border px-4 text-[15px] font-medium",
                  active
                    ? "border-green bg-green-tint text-green-dark"
                    : "border-line-strong text-ink hover:border-green",
                )}
              >
                {c.name}
                {c.count !== undefined && <span className="ml-1.5 text-ink-muted">{c.count}</span>}
              </Link>
            );
          })}
        </nav>
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {result.posts.map((p) => (
            <li key={p.slug} className="relative">
              <PostCard post={p} />
            </li>
          ))}
        </ul>
        {result.pages > 1 && (
          <nav aria-label="Pagination" className="mt-12 flex items-center justify-center gap-3">
            {result.page > 1 && (
              <Link
                href={blogHref(category, result.page - 1)}
                rel="prev"
                className="inline-flex min-h-11 items-center gap-1 rounded-pill border border-line-strong px-4 font-semibold text-ink"
              >
                <ChevronLeft aria-hidden className="size-4" /> Newer
              </Link>
            )}
            <span className="px-2 text-[15px] text-ink-2">
              Page {result.page} of {result.pages}
            </span>
            {result.page < result.pages && (
              <Link
                href={blogHref(category, result.page + 1)}
                rel="next"
                className="inline-flex min-h-11 items-center gap-1 rounded-pill border border-line-strong px-4 font-semibold text-ink"
              >
                Older <ChevronRight aria-hidden className="size-4" />
              </Link>
            )}
          </nav>
        )}
      </Section>
    </>
  );
}
