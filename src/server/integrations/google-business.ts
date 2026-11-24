/**
 * Google Business Profile reviews (read-only). OAuth: a refresh token with the business.manage scope
 * is exchanged for an access token, then reviews are paged from the My Business v4 endpoint.
 * Env: GOOGLE_BUSINESS_CLIENT_ID/_CLIENT_SECRET/_REFRESH_TOKEN/_ACCOUNT_ID/_LOCATION_ID.
 */
import "server-only";

import { env } from "@/env";

export type GoogleReview = {
  reviewId: string;
  reviewer?: { displayName?: string; isAnonymous?: boolean };
  starRating?: "ONE" | "TWO" | "THREE" | "FOUR" | "FIVE" | "STAR_RATING_UNSPECIFIED";
  comment?: string;
  createTime?: string;
  updateTime?: string;
};

export const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

export const googleBusinessConfigured = () =>
  Boolean(
    env.GOOGLE_BUSINESS_CLIENT_ID &&
    env.GOOGLE_BUSINESS_CLIENT_SECRET &&
    env.GOOGLE_BUSINESS_REFRESH_TOKEN &&
    env.GOOGLE_BUSINESS_ACCOUNT_ID &&
    env.GOOGLE_BUSINESS_LOCATION_ID,
  );

async function accessToken(): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_BUSINESS_CLIENT_ID!,
      client_secret: env.GOOGLE_BUSINESS_CLIENT_SECRET!,
      refresh_token: env.GOOGLE_BUSINESS_REFRESH_TOKEN!,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new Error(`Google token refresh failed (${res.status})`);
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("Google token response had no access_token");
  return json.access_token;
}

/** All reviews for the location (newest first), up to `max`. Also returns Google's own average. */
export async function fetchGoogleReviews(max = 500): Promise<{
  reviews: GoogleReview[];
  averageRating: number | null;
  totalReviewCount: number | null;
}> {
  const token = await accessToken();
  const base = `https://mybusiness.googleapis.com/v4/accounts/${env.GOOGLE_BUSINESS_ACCOUNT_ID}/locations/${env.GOOGLE_BUSINESS_LOCATION_ID}/reviews`;
  const out: GoogleReview[] = [];
  let pageToken: string | undefined;
  let averageRating: number | null = null;
  let totalReviewCount: number | null = null;
  do {
    const url = new URL(base);
    url.searchParams.set("pageSize", "50");
    url.searchParams.set("orderBy", "updateTime desc");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Google reviews request failed (${res.status})`);
    const json = (await res.json()) as {
      reviews?: GoogleReview[];
      nextPageToken?: string;
      averageRating?: number;
      totalReviewCount?: number;
    };
    out.push(...(json.reviews ?? []));
    averageRating ??= json.averageRating ?? null;
    totalReviewCount ??= json.totalReviewCount ?? null;
    pageToken = json.nextPageToken;
  } while (pageToken && out.length < max);
  return { reviews: out.slice(0, max), averageRating, totalReviewCount };
}
