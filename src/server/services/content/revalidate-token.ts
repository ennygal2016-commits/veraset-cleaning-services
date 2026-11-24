import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { env } from "@/env";

/** Token the worker sends to /api/revalidate (HMAC of a fixed purpose with AUTH_SECRET). */
export function internalRevalidateToken(): string {
  return createHmac("sha256", env.AUTH_SECRET).update("brightnest:revalidate").digest("base64url");
}

export function verifyInternalRevalidateToken(token: string | null): boolean {
  if (!token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(internalRevalidateToken());
  return a.length === b.length && timingSafeEqual(a, b);
}
