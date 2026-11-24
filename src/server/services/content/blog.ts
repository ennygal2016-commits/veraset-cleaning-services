import "server-only";

import type { Prisma } from "@prisma/client";

import { parseBlocks, readingMinutes, type Block } from "@/lib/content/blocks";
import { db } from "@/server/db";

import { cached, TAGS } from "./cache";

export const POSTS_PER_PAGE = 6;

export type PostCard = {
  slug: string;
  title: string;
  excerpt: string | null;
  category: string | null;
  author: string | null;
  publishedAt: string;
  minutes: number;
};
export type PostDetail = PostCard & {
  body: Block[];
  cover: { src: string; alt: string } | null;
  tags: string[];
  seoTitle: string | null;
  seoDescription: string | null;
  updatedAt: string;
};

/** Live posts: published, or scheduled with the time passed. Built per call so "now" is current. */
const live = (): Prisma.BlogPostWhereInput => ({
  deletedAt: null,
  locale: "en-CA",
  publishedAt: { lte: new Date() },
  status: { in: ["PUBLISHED", "SCHEDULED"] },
});

function toCard(p: {
  slug: string;
  title: string;
  excerpt: string | null;
  category: string | null;
  authorName: string | null;
  publishedAt: Date | null;
  body: unknown;
}): PostCard {
  return {
    slug: p.slug,
    title: p.title,
    excerpt: p.excerpt,
    category: p.category,
    author: p.authorName,
    publishedAt: (p.publishedAt ?? new Date(0)).toISOString(),
    minutes: readingMinutes(parseBlocks(p.body, `post ${p.slug}`)),
  };
}

export const categorySlug = (category: string) =>
  category
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

export const listPosts = cached(
  async (
    opts: { category?: string; page?: number } = {},
  ): Promise<{ posts: PostCard[]; total: number; pages: number; page: number }> => {
    const categories = await listCategories();
    const category = opts.category
      ? categories.find((c) => c.slug === opts.category)?.name
      : undefined;
    const where: Prisma.BlogPostWhereInput = { ...live(), ...(category ? { category } : {}) };
    const total = await db.blogPost.count({ where });
    const pages = Math.max(1, Math.ceil(total / POSTS_PER_PAGE));
    const page = Math.min(Math.max(1, opts.page ?? 1), pages);
    const rows = await db.blogPost.findMany({
      where,
      orderBy: { publishedAt: "desc" },
      skip: (page - 1) * POSTS_PER_PAGE,
      take: POSTS_PER_PAGE,
    });
    return { posts: rows.map(toCard), total, pages, page };
  },
  "blog-list",
  [TAGS.blog],
);

export const listCategories = cached(
  async (): Promise<{ name: string; slug: string; count: number }[]> => {
    const groups = await db.blogPost.groupBy({
      by: ["category"],
      where: { ...live() },
      _count: true,
      orderBy: { category: "asc" },
    });
    return groups
      .filter((g) => g.category)
      .map((g) => ({ name: g.category!, slug: categorySlug(g.category!), count: g._count }));
  },
  "blog-categories",
  [TAGS.blog],
);

export const getPost = cached(
  async (slug: string): Promise<PostDetail | null> => {
    const p = await db.blogPost.findFirst({ where: { ...live(), slug } });
    if (!p) return null;
    const cover =
      p.coverImageKey && /^[0-9a-f-]{36}$/i.test(p.coverImageKey)
        ? { src: `/media/${p.coverImageKey}`, alt: p.coverImageAlt ?? "" }
        : null;
    return {
      ...toCard(p),
      body: parseBlocks(p.body, `post ${slug}`),
      cover,
      tags: p.tags,
      seoTitle: p.seoTitle,
      seoDescription: p.seoDescription,
      updatedAt: p.updatedAt.toISOString(),
    };
  },
  "blog-post",
  [TAGS.blog],
);

/** Same category first, then shared tags, then most recent. */
export const getRelatedPosts = cached(
  async (slug: string): Promise<PostCard[]> => {
    const limit = 3;
    const post = await db.blogPost.findFirst({ where: { slug } });
    if (!post) return [];
    const others = await db.blogPost.findMany({
      where: { ...live(), slug: { not: slug } },
      orderBy: { publishedAt: "desc" },
      take: 30,
    });
    const score = (o: (typeof others)[number]) =>
      (o.category === post.category ? 10 : 0) + o.tags.filter((t) => post.tags.includes(t)).length;
    return others
      .map((o, i) => ({ o, s: score(o), i }))
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .slice(0, limit)
      .map(({ o }) => toCard(o));
  },
  "blog-related",
  [TAGS.blog],
);

export const listPostSlugs = async () =>
  (await db.blogPost.findMany({ where: live(), select: { slug: true, updatedAt: true } })).map(
    (p) => ({ slug: p.slug, updatedAt: p.updatedAt.toISOString() }),
  );
