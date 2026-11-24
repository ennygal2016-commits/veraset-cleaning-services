/**
 * Reviews: internal ones come from post-clean ratings (PENDING until moderated; can only be published
 * when the client ticked "you may publish my review"), Google ones are imported read-only from the
 * Google Business Profile API (PUBLISHED on first import; the office can hide them). Featured reviews
 * show first on the site. Every change revalidates the review pages.
 * Review requests: after a 5-star rating the client is emailed the Google review link — at most once
 * per client per 90 days (ReviewRequest rows are the ledger).
 */
import "server-only";

import type { Prisma } from "@prisma/client";

import { reviewRequestAllowed } from "@/lib/marketing/rules";
import { db } from "@/server/db";
import {
  fetchGoogleReviews,
  googleBusinessConfigured,
  STARS,
} from "@/server/integrations/google-business";
import { logAudit } from "@/server/services/audit";
import { revalidatePublic, TAGS } from "@/server/services/content/cache";

type Actor = { id: string };

export async function googleReviewLink(): Promise<string | null> {
  const v = (await db.setting.findUnique({ where: { key: "reviews.google" } }))?.value as {
    reviewUrl?: unknown;
  } | null;
  return typeof v?.reviewUrl === "string" && /^https:\/\//.test(v.reviewUrl) ? v.reviewUrl : null;
}

/**
 * After a 5-star rating: record + email the Google review link unless one went to this client in the
 * last 90 days. Returns the link when a request was made now (the portal shows it too), else null.
 */
