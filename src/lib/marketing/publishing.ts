/**
 * Publish / draft / schedule for website content (pages, posts, city pages, FAQs, team bios).
 * A SCHEDULED item is live once publishedAt has passed, even before the worker flips it to PUBLISHED,
 * so public reads use liveWhere(now) and never depend on the worker's timing.
 */
export type PublishStatusValue = "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED";
export type PublishAction = "draft" | "publish" | "schedule" | "archive";

export type PublishOutcome =
  { ok: true; status: PublishStatusValue; publishedAt: Date | null } | { ok: false; error: string };

/** The status + publishedAt to store for an editor action. Publishing keeps the first publish date. */
export function publishState(
  action: PublishAction,
  opts: { at?: Date | null; current?: Date | null; now: Date },
): PublishOutcome {
  switch (action) {
    case "draft":
      return { ok: true, status: "DRAFT", publishedAt: opts.current ?? null };
    case "archive":
      return { ok: true, status: "ARCHIVED", publishedAt: opts.current ?? null };
    case "publish":
      return {
        ok: true,
        status: "PUBLISHED",
        publishedAt: opts.current && opts.current <= opts.now ? opts.current : opts.now,
      };
    case "schedule": {
      if (!opts.at || Number.isNaN(opts.at.getTime()))
        return { ok: false, error: "Choose when to publish." };
      if (opts.at.getTime() <= opts.now.getTime() + 60_000)
        return { ok: false, error: "Pick a time in the future, or publish now." };
      return { ok: true, status: "SCHEDULED", publishedAt: opts.at };
    }
  }
}

export function isLive(status: PublishStatusValue, publishedAt: Date | null, now: Date): boolean {
  if (status === "PUBLISHED") return !publishedAt || publishedAt <= now;
  if (status === "SCHEDULED") return Boolean(publishedAt && publishedAt <= now);
  return false;
}

/** Prisma-compatible filter (status + publishedAt) for live content. */
export function liveWhere(now: Date) {
  return {
    OR: [
      { status: "PUBLISHED" as const, OR: [{ publishedAt: null }, { publishedAt: { lte: now } }] },
      { status: "SCHEDULED" as const, publishedAt: { lte: now } },
    ],
  };
}

export const PUBLISH_LABEL: Record<PublishStatusValue, string> = {
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  PUBLISHED: "Published",
  ARCHIVED: "Archived",
};

/** URL-safe slug from a title ("Deep cleaning in Ajax!" → "deep-cleaning-in-ajax"). Allows "/" segments when asked. */
export function slugify(input: string, opts: { allowSlash?: boolean } = {}): string {
  const base = input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(opts.allowSlash ? /[^a-z0-9/]+/g : /[^a-z0-9]+/g, "-")
    .replace(/\/+/g, "/")
    .replace(/-*\/-*/g, "/")
    .replace(/^[-/]+|[-/]+$/g, "");
  return base.slice(0, 120);
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const PATH_SLUG_RE = /^[a-z0-9]+(?:[-/][a-z0-9]+)*$/;
