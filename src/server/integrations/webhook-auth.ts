/**
 * Inbound webhook authentication + payload schemas (Phase 21). One place for the shared-secret and
 * Basic-auth comparisons (timing-safe) and the Twilio signature URL, plus zod schemas for the
 * fields our handlers read. Without a configured secret only non-production accepts a request
 * (local simulation); production refuses.
 */
import { timingSafeEqual } from "node:crypto";

import { z } from "zod";

import { env } from "@/env";

import { verifyTwilioSignature } from "./twilio-signature";

/** Constant-time string comparison; false when either side is empty. */
export function secretMatches(
  given: string | null | undefined,
  secret: string | null | undefined,
): boolean {
  if (!given || !secret) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Basic auth whose password is `secret` (Postmark inbound + events). */
export function verifyBasicSecret(req: Request, secret: string | undefined): boolean {
  if (!secret) return env.NODE_ENV !== "production";
  const header = req.headers.get("authorization") ?? "";
  const pass = header.startsWith("Basic ")
    ? (Buffer.from(header.slice(6), "base64").toString().split(":").slice(1).join(":") ?? "")
    : "";
  return secretMatches(pass, secret);
}

/** Twilio form posts: string params only, bounded. */
export const twilioParamsSchema = z.record(z.string().max(64), z.string().max(10_000));

/** "ok" | "invalid" (bad signature) | "unconfigured" (production without TWILIO_AUTH_TOKEN). */
export function verifyTwilioRequest(
  req: Request,
  params: Record<string, string>,
): "ok" | "invalid" | "unconfigured" {
  if (!env.TWILIO_AUTH_TOKEN) return env.NODE_ENV === "production" ? "unconfigured" : "ok";
  const u = new URL(req.url);
  const url = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}${u.pathname}${u.search}`;
  return verifyTwilioSignature(
    env.TWILIO_AUTH_TOKEN,
    url,
    params,
    req.headers.get("x-twilio-signature"),
  )
    ? "ok"
    : "invalid";
}

/** Reads a Twilio form body and validates it. */
export async function twilioParams(req: Request): Promise<Record<string, string> | null> {
  const form = await req.formData().catch(() => null);
  if (!form) return null;
  const parsed = twilioParamsSchema.safeParse(
    Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""])),
  );
  return parsed.success ? parsed.data : null;
}

const email = z.string().max(320);
/** Postmark inbound message: the fields support/inbound.ts reads (others pass through). */
export const postmarkInboundSchema = z
  .object({
    MessageID: z.string().max(200).optional(),
    From: email.optional(),
    FromFull: z
      .object({ Email: email, Name: z.string().max(200).optional() })
      .loose()
      .optional(),
    To: z.string().max(2000).optional(),
    Subject: z.string().max(2000).optional(),
    TextBody: z.string().max(1_000_000).optional(),
    StrippedTextReply: z.string().max(1_000_000).optional(),
    Headers: z.array(z.object({ Name: z.string(), Value: z.string() })).optional(),
    Attachments: z
      .array(z.object({ Name: z.string(), Content: z.string(), ContentType: z.string() }).loose())
      .max(20)
      .optional(),
  })
  .loose();
/** Postmark delivery/bounce/spam events. */
export const postmarkEventSchema = z
  .object({ RecordType: z.string().max(40), MessageID: z.string().max(200).optional() })
  .loose();
/** Brevo marketing webhook body. */
export const brevoEventSchema = z
  .object({ event: z.string().max(40).optional(), email: z.email().max(320).optional() })
  .loose();
/** The Stripe event envelope after signature verification. */
export const stripeEventSchema = z
  .object({
    id: z.string().startsWith("evt_"),
    type: z.string().max(100),
    data: z.object({ object: z.unknown() }),
  })
  .loose();
