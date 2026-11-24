/**
 * Admin CMS for pages, blog posts and city pages. Bodies are always validated content blocks
 * (lib/content/blocks.ts; the home page is its own schema). Every save goes through publishState
 * (draft / publish now / schedule / archive), is audited, and revalidates the affected public pages
 * (cache tags + the exact paths) so a published change is live immediately.
 */
import "server-only";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { blockSchema } from "@/lib/content/blocks";
import { homeContentSchema } from "@/lib/content/home";
import {
  PATH_SLUG_RE,
  publishState,
  SLUG_RE,
  type PublishAction,
} from "@/lib/marketing/publishing";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { revalidatePublic, TAGS } from "@/server/services/content/cache";

type Actor = { id: string };
export type SaveResult =
  { ok: true; id: string; status: string } | { ok: false; error: string; field?: string };

const seo = {
  seoTitle: z.string().trim().max(70).optional().default(""),
  seoDescription: z.string().trim().max(200).optional().default(""),
};
const publish = {
  action: z.enum(["draft", "publish", "schedule", "archive"]),
  publishAt: z.string().optional().default(""),
};

/** Reserved first segments: app areas and existing marketing routes can't be shadowed by a CMS page. */
const RESERVED =
  /^(admin|account|staff|api|login|media|pay|unsubscribe|book|blog|cleaning-services|cleaning-resources|service-areas|gift-cards|_next)(\/|$)/;

function blocksOf(
  raw: unknown,
  slug?: string,
): { ok: true; value: Prisma.InputJsonValue } | { ok: false; error: string } {
  if (slug === "home") {
    const r = homeContentSchema.safeParse(raw);
    return r.success
      ? { ok: true, value: r.data as Prisma.InputJsonValue }
      : {
          ok: false,
          error: `Home page content: ${r.error.issues[0]?.path.join(".")} ${r.error.issues[0]?.message}`,
        };
  }
  const r = z.array(blockSchema).max(400).safeParse(raw);
  return r.success
    ? { ok: true, value: r.data as Prisma.InputJsonValue }
    : { ok: false, error: `Content: ${r.error.issues[0]?.message ?? "invalid block"}` };
}

const at = (s: string) => (s ? new Date(s) : null);
const dup = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

// ─── Pages ───────────────────────────────────────────────────────────────────────
const pageSchema = z.object({
  id: z.uuid().optional(),
  title: z.string().trim().min(1, "Add a title").max(150),
  slug: z.string().trim().toLowerCase().max(120),
  blocks: z.unknown(),
  ...seo,
  ...publish,
});
export type PageInput = z.input<typeof pageSchema>;

export const pagePath = (slug: string) =>
  slug === "home" ? "/" : slug.startsWith("fragments/") ? null : `/${slug}`;

