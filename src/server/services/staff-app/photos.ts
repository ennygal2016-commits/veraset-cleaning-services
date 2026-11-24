/**
 * Staff app photos: the device compresses, asks for a presigned PUT (S3, or the signed local
 * upload route in dev), uploads directly, then registers the photo. Registration is idempotent on
 * the device's op id (JobPhoto.clientOpId), so a retried offline upload is stored once.
 */
import "server-only";

import { randomUUID } from "node:crypto";

import { z } from "zod";

import { db } from "@/server/db";
import { objectSize, signedUploadUrl } from "@/server/integrations/storage";
import type { StaffResult } from "@/server/services/staff/time";

import { crewAssignment } from "./field";

export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
const TYPES = { "image/jpeg": "jpg", "image/webp": "webp", "image/png": "png" } as const;

export async function presignPhoto(
  userId: string,
  jobId: string,
  contentType: string,
): Promise<StaffResult<{ key: string; url: string; headers: Record<string, string> }>> {
  const a = await crewAssignment(userId, jobId);
  if (!a) return { ok: false, error: "This visit isn't on your schedule." };
  const ext = TYPES[contentType as keyof typeof TYPES];
  if (!ext) return { ok: false, error: "Photos must be JPEG, WebP or PNG." };
  const key = `jobs/${jobId}/photos/${randomUUID()}.${ext}`;
  return { ok: true, key, ...(await signedUploadUrl(key, contentType)) };
}

const photoSchema = z.object({
  key: z.string().max(200),
  kind: z.enum(["BEFORE", "AFTER", "ISSUE", "DAMAGE", "OTHER"]),
  taskId: z.uuid().nullish(),
  caption: z.string().trim().max(200).nullish(),
  takenAt: z.coerce.date().nullish(),
});

export async function registerPhoto(
  userId: string,
  jobId: string,
  clientOpId: string,
  raw: unknown,
): Promise<StaffResult<{ photoId: string }>> {
  const a = await crewAssignment(userId, jobId);
  if (!a) return { ok: false, error: "This visit isn't on your schedule." };
  const d = photoSchema.safeParse(raw);
  if (!d.success) return { ok: false, error: "Invalid photo." };
  const existing = await db.jobPhoto.findUnique({
    where: { clientOpId },
    select: { id: true, jobId: true },
  });
  if (existing)
    return existing.jobId === jobId
      ? { ok: true, photoId: existing.id }
      : { ok: false, error: "Invalid photo." };
  if (!new RegExp(`^jobs/${jobId}/photos/[0-9a-f-]{36}\\.(jpg|webp|png)$`).test(d.data.key))
    return { ok: false, error: "Invalid photo key." };
  const size = await objectSize(d.data.key);
  if (size == null) return { ok: false, error: "The photo didn't finish uploading." };
  if (size > PHOTO_MAX_BYTES || size < 100)
    return { ok: false, error: "Photo is too large or empty." };
  if (
    d.data.taskId &&
    !(await db.jobChecklistResult.count({ where: { id: d.data.taskId, jobId } }))
  )
    return { ok: false, error: "Task not found." };
  const now = new Date();
  const takenAt = d.data.takenAt && d.data.takenAt <= now ? d.data.takenAt : now;
  const photo = await db.jobPhoto.create({
    data: {
      jobId,
      kind: d.data.kind,
      storageKey: d.data.key,
      checklistResultId: d.data.taskId ?? null,
      caption: d.data.caption ?? null,
      clientOpId,
      takenAt,
      uploadedById: userId,
    },
  });
  return { ok: true, photoId: photo.id };
}
