import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { NextRequest } from "next/server";

import { env } from "@/env";
import { LOCAL_UPLOAD_DIR, verifyLocalUploadSignature } from "@/server/integrations/storage";
import { sniffType } from "@/server/integrations/uploads";
import { PHOTO_MAX_BYTES } from "@/server/services/staff-app/photos";
import { z } from "zod";

const uploadQuery = z.object({
  key: z.string().max(300),
  type: z.string().max(60),
  exp: z.coerce.number().int(),
  sig: z.string().max(200),
});

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Development stand-in for an S3 presigned PUT: accepts the body only with a valid, unexpired
 * HMAC signature (issued by presignPhoto for an assigned cleaner), a size cap and matching
 * magic bytes. Production uses S3 directly and this route answers 404.
 */
export async function PUT(req: NextRequest) {
  if (env.S3_BUCKET || env.NODE_ENV === "production")
    return new Response("Not found", { status: 404 });
  const q = uploadQuery.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!q.success) return new Response("Forbidden", { status: 403 });
  const { key, type, exp, sig } = q.data;
  if (
    key.includes("..") ||
    !key.startsWith("jobs/") ||
    !verifyLocalUploadSignature(key, exp, type, sig)
  )
    return new Response("Forbidden", { status: 403 });
  if (Number(req.headers.get("content-length") ?? 0) > PHOTO_MAX_BYTES)
    return new Response("Too large", { status: 413 });
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > PHOTO_MAX_BYTES) return new Response("Too large", { status: 413 });
  if (sniffType(bytes) !== type) return new Response("Unsupported file", { status: 415 });
  const file = path.join(LOCAL_UPLOAD_DIR, key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes);
  return new Response(null, { status: 200 });
}