export async function savePage(
  actor: Actor,
  raw: PageInput,
  now = new Date(),
): Promise<SaveResult> {
  const p = pageSchema.safeParse(raw);
  if (!p.success)
    return {
      ok: false,
      error: p.error.issues[0]!.message,
      field: String(p.error.issues[0]!.path[0]),
    };
  const d = p.data;
  const current = d.id
    ? await db.cmsPage.findFirst({ where: { id: d.id, deletedAt: null } })
    : null;
  if (d.id && !current) return { ok: false, error: "Page not found." };
  const slug = current?.slug === "home" ? "home" : d.slug;
  if (slug !== "home" && !PATH_SLUG_RE.test(slug))
    return { ok: false, error: "Use lower-case letters, numbers, hyphens and /.", field: "slug" };
  if (!current && RESERVED.test(slug))
    return { ok: false, error: "That address is used by another part of the site.", field: "slug" };
  const body = blocksOf(d.blocks, slug);
  if (!body.ok) return { ok: false, error: body.error, field: "blocks" };
  const state = publishState(d.action as PublishAction, {
    at: at(d.publishAt),
    current: current?.publishedAt ?? null,
    now,
  });
  if (!state.ok) return { ok: false, error: state.error, field: "publishAt" };
  const data = {
    title: d.title,
    slug,
    blocks: body.value,
    seoTitle: d.seoTitle || null,
    seoDescription: d.seoDescription || null,
    status: state.status,
    publishedAt: state.publishedAt,
  };
  try {
    const row = current
      ? await db.cmsPage.update({ where: { id: current.id }, data })
      : await db.cmsPage.create({ data: { ...data, createdById: actor.id } });
    await logAudit({
      actor,
      action: current ? "UPDATE" : "CREATE",
      entity: "CmsPage",
      entityId: row.id,
      before: current ? { status: current.status, slug: current.slug } : undefined,
      after: { slug, status: state.status, publishedAt: state.publishedAt },
    });
    const paths = [
      pagePath(slug),
      current && current.slug !== slug ? pagePath(current.slug) : null,
    ].filter((x): x is string => Boolean(x));
    await revalidatePublic([TAGS.pages], [...paths, "/sitemap.xml"]);
    return { ok: true, id: row.id, status: state.status };
  } catch (err) {
    if (dup(err))
      return { ok: false, error: "Another page already uses that address.", field: "slug" };
    throw err;
  }
}

// ─── Blog posts ──────────────────────────────────────────────────────────────────
const postSchema = z.object({
  id: z.uuid().optional(),
  title: z.string().trim().min(1, "Add a title").max(150),
  slug: z.string().trim().toLowerCase().max(120),
  excerpt: z.string().trim().max(300).optional().default(""),
  category: z.string().trim().max(60).optional().default(""),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  authorName: z.string().trim().max(80).optional().default(""),
  coverImageId: z
    .union([z.literal(""), z.uuid()])
    .optional()
    .default(""),
  coverImageAlt: z.string().trim().max(200).optional().default(""),
  body: z.unknown(),
  ...seo,
  ...publish,
});
export type PostInput = z.input<typeof postSchema>;

export async function savePost(
  actor: Actor,
  raw: PostInput,
  now = new Date(),
): Promise<SaveResult> {
  const p = postSchema.safeParse(raw);
  if (!p.success)
    return {
      ok: false,
      error: p.error.issues[0]!.message,
      field: String(p.error.issues[0]!.path[0]),
    };
  const d = p.data;
  if (!SLUG_RE.test(d.slug))
    return { ok: false, error: "Use lower-case letters, numbers and hyphens.", field: "slug" };
  const current = d.id
    ? await db.blogPost.findFirst({ where: { id: d.id, deletedAt: null } })
    : null;
  if (d.id && !current) return { ok: false, error: "Post not found." };
  const body = blocksOf(d.body);
  if (!body.ok) return { ok: false, error: body.error, field: "body" };
  if (d.action === "publish" && !Array.isArray(d.body))
    return { ok: false, error: "Write the post first.", field: "body" };
  const state = publishState(d.action as PublishAction, {
    at: at(d.publishAt),
    current: current?.publishedAt ?? null,
    now,
  });
  if (!state.ok) return { ok: false, error: state.error, field: "publishAt" };
  const data = {
    title: d.title,
    slug: d.slug,
    excerpt: d.excerpt || null,
    category: d.category || null,
    tags: d.tags,
    authorName: d.authorName || null,
    coverImageKey: d.coverImageId || null,
    coverImageAlt: d.coverImageAlt || null,
    body: body.value,
    seoTitle: d.seoTitle || null,
    seoDescription: d.seoDescription || null,
    status: state.status,
    publishedAt: state.publishedAt,
  };
  try {
    const row = current
      ? await db.blogPost.update({ where: { id: current.id }, data })
      : await db.blogPost.create({ data: { ...data, createdById: actor.id } });
    await logAudit({
      actor,
      action: current ? "UPDATE" : "CREATE",
      entity: "BlogPost",
      entityId: row.id,
      after: { slug: d.slug, status: state.status, publishedAt: state.publishedAt },
    });
    await revalidatePublic(
      [TAGS.blog],
      [`/cleaning-resources/${d.slug}`, "/cleaning-resources", "/sitemap.xml"],
    );
    return { ok: true, id: row.id, status: state.status };
  } catch (err) {
    if (dup(err))
      return { ok: false, error: "Another post already uses that address.", field: "slug" };
    throw err;
  }
}

