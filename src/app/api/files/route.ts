import { readFile } from "node:fs/promises";
import path from "node:path";

import type { NextRequest } from "next/server";

import { env } from "@/env";
import { LOCAL_UPLOAD_DIR, verifyLocalSignature } from "@/server/integrations/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  pdf: "application/pdf",
};

/**
 * Development-only reader for .uploads/ behind HMAC-signed, expiring URLs (signedReadUrl).
 * Production uses S3 presigned URLs and this route answers 404. Seed photos have no file on disk,
 * so a labelled placeholder image is returned for them.
 */
export async function GET(req: NextRequest) {
  if (env.S3_BUCKET || env.NODE_ENV === "production")
    return new Response("Not found", { status: 404 });
  const p = req.nextUrl.searchParams;
  const key = p.get("key") ?? "";
  if (!verifyLocalSignature(key, Number(p.get("exp")), p.get("sig") ?? "") || key.includes(".."))
    return new Response("Forbidden", { status: 403 });
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  try {
    const body = await readFile(path.join(LOCAL_UPLOAD_DIR, key));
    return new Response(body, {
      headers: {
        "Content-Type": TYPES[ext] ?? "application/octet-stream",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch {
    if (!key.startsWith("seed/")) return new Response("Not found", { status: 404 });
    const label = /before/i.test(key) ? "Before" : /after/i.test(key) ? "After" : "Photo";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><rect width="640" height="480" fill="${label === "Before" ? "#E6EDFD" : "#E3F3EE"}"/><text x="320" y="250" font-family="Arial" font-size="40" text-anchor="middle" fill="#3C5260">${label} (sample)</text></svg>`;
    return new Response(svg, {
      headers: { "Content-Type": "image/svg+xml", "Cache-Control": "private, max-age=300" },
    });
  }
}
