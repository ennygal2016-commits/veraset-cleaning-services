/**
 * Private file storage. S3 (ca-central-1, Canadian data residency) when S3_BUCKET is set;
 * otherwise, in development only, files go to .uploads/ so forms work without AWS.
 * Objects are never public — they are read through short-lived signed URLs (signedReadUrl).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { env } from "@/env";

/** Local fallback folder. On Vercel only the temp folder is writable (and it is per instance). */
export const LOCAL_UPLOAD_DIR = path.join(env.VERCEL ? os.tmpdir() : process.cwd(), ".uploads");

export async function putPrivateObject(
  key: string,
  body: Uint8Array,
  contentType: string,
): Promise<{ key: string; driver: "s3" | "local" }> {
  if (!/^[a-z0-9][a-z0-9/_.-]*$/i.test(key) || key.includes(".."))
    throw new Error("Invalid storage key");

  if (env.S3_BUCKET) {
    const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");
    const client = new S3Client({
      region: env.AWS_REGION,
      ...(env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY
        ? {
            credentials: {
              accessKeyId: env.AWS_ACCESS_KEY_ID,
              secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
            },
          }
        : {}), // otherwise the default chain (IAM role) is used
    });
    await client.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        Body: body,
        ContentType: contentType,
        ServerSideEncryption: "AES256",
      }),
    );
    return { key, driver: "s3" };
  }

  if (env.NODE_ENV === "production") throw new Error("S3_BUCKET is not configured");
  const file = path.join(LOCAL_UPLOAD_DIR, key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, body);
  return { key, driver: "local" };
}

// ─── Signed reads ──────────────────────────────────────────────────────────────
const LOCAL_SIGNING_CONTEXT = "brightnest-local-files";
const localSig = (key: string, exp: number) =>
  createHmac("sha256", `${env.AUTH_SECRET}:${LOCAL_SIGNING_CONTEXT}`)
    .update(`${key}\n${exp}`)
    .digest("base64url");

/**
 * Short-lived URL for a private object (default 5 min). S3: presigned GET. Local dev: an
 * HMAC-signed /api/files URL. Callers must have checked access to the record that owns the key.
 */
export async function signedReadUrl(
  key: string,
  ttlSeconds = 300,
  downloadName?: string,
): Promise<string> {
  if (env.S3_BUCKET) {
    const [{ S3Client, GetObjectCommand }, { getSignedUrl }] = await Promise.all([
      import("@aws-sdk/client-s3"),
      import("@aws-sdk/s3-request-presigner"),
    ]);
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
    return getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        ...(downloadName
          ? {
              ResponseContentDisposition: `attachment; filename="${downloadName.replace(/"/g, "")}"`,
            }
          : {}),
      }),
      { expiresIn: ttlSeconds },
    );
  }
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  return `/api/files?${new URLSearchParams({ key, exp: String(exp), sig: localSig(key, exp) }).toString()}`;
}

export function verifyLocalSignature(key: string, exp: number, sig: string): boolean {
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  const expected = Buffer.from(localSig(key, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// ─── Signed uploads (staff app photos) ─────────────────────────────────────────
const LOCAL_UPLOAD_CONTEXT = "brightnest-local-upload";
const uploadSig = (key: string, exp: number, type: string) =>
  createHmac("sha256", `${env.AUTH_SECRET}:${LOCAL_UPLOAD_CONTEXT}`)
    .update(`${key}\n${exp}\n${type}`)
    .digest("base64url");

/**
 * Short-lived URL the browser PUTs a file to directly. S3: presigned PUT (content type fixed,
 * SSE on). Local dev: an HMAC-signed /api/staff/upload URL. Callers must own the key's record.
 */
export async function signedUploadUrl(
  key: string,
  contentType: string,
  ttlSeconds = 900,
): Promise<{ url: string; headers: Record<string, string> }> {
  if (!/^[a-z0-9][a-z0-9/_.-]*$/i.test(key) || key.includes(".."))
    throw new Error("Invalid storage key");
  if (env.S3_BUCKET) {
    const [{ S3Client, PutObjectCommand }, { getSignedUrl }] = await Promise.all([
      import("@aws-sdk/client-s3"),
      import("@aws-sdk/s3-request-presigner"),
    ]);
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
    const url = await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        ContentType: contentType,
        ServerSideEncryption: "AES256",
      }),
      { expiresIn: ttlSeconds },
    );
    return {
      url,
      headers: { "Content-Type": contentType, "x-amz-server-side-encryption": "AES256" },
    };
  }
  if (env.NODE_ENV === "production") throw new Error("S3_BUCKET is not configured");
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  return {
    url: `/api/staff/upload?${new URLSearchParams({ key, exp: String(exp), type: contentType, sig: uploadSig(key, exp, contentType) }).toString()}`,
    headers: { "Content-Type": contentType },
  };
}

export function verifyLocalUploadSignature(
  key: string,
  exp: number,
  type: string,
  sig: string,
): boolean {
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  const expected = Buffer.from(uploadSig(key, exp, type));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Size in bytes of a stored object, or null when it doesn't exist. */
export async function objectSize(key: string): Promise<number | null> {
  if (env.S3_BUCKET) {
    const { S3Client, HeadObjectCommand } = await import("@aws-sdk/client-s3");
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
    try {
      return (
        (await client.send(new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: key })))
          .ContentLength ?? 0
      );
    } catch {
      return null;
    }
  }
  const { stat } = await import("node:fs/promises");
  try {
    return (await stat(path.join(LOCAL_UPLOAD_DIR, key))).size;
  } catch {
    return null;
  }
}

/** Delete stored objects (retention jobs, erasure requests). Missing objects are not an error. */
export async function deleteObjects(keys: string[]): Promise<number> {
  const valid = keys.filter((k) => /^[a-z0-9][a-z0-9/_.-]*$/i.test(k) && !k.includes(".."));
  if (!valid.length) return 0;
  if (env.S3_BUCKET) {
    const { S3Client, DeleteObjectsCommand } = await import("@aws-sdk/client-s3");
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
    let deleted = 0;
    for (let i = 0; i < valid.length; i += 1000) {
      const r = await client.send(
        new DeleteObjectsCommand({
          Bucket: env.S3_BUCKET,
          Delete: { Objects: valid.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true },
        }),
      );
      deleted += valid.slice(i, i + 1000).length - (r.Errors?.length ?? 0);
    }
    return deleted;
  }
  const { rm } = await import("node:fs/promises");
  await Promise.all(valid.map((k) => rm(path.join(LOCAL_UPLOAD_DIR, k), { force: true })));
  return valid.length;
}