export async function requestGoogleReview(
  input: { clientId: string; jobId: string; rating: number; service?: string | null },
  now = new Date(),
): Promise<string | null> {
  if (input.rating !== 5) return null;
  const url = await googleReviewLink();
  if (!url) return null;
  const created = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`review-request:${input.clientId}`}))`;
    const last = await tx.reviewRequest.findFirst({
      where: { clientId: input.clientId },
      orderBy: { sentAt: "desc" },
      select: { sentAt: true },
    });
    if (!reviewRequestAllowed(input.rating, last?.sentAt ?? null, now)) return null;
    return tx.reviewRequest.create({
      data: { clientId: input.clientId, jobId: input.jobId, sentAt: now },
    });
  });
  if (!created) return null;
  const { notify } = await import("@/server/services/notify/engine");
  await notify(
    "review.request",
    { client: input.clientId },
    { job: { service: input.service ?? "clean" }, review: { url } },
    { entity: { type: "Job", id: input.jobId }, dedupe: `review-request-${created.id}` },
  ).catch((err: Error) => console.warn("[reviews] request email failed:", err.message));
  return url;
}

// ─── Moderation ──────────────────────────────────────────────────────────────────
export type ReviewFilter = { status?: string; source?: string; q?: string };

export async function listReviewsAdmin(f: ReviewFilter) {
  const where: Prisma.ReviewWhereInput = { deletedAt: null };
  if (f.status && ["PENDING", "PUBLISHED", "HIDDEN"].includes(f.status))
    where.status = f.status as "PENDING";
  if (f.source && ["INTERNAL", "GOOGLE"].includes(f.source)) where.source = f.source as "GOOGLE";
  if (f.q?.trim())
    where.OR = [
      { body: { contains: f.q.trim(), mode: "insensitive" } },
      { authorName: { contains: f.q.trim(), mode: "insensitive" } },
    ];
  const [rows, counts, published] = await Promise.all([
    db.review.findMany({
      where,
      include: {
        service: { select: { name: true } },
        city: { select: { name: true } },
        job: { select: { number: true } },
      },
      orderBy: [{ status: "asc" }, { reviewedAt: "desc" }],
      take: 200,
    }),
    db.review.groupBy({ by: ["status"], where: { deletedAt: null }, _count: true }),
    db.review.aggregate({
      where: { status: "PUBLISHED", isSample: false, deletedAt: null },
      _avg: { rating: true },
      _count: true,
    }),
  ]);
  return {
    rows,
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) as Record<string, number>,
    average: published._avg.rating,
    publishedCount: published._count,
  };
}

export type ModerateAction = "approve" | "hide" | "pending" | "feature" | "unfeature";

export async function moderateReview(actor: Actor, id: string, action: ModerateAction) {
  const r = await db.review.findFirst({ where: { id, deletedAt: null } });
  if (!r) return { ok: false as const, error: "Review not found." };
  if (action === "approve" && r.source === "INTERNAL" && !r.publishConsent)
    return {
      ok: false as const,
      error: "The client didn't agree to publication. Keep it internal.",
    };
  if (action === "feature" && r.status !== "PUBLISHED")
    return { ok: false as const, error: "Publish the review before featuring it." };
  const now = new Date();
  const data: Prisma.ReviewUpdateInput =
    action === "approve"
      ? { status: "PUBLISHED", publishedAt: r.publishedAt ?? now }
      : action === "hide"
        ? { status: "HIDDEN", featured: false }
        : action === "pending"
          ? { status: "PENDING", featured: false }
          : { featured: action === "feature" };
  await db.review.update({
    where: { id },
    data: { ...data, moderatedAt: now, moderatedById: actor.id },
  });
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "Review",
    entityId: id,
    before: { status: r.status, featured: r.featured },
    after: { action },
  });
  await revalidatePublic([TAGS.reviews]);
  return { ok: true as const };
}

// ─── Google import ──────────────────────────────────────────────────────────────
export type ImportResult =
  { ok: true; created: number; updated: number; total: number } | { ok: false; error: string };

export async function importGoogleReviews(
  actor: Actor | null,
  opts: { max?: number } = {},
): Promise<ImportResult> {
  if (!googleBusinessConfigured())
    return {
      ok: false,
      error: "Google Business Profile isn't connected. Add the GOOGLE_BUSINESS_* settings.",
    };
  let data;
  try {
    data = await fetchGoogleReviews(opts.max ?? 500);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
  let created = 0;
  let updated = 0;
  for (const g of data.reviews) {
    const rating = STARS[g.starRating ?? ""];
    if (!rating || !g.reviewId) continue;
    const body =
      g.comment?.replace(/\(Translated by Google\)[\s\S]*$/, "").trim() ||
      `${rating}-star rating on Google`;
    const authorName = g.reviewer?.isAnonymous
      ? "Google user"
      : (g.reviewer?.displayName ?? "Google user").slice(0, 80);
    const reviewedAt = new Date(g.createTime ?? g.updateTime ?? Date.now());
    const existing = await db.review.findUnique({
      where: { externalId: g.reviewId },
      select: { id: true, rating: true, body: true },
    });
    if (existing) {
      if (existing.rating !== rating || existing.body !== body) {
        await db.review.update({ where: { id: existing.id }, data: { rating, body, authorName } });
        updated++;
      }
      continue;
    }
    await db.review.create({
      data: {
        source: "GOOGLE",
        status: "PUBLISHED",
        rating,
        body,
        authorName,
        externalId: g.reviewId,
        reviewedAt,
        publishedAt: reviewedAt,
        publishConsent: true,
      },
    });
    created++;
  }
  await db.setting.upsert({
    where: { key: "reviews.googleSync" },
    update: {
      value: {
        lastSyncAt: new Date().toISOString(),
        averageRating: data.averageRating,
        totalReviewCount: data.totalReviewCount,
      },
    },
    create: {
      key: "reviews.googleSync",
      value: {
        lastSyncAt: new Date().toISOString(),
        averageRating: data.averageRating,
        totalReviewCount: data.totalReviewCount,
      },
      description: "Last Google review import",
    },
  });
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "Review",
    reason: `Google import: ${created} new, ${updated} updated`,
  });
  if (created || updated) await revalidatePublic([TAGS.reviews]);
  return { ok: true, created, updated, total: data.reviews.length };
}
