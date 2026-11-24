/**
 * Signed, login-free pay links (/pay/{invoiceId}.{sig}) for invoice emails, dunning reminders and
 * 3-D Secure authentication. The HMAC (AUTH_SECRET) only proves the link came from us; the page
 * shows the invoice summary and takes a payment, nothing else about the account.
 */
import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { env } from "@/env";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sign = (invoiceId: string) =>
  createHmac("sha256", env.AUTH_SECRET)
    .update(`paylink:${invoiceId}`)
    .digest("base64url")
    .slice(0, 32);

export const payToken = (invoiceId: string) => `${invoiceId}.${sign(invoiceId)}`;
export const payUrl = (invoiceId: string) =>
  `${env.NEXT_PUBLIC_APP_URL}/pay/${payToken(invoiceId)}`;

/** The invoice id if the token is genuine, else null (constant-time compare). */
export function verifyPayToken(token: string): string | null {
  const [id, sig] = decodeURIComponent(token).split(".");
  if (!id || !sig || !UUID.test(id)) return null;
  const want = Buffer.from(sign(id));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id.toLowerCase() : null;
}
