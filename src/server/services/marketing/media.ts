/**
 * Media library: public website images (blog covers and inline images, team photos). Files are
 * magic-byte checked (JPG/PNG/WebP, ≤ 5 MB), stored under media/{id}/… and served publicly by
 * /media/{id} with long caching. Deleting is soft and refused while content still uses the image.
 */
import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { imageSize } from "@/lib/image-size";
import { env } from "@/env";
import { db } from "@/server/db";
import { putPrivateObject, LOCAL_UPLOAD_DIR } from "@/server/integrations/storage";
import { checkUpload } from "@/server/integrations/uploads";
import { logAudit } from "@/server/services/audit";

type Actor = { id: string };

export async function uploadMedia(
  actor: Actor,
  file: { name: string; size: number; bytes: Uint8Array },
  alt = "",
) {
  const check = checkUpload("photo", file);
  if (!check.ok) return { ok: false as const, error: check.error };
  const id = crypto.randomUUID();
  const base =
    path
      .basename(file.name)
      .replace(/\.[^.]+$/, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "image";
  const key = `media/${id}/${base}.${check.ext}`;
  await putPrivateObject(key, file.bytes, check.contentType);
  const dims = imageSize(file.bytes);
  const asset = await db.mediaAsset.create({
    data: {
      id,
      key,
      filename: `${base}.${check.ext}`,
      contentType: check.contentType,
      sizeBytes: file.size,
      width: dims?.width ?? null,
      height: dims?.height ?? null,
      alt: alt.trim().slice(0, 300),
      createdById: actor.id,
    },
  });
  await logAudit({
    actor,
    action: "CREATE",
    entity: "MediaAsset",
    entityId: asset.id,
    after: { filename: asset.filename, sizeBytes: file.size },
  });
  return {
    ok: true as const,
    asset: {
      id: asset.id,
      src: `/media/${asset.id}`,
      alt: asset.alt,
      width: asset.width,
      height: asset.height,
      filename: asset.filename,
    },
  };
}

export const listMedia = (q?: string) =>
  db.mediaAsset.findMany({
    where: {
      deletedAt: null,
      ...(q?.trim()
        ? {
            OR: [
              { filename: { contains: q.trim(), mode: "insensitive" } },
              { alt: { contains: q.trim(), mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 120,
  });

export async function updateMediaAlt(actor: Actor, id: string, alt: string) {
  await db.mediaAsset.update({ where: { id }, data: { alt: alt.trim().slice(0, 300) } });
  await logAudit({ actor, action: "UPDATE", entity: "MediaAsset", entityId: id, after: { alt } });
  return { ok: true as const };
}

/** Where an image is used (blocks JSON, team bios). */
export async function mediaUsage(id: string): Promise<string[]> {
  const src = `/media/${id}`;
  const like = `%${src}%`;
  const [pages, posts, cities, team] = await Promise.all([
    db.$queryRaw<
      { title: string }[]
    >`SELECT "title" FROM "CmsPage" WHERE "deletedAt" IS NULL AND "blocks"::text LIKE ${like}`,
    db.$queryRaw<
      { title: string }[]
    >`SELECT "title" FROM "BlogPost" WHERE "deletedAt" IS NULL AND ("body"::text LIKE ${like} OR "coverImageKey" = ${id})`,
    db.$queryRaw<
      { name: string }[]
    >`SELECT "name" FROM "City" WHERE "deletedAt" IS NULL AND "body"::text LIKE ${like}`,
    db.teamBio.findMany({ where: { photoId: id, deletedAt: null }, select: { name: true } }),
  ]);
  return [
    ...pages.map((p) => `Page: ${p.title}`),
    ...posts.map((p) => `Post: ${p.title}`),
    ...cities.map((c) => `City: ${c.name}`),
    ...team.map((t) => `Team: ${t.name}`),
  ];
}

export async function deleteMedia(actor: Actor, id: string) {
  const used = await mediaUsage(id);
  if (used.length)
    return {
      ok: false as const,
      error: `Still used by ${used.slice(0, 3).join(", ")}${used.length > 3 ? "…" : ""}.`,
    };
  await db.mediaAsset.update({ where: { id }, data: { deletedAt: new Date() } });
  await logAudit({ actor, action: "DELETE", entity: "MediaAsset", entityId: id });
  return { ok: true as const };
}

/** Bytes for the public /media/{id} route (S3 GetObject, or .uploads/ in development). */
export async function readMedia(
  id: string,
): Promise<{ body: Uint8Array; contentType: string; filename: string } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const asset = await db.mediaAsset.findFirst({ where: { id, deletedAt: null } });
  if (!asset) return null;
  if (env.S3_BUCKET) {
    const { S3Client, GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = new S3Client({
      region: env.AWS_REGION,
      ...(env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY
        ? {
            credentials: {
              accessKeyId: env.AWS_ACCESS_KEY_ID,
              secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
            },
          }
        : {}),
    });
    const out = await client.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: asset.key }));
    const body = await out.Body?.transformToByteArray();
    return body ? { body, contentType: asset.contentType, filename: asset.filename } : null;
  }
  try {
    return {
      body: new Uint8Array(await readFile(path.join(LOCAL_UPLOAD_DIR, asset.key))),
      contentType: asset.contentType,
      filename: asset.filename,
    };
  } catch {
    return null;
  }
}