// ─── City pages ──────────────────────────────────────────────────────────────────
const citySchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Add the city name").max(80),
  slug: z.string().trim().toLowerCase().max(80),
  headline: z.string().trim().max(150).optional().default(""),
  intro: z.string().trim().max(600).optional().default(""),
  neighbourhoods: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  body: z.unknown(),
  active: z.boolean().default(true),
  ...seo,
  ...publish,
});
export type CityInput = z.input<typeof citySchema>;

export async function saveCity(
  actor: Actor,
  raw: CityInput,
  now = new Date(),
): Promise<SaveResult> {
  const p = citySchema.safeParse(raw);
  if (!p.success)
    return {
      ok: false,
      error: p.error.issues[0]!.message,
      field: String(p.error.issues[0]!.path[0]),
    };
  const d = p.data;
  if (!SLUG_RE.test(d.slug))
    return { ok: false, error: "Use lower-case letters, numbers and hyphens.", field: "slug" };
  const current = d.id ? await db.city.findFirst({ where: { id: d.id, deletedAt: null } }) : null;
  if (d.id && !current) return { ok: false, error: "City not found." };
  const body = blocksOf(d.body ?? []);
  if (!body.ok) return { ok: false, error: body.error, field: "body" };
  const state = publishState(d.action as PublishAction, {
    at: at(d.publishAt),
    current: current?.publishedAt ?? null,
    now,
  });
  if (!state.ok) return { ok: false, error: state.error, field: "publishAt" };
  const data = {
    name: d.name,
    slug: d.slug,
    headline: d.headline || null,
    intro: d.intro || null,
    neighbourhoods: d.neighbourhoods,
    body: body.value,
    active: d.active,
    seoTitle: d.seoTitle || null,
    seoDescription: d.seoDescription || null,
    pageStatus: state.status,
    publishedAt: state.publishedAt,
  };
  try {
    const row = current
      ? await db.city.update({ where: { id: current.id }, data })
      : await db.city.create({
          data: {
            ...data,
            province: "ON",
            sortOrder: (await db.city.count()) + 1,
            createdById: actor.id,
          },
        });
    await logAudit({
      actor,
      action: current ? "UPDATE" : "CREATE",
      entity: "City",
      entityId: row.id,
      before: current ? { pageStatus: current.pageStatus, slug: current.slug } : undefined,
      after: { slug: d.slug, pageStatus: state.status, active: d.active },
    });
    const paths = [
      "/service-areas",
      `/service-areas/${d.slug}`,
      "/sitemap.xml",
      ...(current && current.slug !== d.slug ? [`/service-areas/${current.slug}`] : []),
    ];
    await revalidatePublic([TAGS.cities], paths);
    return { ok: true, id: row.id, status: state.status };
  } catch (err) {
    if (dup(err))
      return { ok: false, error: "Another city already uses that address.", field: "slug" };
    throw err;
  }
}

