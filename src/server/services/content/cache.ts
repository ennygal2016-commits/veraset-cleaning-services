import "server-only";

import { revalidateTag, unstable_cache } from "next/cache";

/**
 * Cache tags for public content. Pages are statically generated (ISR, hourly fallback) and
 * revalidated on demand: the admin CMS calls revalidateContent([...]) after an edit, or POST
 * /api/revalidate. Editing rows directly in Prisma Studio waits for the hourly revalidation.
 */
export const TAGS = {
  all: "content",
  pages: "content:pages",
  services: "content:services",
  pricing: "content:pricing",
  cities: "content:cities",
  reviews: "content:reviews",
  faqs: "content:faqs",
  blog: "content:blog",
  settings: "content:settings",
  team: "content:team",
} as const;

export type ContentTag = (typeof TAGS)[keyof typeof TAGS];

export const CONTENT_REVALIDATE_SECONDS = 3600;

/** unstable_cache with our tags. Results must be JSON-serialisable (no Date objects). */
export function cached<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  key: string,
  tags: ContentTag[],
) {
  const c = unstable_cache(fn, [key], {
    tags: [TAGS.all, ...tags],
    revalidate: CONTENT_REVALIDATE_SECONDS,
  });
  return async (...args: A): Promise<R> => {
    try {
      return await c(...args);
    } catch (err) {
      // Outside a Next.js request (the BullMQ worker, scripts) there is no incremental cache: read directly.
      if (/incrementalCache/i.test(String((err as Error)?.message))) return fn(...args);
      throw err;
    }
  };
}

export function revalidateContent(tags: ContentTag[] = [TAGS.all]) {
  for (const tag of tags) revalidateTag(tag);
}

/**
 * Revalidate from anywhere: inside Next it calls revalidateTag/revalidatePath directly; outside
 * (the worker publishing scheduled content) it POSTs /api/revalidate with an internal HMAC token.
 * Never throws — the hourly ISR revalidation is the fallback.
 */
export async function revalidatePublic(tags: ContentTag[], paths: string[] = []) {
  try {
    const { revalidatePath } = await import("next/cache");
    for (const tag of tags) revalidateTag(tag);
    for (const p of paths) revalidatePath(p);
    return;
  } catch (err) {
    if (
      !/static generation store|incrementalCache|outside a request|Invariant/i.test(
        String((err as Error)?.message),
      )
    ) {
      console.warn("[content] revalidate failed:", (err as Error).message);
    }
  }
  try {
    const { env } = await import("@/env");
    const { internalRevalidateToken } = await import("./revalidate-token");
    await fetch(new URL("/api/revalidate", env.NEXT_PUBLIC_APP_URL), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-internal-token": internalRevalidateToken(),
      },
      body: JSON.stringify({ tags, paths }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    console.warn("[content] revalidate ping failed:", (err as Error).message);
  }
}
