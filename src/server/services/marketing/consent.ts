/**
 * CASL marketing-email consent. ConsentRecord is the evidence (wording, source, IP); Contact.marketingEmail
 * mirrors the latest record for every contact sharing that email so audiences are a cheap query.
 * Unsubscribe links are signed per contact (/unsubscribe/{contactId}.{sig}) and work without signing in;
 * the same token backs the RFC 8058 one-click POST (List-Unsubscribe-Post).
 */
import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import type { Prisma } from "@prisma/client";

import { env } from "@/env";
import { db } from "@/server/db";

type Tx = Prisma.TransactionClient | typeof db;

export type ConsentChange = {
  email: string;
  granted: boolean;
  source: string;
  wording?: string | null;
  contactId?: string | null;
  clientId?: string | null;
  userId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  at?: Date;
};

/** Record a grant/withdrawal and update every contact with that email. Returns contacts updated. */
export async function setMarketingEmailConsent(
  change: ConsentChange,
  tx: Tx = db,
): Promise<number> {
  const email = change.email.trim().toLowerCase();
  if (!email) return 0;
  const at = change.at ?? new Date();
  await tx.consentRecord.create({
    data: {
      type: "MARKETING_EMAIL",
      action: change.granted ? "GRANTED" : "WITHDRAWN",
      email,
      contactId: change.contactId ?? null,
      clientId: change.clientId ?? null,
      userId: change.userId ?? null,
      source: change.source,
      wording: change.wording ?? null,
      ipAddress: change.ip ?? null,
      userAgent: change.userAgent?.slice(0, 500) ?? null,
      occurredAt: at,
    },
  });
  const { count } = await tx.contact.updateMany({
    where: {
      OR: [
        { email: { equals: email, mode: "insensitive" } },
        ...(change.contactId ? [{ id: change.contactId }] : []),
      ],
    },
    data: { marketingEmail: change.granted, marketingEmailAt: at },
  });
  return count;
}

/** True only when the latest MARKETING_EMAIL record for this email is a grant (send-time re-check). */
export async function hasMarketingConsent(email: string, tx: Tx = db): Promise<boolean> {
  const last = await tx.consentRecord.findFirst({
    where: {
      type: "MARKETING_EMAIL",
      email: { equals: email.trim().toLowerCase(), mode: "insensitive" },
    },
    orderBy: { occurredAt: "desc" },
    select: { action: true },
  });
  return last?.action === "GRANTED";
}

/**
 * CASL: true once the person's latest marketing-email consent record is a withdrawal. Implied
 * consent (existing business relationship) still allows commercial messages until then.
 */
export async function marketingWithdrawn(email: string, tx: Tx = db): Promise<boolean> {
  const last = await tx.consentRecord.findFirst({
    where: {
      type: "MARKETING_EMAIL",
      email: { equals: email.trim().toLowerCase(), mode: "insensitive" },
    },
    orderBy: { occurredAt: "desc" },
    select: { action: true },
  });
  return last?.action === "WITHDRAWN";
}

// ─── Unsubscribe tokens ──────────────────────────────────────────────────────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sign = (contactId: string) =>
  createHmac("sha256", env.AUTH_SECRET)
    .update(`unsubscribe:${contactId}`)
    .digest("base64url")
    .slice(0, 32);

export const unsubscribeToken = (contactId: string) => `${contactId}.${sign(contactId)}`;
export const unsubscribeUrl = (contactId: string) =>
  `${env.NEXT_PUBLIC_APP_URL}/unsubscribe/${unsubscribeToken(contactId)}`;
export const oneClickUrl = (contactId: string) =>
  `${env.NEXT_PUBLIC_APP_URL}/api/unsubscribe/${unsubscribeToken(contactId)}`;

export function verifyUnsubscribeToken(token: string): string | null {
  const [id, sig] = decodeURIComponent(token).split(".");
  if (!id || !sig || !UUID.test(id)) return null;
  const want = Buffer.from(sign(id.toLowerCase()));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id.toLowerCase() : null;
}

/** Masked email for the confirmation page ("pr•••@example.com"). */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!user || !domain) return "your email";
  return `${user.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(5, user.length - 2)))}@${domain}`;
}

export type UnsubscribeResult =
  { ok: true; email: string; already: boolean } | { ok: false; error: string };

/** Withdraws marketing email consent for the contact's address (idempotent). Pushes to Mailchimp/Brevo when connected. */
export async function unsubscribe(
  token: string,
  ctx: { ip?: string | null; userAgent?: string | null; source?: string } = {},
): Promise<UnsubscribeResult> {
  const contactId = verifyUnsubscribeToken(token);
  if (!contactId)
    return {
      ok: false,
      error: "This unsubscribe link isn't valid. Reply to any email from us and we'll remove you.",
    };
  const contact = await db.contact.findUnique({
    where: { id: contactId },
    select: { id: true, email: true, clientId: true, userId: true },
  });
  if (!contact?.email)
    return {
      ok: false,
      error: "We couldn't find that subscription. You won't receive marketing email from us.",
    };
  const already = !(await hasMarketingConsent(contact.email));
  if (!already) {
    await setMarketingEmailConsent({
      email: contact.email,
      granted: false,
      source: ctx.source ?? "unsubscribe-link",
      wording: "Unsubscribed from marketing email",
      contactId: contact.id,
      clientId: contact.clientId,
      userId: contact.userId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    const { pushUnsubscribe } = await import("./audience-sync");
    await pushUnsubscribe(contact.email).catch((err: Error) =>
      console.warn("[marketing] provider unsubscribe failed:", err.message),
    );
  } else {
    await db.contact.updateMany({
      where: { email: { equals: contact.email, mode: "insensitive" } },
      data: { marketingEmail: false },
    });
  }
  return { ok: true, email: maskEmail(contact.email), already };
}