// ─── Soft delete ─────────────────────────────────────────────────────────────────
export async function deleteContent(actor: Actor, kind: "page" | "post" | "city", id: string) {
  const now = new Date();
  if (kind === "page") {
    const p = await db.cmsPage.findFirst({ where: { id, deletedAt: null } });
    if (!p) return { ok: false as const, error: "Not found." };
    if (p.slug === "home" || !RESERVED_FREE(p.slug))
      return { ok: false as const, error: "Core pages can be unpublished but not deleted." };
    await db.cmsPage.update({ where: { id }, data: { deletedAt: now } });
    await revalidatePublic(
      [TAGS.pages],
      [pagePath(p.slug)].filter((x): x is string => Boolean(x)),
    );
  } else if (kind === "post") {
    const p = await db.blogPost.update({ where: { id }, data: { deletedAt: now } });
    await revalidatePublic([TAGS.blog], [`/cleaning-resources/${p.slug}`, "/cleaning-resources"]);
  } else {
    if (await db.serviceZone.count({ where: { cityId: id, deletedAt: null, active: true } }))
      return {
        ok: false as const,
        error: "This city has active service zones. Unpublish the page instead.",
      };
    const c = await db.city.update({ where: { id }, data: { deletedAt: now } });
    await revalidatePublic([TAGS.cities], ["/service-areas", `/service-areas/${c.slug}`]);
  }
  await logAudit({
    actor,
    action: "DELETE",
    entity: kind === "page" ? "CmsPage" : kind === "post" ? "BlogPost" : "City",
    entityId: id,
  });
  return { ok: true as const };
}

/** Pages with their own route file (seeded) can't be deleted, only edited/unpublished. */
const CORE_PAGES = new Set([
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
const RESERVED_FREE = (slug: string) => !CORE_PAGES.has(slug) && !slug.startsWith("fragments/");

// ─── Scheduled publishing (worker) ──────────────────────────────────────────────
/** Flips due SCHEDULED items to PUBLISHED and revalidates. Reads already treat them as live. */
export async function publishDue(now = new Date()) {
  const [pages, posts, cities, team] = await Promise.all([
    db.cmsPage.findMany({
      where: { status: "SCHEDULED", publishedAt: { lte: now }, deletedAt: null },
      select: { id: true, slug: true },
    }),
    db.blogPost.findMany({
      where: { status: "SCHEDULED", publishedAt: { lte: now }, deletedAt: null },
      select: { id: true, slug: true },
    }),
    db.city.findMany({
      where: { pageStatus: "SCHEDULED", publishedAt: { lte: now }, deletedAt: null },
      select: { id: true, slug: true },
    }),
    db.teamBio.findMany({
      where: { status: "SCHEDULED", publishedAt: { lte: now }, deletedAt: null },
      select: { id: true },
    }),
  ]);
  if (pages.length)
    await db.cmsPage.updateMany({
      where: { id: { in: pages.map((p) => p.id) } },
      data: { status: "PUBLISHED" },
    });
  if (posts.length)
    await db.blogPost.updateMany({
      where: { id: { in: posts.map((p) => p.id) } },
      data: { status: "PUBLISHED" },
    });
  if (cities.length)
    await db.city.updateMany({
      where: { id: { in: cities.map((c) => c.id) } },
      data: { pageStatus: "PUBLISHED" },
    });
  if (team.length)
    await db.teamBio.updateMany({
      where: { id: { in: team.map((t) => t.id) } },
      data: { status: "PUBLISHED" },
    });
  const total = pages.length + posts.length + cities.length + team.length;
  if (total) {
    await logAudit({
      actor: null,
      action: "UPDATE",
      entity: "Content",
      reason: `Scheduled publish: ${total} item(s)`,
    });
    await revalidatePublic(
      [
        ...(pages.length ? [TAGS.pages] : []),
        ...(posts.length ? [TAGS.blog] : []),
        ...(cities.length ? [TAGS.cities] : []),
        ...(team.length ? [TAGS.team] : []),
      ],
      [
        ...pages.map((p) => pagePath(p.slug)).filter((x): x is string => Boolean(x)),
        ...posts.map((p) => `/cleaning-resources/${p.slug}`),
        ...cities.map((c) => `/service-areas/${c.slug}`),
        "/sitemap.xml",
      ],
    );
  }
  return { published: total };
}
